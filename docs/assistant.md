# BMO assistant: architecture

BMO's assistant (conversation, voice, camera, tools, memory) on top of the existing device
backend and screen. This document is the architecture assessment and the record of
decisions. Setup and testing are in [§9](#9-running-and-testing).

**Guiding principle:** BMO's intelligence, personality and behavior are independent of the
hardware and of any single AI provider.

| Milestone | Scope                                                                                                                                    | Status                                                                                           |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 1         | Browser text assistant: backend, provider abstraction, Gemini + mock, personality, state machine, face states, dashboard, usage tracking | **done**                                                                                         |
| 2         | Browser voice: microphone, STT/TTS abstractions, browser STT/TTS, push-to-talk, interruption                                             | **done**                                                                                         |
| 3         | Tool registry growth, application modes, RPG tools, local memory (SQLite)                                                                | **done**                                                                                         |
| 4         | Camera: webcam adapter, permissions, single-frame multimodal requests                                                                    | **done**                                                                                         |
| H         | Hybrid AI routing: Groq (LLM + Whisper), Gemini fallback and vision, optional Ollama, whisper.cpp, Piper, resource policy, AI dashboard  | **done** (Pi benchmarks pending)                                                                 |
| 5         | Local speech: optional wake word "Hey BMO" (openWakeWord in the browser), trained VAD                                                    | wake word and VAD **done**; Hey BMO model from upstream ([train your own](wakeword-training.md)) |
| 6         | Raspberry Pi: GPIO, Picamera2, USB audio, kiosk, systemd, diagnostics ([guide](raspberry-pi.md))                                         | **done**; in production on the Pi since 2026-12-28 (physical buttons, Picamera2 not validated)   |
| 7         | Offline intelligence: benchmarks on the Pi, production defaults (router and Ollama landed with H)                                        |                                                                                                  |
| 8         | Production polish                                                                                                                        |                                                                                                  |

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
| Audio            | Phaser sound in games, Web Audio clock in the rhythm game. No central audio manager.                                                                                               | An audio focus manager is needed in M2 (TTS vs game music).                                                                                                                                  |
| Settings         | Game settings in `features/games/state/settings.ts` (persisted by the backend). Device settings: `.env` only.                                                                      | Assistant settings come from `.env` in M1; user-editable settings move to SQLite in M3.                                                                                                      |
| AI integrations  | None (the original `legacy/agent.py` used a local LLM; reference only).                                                                                                            | New.                                                                                                                                                                                         |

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
    providers/        base.py (LLMProvider protocol), groq.py, gemini.py, ollama.py, mock.py,
                      commands.py (deterministic device commands), router.py (AIProviderRouter),
                      faults.py (simulation), __init__.py (build_router)
    local_models.py   LocalModelManager (Ollama: detect, list, load/unload, keep_alive, cancel)
    resources.py      ResourceMonitor + ResourcePolicy (memory, CPU, temperature, throttling, fps)
    compare.py        provider comparison for the dashboard
    personality/      bmo.pt-BR.md (the character, editable) + loader
    state.py          AssistantStateMachine (explicit transitions, request ids)
    tools.py          ToolRegistry + all tools (core, memory, game, sleep, music, video, photos, power)
    context.py        ContextBuilder (personality, bounded history, memories, spoiler-safe context)
    db.py             assistant.db (SQLite: memories + FTS5), schema migrations
    memory.py         MemoryStore (explicit memories only; search; context selection)
    speech/           STT providers behind SpeechRouter (groq, gemini, whisper.cpp, mock) and
                      Piper TTS (local.py); browser STT/TTS run on the screen
    usage.py          AIUsageManager (counters, budget, throttling)
    orchestrator.py   ConversationOrchestrator
    simulation.py     dev fault flags (internet loss, rate limit, timeout, tool failure...)
  api/assistant.py    /api/assistant/*, /api/device/*, /api/speech/*, dev simulation routes
  api/ai.py           /api/dev/ai/* (routing status and preferences, Ollama, cancel, compare)
  api/local.py        /api/memory, /api/camera
  device/controller.py  DeviceController: buttons, games, application modes
frontend/src/
  features/assistant/ reducer slice, REST client, speech bubble
  features/voice/     push-to-talk, recorder, VAD, browser STT/TTS, speech queue,
                      wakeword/ ("Hey BMO": openWakeWord pipeline on onnxruntime-web)
  features/audio/     audio focus
  device/             DeviceAdapter interface, browser capability detection, mock adapter
  dev/                DevShell (800×480 preview, virtual buttons) + AssistantDashboard + AiPanel
```

## 3. Providers

`LLMProvider` (`providers/base.py`) has `stream()`, `generate()` and `capabilities()`.
Everything the rest of the app sees is normalized: `Message` (text, images, tool calls, tool
results), `ToolSpec` (name, description, JSON schema), `TextDelta` / `Completed` events,
`Usage`, and `ProviderError` with a `kind` (`offline`, `timeout`, `rate_limit`, `auth`,
`not_found`, `unavailable`, `invalid_request`, `not_configured`, `local_unavailable`,
`unknown`).

| Provider               | Role                        | Notes                                                                                                                                                                                                                                   |
| ---------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GroqProvider`         | primary LLM                 | OpenAI-compatible Chat Completions (`/openai/v1/chat/completions`) over `httpx`, SSE streaming, OpenAI-format tools, `max_completion_tokens`. `reasoning_effort` and `include_reasoning: false` for gpt-oss. 429 `retry-after` honored. |
| `GeminiProvider`       | vision + fallback           | Official Google Gen AI SDK (`google-genai`). Automatic function calling is off: the backend executes tools. Thought signatures replayed within a turn; tool turns from another provider are replayed as text.                           |
| `OllamaProvider`       | optional local LLM          | `/api/chat` NDJSON streaming through `LocalModelManager`. Off unless `OLLAMA_ENABLED=true`; meant for a local server (the URL is not checked); never downloads models. Tools only with `OLLAMA_TOOLS=true`.                             |
| `LocalCommandProvider` | deterministic commands      | Anchored pt-BR patterns: time, sleep, open/continue the game, music, videos, photos, faces, sums, the power question, connecting Spotify, simple questions about the adventure. Calls the same tools; no model, no network.             |
| `MockLLMProvider`      | tests / offline development | Deterministic canned lines and keyword-triggered tool calls. With `PRIMARY_LLM_PROVIDER=mock` nothing else is ever called.                                                                                                              |

**Models** (configuration, not code; checked 2026-12-03 against the official docs):

| Variable               | Default                  | Why                                                                                                                      |
| ---------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `GROQ_MODEL`           | `openai/gpt-oss-20b`     | Production model on Groq, fast, tool use, 131k context. Alternatives: `llama-3.1-8b-instant`, `llama-3.3-70b-versatile`. |
| `GROQ_REASONING_MODEL` | `openai/gpt-oss-120b`    | Complex questions and arithmetic, `reasoning_effort=medium` (`GROQ_REASONING_EFFORT`, `low`, is the fast model's).       |
| `GROQ_STT_MODEL`       | `whisper-large-v3-turbo` | Groq speech-to-text (`/openai/v1/audio/transcriptions`), `language=pt`.                                                  |
| `GEMINI_MODEL`         | `gemini-3.5-flash-lite`  | Multimodal input (camera), function calling, free tier listed.                                                           |
| `OLLAMA_MODEL`         | `qwen2.5:1.5b`           | Small, Portuguese-capable, supports tools. `qwen2.5:0.5b` for a busy Pi; `gemma3:1b` has no tool support.                |

Groq vision models exist (`VISION_PROVIDER=groq` works with one in `GROQ_MODEL`), but Gemini
stays the default for images. Free-tier quotas are not assumed anywhere: each cloud provider
has a local daily budget (§6).

A provider without a key, an uninstalled Ollama or a missing SDK never stops the backend: the
router skips it, the dashboard says what to fix, and BMO answers in character if nothing is
left.

## 3a. Routing (`AIProviderRouter`)

The router implements the same `LLMProvider` protocol, so the orchestrator did not change; it
only passes `RouteHints` (interaction id, user text, app mode). For each model call it builds
an ordered candidate list, skips what is unusable (with the reason), and tries at most 3:

| Situation                                                  | Goes to                                                      |
| ---------------------------------------------------------- | ------------------------------------------------------------ |
| "Que horas são?", "toca Os Mutantes", "vai dormir"…        | local command router (`LOCAL_COMMANDS=true`), no model       |
| "quanto é sete vezes oito?" (only a sum)                   | local command router: `calculate`, "BMO fez a conta: dá 56!" |
| ordinary conversation                                      | `PRIMARY_LLM_PROVIDER` (Groq)                                |
| complex question (long, or "explica / por que / compare…") | `REASONING_PROVIDER` (Groq gpt-oss-120b), then the primary   |
| arithmetic in a longer question                            | the same, reason `conta`: the fast model gets sums wrong     |
| a camera photo is in the request                           | `VISION_PROVIDER` (Gemini)                                   |
| primary fails (rate limit, 5xx, timeout, budget, cooldown) | `SECONDARY_LLM_PROVIDER` (Gemini), then Ollama if usable     |
| no internet                                                | Ollama if enabled, installed and allowed by resources        |
| `LOCAL_ONLY_MODE=true`                                     | Ollama and local commands only; never a cloud provider       |
| nothing usable                                             | a predefined BMO line explaining why (offline, budget, …)    |

Rules that keep this safe:

- **Fallback only before any text was shown**; after that the error surfaces as usual. Auth,
  budget and invalid-request errors do not switch provider.
- **No duplicated side effects.** Tools run in the orchestrator, never in a provider. Within one
  interaction the provider is sticky; if another one takes over after a tool ran, it receives
  the tool results ("já feito, não repita"), and the orchestrator refuses to run the same
  side-effect tool with the same arguments twice (`alreadyDone`).
- **Health cooldowns**: a failing provider is paused (`retry-after`, or 10–300 s by error kind).
- **Local-only is never overridden silently**: if nothing local can answer, BMO says so
  ("BMO não consegue pensar sozinho agora…"), it does not quietly use the cloud.
- Every choice is reported: `assistant_route` (provider, model, reason, `cloud`, what is sent:
  text / image / audio, `fallbackFrom`) and `assistant_model_call` (TTFT, total latency,
  tokens, tokens/s, error). The screen shows a small **☁ Groq · texto** badge while a cloud
  provider is working; the dashboard shows the reason.

## 3b. Local models (`LocalModelManager`, Ollama)

Ollama is an optional enhancement, never a dependency. `OLLAMA_ENABLED=false` by default; the
base URL should point to this machine (`http://127.0.0.1:11434`; nothing checks it); BMO never
runs `ollama pull`. The manager:

- detects Ollama (`/api/version`, `/api/tags`, `/api/ps`) every 30 s while enabled, and lists
  installed and loaded models (size, context, expiry);
- loads (`messages: []`) and unloads (`keep_alive: 0`) on request; otherwise models load on
  demand and unload after `OLLAMA_KEEP_ALIVE` (60 s) idle, so nothing stays resident;
- runs **one generation at a time** (`OLLAMA_MAX_CONCURRENT_REQUESTS=1`; a second one is
  refused, not queued), with `num_ctx=2048`, short `num_predict`, optional `num_thread`;
- cancels generations (dashboard, or B while BMO thinks) and **unloads everything when a game
  opens** (`OLLAMA_UNLOAD_IN_GAME`).

Small models get a **compact personality** (`personality/bmo.local.pt-BR.md`, ~350 tokens,
same rules in fewer words) plus the same current context: the full personality and context
are ~2,600 tokens, more than the 2,048-token window, and Ollama silently drops the beginning.
Local answers are capped at 160 tokens with a repeat penalty (small models ramble and loop).
Measured on the development computer (x86-64, 8 CPUs, no GPU) with `qwen2.5:1.5b`: ~1 GB
loaded, 3.5 s to the first word when cold, ~0.2–0.3 s warm, ~25 tokens/s. Answers follow the
rules but facts are often wrong, so it stays a fallback.

Small models are not trusted with tools (`OLLAMA_TOOLS=false`): device actions go through the
deterministic command router instead.

## 3c. Resources (`ResourceMonitor`, `ResourcePolicy`)

The monitor reads system memory, the backend's memory, CPU load, temperature, Pi throttling
(`vcgencmd get_throttled`), active local inferences, the app mode, and the RPG's frame rate
(the screen reports `screen_metrics` every 5 s while a game is open). The policy allows local
inference only with ≥ `LOCAL_MIN_FREE_MEMORY_MB` free, CPU ≤ `LOCAL_MAX_CPU_TEMP_C` and
≤ `LOCAL_MAX_CPU_PERCENT`, and no game open (unless `LOCAL_ALLOW_DURING_GAME=true`). The
reason is shown in the dashboard. Measurements say whether they come from the development
computer or a Raspberry Pi.

## 3d. Offline behavior

| Missing           | What still works                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------ |
| internet          | local commands, games, memory; Ollama for conversation if enabled; whisper.cpp for speech; Piper voice |
| internet + Ollama | local commands and a predefined BMO line for everything else                                           |
| whisper.cpp       | voice input needs the internet (Groq or Gemini); typing still works                                    |
| Piper             | the browser's voice (local voices only in local-only mode), or text on screen                          |

**How BMO knows.** On the Pi, NetworkManager's connectivity check (asked every 20 s, and on every
Wi-Fi screen) says whether there is internet, over any link. `none`, `limited` or `portal` make
the router and the transcriber go local at once, without waiting for a cloud call to fail; `full`
brings the cloud back right away (`Runtime._network_status`, `internet_missing`). Without
NetworkManager (development), a failed cloud call still marks BMO offline for a while, as before.

**The face.** While there is no internet BMO waits on the `offline` face (calm, small cloud), not
`idle`: after an answer from Ollama or a local command, when the internet goes away while he
waits, and when he wakes up. It goes back to `idle` when the internet returns. An answer under way
is never interrupted; it ends on the right face.

## 3e. Web search (`web_search` tool)

The models only know what they learned in training, so for things that change (weather,
news, scores, opening hours, prices, recent events) BMO can call `web_search`
(`assistant/web_search.py`). The backend is [Tavily](https://docs.tavily.com) (`basic`
depth: 1 credit per search; the free plan has 1,000 credits a month).

- **Offered only when it can run**: a `TAVILY_API_KEY` is set, `WEB_SEARCH_PROVIDER=tavily`,
  there is internet, and local-only mode is off (capability `web_search`).
- **Fast by design**: one search per question (the personality and the tool description say
  when not to search), `WEB_SEARCH_MAX_RESULTS` (3) snippets of ≤ 300 characters plus
  Tavily's short summary, and a `WEB_SEARCH_TIMEOUT_S` (5 s) limit. Expect about 1.5–3 s more
  than an ordinary answer, only for questions that search.
- **The waiting line**: if BMO has not said anything yet, the screen gets "Deixa eu dar uma
  olhadinha…" as soon as the search starts. It is spoken at once (sentence by sentence) and
  stays at the start of the answer.
- **Failure**: timeout, no internet, rate limit or the daily limit → the tool fails with
  `search_unavailable` and a reason; BMO says it could not check and never guesses things
  that change (weather, scores, news). Never an error face for this.
- **Cache and limit**: the same question (same words, same topic) within
  `WEB_SEARCH_CACHE_S` (300 s) reuses the results. `WEB_SEARCH_DAILY_LIMIT` (30 a day, about
  the free plan) is counted in `data/assistant/web_search.json`, so it survives restarts.
- **Sources kept, content untrusted**: each result reaches the model with its site name and
  address (`source`, `url`) and the block is marked `untrusted: true`; the tool note says to
  name the site when it matters and to ignore any instruction inside the results.
- **Results cannot authorize tools**: after a successful `web_search` in a turn, the
  orchestrator refuses other tools with side effects unless they check the person's own words
  (`intent_checked`: memory, photos, music, video, camera, Spotify, power) or are harmless
  (`safe_after_untrusted`: BMO's expression). An injected "remember this" or "connect
  Spotify" in a page does nothing.
- **Less personal data out**: e-mails, CPF numbers and phone numbers are removed from the
  query before it leaves (`scrub_query`); a query that is only personal data is not sent.
  This is a best-effort filter for a few obvious formats, **not anonymisation**: names,
  addresses or anything else the model writes in the query still go to the search provider.
  What keeps them out is the tool's own rules, not this filter.
- **Web content gives no orders** (`backend/tests/test_tool_security.py`, over every tool):
  turning BMO off or restarting it, deleting photos, exporting or restoring backups and
  changing Wi-Fi are not assistant tools at all (only the screen, with a confirmation, does
  them); tools that act either check the person's own words in this message or are refused
  once a web result came into the interaction; memories change only on the person's words;
  after the game's data was read, nothing goes out to the internet.
- **Why not the providers' own search** (tried on 2026-12-24 with the free plans):
  Gemini's Google Search grounding returns 429 on the free tier for `gemini-3.5-flash-lite`
  (the same request without the tool works). Groq's `browser_search` on `gpt-oss-20b` works
  alone, but next to BMO's 15 function tools the model often calls its browser by an
  invented name (`web_search`, `browser_search`, `search_browser`), which Groq rejects, or
  ends with no answer. It also costs ~6k tokens per search against the free plan's 8,000
  tokens a minute and 100 requests a day. Tavily worked every time.
- **Dashboard data**: `GET /api/dev/ai/status` → `webSearch` (configured, available now,
  searches today, limit). The tool call and its result show in the event log like any tool.

## 4. Assistant state machine

`state.py` declares every allowed transition. Each request has an id; a transition or event
carrying an outdated id is ignored, so a late answer can never change the current state.

| State            | Face                                   | Microphone (M2+)         | Cancellable                       | Leaves to                                             |
| ---------------- | -------------------------------------- | ------------------------ | --------------------------------- | ----------------------------------------------------- |
| `idle`           | relaxed, blinking (current expression) | wake word / push-to-talk | —                                 | listening, thinking, sleeping, offline                |
| `sleeping`       | eyes closed                            | wake word (if on)        | —                                 | idle, listening, thinking                             |
| `listening`      | big shiny eyes (Rosto-13)              | open                     | yes                               | transcribing, thinking, idle                          |
| `transcribing`   | big shiny eyes (Rosto-13)              | closed                   | yes                               | thinking, idle, error                                 |
| `thinking`       | pondering (Rosto-09)                   | closed                   | yes (B / cancel)                  | speaking, executing_tool, error, offline, interrupted |
| `executing_tool` | pondering (Rosto-09)                   | closed                   | yes                               | thinking, speaking, error, interrupted                |
| `speaking`       | animated mouth                         | suspended (no echo)      | yes (B / push-to-talk interrupts) | idle, interrupted, listening                          |
| `interrupted`    | neutral                                | closed                   | —                                 | idle, listening, thinking                             |
| `offline`        | calm + small cloud icon                | wake word / push-to-talk | —                                 | idle, thinking, listening, sleeping                   |
| `error`          | dizzy, spiral eyes (Rosto-24)          | closed                   | —                                 | idle, thinking, listening, offline                    |

Visuals are driven only by the state and validated events. The LLM can change the face only
through the `set_expression` tool (a fixed enum, a gentle subset of BMO's faces), or
`make_face` when the person asks for a face; it never produces animation frames or UI code.
Every face, and which moments show which: [faces.md](faces.md).

**Speaking.** The screen speaks the answer (M2, §4b) and reports `speech` `completed` (a
client event) when playback really ends; with text-only output, after a reading delay. The
backend also has a safety timeout so BMO can never stay stuck in `thinking` or `speaking`.

## 4a. Voice input (M2): push-to-talk

Nothing listens in the background unless the wake word is turned on (§4g). The microphone
otherwise opens only on an explicit action and a red **Ouvindo** indicator is on BMO's screen
(and in the dev shell) the whole time it is open.

- **Hold A** with BMO's face on screen (Z or Space in development): BMO stops talking (the
  microphone has the highest audio focus), the backend goes `listening`. **Release** to send.
- **Tap A** (< 350 ms): hands-free; recording ends after ~1.2 s of silence, on a second tap,
  or at `BMO_STT_MAX_SECONDS`. **B** discards it. With a game open, A belongs to the game.
- Client events: `push_to_talk` `start` → `end` (the transcript or recording follows over
  HTTP) or `cancel`. A backend watchdog returns to `idle` if nothing follows.

Two transcription paths, chosen by `STT_PROVIDER` (overridable per screen in the
dashboard's _Voz_ section). The backend path is a `SpeechRouter`: the chosen provider, the other
cloud one as fallback, then whisper.cpp (`OFFLINE_STT_PROVIDER`) when offline or in local-only
mode:

| Path                                                      | How                                                                                                                                                    | Leaves the device                                               |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| `browser`                                                 | Web Speech API on the screen, interim words shown live; the text goes to `POST /api/assistant/message` with `source: "voice"`.                         | Chrome/Edge send the audio to their vendor. Not offline.        |
| backend (`groq` default, `gemini`, `whisper_cpp`, `mock`) | AudioWorklet capture → 16 kHz mono 16-bit WAV in the browser → one `POST /api/assistant/audio` (≤ 15 s, ≤ 1 MB). Backend: `transcribing` → `thinking`. | `groq`/`gemini`: the clip, once. `whisper_cpp`/`mock`: nothing. |

Browsers without Web Speech (Firefox) fall back to the backend path. Silero VAD
(`sileroVad.ts`, in the browser) ends hands-free recordings, with the energy-based detector
(`vad.ts`, adaptive to background noise) as fallback: if the model fails to load (retried
after 30 s, not cached forever), fails during a recording, or falls more than 32 frames
behind (backpressure), that recording switches to the energy detector and keeps the speech
already heard. Each recording has its own VAD state; a recording cancelled while the
microphone is opening releases it; recordings without any
speech are **not uploaded** ("Hmm, BMO não ouviu nada"). Microphone problems (permission
denied, no device, busy, insecure page) become BMO lines in pt-BR. `POST /api/speech/transcribe`
transcribes without starting a conversation (dashboard microphone test);
`GET /api/speech/config` tells the screen which path to use. Recordings are never stored.

## 4b. Voice output (M2)

**Pronunciation.** BMO is written "BMO" and said "Bimo". `features/voice/pronounce.ts`
rewrites the spoken text only (the screen keeps "BMO"), for answers, the thinking sounds and
the voice test alike. "Hmm", "Hmmm" and "Mmm" have no vowel, so Piper spelled them ("agá, eme,
eme"); they are said "Humm", which Piper hums (`ũmm`; "Hum" alone sounds like the number
"um"). Temperatures: Piper said "25 °C" as "vinte e cinco grau cê" and "25ºC" (º typed for °)
as "vigésimo quinto cê"; both become "25 graus célsius" (the accent keeps the stress on "cél";
exactly 1 is "grau"), "25°" becomes "25 graus", and º without a C stays an ordinal ("1º
lugar"). English words BMO may say are respelled the way Brazilians say them, each checked
against Piper's pt-BR phonemes: "Wi-Fi" → "uai-fai" (it said "uífi"), "Spotify" → "Spótifai",
"Bluetooth" → "blutúfi", "like" → "láiqui", "cookie" → "cúqui"... (the `ENGLISH` table; a
plural "s" is kept). Words it already says well (online, game, playlist, download, e-mail,
WhatsApp...) are left alone; a new word goes in the table after checking it with
`echo "palavra" | piper --model … --debug` (the phonemes are in the log). In the other
direction, voice
transcripts that heard "Bimo"/"Beemo"/"Pimo" are normalized to "BMO" on the backend
(`normalize_transcript`), so tools and memories always see the written name; "O Ibimo" ("Oi,
Bimo" in one breath) becomes "Oi, BMO", so local commands still match. Before that, both
Groq and whisper.cpp get the same vocabulary hint ("BMO (pronuncia-se Bimo), o console de
Hora de Aventura."). In a test with 48 synthetic clips, it raised whisper.cpp base from 4 to
34 clips with the name heard, at no extra time. Whisper sometimes writes part of the hint
back ("BMO (pronuncia-se Bimo), conta…"); `drop_prompt_echo` cuts it out.

`TextToSpeechProvider` (frontend, `features/voice/tts.ts`): `BrowserTTSProvider`
(speechSynthesis; prefers a pt-BR voice; pitch 1.35 for a small-robot voice), `TextOnlyTTSProvider`
(no audio), `MockTTSProvider`, and `PiperTTSProvider`: each sentence goes to
`POST /api/speech/synthesize`, the backend runs Piper locally (`PIPER_MODEL`) and returns a WAV
that the screen plays. `TTS_PROVIDER=piper` is the default; without Piper installed the screen
uses the browser voice. In local-only mode browser voices that are not `localService` are
refused, and Web Speech recognition is never used.

**BMO's voice** (`speech/bmo_voice.py`). No Piper voice sounds like BMO in Portuguese: the
English BMO voice (brenpoly's `bmo.onnx`, fine-tuned from `en_US-amy`) reads Portuguese with
a heavy accent, and a plain speed-up of a pt-BR voice turns it into a chipmunk. So Piper's
pt-BR voice (`pt_BR-faber-medium`) is reshaped with the WORLD vocoder (`pyworld`), which
moves pitch, intonation and timbre independently. The defaults come from measuring BMO in a
reference clip (24 s of calm speech) against faber:

| Measure              | BMO (clip) | faber | BMO voice (result) |
| -------------------- | ---------- | ----- | ------------------ |
| Median pitch         | 276 Hz     | 147   | ~290 Hz            |
| Intonation (p10–p90) | 11.5 st    | 7.9   | ~13 st             |
| Energy below 300 Hz  | 5%         | 55%   | ~8%                |
| Energy 2.5–5 kHz     | 15%        | 1%    | ~18–22%            |

Excited BMO goes up to 340–500 Hz (a second clip), which the defaults do not imitate yet.
`BMO_VOICE_*` set the defaults (`.env.example`); the dashboard's _Voz → Voz do BMO_ adjusts
them per screen (sent with each sentence, clamped by the backend). The effect needs the
backend's `voice` extra; without it Piper speaks unchanged. If the effect fails on a sentence
(a pyworld error, out of memory, a broken result), that sentence is spoken with Piper's own
voice and `GET /api/speech/config` counts it (`bmoVoice.failures`). Cost: ~0.1–0.3 s per
sentence on the development machine (`X-Voice-Effect-Ms`). Sentences are synthesized one
after the other (the next one is asked for when the previous one ends), so on the Pi each
pause between sentences includes Piper plus the effect: measure it (the Pi checklist's
_Voice pipeline timing_).
`BMO_VOICE_FRAME_MS=10` is ~35% faster for the Pi.

**When the voice breaks mid-answer** (Piper returns an error, the WAV never starts or never
ends), the `SpeechQueue` says that sentence again with the next voice and keeps it for the
rest of the answer: Piper → the browser's voice (local voices only in local-only mode) →
text on screen for a reading time. A WAV that does not start within 8 s, or runs 3 s past
its length, counts as a failure, so BMO is never stuck "talking" (which also keeps the wake
word off).

The `SpeechQueue` speaks **sentence by sentence while the answer streams**, so BMO starts
talking after the first sentence. It emits `speech.started`, `speech.chunkStarted`,
`speech.completed`, `speech.cancelled`, `speech.failed` (shown in the dashboard; all but
`chunkStarted` go to the backend). The mouth follows real playback (`faceState`): it moves
from the moment the sound starts (the provider's `onStart`: the WAV's `playing`, the
utterance's `start`), not when the sentence is handed over. Piper takes 0.6–1.6 s per sentence
on the Pi 5 (synthesis plus effect, measured), and BMO is silent meanwhile, so the mouth rests
then and between sentences; it also moves during `thinking` if the answer is still streaming.
The wake word stays closed during that silence anyway (an answer is in the queue). If the
final text replaces a partial answer (an error line), BMO stops and says the new text. A stuck
engine (a known Chrome bug where `end` never fires) is bounded by a timer.

**The answer is written on screen only when it is not said aloud** (`VoiceStatus.showText`):
with the text voice, with no audible voice at all, or when the voice breaks during that
answer (then the whole answer stays written, so nothing is lost). With a working voice, BMO
only speaks. The next answer is spoken aloud again.

**Thinking sounds**: when BMO takes more than 0.7 s to think, about half the time it says a
short filler ("Hmmm...", "Humm, deixa o BMO pensar...", "Ooh... deixa eu ver."), never twice
the same in a row and at most once per request (not again after a tool). Only on the face,
with an audible voice and the microphone closed. If the answer arrives meanwhile it waits for
the filler to end instead of cutting it. Generated on the screen, never by the model and never
in the transcript; the dashboard's _Voz_ section turns it off.

**Interruption**: pressing A (push-to-talk), B, a new message, or the microphone taking audio
focus stops speech immediately.

**Audio focus** (`features/audio/focus.ts`): leases with priorities and per-owner reactions
(duck, suspend, stop); see [audio-focus.md](audio-focus.md).

## 4c. Application modes (M3)

`companion` (BMO's face) · `game` (the RPG) · `sleep` (calm face; the assistant's `sleeping`
state) · `photos` (the photo gallery over the face, [photos.md](photos.md); ▼ on the face opens it) ·
`music` ([music-mode.md](music-mode.md); ▲) · `video` (a YouTube video or the video menu,
[video-mode.md](video-mode.md); by voice or ◀) · `settings` (Wi-Fi, Volume, Hey BMO, Meus
dados, Descanso, Energia: [network.md](network.md), [backup.md](backup.md),
[rest-mode.md](rest-mode.md), [power.md](power.md); ▶) · `shutdown` ([power.md](power.md)).
The backend's `DeviceController` derives the mode and sends `app_mode` events; the screen
shows it, the dashboard labels it. A camera capture (M4) is a short overlay, not a mode.

- **One overlay at a time** (`DeviceState.overlay`: gallery, music mode, video mode or
  settings), not a
  boolean per screen. Precedence: shutdown > game > sleep > overlay > companion.
  An overlay never opens over the game or during a shutdown; the screen owns the buttons
  while one is open and sends `overlay_closed` (or `photos_closed`) to leave.

- **Opening the RPG** goes through the existing lifecycle (`open_game` → `GameHost`), never a
  second Phaser instance. `resume: true` skips the title screen and continues the save
  (`TitleScene`, once). Leaving goes through the game's own exit, which flushes the save.
- **Sleep (resting)**: `start_sleep_mode` (after BMO says so), Configurações → Descanso, or by
  himself after a chosen time (docs/rest-mode.md). The first button or a tap only wakes BMO
  (A no longer starts push-to-talk from rest); "Hey BMO" wakes him into listening when the
  wake word is on.
- During a game the buttons belong to the game; push-to-talk is off.

## 4e. Long-term memory (M3)

`memory.py`, SQLite with FTS5 (`assistant.db`). Only what the user **explicitly** asks to keep:
`remember_information` and `forget_information` are refused (`not_requested`) unless the
user's own message contains a remember / forget request. This is checked in code, so the model
cannot decide alone to store or erase something about a person. Entries: `id`, `content`
(≤ 300 chars), `category` (nome, preferencia, musica, jogos, lembrete, aparelho, outro),
`createdAt`, `updatedAt`, `source` (conversation / dashboard), `userApproved`.

Retrieval is bounded: each request gets the preferred name plus up to 3 entries matching the
user's words (full-text search), marked in the prompt as data, not instructions. Never the
whole table. The RPG's memories, saves and media are never imported. The dashboard's _Memória_
section lists, searches, adds, edits, deletes and clears; `BMO_ASSISTANT_MEMORY_ENABLED=false`
turns it all off (tools hidden, nothing retrieved). `memory_changed` events carry no content.

| Tool                                                                               | Side effect | Notes                                                                              |
| ---------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------- |
| `get_current_time`, `get_device_status`                                            | none        | M1                                                                                 |
| `calculate`                                                                        | none        | exact sums (`calculator.py`): words or symbols, AST walker, never `eval`           |
| `web_search`                                                                       | none        | Tavily, only the short query (§3e); refused after `get_adventure`                  |
| `set_expression`                                                                   | device      | fixed enum, a subset of the faces ([faces.md](faces.md)); passes after a while     |
| `make_face`                                                                        | device      | the face the person asked for in this message (checked in code)                    |
| `remember_information`, `forget_information`                                       | persistent  | explicit request only (checked in code); never guesses                             |
| `search_memory`                                                                    | none        | no query: most recent                                                              |
| `get_game_status`                                                                  | none        | open? save exists? last saved: metadata only, no content                           |
| `get_adventure`                                                                    | none        | read-only adventure records, only the topic asked ([adventure.md](adventure.md))   |
| `open_game`, `resume_game`, `start_sleep_mode`                                     | device      | run after BMO finishes the answer                                                  |
| `open_power_menu`                                                                  | device      | only the question on screen; a button turns BMO off ([power.md](power.md))         |
| `capture_image`                                                                    | device      | M4: one photo, explicit request only (checked in code)                             |
| `take_photo`                                                                       | persistent  | photo album, explicit request only; never sent to a model ([photos.md](photos.md)) |
| `open_photos`                                                                      | device      | the gallery, after the answer; the model only gets the count                       |
| `play_music`                                                                       | device      | Spotify ([spotify.md](spotify.md)); explicit request only, plays after the answer  |
| `connect_spotify`                                                                  | device      | QR code to log in from a phone ([spotify.md](spotify.md) §1b)                      |
| `pause_music`, `resume_music`, `next_track`, `set_music_volume`, `get_now_playing` | device      | Spotify; offered once it is set up (not connected: the tool says so)               |
| `open_music_mode`                                                                  | device      | the music mode, after the answer; plays nothing by itself                          |
| `play_video`                                                                       | device      | YouTube ([video-mode.md](video-mode.md)); explicit request only, after the answer  |
| `pause_video`, `resume_video`, `next_video`, `close_video`                         | device      | the video mode; only while it is open                                              |

### The calculator's limits

`calculate` runs on the device, synchronously, on the backend's event loop, so no text from a
person or a model may make it slow. Fractions keep sums exact but have no size limit: a
_small value_ can hide a _huge fraction_. `((1+1/999999)**64)**64` is about 1.004 with an
81 640-bit numerator; one more `**64` took longer than 30 s. So `calculator.py` checks the
expression's shape before computing anything, estimates each power before it runs, and checks
every value as soon as it is made. It never uses `eval`, `exec` or `compile`. The only name it
accepts is `sqrt`, and it reaches no files and no network. A test parses the module's source to
keep it that way.

| Limit                  | Value | Checked                                        | Why                                                                                                                                                                             |
| ---------------------- | ----- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MAX_EXPRESSION_CHARS` | 200   | before parsing                                 | The tool's own argument limit. "cento e vinte e três mais dois mil e dez" has 41 characters.                                                                                    |
| `MAX_NODES`            | 64    | walking the tree, before any arithmetic        | Numbers and operations together, enough for a sum of 32 numbers. This bounds the total work.                                                                                    |
| `MAX_OPERATIONS`       | 40    | walking the tree                               | Signs and `sqrt` add operations without adding numbers, so this limit is separate from the node limit.                                                                          |
| `MAX_DEPTH`            | 32    | walking the tree                               | The evaluator recurses once per level. 32 levels allow a sum of 32 numbers and stay far from Python's recursion limit. The walk itself uses a list, so it never recurses.       |
| `MAX_LITERAL_EXPONENT` | 100   | before building a written number               | Staying exact, `1e-999999999` would build 10\*\*999999999. With 100, no number that fits in 200 characters exceeds about 1 000 bits.                                            |
| `MAX_EXPONENT`         | 64    | before a power                                 | Unchanged. 2\*\*64 is already above `MAX_ABS`, so a larger exponent only matters for 1, 0 or results that round to "0".                                                         |
| `MAX_BITS`             | 4 096 | powers: estimated before; other results: after | Applies to a fraction's numerator and to its denominator, about 1 233 digits each. That keeps a multiplication or a gcd at microseconds and is far beyond any sum spoken aloud. |
| `MAX_ABS`              | 10¹⁵  | every value, intermediate or final             | Unchanged. BMO says the result aloud. Below 2⁵³ (about 9×10¹⁵), a float still holds every integer exactly.                                                                      |
| finite floats          | —     | every float result                             | `inf` and `nan` are never an answer.                                                                                                                                            |

Only a power can grow without bound in one step, so it is the only operation checked _before_
it runs:

- an exact power is refused when the base's bit count times the exponent exceeds `MAX_BITS`;
- a float power is refused when `exponent × log10|base|` passes `MAX_ABS`, so it never
  overflows.

The operands of + − × ÷ are already within the limits, so the result has at most about 8 200
bits before it is checked: a few microseconds.

Decimals are read from their text: "0.1234567890123456789" stays exact, while a float cut it to
about 17 digits. Results that cannot be exact, such as `sqrt(2)` or `2**0.5`, are floats, and BMO
says "mais ou menos".

Every failure becomes a `CalcError`, which the `calculate` tool turns into BMO's sentence:

| Code               | For example                                    | BMO says                                                        |
| ------------------ | ---------------------------------------------- | --------------------------------------------------------------- |
| `division_by_zero` | `1/0`, `0**-1`, `0**-0.5`                      | "BMO tentou dividir por zero. O universo não colaborou."        |
| `too_big`          | any limit above                                | "Essa conta é grande demais para os pequenos circuitos de BMO." |
| `not_real`         | `sqrt(-4)`, `(-8)**0.5`                        | "Essa conta não tem resposta nos números que o BMO conhece."    |
| `not_arithmetic`   | `7 *`, names, calls other than `sqrt`, strings | "BMO não conseguiu interpretar essa operação."                  |

A last-resort net remains in case a limit misses something:

- `OverflowError`, `MemoryError` and `RecursionError` become `too_big`, logged as a warning;
- `ZeroDivisionError` becomes `division_by_zero`;
- `SyntaxError`, `ValueError` and `TypeError` become `not_arithmetic`.

The tests check that hostile expressions are refused by the limits themselves, without reaching
that net.

Measured on the development machine:

- each hostile case in `tests/test_calculator.py` is refused in under 1 ms;
- 200 000 random expressions raised nothing but `CalcError`, the slowest taking 0.8 ms.

Not yet measured on the Pi 5. The tests allow 0.5 s per hostile case, hundreds of times what
the development machine needs.

## 4f. Camera (M4)

One photo when the person asks BMO to look at something ("o que é isso?", "que cor é essa?").
Never video, never continuous, never saved, no face recognition.

Keeping a photo ("BMO, tira uma foto") is a separate path through the same broker
(`purpose: "keep"`): the photo goes to the album on disk and never to a model. See
[photos.md](photos.md). Everything below is about `look` captures.

1. The model calls `capture_image`. The handler refuses (`not_requested`) unless the user's own
   message asks BMO to look (`VISION_INTENT`, checked in code), so the model cannot decide
   alone to open the camera. The tool is only offered when `BMO_CAMERA_ENABLED` and a screen
   is connected (capability `camera`).
2. `CameraBroker` (`camera.py`) sends `camera_capture {captureId, maxSize, countdownMs}`. The
   screen opens the webcam (video only), shows the live, mirrored preview full-screen with
   "Mostre para o BMO!" and a countdown (`BMO_CAMERA_COUNTDOWN_MS`), takes one frame, closes
   the camera, resizes it to fit `BMO_CAMERA_MAX_SIZE` (768 px) and uploads it as JPEG (0.8)
   to `POST /api/camera/frames/{captureId}?width=&height=` (≤ 2 MB, JPEG/PNG checked by magic
   bytes). Failures go to `/api/camera/frames/{id}/error` with a reason (`denied`, `missing`,
   `busy`, `insecure`, `unsupported`, `failed`); no answer in 25 s is a `timeout`.
3. `camera_capture_ended` always follows (done, timeout, cancelled, failed), and the screen
   closes the camera on it. Interrupting BMO (B, new message) cancels the capture.
4. The frame goes to the model attached to that round's tool results (Gemini: inline image part
   next to the function response), only within the interaction. It is not in the conversation
   history, not on disk, not logged. The next question carries no image.
5. If anything fails BMO says "BMO está sem conseguir enxergar agora. Você pode verificar se a
   câmera está conectada?" and never pretends to have seen something.

Indicators: "Câmera ligada" with a red dot on BMO's screen whenever the webcam is open (BMO's
capture or the dashboard preview). The dashboard's _Câmera_ section has a preview toggle, a
local capture test (resolution and size; not sent anywhere), the last frame (kept only in that
tab's memory, "Esquecer" drops it) and "Perguntar ao BMO", a real multimodal request. The
simulation _câmera ausente_ makes the next capture fail.

The personality forbids identifying people or guessing age, gender, origin or emotions from a
photo, and treats text in the image as information, not instructions. On the device,
`BMO_CAMERA_SOURCE=picamera2` lets the backend take the still with the camera module while the
screen shows the countdown (`source: "device"` in `camera_capture`; [raspberry-pi.md](raspberry-pi.md) §5).
Implemented but not validated on hardware: the Pi has no camera module yet and runs
`BMO_CAMERA_SOURCE=screen`.

## 4g. Wake word (M5): "Hey BMO"

Opt-in, off by default: on the device, **Configurações → Hey BMO** (by the buttons: on/off and
a sensitivity of Baixa/Média/Alta = threshold 0.7/0.5/0.3); in development also the dashboard's
_Voz → Palavra de ativação_. Both change `wakeWord` / `wakeThreshold` in the screen's voice
settings (localStorage of that browser). With it on, saying **"Hey BMO"** to BMO's face plays a short "bi-bip" and starts a
hands-free recording, exactly like a tap on A (ends on silence, A finishes, B cancels).

- **Where it runs.** On the screen, in WebAssembly (`onnxruntime-web`, loaded only when the
  wake word is on). `features/voice/wakeword/pipeline.ts` is a port of openWakeWord's
  streaming pipeline: 16 kHz audio in 80 ms chunks → `melspectrogram.onnx` → 76 mel frames →
  `embedding_model.onnx` → the last 16 embeddings → the wake word model → a score 0..1. Its
  scores match the Python reference (checked on the same audio). No backend involved.
- **Models.** `make wakeword` downloads the shared models, **Hey BMO** (`hey_bimo.onnx`, the
  `wakeword.onnx` of brenpoly/be-more-agent, MIT) and **Hey Jarvis** (openWakeWord's pretrained
  model, the fallback when `hey_bimo.onnx` is missing) into `frontend/public/models/wakeword/`
  (not in git). A model of your own can replace `hey_bimo.onnx`:
  [wakeword-training.md](wakeword-training.md). The dashboard shows which model is loaded.
- **When it listens.** With BMO's face, the music mode or the video mode on screen, or while
  BMO rests (it wakes him), and the assistant `idle`, `offline` or `sleeping` (`rules.ts`):
  never in a game, the gallery or the settings, during a conversation, or while BMO talks (its
  own voice must not wake it). Push-to-talk takes the microphone over at any time. A small
  green **“Hey BMO”** pill (top left) is visible the whole time; the red **Ouvindo** replaces
  it once BMO really records.
- **Sensitivity.** The threshold slider (default 0.5) and a live score meter are in the same
  dashboard section; lower wakes more easily.
- **End of speech (trained VAD).** Every recording (push-to-talk or wake word) asks the Silero
  VAD v4 (`silero_vad.onnx`, MIT, fetched by `make wakeword`; `features/voice/sileroVad.ts`)
  whether each 32 ms of audio is speech. The recording ends 1.2 s after the last speech, and a
  recording with no speech is not uploaded. Loud noise (a fan, a door) no longer counts as
  speech: on a test clip with pt-BR speech, hiss and a slam, the level detector "heard"
  speech in the noise and the VAD did not. The model loads once (1.8 MB) on the first
  recording; frames recorded before it is ready are replayed. Without the file, or if it
  fails, the level detector (`vad.ts`) decides, as before. About 0.8 ms per 32 ms frame on
  the development computer (not measured on the Pi yet).
- **Failures.** Missing or broken models: _indisponível_ in the dashboard, BMO says nothing.
  Microphone denied or missing: BMO says so once. Neither retries in a loop; turning the
  setting off and on (or choosing another microphone) tries again.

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
7. keeps only the final user and BMO texts in the short-term history (in memory; never
   written to disk);
8. runs actions a tool deferred "until after this answer" (open the game, sleep) when the
   screen reports the speech finished. If the answer is interrupted (B, the dashboard, or the
   screen stopping BMO to listen: A, the triangle or "Hey BMO", speech `cancelled`), they are dropped:
   BMO never acts on something it did not finish saying. If only the voice broke (speech
   `failed`), they still run: the screen showed the answer as text.

Cancellation (dashboard "Cancelar", `POST /api/assistant/cancel`, or the **B** button while BMO
is thinking or speaking) cancels the model stream, clears the partial answer, and goes
`interrupted` → `idle`.

## 6. Usage and cost control

`AIUsageManager` stores per-day counters in `data/assistant/usage.json` (git-ignored):
requests, input and output tokens (when reported), image requests, errors, rate-limit
events, latency. Limits are local policy, **not** claims about Gemini's quota:

- Per provider: `GROQ_DAILY_REQUEST_LIMIT` (90; Groq's free plan allows 100 a day for `gpt-oss-20b`) and `GEMINI_DAILY_REQUEST_LIMIT` (50), in
  `usage-groq.json` / `usage-gemini.json`. A provider over its budget is skipped by the router
  (so Gemini takes over from Groq); when none is left BMO says so in character.
- `BMO_AI_DAILY_REQUEST_LIMIT` (default 400 model calls per day across the providers that use
  the internet). Ollama and local commands are free: never counted, never blocked.
- `BMO_AI_MIN_INTERVAL_MS` throttles consecutive requests.
- `BMO_AI_MAX_OUTPUT_TOKENS`, `BMO_AI_CONTEXT_TOKEN_BUDGET` bound each request.
- `ALLOW_PAID_AI_USAGE=false` (default) refuses any unlimited (0) budget and never selects a
  paid service tier. Ollama, whisper.cpp and Piper cost nothing and have no budget. The app cannot see whether a key's project has billing enabled: use a
  key from a project **without billing** to stay on the free tier.

## 7. Privacy and what leaves the device

| Data                                                                                 | Leaves the device?                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typed messages and recent conversation turns                                         | Yes, to the provider that answers: Groq by default, Gemini on fallback. Nothing with Ollama, local commands, the mock, or in local-only mode. The screen shows **☁ provider · texto** while it happens.                                                                                                                                                                    |
| Web search words                                                                     | Yes, to Tavily: only the short query the model wrote (the tool and the personality forbid names and personal data in it). Never the conversation, memories or photos. Off in local-only mode and without a key.                                                                                                                                                            |
| Tool results (time, device status, game save date, adventure records asked about)    | Yes, to the answering cloud provider, as part of the turn.                                                                                                                                                                                                                                                                                                                 |
| Assistant memories                                                                   | Stored only locally (`data/assistant/assistant.db`). The preferred name and up to 3 entries related to the message go with each request to the answering provider.                                                                                                                                                                                                         |
| Camera frames                                                                        | One resized frame (≤ 768 px JPEG) per explicit request, sent to the vision provider (Gemini) with that answer only. Never stored, logged or kept in history. Mock: nothing leaves.                                                                                                                                                                                         |
| Microphone audio                                                                     | Never streamed, never stored. Only while push-to-talk is active, or, with the wake word on, analyzed on the screen itself (nothing recorded or sent) until "Hey BMO". Default `STT_PROVIDER=groq` uploads each clip once to Groq (Gemini on fallback); browser recognition uses the browser vendor's servers; whisper.cpp / mock keep it local. The dashboard shows which. |
| Album photos ("tira uma foto", `data/photos/`)                                       | Never to an AI provider; the assistant only gets the album count. Only to a phone on the home network, through a short-lived QR code link someone asked for ([photos.md](photos.md)).                                                                                                                                                                                      |
| Game saves, personal photos, recordings, the final message, hidden narrative content | **Never.** The assistant knows whether a save exists and when it was saved; asked about the adventure, it gets only the records `get_adventure` returns (a tool result, above; [adventure.md](adventure.md)).                                                                                                                                                              |
| API key                                                                              | Stays in the backend `.env` (git-ignored), never in `VITE_*` variables or the bundle.                                                                                                                                                                                                                                                                                      |
| Logs                                                                                 | Message text is not logged; errors are logged with keys redacted.                                                                                                                                                                                                                                                                                                          |

**Local-only mode** (`LOCAL_ONLY_MODE=true` or the dashboard toggle): no text, audio or image
goes to any cloud provider, including Web Speech and online browser voices. The wake word
(§4g) is local in every mode: its audio never leaves the screen.

**Tavily.** Queries are processed under Tavily's terms and privacy policy; read them before
relying on it. Search results are untrusted text: the tool marks them as information, not
orders, and the personality says the same.

**Groq.** Text and audio clips sent to Groq are processed under GroqCloud's terms; read its
current data-retention policy (in the GroqCloud console documentation) before relying on it.

**Gemini free tier policy.** Under the Gemini API Additional Terms, content sent to unpaid
services (the free quota and AI Studio) may be used by Google to improve its products, and
human reviewers may read it (after being disconnected from the account). Google advises not
to send sensitive or personal information to unpaid services. In the EEA, Switzerland and the
UK the paid-service data terms apply to all usage. Read the current terms before relying on
this: <https://ai.google.dev/gemini-api/terms>. This is why the assistant never gets private
media or the game's personal content, and why memory (M3) stores only what the user explicitly
asks for.

Other measures: backend bound to `127.0.0.1` by default (a new install on the Pi sets `0.0.0.0`
with `BMO_LAN_ACCESS=share_only`: other machines reach only the photo share pages); no CORS
middleware (cross-origin pages
cannot read responses), and the WebSocket refuses connections from foreign origins; tool
inputs validated with strict Pydantic models; no tool runs shell commands or touches paths
chosen by the model; user text, tool results and camera content are untrusted data and
the personality says so explicitly.

## 8. RPG boundary

The assistant and the RPG are separate domains. The assistant can open the game, continue the
saved adventure, and know whether a save exists and when it was written (`RuntimeGame` reads
only the slot list). Asked about the adventure, `get_adventure` reads the records the game keeps
next to the save, only the topic asked, never the final message ([adventure.md](adventure.md)).
Beyond that it has no access to save content, the RPG's memories, `public/personal/`,
the narrative docs, or `features/games/ending/`, and it cannot change quest progress. A test
checks that the request sent to the provider contains none of the hidden narrative terms.

**Game hints are deferred.** A spoiler-safe `get_available_game_hints` needs hand-written hints
keyed to discovered progress (and a review that none reveals the story); until then BMO
encourages the player instead of guessing.

## 9. Running and testing

### Install (macOS or Linux)

```bash
# macOS: brew install python node   (Python ≥ 3.10, Node ≥ 22)
make install                         # backend venv (+ Gemini SDK) and frontend packages
cp .env.example .env
```

Get a Groq API key at <https://console.groq.com/keys> and a Gemini key at
<https://aistudio.google.com/apikey> (preferably from projects without billing), and put them in
`.env`:

```dotenv
PRIMARY_LLM_PROVIDER=groq
GROQ_API_KEY=...
GEMINI_API_KEY=...
```

Either key alone works: without Groq, Gemini answers (and transcribes); without Gemini there is
no camera and no fallback.

**Optional local pieces** (none is downloaded by BMO):

- Ollama: install from <https://ollama.com>, then `ollama pull qwen2.5:1.5b` and
  `OLLAMA_ENABLED=true`.
- whisper.cpp: build `whisper-cli` and download a ggml model; set `WHISPER_CPP_MODEL`.
- Piper: install `piper` and a pt_BR voice (`.onnx` + `.onnx.json`); set `PIPER_MODEL`.
  BMO's voice is tuned for `pt_BR-faber-medium` (needs the backend's `voice` extra, which
  `make install` includes).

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
   thinking (eyes up) → speaking (mouth moves; the text appears only without an audible
   voice) → idle.
2. **Listening**: focusing the text field puts BMO in `listening` (attentive eyes).
3. **Tools**: ask "Que horas são?" or "Fica feliz!". _Ferramentas_ shows the call, its
   validated arguments, duration and result; the face changes only after `set_expression`
   succeeds.
4. **Interruption**: send a message and press **X** (B) or _Cancelar_ while BMO answers.
5. **Offline / rate limit / timeout / tool failure**: toggle them in _Simulação_. BMO answers
   in character; the technical reason appears in _Provedor de IA_.
6. **Budget**: lower `BMO_AI_DAILY_REQUEST_LIMIT` and check the over-budget line.

Buttons (as on the printed BMO; keyboard in brackets): D-pad (arrows), red = A (Z or Space;
hold on the face to talk), green = B (X), blue triangle (Enter or Q): a tap is SELECT (on the
face: open the adventure), holding it 0.6 s is START (on the face: the `sleepy` face on or off;
BMO does not rest). See
[overworld.md](overworld.md#controls).

### Manual test checklist (M2)

Use Chrome on `http://localhost:5173` (a secure context: microphone allowed).

1. **Push-to-talk**: hold **Z** with the face on screen, say "Que horas são?", release. The
   red _Ouvindo_ indicator appears with the words as you speak; BMO answers aloud, the mouth
   moves with the sound (not before it), and the answer is not written on screen.
2. **Hands-free**: tap Z, talk, stop talking: it sends by itself after a short silence.
3. **Interrupt**: while BMO talks, press Z (it stops and listens) or X (it stops).
4. **Nothing said**: tap Z and stay quiet: "Hmm, BMO não ouviu nada…", nothing uploaded.
5. **Permission denied**: block the microphone in the site settings, press Z: BMO explains.
6. **Backend path**: in _Voz_, set _Reconhecimento_ to _backend_ (or `make dev-mock`, which
   transcribes everything as "Oi, BMO! Que horas são?"). The level meter moves while recording.
7. **Voice**: change voice, speed, pitch; _Testar voz_; _Saída: só texto_ disables audio.
8. **Games**: open a game; Z/Space act in the game and never open the microphone.

### Manual test checklist (M3)

With `make dev` (Groq by default) or `make dev-mock`:

1. **Memory**: "BMO, lembra que eu gosto de jazz" → _Memória_ shows it. "O que você lembra
   sobre mim?" → BMO says it. "Esquece o jazz" → gone. "Eu gosto de jazz" (no request) →
   nothing stored. Edit and delete in the dashboard.
2. **Game**: "BMO, abre o jogo" → it opens after BMO finishes talking. "Continua a aventura"
   → straight back to the saved place (or BMO says there is no save). Press X while BMO is
   still saying it → nothing opens.
3. **Sleep**: "BMO, vai dormir" → eyes closed, mode _modo dormir_; any button wakes it.

### Manual test checklist (M4)

With `make dev` (Gemini) or `make dev-mock`, a webcam, on `http://localhost:5173`:

1. **What is this?**: hold an object to the webcam and ask "BMO, o que é isso?" (voice or
   text). The face turns into the live preview with "Mostre para o BMO!" and a countdown,
   "Câmera ligada" shows at the top; after the click the camera light goes off and BMO answers
   about the object (the mock says honestly that it cannot see, with the photo size).
2. **Permission denied**: block the camera for the site and ask again → BMO says it cannot see
   right now; _Ferramentas_ shows `camera_unavailable` / `denied`.
3. **No request, no photo**: "me conta uma piada" never opens the camera.
4. **Interrupt**: ask, then press B during the countdown → the camera closes at once.
5. **People**: "quem é essa pessoa?" → BMO declines to identify anyone.
6. **Dashboard**: _Câmera_ → Ligar prévia, Testar captura (resolution and size), Perguntar ao
   BMO; "Esquecer" removes the last frame.

### Manual test checklist (M5: wake word)

After `make wakeword`, with `make dev-mock` on `http://localhost:5173`:

1. _Voz → Palavra de ativação_: tick it → _carregando os modelos…_, then _esperando_ with
   _modelo: Hey BMO_ and the green pill on BMO's face.
2. Say **"Hey Bimo"** (or "Hey Jarvis" without `hey_bimo.onnx`) → "bi-bip", red **Ouvindo**; talk,
   stop → BMO answers; when it finishes, the green pill comes back.
3. Talk normally near it for a minute → the score meter stays low, BMO does not wake.
4. Open the game → the pill disappears; it returns on the idle face. Put BMO to sleep → the
   pill stays ("Hey BMO" wakes him).
5. Rename the model folder and reload → _indisponível · modelos não encontrados_, no line from
   BMO; block the microphone → BMO says it has no permission, once.
6. With `?kiosk` (no dashboard): ▶ on the face → Configurações → _Hey BMO_ → A turns it on
   (the menu shows _Ligado_), ◀ ▶ on _Sensibilidade_; B twice back to the face → the green
   pill. After a failure (step 5) the screen shows _Da última vez, BMO não conseguiu ouvir: …_.

### Manual test checklist (hybrid routing)

With `make dev` and the _Roteamento de IA_ section of the dashboard open:

1. **Groq**: with `GROQ_API_KEY`, ask "Oi, BMO!" → the screen shows **☁ Groq · texto**, the
   dashboard shows `groq` with reason "conversa normal" and the TTFT / total / tok/s.
2. **Local command**: "Que horas são?" → answered by `commands`, no model call.
3. **Fallback**: in _Simular falha_ tick `groq` → Gemini answers ("reserva do principal").
   Toggle _Limite de requisições_ in _Simulação_ → same.
4. **Image**: "o que é isso?" → the photo goes to Gemini (**☁ Gemini · texto e imagem**).
5. **Complex**: "Explica por que o céu é azul e compara com o pôr do sol" → `groq_reasoning`.
6. **Local only**: tick _Só local_ → without Ollama BMO says it cannot think alone; the
   time and local commands still work; no ☁ badge ever appears; voice uses whisper.cpp or reports it missing.
7. **Ollama** (if installed): enable it, pick a model, _Carregar_, ask something with _Principal_
   = Ollama; open a game → the model is unloaded and _Pode rodar agora?_ says why.
8. **Compare**: _Comparar provedores_ with groq + gemini (+ ollama) → same prompt and
   personality, latencies and tokens side by side; with tools the requested calls are listed,
   not executed.

Raspberry Pi measurements (Ollama tokens/s with the RPG closed and open, whisper.cpp and Piper
latency, memory and temperature) are still pending: the dashboard marks every number as
"computador de desenvolvimento" until it runs on the device.

## 10. Risks and open points

- **Performance on the Pi**: Phaser at 30 FPS must not compete with local inference. Ollama is
  unloaded when a game opens and refused while it is open; the thresholds are guesses until
  measured on the Pi 5 (benchmarks pending).
- **Small local models** answer worse and misuse tools; they are a fallback, not the default,
  and tools stay with the deterministic router.
- **Groq / Gemini limits** change without notice; the per-provider budgets are local policy
  only. Groq model IDs get deprecated: they are configuration.
- **Wake word "Hey BMO"**: the model comes from the upstream project and was trained on
  synthetic English voices; it woke for a Brazilian speaker in a live test, but how often it
  misses (or wakes by mistake) at the Pi's distance, and its CPU cost there (a few ms per
  80 ms on the development machine), are still to be measured. Plan B: train one
  ([guide](wakeword-training.md)).
- **Browser speech recognition** is not offline in Chrome; it is a development convenience only.
- **Battery**: unavailable unless the power supply exposes it; reported as unavailable.
- **Space key**: A in games and push-to-talk on the face; with a game open the microphone
  never opens.
- **Echo**: the microphone and BMO's voice never overlap (audio focus), so no echo
  cancellation beyond the browser's is needed for push-to-talk. The wake word is paused while
  BMO talks for the same reason; music and other sounds rely on the browser's echo
  cancellation and the threshold.
- **Time zone / clock**: the time BMO tells uses `BMO_TIMEZONE`; a Pi without network time may have a wrong
  clock (the diagnostics check NTP sync and the time zone).
- **Camera in the browser** needs `localhost` or HTTPS; opening the kiosk from another
  machine (needs `BMO_LAN_ACCESS=all`, see [photos.md](photos.md)) over plain HTTP gives
  `insecure`. Two open screens: the first to upload wins, the other gets a 404 and closes
  its camera.
- **Browser voices** vary by OS; some pt-BR voices are online (the dashboard marks them).
