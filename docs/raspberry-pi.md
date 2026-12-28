# BMO on the Raspberry Pi (milestone 6)

How to turn a Raspberry Pi 5 into BMO: parts, wiring, installation, and what to check. The
code is ready and tested with fakes (gpiozero, Picamera2, system commands), but **none of
it has run on a real Pi yet**. The first boot on the device is the real test: run the
diagnostics (§6) and note what differs.

## 1. Parts

What BMO is built from (inventory of 2026-12-26). **Have** = received; the rest is still to buy
or to decide.

| Part                                                               | Status        | Notes                                                                                                                     |
| ------------------------------------------------------------------ | ------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Raspberry Pi 5, 8 GB                                               | have          | 8 GB leaves room for local AI (Ollama).                                                                                   |
| Active Cooler                                                      | have          | The game plus Chromium keeps the CPU warm; local AI heats it fast.                                                        |
| microSD 64 GB                                                      | have          | A2 class if possible.                                                                                                     |
| Official 27 W supply (5 V / 5 A, USB-C PD)                         | have          | Bench and charging. With a weaker supply the Pi limits USB current and throttles (§1a; the diagnostics show "subtensão"). |
| Freenove 5" touchscreen, 800 × 480, DSI                            | have          | FNK0078. Plug-and-play on the Pi 5 (§4a). DSI ribbon cables and stand included.                                           |
| Mini USB microphone                                                | have          | Separate from the speaker: two USB audio devices (§5).                                                                    |
| USB speaker HK5002                                                 | have          | **Check** that it is a USB sound device and not only USB-powered with a 3.5 mm plug (§5). The Pi 5 has no analog jack.    |
| 10 tactile buttons, 400-point breadboard, jumpers                  | have          | BMO uses 7 (§2): the yellow D-pad (4), red, green and the blue triangle.                                                  |
| 2 USB extenders with mounting tabs, USB male-female cable          | have          | The two front USB ports (pen drives, controllers).                                                                        |
| Neodymium magnets, M2.5 screws and standoffs, Phillips screwdriver | have          | Case closing and mounting.                                                                                                |
| Portable power                                                     | **to decide** | Geekworm X1203 UPS with two 18650 cells, or a power bank (§1a, Linear BE-11).                                             |
| Camera module + Pi 5 CSI cable (22-pin)                            | to buy        | Camera Module 3 or similar. A USB webcam also works, through the browser (§5).                                            |
| 3D-printed case                                                    | to buy        | Plus extra internal cables and screws if needed.                                                                          |

### 1a. Power and the USB ports

