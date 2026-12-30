import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  ChatMessage,
  JarvisDatabase,
  MemoryItem,
  NoteItem,
  ReminderItem,
  RuntimeConfig,
  ToolExecutionLog,
  UserProfile,
} from '../types';

const DATA_DIR = path.resolve(__dirname, '../../data');
const DB_FILE = path.join(DATA_DIR, 'jarvis-memory.json');

const DEFAULT_DB: JarvisDatabase = {
  profile: {
    name: 'Señor',
    title: 'Señor',
    city: process.env.USER_CITY || 'Santo Domingo',
    language: 'es',
    proactiveEnabled: true,
    proactiveIntervalMinutes: 30,
  },
  memories: [
    {
      id: 'mem-init-1',
      content: 'El usuario es desarrollador Full-Stack (Node.js, TypeScript, React, React Native, NestJS, Python, Java, Docker).',
      category: 'personal',
      tags: ['stack', 'perfil', 'desarrollo'],
      createdAt: new Date().toISOString(),
    },
  ],
  reminders: [],
  notes: [],
  messages: [],
};

export class MemoryStore {
  private db: JarvisDatabase;
  private runtimeConfig: RuntimeConfig;

  constructor() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    this.db = this.load();
    this.runtimeConfig = this.detectInitialConfig();
  }

  private detectInitialConfig(): RuntimeConfig {
    if (process.env.OPENAI_API_KEY) {
      return {
        provider: 'openai',
        openaiApiKey: process.env.OPENAI_API_KEY,
        openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      };
    }
    if (process.env.GEMINI_API_KEY) {
      return {
        provider: 'gemini',
        geminiApiKey: process.env.GEMINI_API_KEY,
        geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
      };
    }
    if (process.env.OLLAMA_BASE_URL) {
      return {
        provider: 'ollama',
        ollamaBaseUrl: process.env.OLLAMA_BASE_URL,
        ollamaModel: process.env.OLLAMA_MODEL || 'llama3.2',
      };
    }
    return { provider: 'builtin' };
  }

  private load(): JarvisDatabase {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<JarvisDatabase>;
        return {
          ...DEFAULT_DB,
          ...parsed,
          profile: { ...DEFAULT_DB.profile, ...(parsed.profile || {}) },
          memories: parsed.memories || DEFAULT_DB.memories,
          reminders: parsed.reminders || [],
          notes: parsed.notes || [],
          messages: parsed.messages || [],
        };
      }
    } catch (err) {
      console.error('Error loading Jarvis memory DB, using defaults:', err);
    }
    this.saveSync(DEFAULT_DB);
    return structuredClone(DEFAULT_DB);
  }

  private saveSync(data: JarvisDatabase = this.db): void {
    const tmpFile = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpFile, DB_FILE);
  }

  getState(): JarvisDatabase {
    return this.db;
  }

  getProfile(): UserProfile {
    return this.db.profile;
  }

  updateProfile(partial: Partial<UserProfile>): UserProfile {
    this.db.profile = { ...this.db.profile, ...partial };
    this.saveSync();
    return this.db.profile;
  }

  getRuntimeConfig(): RuntimeConfig {
    return this.runtimeConfig;
  }

  updateRuntimeConfig(partial: Partial<RuntimeConfig>): RuntimeConfig {
    this.runtimeConfig = { ...this.runtimeConfig, ...partial };
    return this.runtimeConfig;
  }

  // --- Memories ---
  listMemories(): MemoryItem[] {
    return this.db.memories;
  }

  addMemory(content: string, category: MemoryItem['category'] = 'fact', tags: string[] = []): MemoryItem {
    const item: MemoryItem = {
      id: `mem-${crypto.randomUUID().slice(0, 8)}`,
      content: content.trim(),
      category,
      tags,
      createdAt: new Date().toISOString(),
    };
    this.db.memories.unshift(item);
    this.saveSync();
    return item;
  }

  searchMemories(query: string): MemoryItem[] {
    const q = query.toLowerCase().trim();
    if (!q) return this.db.memories.slice(0, 10);
    return this.db.memories.filter(
      (m) =>
        m.content.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q))
    );
  }

  deleteMemory(id: string): boolean {
    const before = this.db.memories.length;
    this.db.memories = this.db.memories.filter((m) => m.id !== id);
    if (this.db.memories.length !== before) {
      this.saveSync();
      return true;
    }
    return false;
  }

  // --- Reminders ---
  listReminders(includeCompleted = true): ReminderItem[] {
    const items = includeCompleted
      ? this.db.reminders
      : this.db.reminders.filter((r) => !r.completed);
    return [...items].sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());
  }

  addReminder(title: string, dueAtIso: string): ReminderItem {
    const item: ReminderItem = {
      id: `rem-${crypto.randomUUID().slice(0, 8)}`,
      title: title.trim(),
      dueAt: dueAtIso,
      completed: false,
      notified: false,
      createdAt: new Date().toISOString(),
    };
    this.db.reminders.push(item);
    this.saveSync();
    return item;
  }

  completeReminder(id: string): ReminderItem | null {
    const item = this.db.reminders.find((r) => r.id === id);
    if (!item) return null;
    item.completed = true;
    this.saveSync();
    return item;
  }

  markReminderNotified(id: string): void {
    const item = this.db.reminders.find((r) => r.id === id);
    if (item) {
      item.notified = true;
      this.saveSync();
    }
  }

  deleteReminder(id: string): boolean {
    const before = this.db.reminders.length;
    this.db.reminders = this.db.reminders.filter((r) => r.id !== id);
    if (this.db.reminders.length !== before) {
      this.saveSync();
      return true;
    }
    return false;
  }

  // --- Notes ---
  listNotes(): NoteItem[] {
    return this.db.notes;
  }

  addNote(title: string, content: string): NoteItem {
    const item: NoteItem = {
      id: `note-${crypto.randomUUID().slice(0, 8)}`,
      title: title.trim(),
      content: content.trim(),
      createdAt: new Date().toISOString(),
    };
    this.db.notes.unshift(item);
    this.saveSync();
    return item;
  }

  deleteNote(id: string): boolean {
    const before = this.db.notes.length;
    this.db.notes = this.db.notes.filter((n) => n.id !== id);
    if (this.db.notes.length !== before) {
      this.saveSync();
      return true;
    }
    return false;
  }

  // --- Chat History ---
  getMessages(limit = 50): ChatMessage[] {
    return this.db.messages.slice(-limit);
  }

  addMessage(
    role: ChatMessage['role'],
    content: string,
    toolsUsed?: ToolExecutionLog[]
  ): ChatMessage {
    const msg: ChatMessage = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      role,
      content,
      timestamp: new Date().toISOString(),
      toolsUsed,
    };
    this.db.messages.push(msg);
    if (this.db.messages.length > 200) {
      this.db.messages = this.db.messages.slice(-200);
    }
    this.saveSync();
    return msg;
  }

  clearMessages(): void {
    this.db.messages = [];
    this.saveSync();
  }

  setLastBriefingAt(iso: string): void {
    this.db.lastBriefingAt = iso;
    this.saveSync();
  }
}

export const memoryStore = new MemoryStore();
