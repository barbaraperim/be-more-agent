# Be More Affection

A physical, interactive BMO (from _Adventure Time_) built on a **Raspberry Pi 5 (8 GB)**:
an expressive face, voice conversations with an AI agent, physical buttons, and small 2D
games.

Inspired by [brenpoly/be-more-agent](https://github.com/brenpoly/be-more-agent) (MIT). That
project runs the LLM locally. This one talks through a **provider router**: Groq by default,
Google Gemini for images and as fallback, an optional local model (Ollama) for offline and
local-only use, and a mock for tests (and `make dev-mock`). Games and predefined
interactions stay **fully offline**. The original code is kept in
[`legacy/`](legacy) for reference. See [docs/original-review.md](docs/original-review.md).

> **Status (2026-12-28).** What is left is tracked in
> [docs/release-readiness.md](docs/release-readiness.md).
>
> - **Implemented:** the RPG (playable, see [docs/overworld.md](docs/overworld.md)) and the
>   assistant: text and voice conversation with BMO's personality (push-to-talk: hold A on
>   BMO's face; BMO answers aloud, sentence by sentence), local memory of what you ask BMO to
>   remember, opening or continuing the RPG by voice, sleep mode, "o que é isso?" with one
>   webcam photo, hybrid AI routing (Groq, Gemini fallback and vision, optional Ollama,
>   whisper.cpp and Piper, local-only mode), usage limits, music (Spotify), videos (YouTube),
>   the photo album, Wi-Fi, backups and power from BMO's screen, an opt-in **"Hey BMO" wake
>   word** that runs locally on the screen (Configurações → Hey BMO; model from the upstream
>   project, training your own: [docs/wakeword-training.md](docs/wakeword-training.md)), the
>   GPIO buttons, the camera module, and a browser dashboard with an 800 × 480 device preview.
> - **Covered by automated tests:** both apps (`make test`: pytest + vitest), the GPIO buttons
>   and the camera module with fakes.
> - **Validated on the real Pi:** in production since 2026-12-28 (systemd user service,
>   Chromium kiosk, updates with `git pull` and `scripts/pi/bmo.sh update`:
>   [docs/production.md](docs/production.md)); Spotify plays through the screen's player.
>   Reported by the owner on the Pi (partial): the YouTube video mode, and the account login
>   and lists. The login did not survive a reboot (under investigation).
> - **Pending physical validation:** the 7 GPIO buttons (the adapter is implemented and opens
>   its lines on the Pi; nothing is wired yet), the camera module (implemented, not bought
>   yet), portable power and the case. The other features are not recorded as checked on the
>   Pi yet.
>
> Architecture, privacy and setup: **[docs/assistant.md](docs/assistant.md)**.

## Architecture

```mermaid
flowchart LR
  subgraph Pi["Raspberry Pi 5 (one backend process + Chromium kiosk)"]
    subgraph FE["Frontend: React + Vite (Chromium kiosk)"]
      Face["Face (SVG)"]
      Games["GameHost → Phaser scenes<br/>(Tiled maps, lazy-loaded)"]
      Input["Input service<br/>(keyboard + hardware buttons)"]
      Sock["BmoSocket<br/>(validate, reconnect)"]
    end
    subgraph BE["Backend: FastAPI"]
      WS["/ws + /api"]
      Ctrl["DeviceController<br/>(state + offline behaviors)"]
      HW["Hardware interface<br/>Mock | GPIO (gpiozero)"]
      Agent["Assistant<br/>(orchestrator, providers, tools)"]
    end
  end
  Cloud["External LLM / STT APIs<br/>(keys stay on backend)"]

  Sock <-->|"typed JSON events"| WS
  WS --> Ctrl
  HW -->|button callbacks| Ctrl
  Ctrl -->|events| WS
  Input --> Games
  Input --> Sock
  Sock --> Input
  Agent -.-> Ctrl
  Agent -.-> Cloud
```

**Boundaries**

| Piece                 | Knows about                                    | Doesn't know about                           |
| --------------------- | ---------------------------------------------- | -------------------------------------------- |
| Frontend              | The event protocol                             | AI providers, GPIO, API keys                 |
| Games (Phaser scenes) | `GameBridge` (buttons in, `end()` out)         | WebSocket, backend, agent                    |
| `DeviceController`    | BMO state, protocol events, an `emit` function | WebSockets, GPIO, HTTP                       |
| `Hardware` adapters   | gpiozero / mock                                | Everything else (they just call `on_button`) |
| Assistant             | Provider interfaces, tools, `DeviceBridge`     | Screen, GPIO details, game content           |

## Technology choices

- **React + TypeScript + Vite** for the screen. No state library: one `useReducer` is enough.
- **Phaser 4** for games, following the [official React template](https://github.com/phaserjs/template-react-ts).
  It is **lazy-loaded** and destroyed when a game closes, so the face screen ships about
  100 KB (gzip) and the Pi only spends Phaser's memory while a game is open.
- **Tiled** for levels → [docs/tiled.md](docs/tiled.md).
- **FastAPI + uvicorn** backend, **Pydantic** (strict) and **Zod** for runtime validation of the contract.
- **gpiozero** (with **lgpio** on the Pi 5, both from apt) for the buttons. **SQLite** holds the
  assistant's memories (`data/assistant/assistant.db`).
- No Docker, no microservices. In production the backend serves the built frontend: one process.

## Project layout

```text
backend/
  app/
    main.py            app factory; serves frontend/dist in production
    protocol.py        event models (contract, Python side)
    api/               /api/health, /ws, dev-only /api/dev/*
    core/              settings (.env), connection hub, runtime wiring
    device/            DeviceController: BMO's state and offline behaviors
    hardware/          Hardware protocol, MockHardware, GpioHardware, Picamera2
  tests/
frontend/
  public/assets/games/{tilemaps,tilesets,sprites,fonts,audio}/   bundled game assets
  game-design/tiled/{maps,tilesets}/                      Tiled sources (+ .tiled-project)
  game-design/generator/                                  script that drew the overworld art
  src/
    protocol/          event schemas (contract, TS side)
    services/          socket.ts (reconnecting WS), input.ts (buttons)
    hooks/useBmo.ts    socket + state for React
    state.ts           reducer: server events → UI state
    components/        ConnectionBadge, MessageBubble, DevPanel (dev only)
    features/face/     BMO's face (SVG parts; docs/faces.md)
    features/games/    core/ (GameHost, Tiled helpers, Phaser config), scenes/, entities/,
                       overworld/ (map model, UI, debug view), registry.ts
contracts/             protocol docs + examples.json shared by both test suites
docs/                  overworld, Tiled workflow, review of the original project
hardware/              stl/ and diagrams/, for STL files and wiring diagrams (empty so far)
legacy/                original be-more-agent code (reference only)
scripts/dev.sh         starts both apps
```

The assistant lives in `backend/app/assistant/` (providers, personality, state machine, tools,
orchestrator, `speech/` for transcription) and `frontend/src/features/assistant/`,
`features/voice/` (microphone, push-to-talk, speech queue, TTS) and `features/audio/` (audio
focus); the development preview and dashboard in `frontend/src/dev/`. Memory lives
in `backend/app/assistant/memory.py` (SQLite, `data/assistant/assistant.db`); the
camera in `backend/app/assistant/camera.py` and `frontend/src/features/camera/` (one frame per
request, never stored) ([docs/assistant.md](docs/assistant.md)).

## Play in the browser

The game is published on GitHub Pages: **https://barbaraperim.github.io/be-more-agent/**

It opens straight into the game (standalone mode, `frontend/src/standalone.ts`). Controls:
arrows or WASD move, **Z / Space** = the red button (A: confirm, interact), **X / Esc** = the
green button (B: back), **Enter / Q / M** = the blue triangle (tap: BMO's menu; hold: pause).
It needs a keyboard. Saves stay in the
browser. There is no backend there, so the assistant and Spotify are off, and the owner's
commercial songs are not included. Every push to `main` redeploys it
(`.github/workflows/pages.yml`).

## Getting started

Requirements: **Python ≥ 3.10** with `venv` (`sudo apt install python3-venv` on Debian/Ubuntu),
**Node ≥ 22**, `make`.

```bash
cp .env.example .env
make install       # backend/.venv + frontend/node_modules
make dev           # backend :8000 (reload) + frontend http://localhost:5173
```

Open http://localhost:5173. The dot in the top-right corner shows the connection
(green = online, orange = connecting, red = offline and retrying).

| Command            | What it does                                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------------------------------- |
| `make dev`         | Both apps with live reload (dev preview + assistant dashboard at http://localhost:5173)                        |
| `make dev-mock`    | Same, with the offline mock AI and speech-to-text (no key, no internet)                                        |
| `make test-gemini` | Optional live test against Gemini (needs `GEMINI_API_KEY`)                                                     |
| `make test`        | pytest + vitest                                                                                                |
| `make lint`        | ruff, ESLint, Prettier check, `tsc`                                                                            |
| `make format`      | Auto-format both sides                                                                                         |
| `make build`       | Production frontend build → `frontend/dist`                                                                    |
| `make map`         | Regenerate the overworld art + Tiled map ([docs/overworld.md](docs/overworld.md#the-generator-bootstrap-only)) |
| `make cooking`     | Regenerate the cooking minigame art and sounds ([docs/cooking.md](docs/cooking.md))                            |
| `make start`       | Production-style single process at http://localhost:8000                                                       |

## Trying it out

**Keyboard = BMO's physical buttons** (development):

| Key           | Button                                     | Face screen                                            | In a game                            |
| ------------- | ------------------------------------------ | ------------------------------------------------------ | ------------------------------------ |
| Arrows / WASD | D-pad: `up down left right`                | Up: music, down: photos, left: videos, right: settings | Move                                 |
| Z / Space     | red: `a`                                   | Hold to talk to BMO (a tap: hands-free)                | Interact / next line                 |
| X / Esc       | green: `b`                                 | Interrupt BMO while it thinks/talks                    | Back / **exit game** (works offline) |
| Enter / Q / M | triangle: tap `select`, hold 0.6 s `start` | Tap: open the adventure; hold: sleepy face on/off      | Tap: BMO's menu; hold: pause         |

Tap or click the face and BMO dodges the finger ([docs/faces.md](docs/faces.md)). In the
overworld, F3 toggles the debug view (dev builds, or with `?debug=1`).

**Dev panel**: press <kbd>`</kbd> to send mock backend events (expressions, speaking,
messages, animations, open/close game) and to simulate GPIO presses. It only exists in
dev builds. The same can be done with curl:

```bash
curl -X POST localhost:8000/api/dev/events -H 'content-type: application/json' \
     -d '{"type":"expression","value":"sad"}'
curl -X POST localhost:8000/api/dev/hardware/buttons/start     # simulated GPIO press
```

`/api/dev/*` is only mounted when `BMO_ENV=development`.

## How frontend and backend communicate

One WebSocket (`/ws`) carries small JSON events with a `type` field. The full list is in
[contracts/README.md](contracts/README.md). Examples:

```jsonc
// backend → frontend
{ "type": "expression", "value": "happy" }
{ "type": "open_game", "gameId": "demo" }
// frontend → backend
{ "type": "button", "button": "a", "action": "press" }
{ "type": "game_ended", "gameId": "demo", "reason": "completed", "score": 3 }
```

- Both sides validate at runtime (Pydantic strict / Zod). Invalid messages are rejected.
- `contracts/examples.json` is run by **both** test suites, so the two definitions can't drift.
- On connect the backend sends a `state` snapshot. The client reconnects with backoff
  (0.5 s → 5 s) and catches up automatically.
- In dev, Vite proxies `/ws` and `/api` to the backend, so the frontend always uses the same
  origin and needs no configuration.

## Hardware simulation

The backend only talks to hardware through a small `Hardware` protocol
(`backend/app/hardware/base.py`): `start(on_button)` and `stop()`.

- `MockHardware` (default, `BMO_HARDWARE=mock`) has no GPIO. `POST /api/dev/hardware/buttons/{name}`
  (or the dev panel) calls `simulate_button()`, which behaves exactly like a real press.
- A physical press is broadcast to screens as a `button` event (so games get it) and handed
  to `DeviceController.handle_button()`.
- Keyboard presses on the screen go into the same frontend input service as hardware
  presses, and are sent to the backend as `button` events, so device behavior is identical
  whichever way a button is pressed.
- Callbacks may arrive on any thread (gpiozero uses its own); `Runtime` moves them onto the
  asyncio loop.

- `GpioHardware` (`BMO_HARDWARE=gpio`) reads the seven physical buttons through gpiozero.
  Pin map, wiring and installation: [docs/raspberry-pi.md](docs/raspberry-pi.md).

## Adding a Phaser game

1. Make a map in Tiled ([docs/tiled.md](docs/tiled.md)) and export it to
   `frontend/public/assets/games/tilemaps/`. Put images/sounds in `tilesets/`, `sprites/` and `audio/`.
2. Create a scene in `frontend/src/features/games/scenes/MyGameScene.ts`:
   ```ts
   export class MyGameScene extends Phaser.Scene {
     constructor() {
       super("my-game");
     }
     preload() {
       preloadTiledMap(this, MAP);
     }
     create() {
       const bridge = getBridge(this); // bridge.input.isDown('a'), bridge.end('completed', score)
       const tiled = createTiledMap(this, MAP);
       // ...
     }
   }
   ```
   Put reusable sprites/characters in `entities/`.
3. Register it in `frontend/src/features/games/registry.ts`:
   ```ts
   'my-game': { title: 'My game', loadScenes: async () => [(await import('./scenes/MyGameScene')).MyGameScene] },
   ```
4. Open it with `{ "type": "open_game", "gameId": "my-game" }` (dev panel or curl), or add
   a behavior in `DeviceController`.

Rules for games: read buttons only via `bridge.input` (never Phaser's keyboard, so GPIO works),
end via `bridge.end()`, and don't import anything from the backend, the socket or the agent.
B exits (a game marked `handlesBackButton`, like the RPG, first uses B to close its own menus).

## Configuration & secrets

- Settings come from env vars with the `BMO_` prefix or from `.env` (see `.env.example`).
- **API keys live only in the backend's `.env`.** Never use `VITE_*` variables for secrets,
  because they are compiled into the public frontend bundle.
- **Privacy**: what BMO keeps stays on the device, in `data/` (git-ignored): game saves, the
  photos you ask BMO to take, the memories you ask BMO to keep (SQLite,
  `data/assistant/assistant.db`), the Spotify and YouTube logins, settings and usage counters,
  and backups ([docs/backup.md](docs/backup.md)). The conversation stays in memory and audio is
  never stored. What leaves the device:
  [docs/assistant.md §7](docs/assistant.md#7-privacy-and-what-leaves-the-device).

## Raspberry Pi deployment

[docs/raspberry-pi.md](docs/raspberry-pi.md): parts, button wiring, `make pi-deploy` or
`scripts/pi/install.sh` on a git clone (builds the screen and installs everything on the Pi: apt
packages, systemd user service, Chromium kiosk, USB audio), the camera module and the
diagnostics (`make diag`). In production on the Pi since 2026-12-28 (a git clone, updated with
`git pull` and `scripts/pi/bmo.sh update`); the buttons and the camera module are not validated
yet.

[docs/production.md](docs/production.md): BMO as an appliance. One backend process serves the
API and the built screen on `http://127.0.0.1:8000`, and the Chromium kiosk waits for it,
reopens itself and grants the microphone only to BMO's address. It covers the commands to run
on the Pi (`scripts/pi/bmo.sh status | logs | restart | diag | buttons | kiosk on|off |
maintenance on|off | update | rollback | uninstall`, or `make status`, `make kiosk-off`...),
updates without automatic `git pull`, rollback, recovery, the security handoff checklist and
the production hardware checklist.

For the person who uses BMO (in Portuguese): [docs/manual-de-uso.md](docs/manual-de-uso.md),
buttons, voice, music, photos, Wi-Fi, backups and what to do when something goes wrong.

- **Screen**: the game renders at 400×240 and scales by 2× on an 800×480 panel. For other
  panels, `Scale.FIT` keeps the aspect ratio (adjust `GAME_WIDTH/HEIGHT` in
  `features/games/core/createGame.ts` to match the panel's ratio for crisp integer scaling).
- **GPU**: make sure Chromium has hardware acceleration (`chrome://gpu`) so Phaser uses WebGL.
- **Offline**: all assets are bundled, and games and button behaviors don't need the internet.

## Limitations & next steps

Not done yet, roughly in suggested order (tracked in
[docs/release-readiness.md](docs/release-readiness.md)):

1. **Button bring-up**, one button at a time ([docs/raspberry-pi.md](docs/raspberry-pi.md) §2b).
2. **The camera module** (implemented, not bought yet).
3. **Portable power and the case.**
4. **The pending checks on the Pi**, H-01…H-21 ([docs/raspberry-pi.md](docs/raspberry-pi.md) §7a).
5. **Assistant milestones 7 and 8** (benchmarks on the Pi, polish): see the roadmap in
   [docs/assistant.md](docs/assistant.md).
6. **The security handoff** ([docs/production.md](docs/production.md) §8).

Known limitations: the cooking minigame and the transit journeys still use placeholder art
([docs/cooking.md](docs/cooking.md), [docs/transit.md](docs/transit.md)). Multiple screens
are supported but untested beyond tests. Reconnection is unit-tested but has not been tested
against a flaky real network.

## Credits

- Original project: [be-more-agent](https://github.com/brenpoly/be-more-agent) © brenpoly, MIT.
- Overworld art, the Luís sprite and the pixel font are original, generated by
  `frontend/game-design/generator/`. No assets from commercial games are used.
- BMO and _Adventure Time_ © Cartoon Network. This is a non-commercial fan project.
