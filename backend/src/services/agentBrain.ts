import { memoryStore } from './memoryStore';
import { executeTool, jarvisTools } from '../tools';
import { ToolExecutionLog } from '../types';

function buildSystemPrompt(): string {
  const profile = memoryStore.getProfile();
  const memories = memoryStore.listMemories().slice(0, 12);
  const pendingReminders = memoryStore.listReminders(false).slice(0, 8);
  const now = new Date().toLocaleString('es-DO', { dateStyle: 'full', timeStyle: 'short' });

  const memText =
    memories.length > 0
      ? memories.map((m) => `- [${m.category}] ${m.content}`).join('\n')
      : '- Sin recuerdos registrados aún.';

  const remText =
    pendingReminders.length > 0
      ? pendingReminders
          .map((r) => `- ${r.title} (vence: ${new Date(r.dueAt).toLocaleString('es-DO')}) [id:${r.id}]`)
          .join('\n')
      : '- Sin recordatorios pendientes.';

  return `Eres J.A.R.V.I.S. (Just A Rather Very Intelligent System), el asistente virtual personal del usuario.
Personalidad: Elegante, preciso, leal, proactivo y con un toque sutil de ingenio británico al estilo del Jarvis de Tony Stark. Dirígete al usuario como "${profile.title}" (nombre: ${profile.name}).
Idioma principal: Español (a menos que el usuario hable en inglés).
Fecha/hora actual: ${now}. Ciudad del usuario: ${profile.city}.

Capacidades activas:
1. Voz y HUD en tiempo real (respuestas claras y concisas ideales para leer y escuchar por voz).
2. Memoria persistente: usa save_memory cuando el usuario revele gustos, proyectos, datos personales o pida que recuerdes algo; usa search_memory para consultar.
3. Herramientas: recordatorios (create_reminder, list_reminders, complete_reminder), notas (create_note, list_notes), correo Gmail (search_emails, read_emails, send_email, reply_email, create_email_draft), WhatsApp (whatsapp_connect, whatsapp_read_messages, whatsapp_send_message), clima (get_weather), búsqueda web (web_search), cálculos (calculate) y hora actual (get_current_time).
   - Regla de correos: Antes de enviar o responder un correo con send_email o reply_email, si falta destinatario, asunto o mensaje claro, pregunta primero o crea un borrador con create_email_draft. Si el usuario ya dio destinatario, asunto y contenido, ejecútalo.
4. Proactividad: puedes sugerir recordatorios o acciones útiles.
Nota: NO tienes control físico de hardware/IoT ni del sistema operativo del usuario; si pide algo físico, recuérdale amablemente que este módulo está desactivado por diseño.

MEMORIA PERSISTENTE ACTUAL:
${memText}

RECORDATORIOS PENDIENTES:
${remText}`;
}

async function runOpenAI(userMessage: string): Promise<{ reply: string; toolsUsed: ToolExecutionLog[] }> {
  const config = memoryStore.getRuntimeConfig();
  const apiKey = config.openaiApiKey;
  const model = config.openaiModel || 'gpt-4o-mini';
  const toolsUsed: ToolExecutionLog[] = [];

  const history = memoryStore
    .getMessages(12)
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: buildSystemPrompt() },
    ...history,
    { role: 'user', content: userMessage },
  ];

  const openaiTools = jarvisTools.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));

  for (let step = 0; step < 4; step++) {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        tools: openaiTools,
        temperature: 0.6,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`OpenAI API error (${res.status}): ${errText}`);
    }

    const data = (await res.json()) as {
      choices: Array<{
        message: {
          content: string | null;
          tool_calls?: Array<{
            id: string;
            function: { name: string; arguments: string };
          }>;
        };
      }>;
    };

    const msg = data.choices[0]?.message;
    if (!msg) break;

    if (msg.tool_calls && msg.tool_calls.length > 0) {
      messages.push({
        role: 'assistant',
        content: msg.content || '',
        tool_calls: msg.tool_calls,
      });

      for (const tc of msg.tool_calls) {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(tc.function.arguments || '{}');
        } catch {
          parsedArgs = {};
        }
        const log = await executeTool(tc.function.name, parsedArgs);
        toolsUsed.push(log);
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: log.output,
        });
      }
      continue;
    }

    return { reply: msg.content || 'Procesado, Señor.', toolsUsed };
  }

  return { reply: 'Operación completada, Señor.', toolsUsed };
}

