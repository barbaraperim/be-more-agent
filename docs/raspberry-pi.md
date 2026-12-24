# BMO on the Raspberry Pi (milestone 6)

How to turn a Raspberry Pi 5 into BMO: parts, wiring, installation, and what to check. The
code is ready and tested with fakes (gpiozero, Picamera2, system commands), but **none of
it has run on a real Pi yet**. The first boot on the device is the real test: run the
diagnostics (§6) and note what differs.

## 1. Parts

| Part                        | Notes                                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Raspberry Pi 5 (8 GB)       | 4 GB works for the game and the cloud assistant; local AI (Ollama) wants 8 GB.                                     |
| Power supply 27 W (5 V/5 A) | The official one. With a weaker supply the Pi limits USB current and throttles (the diagnostics show "subtensão"). |
| Active Cooler               | The game plus Chromium keeps the CPU warm; local AI heats it fast.                                                 |
| 5" screen, 800 × 480        | DSI or HDMI. The game renders at 400 × 240 and scales 2×.                                                          |
| USB sound adapter           | With a 3.5 mm speaker and microphone, or a USB speakerphone. The Pi 5 has no analog audio jack.                    |
| Camera Module 3 (optional)  | CSI ribbon (Pi 5 uses the narrow 22-pin cable). A USB webcam also works, through the browser.                      |
| 7 buttons                   | Momentary push buttons: the yellow D-pad (4), red, green and the blue triangle.                                    |
| microSD 32 GB+ (A2)         | Or an NVMe HAT for speed.                                                                                          |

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

**Or on the Pi**, from a clone: `./scripts/pi/install.sh`. It builds the screen only if
Node ≥ 22 is installed. The installer, safe to run again:

1. apt: `python3-venv`, `python3-gpiozero`, `python3-lgpio`, `python3-picamera2`, Chromium,
   `alsa-utils`;
2. `backend/.venv` with `--system-site-packages` (gpiozero and Picamera2 come from apt, not
   pip: Picamera2 needs the system's libcamera);
3. the screen (`frontend/dist`);
4. `.env` from `.env.example` plus `BMO_DEVICE_MODE=device`, `BMO_HARDWARE=gpio` and
   `BMO_CAMERA_SOURCE=picamera2` if a camera module answers (an existing `.env` is never
   touched);
5. the systemd **user** service `bmo-backend` (`deploy/pi/bmo-backend.service`,
   `BMO_ENV=production`, restarts on failure) and linger, so it starts at boot;
6. the kiosk: `deploy/pi/kiosk.sh` in `~/.config/labwc/autostart`, desktop autologin and no
   screen blanking (`raspi-config`);
7. the diagnostics.

Useful afterwards:

```bash
journalctl --user -u bmo-backend -f          # backend logs
systemctl --user restart bmo-backend         # restart the brain
make diag                                    # diagnostics in the terminal
```

## 4. The screen (kiosk)

`deploy/pi/kiosk.sh` waits for `/api/health`, then opens Chromium full screen at
`http://127.0.0.1:8000/` and reopens it if it closes. Flags that matter:

- `--autoplay-policy=no-user-gesture-required`: BMO speaks and alarms ring without a tap.
- `--use-fake-ui-for-media-stream`: the page is on localhost (a secure context), so the
  microphone and a USB webcam are granted without a prompt nobody could click. BMO still only
  listens on push-to-talk or the wake word.
- A separate profile (`~/.config/bmo-kiosk`), no restore bubble after a power cut.

The developer dashboard is not in the production build (it only exists under `make dev` on the
development computer), and `/api/dev/*` is off in production. On the Pi, use `make diag` or
`GET /api/device/diagnostics`; the dashboard's _Aparelho (Raspberry Pi)_ section shows the
same checks for whichever backend it talks to.

## 5. Audio and camera

**USB audio.** Plug the adapter in and run `./scripts/pi/audio.sh`: it makes the USB device
PipeWire's default speaker and microphone, sets the volumes, plays a tone and records 3
seconds to play back. Chromium follows PipeWire's defaults; WirePlumber remembers them.
`./scripts/pi/audio.sh --list` only shows the devices.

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

| Check                       | Looks at                                                                  |
| --------------------------- | ------------------------------------------------------------------------- |
| Placa, Sistema              | `/proc/device-tree/model`, RAM, OS, Python                                |
| Alimentação                 | `vcgencmd get_throttled`: under-voltage and throttling, now or since boot |
| Temperatura, Memória, Disco | thermal zone, `MemAvailable`, free space                                  |
| Relógio                     | NTP sync and time zone (alarms need the right time)                       |
| Rede                        | default route                                                             |
| Botões (GPIO)               | adapter, gpiozero, pin map, start errors                                  |
| Câmera                      | Picamera2 and `rpicam-hello --list-cameras`                               |
| Alto-falante, Microfone     | `aplay -l` / `arecord -l`, a USB card, PipeWire's defaults                |
| Tela, Tela compilada        | screens connected over the WebSocket, `frontend/dist`                     |
| Inicialização               | the `bmo-backend` user service and linger                                 |
| Voz local                   | whisper.cpp and Piper binaries and models                                 |

## 7. First boot checklist

1. `make diag`: no ✘. Fix power first (a weak supply causes everything else).
2. Press each button: the face reacts; in a game, the D-pad moves Luís, red is A, green B, a
   tap on the triangle is SELECT and holding it is START.
3. Hold red on the face (push-to-talk) and say "Oi, BMO": the answer is spoken by the USB
   speaker.
4. "BMO, o que é isso?": countdown, "Click!", BMO describes the object.
5. Unplug the power, plug it back: the kiosk comes back by itself, the save is intact.
6. Open the RPG for 10 minutes: note the FPS (dashboard, or `screen_metrics` in the logs),
   the temperature and the free memory. These are the milestone 7 measurements.

## 8. Open points

- **Not run on a Pi yet.** Expect small fixes: package names on the chosen OS release, the
  labwc autostart path, the `wpctl status` format in `audio.sh`, the camera's colour or focus.
- **Raspberry Pi OS Lite** (no desktop) would save RAM, with `cage` or `labwc` started by a
  systemd unit; the desktop image was chosen because it brings autologin and PipeWire.
- **Shutdown button**: holding a button to power off safely is not there yet.
- **Read-only root / SD wear**: not configured; saves use atomic writes with backups.
