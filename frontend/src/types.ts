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
  dueAt: string;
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

export interface ToolExecutionLog {
  tool: string;
  input: Record<string, unknown>;
  output: string;
  durationMs: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'proactive';
  content: string;
  timestamp: string;
  toolsUsed?: ToolExecutionLog[];
}

export interface UserProfile {
  name: string;
  title: string;
  city: string;
  language: 'es' | 'en';
  proactiveEnabled: boolean;
  proactiveIntervalMinutes: number;
}

export interface ConfigSummary {
  provider: 'builtin' | 'openai' | 'gemini' | 'ollama';
  openaiModel: string;
  geminiModel: string;
  ollamaBaseUrl: string;
  ollamaModel: string;
  hasOpenaiKey: boolean;
  hasGeminiKey: boolean;
}

export interface JarvisStateResponse {
  profile: UserProfile;
  memories: MemoryItem[];
  reminders: ReminderItem[];
  notes: NoteItem[];
  messages: ChatMessage[];
  config: ConfigSummary;
}

export type CoreStatus = 'idle' | 'listening' | 'thinking' | 'speaking';
