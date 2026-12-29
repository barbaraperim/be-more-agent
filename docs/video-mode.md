# Video mode (YouTube)

"BMO, mostra o clipe de Os Mutantes", or ◀ on the face and a search typed on BMO's keyboard
or one of her own YouTube lists: the video fills the screen in place of BMO's face, in
YouTube's own embedded player; B goes back. It is for watching videos; listening to
music in the background stays with Spotify ([spotify.md](spotify.md)).

Backend `app/video/` (`youtube.py`: the search; `account.py`: her account; `session.py`: the
list on the screen), the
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
- Resting closes it, however it starts (by himself or asked): waking up
  comes back to BMO's face, never to a video.

## The menu

◀ on the face, or B on a video. It has BMO's screen colours, like the settings.

- **Buscar vídeo** opens BMO's on-screen keyboard (the Wi-Fi password's, `KeyboardView.tsx`):
  the D-pad moves, A types the key, the triangle deletes, **OK** searches, B goes back. A tap on a key (the
  touchscreen) types it too.
- The 5 results (title and channel): up/down choose, A (or a tap) plays the list **from that
  one**, B goes back to the keyboard with the text still there.
- With her account connected (below): **Minhas playlists**, **Vídeos curtidos**,
  **Inscrições** and **Desconectar o YouTube**; without it, **Conectar o YouTube** (only when
  the login client is set up).
- The screens stack: B goes back one, to the row she was on (a playlist's videos → her
  playlists → the menu). A list shows 6 rows at a time and scrolls with up/down (`11/50`
  under it).
- B on a video picked here comes back to the list it was picked from. The typed text stays
  until the mode closes.
- While BMO's face is needed (a conversation), the menu hides like the video; a voice request
  ("mostra o clipe de …") opens its video from the menu too.
- A failed search or list says why (no internet, quota gone, key refused, nothing found, the
  login lost); A tries again.
- Everything goes through the backend (`POST /api/video/search` or `POST /api/video/list`,
  which answer the list's number, then `POST /api/video/play` with that number and the index
  picked, `POST /api/video/menu` when B leaves a video), for this screen only (`X-BMO-Local`,
  like the music buttons): the key and her login never reach the screen, and the lists are
  kept there so only a video of the last list offered can be played.

## Buttons

On a video, the project's convention, as in the music mode:

| Button                | Does                                              |
| --------------------- | ------------------------------------------------- |
| A (red)               | play/pause; "try again" when YouTube did not load |
| ◀ ▶                   | previous / next video of the list                 |
| up / down             | the video's volume (10 steps, remembered)         |
| triangle tap (SELECT) | talk to BMO ("Hey BMO" also works in this mode)   |
| triangle hold (START) | nothing (ignored while an overlay is open)        |
| B (green)             | back to the menu; the video stops                 |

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

## Her account

Google's login for TVs (the OAuth device flow), like Spotify's QR code but without a page of
BMO's own:

1. Menu → **Conectar o YouTube**: BMO asks Google for a code and shows it, big, next to a QR
   code to [google.com/device](https://www.google.com/device) and the minutes left (about
   30).
2. On her phone she opens that page (the QR code, or typing it), types the code, chooses her
   account and allows **seeing** her YouTube account (`youtube.readonly`: BMO cannot like,
   subscribe, comment or change anything).
3. The backend asks Google every few seconds (`app/video/account.py`); the screen asks the
   backend every 2 s (`GET /api/video/account`). Once allowed, the menu shows her lists. Not
   allowed, or the code ran out: it says so, A asks for a new code. B cancels.

The login is kept (`data/assistant/youtube.json`, mode 600, never in a backup) and renewed
by itself. That it survives a reboot is not confirmed: on the Pi it was lost after one
(2026-12-28, cause unknown; left as is). **Desconectar o YouTube** asks first, then revokes it at
Google and forgets it.

- **Minhas playlists:** her playlists (up to 50); A opens one, its videos (up to 50) play
  from the one picked. **Vídeos curtidos:** her likes. **Inscrições:** the channels she
  follows, A-Z; A opens a channel's latest videos.
- Only videos that may be embedded and are public or unlisted (a `videos.list` after each
  list): private, removed and not-yet-premiered ones are left out.
- **Cost:** 1 quota unit per call (the list itself + the details), so a list costs about 2
  of the 10,000 daily units; searches still cost 100.
- **"Watch later" and the history** are not in the list: Google stopped giving them to apps
  in 2016.
- **A lost login** (she removed BMO at myaccount.google.com, or a client still in "Testing",
  whose logins Google drops after 7 days): the next list says so, the menu offers to
  connect again, and the diagnostics warn.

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
- Her login, likewise: the refresh token in `data/assistant/youtube.json` (mode 600), the
  access token in memory only, both sent to Google in headers or bodies, never in a URL. The
  screen gets the code to type and her lists' titles, never a token.
- What was searched, and anything of her account, is never logged (httpx's request lines to
  Google are filtered out); the diagnostics show only whether the key is set, how the last
  search went and whether her account is connected.
- Like Spotify, the search words go to an outside service the person explicitly asked for,
  so local-only mode does not block it (unlike `web_search`). The video itself streams from
  YouTube, logged out.

## Protocol

- `video_queue` (server → screen): `seq` (a new one is a new list), `items` (1–50: `id`,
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
4. `YOUTUBE_API_KEY=…` in `.env` (the Pi's and the PC's); restart; `make diag` → Vídeos
   (YouTube) ✔.

Without the key the video tools do not exist and "mostra o clipe" goes to a model, which
says it cannot.

For her account (optional), in the same project:

5. **Google Auth Platform** → Get started: app name BMO, audience **External**, her e-mail as
   contact. Branding: home page `https://barbaraperim.github.io/be-more-agent/` and privacy
   policy `…/privacidade.html` (`frontend/public/privacidade.html`, served by GitHub Pages;
   Google asks for both before publishing; keep it true to what the code does).
6. Audience → **Publish app** ("In production"). No verification is needed for her own use:
   the login shows "Google hasn't verified this app" once, and she goes on (Advanced → Go to
   BMO). In "Testing", Google drops the login every 7 days.
7. Clients → Create client → **TVs and Limited Input devices** → copy the client id and the
   secret.
8. `YOUTUBE_CLIENT_ID=…` and `YOUTUBE_CLIENT_SECRET=…` in `.env`; restart; `make diag` →
   Conta do YouTube: "não conectada"; then menu → Conectar o YouTube.

The "secret" of a device client is not really secret for Google (it ships in TV apps), but
it is kept like the key: only in `.env`.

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
She reported the mode and her account's login and lists working on the Pi on 2026-12-28
(rows 29 and 30, partly run). The login was gone after the next boot, so it surviving a
restart or a reboot is not validated (cause unknown; left as is).

## Known limits

- Her account is read-only: no liking, subscribing or adding to a playlist from BMO. No
  "Watch later", no history, no YouTube Music (Google does not offer them to apps).
- One account at a time. A playlist or channel shows its first 50 videos (one page of the
  API); her playlists and channels, the first 50 too.
- No seeking inside a video, no caption controls.
- Like music, a video's sound can wake "Hey BMO" by mistake; it then just pauses the video
  until the turn ends.
- The search is YouTube's: the first result is not always the official clip.
