# BMO on the Raspberry Pi (milestone 6)

How to turn a Raspberry Pi 5 into BMO: parts, wiring, installation, and what to check.

**Status (2026-12-28):** BMO runs in production on the Raspberry Pi 5 since 2026-12-28 (systemd
service and Chromium kiosk: [production.md](production.md)). The screen, voice, Spotify,
YouTube, Wi-Fi, volume, rest and shutdown run there. Still **pending physical validation**: the
buttons (the GPIO adapter is implemented and opens its pins on the Pi, but none is wired yet:
§2b), the camera module (implemented; not bought yet), portable power and the case (§1). The
automated tests use fakes for gpiozero, Picamera2 and the system commands: they never count as
a test on the device. What was checked on the Pi, and what is left, is in §7; the overall
state is in [release-readiness.md](release-readiness.md).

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
the same rule as the keyboard on the screen (`TRIANGLE_HOLD_MS` in
`frontend/src/services/input.ts`; a test keeps them equal). Each button reports press and
release; any number can be held at once; the triangle's hold timer belongs to its own press
and is cancelled when the adapter stops. If the connection to the screen drops, the screen
lets go of every button held through it. If GPIO cannot start (wrong pin, no gpiozero, no
permission, not a Pi), the backend logs why and falls back to the simulated buttons so the
screen still works. That fallback is never silent: `/api/health` (`hardwareActive: "mock"`
and a warning with the reason), `bmo.sh status` (botões físicos: SIMULADOS) and the
diagnostics (§6) all say so.

### 2b. Bringing up the buttons, one at a time

Nothing here is done yet (2026-12-28): today the Pi runs `BMO_HARDWARE=gpio` with no button
connected, and its seven lines are open with the pull-up (an idle pin reads high, nothing is
pressed). Wire and check one button at a time, so a wrong wire never hides among seven.
`bmo.sh buttons` watches the running service: it never opens a GPIO line, so it can run while
BMO does.

1. **Power off and unplug.** ▶ → Energia → Boa noite BMO (or `sudo poweroff`); wait for the
   green LED to stop; unplug the USB-C cable. Never wire a powered Pi.
2. **One button on the breadboard.** Start with the red one.
3. **Between its GPIO and GND:** one leg to the GPIO of the table above (red: GPIO24, physical
   pin 18), the other to a GND pin (pin 20). No resistor, never 3.3 V or 5 V.
4. **Power on.** BMO's face comes up by itself.
5. **Check the adapter** (SSH, or the kiosk off): `scripts/pi/bmo.sh status` must say
   `botões físicos: GPIO real`. "SIMULADOS" means the GPIO did not open: `scripts/pi/bmo.sh diag`
   says why (the `gpio` group, `BMO_GPIO_PINS`), fix it, `scripts/pi/bmo.sh restart`.
6. **Press and release:** `scripts/pi/bmo.sh buttons 60`, then press the button a few times,
   short and long. Each press shows one `apertou` and one `soltou` on the right pin, followed by
   what BMO got (red: A). Passes when every press gives exactly one pair (no repeats: the
   debounce is 30 ms), nothing appears without a press, and the list printed at the start shows
   the button `solto` when untouched. A button already `APERTADO` untouched: a wire on GND or
   the wrong pin. With BMO stopped, `scripts/pi/bmo.sh buttons` falls back to `pinctrl get`
   (levels only, also read-only).
7. **The others, one by one,** repeating 1–6: green (GPIO25, pin 22: B), the D-pad (up 17/pin
   11, down 27/13, left 22/15, right 23/16), the triangle (GPIO5, pin 29): a short tap must give
   `SELECT`, holding it about 0.6 s `START` while still held, then its release. The summary at the
   end of `bmo.sh buttons` lists what was seen and what is missing.
8. **Every control in the kiosk:** with all seven wired, §7 row 5 (every screen reachable and
   leavable with the buttons alone), red held to talk on the face, B cancelling, the triangle's
   tap and hold.
9. **Full gameplay:** §7 row 15 (an adventure played with the buttons only, several sessions)
   and a minigame or two. Only then is the button integration done: note it in §7 (H-16) and in
   [release-readiness.md](release-readiness.md).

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

### 3a. Optional: offline voice (whisper.cpp and Ollama)

Without internet BMO hears with whisper.cpp and answers with a local model through Ollama
([assistant.md](assistant.md) §3b–3d). `install.sh` installs neither. On this Pi
(2026-12-28):

- **whisper.cpp** is built in `~/.local/whisper/src` (`build/bin/whisper-cli`, model
  `models/ggml-base.bin`), named in `.env` by `WHISPER_CPP_BIN` and `WHISPER_CPP_MODEL`, with
  `BMO_STT_PROVIDER=whisper_cpp`; `bmo.sh diag` shows "Voz local ✔".
