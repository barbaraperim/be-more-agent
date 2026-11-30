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

## Frontend → backend

| `type`         | Fields                                   | Meaning |
| -------------- | ---------------------------------------- | ------- |
| `button`       | `button`, `action`                       | Button from the screen side (keyboard simulation) |
| `game_started` | `gameId`                                 | A game finished loading |
| `game_ended`   | `gameId`, `reason`: `completed` \| `exited`, `score?` | A game closed itself |
| `touch`        | `target`: `face`                         | The face was tapped |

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
