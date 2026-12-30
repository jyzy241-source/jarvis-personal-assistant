import React, { useState } from 'react';
import { X, Save, Cpu, User } from 'lucide-react';
import { ConfigSummary, UserProfile } from '../types';

interface SettingsModalProps {
  profile: UserProfile;
  config: ConfigSummary;
  onClose: () => void;
  onSave: (payload: {
    profile: Partial<UserProfile>;
    runtime: Record<string, string>;
  }) => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  profile,
  config,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState(profile.name);
  const [title, setTitle] = useState(profile.title);
  const [city, setCity] = useState(profile.city);
  const [proactiveEnabled, setProactiveEnabled] = useState(profile.proactiveEnabled);
  const [proactiveInterval, setProactiveInterval] = useState(profile.proactiveIntervalMinutes);

  const [provider, setProvider] = useState<ConfigSummary['provider']>(config.provider);
  const [openaiApiKey, setOpenaiApiKey] = useState('');
  const [openaiModel, setOpenaiModel] = useState(config.openaiModel || 'gpt-4o-mini');
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [geminiModel, setGeminiModel] = useState(config.geminiModel || 'gemini-3.5-flash-lite');
  const [ollamaBaseUrl, setOllamaBaseUrl] = useState(
    config.ollamaBaseUrl || 'http://localhost:11434'
  );
  const [ollamaModel, setOllamaModel] = useState(config.ollamaModel || 'llama3.2');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const runtime: Record<string, string> = {
        provider,
        openaiModel,
        geminiModel,
        ollamaBaseUrl,
        ollamaModel,
      };
      if (openaiApiKey.trim()) runtime.openaiApiKey = openaiApiKey.trim();
      if (geminiApiKey.trim()) runtime.geminiApiKey = geminiApiKey.trim();

      await onSave({
        profile: {
          name: name.trim() || 'Señor',
          title: title.trim() || 'Señor',
          city: city.trim() || 'Santo Domingo',
          proactiveEnabled,
          proactiveIntervalMinutes: Number(proactiveInterval) || 30,
        },
        runtime,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    background: 'rgba(15, 23, 42, 0.85)',
    border: '1px solid rgba(34, 211, 238, 0.25)',
    borderRadius: 8,
    padding: '8px 10px',
    color: '#e2e8f0',
    fontSize: 13,
    outline: 'none',
  };

  const labelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: 11,
    color: '#94a3b8',
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
  };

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
      <form
        onSubmit={handleSubmit}
        className="hud-panel"
        style={{
          width: '100%',
          maxWidth: 520,
          maxHeight: '90vh',
          overflowY: 'auto',
          padding: 20,
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="hud-title" style={{ fontSize: 14, color: '#22d3ee', fontWeight: 700 }}>
            Configuración del Núcleo J.A.R.V.I.S.
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              cursor: 'pointer',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Profile */}
        <div
          style={{
            borderTop: '1px solid rgba(34,211,238,0.15)',
            paddingTop: 12,
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 10,
          }}
        >
          <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 6, color: '#22d3ee', fontSize: 12, fontWeight: 600 }}>
            <User size={14} /> Perfil y Proactividad
          </div>
          <div>
            <label style={labelStyle}>Tu Nombre</label>
            <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label style={labelStyle}>Cómo te llama Jarvis</label>
            <input style={inputStyle} value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label style={labelStyle}>Ciudad (Clima)</label>
            <input style={inputStyle} value={city} onChange={(e) => setCity(e.target.value)} />
          </div>
          <div>
            <label style={labelStyle}>Check-in proactivo (min)</label>
            <input
              type="number"
              min={5}
              max={240}
              style={inputStyle}
              value={proactiveInterval}
              onChange={(e) => setProactiveInterval(Number(e.target.value))}
            />
          </div>
          <label
            style={{
              gridColumn: '1 / -1',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 13,
              color: '#cbd5e1',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={proactiveEnabled}
              onChange={(e) => setProactiveEnabled(e.target.checked)}
            />
            Activar motor proactivo (alertas de recordatorios y reportes)
          </label>
        </div>

        {/* LLM Brain */}
        <div
          style={{
            borderTop: '1px solid rgba(34,211,238,0.15)',
            paddingTop: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#22d3ee', fontSize: 12, fontWeight: 600 }}>
            <Cpu size={14} /> Motor Cognitivo (Cerebro)
          </div>
          <div>
            <label style={labelStyle}>Proveedor</label>
            <select
              style={inputStyle}
              value={provider}
              onChange={(e) => setProvider(e.target.value as ConfigSummary['provider'])}
            >
              <option value="builtin">Modo Autónomo Integrado (Sin API Key)</option>
              <option value="openai">OpenAI (GPT-4o / GPT-4o-mini + Tools)</option>
              <option value="gemini">Google Gemini (Flash / Pro + Tools)</option>
              <option value="ollama">Ollama Local (Llama / Qwen / Mistral)</option>
            </select>
          </div>

          {provider === 'openai' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={labelStyle}>
                  OpenAI API Key {config.hasOpenaiKey ? '(Configurada)' : ''}
                </label>
                <input
                  type="password"
                  placeholder={config.hasOpenaiKey ? '•••••••• (dejar vacío para mantener)' : 'sk-...'}
                  style={inputStyle}
                  value={openaiApiKey}
                  onChange={(e) => setOpenaiApiKey(e.target.value)}
                />
              </div>
              <div>
                <label style={labelStyle}>Modelo</label>
                <input
                  style={inputStyle}
                  value={openaiModel}
                  onChange={(e) => setOpenaiModel(e.target.value)}
                />
              </div>
            </div>
          )}

          {provider === 'gemini' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={labelStyle}>
                  Gemini API Key {config.hasGeminiKey ? '(Configurada)' : ''}
                </label>
                <input
                  type="password"
                  placeholder={config.hasGeminiKey ? '•••••••• (dejar vacío para mantener)' : 'AIza...'}
                  style={inputStyle}
                  value={geminiApiKey}
                  onChange={(e) => setGeminiApiKey(e.target.value)}
                />
              </div>
              <div>
                <label style={labelStyle}>Modelo</label>
                <input
                  style={inputStyle}
                  value={geminiModel}
                  onChange={(e) => setGeminiModel(e.target.value)}
                />
              </div>
            </div>
          )}

          {provider === 'ollama' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={labelStyle}>Ollama URL</label>
                <input
                  style={inputStyle}
                  value={ollamaBaseUrl}
                  onChange={(e) => setOllamaBaseUrl(e.target.value)}
                />
              </div>
              <div>
                <label style={labelStyle}>Modelo</label>
                <input
                  style={inputStyle}
                  value={ollamaModel}
                  onChange={(e) => setOllamaModel(e.target.value)}
                />
              </div>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: '1px solid rgba(148,163,184,0.3)',
              color: '#cbd5e1',
              padding: '8px 14px',
              borderRadius: 8,
              cursor: 'pointer',
              fontSize: 13,
            }}
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            style={{
              background: 'linear-gradient(135deg, #06b6d4, #0284c7)',
              border: 'none',
              color: '#fff',
              padding: '8px 16px',
              borderRadius: 8,
              cursor: 'pointer',
              fontSize: 13,
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Save size={14} /> {saving ? 'Guardando...' : 'Guardar Cambios'}
          </button>
        </div>
      </form>
    </div>
  );
};
