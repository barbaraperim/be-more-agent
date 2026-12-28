# Video mode (YouTube)

"BMO, mostra o clipe de Os Mutantes", or ◀ on the face and a search typed on BMO's keyboard:
the video fills the screen in place of BMO's face, in YouTube's own embedded player; B goes
back. It is for watching videos; listening to
music in the background stays with Spotify ([spotify.md](spotify.md)).

Backend `app/video/` (`youtube.py`: the search; `session.py`: the list on the screen), the
tools in `app/assistant/tools.py`, the menu's routes in `app/api/video.py`; frontend
`features/video/` (`VideoScreen.tsx`: menu or player; `VideoMenu.tsx` + `videoMenu.ts`: the
menu; `VideoMode.tsx` + `videoPlayer.ts`: the player; `youtubeApi.ts`, `video.css`).

## Opening and leaving

- By voice, without any model: "mostra o clipe de …", "põe um vídeo de …", "toca … no
  YouTube", "quero ver o clipe de …" (`LocalCommandProvider`). Vague requests ("mostra um
  vídeo qualquer") go to a model, which may call `play_video` itself, but only when the
  person's own words asked for a video (`VIDEO_INTENT`, checked in code).
- BMO searches first, so he only announces what exists ("Lá vai Queen – Bohemian
  Rhapsody!"), and the mode opens **after** his answer (no video over his voice).
- It is an app mode (`video`) in `DeviceController`, like the gallery, the music mode and the
  settings: one overlay at a time (it replaces another one), never over the game, shutdown
  above all.
- **◀ on the face** opens the mode on its menu (below), with no video.
- B on the video goes back to the menu and **the video stops** (YouTube forbids playing in
  the background); B on the menu goes back to the face. "fecha o vídeo" goes straight to the
  face after BMO's answer.
- Resting closes it, however it starts (by himself, asked, the triangle held): waking up
  comes back to BMO's face, never to a video.

## The menu

◀ on the face, or B on a video. It has BMO's screen colours, like the settings.

- **Buscar vídeo** opens BMO's on-screen keyboard (the Wi-Fi password's, `KeyboardView.tsx`):
  ✚ moves, A types the key, △ deletes, **OK** searches, B goes back. A tap on a key (the
  touchscreen) types it too.
- The 5 results (title and channel): ▲ ▼ choose, A (or a tap) plays the list **from that
  one**, B goes back to the keyboard with the text still there.
- B on a video picked here comes back to these results. The typed text stays until the
  mode closes.
- While BMO's face is needed (a conversation), the menu hides like the video; a voice request
  ("mostra o clipe de …") opens its video from the menu too.
- A failed search says why (no internet, quota gone, key refused, nothing found); A tries
  again.
- The search goes through the backend (`POST /api/video/search`, then `POST
/api/video/play` with the index picked, `POST /api/video/menu` when B leaves a video), for
  this screen only (`X-BMO-Local`, like the music buttons): the key never reaches the screen,
  and the results are kept there so only one of them can be played.

## Buttons

On a video, the project's convention, as in the music mode:

| Button         | Does                                              |
| -------------- | ------------------------------------------------- |
| A (red)        | play/pause; "try again" when YouTube did not load |
| ◀ ▶            | previous / next video of the list                 |
| ▲ ▼            | the video's volume (10 steps, remembered)         |
| △ tap (SELECT) | talk to BMO ("Hey BMO" also works in this mode)   |
| △ hold (START) | sleep, as everywhere                              |
| B (green)      | back to the menu; the video stops                 |

By voice: "pausa o vídeo", "continua o vídeo", "próximo vídeo" (also "pula esse vídeo"),
"fecha o vídeo".

## The list

- **Search:** YouTube Data API v3 `search.list`, 5 results, only videos that may be embedded
  and played outside YouTube (`videoEmbeddable`, `videoSyndicated`), region BR, language pt,
  premieres that have not started dropped. **SafeSearch is off** (`safeSearch=none`): the
  person's choice.
- **Cost:** a search spends 100 of the 10,000 free daily quota units (about 95 searches a
  day). The same words (case and spacing aside) are answered from a 24 h cache; once the
  quota is gone, BMO does not ask again for an hour and says so.
- **Playing:** from the first video; at the end of one, the next one starts; at the end of
  the list it waits (A plays the last one again). A video that cannot play here (YouTube's
  errors 2, 5, 100, 101, 150, 153: removed, the owner forbids embedding, …) is skipped with a
  short line under the video; when none of the list can play, BMO says so and waits for B.
  YouTube no longer offers "related videos" to apps, so the list is those 5 results.

## Living with the rest

