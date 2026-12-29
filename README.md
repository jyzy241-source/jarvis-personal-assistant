# J.A.R.V.I.S. — Asistente Virtual Personal

Implementación funcional con las 4 capacidades principales:
1. **Voz en tiempo real + HUD visual** (React + TypeScript + Web Speech API + Reactor Arc animado).
2. **Memoria persistente** (almacenamiento en disco de perfil, preferencias, proyectos, notas y conversación).
3. **Manos (Tools & Agente)** (recordatorios, notas, memoria, clima en vivo, búsqueda web, cálculos y hora).
4. **Proactividad** (WebSocket en tiempo real para alertas de recordatorios vencidos y briefings automáticos).

> Nota: El módulo de control físico/IoT (PC/hogar inteligente) está omitido por diseño.

## Inicio rápido (Desarrollo)

```bash
# 1. Backend (puerto 3001)
cd backend
npm install
npm run dev

# 2. Frontend HUD (puerto 5173)
cd frontend
npm install
npm run dev
```

## Producción / Docker

```bash
cp backend/.env.example backend/.env
docker compose up --build -d
```

Luego abre `http://localhost:3001`.

## Conectar IA externa (Opcional)
Funciona desde el primer segundo en **Modo Autónomo Integrado** sin API keys. Si quieres razonamiento LLM completo con tool-calling, abre **Configuración (⚙)** en el HUD o edita `backend/.env` con tu clave de **OpenAI**, **Gemini** u **Ollama**.