The Pi 5 gives its USB ports 1.6 A in total only when the supply negotiates **5 V / 5 A** over
USB-PD (the official 27 W supply does). Otherwise it limits them to **600 mA in total** and warns
at boot (Raspberry Pi's white paper "USB Power Delivery on Raspberry Pi 5").

BMO uses all four USB ports: the microphone, the speaker and the two front extenders. A small
USB speaker can draw several hundred mA at high volume by itself, so 600 mA is tight: loud
music plus a pen drive may cause under-voltage or a reboot. This weighs on the portable power
choice:

| Option                   | USB ports           | While charging                               | Battery level for BMO      |
| ------------------------ | ------------------- | -------------------------------------------- | -------------------------- |
| Geekworm X1203 + 2×18650 | 1.6 A (5.1 V / 5 A) | seamless switch, auto power-on               | yes (I2C fuel gauge, 0x36) |
| Power bank, 5 V / 3 A    | 600 mA in total     | many cut the output a moment: the Pi reboots | no                         |

With the X1203, set `PSU_MAX_CURRENT=5000` (`sudo rpi-eeprom-config -e`) and
`usb_max_current_enable=1` in `/boot/firmware/config.txt`. With a 5 V / 3 A power bank,
`usb_max_current_enable=1` only lifts the software limit, not what the bank can deliver. The
research, sources and shopping list are in Linear BE-11.

## 2. Wiring the buttons

Each button goes between a GPIO pin and **GND**. No resistors: the Pi's internal pull-up
holds the pin high and a press pulls it low. Pins are BCM numbers (the "GPIOxx" names, not
the physical pin positions).

| Button        | Game button               | GPIO (BCM) | Physical pin | GND pin nearby |
| ------------- | ------------------------- | ---------- | ------------ | -------------- |
| D-pad up      | up                        | 17         | 11           | 9              |
| D-pad down    | down                      | 27         | 13           | 14             |
| D-pad left    | left                      | 22         | 15           | 14             |
| D-pad right   | right                     | 23         | 16           | 20             |
| Red           | A                         | 24         | 18           | 20             |
| Green         | B                         | 25         | 22           | 25             |
| Blue triangle | tap: SELECT · hold: START | 5          | 29           | 30             |

These pins avoid I2C, SPI, UART and the I2S pins used by audio HATs. To use others, set
`BMO_GPIO_PINS` in `.env` (every button once, every pin once; the backend refuses a bad map
and says why):

```env
BMO_HARDWARE=gpio
BMO_GPIO_PINS=up=17,down=27,left=22,right=23,red=24,green=25,triangle=5
BMO_GPIO_BOUNCE_MS=30
```

The triangle's hold time is `TRIANGLE_HOLD_S` (0.6 s) in `backend/app/hardware/buttons.py`,
the same rule as the keyboard on the screen. If GPIO cannot start (wrong pin, no gpiozero,
not a Pi), the backend logs why, falls back to the mock so the screen still works, and the
diagnostics show the error.

## 3. Installing

Raspberry Pi OS **with desktop**, 64-bit (Bookworm or Trixie). The desktop gives autologin,
PipeWire for audio and labwc (Wayland), which runs the kiosk. In Raspberry Pi Imager, set the
user, Wi-Fi, locale (`America/Sao_Paulo`) and enable SSH.

**From the development computer** (the Pi needs no Node; the screen is built here):

```bash
PI=bmo@bmo.local make pi-deploy ARGS=--install    # first time
PI=bmo@bmo.local make pi-deploy                   # later: copy and restart
```

`scripts/pi/deploy.sh` fetches the wake word and VAD models, builds `frontend/dist`, copies the project with rsync (never `.env`,
`data/`, venvs, `node_modules` or git history), and runs the installer. Then put the API keys
in `~/be-more-agent/.env` on the Pi (`GROQ_API_KEY`, `GEMINI_API_KEY`, `TAVILY_API_KEY`), and
reboot.

**Or on the Pi**, from a clone: `./scripts/pi/install.sh` (first time) or
`./scripts/pi/install.sh --update` (what `deploy.sh` runs later). It builds the screen only if
Node ≥ 22 is installed. Safe to run again; it never deletes `data/` or credentials.

- **`--update` never uses sudo**: no apt, no kiosk, no polkit, linger or groups. It checks,
  without sudo, whether the system part is current (the polkit rule's hash against
  `~/.config/bmo/polkit-rule.sha256`, written when the rule was installed; linger; the
  `gpio` group) and, if not, says "precisa de administrador … rode
  `./scripts/pi/install.sh --admin`". An installation from before this check reports the rule
  once, until `--admin` runs.
- **`--admin`** does only the system permissions (polkit rule, linger, groups), with sudo.

Steps of a full install:

1. apt: `python3-venv`, `python3-gpiozero`, `python3-lgpio`, `python3-picamera2`, Chromium,
   `alsa-utils`, `network-manager`;
2. `backend/.venv` with `--system-site-packages` (gpiozero and Picamera2 come from apt, not
   pip: Picamera2 needs the system's libcamera). An existing venv is checked (same Python as
   the system, system packages visible, `gpiozero`/`lgpio`/`picamera2` importable); an
   incompatible one is moved to `backend/.venv.old-<date>`, rebuilt, and put back if the
   rebuild fails. Then BMO's voice effect (the `voice` extra), optional: `numpy` from apt
   (`python3-numpy`), `pyworld` from a wheel if PyPI has one for the Pi's Python, else built
   from source only if a compiler and the Python headers are installed. Without it the
   summary shows a `!` and Piper speaks with its own voice (to build it:
   `sudo apt install build-essential python3-dev`, then run the installer again;
   `BMO_SKIP_VOICE_EFFECT=1` skips the step);
3. the screen and the wake word/VAD models. `scripts/pi/build-frontend.sh` (also used by
   `deploy.sh`) builds into `frontend/dist.new`, writes `build-manifest.json` (commit, date,
   protocol version, every file with size and SHA-256), verifies it and only then swaps it
   for `frontend/dist`; a failed build leaves the old one untouched **and** is a ✘ in the
   summary (the old screen does not match the new code). Without Node, the `frontend/dist`
   that came with `deploy.sh` is verified the same way (`python3 backend/app/device/build.py
verify frontend/dist`): a missing manifest, a missing or changed file, or a different
   protocol version from the backend's is a ✘. `/api/health` (`build`) and the diagnostics
   show which build is served;
4. `.env`: a new one from `.env.example` with `BMO_DEVICE_MODE=device`, `BMO_HARDWARE=gpio`,
   `BMO_HOST=0.0.0.0`, `BMO_LAN_ACCESS=share_only` and `BMO_CAMERA_SOURCE=picamera2` if a
   camera module answers. An **existing** `.env` is migrated by
   `backend/app/device/envmigrate.py`: a backup `.env.bak-<date>` (mode 600) first, then only
   browser defaults are changed to device values (`browser`→`device`, `mock`→`gpio`,
   `screen`→`picamera2` when a module answers, `BMO_LAN_ACCESS` added as `share_only`). Your
   own values, keys and tokens are kept, never printed, and `BMO_HOST` is never changed: a
   `127.0.0.1` (photo QR codes will not open on phones) or `BMO_LAN_ACCESS=all` is reported
   in the summary for you to decide;
5. the systemd **user** service `bmo-backend` (`deploy/pi/bmo-backend.service`,
   `BMO_ENV=production`, restarts on failure) and, not in `--update`: linger, the `gpio` and
   `video` groups, and the polkit rule `deploy/pi/50-bmo.rules` (Wi-Fi and power off/restart from the screen, for
   this user only; [network.md](network.md), [power.md](power.md));
6. Spotify: nothing to install, it plays in the kiosk itself and Chromium downloads Widevine
   by itself ([spotify.md](spotify.md) §2). An old go-librespot receiver is stopped and
   removed, with the credentials it kept in `~/.config/go-librespot`;
7. the kiosk: `deploy/pi/kiosk.sh` in `~/.config/labwc/autostart`, desktop autologin and no
   screen blanking (`raspi-config`);
8. checks: waits up to 45 s for `/api/health` (prints the service's journal if it does not
   answer), runs the diagnostics, and ends with a **SUMMARY**: ✔ done, ! optional or needs
   attention, ✘ critical. Any ✘ makes it exit with an error instead of "Pronto".

Useful afterwards (all of it in [production.md](production.md) §3):

```bash
./scripts/pi/bmo.sh status                   # service, health, kiosk, code, last deployments
./scripts/pi/bmo.sh logs -f                  # backend logs (journalctl --user-unit=bmo-backend)
./scripts/pi/bmo.sh restart                  # restart the brain and wait until it answers
./scripts/pi/bmo.sh kiosk off                # close the kiosk: the desktop shows (kiosk on: back)
make diag                                    # diagnostics in the terminal
```

## 4. The screen (kiosk)

`deploy/pi/kiosk.sh` opens Chromium full screen at `http://127.0.0.1:8000/?kiosk` once
`/api/health` answers. If the backend is late (more than 3 s), it shows a local waiting page
(`deploy/pi/kiosk-start.html`), which keeps trying and opens BMO by itself. It reopens Chromium
if it closes, and has a watchdog for a screen that never connects. labwc hides the pointer when
the kiosk window opens (a window rule `install.sh` adds to `~/.config/labwc/rc.xml`). One loop
per session, logs in `journalctl -t bmo-kiosk`. Details, switches (`kiosk off`, `maintenance on`) and
recovery: [production.md](production.md) §6–7.

- Microphone, USB webcam and sound without a click come from a Chromium policy installed by
  `install.sh --admin` (`/etc/chromium/policies/managed/bmo-kiosk.json`). It allows them
  **only** for `http://127.0.0.1:8000` and `http://localhost:8000`. Until it is installed, the
  kiosk falls back to `--use-fake-ui-for-media-stream` and
  `--autoplay-policy=no-user-gesture-required`, and `make diag` warns. BMO still only listens on
  push-to-talk or the wake word. Chromium's sandbox is never disabled.
- A separate, persistent profile (`~/.config/bmo-kiosk`), with no restore bubble after a power
  cut and no stale profile lock.

The developer dashboard is not in the production build (it only exists under `make dev` on the
development computer), and `/api/dev/*` is off in production. On the Pi, use `make diag` or
`GET /api/device/diagnostics`; the dashboard's _Aparelho (Raspberry Pi)_ section shows the
same checks for whichever backend it talks to.

### 4a. The Freenove 5" display (FNK0078)

Freenove's tutorial for the Pi 5 is assembly only: four standoffs, the DSI ribbon (mind the pin
side), screws, power on, "the screen will display". No `dtoverlay`, no driver
(docs.freenove.com, FNK0078, "Tutorial 5 inch && 7 inch").

