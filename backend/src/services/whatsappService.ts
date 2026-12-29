import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';

export interface WhatsAppMessageItem {
  id: string;
  fromJid: string;
  fromName: string;
  text: string;
  timestamp: string;
  fromMe: boolean;
}

export interface WhatsAppStatus {
  status: 'disconnected' | 'connecting' | 'qr_ready' | 'connected';
  qrDataUrl: string | null;
  phone: string | null;
  recentCount: number;
  lastError: string | null;
}

type StatusListener = (status: WhatsAppStatus) => void;

const AUTH_DIR = path.resolve(__dirname, '../../data/wa-auth');

class WhatsAppService {
  private sock: {
    sendMessage: (jid: string, content: { text: string }) => Promise<unknown>;
    logout?: () => Promise<void>;
    end?: (err?: Error) => void;
    user?: { id?: string; name?: string };
  } | null = null;

  private status: WhatsAppStatus['status'] = 'disconnected';
  private qrDataUrl: string | null = null;
  private phone: string | null = null;
  private lastError: string | null = null;
  private recentMessages: WhatsAppMessageItem[] = [];
  private listeners = new Set<StatusListener>();

  onStatusChange(listener: StatusListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emitStatus(): void {
    const snap = this.getStatus();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  getStatus(): WhatsAppStatus {
    return {
      status: this.status,
      qrDataUrl: this.qrDataUrl,
      phone: this.phone,
      recentCount: this.recentMessages.length,
      lastError: this.lastError,
    };
  }

  getRecentMessages(limit = 15): WhatsAppMessageItem[] {
    return this.recentMessages.slice(-limit).reverse();
  }

  async connect(): Promise<WhatsAppStatus> {
    if (this.status === 'connected' || this.status === 'connecting' || this.status === 'qr_ready') {
      return this.getStatus();
    }

    if (!fs.existsSync(AUTH_DIR)) {
      fs.mkdirSync(AUTH_DIR, { recursive: true });
    }

    this.status = 'connecting';
    this.lastError = null;
    this.qrDataUrl = null;
    this.emitStatus();

    try {
      const baileys = await import('@whiskeysockets/baileys');
      const makeWASocket = baileys.default;
      const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = baileys;

      const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
      const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));

      const sock = makeWASocket({
        auth: state,
        version,
        printQRInTerminal: false,
        browser: ['J.A.R.V.I.S. HUD', 'Chrome', '1.0.0'],
      });

      this.sock = sock as unknown as typeof this.sock;

      sock.ev.on('creds.update', saveCreds);

      sock.ev.on('connection.update', async (update: {
        connection?: string;
        lastDisconnect?: { error?: { output?: { statusCode?: number }; message?: string } };
        qr?: string;
      }) => {
        if (update.qr) {
          this.qrDataUrl = await QRCode.toDataURL(update.qr, { width: 260, margin: 1 });
          this.status = 'qr_ready';
          this.emitStatus();
        }

        if (update.connection === 'open') {
          this.status = 'connected';
          this.qrDataUrl = null;
          this.lastError = null;
          this.phone = sock.user?.id ? sock.user.id.split(':')[0] : 'Conectado';
          this.emitStatus();
        } else if (update.connection === 'close') {
          const code = update.lastDisconnect?.error?.output?.statusCode;
          const loggedOut = code === DisconnectReason.loggedOut;
          this.sock = null;
          this.qrDataUrl = null;

          if (loggedOut) {
            fs.rmSync(AUTH_DIR, { recursive: true, force: true });
            this.status = 'disconnected';
            this.phone = null;
            this.lastError = 'Sesión cerrada en WhatsApp.';
            this.emitStatus();
          } else {
            this.status = 'disconnected';
            this.lastError = update.lastDisconnect?.error?.message || 'Conexión cerrada.';
            this.emitStatus();
          }
        }
      });

      sock.ev.on('messages.upsert', (m) => {
        for (const msg of m.messages || []) {
          const jid = msg.key?.remoteJid || '';
          if (!jid || jid === 'status@broadcast') continue;
          const text =
            msg.message?.conversation || msg.message?.extendedTextMessage?.text || '';
          if (!text) continue;

          this.recentMessages.push({
            id: msg.key?.id || String(Date.now()),
            fromJid: jid,
            fromName: msg.pushName || jid.split('@')[0],
            text,
            timestamp: new Date(
              Number(msg.messageTimestamp || Math.floor(Date.now() / 1000)) * 1000
            ).toISOString(),
            fromMe: Boolean(msg.key?.fromMe),
          });
          if (this.recentMessages.length > 50) {
            this.recentMessages = this.recentMessages.slice(-50);
          }
        }
      });

      return this.getStatus();
    } catch (err) {
      this.status = 'disconnected';
      this.lastError = err instanceof Error ? err.message : String(err);
      this.emitStatus();
      return this.getStatus();
    }
  }

  async disconnect(): Promise<WhatsAppStatus> {
    try {
      if (this.sock?.logout) {
        await this.sock.logout().catch(() => {});
      }
      if (this.sock?.end) {
        this.sock.end();
      }
    } finally {
      this.sock = null;
      this.status = 'disconnected';
      this.qrDataUrl = null;
      this.phone = null;
      fs.rmSync(AUTH_DIR, { recursive: true, force: true });
      this.emitStatus();
    }
    return this.getStatus();
  }

  private resolveJid(target: string): string {
    const clean = target.trim();
    if (clean.includes('@')) return clean;

    // Match against recent contact names
    const lower = clean.toLowerCase();
    const byName = [...this.recentMessages]
      .reverse()
      .find((m) => m.fromName.toLowerCase().includes(lower));
    if (byName) return byName.fromJid;

    // Format phone digits
    const digits = clean.replace(/[^0-9]/g, '');
    if (digits.length >= 7) {
      return `${digits}@s.whatsapp.net`;
    }
    throw new Error(`No pude resolver el número o contacto "${target}". Usa el número con código de país (ej. 18095551234).`);
  }

  async sendText(to: string, text: string): Promise<{ jid: string; text: string }> {
    if (this.status !== 'connected' || !this.sock) {
      throw new Error('WhatsApp no está conectado. Escanea el código QR primero desde el HUD.');
    }
    const jid = this.resolveJid(to);
    await this.sock.sendMessage(jid, { text });
    this.recentMessages.push({
      id: `out-${Date.now()}`,
      fromJid: jid,
      fromName: 'Yo (J.A.R.V.I.S.)',
      text,
      timestamp: new Date().toISOString(),
      fromMe: true,
    });
    return { jid, text };
  }
}

export const whatsappService = new WhatsAppService();
