# Music mode

BMO listening along: his face dancing, the song, the artist, the cover, progress, volume,
and the device's name when it is not BMO. Frontend `features/music/` (`MusicMode.tsx`,
`model.ts`, `music.css`; the Spotify player itself is `webPlayer.ts`), backend
`app/music/player.py` and `app/api/player.py`.

## Opening and leaving

- ▲ on BMO's face, "BMO, modo música", or the assistant's `open_music_mode` tool.
- When a song starts from a voice request (`play_music`), it opens by itself, but only over
  BMO's idle face (never over the gallery, the settings or a game).
- B goes back to the face. **Leaving never stops the music.**
- It is an app mode (`music`) in `DeviceController`, like the gallery and the settings: one
  overlay at a time, never over the game, shutdown above all.

## Buttons

The project's existing convention (red = A confirms, green = B goes back, triangle tap =
SELECT, hold = START), not a new one:

| Button                | Does                                            |
| --------------------- | ----------------------------------------------- |
| A (red)               | play/pause; "try again" or "connect" on errors  |
| ◀ ▶                   | previous / next track                           |
| up / down             | volume up / down (10 steps)                     |
| triangle tap (SELECT) | talk to BMO ("Hey BMO" also works in this mode) |
| triangle hold (START) | sleep, as everywhere                            |
| B (green)             | back to the face                                |

## States

`playing`, `paused`, `loading`, `idle` (nothing playing), `offline` (no connection or
Spotify errors), `no_device`, `not_connected` (A shows the pairing QR code),
`not_configured`. Each has a line and a button hint on screen.

## Resting with music

BMO may rest while a song plays (by himself after the chosen time, or when asked;
docs/rest-mode.md): the music keeps playing, the music mode is hidden (so its polling
stops), and waking BMO brings the music mode back. Inactivity never pauses Spotify.

## Sync without hammering Spotify

- What the screen's own Spotify player last reported is used first (local, free; the
  screen polls every 2 s then), with the progress estimated from the clock.
- Otherwise the Web API is asked at most every `BMO_MUSIC_POLL_S` (5 s); in between, the
  backend returns the cached state with the progress estimated from the clock, and the
  screen moves the progress bar locally every second.
- Errors back off 5 s → 60 s, or Spotify's `Retry-After` on 429.
- A song about to end is asked again right after it ends. The screen counts from the moment
  the shown state refers to (halfway through the request that brought it), so latency and
  cached answers do not push the next ask a full period late.
- Answers are ordered: every poll and button press takes a ticket when sent, and an answer
  is shown only if no later request was answered first (a slow poll never undoes a button).
- When the screen cannot reach the backend: 4 s → 8 s → 16 s → 30 s, back to normal on the
  first answer.
- **Nothing is polled while the mode is closed**; reopening asks right away. A network
  change resets the backend's backoff.
- No tokens here: `/api/music/state` returns names, cover URL, progress, volume and the
  device's name only. (The web player gets its own access token: docs/spotify.md §2.)
- The active device is never assumed to be BMO: through the Web API, `device.isBmo` is true
  only when the device's name matches `SPOTIFY_DEVICE_NAME`; the screen shows
  "Tocando em: …" otherwise. The screen's own player is BMO by definition (its device id).

## Dance

Procedural CSS moves (`bob`, `sway`, `hop`, `groove`) changed every 16 beats at ~110 BPM
(Spotify gives no beat information to this kind of app). With `prefers-reduced-motion` BMO
stays still and only his expression changes. Lines are rare: at most one every 90 s, problems
always shown, never the same line twice in a row.