- **If it stays black** (not in Freenove's docs, a guess to try): these 800 × 480 DSI panels
  usually speak the original 7" Touch Display's protocol, so add `dtoverlay=vc4-kms-dsi-7inch`
  to `/boot/firmware/config.txt`, with `,dsi0` if the ribbon is in the Pi 5's port 0. Note
  what worked here.
- **Backlight**: `/sys/class/backlight/rpi_backlight/brightness`, 0 to 255, root only by default.
  The udev rule in [rest-mode.md](rest-mode.md) lets BMO dim it while resting; without it BMO
  dims only the image. The side button also steps the brightness by 10%.
- **Touch**: capacitive; Chromium takes a tap as a click (tapping BMO's face makes him dodge it).
  Freenove's rotation and touch calibration steps are for X11 (`40-libinput.conf`) and the
  legacy stack (`display_lcd_rotate`); the kiosk runs on labwc (Wayland), so mount the screen in
  landscape and leave them alone.

## 5. Audio and camera

**USB audio.** Plug the microphone and the speaker in and run `./scripts/pi/audio.sh`: it makes
the first USB output PipeWire's default speaker and the first USB input its default microphone,
sets the volumes, plays a tone and records 3 seconds to play back. Chromium follows PipeWire's
defaults; WirePlumber remembers them. `./scripts/pi/audio.sh --list` only shows the devices.

With two separate devices (the mini USB microphone and the HK5002 speaker), check first:

- `aplay -l` must list the **speaker** as a card. If it does not, the HK5002 only takes power
  from USB and plays through a 3.5 mm plug: it then needs a USB sound adapter, because the Pi 5
  has no analog jack.
- `arecord -l` must list the **microphone**.
- If the microphone also shows up as an output (some have a headphone jack), `audio.sh` may pick
  it as the speaker: compare `--list` with the test tone, and set the right one with
  `wpctl set-default <id>`.

**Volume from the screen.** ▶ → **Volume** (◀ ▶ in steps of 10%, A plays a test "bi-bip") sets
PipeWire's default output with `wpctl` (`backend/app/device/volume.py`, `/api/volume`,
`screen_only`): the whole system's volume, so BMO's voice, the game, the music and Spotify all
follow it. Never above 100% (`-l 1.0`); 0% also mutes, any other value unmutes. Outside device
mode the volume is **simulated** (a development computer is never touched); a Pi run with
`make dev` needs `BMO_VOLUME_ADAPTER=wpctl` in `.env` for the real speaker.

**Camera module.** With `BMO_CAMERA_SOURCE=picamera2` the backend takes the photo itself
(`backend/app/hardware/picamera.py`): the screen shows the same countdown and the "Câmera
ligada" light (there is no live preview), then the backend opens the camera, takes one 4:3
JPEG (`BMO_CAMERA_MAX_SIZE`, 768 px by default) and closes it. Never video, never saved, same
rules as §4f of [assistant.md](assistant.md). "BMO, tira uma foto" uses the module too: the screen says
"Sorria!", the photo goes to the album (no thumbnail from the screen; the gallery shows the photo
itself). A USB webcam instead: keep
`BMO_CAMERA_SOURCE=screen` (the browser's camera, with preview).

## 6. Diagnostics

`make diag` on the Pi, `GET /api/device/diagnostics` (also in production), or the
_Aparelho (Raspberry Pi)_ section of the dashboard (`make dev`). Read-only, a few seconds, nothing sent
anywhere:

| Check                       | Looks at                                                                                       |
| --------------------------- | ---------------------------------------------------------------------------------------------- |
| Placa, Sistema              | `/proc/device-tree/model`, RAM, OS, Python                                                     |
| Alimentação                 | `vcgencmd get_throttled`: under-voltage and throttling, now or since boot                      |
| Temperatura, Memória, Disco | thermal zone, `MemAvailable`, free space                                                       |
| Relógio                     | NTP sync and time zone (BMO tells the time)                                                    |
| Rede                        | default route                                                                                  |
| Botões (GPIO)               | adapter, gpiozero, pin map, start errors                                                       |
| Câmera                      | Picamera2 and `rpicam-hello --list-cameras`                                                    |
| Alto-falante, Microfone     | `aplay -l` / `arecord -l`, a USB card, PipeWire's defaults                                     |
| Tela, Tela compilada        | screens connected over the WebSocket, `frontend/dist`                                          |
| Inicialização               | the `bmo-backend` user service and linger                                                      |
| Voz local                   | whisper.cpp and Piper binaries and models                                                      |
| Virtualenv                  | same Python as the system, system packages visible                                             |
| Silero + wake word          | the screen's models in `frontend/dist/models/wakeword`                                         |
| Spotify na tela             | the kiosk's Widevine and whether the screen's Spotify player is ready (never the account)      |
| Vídeos (YouTube)            | whether `YOUTUBE_API_KEY` is set and how the last search went (never the key nor the words)    |
| Conta do YouTube            | whether the login client is set and her account is connected, or was lost (never a token)      |
| Foco de áudio               | what audio focus is doing to Spotify right now                                                 |
| Wi-Fi                       | NetworkManager, the Wi-Fi interface, internet connectivity (no names)                          |
| Desligar pela tela          | logind's `CanPowerOff` for BMO's user (the polkit rule), and a shutdown under way or failed    |
| Aventuras                   | each slot readable and its save version; whether the assistant knows the progress (no content) |
| Backups                     | backups found, USB drives mounted, one under way (no file names)                               |
| Descanso                    | when BMO rests by himself; real backlight control or image-only dimming                        |

The GPIO check says plainly when the **simulated** adapter is in use (and why: not
configured, or the real one failed to start), and when `/dev/gpiochip*` exists but this user
may not open it (the `gpio` group). Pin maps with a repeated button or a GPIO used twice are
refused at start.

## 7. Physical checklist (Raspberry Pi 5)

**Nothing here is validated by the automated tests.** They use fakes for GPIO, nmcli,
systemd, logind, sysfs, USB drives and Spotify's player; passing them says nothing about the
real device. Run this list on the Pi, in order, after `./scripts/pi/install.sh` (and
`--admin` once), and note the result and date of each line. Copy the table into the PR or an
issue; anything not run stays **pending**.

Before starting: official 27 W supply, active cooler, the Freenove 800 × 480 display, the
USB microphone and the HK5002 speaker, a USB drive formatted FAT32 or exFAT, a
phone with Spotify, a phone hotspot (for Wi-Fi tests). Keep a terminal over SSH open:
`./scripts/pi/bmo.sh logs -f`.

| #   | What                           | How                                                                                                                                                                                                                                                                                                                                                      | Passes when                                                                                                                                                                                                                                                                             | Result |
| --- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | Install and update             | `./scripts/pi/install.sh`, then again; then `./scripts/pi/install.sh --update`                                                                                                                                                                                                                                                                           | SUMMARY without ✘ both times; `--update` never asks for sudo; `data/` intact; `make diag` shows the new build                                                                                                                                                                           | ☐      |
| 2   | Diagnostics                    | `make diag`                                                                                                                                                                                                                                                                                                                                              | no ✘; power without under-voltage; "Descanso" says real brightness or image-only                                                                                                                                                                                                        | ☐      |
| 3   | Automatic start                | `sudo reboot`; time from power to BMO's face                                                                                                                                                                                                                                                                                                             | the kiosk opens by itself, no desktop visible, no keyboard needed; note the seconds                                                                                                                                                                                                     | ☐      |
| 4   | Kiosk                          | try to leave the kiosk with the buttons; leave it idle 1 h                                                                                                                                                                                                                                                                                               | no browser bars, no cursor, no screen blanking by the desktop; still responsive                                                                                                                                                                                                         | ☐      |
| 5   | GPIO navigation                | every screen with the buttons only: face, music (▲), gallery (▼), settings (▶: Wi-Fi, Volume, Meus dados, Descanso, Energia), the RPG (SELECT), its menus, minigames                                                                                                                                                                                     | every screen reachable and leavable; no stuck state; `gpioinfo` shows no `bmo` consumer after stopping the app                                                                                                                                                                          | ☐      |
| 6   | Legibility at 800 × 480        | read every settings screen, the keyboard, the RPG dialogue, the Catedex, BMO Transit's map at arm's length                                                                                                                                                                                                                                               | no cut or overlapping text; the selection is always visible                                                                                                                                                                                                                             | ☐      |
| 7   | Microphone and speaker         | hold red and say "Oi, BMO"; tap red and stay silent                                                                                                                                                                                                                                                                                                      | BMO answers aloud, audibly; the silent tap sends nothing                                                                                                                                                                                                                                | ☐      |
| 8   | Wake word                      | turn it on in the voice settings; "Hey BMO" (or the stand-in) from 1 m and 3 m, with the TV on                                                                                                                                                                                                                                                           | it wakes reliably; note false wakes in 30 min of conversation nearby                                                                                                                                                                                                                    | ☐      |
| 9   | Speech with music              | play a song on BMO (Spotify), then talk to BMO                                                                                                                                                                                                                                                                                                           | the music ducks, the question is understood, the music comes back                                                                                                                                                                                                                       | ☐      |
| 10  | Spotify Connect                | the phone lists **BMO**; play; "modo música"; ◀ ▶ ▲ ▼ A; rhythm minigame; pause by hand then talk; reboot                                                                                                                                                                                                                                                | as docs/music-mode.md and docs/audio-focus.md: paused by hand stays paused; the receiver returns after reboot                                                                                                                                                                           | ☐      |
| 11  | Wi-Fi                          | ▶ → Wi-Fi: list, wrong password, right password, hidden network, forget, disconnect, a profile renamed in `nmcli`, unplug the router during a connection                                                                                                                                                                                                 | the previous network comes back after a failure; no leftover profile; the password never in `journalctl` or `ps`                                                                                                                                                                        | ☐      |
| 12  | Shutdown and reboot            | ▶ → Energia: Ainda não, Boa noite BMO, Reiniciar; leave the dialog 60 s; "desliga o BMO" by voice                                                                                                                                                                                                                                                        | only a confirmed choice acts; the expired dialog asks again; after power returns save, photos, Spotify, networks intact                                                                                                                                                                 | ☐      |
| 13  | Rest and wake                  | ▶ → Descanso → Descansar agora; "BMO, vai descansar"; set 5 min and wait; wake with each button, a tap, "Hey BMO"; rest while music plays                                                                                                                                                                                                                | the screen dims (backlight or image); the first button only wakes; the music never stops and its screen returns                                                                                                                                                                         | ☐      |
| 14  | Backup and restore             | ▶ → Meus dados: backup to the card and to the USB drive; unplug the drive during a backup and during a restore's check; restore onto a fresh install; reload the screen (F5) during a backup and a restore; ▶ → Energia during a backup; pull the power during the safety copy, the extraction and the swap of a restore; time a restore of a full album | no half file on the drive; the restore brings adventures, photos, memories, preferences; after a reload "Meus dados" shows it running, then its result; the shutdown waits for the backup; after each power cut the data is entirely the old or entirely the restored one (never mixed) | ☐      |
| 15  | Full campaign without keyboard | play the RPG from a new adventure to the end with the buttons only (several sessions)                                                                                                                                                                                                                                                                    | no step needs a keyboard or touch; saves survive each session                                                                                                                                                                                                                           | ☐      |
| 16  | BMO Transit performance        | a network with 6+ lines and trains; ride with Babi; open the map                                                                                                                                                                                                                                                                                         | FPS stays ≥ 30 on the map and in journeys (`resources.fps` in `GET /api/dev/ai/status`, with `BMO_ENV=development` for this test)                                                                                                                                                       | ☐      |
| 17  | Temperature                    | `watch -n 10 vcgencmd measure_temp` during 20 min of RPG + 20 min of music                                                                                                                                                                                                                                                                               | below 75 °C, no throttling in `vcgencmd get_throttled`                                                                                                                                                                                                                                  | ☐      |
| 18  | CPU                            | `top -b -d 5 -n 60 \| grep -E "python\|chromium"` in the same session                                                                                                                                                                                                                                                                                    | note the averages; nothing pinned at 100 % at rest                                                                                                                                                                                                                                      | ☐      |
| 19  | Memory                         | `free -m` at boot, after 1 h, after 8 h                                                                                                                                                                                                                                                                                                                  | no steady growth (leak); note the numbers                                                                                                                                                                                                                                               | ☐      |
| 20  | Long run                       | leave BMO on 24 h: rest by himself, music for an hour, a few conversations                                                                                                                                                                                                                                                                               | still responsive; `journalctl` without repeated errors; temperature and memory as above                                                                                                                                                                                                 | ☐      |
| 21  | Recovery after reboot          | pull the power during: a save, a photo delete, a Wi-Fi connection, a backup, a restore                                                                                                                                                                                                                                                                   | after boot the kiosk returns, the save is the last good one, the album consistent, the network as before                                                                                                                                                                                | ☐      |
| 22  | Voice pipeline timing          | `PIPER_MODEL` set, the `voice` extra installed (SUMMARY ✔); ask a long question by voice; `GET /api/speech/config` → `bmoVoice`                                                                                                                                                                                                                          | note `X-Synthesis-Ms`, `X-Voice-Effect-Ms` and the pause between sentences; `failures` stays 0; with `BMO_VOICE_FRAME_MS=10` too                                                                                                                                                        | ☐      |
| 23  | Voice failures                 | while BMO answers: `systemctl --user restart bmo-backend`; then unplug the USB speaker mid-sentence                                                                                                                                                                                                                                                      | BMO never stays "talking": the rest of the answer comes as text, the wake word comes back; the screen reconnects alone                                                                                                                                                                  | ☐      |
| 24  | Online → offline → online      | unplug the router (or switch the hotspot off) for 2 min; ask "que horas são?", "que dia é hoje?", a conversation question; plug back in                                                                                                                                                                                                                  | the face shows offline within ~20 s; time and date answered locally; a conversation goes to Ollama (if on) or BMO says it is offline; online again without restart                                                                                                                      | ☐      |
| 25  | Spotify connection hiccup      | music on BMO; ask something long; during the answer switch the router's internet off for 10 s                                                                                                                                                                                                                                                            | after the answer and once Spotify is back, the volume returns to where it was (not stuck at 30 %)                                                                                                                                                                                       | ☐      |
| 26  | BMO never hears himself        | wake word on, music on, TV off; ask for a long answer; then 10 min of music with BMO idle                                                                                                                                                                                                                                                                | BMO's own voice never wakes him nor becomes a request; note false wakes from the music                                                                                                                                                                                                  | ☐      |
| 27  | Local load together            | RPG open + Spotify + wake word on; then Ollama answering + Whisper transcribing (offline); `top` and `vcgencmd measure_temp` meanwhile                                                                                                                                                                                                                   | the game stays ≥ 30 FPS; Ollama waits while the game runs (by design); note CPU %, RAM and °C                                                                                                                                                                                           | ☐      |
| 28  | Spotify on the screen          | connect again by QR code (the new permissions); wait for `make diag` → Spotify na tela ✔; "BMO, toca Os Mutantes"; then ask something; then open the rhythm minigame                                                                                                                                                                                     | the song comes out of BMO's speaker and shows in the music mode; it gets quieter while BMO talks and pauses during the rhythm song, then comes back                                                                                                                                     | ☐      |
| 29  | Video mode (YouTube)           | `YOUTUBE_API_KEY` in `.env`, `make diag` → Vídeos ✔; Spotify playing; "BMO, mostra o clipe de Os Mutantes"; ask something mid-video; ▶; ▲ ▼; B; ◀ on the face → Buscar vídeo, type by buttons and touch, OK, pick one; then 10 min of video with `vcgencmd measure_temp`                                                                                 | Spotify pauses and stays paused; the video fills the screen with sound, nothing over it; talking pauses it and shows the face, then it goes on; ▶ next video; B stops it (menu); typed search plays the one picked; ≤ 60 °C, no throttling                                              | ☐      |
| 30  | YouTube account                | `YOUTUBE_CLIENT_ID` and `YOUTUBE_CLIENT_SECRET` in `.env`; ◀ → Conectar o YouTube, scan the QR code with her phone, type the code, allow; Minhas playlists → one → a video; B, B; Vídeos curtidos; Inscrições → a channel; `scripts/pi/bmo.sh restart`, ◀ again; then Desconectar o YouTube                                                              | the QR code opens google.com/device; once allowed, the menu shows her lists within a few seconds; each list plays from the one picked; B goes back one screen; still connected after the restart; disconnected: only Buscar vídeo and Conectar o YouTube                                | ☐      |

Write down the Pi model and RAM, the OS release, the display model, and the measured numbers
(seconds, °C, %, MB, FPS) next to each result: they are the baseline for later changes.

### Backlight (item 13)

On the official Touch Display, `/sys/class/backlight/*/brightness` exists but only root may
write it. Without the optional udev rule in docs/rest-mode.md, BMO dims only the image and
says so in the settings; with it, the diagnostics say "brilho real". HDMI screens usually
have no backlight control at all.

## 8. Open points

- **Not run on a Pi yet.** Expect small fixes: package names on the chosen OS release, the
  labwc autostart path, the `wpctl status` format in `audio.sh`, the camera's colour or focus.
- **Portable power** is not chosen yet (§1a). With the X1203, BMO could read the battery level
  and the "charger unplugged" signal (GPIO6 on the X1200 family; free, the buttons use other
  pins) to show the battery and shut down safely when it runs low. Not written until the choice.
- **Raspberry Pi OS Lite** (no desktop) would save RAM, with `cage` or `labwc` started by a
  systemd unit; the desktop image was chosen because it brings autologin and PipeWire.
- **Shutdown** is in the settings (▶ → Energia), not on a held button: the triangle's hold is
  already START (sleep).
- **Read-only root / SD wear**: not configured; saves use atomic writes with backups.
