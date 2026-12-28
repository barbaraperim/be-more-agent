# Photo album ("BMO, tira uma foto")

BMO takes a photo when asked, keeps it on the device, and shows it in a small gallery. This
is a different path from the assistant's camera ([assistant.md §4f](assistant.md#4f-camera-m4)),
which looks at something once and stores nothing.

|                      | "BMO, olha isso" (`capture_image`) | "BMO, tira uma foto" (`take_photo`)       |
| -------------------- | ---------------------------------- | ----------------------------------------- |
| Purpose              | BMO answers about what it sees     | keep a memory                             |
| `camera_capture`     | `purpose: "look"`, 768 px          | `purpose: "keep"`, 1280 px + 192 px thumb |
| Sent to a model?     | yes, once, to the vision provider  | **never**                                 |
| Written to disk?     | no                                 | yes, `data/photos/` (git-ignored)         |
| Needs the internet?  | yes                                | no (local command)                        |

## Status

| Step                                                                | State                                                                        |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1. This document                                                    | **done**                                                                     |
| 2. Backend: `PhotoStore`, `PhotoAlbum`, `take_photo`, `/api/photos` | **done**                                                                     |
| 3. Backend: send to a phone (QR code link, LAN guard)               | **done**                                                                     |
| 4. Screen: `keep` capture UI (countdown, thumbnail upload)          | **done**                                                                     |
| 5. Screen: gallery over BMO's face, with the QR code                | **done**                                                                     |
| 6. Pi: Picamera2 implements the same `keep` contract (assistant M6) | implemented, tested with a fake camera; not validated (no camera module yet) |

