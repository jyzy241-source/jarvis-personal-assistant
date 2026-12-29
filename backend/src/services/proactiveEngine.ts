import crypto from 'crypto';
import { memoryStore } from './memoryStore';
import { generateBriefingText } from './agentBrain';
import { ProactiveEvent } from '../types';

type BroadcastFn = (event: ProactiveEvent) => void;

export class ProactiveEngine {
  private intervalId: NodeJS.Timeout | null = null;
  private broadcast: BroadcastFn;

  constructor(broadcast: BroadcastFn) {
    this.broadcast = broadcast;
  }

  start(): void {
    if (this.intervalId) return;
    // Check every 10 seconds for due reminders & periodic briefings
    this.intervalId = setInterval(() => {
      void this.tick();
    }, 10_000);
    console.log('⚡ J.A.R.V.I.S. Proactive Engine online');
  }

  stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  async tick(): Promise<void> {
    const profile = memoryStore.getProfile();
    if (!profile.proactiveEnabled) return;

    const now = Date.now();
    const reminders = memoryStore.listReminders(false);

    // 1. Check due reminders
    for (const rem of reminders) {
      if (!rem.notified && new Date(rem.dueAt).getTime() <= now) {
        memoryStore.markReminderNotified(rem.id);
        const msg = `Recordatorio, ${profile.title}: ${rem.title}.`;
        memoryStore.addMessage('proactive', msg);
        this.broadcast({
          id: `pro-${crypto.randomUUID().slice(0, 8)}`,
          type: 'reminder_due',
          title: 'Recordatorio Activo',
          message: msg,
          timestamp: new Date().toISOString(),
          speak: true,
        });
      }
    }

    // 2. Periodic proactive check-in / briefing
    const state = memoryStore.getState();
    const intervalMs = Math.max(5, profile.proactiveIntervalMinutes) * 60 * 1000;
    const lastBrief = state.lastBriefingAt ? new Date(state.lastBriefingAt).getTime() : 0;

    if (lastBrief > 0 && now - lastBrief >= intervalMs && reminders.length > 0) {
      memoryStore.setLastBriefingAt(new Date().toISOString());
      const msg = await generateBriefingText();
      memoryStore.addMessage('proactive', msg);
      this.broadcast({
        id: `pro-${crypto.randomUUID().slice(0, 8)}`,
        type: 'briefing',
        title: 'Actualización Proactiva',
        message: msg,
        timestamp: new Date().toISOString(),
        speak: false,
      });
    }
  }

  async triggerBriefing(): Promise<ProactiveEvent> {
    const msg = await generateBriefingText();
    memoryStore.setLastBriefingAt(new Date().toISOString());
    memoryStore.addMessage('proactive', msg);
    const event: ProactiveEvent = {
      id: `pro-${crypto.randomUUID().slice(0, 8)}`,
      type: 'briefing',
      title: 'Reporte de Estado J.A.R.V.I.S.',
      message: msg,
      timestamp: new Date().toISOString(),
      speak: true,
    };
    this.broadcast(event);
    return event;
  }
}
