# BMO event protocol (v1)

All communication between the screen (frontend) and the device brain (backend) goes over
one WebSocket at `/ws`. Every message is a JSON object with a `type` field. Field names
on the wire are `camelCase`.

| Where                      | What                                     |
| -------------------------- | ---------------------------------------- |
| `backend/app/protocol.py`  | Pydantic models (strict validation)      |
| `frontend/src/protocol/events.ts` | Zod schemas + inferred TS types   |
| `contracts/examples.json`  | Valid & invalid examples, tested by **both** sides |

There is no code generation. The two implementations are kept honest by the shared
examples: `make test` fails if either side accepts something the other rejects.

## Backend → frontend

| `type`         | Fields                                   | Meaning |
| -------------- | ---------------------------------------- | ------- |
| `state`        | `protocolVersion`, `expression`, `gameId \| null` | Snapshot sent once on (re)connect |
| `expression`   | `value`: `neutral` `happy` `sad` `surprised` `sleepy` | Change the face |
| `speaking`     | `active: boolean`                        | Mouth animation on/off (TTS playing) |
| `open_game`    | `gameId` (`[a-z0-9_-]{1,64}`)            | Open a game from the registry |
| `close_game`   | —                                        | Return to the face |
| `animation`    | `name` (1–64 chars)                      | One-shot face animation (`wiggle`, `bounce`; unknown names are ignored) |
| `show_message` | `text` (1–500 chars)                     | Speech bubble, auto-hides after 4 s |
| `button`       | `button`, `action`                       | A **physical** button changed (GPIO or mock) |
| `error`        | `message`                                | The last client message was rejected |

### Assistant events (backend → frontend)

See [docs/assistant.md](../docs/assistant.md). Every event of a request carries its
`requestId`; the backend never sends events of an outdated request.

| `type`                         | Fields | Meaning |
| ------------------------------ | ------ | ------- |
| `assistant_state`              | `state`, `requestId \| null` | State machine moved (also sent on connect). `state` ∈ `idle sleeping listening transcribing thinking executing_tool speaking interrupted offline error` |
| `assistant_user_message`       | `requestId`, `text`, `source`: `text` \| `voice` | The input accepted for a request |
| `assistant_response_started`   | `requestId` | First words are coming |
| `assistant_response_chunk`     | `requestId`, `text` | Streamed piece of the answer |
| `assistant_response_completed` | `requestId`, `text`, `fallback` | The whole answer; `fallback`: an in-character line written by the app (error, budget) |
| `assistant_response_cancelled` | `requestId` | Interrupted; drop the partial answer |
| `assistant_tool_requested`     | `requestId`, `callId`, `name`, `arguments` | The model asked for a tool |
| `assistant_tool_completed`     | … + `durationMs`, `result` | Validated and executed |
| `assistant_tool_failed`        | … + `durationMs`, `status`, `result` | `invalid_arguments`, `unavailable`, `failed`, `timeout` |
| `assistant_error`              | `requestId \| null`, `kind`, `message`, `detail \| null` | `message` is BMO's line; `detail` is technical (dashboard only) |

The spec's dotted names map to these (`assistant.stateChanged` → `assistant_state`, and so
on); the repository uses snake_case `type` values.

`expression` also accepts `confused`.

## Frontend → backend

| `type`         | Fields                                   | Meaning |
| -------------- | ---------------------------------------- | ------- |
| `button`       | `button`, `action`                       | Button from the screen side (keyboard simulation) |
| `game_started` | `gameId`                                 | A game finished loading |
| `game_ended`   | `gameId`, `reason`: `completed` \| `exited`, `score?` | A game closed itself |
| `touch`        | `target`: `face`                         | The face was tapped |
| `speech`       | `requestId`, `status`: `started` `completed` `cancelled` `failed` | The screen presented BMO's answer (text in M1, audio from M2) |
| `assistant_listening` | `active: boolean`                 | The user is composing input (typing; push-to-talk from M2) |

`button` ∈ `up down left right a b start select`, `action` ∈ `press release`.

## Rules

- **Unknown or invalid messages are rejected, not guessed at.** The backend replies with
  `error` and keeps the connection; the frontend logs and drops them.
- **Objects are strict**: unknown fields are an error, so typos surface immediately.
- **The backend owns BMO's state.** On every (re)connect it sends `state`, so a reloaded
  screen catches up. The screen may close a game on its own (B button, game finished)
  and then reports `game_ended`.
- **Games never depend on the backend.** Button input reaches games locally through the
  frontend input service, so games keep working if the backend is down.

## Adding or changing an event

1. Add the model to `backend/app/protocol.py` and to the right union (`ServerEvent`/`ClientEvent`).
2. Add the Zod schema to `frontend/src/protocol/events.ts`.
3. Add valid **and** invalid examples to `examples.json`.
4. Handle it: `backend/app/device/controller.py` (inputs) / `frontend/src/state.ts` (outputs).
5. `make test`.

Backwards-incompatible changes bump `PROTOCOL_VERSION` on both sides.
