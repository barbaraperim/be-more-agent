# Audio focus

Who may make sound right now, and what the others do meanwhile. One manager on the screen
(`frontend/src/features/audio/focus.ts`); the backend only applies its decision to Spotify
(`backend/app/music/player.py`).

## Owners and priorities

| Owner        | Priority | Who                                                          |
| ------------ | -------- | ------------------------------------------------------------ |
| `microphone` | 80       | push-to-talk or a wake-word turn (BMO listening)             |
| `speech`     | 70       | BMO's voice (Piper or the browser)                           |
| `rhythm`     | 60       | the rhythm minigame                                          |
| `game`       | 40       | personal recordings played in the RPG (`claimFocus('game')`) |
| `music`      | 20       | Spotify (held by `features/music/focusBridge.ts`)            |
| `effects`    | 10       | short sounds                                                 |

A sound asks for a **lease**: `audioFocus.request(owner, { onLoss, onChange })` returns a
handle with `state()` (`active`, `ducked`, `suspended`, `stopped`) and `release()`. A lease
never outlives its sound: release it in `finally` and on unmount.

## What a lower owner does under a higher one

The strongest reaction among the higher leases wins (stop > suspend > duck):

| Lower ↓ / higher → | microphone | speech | game | rhythm  |
| ------------------ | ---------- | ------ | ---- | ------- |
| music              | duck       | duck   | duck | suspend |
| game               | duck       | duck   | —    | stop    |
| rhythm             | duck       | duck   | —    | —       |
| anything else      | stop       | stop   | stop | stop    |

When the higher lease is released, ducked and suspended leases go back to `active` by
themselves. A stopped one is over.

## How the states are recomputed

On every request or release, in steps that never see a half-updated picture:

1. **survivors**, from the highest priority down: a lease is judged only by the leases above
   it that survive (a game stopped by a rhythm song does not still duck the music);
2. the stopped leases leave;
3. the final state of each survivor;
4. compared with its previous state;
5. only real changes are notified, after all of the above.

Callbacks may request or release leases. While notifications are going out, such a change
only marks the focus as dirty, and one more pass runs right after; a notice for a lease
released meanwhile is dropped, and one whose state already moved on is skipped, so nobody
hears an out-of-date state (no early full volume, no early resume). Callbacks that keep
changing the focus are cut off after 16 passes (logged). A callback that throws is logged and
does not stop the others or the subscribers.

## Spotify

The bridge posts the music lease's state to `POST /api/music/focus` (screen only, coalesced).
The backend then acts **only on BMO's own receiver** (go-librespot, local API):

- `ducked`: volume × `BMO_MUSIC_DUCK_RATIO` (0.3), remembering the old volume;
- `suspended`: also pauses, remembering that focus paused it;
- `active`: resumes only if focus paused it, and restores the volume only if it is still
  the ducked value.

If the receiver does not answer just then (go-librespot restarting), the volume and the
resume stay **owed**: they are forgotten only once the receiver really took them, and are
retried on the next focus change or the music mode's next poll. On the screen, a focus
change the backend did not get (backend restarting) is sent again after 2 s, 4 s, … up to
every 30 s, until it arrives. A backend that crashes while the music is ducked forgets the
old volume (it is kept in memory only): the music stays at the ducked level until the
person changes it.

The person always wins: pressing play, pause, next or changing the volume (buttons, voice,
the Spotify app through BMO's controls) clears what focus remembered. A song paused by the
person during an interruption stays paused. Music playing on **another device** (phone,
TV) is never ducked or paused: that is the person's business.

`GET /api/device/diagnostics` shows the Spotify focus state (`Foco de áudio`).

## Known limits

- The RPG's own music and effects hold no lease (only rhythm songs and personal
  recordings do): adding them would change how the game sounds, out of scope here.
- There is no echo cancellation for go-librespot's output: music from BMO's own speaker can
  wake the wake word. Ducking during a turn helps; a loud song can still false-trigger.