- **A conversation pauses the video and hides it, so BMO's face is back**, from the first
  word to the end of the answer, thinking included; then the video goes on. While the face
  shows, the buttons belong to the conversation (B cancels it, not the video). Voice requests
  made in that conversation ("pausa o vídeo", "próximo vídeo") take effect at its end. The
  camera's preview and the Spotify QR code also hide the video while they are up.
- **Spotify pauses when a video starts, and stays paused** afterwards (the person's choice):
  the video holds the `video` lease of the audio focus (priority 50), and the web player
  pauses under it as an ordinary pause ([audio-focus.md](audio-focus.md)).
- **Resting:** BMO does not rest by himself while a video plays; a paused or finished video
  does not hold him awake, so the timer runs again ([rest-mode.md](rest-mode.md)).
- If a tap on the video itself (the touchscreen) pauses or plays it, BMO takes it as the
  person's choice, like A.

## YouTube's rules, and how the mode keeps them

- **Nothing over the player.** No balloon, badge or indicator of BMO's screen draws over the
  video: its layer is above all of them (a test reads every stylesheet), and BMO's one line
  (title, `2/5`, volume, "Hey BMO" listening) sits under the 800×450 player, in its own
  30 px strip. When BMO's face is needed, the video hides instead.
- **Never in the background.** Hidden means paused; leaving the mode or resting destroys the
  player.
- **Ads are YouTube's.** BMO never skips, hides or mutes them.
- **Autoplay only when visible.** The player starts only once the mode is on screen and no
  conversation is under way.
- **Nothing is downloaded or kept.** Offline, the mode says it needs the internet.
- The official IFrame Player API from YouTube, with the page's `origin`; the
  privacy-enhanced domain `youtube-nocookie.com` (no cookies until a video plays). Captions
  are YouTube's default: for a video in another language it shows translated Portuguese
  captions by itself (kept on purpose).

## Privacy

- The key stays in the backend: it goes to Google in a header (`X-Goog-Api-Key`), never in a
  URL (URLs end up in logs), and never reaches the screen, which only gets video ids, titles
  and channel names.
- What was searched is never logged (httpx's request lines for searches are filtered out);
  the diagnostics show only whether the key is set and how the last search went.
- Like Spotify, the search words go to an outside service the person explicitly asked for,
  so local-only mode does not block it (unlike `web_search`). The video itself streams from
  YouTube, logged out.

## Protocol

- `video_queue` (server → screen): `seq` (a new one is a new list), `items` (1–10: `id`,
  `title`, `channel`), `index`. Sent before `app_mode: video`, and again to a screen that
  reconnects while the mode is open.
- `video_control` (server → screen): `pause`, `resume`, `next`, `previous` (voice).
- `video_state` (screen → server): `seq`, `index`, `status` (`loading`, `playing`, `paused`,
  `ended`, `failed`), sent when it changes; not counted as someone doing something.
- `overlay_closed` with `overlay: "video"` when B leaves.

Examples in `contracts/examples.json`.

## Setting it up

1. [console.cloud.google.com](https://console.cloud.google.com): a new project.
2. APIs & Services → Library → **YouTube Data API v3** → Enable.
3. Credentials → Create credentials → **API key**; restrict it to the YouTube Data API v3.
   (An application restriction by IP would break at the next home IP change; leave it.)
4. `YOUTUBE_API_KEY=…` in `.env` (the Pi's and the PC's); `make diag` → Vídeos (YouTube) ✔.

Without the key the video tools do not exist and "mostra o clipe" goes to a model, which
says it cannot.

## On the Pi 5 (measured 2026-12-28, Chromium 156, before the mode existed)

A throwaway page on `localhost` with the same player settings, in a separate kiosk window:

- the player works from `http://localhost` (YouTube requires the page's address);
- sound starts without a click under the kiosk's `--autoplay-policy=no-user-gesture-required`
  (≈1 s after the player is ready). In production the Chromium policy's `AutoplayAllowlist`
  gives the BMO page the same ([production.md](production.md));
- 34 of 35 music videos played (25 Brazilian, 10 international); the one that failed was
  error 150 (the owner forbids embedding), although YouTube's oEmbed said it was fine;
- at 800×450 YouTube picks 480p ("large"), AV1 decoded in software (dav1d); 0 dropped frames;
- 10 minutes of video with sound: about 10 % of the CPU, 51–55 °C (50–52 °C without video), no
  throttling.

Checklist row 29 in [raspberry-pi.md](raspberry-pi.md) checks the real mode on the device.

## Known limits

- No Google login: no playlists, likes or history (an app in testing mode would need a new
  login every 7 days). No YouTube Music (no official API).
- No seeking inside a video, no caption controls.
- Like music, a video's sound can wake "Hey BMO" by mistake; it then just pauses the video
  until the turn ends.
- The search is YouTube's: the first result is not always the official clip.
