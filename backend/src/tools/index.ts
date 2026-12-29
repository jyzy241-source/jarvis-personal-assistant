import { execFile } from 'child_process';
import { promisify } from 'util';
import { memoryStore } from '../services/memoryStore';
import { whatsappService } from '../services/whatsappService';
import { ToolExecutionLog } from '../types';

const execFileAsync = promisify(execFile);

async function runGmailCli(args: string[]): Promise<string> {
  try {
    const { stdout, stderr } = await execFileAsync('gmail', args, { timeout: 15000 });
    return (stdout || stderr || 'OK').trim();
  } catch (err: unknown) {
    const e = err as { stderr?: string; stdout?: string; message?: string };
    throw new Error(e.stderr || e.stdout || e.message || 'Error ejecutando gmail CLI');
  }
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, { type: string; description: string; enum?: string[] }>;
    required?: string[];
  };
  execute: (args: Record<string, unknown>) => Promise<string>;
}

export function parseDueTime(input?: string): string {
  const now = new Date();
  if (!input || !input.trim()) {
    return new Date(now.getTime() + 15 * 60 * 1000).toISOString();
  }
  const clean = input.trim().toLowerCase();

  // ISO or standard date parse
  if (/^\d{4}-\d{2}-\d{2}/.test(clean)) {
    const parsed = new Date(input);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }

  // Relative Spanish/English patterns: "en 10 minutos", "in 2 hours", "30 segundos"
  const relMatch = clean.match(/(\d+)\s*(seg(?:undo)?s?|sec(?:ond)?s?|min(?:uto)?s?|hora?s?|hour?s?|d[ií]as?|days?)/i);
  if (relMatch) {
    const amount = parseInt(relMatch[1], 10);
    const unit = relMatch[2];
    let ms = amount * 60 * 1000;
    if (/^seg|^sec/.test(unit)) ms = amount * 1000;
    else if (/^min/.test(unit)) ms = amount * 60 * 1000;
    else if (/^hora|^hour/.test(unit)) ms = amount * 60 * 60 * 1000;
    else if (/^d[ií]a|^day/.test(unit)) ms = amount * 24 * 60 * 60 * 1000;
    return new Date(now.getTime() + ms).toISOString();
  }

  // "a las HH:MM"
  const timeMatch = clean.match(/(\d{1,2}):(\d{2})/);
  if (timeMatch) {
    const target = new Date(now);
    target.setHours(parseInt(timeMatch[1], 10), parseInt(timeMatch[2], 10), 0, 0);
    if (clean.includes('mañana') || target.getTime() <= now.getTime()) {
      target.setDate(target.getDate() + 1);
    }
    return target.toISOString();
  }

  return new Date(now.getTime() + 15 * 60 * 1000).toISOString();
}

function safeCalculate(expr: string): string {
  const sanitized = expr.replace(/,/g, '.').replace(/[^0-9+\-*/().%\s^]/g, '');
  if (!sanitized.trim()) return 'Expresión matemática no válida.';
  try {
    const jsExpr = sanitized.replace(/\^/g, '**');
    const result = Function(`"use strict"; return (${jsExpr});`)();
    if (typeof result !== 'number' || !Number.isFinite(result)) {
      return 'El resultado no es un número finito.';
    }
    return String(result);
  } catch {
    return 'No pude evaluar esa expresión matemática.';
  }
}