Decided 2026-12-24: the gallery shows over BMO's face, outside the RPG (the game's BMO menu
and the Rede de Afetos are untouched, for now); the limit is 200 photos; no flash effect on
capture; photos leave the BMO only through a QR code on its screen ("Mandar para o
celular", below).

## Flow

1. **Asking.** "BMO, tira uma foto" (also "bate uma foto", "tira uma selfie", "tira uma foto
   nossa") is a deterministic local command (`providers/commands.py`): no model, works
   offline. A longer sentence may go to a model, which can call `take_photo`; the handler
   refuses (`not_requested`) unless the person's own message asks for a photo
   (`PHOTO_INTENT`, checked in code). In the gallery, a triangle tap takes one
   (`POST /api/photos/capture`).
2. **Before the camera opens**, `PhotoAlbum.take()` checks the album is not full, so a full
   album never opens the camera.
3. **Capture.** `CameraBroker.capture(purpose="keep")` sends
   `camera_capture {captureId, maxSize: 1280, countdownMs: 3000, purpose: "keep", thumbSize: 192}`.
   The screen shows the countdown, takes one frame, closes the camera and uploads:
   - first, optionally, the thumbnail: `POST /api/camera/frames/{id}/thumb` (JPEG, ≤ 200 KB);
   - then the photo: `POST /api/camera/frames/{id}?width=&height=` (JPEG/PNG, ≤ 2 MB).
   `camera_capture_ended` follows as for every capture; B or a new message cancels it.
   A screen that ignores `purpose` still works: the photo is kept without a thumbnail.
4. **Saving.** `PhotoStore.add` writes the photo (and thumbnail) to disk, then the index, and
   the backend sends `photos_changed {action: "added", photoId, count}`.
5. **Answer.** "Click! Guardei na galeria do BMO." The tool result has `saved` and `count`
   only. When a model handled the sentence, that result goes to it as text; the image never
   does.

Failures: album full ("Minha memória de fotos está cheia! Apaga alguma na galeria e BMO tira
outra."), disk almost full (`BMO_PHOTOS_MIN_FREE_MB`), and the camera errors of §4f. BMO
never deletes a photo by itself.

## Storage (`backend/app/photos/store.py`)

Deleting is crash-safe: the photo is first renamed into `.trash/` — a new `.trash/` is
fsynced into the album folder before that, and after the rename both the album folder and
`.trash/` are fsynced — then its thumbnail goes, then the index is saved (fsynced), then the
trash is emptied. A power cut at any point leaves either the photo listed and intact, or
gone; on start the trash is emptied, orphan thumbnails and half-written `.tmp` files removed.

**microSD limits**: fsync makes the order of these steps survive a power cut on ext4, but
only as far as the card keeps its promise. Cheap cards may acknowledge a flush while the data
is still in their own cache, and a cut at that moment can lose the last operation (a just
deleted photo could stay deleted or come back; an index may need the rebuild described
below) or, rarely, corrupt the filesystem. Turning BMO off from the screen ([power.md](power.md))
avoids this; a good-quality card and a stable power supply make it rarer.

```
data/photos/
  index.json                  {"version": 1, "photos": [{id, mime, width, height, bytes, thumb, createdAt}]}
  20261224-153012-ab12.jpg    the photo (id = UTC time + 4 random hex digits)
  20261224-153012-ab12.thumb.jpg
```

- Every file is written to `.tmp`, fsynced and renamed (same pattern as the saves).
- The photo goes to disk before the index; a deletion moves the photo out of the album
  folder before updating the index. At worst a crash leaves an orphan file, and loading reconciles the index with the
  directory: orphans are adopted (size read from the JPEG/PNG header, date from the id),
  entries whose file is gone are dropped. A lost or corrupt index is rebuilt the same way.
- No image library: the screen resizes and makes the thumbnail. A missing thumbnail falls
  back to the photo itself.

## API (`backend/app/api/photos.py`)

| Route                            | What                                                                  |
| -------------------------------- | --------------------------------------------------------------------- |
| `GET /api/photos`                | `{photos: [...newest first], count, max}`                             |
| `POST /api/photos/capture`       | take one now → `201` photo; `409` `full`/`disk_full`/`busy`; `503` camera error code |
| `GET /api/photos/{id}`           | the photo (`Cache-Control: immutable`)                                |
| `GET /api/photos/{id}/thumb`     | the thumbnail, or the photo when there is none                        |
| `DELETE /api/photos/{id}`        | `204`, then `photos_changed {action: "deleted"}`                      |

Ids are validated (`^\d{8}-\d{6}-[0-9a-f]{4}$`), so paths cannot escape `data/photos/`.

## Sending to a phone (QR code)

In the gallery, "Mandar para o celular" (the open photo, or the whole album) asks for a link
and BMO's screen shows it as a QR code. The phone, on the same Wi-Fi, opens a small page with
the photos and a **Baixar** button for each (`BMO-2026-12-24-15h30.jpg`).

- `POST /api/photos/share {photoId | null}` → `{url, expiresAt, ttlSeconds, photos, reachable, problem}`
  (`404` unknown photo, `409` empty album). The link is `http://<BMO's LAN address>:<port>/share/<token>`;
  the token is random (128 bits), names a fixed set of photos, lives only in memory and
  expires after `BMO_PHOTOS_SHARE_TTL_S` (5 min). At most 8 are open; a restart revokes all.
- `DELETE /api/photos/share` closes every link (call it when the QR code is dismissed).
- `GET /share/{token}` (page), `/share/{token}/{id}` (`?download=1` for a file download),
  `/share/{token}/{id}/thumb`. Unknown, expired, deleted or not-shared all answer the same
  `410` "Esse QR code expirou". No scripts, cookies or external assets; `no-store`,
  `no-referrer`, `noindex` and a strict CSP.
- **Network guard** (`app/core/lan.py`): with `BMO_LAN_ACCESS=share_only` (default), a client
  that is not on this machine reaches only `/share/...`; the API, the WebSocket and the screen
  answer 403. `all` opens everything (to open the kiosk from another computer in development).
- **Reachability**: before creating a token the backend checks that a phone could open the
  link (`reachability()` in `photos/share.py`): not only listening on loopback
  (`loopback_only`), a LAN address exists (`no_network`), and the address answers
  (`not_listening`). If not, no token is created and the answer has `url: null`,
  `reachable: false` and the `problem`; the gallery explains the problem on screen. The
  backend listens on `BMO_HOST=127.0.0.1` by default (no phone can reach it); on the Pi the
  installer writes `BMO_HOST=0.0.0.0` with `BMO_LAN_ACCESS=share_only` into a new `.env`. To
  try it on the computer, set `BMO_HOST=0.0.0.0` in `.env` or run `BMO_HOST=0.0.0.0 make dev`
  (the command line wins over `.env`). The address in the link
  is detected from the outgoing interface; `BMO_PHOTOS_SHARE_BASE_URL` overrides it
  (e.g. `http://bmo.local:8000`).
- **Limits of plain HTTP on the home network** (the trade-off for no account and no cloud):
  anyone on the same Wi-Fi who sees the QR code (or captures the traffic) within those minutes
  can open the photos; the traffic is not encrypted, so a hostile network (a café, a guest
  Wi-Fi with client isolation off) can read it; the browser shows "not secure". Share on your
  own network, and close the QR code when done (links are revoked on close, on a network
  change and on shutdown).
- Photos and thumbnails are served `Cache-Control: no-store` and `nosniff`: a deleted photo
  does not survive in a browser cache.

## Settings

| Variable                   | Default | Meaning                                              |
| -------------------------- | ------- | ---------------------------------------------------- |
| `BMO_PHOTOS_DIR`           | `data/photos` | where the album lives                          |
| `BMO_PHOTOS_MAX`           | `200`   | album size; a full album refuses new photos          |
| `BMO_PHOTOS_MAX_SIZE`      | `1280`  | longest side of a kept photo (resized on the screen) |
| `BMO_PHOTOS_THUMB_SIZE`    | `192`   | longest side of the gallery thumbnail                |
| `BMO_PHOTOS_COUNTDOWN_MS`  | `3000`  | "3, 2, 1… click!" before the photo                   |
| `BMO_PHOTOS_MIN_FREE_MB`   | `200`   | refuse a photo that would leave less free disk       |
| `BMO_PHOTOS_SHARE_TTL_S`   | `300`   | how long a QR code link works                        |
| `BMO_PHOTOS_SHARE_BASE_URL`| detected | base of the link, when detection is wrong           |
| `BMO_LAN_ACCESS`           | `share_only` | what other machines may reach (`share_only` / `all`) |

## Privacy

- Photos never go to an AI provider, are never logged and are not in the conversation. They
  leave the BMO only through a QR code link someone asked for, over the home network.
  The assistant knows nothing about them beyond the `count` in a `take_photo` result.
- The camera is open only during the visible countdown, as in §4f ("Câmera ligada").
- Later, maybe: "BMO, o que tem nessa foto?" with a photo open would send **that** photo to
  the vision provider, with the ☁ indicator. Not implemented.

## Gallery mode (screen)

The gallery is an application mode, `photos` (like `game`): the backend's `DeviceController`
owns it and sends `app_mode`; the screen shows `PhotoGallery` over the face while it is on.

- **Opening**: "BMO, mostra as fotos" / "abre a galeria" (local command `open_photos`, after
  BMO's answer), or ▼ on the face. Not during a game; a game opening closes it.
- **Buttons** belong to the screen while it is open (the backend ignores them, push-to-talk
  and "Hey BMO" are off). Leaving (B on the grid) sends `photos_closed`.
- **Mode order**: shutdown > game > sleep > photos > companion. Falling asleep over the gallery
  shows sleep; waking up returns to it.

| Screen   | Buttons                                                                    |
| -------- | -------------------------------------------------------------------------- |
| grid     | D-pad moves (3 columns), A opens, a triangle tap takes a photo, B leaves; empty album: A takes one |
| photo    | ◀ ▶ previous / next, A options, B back to the grid                          |
| options  | up/down choose "Mandar para o celular" / "Mandar todas" / "Apagar", A ok, B back |
| confirm  | "Apagar essa foto?" A deletes, B keeps                                       |
| QR code  | B closes (and revokes the links); expired: A makes another                  |

Code: `frontend/src/features/photos/` (`model.ts` is the pure navigation, tested;
`PhotoGallery.tsx`; `QrCode.tsx` draws the link as SVG with `uqr`, ECC M). A photo taken from
the gallery uses `POST /api/photos/capture`, so the same `keep` capture overlay appears.

`CameraCapture` with `purpose: "keep"`: "Sorria!" and the countdown over the live preview,
a shutter click (Web Audio, no flash), the thumbnail (canvas, JPEG 0.8) uploaded before the
photo (JPEG 0.85). The dashboard's "last frame" only keeps BMO's `look` frames.

Verified 2026-12-24 in headless Chrome with a fake camera: face → down → empty gallery → triangle tap
(countdown, saved) → grid → photo → options → QR code → delete → leave. The share page and
download worked from the LAN address; the API answered 403 there. Not yet verified: scanning
the QR code with a real phone.