- **Ollama** (0.40.26) runs for the user, without sudo, on the CPU only. The download is
  1.8 GB (2.6 GB unpacked), but 2.5 GB of it are CUDA libraries for NVIDIA boards; what the Pi
  needs is 75 MB:

  ```bash
  mkdir -p ~/.cache/ollama-dl ~/.local/ollama ~/.local/bin ~/.config/systemd/user
  cd ~/.cache/ollama-dl
  curl -fL -o ollama-linux-arm64.tar.zst https://ollama.com/download/ollama-linux-arm64.tar.zst
  zstd -dc ollama-linux-arm64.tar.zst | tar -x -C ~/.local/ollama --exclude='lib/ollama/cuda_*'
  ln -sfn ~/.local/ollama/bin/ollama ~/.local/bin/ollama
  cd ~ && rm -r ~/.cache/ollama-dl
  ```

  The user service `~/.config/systemd/user/ollama.service` keeps it on this machine only, one
  model and one request at a time, without Ollama's cloud features, and below the screen and
  the backend when the CPU is busy:

  ```ini
  [Unit]
  Description=Ollama: BMO's local model, used without internet (localhost only)
  After=network.target

  [Service]
  ExecStart=%h/.local/ollama/bin/ollama serve
  Environment=OLLAMA_HOST=127.0.0.1:11434
  Environment=OLLAMA_NUM_PARALLEL=1
  Environment=OLLAMA_MAX_LOADED_MODELS=1
  Environment=OLLAMA_NO_CLOUD=1
  # The screen and the backend come first when the CPU is busy.
  Nice=10
  Restart=on-failure
  RestartSec=5

  [Install]
  WantedBy=default.target
  ```

  Then `systemctl --user daemon-reload && systemctl --user enable --now ollama`. With linger
  (`install.sh --admin`) it starts at boot like `bmo-backend` (not yet seen after a reboot).