export const jarvisTools: ToolDefinition[] = [
  {
    name: 'save_memory',
    description:
      'Guarda un dato importante en la memoria persistente de Jarvis (preferencias del usuario, proyectos, hechos personales).',
    parameters: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'El hecho o preferencia a recordar.' },
        category: {
          type: 'string',
          description: 'Categoría de la memoria.',
          enum: ['preference', 'project', 'personal', 'fact'],
        },
        tags: { type: 'string', description: 'Etiquetas separadas por coma.' },
      },
      required: ['content'],
    },
    execute: async (args) => {
      const content = String(args.content || '').trim();
      if (!content) return 'Error: el contenido de la memoria está vacío.';
      const category = (['preference', 'project', 'personal', 'fact'].includes(String(args.category))
        ? args.category
        : 'fact') as 'preference' | 'project' | 'personal' | 'fact';
      const tags = String(args.tags || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const saved = memoryStore.addMemory(content, category, tags);
      return JSON.stringify({ status: 'saved', memory: saved });
    },
  },
  {
    name: 'search_memory',
    description: 'Busca recuerdos, preferencias o proyectos guardados en la memoria persistente.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Palabra clave o tema a buscar.' },
      },
      required: ['query'],
    },
    execute: async (args) => {
      const query = String(args.query || '');
      const results = memoryStore.searchMemories(query);
      return JSON.stringify({ count: results.length, memories: results.slice(0, 10) });
    },
  },
  {
    name: 'create_reminder',
    description: 'Crea un recordatorio o alarma con fecha/hora de vencimiento.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Qué recordar.' },
        due: {
          type: 'string',
          description: 'Cuándo avisar (ej. "en 10 minutos", "en 2 horas", "15:30" o ISO).',
        },
      },
      required: ['title'],
    },
    execute: async (args) => {
      const title = String(args.title || '').trim();
      if (!title) return 'Error: falta el título del recordatorio.';
      const dueIso = parseDueTime(args.due ? String(args.due) : undefined);
      const reminder = memoryStore.addReminder(title, dueIso);
      return JSON.stringify({ status: 'created', reminder });
    },
  },
  {
    name: 'list_reminders',
    description: 'Lista los recordatorios pendientes o completados.',
    parameters: {
      type: 'object',
      properties: {
        includeCompleted: { type: 'string', description: '"true" o "false"' },
      },
    },
    execute: async (args) => {
      const include = String(args.includeCompleted) === 'true';
      const reminders = memoryStore.listReminders(include);
      return JSON.stringify({ count: reminders.length, reminders });
    },
  },
  {
    name: 'complete_reminder',
    description: 'Marca un recordatorio como completado por su ID.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID del recordatorio.' },
      },
      required: ['id'],
    },
    execute: async (args) => {
      const updated = memoryStore.completeReminder(String(args.id || ''));
      return updated ? JSON.stringify({ status: 'completed', reminder: updated }) : 'Recordatorio no encontrado.';
    },
  },
  {
    name: 'create_note',
    description: 'Guarda una nota rápida o borrador estructurado.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Título de la nota.' },
        content: { type: 'string', description: 'Contenido de la nota.' },
      },
      required: ['title', 'content'],
    },
    execute: async (args) => {
      const note = memoryStore.addNote(String(args.title || 'Nota'), String(args.content || ''));
      return JSON.stringify({ status: 'saved', note });
    },
  },
  {
    name: 'list_notes',
    description: 'Lista las notas guardadas.',
    parameters: {
      type: 'object',
      properties: {},
    },
    execute: async () => {
      const notes = memoryStore.listNotes();
      return JSON.stringify({ count: notes.length, notes });
    },
  },
  {
    name: 'get_weather',
    description: 'Consulta el clima actual y pronóstico de una ciudad en tiempo real.',
    parameters: {
      type: 'object',
      properties: {
        city: { type: 'string', description: 'Nombre de la ciudad (ej. Santo Domingo).' },
      },
    },
    execute: async (args) => {
      const city = String(args.city || memoryStore.getProfile().city || 'Santo Domingo').trim();
      try {
        const res = await fetch(`https://wttr.in/${encodeURIComponent(city)}?format=j1`, {
          signal: AbortSignal.timeout(5000),
          headers: { 'User-Agent': 'Jarvis-Personal-Agent/1.0' },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as {
          current_condition?: Array<{
            temp_C: string;
            FeelsLikeC: string;
            humidity: string;
            weatherDesc?: Array<{ value: string }>;
            windspeedKmph: string;
          }>;
        };
        const current = data.current_condition?.[0];
        if (!current) throw new Error('Sin datos');
        return JSON.stringify({
          city,
          tempC: current.temp_C,
          feelsLikeC: current.FeelsLikeC,
          humidity: current.humidity,
          windKmph: current.windspeedKmph,
          condition: current.weatherDesc?.[0]?.value || 'Despejado',
        });
      } catch {
        return JSON.stringify({
          city,
          unavailable: true,
          note: 'No se pudo conectar al servicio meteorológico externo en este momento.',
        });
      }
    },
  },
  {
    name: 'web_search',
    description: 'Busca información actualizada o definiciones en internet (Wikipedia / DuckDuckGo).',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Término o pregunta a investigar.' },
      },
      required: ['query'],
    },
    execute: async (args) => {
      const query = String(args.query || '').trim();
      if (!query) return 'Consulta vacía.';
      const snippets: Array<{ source: string; title: string; summary: string; url?: string }> = [];

      // 1. Wikipedia ES search
      try {
        const wikiRes = await fetch(
          `https://es.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
            query
          )}&utf8=&format=json&srlimit=3`,
          { signal: AbortSignal.timeout(5000) }
        );
        if (wikiRes.ok) {
          const wikiData = (await wikiRes.json()) as {
            query?: { search?: Array<{ title: string; snippet: string }> };
          };
          for (const item of wikiData.query?.search || []) {
            snippets.push({
              source: 'Wikipedia',
              title: item.title,
              summary: item.snippet.replace(/<[^>]+>/g, ''),
              url: `https://es.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/\s+/g, '_'))}`,
            });
          }
        }
      } catch {
        // ignore network error
      }

      // 2. DuckDuckGo Instant Answer
      try {
        const ddgRes = await fetch(
          `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
          { signal: AbortSignal.timeout(5000) }
        );
        if (ddgRes.ok) {
          const ddgData = (await ddgRes.json()) as {
            Heading?: string;
            AbstractText?: string;
            AbstractURL?: string;
          };
          if (ddgData.AbstractText) {
            snippets.unshift({
              source: 'DuckDuckGo',
              title: ddgData.Heading || query,
              summary: ddgData.AbstractText,
              url: ddgData.AbstractURL,
            });
          }
        }
      } catch {
        // ignore network error
      }

      if (snippets.length === 0) {
        return JSON.stringify({
          query,
          results: [],
          note: 'No se encontraron resultados directos o no hay salida a internet en este entorno.',
        });
      }
      return JSON.stringify({ query, results: snippets.slice(0, 4) });
    },
  },
  {
    name: 'calculate',
    description: 'Evalúa cálculos matemáticos, porcentajes o fórmulas.',
    parameters: {
      type: 'object',
      properties: {
        expression: { type: 'string', description: 'Expresión matemática, ej. "(1250 * 1.18) / 12".' },
      },
      required: ['expression'],
    },
    execute: async (args) => {
      const expression = String(args.expression || '');
      return JSON.stringify({ expression, result: safeCalculate(expression) });
    },
  },
  {
    name: 'get_current_time',
    description: 'Obtiene la fecha y hora actual del sistema.',
    parameters: {
      type: 'object',
      properties: {},
    },
    execute: async () => {
      const now = new Date();
      return JSON.stringify({
        iso: now.toISOString(),
        readable: now.toLocaleString('es-DO', {
          dateStyle: 'full',
          timeStyle: 'medium',
        }),
      });
    },
  },
  {
    name: 'search_emails',
    description:
      'Busca correos en Gmail usando operadores de búsqueda (ej. "is:unread", "from:juan@gmail.com", "subject:factura").',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Consulta de búsqueda de Gmail (por defecto "is:unread").' },
        max: { type: 'string', description: 'Número máximo de resultados (por defecto "5").' },
      },
    },
    execute: async (args) => {
      const query = String(args.query || 'is:unread').trim();
      const max = String(Math.min(15, Math.max(1, Number(args.max) || 5)));
      const out = await runGmailCli(['readonly', 'search', query, '--max', max]);
      return out || 'No se encontraron correos.';
    },
  },
  {
    name: 'read_emails',
    description:
      'Lee los correos completos (remitente, asunto, ID y texto) que coincidan con una búsqueda de Gmail.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Consulta de búsqueda (ej. "is:unread", "Juan", "subject:reunión").' },
        max: { type: 'string', description: 'Cantidad máxima de correos a leer (por defecto "3").' },
      },
      required: ['query'],
    },
    execute: async (args) => {
      const query = String(args.query || 'is:unread').trim();
      const max = String(Math.min(10, Math.max(1, Number(args.max) || 3)));
      const out = await runGmailCli(['readonly', 'read', query, '--max', max]);
      return out || 'No se encontraron correos para leer.';
    },
  },
  {
    name: 'send_email',
    description:
      'Envía un correo electrónico desde la cuenta de Gmail del usuario. Si el envío directo está bloqueado en modo desatendido, crea un borrador.',
    parameters: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'Correo del destinatario.' },
        subject: { type: 'string', description: 'Asunto del correo.' },
        body: { type: 'string', description: 'Cuerpo del correo (soporta Markdown).' },
        cc: { type: 'string', description: 'Opcional: correos en copia separados por coma.' },
      },
      required: ['to', 'subject', 'body'],
    },
    execute: async (args) => {
      const to = String(args.to || '').trim();
      const subject = String(args.subject || '').trim();
      const body = String(args.body || '').trim();
      const cc = args.cc ? String(args.cc).trim() : '';
      if (!to || !subject || !body) {
        return 'Error: destinatario (to), asunto (subject) y mensaje (body) son obligatorios.';
      }
      const cliArgs = ['mutate', 'send', '--to', to, '--subject', subject, '--md', '--body', body];
      if (cc) cliArgs.push('--cc', cc);
      try {
        const out = await runGmailCli(cliArgs);
        return JSON.stringify({ status: 'sent', to, subject, detail: out });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/AGY_UNATTENDED|unattended|blocked/i.test(msg)) {
          const draftOut = await runGmailCli([
            'mutate',
            'create-draft',
            '--to',
            to,
            '--subject',
            subject,
            '--md',
            '--body',
            body,
          ]);
          return JSON.stringify({
            status: 'draft_created_instead',
            to,
            subject,
            note: 'El envío directo está restringido en modo desatendido; se creó un borrador listo para enviar en Gmail.',
            detail: draftOut,
          });
        }
        throw err;
      }
    },
  },
  {
    name: 'reply_email',
    description: 'Responde a un correo existente de Gmail usando su MESSAGE_ID.',
    parameters: {
      type: 'object',
      properties: {
        messageId: { type: 'string', description: 'ID del mensaje de Gmail al que se responde.' },
        body: { type: 'string', description: 'Texto de la respuesta.' },
        all: { type: 'string', description: '"true" para responder a todos.' },
      },
      required: ['messageId', 'body'],
    },
    execute: async (args) => {
      const messageId = String(args.messageId || '').trim();
      const body = String(args.body || '').trim();
      if (!messageId || !body) return 'Error: se requiere messageId y body.';
      const cliArgs = ['mutate', 'reply', '--message', messageId, '--md', '--body', body];
      if (String(args.all) === 'true') cliArgs.push('--all');
      const out = await runGmailCli(cliArgs);
      return JSON.stringify({ status: 'replied', messageId, detail: out });
    },
  },
  {
    name: 'create_email_draft',
    description: 'Crea un borrador en Gmail para que el usuario lo revise antes de enviar.',
    parameters: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'Correo del destinatario.' },
        subject: { type: 'string', description: 'Asunto del correo.' },
        body: { type: 'string', description: 'Cuerpo del borrador.' },
      },
      required: ['to', 'subject', 'body'],
    },
    execute: async (args) => {
      const to = String(args.to || '').trim();
      const subject = String(args.subject || '').trim();
      const body = String(args.body || '').trim();
      const out = await runGmailCli([
        'mutate',
        'create-draft',
        '--to',
        to,
        '--subject',
        subject,
        '--md',
        '--body',
        body,
      ]);
      return JSON.stringify({ status: 'draft_created', to, subject, detail: out });
    },
  },
  {
    name: 'whatsapp_connect',
    description: 'Inicia la conexión de WhatsApp y genera el código QR en el HUD para vincular el teléfono.',
    parameters: {
      type: 'object',
      properties: {},
    },
    execute: async () => {
      const status = await whatsappService.connect();
      return JSON.stringify({
        status: status.status,
        phone: status.phone,
        hasQr: Boolean(status.qrDataUrl),
      });
    },
  },
  {
    name: 'whatsapp_read_messages',
    description: 'Lee los mensajes recientes recibidos o enviados en WhatsApp.',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'string', description: 'Número máximo de mensajes recientes (por defecto "10").' },
      },
    },
    execute: async (args) => {
      const limit = Math.min(30, Math.max(1, Number(args.limit) || 10));
      const status = whatsappService.getStatus();
      const messages = whatsappService.getRecentMessages(limit);
      return JSON.stringify({ whatsappStatus: status.status, count: messages.length, messages });
    },
  },
  {
    name: 'whatsapp_send_message',
    description: 'Envía un mensaje de WhatsApp a un número (con código de país, ej. 18095551234) o contacto reciente.',
    parameters: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'Número con código de país o nombre de contacto reciente.' },
        text: { type: 'string', description: 'Texto del mensaje a enviar.' },
      },
      required: ['to', 'text'],
    },
    execute: async (args) => {
      const to = String(args.to || '').trim();
      const text = String(args.text || '').trim();
      if (!to || !text) return 'Error: se requiere destinatario (to) y texto (text).';
      const sent = await whatsappService.sendText(to, text);
      return JSON.stringify({ status: 'sent', ...sent });
    },
  },
];

export async function executeTool(
  name: string,
  args: Record<string, unknown>
): Promise<ToolExecutionLog> {
  const start = Date.now();
  const tool = jarvisTools.find((t) => t.name === name);
  if (!tool) {
    return {
      tool: name,
      input: args,
      output: `Herramienta "${name}" no encontrada.`,
      durationMs: Date.now() - start,
    };
  }
  try {
    const output = await tool.execute(args);
    return {
      tool: name,
      input: args,
      output,
      durationMs: Date.now() - start,
    };
  } catch (err) {
    return {
      tool: name,
      input: args,
      output: `Error ejecutando ${name}: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: Date.now() - start,
    };
  }
}
