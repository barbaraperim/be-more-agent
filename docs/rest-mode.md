# BMO resting

> "BMO não está desligado. BMO está pensando de olhos fechados."

Four different things, never confused:

| State          | What it is                                                                               | How                                     |
| -------------- | ---------------------------------------------------------------------------------------- | --------------------------------------- |
| **Awake**      | BMO's face, everything running                                                           | -                                       |
| **Resting**    | eyes closed, calm face, the screen dimmed; the app, the music and waking up keep running | this page                               |
| **Screen off** | the display dark                                                                         | not done by BMO                         |
| **System off** | the Raspberry Pi powered down                                                            | Configurações → Energia (docs/power.md) |

Resting **never** turns the Raspberry Pi off, suspends the system, or stops a service.

Code: `backend/app/device/rest.py` (timer, lines, backlight), `Runtime.start_rest` /
`rest_blocked` / `_rest_changed` (`backend/app/core/runtime.py`), `backend/app/api/rest.py`,
`frontend/src/features/settings/rest.ts`, the `resting` class in `App.tsx`. It is the
assistant's `sleeping` state and `app_mode: sleep` (which already existed): resting extends it.

## Going to rest

- **Configurações → Descanso → Descansar agora.** The settings close and BMO says "BMO vai
  descansar os olhos um pouquinho."
- **By voice, locally** (no model): "BMO, vai dormir", "vai descansar", "descansa um pouco",
  "modo descanso", "modo de repouso". Same line.
- **By himself** after a time with nothing happening: Configurações → Descanso → Descansar
  sozinho: **Nunca, 5, 10, 15 or 30 min** (◀ ▶ or A; default `BMO_REST_AFTER_MIN`, 10). Kept
  in `data/assistant/preferences.json`, which travels with backups (docs/backup.md). Now and
  then (about one in four, at most every two hours) BMO says one of the two lines; usually
  he just closes his eyes.

"Nothing happening" means no button, no tap, no message from the screen. BMO **never rests
by himself** while any of these is under way, and the wait starts again once it ends: the
game (RPG and minigames), the settings (e.g. typing a Wi-Fi password), a conversation or a
recording, a photo, a Wi-Fi scan or connection, the Spotify login, a backup or restore, a
shutdown, a YouTube video playing ([video-mode.md](video-mode.md); a paused or finished one
does not count). Music playing does **not** count: BMO rests and the music goes on.

When BMO rests: he yawns, his eyes close, his face is calm, the screen dims (below), and
the face's animations stop. Nothing on the screen polls while he rests (the music mode,
the gallery and the settings are not shown, so their polling stops); no model call is
running (BMO only rests when he is not answering). What wakes him keeps running.

## Waking up

- **Any button**: the first press only wakes BMO. It never reaches the screen that was
  open before, never opens a menu, never starts a recording (A included).
- **A tap** on the screen.
- **"Hey BMO"**, only if the person turned the wake word on (Configurações → Hey BMO). Resting
  never changes that setting. BMO wakes straight into listening.

Waking comes back to where BMO was: the face, or the **music mode** if it was open (the
music never stopped). A video mode is closed when he starts resting (a video never plays
behind a resting BMO), so he wakes on his face. Awake, his face shows one waking expression
for a few seconds, drawn at random, the serene one most often ([faces.md](faces.md)). Now and
then (about one in three, at most every two hours, never when
he wakes up to listen) BMO says "BMO acordou!", "BMO estava sonhando com circuitos
elétricos." or "Guerreiro! BMO estava economizando energia para novas aventuras."

## Brightness

Investigated for the Raspberry Pi 5:

- **Official Raspberry Pi Touch Display (DSI, 1 and 2)**: the kernel exposes the backlight at
  `/sys/class/backlight/<device>/brightness` (e.g. `10-0045`), with `max_brightness`.
  Writing it really lowers the backlight. By default only root may write it.
- **HDMI screens** (most 800×480 panels sold for the Pi): no backlight in `/sys`; some
  accept DDC/CI over I²C (`ddcutil`), many small ones do not. Not used by BMO.
- Turning the screen off (DPMS) is a different state ("screen off") and is not used.

So BMO dims the **backlight** when `/sys/class/backlight/*/brightness` is writable by its
user (to `BMO_REST_DIM_PERCENT`, default 20 %, restored on waking), and otherwise dims
**only the image** (a dark layer over the screen). The settings say so: "A tela só fica mais
escura na imagem: a luz da tela continua acesa e pode não economizar energia." `GET
/api/rest` reports which one (`brightness.control`: `backlight` or `visual`).

To let BMO's user (already in the `video` group, `install.sh --admin`) write the backlight
without root, an administrator may add a udev rule (not installed automatically):

```sh
# /etc/udev/rules.d/90-bmo-backlight.rules
SUBSYSTEM=="backlight", ACTION=="add", RUN+="/bin/chgrp video /sys%p/brightness", RUN+="/bin/chmod g+w /sys%p/brightness"
```

No power or battery saving is promised: none was measured on the device.

## Tests

`backend/tests/test_rest.py`: the timer (due, restarted by activity, never, options kept on
disk, bad files), occasional lines, the backlight (dim and restore, not writable → visual),
resting from the settings (closes them, dims, the first button only wakes), the music kept
playing and its screen back on waking, every activity that blocks resting by himself, the
automatic rest and a wake line, resting while offline, the API, the setting in backups, the
local voice commands. `frontend/src/features/settings/rest.test.ts`: the Descanso screen.

Pending physical validation: the backlight on the real display (and the udev rule), the
dimmed image's look, waking by the GPIO buttons and by "Hey BMO" on the Pi, and that music
on BMO's own player (the screen's Web Playback SDK) keeps playing for a long rest.
