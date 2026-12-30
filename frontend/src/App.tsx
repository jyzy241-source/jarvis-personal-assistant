import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Bell,
  Brain,
  Check,
  Clock,
  Mic,
  Plus,
  Send,
  Settings,
  Sparkles,
  StickyNote,
  Trash2,
  Volume2,
  VolumeX,
  Wrench,
  Zap,
  RotateCcw,
  MessageSquare,
} from 'lucide-react';
import { ArcReactor } from './components/ArcReactor';
import { SettingsModal } from './components/SettingsModal';
import { WhatsAppModal, WhatsAppStatusState } from './components/WhatsAppModal';
import {
  ChatMessage,
  ConfigSummary,
  CoreStatus,
  MemoryItem,
  NoteItem,
  ReminderItem,
  UserProfile,
} from './types';

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: {
    [index: number]: {
      [index: number]: { transcript: string };
      isFinal: boolean;
    };
    length: number;
  };
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

const QUICK_PROMPTS = [
  'Dame mi briefing del día',
  '¿Cómo está el clima?',
  'Recuérdame revisar mi proyecto en 1 minuto',
  'Recuerda que prefiero TypeScript y NestJS',
  'Busca qué es un agente autónomo',
  'Calcula (1850 * 1.18) / 12',
];

export default function App() {
  const [profile, setProfile] = useState<UserProfile>({
    name: 'Señor',
    title: 'Señor',
    city: 'Santo Domingo',
    language: 'es',
    proactiveEnabled: true,
    proactiveIntervalMinutes: 30,
  });
  const [config, setConfig] = useState<ConfigSummary>({
    provider: 'builtin',
    openaiModel: 'gpt-4o-mini',
    geminiModel: 'gemini-3.5-flash-lite',
    ollamaBaseUrl: '',
    ollamaModel: 'llama3.2',
    hasOpenaiKey: false,
    hasGeminiKey: false,
  });
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [input, setInput] = useState('');
  const [status, setStatus] = useState<CoreStatus>('idle');
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showWhatsApp, setShowWhatsApp] = useState(false);
  const [waStatus, setWaStatus] = useState<WhatsAppStatusState>({
    status: 'disconnected',
    qrDataUrl: null,
    phone: null,
    recentCount: 0,
    lastError: null,
  });
  const [rightTab, setRightTab] = useState<'memories' | 'notes'>('memories');
  const [newMemoryText, setNewMemoryText] = useState('');
  const [newReminderText, setNewReminderText] = useState('');
  const [newReminderDue, setNewReminderDue] = useState('en 5 minutos');
  const [clock, setClock] = useState(() => new Date());

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const wakeWordEnabledRef = useRef(true);
  const wakeArmedRef = useRef(false);
  const recognitionStartingRef = useRef(false);
  const voiceEnabledRef = useRef(voiceEnabled);
  voiceEnabledRef.current = voiceEnabled;

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition
    );

  const speakText = useCallback((text: string) => {
    if (!voiceEnabledRef.current || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    const clean = text.replace(/\*\*/g, '').replace(/[•*`#]/g, '');
    window.speechSynthesis.cancel();
    const voices = window.speechSynthesis.getVoices();
    const esVoice = voices.find((v) => v.lang.startsWith('es'));
    const chunks = clean.match(/[^.!?\n]+[.!?]?/g) || [clean];
    const speakChunk = (index: number) => {
      if (index >= chunks.length || !voiceEnabledRef.current) {
        setStatus((prev) => (prev === 'speaking' ? 'idle' : prev));
        return;
      }
      const utterance = new SpeechSynthesisUtterance(chunks[index].trim());
      utterance.lang = 'es-ES';
      utterance.rate = 1.03;
      utterance.pitch = 0.95;
      if (esVoice) utterance.voice = esVoice;
      utterance.onstart = () => setStatus('speaking');
      utterance.onend = () => speakChunk(index + 1);
      utterance.onerror = () => setStatus((prev) => (prev === 'speaking' ? 'idle' : prev));
      window.speechSynthesis.speak(utterance);
    };
    speakChunk(0);
  }, []);

  const loadState = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      if (!res.ok) return;
      const data = await res.json();
      setProfile(data.profile);
      setMemories(data.memories);
      setReminders(data.reminders);
      setNotes(data.notes);
      setMessages(data.messages);
      setConfig(data.config);
    } catch (err) {
      console.error('Error fetching state:', err);
    }
  }, []);

  useEffect(() => {
    void loadState();
    const timer = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(timer);
  }, [loadState]);

  // WebSocket connection for proactive alerts
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    const ws = new WebSocket(wsUrl);

    ws.onopen = () => setWsConnected(true);
    ws.onclose = () => setWsConnected(false);
    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.type === 'proactive' && data.event) {
          const proMsg: ChatMessage = {
            id: data.event.id,
            role: 'proactive',
            content: data.event.message,
            timestamp: data.event.timestamp,
          };
          setMessages((prev) => [...prev, proMsg]);
          void loadState();
          if (data.event.speak) {
            speakText(data.event.message);
          }
        } else if (data.type === 'whatsapp_status' && data.whatsapp) {
          setWaStatus(data.whatsapp);
        }
      } catch {
        // ignore malformed ws message
      }
    };

    return () => ws.close();
  }, [loadState, speakText]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendMessage = useCallback(
    async (textToSend?: string) => {
      const text = (textToSend ?? input).trim();
      if (!text || status === 'thinking') return;

      if (!textToSend) setInput('');
      const optimisticUser: ChatMessage = {
        id: `temp-${Date.now()}`,
        role: 'user',
        content: text,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticUser]);
      setStatus('thinking');

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: text }),
        });
        const data = await res.json();
        const assistantMsg: ChatMessage = {
          id: `ast-${Date.now()}`,
          role: 'assistant',
          content: data.reply || data.error || 'Sin respuesta.',
          timestamp: new Date().toISOString(),
          toolsUsed: data.toolsUsed || [],
        };
        setMessages((prev) => [...prev, assistantMsg]);
        if (data.state) {
          setMemories(data.state.memories);
          setReminders(data.state.reminders);
          setNotes(data.state.notes);
          setProfile(data.state.profile);
        }
        setStatus('idle');
        if (data.reply) speakText(data.reply);
      } catch {
        setStatus('idle');
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'assistant',
            content: 'Error de conexión con el núcleo de J.A.R.V.I.S.',
            timestamp: new Date().toISOString(),
          },
        ]);
      }
    },
    [input, status, speakText]
  );

  const toggleListening = () => {
    if (!speechSupported) return;
    if (status === 'listening') {
      wakeWordEnabledRef.current = false;
      recognitionRef.current?.stop();
      setStatus('idle');
      return;
    }

    const SpeechRec =
      (window as unknown as Record<string, new () => SpeechRecognitionLike>).SpeechRecognition ||
      (window as unknown as Record<string, new () => SpeechRecognitionLike>)
        .webkitSpeechRecognition;

    const recognition = new SpeechRec();
    wakeWordEnabledRef.current = true;
    recognition.lang = 'es-ES';
    recognition.interimResults = true;
    recognition.continuous = true;

    recognition.onresult = (event) => {
      // Cualquier voz del usuario interrumpe inmediatamente la respuesta hablada.
      if ('speechSynthesis' in window && window.speechSynthesis.speaking) {
        window.speechSynthesis.cancel();
      }
      const transcript = Array.from(event.results)
        .slice(event.resultIndex || 0)
        .map((result) => result[0]?.transcript || '')
        .join(' ')
        .trim();
      if (!transcript || !event.results[event.results.length - 1]?.isFinal) return;

      const wakeMatch = transcript.match(/\bjarvis\b[,:;.!\s-]*(.*)$/i);
      if (wakeMatch) {
        const command = wakeMatch[1].trim();
        if (command) {
          wakeArmedRef.current = false;
          void sendMessage(command);
        } else {
          wakeArmedRef.current = true;
          speakText('A sus órdenes.');
        }
        return;
      }

      // En algunos navegadores "Jarvis" y el mandato llegan como resultados
      // separados. En ese caso ejecutamos la siguiente frase.
      if (wakeArmedRef.current) {
        wakeArmedRef.current = false;
        void sendMessage(transcript);
      }
    };
    recognition.onerror = () => {
      recognitionStartingRef.current = false;
      setStatus('idle');
    };
    recognition.onend = () => {
      recognitionStartingRef.current = false;
      if (wakeWordEnabledRef.current) {
        window.setTimeout(() => {
          try {
            recognitionStartingRef.current = true;
            recognition.start();
            setStatus('listening');
          } catch {
            recognitionStartingRef.current = false;
          }
        }, 250);
      } else {
        setStatus((prev) => (prev === 'listening' ? 'idle' : prev));
      }
    };

    recognitionRef.current = recognition;
    setStatus('listening');
    recognition.start();
  };

  // Modo manos libres: intenta activar el micrófono automáticamente. El navegador
  // puede exigir permiso la primera vez; después queda escuchando la palabra clave.
  useEffect(() => {
    if (!speechSupported || recognitionRef.current) return;
    const timer = window.setTimeout(() => toggleListening(), 700);
    return () => window.clearTimeout(timer);
  }, [speechSupported]);

  const triggerBriefing = async () => {
    setStatus('thinking');
    try {
      await fetch('/api/briefing', { method: 'POST' });
    } finally {
      setStatus((prev) => (prev === 'thinking' ? 'idle' : prev));
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemoryText.trim()) return;
    await fetch('/api/memories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: newMemoryText.trim(), category: 'fact' }),
    });
    setNewMemoryText('');
    void loadState();
  };

  const handleDeleteMemory = async (id: string) => {
    await fetch(`/api/memories/${id}`, { method: 'DELETE' });
    void loadState();
  };

  const handleAddReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newReminderText.trim()) return;
    await fetch('/api/reminders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: newReminderText.trim(), due: newReminderDue }),
    });
    setNewReminderText('');
    void loadState();
  };

  const handleCompleteReminder = async (id: string) => {
    await fetch(`/api/reminders/${id}/complete`, { method: 'PATCH' });
    void loadState();
  };

  const handleDeleteReminder = async (id: string) => {
    await fetch(`/api/reminders/${id}`, { method: 'DELETE' });
    void loadState();
  };

  const handleDeleteNote = async (id: string) => {
    await fetch(`/api/notes/${id}`, { method: 'DELETE' });
    void loadState();
  };

  const handleSaveSettings = async (payload: {
    profile: Partial<UserProfile>;
    runtime: Record<string, string>;
  }) => {
    await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    await loadState();
  };

  const handleClearChat = async () => {
    await fetch('/api/chat/clear', { method: 'POST' });
    setMessages([]);
  };

  const pendingReminders = reminders.filter((r) => !r.completed);

  return (
    <div
      style={{
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        padding: 12,
        gap: 12,
      }}
    >
      {/* Top Telemetry Bar */}
      <header
        className="hud-panel"
        style={{
          padding: '10px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 10,
              height: 10,
              borderRadius: '50%',
              background: wsConnected ? '#10b981' : '#f43f5e',
              boxShadow: wsConnected ? '0 0 10px #10b981' : '0 0 10px #f43f5e',
            }}
          />
          <div>
            <div className="hud-title" style={{ fontSize: 16, fontWeight: 800, color: '#22d3ee' }}>
              J.A.R.V.I.S. <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 500 }}>v2.0 // MARK VII</span>
            </div>
            <div style={{ fontSize: 11, color: '#64748b' }}>
              Usuario: <span style={{ color: '#cbd5e1' }}>{profile.name}</span> · Ciudad:{' '}
              <span style={{ color: '#cbd5e1' }}>{profile.city}</span> · Cerebro:{' '}
              <span style={{ color: '#22d3ee', textTransform: 'uppercase' }}>{config.provider}</span>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            className="mono"
            style={{
              fontSize: 12,
              color: '#38bdf8',
              background: 'rgba(15,23,42,0.7)',
              padding: '5px 10px',
              borderRadius: 8,
              border: '1px solid rgba(34,211,238,0.2)',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Clock size={13} />
            {clock.toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </div>

          <button
            type="button"
            onClick={() => setShowWhatsApp(true)}
            style={{
              background:
                waStatus.status === 'connected'
                  ? 'rgba(16, 185, 129, 0.16)'
                  : 'rgba(15, 23, 42, 0.8)',
              border: `1px solid ${
                waStatus.status === 'connected'
                  ? 'rgba(16, 185, 129, 0.45)'
                  : 'rgba(34, 211, 238, 0.25)'
              }`,
              color: waStatus.status === 'connected' ? '#10b981' : '#cbd5e1',
              borderRadius: 8,
              padding: '6px 11px',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <MessageSquare size={13} />
            {waStatus.status === 'connected' ? 'WhatsApp ON' : 'WhatsApp'}
          </button>

          <button
            type="button"
            onClick={triggerBriefing}
            style={{
              background: 'rgba(34, 211, 238, 0.12)',
              border: '1px solid rgba(34, 211, 238, 0.35)',
              color: '#22d3ee',
              borderRadius: 8,
              padding: '6px 12px',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Zap size={13} /> Briefing
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !voiceEnabled;
              setVoiceEnabled(next);
              if (!next && 'speechSynthesis' in window) window.speechSynthesis.cancel();
            }}
            title={voiceEnabled ? 'Silenciar voz' : 'Activar voz'}
            style={{
              background: voiceEnabled ? 'rgba(16, 185, 129, 0.14)' : 'rgba(100, 116, 139, 0.15)',
              border: `1px solid ${voiceEnabled ? 'rgba(16, 185, 129, 0.4)' : 'rgba(148,163,184,0.25)'}`,
              color: voiceEnabled ? '#10b981' : '#94a3b8',
              borderRadius: 8,
              padding: '6px 10px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 12,
            }}
          >
            {voiceEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>

          <button
            type="button"
            onClick={() => setShowSettings(true)}
            title="Configuración"
            style={{
              background: 'rgba(15, 23, 42, 0.8)',
              border: '1px solid rgba(34, 211, 238, 0.25)',
              color: '#cbd5e1',
              borderRadius: 8,
              padding: '6px 10px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <Settings size={15} />
          </button>
        </div>
      </header>

      {/* Main 3-Column Command Center */}
      <main
        style={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: '290px 1fr 310px',
          gap: 12,
        }}
      >
        {/* LEFT COLUMN: Arc Reactor + Reminders */}
        <section
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            minHeight: 0,
          }}
        >
          <div
            className="hud-panel"
            style={{
              padding: 18,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <ArcReactor
              status={status}
              onToggleListen={toggleListening}
              speechSupported={speechSupported}
            />
          </div>

          <div
            className="hud-panel"
            style={{
              flex: 1,
              minHeight: 0,
              padding: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div className="hud-title" style={{ fontSize: 12, color: '#22d3ee', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Bell size={14} /> Recordatorios ({pendingReminders.length})
              </div>
              <span style={{ fontSize: 10, color: '#10b981' }}>PROACTIVO ON</span>
            </div>

            <form onSubmit={handleAddReminder} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <input
                value={newReminderText}
                onChange={(e) => setNewReminderText(e.target.value)}
                placeholder="Nuevo recordatorio..."
                style={{
                  background: 'rgba(15,23,42,0.8)',
                  border: '1px solid rgba(34,211,238,0.2)',
                  borderRadius: 6,
                  padding: '6px 8px',
                  color: '#e2e8f0',
                  fontSize: 12,
                  outline: 'none',
                }}
              />
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  value={newReminderDue}
                  onChange={(e) => setNewReminderDue(e.target.value)}
                  placeholder="ej. en 5 min"
                  style={{
                    flex: 1,
                    background: 'rgba(15,23,42,0.8)',
                    border: '1px solid rgba(34,211,238,0.2)',
                    borderRadius: 6,
                    padding: '5px 8px',
                    color: '#94a3b8',
                    fontSize: 11,
                    outline: 'none',
                  }}
                />
                <button
                  type="submit"
                  style={{
                    background: 'rgba(34,211,238,0.18)',
                    border: '1px solid rgba(34,211,238,0.4)',
                    color: '#22d3ee',
                    borderRadius: 6,
                    padding: '5px 10px',
                    cursor: 'pointer',
                    fontSize: 11,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <Plus size={12} /> Crear
                </button>
              </div>
            </form>

            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {reminders.length === 0 ? (
                <div style={{ fontSize: 12, color: '#64748b', textAlign: 'center', marginTop: 20 }}>
                  Sin recordatorios programados.
                </div>
              ) : (
                reminders.map((rem) => (
                  <div
                    key={rem.id}
                    style={{
                      background: rem.completed ? 'rgba(15,23,42,0.4)' : 'rgba(15,23,42,0.75)',
                      border: `1px solid ${
                        rem.completed ? 'rgba(148,163,184,0.15)' : 'rgba(34,211,238,0.2)'
                      }`,
                      borderRadius: 8,
                      padding: '8px 10px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      opacity: rem.completed ? 0.55 : 1,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 12,
                          color: '#e2e8f0',
                          textDecoration: rem.completed ? 'line-through' : 'none',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {rem.title}
                      </div>
                      <div className="mono" style={{ fontSize: 10, color: '#38bdf8' }}>
                        {new Date(rem.dueAt).toLocaleTimeString('es-DO', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {!rem.completed && (
                        <button
                          type="button"
                          onClick={() => handleCompleteReminder(rem.id)}
                          title="Completar"
                          style={{
                            background: 'rgba(16,185,129,0.15)',
                            border: 'none',
                            color: '#10b981',
                            borderRadius: 5,
                            padding: 4,
                            cursor: 'pointer',
                          }}
                        >
                          <Check size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteReminder(rem.id)}
                        title="Eliminar"
                        style={{
                          background: 'rgba(244,63,94,0.12)',
                          border: 'none',
                          color: '#f43f5e',
                          borderRadius: 5,
                          padding: 4,
                          cursor: 'pointer',
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        {/* CENTER COLUMN: Conversation HUD */}
        <section
          className="hud-panel"
          style={{
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            padding: 16,
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div className="hud-title" style={{ fontSize: 12, color: '#22d3ee', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Sparkles size={14} /> Terminal de Comando Neuronal
            </div>
            <button
              type="button"
              onClick={handleClearChat}
              style={{
                background: 'transparent',
                border: '1px solid rgba(148,163,184,0.2)',
                color: '#94a3b8',
                borderRadius: 6,
                padding: '4px 8px',
                fontSize: 11,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <RotateCcw size={11} /> Limpiar
            </button>
          </div>

          {/* Messages */}
          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              paddingRight: 4,
            }}
          >
            {messages.length === 0 && (
              <div
                style={{
                  margin: 'auto',
                  textAlign: 'center',
                  maxWidth: 460,
                  color: '#94a3b8',
                }}
              >
                <div className="hud-title" style={{ fontSize: 18, color: '#22d3ee', marginBottom: 8 }}>
                  Sistemas J.A.R.V.I.S. Listos
                </div>
                <p style={{ fontSize: 13, lineHeight: 1.5, margin: '0 0 14px' }}>
                  Habla por micrófono o escribe abajo. Tengo memoria persistente, herramientas en tiempo real y alertas proactivas activadas.
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void sendMessage(q)}
                      style={{
                        background: 'rgba(34,211,238,0.08)',
                        border: '1px solid rgba(34,211,238,0.25)',
                        color: '#bae6fd',
                        borderRadius: 999,
                        padding: '6px 12px',
                        fontSize: 11,
                        cursor: 'pointer',
                      }}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => {
              const isUser = m.role === 'user';
              const isProactive = m.role === 'proactive';
              return (
                <div
                  key={m.id}
                  style={{
                    alignSelf: isUser ? 'flex-end' : 'flex-start',
                    maxWidth: '82%',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div
                    style={{
                      fontSize: 10,
                      color: isProactive ? '#f59e0b' : isUser ? '#94a3b8' : '#22d3ee',
                      textAlign: isUser ? 'right' : 'left',
                      fontWeight: 600,
                      letterSpacing: '0.05em',
                    }}
                  >
                    {isProactive
                      ? '⚡ ALERTA PROACTIVA J.A.R.V.I.S.'
                      : isUser
                      ? profile.name.toUpperCase()
                      : 'J.A.R.V.I.S.'}{' '}
                    ·{' '}
                    <span className="mono" style={{ fontWeight: 400, opacity: 0.7 }}>
                      {new Date(m.timestamp).toLocaleTimeString('es-DO', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  <div
                    style={{
                      padding: '10px 14px',
                      borderRadius: 12,
                      fontSize: 13.5,
                      lineHeight: 1.55,
                      whiteSpace: 'pre-wrap',
                      background: isUser
                        ? 'rgba(14, 165, 233, 0.18)'
                        : isProactive
                        ? 'rgba(245, 158, 11, 0.12)'
                        : 'rgba(15, 23, 42, 0.85)',
                      border: `1px solid ${
                        isUser
                          ? 'rgba(56, 189, 248, 0.35)'
                          : isProactive
                          ? 'rgba(245, 158, 11, 0.4)'
                          : 'rgba(34, 211, 238, 0.22)'
                      }`,
                      color: '#f1f5f9',
                    }}
                  >
                    {m.content}
                  </div>

                  {m.toolsUsed && m.toolsUsed.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                      {m.toolsUsed.map((t, idx) => (
                        <span
                          key={`${t.tool}-${idx}`}
                          className="mono"
                          title={t.output}
                          style={{
                            fontSize: 10,
                            color: '#10b981',
                            background: 'rgba(16, 185, 129, 0.1)',
                            border: '1px solid rgba(16, 185, 129, 0.3)',
                            padding: '2px 7px',
                            borderRadius: 6,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          <Wrench size={10} /> {t.tool} ({t.durationMs}ms)
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            style={{
              display: 'flex',
              gap: 8,
              alignItems: 'center',
              background: 'rgba(15, 23, 42, 0.9)',
              border: '1px solid rgba(34, 211, 238, 0.3)',
              borderRadius: 10,
              padding: '6px 8px',
            }}
          >
            <button
              type="button"
              onClick={toggleListening}
              disabled={!speechSupported}
              title="Hablar"
              style={{
                background: status === 'listening' ? 'rgba(16,185,129,0.25)' : 'transparent',
                border: 'none',
                color: status === 'listening' ? '#10b981' : '#22d3ee',
                cursor: speechSupported ? 'pointer' : 'not-allowed',
                padding: 6,
                borderRadius: 8,
                display: 'flex',
              }}
            >
              <Mic size={18} />
            </button>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Escribe o dicta un comando para J.A.R.V.I.S..."
              style={{
                flex: 1,
                background: 'transparent',
                border: 'none',
                color: '#f8fafc',
                fontSize: 13.5,
                outline: 'none',
              }}
            />
            <button
              type="submit"
              disabled={!input.trim() || status === 'thinking'}
              style={{
                background: 'linear-gradient(135deg, #06b6d4, #0284c7)',
                border: 'none',
                color: '#fff',
                borderRadius: 8,
                padding: '8px 14px',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: 12,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                opacity: !input.trim() || status === 'thinking' ? 0.5 : 1,
              }}
            >
              <Send size={14} /> Enviar
            </button>
          </form>
        </section>

        {/* RIGHT COLUMN: Memory Vault & Notes */}
        <section
          className="hud-panel"
          style={{
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            padding: 14,
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              onClick={() => setRightTab('memories')}
              style={{
                flex: 1,
                background:
                  rightTab === 'memories' ? 'rgba(34,211,238,0.16)' : 'rgba(15,23,42,0.5)',
                border: `1px solid ${
                  rightTab === 'memories' ? 'rgba(34,211,238,0.45)' : 'rgba(148,163,184,0.15)'
                }`,
                color: rightTab === 'memories' ? '#22d3ee' : '#94a3b8',
                borderRadius: 8,
                padding: '7px 8px',
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
              }}
            >
              <Brain size={13} /> Memoria ({memories.length})
            </button>
            <button
              type="button"
              onClick={() => setRightTab('notes')}
              style={{
                flex: 1,
                background: rightTab === 'notes' ? 'rgba(34,211,238,0.16)' : 'rgba(15,23,42,0.5)',
                border: `1px solid ${
                  rightTab === 'notes' ? 'rgba(34,211,238,0.45)' : 'rgba(148,163,184,0.15)'
                }`,
                color: rightTab === 'notes' ? '#22d3ee' : '#94a3b8',
                borderRadius: 8,
                padding: '7px 8px',
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
              }}
            >
              <StickyNote size={13} /> Notas ({notes.length})
            </button>
          </div>

          {rightTab === 'memories' ? (
            <>
              <form onSubmit={handleAddMemory} style={{ display: 'flex', gap: 6 }}>
                <input
                  value={newMemoryText}
                  onChange={(e) => setNewMemoryText(e.target.value)}
                  placeholder="Agregar recuerdo manual..."
                  style={{
                    flex: 1,
                    background: 'rgba(15,23,42,0.8)',
                    border: '1px solid rgba(34,211,238,0.2)',
                    borderRadius: 6,
                    padding: '6px 8px',
                    color: '#e2e8f0',
                    fontSize: 12,
                    outline: 'none',
                  }}
                />
                <button
                  type="submit"
                  style={{
                    background: 'rgba(34,211,238,0.18)',
                    border: '1px solid rgba(34,211,238,0.4)',
                    color: '#22d3ee',
                    borderRadius: 6,
                    padding: '0 10px',
                    cursor: 'pointer',
                  }}
                >
                  <Plus size={14} />
                </button>
              </form>

              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {memories.map((mem) => (
                  <div
                    key={mem.id}
                    style={{
                      background: 'rgba(15,23,42,0.72)',
                      border: '1px solid rgba(34,211,238,0.18)',
                      borderRadius: 8,
                      padding: '8px 10px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span
                        className="mono"
                        style={{
                          fontSize: 9,
                          textTransform: 'uppercase',
                          color: '#38bdf8',
                          background: 'rgba(56,189,248,0.12)',
                          padding: '2px 6px',
                          borderRadius: 4,
                        }}
                      >
                        {mem.category}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteMemory(mem.id)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: '#64748b',
                          cursor: 'pointer',
                          padding: 2,
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <div style={{ fontSize: 12, color: '#e2e8f0', lineHeight: 1.4 }}>{mem.content}</div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {notes.length === 0 ? (
                <div style={{ fontSize: 12, color: '#64748b', textAlign: 'center', marginTop: 24 }}>
                  Pídele a Jarvis: "Crea una nota sobre..."
                </div>
              ) : (
                notes.map((n) => (
                  <div
                    key={n.id}
                    style={{
                      background: 'rgba(15,23,42,0.72)',
                      border: '1px solid rgba(34,211,238,0.18)',
                      borderRadius: 8,
                      padding: '8px 10px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <strong style={{ fontSize: 12, color: '#22d3ee' }}>{n.title}</strong>
                      <button
                        type="button"
                        onClick={() => handleDeleteNote(n.id)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: '#64748b',
                          cursor: 'pointer',
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <div style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.4 }}>{n.content}</div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </main>

      {showSettings && (
        <SettingsModal
          profile={profile}
          config={config}
          onClose={() => setShowSettings(false)}
          onSave={handleSaveSettings}
        />
      )}

      {showWhatsApp && (
        <WhatsAppModal
          wa={waStatus}
          onClose={() => setShowWhatsApp(false)}
          onConnect={async () => {
            const res = await fetch('/api/whatsapp/connect', { method: 'POST' });
            const data = await res.json().catch(() => null);
            if (!res.ok) {
              setWaStatus((current) => ({
                ...current,
                status: 'disconnected',
                lastError: data?.error || `No se pudo iniciar WhatsApp (${res.status}).`,
              }));
              return;
            }
            setWaStatus(data);
            // El QR llega unos milisegundos después mediante Baileys/WebSocket.
            // Consultamos también por HTTP para que funcione aunque el WebSocket
            // del navegador todavía no se haya conectado.
            for (let attempt = 0; attempt < 12; attempt += 1) {
              await new Promise((resolve) => window.setTimeout(resolve, 1000));
              const statusRes = await fetch('/api/whatsapp/status');
              if (!statusRes.ok) continue;
              const status = await statusRes.json();
              setWaStatus(status);
              if (status.status === 'qr_ready' || status.status === 'connected' || status.lastError) break;
            }
          }}
          onDisconnect={async () => {
            const res = await fetch('/api/whatsapp/disconnect', { method: 'POST' });
            if (res.ok) setWaStatus(await res.json());
          }}
        />
      )}
    </div>
  );
}
