import 'dotenv/config';
import http from 'http';
import path from 'path';
import fs from 'fs';
import express from 'express';
import cors from 'cors';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import { memoryStore } from './services/memoryStore';
import { processUserMessage } from './services/agentBrain';
import { ProactiveEngine } from './services/proactiveEngine';
import { whatsappService } from './services/whatsappService';
import { parseDueTime } from './tools';
import { ProactiveEvent } from './types';

const PORT = Number(process.env.PORT) || 3001;

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

const clients = new Set<WebSocket>();
wss.on('connection', (ws) => {
  clients.add(ws);
  ws.send(
    JSON.stringify({
      type: 'connected',
      message: 'Enlace neuronal J.A.R.V.I.S. establecido.',
      timestamp: new Date().toISOString(),
    })
  );
  ws.send(
    JSON.stringify({
      type: 'whatsapp_status',
      whatsapp: whatsappService.getStatus(),
    })
  );
  ws.on('close', () => clients.delete(ws));
});

function broadcastJson(data: unknown): void {
  const payload = JSON.stringify(data);
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

function broadcastEvent(event: ProactiveEvent): void {
  broadcastJson({ type: 'proactive', event });
}

whatsappService.onStatusChange((status) => {
  broadcastJson({ type: 'whatsapp_status', whatsapp: status });
});

const proactiveEngine = new ProactiveEngine(broadcastEvent);
proactiveEngine.start();

// --- API Routes ---

app.get('/api/health', (_req, res) => {
  const cfg = memoryStore.getRuntimeConfig();
  res.json({
    status: 'online',
    provider: cfg.provider,
    uptimeSeconds: Math.floor(process.uptime()),
  });
});

app.get('/api/state', (_req, res) => {
  const db = memoryStore.getState();
  const cfg = memoryStore.getRuntimeConfig();
  res.json({
    profile: db.profile,
    memories: db.memories,
    reminders: memoryStore.listReminders(true),
    notes: db.notes,
    messages: db.messages.slice(-60),
    config: {
      provider: cfg.provider,
      openaiModel: cfg.openaiModel || 'gpt-4o-mini',
      geminiModel: cfg.geminiModel || 'gemini-3.5-flash-lite',
      ollamaBaseUrl: cfg.ollamaBaseUrl || '',
      ollamaModel: cfg.ollamaModel || 'llama3.2',
      hasOpenaiKey: Boolean(cfg.openaiApiKey),
      hasGeminiKey: Boolean(cfg.geminiApiKey),
    },
  });
});

app.post('/api/chat', async (req, res) => {
  const schema = z.object({ message: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Mensaje requerido.' });
    return;
  }
  try {
    const result = await processUserMessage(parsed.data.message);
    res.json({
      reply: result.reply,
      toolsUsed: result.toolsUsed,
      providerUsed: result.providerUsed,
      state: {
        memories: memoryStore.listMemories(),
        reminders: memoryStore.listReminders(true),
        notes: memoryStore.listNotes(),
        profile: memoryStore.getProfile(),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Error interno' });
  }
});

app.post('/api/briefing', async (_req, res) => {
  const event = await proactiveEngine.triggerBriefing();
  res.json({ event });
});

app.post('/api/chat/clear', (_req, res) => {
  memoryStore.clearMessages();
  res.json({ ok: true });
});

// Memories
app.post('/api/memories', (req, res) => {
  const schema = z.object({
    content: z.string().min(1),
    category: z.enum(['preference', 'project', 'personal', 'fact']).optional(),
    tags: z.array(z.string()).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Contenido inválido' });
    return;
  }
  const item = memoryStore.addMemory(parsed.data.content, parsed.data.category, parsed.data.tags);
  res.json({ memory: item });
});

app.delete('/api/memories/:id', (req, res) => {
  const ok = memoryStore.deleteMemory(req.params.id);
  res.json({ ok });
});

// Reminders
app.post('/api/reminders', (req, res) => {
  const schema = z.object({
    title: z.string().min(1),
    due: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Título inválido' });
    return;
  }
  const dueIso = parseDueTime(parsed.data.due);
  const item = memoryStore.addReminder(parsed.data.title, dueIso);
  res.json({ reminder: item });
});

app.patch('/api/reminders/:id/complete', (req, res) => {
  const updated = memoryStore.completeReminder(req.params.id);
  res.json({ reminder: updated });
});

app.delete('/api/reminders/:id', (req, res) => {
  const ok = memoryStore.deleteReminder(req.params.id);
  res.json({ ok });
});

// Notes
app.post('/api/notes', (req, res) => {
  const schema = z.object({
    title: z.string().min(1),
    content: z.string().min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Nota inválida' });
    return;
  }
  const note = memoryStore.addNote(parsed.data.title, parsed.data.content);
  res.json({ note });
});

app.delete('/api/notes/:id', (req, res) => {
  const ok = memoryStore.deleteNote(req.params.id);
  res.json({ ok });
});

// Profile & LLM Config
app.post('/api/config', (req, res) => {
  const { profile, runtime } = req.body as {
    profile?: Partial<ReturnType<typeof memoryStore.getProfile>>;
    runtime?: Partial<ReturnType<typeof memoryStore.getRuntimeConfig>>;
  };
  if (profile) {
    memoryStore.updateProfile(profile);
  }
  if (runtime) {
    memoryStore.updateRuntimeConfig(runtime);
  }
  res.json({
    profile: memoryStore.getProfile(),
    provider: memoryStore.getRuntimeConfig().provider,
  });
});

// WhatsApp
app.get('/api/whatsapp/status', (_req, res) => {
  res.json({
    ...whatsappService.getStatus(),
    messages: whatsappService.getRecentMessages(15),
  });
});

app.post('/api/whatsapp/connect', async (_req, res) => {
  try {
    const status = await whatsappService.connect();
    res.json(status);
  } catch (err) {
    console.error('WhatsApp connect error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : String(err),
      status: whatsappService.getStatus(),
    });
  }
});

app.post('/api/whatsapp/disconnect', async (_req, res) => {
  const status = await whatsappService.disconnect();
  res.json(status);
});

// Serve built frontend in production (Docker)
const publicDir = path.resolve(__dirname, '../public');
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });
}

server.listen(PORT, () => {
  console.log(`🤖 J.A.R.V.I.S. Core listening on http://localhost:${PORT}`);
});
