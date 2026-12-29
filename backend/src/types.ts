export interface MemoryItem {
  id: string;
  content: string;
  category: 'preference' | 'project' | 'personal' | 'fact';
  tags: string[];
  createdAt: string;
}

export interface ReminderItem {
  id: string;
  title: string;
  dueAt: string; // ISO string
  completed: boolean;
  notified: boolean;
  createdAt: string;
}

export interface NoteItem {
  id: string;
  title: string;
  content: string;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'proactive';
  content: string;
  timestamp: string;
  toolsUsed?: ToolExecutionLog[];
}

export interface ToolExecutionLog {
  tool: string;
  input: Record<string, unknown>;
  output: string;
  durationMs: number;
}

export interface UserProfile {
  name: string;
  title: string; // e.g., "Señor", "Jefe", or custom
  city: string;
  language: 'es' | 'en';
  proactiveEnabled: boolean;
  proactiveIntervalMinutes: number;
}

export interface RuntimeConfig {
  provider: 'builtin' | 'openai' | 'gemini' | 'ollama';
  openaiApiKey?: string;
  openaiModel?: string;
  geminiApiKey?: string;
  geminiModel?: string;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
}

export interface JarvisDatabase {
  profile: UserProfile;
  memories: MemoryItem[];
  reminders: ReminderItem[];
  notes: NoteItem[];
  messages: ChatMessage[];
  lastBriefingAt?: string;
}

export interface ProactiveEvent {
  id: string;
  type: 'reminder_due' | 'briefing' | 'insight';
  title: string;
  message: string;
  timestamp: string;
  speak: boolean;
}
