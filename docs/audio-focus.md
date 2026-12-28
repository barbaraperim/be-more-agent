# Audio focus

Who may make sound right now, and what the others do meanwhile. One manager on the screen
(`frontend/src/features/audio/focus.ts`). Spotify plays on the screen too (the web player,
`frontend/src/features/music/webPlayer.ts`), so its decision is applied right there.

## Owners and priorities

| Owner        | Priority | Who                                                          |
| ------------ | -------- | ------------------------------------------------------------ |
| `microphone` | 80       | push-to-talk or a wake-word turn (BMO listening)             |
| `speech`     | 70       | BMO's voice (Piper or the browser)                           |
| `rhythm`     | 60       | the rhythm minigame                                          |
| `video`      | 50       | a YouTube video (held by `features/video/videoPlayer.ts`)    |
| `game`       | 40       | personal recordings played in the RPG (`claimFocus('game')`) |
| `music`      | 20       | Spotify (held by `features/music/webPlayer.ts`)              |
| `effects`    | 10       | short sounds                                                 |

A sound asks for a **lease**: `audioFocus.request(owner, { onLoss, onChange })` returns a
handle with `state()` (`active`, `ducked`, `suspended`, `stopped`) and `release()`. A lease
never outlives its sound: release it in `finally` and on unmount.

## What a lower owner does under a higher one

The strongest reaction among the higher leases wins (stop > suspend > duck):

| Lower ↓ / higher → | microphone | speech  | game | video   | rhythm  |
| ------------------ | ---------- | ------- | ---- | ------- | ------- |
| music              | duck       | duck    | duck | suspend | suspend |
| game               | duck       | duck    | —    | —       | stop    |
| video              | suspend    | suspend | —    | —       | stop    |
| rhythm             | duck       | duck    | —    | —       | —       |
| anything else      | stop       | stop    | stop | stop    | stop    |

The video mode never runs with a game, so the `game`/`rhythm` cells next to `video` never
meet in practice.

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

The web player holds the music lease and acts **only on itself** (the SDK player, BMO's own
Connect device), never on a phone or a TV playing the same account:

- `ducked`: volume × 0.3 (`DUCK_RATIO`), remembering the old volume;
- `suspended`: also pauses, remembering that focus paused it, except under a `video`: then
  it is an ordinary pause and Spotify stays paused after the video (the person's choice,
  docs/video-mode.md);
- `active`: resumes only if focus paused it, and restores the volume only if it is still
  the ducked value.

Changes are coalesced: quick talk/stop/talk sequences end in the last state, applied once
each, in order. If the player is not ready just then (Spotify's connection dropped), the
volume and the resume stay **owed**: they are forgotten only once applied, and are tried
again on the next focus change or the player's next 15 s tick. A page that reloads while the
music is ducked forgets the old volume (it is kept in memory only): the music stays at the
ducked level until the person changes it.

The person always wins. The backend counts every playback or volume request (voice tools and
the music mode's buttons) and answers the counts to each report of the player; before
resuming or restoring, the player asks again and leaves alone what the person changed:

- a song the person paused (or skipped) during an interruption is not resumed by focus;
- a volume the person asked for stays, even if it happens to equal the ducked one;
- a volume moved in the Spotify app (not through BMO) differs from the ducked one: it stays;
- music resumed from the Spotify app during a rhythm song is not resumed a second time.

## Video

The video mode's player holds the `video` lease while the mode is open (docs/video-mode.md).
`suspended` (someone talks, BMO answers) pauses the video and hides it, so BMO's face is back;
`active` again plays it only if the person still wants it playing (A, "pausa o vídeo" and a
tap on the video all count). The player also stays paused for the whole conversation,
thinking included, which no lease covers (the gap between the microphone and BMO's voice).

`GET /api/device/diagnostics` shows the Spotify focus state the player last reported
(`Foco de áudio`).

## Known limits

- The RPG's own music and effects hold no lease (only rhythm songs and personal
  recordings do): adding them would change how the game sounds, out of scope here.
- There is no echo cancellation for the music: Spotify from BMO's own speaker can wake the
  wake word. Ducking during a turn helps; a loud song can still false-trigger.