- **The model** is `OLLAMA_MODEL` (`qwen2.5:1.5b`, ~1 GB in `~/.ollama/models`): normally
  `ollama pull qwen2.5:1.5b`. On this home network IPv6 is announced but nothing answers over
  it (2026-12-28: Groq, Google and Ollama's registry), and `ollama pull` stalls trying it
  (connections stuck in `SYN-SENT`); programs that fall back to IPv4 (curl, Chromium, the
  backend) are not affected. The model was fetched over IPv4 with curl instead: the manifest
  from `https://registry.ollama.ai/v2/library/qwen2.5/manifests/1.5b` (header
  `Accept: application/vnd.docker.distribution.manifest.v2+json`) into
  `~/.ollama/models/manifests/registry.ollama.ai/library/qwen2.5/1.5b`, and each digest it
  lists from `…/v2/library/qwen2.5/blobs/sha256:<hash>` into
  `~/.ollama/models/blobs/sha256-<hash>`, each checked with `sha256sum`. `ollama list` then
  shows the model.
- **`.env`**: `OLLAMA_ENABLED=true` (already there). The backend finds Ollama by itself within
  30 s: `curl -s http://127.0.0.1:8000/api/assistant/providers` then lists `ollama` with
  `"usable": true` (`bmo.sh diag` does not show it).
- **Removing it**: `systemctl --user disable --now ollama`, then
  `rm -rf ~/.local/ollama ~/.local/bin/ollama ~/.ollama ~/.config/systemd/user/ollama.service`,
  `OLLAMA_ENABLED=false` in `.env`, and `bmo.sh restart`.

**Measured on this Pi** (2026-12-28, 20:32–20:44, the face on screen and Spotify playing in the
kiosk throughout; questions sent straight to Ollama with BMO's compact prompt, 478 tokens;
Ollama's defaults, 4 threads):

| Situation                                        | CPU temperature               | Also                                                                                                       |
| ------------------------------------------------ | ----------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Without Ollama (3 min)                           | 54.8 °C mean                  | CPU 14 %; 6.9 GB of RAM available                                                                          |
| Ollama running, no model loaded (2 min)          | 53.5 °C mean                  | Ollama: 50 MB of RAM, 0 % CPU                                                                              |
| 8 questions, a few seconds apart                 | 63.1 °C mean, 67.2 °C max     | CPU 80 %; fan up to 4900 rpm                                                                               |
| 5 min of questions back to back (58; worst case) | 68.6 °C mean, **72.2 °C max** | CPU 97 %; fan near its maximum (6950 rpm); 2400 MHz throughout; the model takes ~1.4 GB (5.5 GB available) |
| 2.5 min later                                    | back to ~55 °C                | the model leaves memory 60 s after the last answer (`OLLAMA_KEEP_ALIVE`)                                   |

- In every phase: no throttling (`get_throttled` 0x0), no swap, no PipeWire error (the music
  never broke up), the screen kept its share of the CPU (Chromium ~30 % of a core, as without
  Ollama) and the backend's `/api/health` answered in ~30 ms on average (67 ms at most during
  the 5 minutes).
- **Time to the first word** of an answer: ~0.4 s while the model is loaded (questions less
  than 60 s apart; the first sentence ~2 s, median); **~12 s** when it has to be loaded from the
  page cache (3 s) and the prompt read again (9 s); **~21 s** when it is read from the SD card
  (after a boot: 12.4 s to load). Then **8–9 tokens/s**: the longest answers (160 tokens,
  `LOCAL_MAX_TOKENS`) take ~21 s.
- whisper.cpp (`ggml-base`, 4 threads) transcribed a 3 s phrase in 4.7 s; Piper says a short
  sentence in 1.3 s (0.37 s of it BMO's voice effect). Adding these up (not measured end to
  end), BMO would start talking ~8 s after a phrase when the model is loaded, ~18 s when it is
  not, ~28 s for the first question after a boot.
- `OLLAMA_NUM_THREAD=3`: 9.1 tokens/s against 8.4 over 8 questions, but the screen and the
  backend were slower during that run (Chromium 46 % of a core, health 61 ms on average; not
  explained). Left at 0 (Ollama uses 4).
- The answers are short and in Portuguese, but often wrong or odd, and one drifted into
  Chinese mid-sentence: a 1.5B model ([assistant.md](assistant.md) §3b).
- The orchestrator's limit for a whole answer, `BMO_AI_TIMEOUT_S` (20 s), was too short for the
  first answer after a boot and for the longest ones ("a resposta está demorando demais").
  Since 2026-12-28 an answer the local model gives first may take `OLLAMA_TIMEOUT_S` (90 s); the
  cloud keeps 20 s.

## 4. The screen (kiosk)

`deploy/pi/kiosk.sh` opens Chromium full screen at `http://127.0.0.1:8000/?kiosk` once
`/api/health` answers. If the backend is late (more than 3 s), it shows a local waiting page
(`deploy/pi/kiosk-start.html`), which keeps trying and opens BMO by itself. It reopens Chromium
if it closes, and has a watchdog for a screen that never connects. labwc hides the pointer when
the kiosk window opens (a window rule `install.sh` adds to `~/.config/labwc/rc.xml`). Behind it,
the desktop shows BMO's face (`deploy/pi/wallpaper.png`) and no icons. One loop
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

| Check                       | Looks at                                                                                        |
| --------------------------- | ----------------------------------------------------------------------------------------------- |
| Placa, Sistema              | `/proc/device-tree/model`, RAM, OS, Python                                                      |
| Alimentação                 | `vcgencmd get_throttled`: under-voltage and throttling, now or since boot                       |
| Temperatura, Memória, Disco | thermal zone, `MemAvailable`, free space                                                        |
| Relógio                     | NTP sync and time zone (BMO tells the time)                                                     |
| Rede                        | default route                                                                                   |
| Botões (GPIO)               | the adapter really running (asked to the backend), gpiozero, pin library, pin map, start errors |
| Câmera                      | Picamera2 and `rpicam-hello --list-cameras`                                                     |
| Alto-falante, Microfone     | `aplay -l` / `arecord -l`, a USB card, PipeWire's defaults                                      |
| Tela, Tela compilada        | screens connected over the WebSocket, `frontend/dist`                                           |
| Inicialização               | the `bmo-backend` user service and linger                                                       |
| Voz local                   | whisper.cpp and Piper binaries and models                                                       |
| Virtualenv                  | same Python as the system, system packages visible                                              |
| Silero + wake word          | the screen's models in `frontend/dist/models/wakeword`                                          |
| Spotify na tela             | the kiosk's Widevine and whether the screen's Spotify player is ready (never the account)       |
| Vídeos (YouTube)            | whether `YOUTUBE_API_KEY` is set and how the last search went (never the key nor the words)     |
| Conta do YouTube            | whether the login client is set and her account is connected, or was lost (never a token)       |
| Foco de áudio               | what audio focus is doing to Spotify right now                                                  |
| Wi-Fi                       | NetworkManager, the Wi-Fi interface, internet connectivity (no names)                           |
| Desligar pela tela          | logind's `CanPowerOff` for BMO's user (the polkit rule), and a shutdown under way or failed     |
| Aventuras                   | each slot readable and its save version; whether the assistant knows the progress (no content)  |
| Backups                     | backups found, USB drives mounted, one under way (no file names)                                |
| Descanso                    | when BMO rests by himself; real backlight control or image-only dimming                         |

The GPIO check says plainly when the **simulated** adapter is in use (and why: not
configured, or the real one failed to start), and when `/dev/gpiochip*` exists but this user
may not open it (the `gpio` group). "hardware real (LGPIOFactory)" comes only from the running
backend; with BMO stopped the check says it cannot know whether the pins would open. Pin maps
with a repeated button or a GPIO used twice are refused at start.

**Button by button:** `scripts/pi/bmo.sh buttons [seconds]` (§2b) reads
`GET /api/device/buttons`: the adapter in use and why, the pin library, each button's pin and
whether it is held now, and the last presses (the pin's edges and what BMO got: A, B, SELECT,
START, the directions). Button names and times only. With BMO stopped it reads `pinctrl get`
instead. Neither opens a GPIO line, so neither competes with the service.

## 7. Physical checklist (Raspberry Pi 5)

**Nothing here is validated by the automated tests.** They use fakes for GPIO, nmcli,
systemd, logind, sysfs, USB drives and Spotify's player; passing them says nothing about the
real device. Each check is run on the Pi by a person, and its result and date are written here
(and in the PR that records them). A result someone reported is written as theirs; anything not
run stays **pending**. Never mark a check passed from a test with fakes or from an inference.

Legend: ✔ passed · ◐ partly run · ☐ pending. §7a is the consolidated list of what is still to
validate before delivery (the IDs used by [release-readiness.md](release-readiness.md)); §7b is
the full device checklist, with what was run so far; production-specific checks (P1–P13) are in
[production.md §11](production.md#11-hardware-checklist-for-production-on-the-pi).

Before a session: official 27 W supply (or the chosen portable power), active cooler, the
Freenove 800 × 480 display, the USB microphone and the HK5002 speaker, a USB drive formatted
FAT32 or exFAT, a phone with Spotify, a phone hotspot (for Wi-Fi tests). Keep a terminal over SSH
open: `./scripts/pi/bmo.sh logs -f`. Commands below run on the Pi, from `~/be-more-agent`.

### 7a. Pending validation (H-01…H-21)

#### H-01. Cold start after a safe shutdown ◐

- **Before:** BMO healthy (`scripts/pi/bmo.sh status`); a stopwatch.
- **Procedure:** ▶ → Energia → Boa noite BMO; wait until the Pi's green LED stops; switch the
  power off for 30 s; switch it on; time until BMO's face.
- **Commands:** `scripts/pi/bmo.sh status`; `systemd-analyze`; `scripts/pi/bmo.sh logs kiosk | head -20`.
- **Expected:** the kiosk opens by itself with BMO's face; no desktop, no Chromium dialog.
- **Passes when:** the face is up ≤ 45 s after power-on; `bmo.sh status`: service active, health
  ok, no warning; `bmo.sh diag` without ✘.
- **Observed:** not timed yet. On 2026-12-28 an orderly shutdown at 16:02 was followed by a boot
  at 17:16:53, with the screen connected 17.6 s after the kernel started (production.md §6, §11
  P2); how it was switched off and on was not recorded.
- **Date:** —

#### H-02. Start without internet ☐

- **Before:** H-01 passed; a router (or hotspot) whose internet can be cut.
- **Procedure:** cut the internet (or switch the Wi-Fi network off); power-cycle BMO; use the
  face, open the adventure and play 2 min, open the album, hold red and ask "que horas são?",
  then "me conta uma curiosidade sobre o espaço" and, within a minute, one more question.
- **Commands:** `scripts/pi/bmo.sh status`; `scripts/pi/bmo.sh diag` (Rede, Wi-Fi, Voz local).
- **Expected:** the face comes up and shows it is offline; the game, its saves and the album
  work; the voice answers locally (whisper.cpp and Ollama, §3a).
- **Passes when:** face ≤ 60 s; the game saves and loads; no answer stays "pensando" more than
  30 s (the first one from the local model after the boot takes ~25 s: it is read from the SD
  card, §3a; the next one a few seconds); never "a resposta está demorando demais"; no backend
  restart in `bmo.sh logs`.
- **Observed:** —
- **Date:** —

#### H-03. Repeated Chromium crashes ☐

- **Before:** the kiosk running; SSH.
- **Procedure:** five times, 5 s apart: `pkill -f 'user-data-dir=.*bmo-kiosk'`; then wait 2 min.
- **Commands:** `scripts/pi/bmo.sh logs kiosk | tail -30`; `scripts/pi/bmo.sh status`.
- **Expected:** Chromium comes back each time, waiting longer while it keeps crashing (2 s up to
  30 s), then stays.
- **Passes when:** BMO's face is back ≤ 35 s after the last kill; the log shows the growing delays;
  `bmo.sh status`: one loop, Chromium open. (Killed once on 2026-12-28: back in 4 s, P5.)
- **Observed:** —
- **Date:** —

#### H-04. Backend down for a long time ☐

- **Procedure:** `scripts/pi/bmo.sh stop`; watch the screen for 3 min; `scripts/pi/bmo.sh start`.
- **Expected:** the waiting page ("Ligando…"); after 90 s "O BMO não conseguiu acordar", still
  trying; BMO opens by itself after the start.
- **Passes when:** the 90 s message appears; the face is back ≤ 15 s after `bmo.sh start`
  returns; no reload by hand. (35 s down on 2026-12-28: back 2 s after the start, P3.)
- **Observed:** —
- **Date:** —

#### H-05. Backend restart during music or video ☐

- **Before:** Spotify connected; `YOUTUBE_API_KEY` set.
- **Procedure:** "BMO, toca <a song>", then `scripts/pi/bmo.sh restart`; once back, "BMO, mostra
  um vídeo de <something>", then `scripts/pi/bmo.sh restart` again.
- **Commands:** `time scripts/pi/bmo.sh restart`; `scripts/pi/bmo.sh logs | tail -40`.
- **Expected:** the screen reconnects by itself; the media goes on or stops cleanly; the face and
  the buttons answer; the volume is not left lowered.
- **Passes when:** each restart returns ≤ 25 s; the screen is reconnected ≤ 15 s later; a new
  "BMO, toca …" works; no overlay (QR code, video, music) stuck on the screen.
- **Observed:** —
- **Date:** —

#### H-06. Maintenance mode survives a reboot ☐

- **Procedure:** `scripts/pi/bmo.sh maintenance on`; `sudo reboot`; look at the screen;
  `scripts/pi/bmo.sh maintenance off`.
- **Passes when:** "BMO em manutenção" right after the reboot (never the face); the face ≤ 10 s
  after `maintenance off`. (On/off without a reboot ✔ on 2026-12-28, P9.)
- **Observed:** —
- **Date:** —

#### H-07. Kiosk off survives a reboot ☐

- **Procedure:** `scripts/pi/bmo.sh kiosk off`; `sudo reboot`; `scripts/pi/bmo.sh kiosk on`.
- **Passes when:** the desktop after the reboot and `bmo.sh status` says Chromium fechado; BMO's
  face ≤ 15 s after `kiosk on`.
- **Observed:** —
- **Date:** —

#### H-08. No unexpected screen blanking ☐

- **Before:** Configurações → Descanso → never (BMO's own dimming off).
- **Procedure:** leave BMO idle 60 min, then 60 min with music.
- **Commands:** `scripts/pi/bmo.sh diag` (Kiosk: no `swayidle`).
- **Passes when:** the screen never blanks or dims in the two hours.
- **Observed:** —
- **Date:** —

#### H-09. Conversation with the AI through the kiosk ☐

- **Before:** `GROQ_API_KEY` (and `GEMINI_API_KEY`) in `.env`; internet; microphone and speaker.
- **Procedure:** hold red on the face, ask "Oi BMO, tudo bem?"; then four other questions, one of
  them "que horas são?"; then interrupt an answer with B.
- **Commands:** `scripts/pi/bmo.sh status` (no warning); `scripts/pi/bmo.sh logs | tail -40`.
- **Expected:** answers aloud in BMO's voice; B stops him.
- **Passes when:** 5/5 answered; each answer starts ≤ 5 s after releasing red; never the test
  reply "pensando nisso" (that is `BMO_LLM_PROVIDER=mock`); B stops the voice at once.
- **Observed:** 2026-12-28: she talked to BMO on the device and got its answer (the test reply)
  while the provider was still `mock`; after the switch to Groq the provider was checked from the code,
  not yet by voice in the kiosk.
- **Date:** —

#### H-10. Wake word during music and video ☐

- **Before:** Configurações → Hey BMO → Ligado.
- **Procedure:** with a song playing, "Hey BMO" 10 times from 1 m; the same during a video; then
  10 min of music without speaking.
- **Passes when:** ≥ 8 of 10 wakes in each case; the music ducks (or the video pauses) and comes
  back after the answer; at most one false wake in the 10 min.
- **Observed:** —
- **Date:** —

#### H-11. Spotify and YouTube in the kiosk ◐

- **Before:** Spotify paired by QR code; `YOUTUBE_API_KEY`, `YOUTUBE_CLIENT_ID/SECRET`.
- **Procedure:** "BMO, toca <a song>"; music mode ◀ ▶ A; "BMO, mostra o clipe de <a band>";
  ◀ on the face → Conectar o YouTube (if needed) → Minhas playlists → a list → a video;
  `scripts/pi/bmo.sh restart`, ◀ again; `sudo reboot`, ◀ again.
- **Commands:** `scripts/pi/bmo.sh diag` (Spotify na tela, Vídeos, Conta do YouTube).
- **Passes when:** the song comes from BMO's speaker; the video plays with sound and Spotify
  pauses; her lists appear ≤ 5 s; the YouTube account is still connected after the restart
  **and** after the reboot.
- **Observed:** 2026-12-28: Spotify plays on the Pi; she reported videos with sound, ◀ ▶, B back
  to the same row and touch picking the right row (§7b rows 28–30). After the 17:16:53 boot no
  YouTube login was saved on the Pi and no trace of it was found (cause unknown), so the
  login across a restart or reboot is **not validated**.
- **Date:** 2026-12-28 (partial)

#### H-12. Changing the Wi-Fi network ☐

- **Procedure:** ▶ → Wi-Fi: connect to a phone hotspot (password with the buttons and by touch);
  then back to the home network; then a wrong password.
- **Commands:** `scripts/pi/bmo.sh logs | grep -i senha` (must find nothing); `nmcli connection show`.
- **Passes when:** each connection ≤ 30 s; after the wrong password the previous network is back;
  no password in the logs; no leftover profile.
- **Observed:** —
- **Date:** —

#### H-13. Touchscreen without a mouse ☐

- **Before:** the mouse receiver unplugged; `sudo reboot`.
- **Procedure:** tap the face's controls, the settings rows, the keyboard, the album, the video
  list and the game.
- **Passes when:** no pointer anywhere; every tap acts once; no zoom, no swipe back, no long-press
  menu.
- **Observed:** —
- **Date:** —

#### H-14. Update and rollback keep the data ◐

- **Before:** note `sha256sum data/game/slots/*/save.json`, the album's photo count, two memories.
- **Procedure:** `git pull && scripts/pi/bmo.sh update`; `scripts/pi/bmo.sh rollback -y`;
  `git checkout main && scripts/pi/bmo.sh update`.
- **Passes when:** each step exits 0 and `bmo.sh status` is healthy; the rollback swaps
  `frontend/dist.prev` without Node or internet; the saves' hashes, the album and the memories are
  the same at the end.
- **Observed:** updates only, 2026-12-28: four `git pull` + `bmo.sh update` runs (the last to
  c0fae96 at 22:02, ~4 min), each exit 0 and healthy, data files still present (production.md §11
  P11). No rollback yet.
- **Date:** 2026-12-28 (partial)

#### H-15. Backup and restore ☐

- **Before:** a USB drive (FAT32 or exFAT).
- **Procedure:** ▶ → Meus dados → Criar backup → the drive; on a fresh install (or with `data/`
  moved aside, BMO stopped), Restaurar backup; then the fault cases of §7b row 14.
- **Passes when:** the ZIP is on the drive and checks; after the restore the adventures, photos,
  memories and preferences are back; `bmo.sh diag` (Backups) ok.
- **Observed:** — (no backup has been made on the Pi yet)
- **Date:** —

#### H-16. The seven physical buttons ☐

- **Before:** the procedure of §2b, one button at a time.
- **Commands:** `scripts/pi/bmo.sh status` (botões físicos: GPIO real); `scripts/pi/bmo.sh buttons`.
- **Passes when:** each of the seven gives exactly one press and one release per press, on its
  pin; the triangle's tap is SELECT and its hold (≥ 0.6 s) START; §7b row 5 (every screen with
  the buttons alone) and row 15 (a full adventure) pass.
- **Observed:** — (2026-12-28: the adapter opens its seven lines on the Pi, lgpio, pull-up;
  `bmo.sh buttons` on c0fae96 shows them all released, debounce 30 ms, triangle hold 600 ms; no
  button wired)
- **Date:** —

#### H-17. The camera module ☐ (module not bought)

- **Before:** the module connected with the Pi off; `scripts/pi/bmo.sh update` (it detects the
  camera and sets `BMO_CAMERA_SOURCE=picamera2`).
- **Commands:** `rpicam-hello --list-cameras`; `scripts/pi/bmo.sh diag` (Câmera).
- **Procedure:** "BMO, tira uma foto"; "BMO, o que você está vendo?".
- **Passes when:** Câmera ✔ in the diagnostics; the photo is in the album, upright, with true
  colours; the description matches what is in front of BMO.
- **Observed:** —
- **Date:** —

#### H-18. Temperature and power with every peripheral ☐

- **Before:** the final power source (supply or battery), screen, speaker, microphone, buttons and
  camera connected, inside the case if it exists.
- **Procedure:** 20 min of the adventure, 20 min of music, 10 min of video.
- **Commands:** `watch -n 10 'vcgencmd measure_temp; vcgencmd get_throttled'`.
- **Passes when:** always ≤ 75 °C; `throttled=0x0` at the end (no under-voltage or throttling
  since boot).
- **Observed:** — (2026-12-28 with the bench setup: `throttled=0x0` after the 17:16:53 boot)
- **Date:** —

#### H-19. Long-run stability ☐

- **Procedure:** 24 h on: resting by himself, an hour of music, a few conversations, a game
  session.
- **Commands:** `free -m` at 0, 1, 8 and 24 h; `systemctl --user show bmo-backend -p NRestarts`;
  `scripts/pi/bmo.sh logs | grep -ci error`.
- **Passes when:** still responsive at the end; available memory does not shrink by more than
  200 MB between 1 h and 24 h; `NRestarts=0`; no error repeating in the logs.
- **Observed:** —
- **Date:** —

#### H-20. Safe shutdown and power on ☐

- **Procedure:** ▶ → Energia: Ainda não, then Boa noite BMO; power on; "desliga o BMO" by voice,
  confirm; power on.
- **Passes when:** only a confirmed choice acts; the Pi is off ≤ 30 s after confirming; after
  each power-on the saves, photos, Spotify login and Wi-Fi networks are intact (§7b row 12).
- **Observed:** —
- **Date:** —

#### H-21. Security and transfer of ownership ☐

- **Procedure:** [production.md §8](production.md#8-security-handoff-transferring-the-device),
  8a to 8e, with her decisions.
- **Passes when:** each step done or consciously skipped, with the date; `bmo.sh diag` without
  warnings; SSH as decided (a password login is refused if keys only); `git fetch` works if
  updates stay; the old keys revoked at their providers.
- **Observed:** — (audit only, 2026-12-28: findings in production.md §8)
- **Date:** —

### 7b. Device checklist (rows 1–30)

The full list, run in order after `./scripts/pi/install.sh` (and `--admin` once). Results so far
are under the table.

| #   | What                           | How                                                                                                                                                                                                                                                                                                                                                      | Passes when                                                                                                                                                                                                                                                                             | Result |
| --- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | Install and update             | `./scripts/pi/install.sh`, then again; then `./scripts/pi/install.sh --update`                                                                                                                                                                                                                                                                           | SUMMARY without ✘ both times; `--update` never asks for sudo; `data/` intact; `make diag` shows the new build                                                                                                                                                                           | ◐      |
| 2   | Diagnostics                    | `make diag`                                                                                                                                                                                                                                                                                                                                              | no ✘; power without under-voltage; "Descanso" says real brightness or image-only                                                                                                                                                                                                        | ✔      |
| 3   | Automatic start                | `sudo reboot`; time from power to BMO's face                                                                                                                                                                                                                                                                                                             | the kiosk opens by itself, no desktop visible, no keyboard needed; note the seconds                                                                                                                                                                                                     | ◐      |
| 4   | Kiosk                          | try to leave the kiosk with the buttons; leave it idle 1 h                                                                                                                                                                                                                                                                                               | no browser bars, no cursor, no screen blanking by the desktop; still responsive                                                                                                                                                                                                         | ◐      |
| 5   | GPIO navigation                | every screen with the buttons only: face, music (▲), gallery (▼), settings (▶: Wi-Fi, Volume, Meus dados, Descanso, Energia), the RPG (SELECT), its menus, minigames                                                                                                                                                                                     | every screen reachable and leavable; no stuck state; with BMO running `gpioinfo` shows the seven lines used (consumer `lg`), after `bmo.sh stop` free                                                                                                                                   | ☐      |
| 6   | Legibility at 800 × 480        | read every settings screen, the keyboard, the RPG dialogue, the Catedex, BMO Transit's map at arm's length                                                                                                                                                                                                                                               | no cut or overlapping text; the selection is always visible                                                                                                                                                                                                                             | ☐      |
| 7   | Microphone and speaker         | hold red and say "Oi, BMO"; tap red and stay silent                                                                                                                                                                                                                                                                                                      | BMO answers aloud, audibly; the silent tap sends nothing                                                                                                                                                                                                                                | ◐      |
| 8   | Wake word                      | turn it on in the voice settings; "Hey BMO" (or the stand-in) from 1 m and 3 m, with the TV on                                                                                                                                                                                                                                                           | it wakes reliably; note false wakes in 30 min of conversation nearby                                                                                                                                                                                                                    | ☐      |
| 9   | Speech with music              | play a song on BMO (Spotify), then talk to BMO                                                                                                                                                                                                                                                                                                           | the music ducks, the question is understood, the music comes back                                                                                                                                                                                                                       | ☐      |
| 10  | Spotify Connect                | the phone lists **BMO**; play; "modo música"; ◀ ▶ ▲ ▼ A; rhythm minigame; pause by hand then talk; reboot                                                                                                                                                                                                                                                | as docs/music-mode.md and docs/audio-focus.md: paused by hand stays paused; the receiver returns after reboot                                                                                                                                                                           | ☐      |
| 11  | Wi-Fi                          | ▶ → Wi-Fi: list, wrong password, right password, hidden network, forget, disconnect, a profile renamed in `nmcli`, unplug the router during a connection                                                                                                                                                                                                 | the previous network comes back after a failure; no leftover profile; the password never in `journalctl` or `ps`                                                                                                                                                                        | ☐      |
| 12  | Shutdown and reboot            | ▶ → Energia: Ainda não, Boa noite BMO, Reiniciar; leave the dialog 60 s; "desliga o BMO" by voice                                                                                                                                                                                                                                                        | only a confirmed choice acts; the expired dialog asks again; after power returns save, photos, Spotify, networks intact                                                                                                                                                                 | ☐      |
| 13  | Rest and wake                  | ▶ → Descanso → Descansar agora; "BMO, vai descansar"; set 5 min and wait; wake with each button, a tap, "Hey BMO"; rest while music plays                                                                                                                                                                                                                | the screen dims (backlight or image); the first button only wakes; the music never stops and its screen returns                                                                                                                                                                         | ◐      |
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
| 28  | Spotify on the screen          | connect again by QR code (the new permissions); wait for `make diag` → Spotify na tela ✔; "BMO, toca Os Mutantes"; then ask something; then open the rhythm minigame                                                                                                                                                                                     | the song comes out of BMO's speaker and shows in the music mode; it gets quieter while BMO talks and pauses during the rhythm song, then comes back                                                                                                                                     | ◐      |
| 29  | Video mode (YouTube)           | `YOUTUBE_API_KEY` in `.env`, `make diag` → Vídeos ✔; Spotify playing; "BMO, mostra o clipe de Os Mutantes"; ask something mid-video; ▶; ▲ ▼; B; ◀ on the face → Buscar vídeo, type by buttons and touch, OK, pick one; then 10 min of video with `vcgencmd measure_temp`                                                                                 | Spotify pauses and stays paused; the video fills the screen with sound, nothing over it; talking pauses it and shows the face, then it goes on; ▶ next video; B stops it (menu); typed search plays the one picked; ≤ 60 °C, no throttling                                              | ◐      |
| 30  | YouTube account                | `YOUTUBE_CLIENT_ID` and `YOUTUBE_CLIENT_SECRET` in `.env`; ◀ → Conectar o YouTube, scan the QR code with her phone, type the code, allow; Minhas playlists → one → a video; B, B; Vídeos curtidos; Inscrições → a channel; `scripts/pi/bmo.sh restart`, ◀ again; then Desconectar o YouTube                                                              | the QR code opens google.com/device; once allowed, the menu shows her lists within a few seconds; each list plays from the one picked; B goes back one screen; still connected after the restart; disconnected: only Buscar vídeo and Conectar o YouTube                                | ◐      |

Write down the Pi model and RAM, the OS release, the display model, and the measured numbers
(seconds, °C, %, MB, FPS) next to each result: they are the baseline for later changes.

**Results so far** (Raspberry Pi 5, Raspberry Pi OS 13 trixie, kernel 6.18, Chromium 156):

- **1 ◐** 2026-12-28: install twice without ✘ (production.md P1); `bmo.sh update` (`--update`)
  three times, exit 0, never asking for sudo; the diagnostics then showed the new build. `data/`
  files still present, not compared byte for byte.
- **2 ✔** 2026-12-28: `bmo.sh diag` without ✘ after the updates; no under-voltage
  (`throttled=0x0` after the 17:16:53 boot); Descanso reports real backlight control.
- **3 ◐** BMO's face 27–32 s around a `sudo reboot`; the screen connected 17.6 s after the
  kernel started on the 17:16:53 boot (production.md §6). A timed power-on start is H-01.
- **4 ◐** No browser bars, no dialog, no pointer after a boot (production.md P2, P7). The hour
  idle was not run (H-08).
- **7 ◐** 2026-12-28: she talked to BMO through the kiosk and got the answer while the provider
  was still the test one (`mock`); by voice with Groq: H-09.
- **13 ◐** BMO went to rest by himself (the logs show the companion screen); the steps of the row
  were not run.
- **28 ◐** 2026-12-28: Spotify plays on the Pi through the screen's player. Ducking and the
  rhythm minigame not checked.
- **29 ◐** 2026-12-28, reported by her: videos with sound, ◀ ▶ switching, B back to the same row,
  touch picking the right row. Not checked: Spotify pausing, a question mid-video, typed search,
  10 min of temperature.
- **30 ◐** 2026-12-28, reported by her: connected on the Pi and played from her lists. After the
  17:16:53 boot no login was saved and no trace of it was found on the disk (cause
  unknown): "still connected after the restart" is **not validated**.

### Backlight (item 13)

On the official Touch Display, `/sys/class/backlight/*/brightness` exists but only root may
write it. Without the optional udev rule in docs/rest-mode.md, BMO dims only the image and
says so in the settings; with it, the diagnostics say "brilho real". HDMI screens usually
have no backlight control at all.

## 8. Open points

- **On the Pi since 2026-12-28.** The first run found and fixed the kiosk's problems
  (production.md §9). Left for the device: the buttons (§2b), the camera module (colour, focus,
  orientation), portable power and the case; then the §7a checks.
- **Portable power** is not chosen yet (§1a). With the X1203, BMO could read the battery level
  and the "charger unplugged" signal (GPIO6 on the X1200 family; free, the buttons use other
  pins) to show the battery and shut down safely when it runs low. Not written until the choice.
- **Raspberry Pi OS Lite** (no desktop) would save RAM, with `cage` or `labwc` started by a
  systemd unit; the desktop image was chosen because it brings autologin and PipeWire.
- **Shutdown** is in the settings (▶ → Energia), not on a held button: the triangle's hold is
  already START (the pause menu; on the face, the sleepy face).
- **Read-only root / SD wear**: not configured; saves use atomic writes with backups.
