# BMO assistant: architecture

BMO's assistant (conversation, voice, camera, tools, memory) on top of the existing device
backend and screen. This document is the architecture assessment and the record of
decisions. Setup and testing are in [§9](#9-running-and-testing).

**Guiding principle:** BMO's intelligence, personality and behavior are independent of the
hardware and of any single AI provider.

| Milestone | Scope                                                                                                                                    | Status   |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| 1         | Browser text assistant: backend, provider abstraction, Gemini + mock, personality, state machine, face states, dashboard, usage tracking | **done** |
| 2         | Browser voice: microphone, STT/TTS abstractions, browser STT/TTS, push-to-talk, interruption                                             | next     |
| 3         | Tool registry growth, application modes, RPG tools, alarms/timers, local memory (SQLite)                                                 |          |
| 4         | Camera: webcam adapter, permissions, single-frame multimodal requests                                                                    |          |
| 5         | Local speech: whisper.cpp, Piper, VAD, optional wake word                                                                                |          |
| 6         | Raspberry Pi: GPIO, Picamera2, USB audio, kiosk, systemd, diagnostics                                                                    |          |
| 7         | Offline intelligence: deterministic command router, optional Ollama, benchmarks                                                          |          |
| 8         | Production polish                                                                                                                        |          |

## 1. Assessment of the existing repository

| Area             | What exists                                                                                                                                                                        | Reused for the assistant                                                                                                                                                                     |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| React app        | `frontend/src/App.tsx`: one screen that shows the face or a game (`GameHost`). One `useReducer` (`state.ts`), no routing.                                                          | Same app. The assistant state is a slice of the same reducer.                                                                                                                                |
| Phaser lifecycle | `GameHost` lazy-loads Phaser and destroys it on close. One game at a time, keyed by `gameId`. Saves go through `features/games/state/session.ts` (autosave + backend `/api/game`). | Unchanged in M1. M3 opens and closes the RPG through the existing `open_game` / `close_game` events, so there are never two Phaser instances.                                                |
| BMO face         | `features/face/Face.tsx`: SVG placeholder, 5 expressions, `speaking` mouth, one-shot animations.                                                                                   | Extended: the face now draws assistant states (listening, thinking, speaking, error, offline, sleeping) and a `confused` expression. Same props approach; real artwork can replace it later. |
| Global state     | Backend owns BMO's state (`DeviceController`) and sends a `state` snapshot on connect.                                                                                             | The assistant state machine lives in the backend too, so a reloaded screen catches up.                                                                                                       |
| Input            | `services/input.ts`: one `ButtonInput` merging keyboard and GPIO-forwarded presses; games read it through `ButtonReader`.                                                          | Virtual buttons in the dev preview emit the same semantic events. Key presses typed into text fields are no longer treated as buttons.                                                       |
| Save system      | JSON files under `data/game/`, atomic writes, backups (`backend/app/saves`).                                                                                                       | Untouched. The assistant never writes game saves.                                                                                                                                            |
| Backend          | FastAPI, one process, `/ws` typed event protocol (Pydantic + Zod, shared examples in `contracts/`), `Hardware` protocol with `MockHardware`, dev-only `/api/dev/*`.                | Extended in place: `app/assistant/`, new events in the same protocol, new routes in the same app.                                                                                            |
| Audio            | Phaser sound in games, Web Audio clock in the rhythm game. No central audio manager.                                                                                               | An audio focus manager is needed in M2 (TTS vs game music vs alarms).                                                                                                                        |
| Settings         | Game settings in `features/games/state/settings.ts` (persisted by the backend). Device settings: `.env` only.                                                                      | Assistant settings come from `.env` in M1; user-editable settings move to SQLite in M3.                                                                                                      |
| AI integrations  | None (the original `legacy/agent.py` used a local LLM; reference only).                                                                                                            | New.                                                                                                                                                                                         |
| Alarms / music   | None outside the games (the game has records and a rhythm minigame).                                                                                                               | New in M3.                                                                                                                                                                                   |

**Decision 1: extend the existing backend, no separate Python service.** It is already
Python + FastAPI, small, and owns the device state, so the assistant plugs in next to
`DeviceController`. One process on the Pi, one WebSocket, one set of contracts.

**Decision 2: no second frontend.** The 800 × 480 device preview and the dashboard are a
development-only shell around the existing screen (`frontend/src/dev/`). Production builds
render only the screen.

**Decision 3: target hardware is now a Raspberry Pi 5 (8 GB).** The README described a Pi 4
(2 GB) and therefore cloud-only AI. With 8 GB, local STT/TTS (and optionally a small local
LLM) become realistic, so they stay behind the same interfaces as the cloud providers.

## 2. Layout

```text
backend/app/
  assistant/
    types.py          provider-independent messages, tool calls, events, errors
    providers/        base.py (LLMProvider protocol), mock.py, gemini.py, faults.py, __init__.py (factory)
    personality/      bmo.pt-BR.md (the character, editable) + loader
    state.py          AssistantStateMachine (explicit transitions, request ids)
    tools.py          ToolRegistry + M1 tools
    context.py        ContextBuilder (personality, bounded history, spoiler-safe context)
    usage.py          AIUsageManager (counters, budget, throttling)
    orchestrator.py   ConversationOrchestrator
    simulation.py     dev fault flags (internet loss, rate limit, timeout, tool failure...)
  api/assistant.py    /api/assistant/*, /api/device/*, dev simulation routes
frontend/src/
  features/assistant/ reducer slice, speech presentation, state → face look
  device/             DeviceAdapter interface, browser capability detection, mock adapter
  dev/                DevShell (800×480 preview, virtual buttons) + AssistantDashboard
```

## 3. Providers

`LLMProvider` (`providers/base.py`) has `stream()`, `generate()` and `capabilities()`.
Everything the rest of the app sees is normalized: `Message` (text, images, tool calls, tool
results), `ToolSpec` (name, description, JSON schema), `TextDelta` / `Completed` events,
`Usage`, and `ProviderError` with a `kind` (`offline`, `timeout`, `rate_limit`, `auth`,
`not_found`, `unavailable`, `invalid_request`, `not_configured`, `unknown`).

| Provider          | Status | Notes                                                                                                                                                                                                                                                                |
| ----------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GeminiProvider`  | M1     | Official Google Gen AI SDK (`google-genai`, async streaming). Automatic function calling is off: the backend executes tools. The model's own parts (including thought signatures, required for function calling on Gemini 3.x) are replayed unchanged within a turn. |
| `MockLLMProvider` | M1     | Offline and deterministic: canned personality lines, keyword-triggered tool calls, scripted responses for tests, configurable streaming delay.                                                                                                                       |
| `OllamaProvider`  | M7     | Optional, never required.                                                                                                                                                                                                                                            |
| Groq / OpenRouter | later  | Same protocol; nothing above the provider changes.                                                                                                                                                                                                                   |

**Model choice.** Default `BMO_GEMINI_MODEL=gemini-3.5-flash-lite`: stable, multimodal input
(text, image, audio, video, PDF), function calling, low latency, and listed with a free tier
for the Standard tier (checked 2026-12-03 on the official model page). The identifier is
configuration, not code. Free-tier quotas per model are not published in the docs (only in
AI Studio), so the app makes **no assumption** about them; it enforces its own local budget
(§6).

If `BMO_LLM_PROVIDER=gemini` but there is no key or the SDK is not installed, the backend
still starts: the provider reports `not_configured`, BMO answers with an in-character
"can't reach the internet" line, and the dashboard says what to fix.

## 4. Assistant state machine

`state.py` declares every allowed transition. Each request has an id; a transition or event
carrying an outdated id is ignored, so a late answer can never change the current state.

| State            | Face                                   | Microphone (M2+)         | Cancellable                       | Leaves to                                             |
| ---------------- | -------------------------------------- | ------------------------ | --------------------------------- | ----------------------------------------------------- |
| `idle`           | relaxed, blinking (current expression) | wake word / push-to-talk | —                                 | listening, thinking, sleeping, offline                |
| `sleeping`       | eyes closed                            | push-to-talk only        | —                                 | idle, listening, thinking                             |
| `listening`      | attentive eyes                         | open                     | yes                               | transcribing, thinking, idle                          |
| `transcribing`   | attentive eyes                         | closed                   | yes                               | thinking, idle, error                                 |
| `thinking`       | eyes up                                | closed                   | yes (B / cancel)                  | speaking, executing_tool, error, offline, interrupted |
| `executing_tool` | eyes up                                | closed                   | yes                               | thinking, speaking, error, interrupted                |
| `speaking`       | animated mouth                         | suspended (no echo)      | yes (B / push-to-talk interrupts) | idle, interrupted, listening                          |
| `interrupted`    | neutral                                | closed                   | —                                 | idle, listening, thinking                             |
| `offline`        | calm + small cloud icon                | push-to-talk             | —                                 | idle, thinking, listening                             |
| `error`          | puzzled (asymmetric)                   | closed                   | —                                 | idle, thinking, listening, offline                    |

Visuals are driven only by the state and validated events. The LLM can change the face only
through the `set_expression` tool (a fixed enum); it never produces animation frames or UI
code.

**Speaking in M1.** There is no audio yet, so "speaking" is the answer appearing on screen.
The screen reports `speech` `completed` (a client event) after a reading delay; M2's
text-to-speech will send the same event when playback really ends. The backend also has a
safety timeout so BMO can never stay stuck in `thinking` or `speaking`.

## 5. Conversation orchestration

`ConversationOrchestrator.submit_text()` starts one request (interrupting the previous one) and
returns its id. A request:

1. checks the local usage budget (§6);
2. builds the context: personality, a bounded window of recent turns, current time and
   capabilities, spoiler-safe app context (only "a game is open", never game content);
3. streams the model; the first text moves BMO to `speaking`;
4. executes validated tool calls (`executing_tool`), sends results back, at most
   `BMO_AI_MAX_MODEL_ITERATIONS` model calls and `BMO_AI_MAX_TOOL_CALLS` tool calls per
   interaction, so there is no open-ended agent loop;
5. retries retryable errors (rate limit, unavailable, timeout) with bounded exponential
   backoff, only before any text was shown;
6. on failure, says a pt-BR line in character and puts the technical detail in
   `assistant_error.detail` (dashboard only);
7. keeps only the final user and BMO texts in the short-term history (in memory; nothing is
   written to disk in M1).

Cancellation (dashboard "Cancelar", `POST /api/assistant/cancel`, or the **B** button while BMO
is thinking or speaking) cancels the model stream, clears the partial answer, and goes
`interrupted` → `idle`.

## 6. Usage and cost control

`AIUsageManager` stores per-day counters in `data/assistant/usage.json` (git-ignored):
requests, input and output tokens (when reported), image requests, errors, rate-limit
events, latency. Limits are local policy, **not** claims about Gemini's quota:

- `BMO_AI_DAILY_REQUEST_LIMIT` (default 30 model calls per day); over it, BMO says so in
  character and the dashboard shows why.
- `BMO_AI_MIN_INTERVAL_MS` throttles consecutive requests.
- `BMO_AI_MAX_OUTPUT_TOKENS`, `BMO_AI_CONTEXT_TOKEN_BUDGET` bound each request.
- `BMO_ALLOW_PAID_AI_USAGE=false` (default) refuses an unlimited budget and never selects a
  paid service tier. The app cannot see whether a key's project has billing enabled: use a
  key from a project **without billing** to stay on the free tier.

## 7. Privacy and what leaves the device

| Data                                                                                 | Leaves the device?                                                                                                                                                  |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typed messages and recent conversation turns                                         | Yes, to Gemini when it is the active provider. Nothing with the mock provider.                                                                                      |
| Tool results (time, device status)                                                   | Yes, to Gemini, as part of the turn.                                                                                                                                |
| Camera frames                                                                        | M4: a single resized frame, only on an explicit request.                                                                                                            |
| Microphone audio                                                                     | Never streamed to the cloud. M2/M5: transcribed locally or by the browser (browser speech recognition may use the browser vendor's servers; the dashboard says so). |
| Game saves, personal photos, recordings, the final message, hidden narrative content | **Never.** The assistant has no access to them. Game hints (M3) will go through a read-only, spoiler-safe tool built from discovered progress only.                 |
| API key                                                                              | Stays in the backend `.env` (git-ignored), never in `VITE_*` variables or the bundle.                                                                               |
| Logs                                                                                 | Message text is not logged; errors are logged with keys redacted.                                                                                                   |

**Gemini free tier policy.** Under the Gemini API Additional Terms, content sent to unpaid
services (the free quota and AI Studio) may be used by Google to improve its products, and
human reviewers may read it (after being disconnected from the account). Google advises not
to send sensitive or personal information to unpaid services. In the EEA, Switzerland and the
UK the paid-service data terms apply to all usage. Read the current terms before relying on
this: <https://ai.google.dev/gemini-api/terms>. This is why the assistant never gets private
media or the game's personal content, and why memory (M3) stores only what the user explicitly
asks for.

Other measures: backend bound to `127.0.0.1`; no CORS middleware (cross-origin pages
cannot read responses), and the WebSocket refuses connections from foreign origins; tool
inputs validated with strict Pydantic models; no tool runs shell commands or touches paths
chosen by the model; user text, tool results and (later) camera content are untrusted data and
the personality says so explicitly.

## 8. RPG boundary

The assistant and the RPG are separate domains. In M1 the assistant knows only whether a game
is open. It has no game tools, no access to saves, memories, `public/personal/`, the narrative
docs, or `features/games/ending/`. A test checks that the request sent to the provider contains
none of the hidden narrative terms. M3 adds `get_game_status` / `get_available_game_hints` as
read-only tools built from **discovered** progress only.

## 9. Running and testing

### Install (macOS or Linux)

```bash
# macOS: brew install python node   (Python ≥ 3.10, Node ≥ 22)
make install                         # backend venv (+ Gemini SDK) and frontend packages
cp .env.example .env
```

Get a Gemini API key at <https://aistudio.google.com/apikey>, preferably from a project
without billing, and put it in `.env`:

```dotenv
BMO_LLM_PROVIDER=gemini
GEMINI_API_KEY=...
```

### Start

| Command                          | What                                                                  |
| -------------------------------- | --------------------------------------------------------------------- |
| `make dev`                       | Backend + frontend, provider from `.env` → <http://localhost:5173>    |
| `make dev-mock`                  | Same, forced to the offline mock provider (no key, no internet)       |
| `make backend` / `make frontend` | One side only                                                         |
| `make test`                      | Backend (pytest) + frontend (vitest); no credentials needed           |
| `make test-gemini`               | Optional live Gemini test (needs `GEMINI_API_KEY`, uses 1–2 requests) |
| `make lint` / `make build`       | Lint, format check, type check / production build                     |

In development the page shows the 800 × 480 device preview with virtual buttons on the left
and the dashboard on the right. Add `?kiosk` to the URL to see the screen alone, as on the
device.

### Manual test checklist (M1)

1. **Text conversation**: type "BMO, o que você está fazendo?" in _Conversa_. The face goes
   thinking (eyes up) → speaking (mouth moves, text appears) → idle.
2. **Listening**: focusing the text field puts BMO in `listening` (attentive eyes).
3. **Tools**: ask "Que horas são?" or "Fica feliz!". _Ferramentas_ shows the call, its
   validated arguments, duration and result; the face changes only after `set_expression`
   succeeds.
4. **Interruption**: send a message and press **X** (B) or _Cancelar_ while BMO answers.
5. **Offline / rate limit / timeout / tool failure**: toggle them in _Simulação_. BMO answers
   in character; the technical reason appears in _Provedor de IA_.
6. **Budget**: lower `BMO_AI_DAILY_REQUEST_LIMIT` and check the over-budget line.

Keyboard on the preview: arrows (directions), Z (A), X (B), Enter (START), Q (SELECT).
Space is A today (games use it); push-to-talk gets its own key in M2.

## 10. Risks and open points

- **Performance on the Pi**: Phaser at 30 FPS must not compete with local inference; local
  STT/TTS/LLM will be loaded on demand and paused during gameplay (M5–M7), measured first.
- **Wake word "BMO"**: no pretrained openWakeWord model is known for it; plan a custom model
  (M5) without blocking push-to-talk.
- **Browser speech recognition** is not offline in Chrome; it is a development convenience only.
- **Battery**: unavailable unless the power supply exposes it; reported as unavailable.
- **Space key**: shared with the A button in games; push-to-talk must not steal it during
  gameplay.
