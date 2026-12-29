import React from 'react';
import { Mic, MicOff } from 'lucide-react';
import { CoreStatus } from '../types';

interface ArcReactorProps {
  status: CoreStatus;
  onToggleListen: () => void;
  speechSupported: boolean;
}

const STATUS_LABELS: Record<CoreStatus, { label: string; color: string }> = {
  idle: { label: 'EN LÍNEA // ESPERA', color: '#22d3ee' },
  listening: { label: 'ESCUCHANDO VOZ...', color: '#10b981' },
  thinking: { label: 'PROCESANDO...', color: '#f59e0b' },
  speaking: { label: 'TRANSMITIENDO VOZ', color: '#38bdf8' },
};

export const ArcReactor: React.FC<ArcReactorProps> = ({
  status,
  onToggleListen,
  speechSupported,
}) => {
  const { label, color } = STATUS_LABELS[status];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
      <button
        type="button"
        onClick={onToggleListen}
        title={
          speechSupported
            ? status === 'listening'
              ? 'Detener micrófono'
              : 'Hablar con J.A.R.V.I.S.'
            : 'Reconocimiento de voz no soportado en este navegador'
        }
        className={`reactor-${status}`}
        style={{
          position: 'relative',
          width: 148,
          height: 148,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(34,211,238,0.14) 0%, rgba(3,7,18,0.9) 72%)',
          border: `1px solid ${color}55`,
          boxShadow: `0 0 32px ${color}33, inset 0 0 24px ${color}22`,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 0,
          outline: 'none',
          transition: 'box-shadow 0.25s ease, border-color 0.25s ease',
        }}
      >
        <svg
          width="148"
          height="148"
          viewBox="0 0 148 148"
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        >
          <g className="reactor-ring-outer" style={{ transformOrigin: '74px 74px' }}>
            <circle
              cx="74"
              cy="74"
              r="65"
              fill="none"
              stroke={color}
              strokeWidth="1.5"
              strokeDasharray="18 8 6 8"
              opacity="0.7"
            />
          </g>
          <g className="reactor-ring-inner" style={{ transformOrigin: '74px 74px' }}>
            <circle
              cx="74"
              cy="74"
              r="50"
              fill="none"
              stroke={color}
              strokeWidth="2.5"
              strokeDasharray="28 12"
              opacity="0.85"
            />
          </g>
          <circle cx="74" cy="74" r="34" fill="none" stroke={`${color}44`} strokeWidth="1" />
        </svg>

        <div
          className="reactor-core"
          style={{
            width: 58,
            height: 58,
            borderRadius: '50%',
            background: `radial-gradient(circle, ${color}44 0%, ${color}15 70%, transparent 100%)`,
            border: `2px solid ${color}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            boxShadow: `0 0 18px ${color}88`,
          }}
        >
          {status === 'listening' ? (
            <Mic size={24} color={color} />
          ) : speechSupported ? (
            <Mic size={22} color={color} style={{ opacity: 0.85 }} />
          ) : (
            <MicOff size={20} color="#64748b" />
          )}
        </div>
      </button>

      <div style={{ textAlign: 'center' }}>
        <div
          className="hud-title"
          style={{
            fontSize: 11,
            fontWeight: 700,
            color,
            textShadow: `0 0 10px ${color}66`,
          }}
        >
          {label}
        </div>
        <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
          {speechSupported ? 'Clic en el núcleo para hablar' : 'Usa el teclado o Chrome/Edge para voz'}
        </div>
      </div>
    </div>
  );
};
