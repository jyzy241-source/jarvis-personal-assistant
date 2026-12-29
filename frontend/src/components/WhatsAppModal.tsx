import React from 'react';
import { MessageSquare, Power, QrCode, RefreshCw, X } from 'lucide-react';

export interface WhatsAppStatusState {
  status: 'disconnected' | 'connecting' | 'qr_ready' | 'connected';
  qrDataUrl: string | null;
  phone: string | null;
  recentCount: number;
  lastError: string | null;
}

interface WhatsAppModalProps {
  wa: WhatsAppStatusState;
  onClose: () => void;
  onConnect: () => Promise<void>;
  onDisconnect: () => Promise<void>;
}

export const WhatsAppModal: React.FC<WhatsAppModalProps> = ({
  wa,
  onClose,
  onConnect,
  onDisconnect,
}) => {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.82)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 50,
        padding: 16,
      }}
    >
      <div
        className="hud-panel"
        style={{
          width: '100%',
          maxWidth: 420,
          padding: 20,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div
            className="hud-title"
            style={{
              fontSize: 14,
              color: '#10b981',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <MessageSquare size={16} /> Enlace WhatsApp J.A.R.V.I.S.
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}
          >
            <X size={18} />
          </button>
        </div>

        <div
          style={{
            background: 'rgba(15, 23, 42, 0.8)',
            border: '1px solid rgba(34, 211, 238, 0.2)',
            borderRadius: 10,
            padding: 16,
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 10,
          }}
        >
          {wa.status === 'connected' ? (
            <>
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: '50%',
                  background: 'rgba(16, 185, 129, 0.2)',
                  border: '2px solid #10b981',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#10b981',
                }}
              >
                <MessageSquare size={22} />
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#10b981' }}>
                WhatsApp Conectado ({wa.phone})
              </div>
              <p style={{ fontSize: 12, color: '#94a3b8', margin: 0 }}>
                Ya puedes pedirle a Jarvis: <em>"Lee mis mensajes de WhatsApp"</em> o{' '}
                <em>"Manda un WhatsApp a 1809... diciendo ..."</em>.
              </p>
            </>
          ) : wa.status === 'qr_ready' && wa.qrDataUrl ? (
            <>
              <div style={{ fontSize: 12, color: '#22d3ee', fontWeight: 600 }}>
                Escanea este código QR en WhatsApp → Dispositivos vinculados
              </div>
              <img
                src={wa.qrDataUrl}
                alt="Código QR WhatsApp"
                style={{
                  width: 220,
                  height: 220,
                  borderRadius: 10,
                  background: '#fff',
                  padding: 8,
                }}
              />
            </>
          ) : wa.status === 'connecting' ? (
            <>
              <RefreshCw size={28} color="#22d3ee" className="reactor-ring-outer" />
              <div style={{ fontSize: 13, color: '#cbd5e1' }}>Generando código QR...</div>
            </>
          ) : (
            <>
              <QrCode size={42} color="#64748b" />
              <div style={{ fontSize: 13, color: '#cbd5e1' }}>WhatsApp desconectado</div>
              <p style={{ fontSize: 12, color: '#64748b', margin: 0 }}>
                Haz clic abajo para generar un código QR y vincular tu WhatsApp con Jarvis.
              </p>
            </>
          )}

          {wa.lastError && (
            <div style={{ fontSize: 11, color: '#f59e0b' }}>{wa.lastError}</div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          {wa.status === 'connected' ? (
            <button
              type="button"
              onClick={() => void onDisconnect()}
              style={{
                background: 'rgba(244, 63, 94, 0.16)',
                border: '1px solid rgba(244, 63, 94, 0.4)',
                color: '#fda4af',
                borderRadius: 8,
                padding: '8px 14px',
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Power size={14} /> Desconectar
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void onConnect()}
              disabled={wa.status === 'connecting'}
              style={{
                background: 'linear-gradient(135deg, #10b981, #059669)',
                border: 'none',
                color: '#fff',
                borderRadius: 8,
                padding: '8px 16px',
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <QrCode size={14} /> {wa.status === 'qr_ready' ? 'Esperando escaneo...' : 'Generar QR WhatsApp'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