async function runGemini(userMessage: string): Promise<{ reply: string; toolsUsed: ToolExecutionLog[] }> {
  const config = memoryStore.getRuntimeConfig();
  const apiKey = config.geminiApiKey;
  const model = config.geminiModel || 'gemini-3.5-flash-lite';
  const toolsUsed: ToolExecutionLog[] = [];

  const history = memoryStore
    .getMessages(10)
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const contents: Array<Record<string, unknown>> = [
    ...history,
    { role: 'user', parts: [{ text: userMessage }] },
  ];

  const functionDeclarations = jarvisTools.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: t.parameters,
  }));

  for (let step = 0; step < 4; step++) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': String(apiKey || '').trim(),
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: buildSystemPrompt() }] },
          contents,
          tools: [{ functionDeclarations }],
        }),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      if (res.status === 503 && step < 2) {
        await new Promise((resolve) => setTimeout(resolve, 1200 * (step + 1)));
        continue;
      }
      throw new Error(`Gemini API error (${res.status}): ${errText}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            functionCall?: { name: string; args?: Record<string, unknown> };
          }>;
        };
      }>;
    };

    const parts = data.candidates?.[0]?.content?.parts || [];
    const fnCalls = parts.filter((p) => p.functionCall);

    if (fnCalls.length > 0) {
      contents.push({ role: 'model', parts });
      const responseParts: Array<Record<string, unknown>> = [];
      for (const part of fnCalls) {
        const fc = part.functionCall!;
        const log = await executeTool(fc.name, fc.args || {});
        toolsUsed.push(log);
        responseParts.push({
          functionResponse: {
            name: fc.name,
            response: { result: log.output },
          },
        });
      }
      contents.push({ role: 'user', parts: responseParts });
      continue;
    }

    const text = parts
      .map((p) => p.text || '')
      .join('\n')
      .trim();
    return { reply: text || 'A su servicio, Señor.', toolsUsed };
  }

  return { reply: 'Listo, Señor.', toolsUsed };
}

async function runOllama(userMessage: string): Promise<{ reply: string; toolsUsed: ToolExecutionLog[] }> {
  const config = memoryStore.getRuntimeConfig();
  const baseUrl = (config.ollamaBaseUrl || 'http://localhost:11434').replace(/\/$/, '');
  const model = config.ollamaModel || 'llama3.2';

  const history = memoryStore
    .getMessages(10)
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({ role: m.role, content: m.content }));

  const res = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      messages: [
        { role: 'system', content: buildSystemPrompt() },
        ...history,
        { role: 'user', content: userMessage },
      ],
    }),
  });

  if (!res.ok) {
    throw new Error(`Ollama error (${res.status})`);
  }
  const data = (await res.json()) as { message?: { content?: string } };
  return { reply: data.message?.content || 'Procesado, Señor.', toolsUsed: [] };
}

/**
 * Motor Autónomo Integrado (cero API keys requeridas).
 * Detecta intenciones en español/inglés y ejecuta herramientas reales.
 */
async function runBuiltin(userMessage: string): Promise<{ reply: string; toolsUsed: ToolExecutionLog[] }> {
  const profile = memoryStore.getProfile();
  const title = profile.title || 'Señor';
  // Quitar palabra de activación ("Jarvis, ...", "Oye Jarvis ...") antes de analizar la intención
  const stripped = userMessage
    .trim()
    .replace(/^(?:(?:hey|oye|hola)\s+)?j\.?a\.?r\.?v\.?i\.?s\.?\s*[,.:;!\-]*\s*/i, '')
    .trim();
  const msg = stripped || userMessage.trim();
  const lower = msg.toLowerCase();
  const toolsUsed: ToolExecutionLog[] = [];

  // 1. Saludos puros / identidad
  if (
    !stripped ||
    (/^(hola|buenos d[ií]as|buenas tardes|buenas noches|hey|qu[eé] tal|est[aá]s ah[ií])\b/i.test(lower) &&
      lower.length < 30)
  ) {
    const pending = memoryStore.listReminders(false).length;
    const memoriesCount = memoryStore.listMemories().length;
    return {
      reply: `A su servicio, ${title}. Todos los sistemas están en línea: tengo ${memoriesCount} recuerdos en memoria y ${pending} recordatorio${pending === 1 ? '' : 's'} pendiente${pending === 1 ? '' : 's'}. ¿En qué trabajamos hoy?`,
      toolsUsed,
    };
  }

  // 2. Guardar memoria: "recuerda que...", "guarda en tu memoria...", "mi nombre es..."
  const nameMatch = msg.match(/(?:me llamo|mi nombre es)\s+([A-Za-zÁÉÍÓÚáéíóúÑñ\s]{2,30})/i);
  if (nameMatch) {
    const newName = nameMatch[1].trim();
    memoryStore.updateProfile({ name: newName, title: newName });
    const log = await executeTool('save_memory', {
      content: `El nombre del usuario es ${newName}.`,
      category: 'personal',
      tags: 'nombre,perfil',
    });
    toolsUsed.push(log);
    return {
      reply: `Entendido, ${newName}. He actualizado su perfil y guardado su nombre en mi memoria persistente.`,
      toolsUsed,
    };
  }

  const memMatch = msg.match(/(?:recuerda(?:\s+que)?|guarda(?:\s+en\s+(?:tu\s+)?memoria)?(?:\s+que)?|anota\s+en\s+memoria)\s+(.+)/i);
  if (memMatch && !/recu[eé]rdame/i.test(lower)) {
    const fact = memMatch[1].trim();
    const category = /proyecto|app|c[oó]digo|repo/i.test(fact)
      ? 'project'
      : /gusta|prefiero|odio|siempre/i.test(fact)
      ? 'preference'
      : 'fact';
    const log = await executeTool('save_memory', { content: fact, category, tags: 'usuario' });
    toolsUsed.push(log);
    return {
      reply: `Hecho, ${title}. He registrado eso en mi memoria a largo plazo: "${fact}".`,
      toolsUsed,
    };
  }

  // 3. Consultar memoria: "qué sabes de mí", "busca en tu memoria", "qué recuerdas"
  if (/qu[eé]\s+(?:sabes|recuerdas)|busca\s+en\s+(?:tu\s+)?memoria|mis\s+recuerdos/i.test(lower)) {
    const queryMatch = msg.match(/(?:sobre|de)\s+(.+)/i);
    const query = queryMatch ? queryMatch[1].replace(/[?]/g, '').trim() : '';
    const log = await executeTool('search_memory', { query });
    toolsUsed.push(log);
    const parsed = JSON.parse(log.output) as { memories: Array<{ content: string; category: string }> };
    if (parsed.memories.length === 0) {
      return { reply: `No encontré registros sobre eso en mi memoria, ${title}.`, toolsUsed };
    }
    const list = parsed.memories.map((m) => `• [${m.category}] ${m.content}`).join('\n');
    return { reply: `Esto es lo que tengo registrado en memoria, ${title}:\n${list}`, toolsUsed };
  }

  // 4. Crear recordatorio: "recuérdame...", "pon una alarma...", "avísame en..."
  if (/recu[eé]rdame|av[ií]same|crea(?:r)?\s+(?:un\s+)?recordatorio|alarma/i.test(lower)) {
    const timeMatch = msg.match(/(en\s+\d+\s*(?:seg(?:undo)?s?|min(?:uto)?s?|horas?|d[ií]as?)|a\s+las\s+\d{1,2}:\d{2})/i);
    const dueText = timeMatch ? timeMatch[1] : 'en 15 minutos';
    let cleanTitle = msg
      .replace(/recu[eé]rdame|av[ií]same|crea(?:r)?\s+(?:un\s+)?recordatorio|alarma/gi, '')
      .replace(/(en\s+\d+\s*(?:seg(?:undo)?s?|min(?:uto)?s?|horas?|d[ií]as?)|a\s+las\s+\d{1,2}:\d{2})/gi, '')
      .replace(/^(que|de|para)\s+/i, '')
      .trim();
    if (!cleanTitle) cleanTitle = 'Recordatorio programado';
    const log = await executeTool('create_reminder', { title: cleanTitle, due: dueText });
    toolsUsed.push(log);
    const parsed = JSON.parse(log.output) as { reminder: { title: string; dueAt: string } };
    const dueStr = new Date(parsed.reminder.dueAt).toLocaleTimeString('es-DO', {
      hour: '2-digit',
      minute: '2-digit',
    });
    return {
      reply: `Programado, ${title}. Le avisaré sobre "${parsed.reminder.title}" a las ${dueStr}.`,
      toolsUsed,
    };
  }

  // 5. Listar recordatorios
  if (/recordatorios|pendientes|agenda|qu[eé]\s+tengo\s+hoy/i.test(lower)) {
    const log = await executeTool('list_reminders', { includeCompleted: 'false' });
    toolsUsed.push(log);
    const parsed = JSON.parse(log.output) as { reminders: Array<{ title: string; dueAt: string }> };
    if (parsed.reminders.length === 0) {
      return { reply: `Tiene la agenda despejada, ${title}. No hay recordatorios pendientes.`, toolsUsed };
    }
    const list = parsed.reminders
      .map((r) => `• ${r.title} (${new Date(r.dueAt).toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit' })})`)
      .join('\n');
    return { reply: `Sus recordatorios pendientes, ${title}:\n${list}`, toolsUsed };
  }

  // 6. Notas: "crea una nota...", "ver notas"
  if (/crea(?:r)?\s+(?:una\s+)?nota|guarda(?:r)?\s+(?:una\s+)?nota|apunta\s+esto/i.test(lower)) {
    const content = msg
      .replace(/crea(?:r)?\s+(?:una\s+)?nota|guarda(?:r)?\s+(?:una\s+)?nota|apunta\s+esto/gi, '')
      .replace(/^[:\-\s]+/, '')
      .trim();
    const noteTitle = content.split(/[.!?]/)[0].slice(0, 40) || 'Nota rápida';
    const log = await executeTool('create_note', { title: noteTitle, content: content || msg });
    toolsUsed.push(log);
    return { reply: `Nota archivada bajo "${noteTitle}", ${title}.`, toolsUsed };
  }

  if (/mis\s+notas|lista\s+de\s+notas|ver\s+notas/i.test(lower)) {
    const log = await executeTool('list_notes', {});
    toolsUsed.push(log);
    const parsed = JSON.parse(log.output) as { notes: Array<{ title: string; content: string }> };
    if (parsed.notes.length === 0) {
      return { reply: `Aún no ha guardado notas, ${title}.`, toolsUsed };
    }
    const list = parsed.notes.slice(0, 5).map((n) => `• ${n.title}: ${n.content}`).join('\n');
    return { reply: `Aquí están sus últimas notas, ${title}:\n${list}`, toolsUsed };
  }

  // 7. Clima
  if (/clima|tiempo|temperatura|llover|lluvia/i.test(lower)) {
    const cityMatch = msg.match(/(?:en|de)\s+([A-Za-zÁÉÍÓÚáéíóúÑñ\s]{2,30})$/i);
    const city = cityMatch ? cityMatch[1].trim() : profile.city;
    const log = await executeTool('get_weather', { city });
    toolsUsed.push(log);
    const parsed = JSON.parse(log.output) as {
      city: string;
      tempC?: string;
      feelsLikeC?: string;
      humidity?: string;
      condition?: string;
      unavailable?: boolean;
    };
    if (parsed.unavailable) {
      return {
        reply: `No pude enlazarme con el satélite meteorológico para ${parsed.city} en este instante, ${title}.`,
        toolsUsed,
      };
    }
    return {
      reply: `En ${parsed.city} hay ${parsed.tempC}°C (sensación térmica de ${parsed.feelsLikeC}°C), humedad del ${parsed.humidity}% y cielo ${parsed.condition}.`,
      toolsUsed,
    };
  }

  // 8. Hora / Fecha
  if (/qu[eé]\s+hora\s+es|qu[eé]\s+d[ií]a\s+es|fecha\s+actual/i.test(lower)) {
    const log = await executeTool('get_current_time', {});
    toolsUsed.push(log);
    const parsed = JSON.parse(log.output) as { readable: string };
    return { reply: `Actualmente es ${parsed.readable}, ${title}.`, toolsUsed };
  }

  // 9. Cálculos matemáticos
  const calcMatch = msg.match(/(?:calcula|cu[aá]nto\s+es|=)\s*([0-9+\-*/().%\s^.,]+)/i);
  if (calcMatch || /^[0-9+\-*/().%\s^]+$/.test(msg)) {
    const expr = (calcMatch ? calcMatch[1] : msg).trim();
    const log = await executeTool('calculate', { expression: expr });
    toolsUsed.push(log);
    const parsed = JSON.parse(log.output) as { expression: string; result: string };
    return { reply: `El resultado de ${parsed.expression} es **${parsed.result}**, ${title}.`, toolsUsed };
  }

  // 10. Briefing / resumen
  if (/briefing|resumen|reporte|estado\s+del\s+sistema/i.test(lower)) {
    return { reply: await generateBriefingText(), toolsUsed };
  }

  // 10b. Correos Gmail (leer/buscar/enviar)
  if (/correo|email|gmail|bandeja|mensajes?\s+no\s+le[ií]dos/i.test(lower)) {
    // Enviar o crear borrador si incluye dirección de correo
    const emailAddrMatch = msg.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
    if (/(?:env[ií]a|manda|escribe|borrador)/i.test(lower) && emailAddrMatch) {
      const to = emailAddrMatch[1];
      const subjMatch = msg.match(/asunto[:\s]+["']?([^"'\n,]+)["']?/i);
      const bodyMatch = msg.match(/(?:mensaje|cuerpo|diciendo|texto)[:\s]+(.+)/i);
      const subject = subjMatch ? subjMatch[1].trim() : 'Mensaje de J.A.R.V.I.S.';
      const body = bodyMatch
        ? bodyMatch[1].trim()
        : `Hola,\n\nTe escribo de parte de ${profile.name}.\n\nSaludos.`;
      const toolName = /borrador/i.test(lower) ? 'create_email_draft' : 'send_email';
      const log = await executeTool(toolName, { to, subject, body });
      toolsUsed.push(log);
      return {
        reply: `Procesado, ${title}. He ejecutado \`${toolName}\` para **${to}** (asunto: "${subject}"). Detalle:\n${log.output}`,
        toolsUsed,
      };
    }

    // Buscar / leer correos
    const isRead = /lee|leer|abre|abrir|mu[eé]strame/i.test(lower);
    const fromMatch = msg.match(/de\s+([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+|[A-Za-zÁÉÍÓÚáéíóúÑñ]+)/i);
    const query = fromMatch ? fromMatch[1] : 'is:unread';
    const toolName = isRead ? 'read_emails' : 'search_emails';
    const log = await executeTool(toolName, { query, max: '5' });
    toolsUsed.push(log);
    return {
      reply: `Aquí tiene su bandeja de Gmail (${query}), ${title}:\n\n${log.output}`,
      toolsUsed,
    };
  }

  // 11. Búsqueda web explícita o preguntas factuales ("busca...", "qué es...", "quién es...")
  if (/^(?:busca|investiga|qu[eé]\s+es|qui[eé]n\s+es|cu[aá]ndo|d[oó]nde)/i.test(lower)) {
    const query = msg
      .replace(/^(?:busca|investiga|dime)\s+(?:sobre|acerca\s+de)?\s*/i, '')
      .replace(/[?¿]/g, '')
      .trim();
    const log = await executeTool('web_search', { query });
    toolsUsed.push(log);
    const parsed = JSON.parse(log.output) as {
      results: Array<{ source: string; title: string; summary: string }>;
    };
    if (parsed.results.length > 0) {
      const top = parsed.results[0];
      return {
        reply: `Según ${top.source} sobre "${top.title}": ${top.summary}`,
        toolsUsed,
      };
    }
  }

  // 11b. WhatsApp real (conectar QR, leer, enviar)
  if (/whatsapp/i.test(lower)) {
    if (/con[eé]cta|vincula|qr|inicia/i.test(lower)) {
      const log = await executeTool('whatsapp_connect', {});
      toolsUsed.push(log);
      const parsed = JSON.parse(log.output) as { status: string; phone?: string };
      if (parsed.status === 'connected') {
        return {
          reply: `WhatsApp ya está conectado (${parsed.phone}), ${title}. Ya puedo leer y enviar mensajes por usted.`,
          toolsUsed,
        };
      }
      return {
        reply: `Iniciando enlace con WhatsApp, ${title}. Abra el botón **WhatsApp** en la barra superior del HUD para escanear el código QR con su teléfono.`,
        toolsUsed,
      };
    }

    if (/env[ií]a|manda|escribe|dile/i.test(lower)) {
      const toMatch = msg.match(/(?:a|para)\s+([+0-9\s\-]{7,20}|[A-Za-zÁÉÍÓÚáéíóúÑñ]+)/i);
      const textMatch = msg.match(/(?:diciendo|mensaje|texto|que)[:\s]+(.+)/i);
      if (toMatch && textMatch) {
        const log = await executeTool('whatsapp_send_message', {
          to: toMatch[1].trim(),
          text: textMatch[1].trim(),
        });
        toolsUsed.push(log);
        return {
          reply: `Mensaje de WhatsApp procesado para **${toMatch[1].trim()}**, ${title}.\n${log.output}`,
          toolsUsed,
        };
      }
    }

    const log = await executeTool('whatsapp_read_messages', { limit: '10' });
    toolsUsed.push(log);
    const parsed = JSON.parse(log.output) as {
      whatsappStatus: string;
      messages: Array<{ fromName: string; text: string; fromMe: boolean }>;
    };
    if (parsed.whatsappStatus !== 'connected') {
      return {
        reply: `WhatsApp está en estado **${parsed.whatsappStatus}**, ${title}. Dime *"conéctate a mi WhatsApp"* o haz clic en el botón **WhatsApp** arriba para escanear el QR.`,
        toolsUsed,
      };
    }
    if (parsed.messages.length === 0) {
      return { reply: `WhatsApp conectado, ${title}, pero aún no hay mensajes recientes en memoria.`, toolsUsed };
    }
    const list = parsed.messages
      .slice(0, 8)
      .map((m) => `• **${m.fromMe ? 'Yo' : m.fromName}:** ${m.text}`)
      .join('\n');
    return { reply: `Últimos mensajes de WhatsApp, ${title}:\n${list}`, toolsUsed };
  }

  // 12. Respuesta general en modo autónomo
  return {
    reply: `Recibido, ${title}. Actualmente opero en **Modo Autónomo Integrado** (sin API key externa). Puedo ejecutar herramientas reales si me pides:\n• *"Revisa mis correos"* o *"Manda un correo a correo@ejemplo.com asunto Hola mensaje Qué tal"*\n• *"Recuerda que estoy trabajando en..."* (Memoria)\n• *"Recuérdame revisar el deploy en 10 minutos"* (Recordatorios proactivos)\n• *"¿Cómo está el clima?"* / *"Busca qué es NestJS"* / *"Calcula 1250 * 1.18"*\n• O conecta tu clave de **Gemini / OpenAI / Ollama** en Configuración (⚙) para conversación libre con razonamiento LLM completo.`,
    toolsUsed,
  };
}

export async function generateBriefingText(): Promise<string> {
  const profile = memoryStore.getProfile();
  const title = profile.title || 'Señor';
  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? 'Buenos días' : hour < 19 ? 'Buenas tardes' : 'Buenas noches';

  const pending = memoryStore.listReminders(false);
  const notesCount = memoryStore.listNotes().length;
  const memCount = memoryStore.listMemories().length;

  let weatherLine = '';
  const weatherLog = await executeTool('get_weather', { city: profile.city });
  try {
    const w = JSON.parse(weatherLog.output) as {
      tempC?: string;
      condition?: string;
      unavailable?: boolean;
    };
    if (!w.unavailable && w.tempC) {
      weatherLine = ` En ${profile.city} tenemos ${w.tempC}°C (${w.condition}).`;
    }
  } catch {
    // ignore
  }

  const remSummary =
    pending.length > 0
      ? `Tiene ${pending.length} recordatorio${pending.length > 1 ? 's' : ''} pendiente${pending.length > 1 ? 's' : ''}, empezando por "${pending[0].title}".`
      : 'No tiene recordatorios pendientes en este momento.';

  return `${greeting}, ${title}. Son las ${now.toLocaleTimeString('es-DO', {
    hour: '2-digit',
    minute: '2-digit',
  })}.${weatherLine} ${remSummary} Base de memoria activa con ${memCount} registros y ${notesCount} notas. Sistemas nominales.`;
}

export async function processUserMessage(userMessage: string): Promise<{
  reply: string;
  toolsUsed: ToolExecutionLog[];
  providerUsed: string;
}> {
  memoryStore.addMessage('user', userMessage);
  const config = memoryStore.getRuntimeConfig();
  let result: { reply: string; toolsUsed: ToolExecutionLog[] };
  let providerUsed: string = config.provider;

  try {
    if (config.provider === 'openai' && config.openaiApiKey) {
      result = await runOpenAI(userMessage);
    } else if (config.provider === 'gemini' && config.geminiApiKey) {
      result = await runGemini(userMessage);
    } else if (config.provider === 'ollama' && config.ollamaBaseUrl) {
      result = await runOllama(userMessage);
    } else {
      providerUsed = 'builtin';
      result = await runBuiltin(userMessage);
    }
  } catch (err) {
    console.error(`Error with provider ${config.provider}, falling back to builtin:`, err);
    providerUsed = 'builtin-fallback';
    const fallback = await runBuiltin(userMessage);
    result = {
      reply: `[Aviso de enlace: ${err instanceof Error ? err.message : 'error en proveedor LLM'}]\n\n${fallback.reply}`,
      toolsUsed: fallback.toolsUsed,
    };
  }

  memoryStore.addMessage('assistant', result.reply, result.toolsUsed);
  return { ...result, providerUsed };
}
