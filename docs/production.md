# BMO in production: service, kiosk, maintenance

How BMO runs as an appliance on the Raspberry Pi. One backend process serves both the API and
the built screen. The Chromium kiosk opens it full screen, comes back by itself, and can be put
in maintenance or rolled back without a keyboard on the device. Hardware, wiring and the
installer's steps are in [raspberry-pi.md](raspberry-pi.md); this page covers running and
looking after it.

**Status (2026-12-28):** BMO runs this way on the Raspberry Pi 5 since 2026-12-28: installed
from the git clone (§2) and updated since with `git pull` + `bmo.sh update` (§4). Everything
below passes the automated tests (§10). What was also checked on the real Pi, and what is still
pending, is in §11 and in the consolidated checklist,
[raspberry-pi.md §7](raspberry-pi.md#7-physical-checklist-raspberry-pi-5). The overall state of
the physical version (done, awaiting validation, pending) is tracked in
[release-readiness.md](release-readiness.md).

## 1. Architecture

```
power on
  └─ systemd (user bmo, linger: starts without a login)
       ├─ pipewire, wireplumber            audio (the user's session)
       └─ bmo-backend.service              python -m app  (BMO_ENV=production)
            FastAPI on :8000               /api, /ws, /share  +  frontend/dist (the screen)
  └─ desktop autologin → labwc (Wayland)
       └─ ~/.config/labwc/autostart → deploy/pi/kiosk.sh      (one loop per session)
            ├─ backend up?  → Chromium --kiosk http://127.0.0.1:8000/?kiosk
            └─ not yet      → Chromium on deploy/pi/kiosk-start.html (waits, then opens BMO)
```

| Piece                | Where                                                                  | Notes                                                                                                                                                                                                         |
| -------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend              | `~/.config/systemd/user/bmo-backend.service` (from `deploy/pi/`)       | Runs as the desktop user, never root. `Restart=always`, with a delay that grows from 2 s to 30 s while it keeps failing (it never gives up). `NoNewPrivileges`, `UMask=0077`. Stops in ≤ 5 s.                 |
| Screen               | `frontend/dist`, served by the backend                                 | Single-page fallback. `index.html` and unhashed files are revalidated on every load; Vite's hashed bundles are cached for a year. `.wasm`/`.mjs` types are forced (`app/core/frontend.py`).                   |
| Kiosk loop           | `deploy/pi/kiosk.sh`, started by labwc's autostart                     | Lock (one per session), waiting page, Chromium relaunch with backoff, watchdog, switches, journal.                                                                                                            |
| Waiting page         | `deploy/pi/kiosk-start.html` (a local file)                            | Retries 1 s → 10 s forever, opens BMO as soon as the backend answers. Shows "não conseguiu acordar" after 90 s and keeps trying. Opens only `http://127.0.0.1`/`localhost`.                                   |
| Chromium permissions | `/etc/chromium/policies/managed/bmo-kiosk.json` (`install.sh --admin`) | Microphone, camera and autoplay allowed **only** for `http://127.0.0.1:8000` and `http://localhost:8000`. Without it, the kiosk falls back to the old broad flags and says so. The sandbox is never disabled. |
| Wi-Fi, power         | `/etc/polkit-1/rules.d/50-bmo.rules` (`install.sh --admin`)            | Allows this user only the listed NetworkManager and logind actions. No sudo at runtime ([network.md](network.md), [power.md](power.md)).                                                                      |
| Switches             | `~/.config/bmo/kiosk-off`, `~/.config/bmo/maintenance`                 | Empty files set by `bmo.sh`, read by the kiosk every 5 s. They survive a reboot.                                                                                                                              |
| Deployments          | `~/.local/state/bmo/deployments.log`                                   | One line per successful install, update or rollback: date, action, code commit, screen commit.                                                                                                                |

**Persistent data:** `.env` (mode 600) and `data/` (saves, photos, memories, backups, Spotify
tokens) stay in the checkout. Both are git-ignored, so `git pull` never touches them. **Never run
`git clean -x`** there: it would delete them. Persistent profiles: the kiosk uses
`~/.config/bmo-kiosk` (Widevine, the game's browser copies); `~/.config/chromium` is left alone.

**Health:** `GET /api/health` reports the protocol version, the served build (and whether it
matches), the connected screens, the button adapter asked for (`hardware`, from
`BMO_HARDWARE`) and the one really running (`hardwareActive`: `mock` when the GPIO did not
open), and `warnings`. A warning means something is not as on the device: a mock or a
simulation still on in production (`BMO_LLM_PROVIDER=mock`, `BMO_DEVICE_MODE=browser` on a Pi,
a missing `frontend/dist`...), the GPIO that fell back to the simulated buttons (with the
reason), `BMO_HARDWARE=mock` on a Pi, or `BMO_LAN_ACCESS=all`. The same warnings are logged at
start, printed by `bmo.sh status` and shown in `make diag` under _Produção_. They never stop the
backend.

## 2. First install on the Pi (from the git clone)

How the Pi was switched from `make dev` to production on 2026-12-28 (P1 in §11); the same
steps install a fresh Pi that has the clone in `~/be-more-agent`. On the Pi, in a terminal
(keyboard or SSH):

```bash
# 1. stop make dev (Ctrl+C in its terminal)
cd ~/be-more-agent
git pull                                 # you choose when the code changes: no script pulls
./scripts/pi/bmo.sh install              # = scripts/pi/install.sh: apt, venv, screen, .env, service, kiosk (asks for sudo)
./scripts/pi/bmo.sh admin                # polkit rule + Chromium policy (asks for sudo; safe to repeat)
./scripts/pi/bmo.sh status
sudo reboot                              # the kiosk opens by itself after the reboot
```

The installer migrates `.env` to device values, with a backup `.env.bak-<date>` first. Your keys
and tokens are kept. It builds the screen with Node from nvm (loaded by itself) and ends with a
SUMMARY; any ✘ means "not ready". Changed system or desktop files are backed up as
`<file>.bak-<date>`: the polkit rule next to itself, the Chromium policy in
`/etc/chromium/policies/` (Chromium reads every file in `managed/`), and the labwc autostart.

From the development computer instead, onto a Pi **without** a clone:
`PI=bmo@bmo.local make pi-deploy ARGS=--install`. On a Pi with a git clone, `deploy.sh` refuses
(the copy would fill the working tree with changes git did not make); `--force` overrides it.

## 3. Day to day (`scripts/pi/bmo.sh`, on the Pi)

| Command                             | What it does                                                                                                                                                                                                        | Make alias                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `bmo.sh status`                     | Service, health (warnings included), kiosk mode, permissions, code and screen commits, last deployments                                                                                                             | `make status`                     |
| `bmo.sh logs [-f] [kiosk]`          | The backend's journal, or the kiosk's (`journalctl -t bmo-kiosk`)                                                                                                                                                   | `make logs` (`ARGS=kiosk`)        |
| `bmo.sh start \| stop \| restart`   | The backend now; waits until it answers                                                                                                                                                                             | `make restart`                    |
| `bmo.sh enable \| disable`          | BMO at boot or not: the backend (also now) and the kiosk. Nothing is deleted                                                                                                                                        |                                   |
| `bmo.sh kiosk on \| off \| restart` | `off`: Chromium closes and the desktop shows (it stays off after a reboot). `restart` also restarts the loop, to pick up a new `kiosk.sh`                                                                           | `make kiosk-on`, `make kiosk-off` |
| `bmo.sh maintenance on \| off`      | The screen shows "BMO em manutenção"; the backend can stop and start freely                                                                                                                                         | `make maintenance-on/off`         |
| `bmo.sh update`                     | After **you** updated the code: `install.sh --update` (venv, screen, `.env`, unit, restart, checks), then reloads the kiosk                                                                                         | `make update`                     |
| `bmo.sh rollback [commit] [-y]`     | Back to the previous deployment (§5); asks first                                                                                                                                                                    | `make rollback`                   |
| `bmo.sh install \| admin`           | `install.sh` / `install.sh --admin` (sudo)                                                                                                                                                                          |                                   |
| `bmo.sh uninstall [--admin] [-y]`   | Removes the service and the kiosk line from the autostart (with a backup). Keeps the code, `data/`, `.env`, the venv, the profile and linger. `--admin`: also the polkit rule and the Chromium policy, with backups |                                   |
| `bmo.sh diag`                       | The running backend's diagnostics (screen, audio focus, backups too); with it stopped, the checks as the service would see them                                                                                     | `make diag`                       |
| `bmo.sh buttons [seconds]`          | The physical buttons one by one, as the running backend sees them: real GPIO or the simulated fallback (and why), each press and release, what BMO got (A, B, SELECT, START...). Read-only: never opens a GPIO line |                                   |

`bmo.sh` refuses to change anything off a Raspberry Pi, so a development computer never gets
BMO's service, kiosk or permissions (`status`, `logs` and `diag` still work there). It never
runs `git pull` or touches git credentials, and never uses sudo outside `install`, `admin` and
`uninstall --admin`. Only `scripts/pi/upgrade.sh` moves the code, when the screen's "Atualizar
agora" asks for it ([updates.md](updates.md)).

## 4. Updating

**Git clone (the Pi today):** BMO offers every new commit on `main` on his own screen and
installs it only when someone presses "Atualizar agora" ([updates.md](updates.md)). By hand,
a person decides when:

```bash
cd ~/be-more-agent
git pull                      # or: git fetch && git checkout <tag/commit>
./scripts/pi/bmo.sh update    # no git, no sudo; says when --admin is needed again
```

**Copy from the development computer:** `PI=bmo@bmo.local make pi-deploy` (a Pi without a clone).

Either way, `build-frontend.sh` keeps the replaced screen as `frontend/dist.prev`, and a
successful run adds a line to `~/.local/state/bmo/deployments.log`.

## 5. Rollback

```bash
./scripts/pi/bmo.sh rollback            # to the last deployment whose commit differs from now
./scripts/pi/bmo.sh rollback a1b2c3d4   # or a commit you name
```

It refuses if tracked files have local changes, and asks before doing anything. Then it runs
`git checkout --detach <commit>` and swaps the screen back:

- if `frontend/dist.prev` is that commit's build, a swap, without Node or internet;
- otherwise a rebuild, and if that fails the code goes back and nothing changed.

Then it restarts the backend and the kiosk and records the rollback. If
`backend/pyproject.toml` differs between the two versions, it says so: run `bmo.sh update` with
internet. Running `rollback` again undoes it. To return to the newest code:
`git checkout main && ./scripts/pi/bmo.sh update`.

With `deploy.sh`, roll back from the development computer: check out the older commit and run
`make pi-deploy` again.

## 6. The kiosk in detail

- **Display.** `WAYLAND_DISPLAY` selects `--ozone-platform=wayland` (labwc). `DISPLAY` selects
  X11. Started over SSH, it finds the session's own Wayland socket and D-Bus in
  `/run/user/<uid>`. With no display at all it exits and says so.
- **One loop.** `flock` on `$XDG_RUNTIME_DIR/bmo-kiosk.lock`, which Chromium does not inherit. A
  leftover Chromium on the kiosk profile is closed first. Stale `Singleton*` locks (power cut,
  host renamed) are removed, so Chromium never asks "profile in use on another computer?".
- **No dialogs.** No restore bubble after a power cut (`exited_cleanly` fixed before each
  start), no first-run, default-browser, update or keyring prompts. No translate bubble: the
  pages say they are Portuguese and not to be translated (`lang="pt-BR" translate="no"` and
  the `notranslate` meta tag). `--disable-features=Translate` alone no longer stops it: on the
  Pi, Chromium 156 offered "inglês → português" over BMO's face.
- **Relaunch.** Chromium is reopened 2 s after it closes, waiting longer (up to 30 s) while it
  keeps crashing within a minute.
- **Backend late.** The loop waits at most 3 s for `/api/health` (`BMO_KIOSK_WAIT_S`), then
  opens the waiting page, BMO's face with "Ligando…". With the 20 s it had at first, the Pi
  showed its desktop (panel, wastebasket) all that time.
- **Watchdog.** If the backend answers but no screen has been connected for 60 s, Chromium is
  reopened (`BMO_KIOSK_WATCHDOG_S`, 0 = off). This covers an error page, a blank page, or a
  waiting page that cannot see the backend.
- **Pointer.** Two layers. At boot the kiosk window opens under labwc's arrow, which the page
  cannot hide until the pointer moves. So a labwc window rule runs `HideCursor` when the window
  with app id `bmo-kiosk` (Chromium's `--class`) opens. `install.sh` adds only that block to
  `~/.config/labwc/rc.xml` (backup first; `bmo.sh uninstall` takes it out). After that, the page
  hides it on `?kiosk` in production builds (`html.kiosk`): labwc turns touches into pointer
  events (`mouseEmulation="yes"`), and a USB mouse may be plugged in.
- **Desktop.** It shows for a few seconds at boot and whenever the kiosk is off. `install.sh`
  makes it BMO's face, the same as the waiting page (`deploy/pi/wallpaper.png`, 800×480, copied
  to `~/.local/share/bmo/`), with no trash or drive icons. It sets only those keys in pcmanfm's
  per-screen files `~/.config/pcmanfm/default/desktop-items-<output>.conf` (backup first) and
  reloads a running desktop (`backend/app/device/desktop.py`). `bmo.sh uninstall` brings back
  the system's wallpaper and icons.
- **Touch.** No pinch zoom, no swipe back. The labwc touch mapping is the system's, untouched.
- **Screen blanking.** The installer runs `raspi-config nonint do_blanking 1`. `make diag`
  warns if a `swayidle` is running. BMO's own rest mode dims the backlight on purpose
  ([rest-mode.md](rest-mode.md)).
- **Logs.** `journalctl -t bmo-kiosk` has the loop's decisions and Chromium's output. Not
  `journalctl --user`: Raspberry Pi OS keeps the journal in RAM (`Storage=volatile`), with no
  per-user file. The logs are gone after a reboot.
- **Flags it never uses:** `--no-sandbox`, `--disable-web-security`, `--remote-debugging-*`,
  certificate or insecure-origin overrides. A test enforces this (`tests/test_kiosk.py`).
- **Boot time (measured on the Pi, 2026-12-28, the 17:16:53 boot).** Times from the kernel's
  start (journal): systemd reached the end of the boot at 13.2 s (kernel 2.0 s + userspace
  11.2 s). `bmo-backend` started at 7.3 s; Python and the app's imports took until 11.4 s,
  startup was complete at 12.2 s and `/api/health` answered at 12.5 s. The kiosk loop started at
  10.3 s (labwc's autostart) and opened Chromium at 12.5 s, without the waiting page (the
  backend already answered). Chromium needed 4.2 s to request the page (16.7 s), and the screen's
  WebSocket connected at 17.6 s. The backend does not wait for the network (Wi-Fi came up on its
  own at 12.1 s). The 27–32 s in §11 (P2) were timed around a `sudo reboot`, so they also contain
  the shutdown and the firmware's part, before the kernel's clock starts.

  Safe gains are small and were left out on purpose (reliability first): `BMO_KIOSK_WAIT_S=0`
  would save at most the 1–2 s the loop waits for the backend, at the price of flashing the
  waiting page on most boots; lazy imports could shave part of the backend's 4 s but touch many
  modules; Chromium's own start is not ours to change.

## 7. Maintenance and recovery

| Situation                                     | What to do                                                                                                                                                                                                                                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Work on the device with keyboard and mouse    | `bmo.sh kiosk off` (desktop), and later `bmo.sh kiosk on`                                                                                                                                                                                                                           |
| Remote work while Luís sees a friendly screen | `bmo.sh maintenance on`, then `stop`/`start`/`update`/`logs` as needed, and `bmo.sh maintenance off`                                                                                                                                                                                |
| Screen says "O BMO não conseguiu acordar"     | `bmo.sh status`, then `bmo.sh logs`. Usually `.env` or the venv: `bmo.sh update`. The page opens BMO by itself when the backend answers                                                                                                                                             |
| Backend crash loop                            | `bmo.sh logs`; `bmo.sh stop` stops the loop; fix; `bmo.sh start`. If a bad update caused it: `bmo.sh rollback`                                                                                                                                                                      |
| Chromium keeps crashing                       | `bmo.sh logs kiosk`. A broken profile: `bmo.sh kiosk off`, `mv ~/.config/bmo-kiosk ~/.config/bmo-kiosk.old`, `bmo.sh kiosk on` (Spotify's Widevine downloads again)                                                                                                                 |
| A new `kiosk.sh` after an update              | `bmo.sh kiosk restart` (or reboot)                                                                                                                                                                                                                                                  |
| No SSH (no network)                           | A USB keyboard: Ctrl+Alt+F2 may give a text console (not verified on this Pi); log in, then `~/be-more-agent/scripts/pi/bmo.sh kiosk off`. Otherwise read the microSD on a computer: `data/` holds everything that matters, and "Meus dados" makes backups ([backup.md](backup.md)) |
| Back to how it was before `install.sh`        | `bmo.sh uninstall --admin` (backups kept), then `make dev` as before                                                                                                                                                                                                                |
| A physical button does nothing, or acts alone | `bmo.sh status` (botões físicos: GPIO real or SIMULADOS), then `bmo.sh buttons`: it shows whether the press reaches the pin and what BMO got. SIMULADOS: `bmo.sh diag` says why (gpio group, `BMO_GPIO_PINS`)                                                                       |
| Spotify keeps the old account after a new QR  | The screen's player should start again by itself with the new login (since 2026-12-28; not validated on the Pi). If it does not, or after an account change through the browser login: `bmo.sh kiosk restart`                                                                       |

Real shutdown and reboot are only on the screen (▶ → Energia, with confirmation) or with
`sudo reboot`. No script here shuts the device down.

## 8. Security handoff: transferring the device

Before giving BMO away. **Nothing here is automatic, and nothing was done by the audit:** each
step is a decision, run by a person on the Pi, in this order. Steps that remove access are last,
with a keyboard and the screen at hand. Record the date and the choices in
[release-readiness.md](release-readiness.md) (H-21).

**What the 2026-12-28 audit found (read-only, on the Pi and in the repository):**

- no secret in the repository, its history or the screen's bundle (tests keep it so:
  `tests/test_production.py`); `.env` and its six `.env.bak-*` copies are mode 600;
- the `bmo` user still has the development password, and SSH accepts passwords (port 22, on
  every interface); there is no `authorized_keys`;
- **the Pi's SSH key (`~/.ssh/id_ed25519`) is an SSH key of the owner's GitHub account, not a
  deploy key:** it can read and write every repository of that account. The clone uses it
  (`git@github.com:…`). No `~/.git-credentials` and no credential helper;
- `.env` holds the owner's Groq, Gemini, Tavily and YouTube Data API keys and the YouTube login
  client (`YOUTUBE_CLIENT_ID`/`SECRET`); the `.env.bak-*` copies hold the same secrets;
- the Spotify login in `data/assistant/spotify.json` is the owner's account; the YouTube login,
  when connected, is `data/assistant/youtube.json` (both 600, never in a backup);
- Spotify pairing relies on the owner's Spotify developer app and on the relay page on her
  GitHub Pages (`SPOTIFY_RELAY_URI`, [spotify.md](spotify.md)); the YouTube login on her Google
  Cloud project;
- the Wi-Fi networks the Pi knows keep their passwords (NetworkManager, root only);
- the kiosk profile `~/.config/bmo-kiosk` keeps the cookies of the Spotify player and YouTube;
- sudo asks for a password (no `NOPASSWD`); BMO runs as `bmo`, never root, and needs no sudo at
  runtime (polkit allows only the listed Wi-Fi and power actions);
- also listening: rpcbind (port 111, Raspberry Pi OS's NFS client); Bluetooth and CUPS are
  installed. BMO uses none of them.

BMO itself needs neither GitHub nor the development computer to run: updates are manual
(§4). Without internet the face, the game, photos and local commands keep working
(the cloud conversation, Spotify and YouTube do not).

### 8a. Before anything: a backup

1. `bmo.sh status` healthy. Configurações → Meus dados → Criar backup, onto a USB drive: saves,
   photos, memories and BMO's preferences ([backup.md](backup.md)). Keep the drive.
2. Copy `.env` somewhere only you control (it is never in a backup):
   `scp bmo@bmo.local:be-more-agent/.env ./bmo.env` from your computer.
3. Note the code commit (`git -C ~/be-more-agent rev-parse --short HEAD`).

### 8b. Accounts and keys: keep, replace or remove (decide each)

| What                                              | Where                                   | Choices and how                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Groq, Gemini, Tavily, YouTube Data API keys       | `.env`                                  | Keep yours (your quotas and your accounts' terms), or put his in: edit `.env`, `bmo.sh restart`, `bmo.sh diag`, talk to BMO. Then revoke the old keys in each provider's console                                                                                                                              |
| YouTube login client (`YOUTUBE_CLIENT_ID/SECRET`) | `.env` and your Google Cloud project    | Keep it and add his Google account as a test user (an app in "Testing" also expires the login after 7 days: [video-mode.md](video-mode.md)), or create his own project and replace both values                                                                                                                |
| YouTube login (yours)                             | `data/assistant/youtube.json`           | Vídeos → Desconectar o YouTube (asks first, then revokes it at Google); he connects his with Conectar o YouTube                                                                                                                                                                                               |
| Spotify developer app (`SPOTIFY_CLIENT_ID`)       | developer.spotify.com, your account     | Keep it and add his account under User Management (an app in development mode only plays for listed users), or his own app and `SPOTIFY_CLIENT_ID`                                                                                                                                                            |
| Spotify login (yours)                             | `data/assistant/spotify.json`           | On the Pi: `curl -fsS -X POST http://127.0.0.1:8000/api/spotify/disconnect`, then remove BMO's access in your Spotify account (Apps). He pairs his with "BMO, conecta o Spotify" (QR code). The screen's player should leave within 15 s; if the music still plays on the old account: `bmo.sh kiosk restart` |
| Spotify relay page                                | your GitHub Pages (`SPOTIFY_RELAY_URI`) | Pairing by QR needs it online. Keep the repository's Pages published, or point `SPOTIFY_RELAY_URI` at a copy he controls (and register it in the Spotify app)                                                                                                                                                 |
| Old `.env` copies                                 | `~/be-more-agent/.env.bak-*`            | They hold the old keys. Once the new `.env` works: `ls ~/be-more-agent/.env.bak-*`, then delete them by hand                                                                                                                                                                                                  |

### 8c. Access to the device

1. **Password:** `passwd` on the Pi. Decide who keeps it.
2. **SSH**, one of:
   - off: `sudo systemctl disable --now ssh` (after this only a keyboard works; `bmo.sh` runs
     there too);
   - keys only, for remote help: put the helper's public key in `~/.ssh/authorized_keys`,
     **test a key login in a second terminal**, then add `PasswordAuthentication no` in
     `/etc/ssh/sshd_config.d/10-bmo.conf` and `sudo systemctl reload ssh`.
3. **GitHub from the Pi.** The repository is public, so updates need no key at all:
   `git -C ~/be-more-agent remote set-url origin https://github.com/barbaraperim/be-more-agent.git`
   and check with `git -C ~/be-more-agent fetch`. Then remove "BMO Raspberry Pi 5" from your
   account (GitHub → Settings → SSH and GPG keys) and, if no other use is left,
   `rm ~/.ssh/id_ed25519 ~/.ssh/id_ed25519.pub` on the Pi. (A read-only deploy key is the
   alternative for a private repository; GitHub refuses a key already used by an account, so it
   would be a new key.)
4. **Wi-Fi:** connect his network (Configurações → Wi-Fi), then forget yours there (the
   network's menu → Esquecer esta rede). `nmcli connection show` lists what is left.
5. **Kiosk profile** (cookies of the Spotify player and YouTube), after 8b:
   `bmo.sh kiosk off`, `mv ~/.config/bmo-kiosk ~/.config/bmo-kiosk.old`, `bmo.sh kiosk on`
   (Widevine downloads again; needs internet). Delete the `.old` folder once all works.
6. **Leftovers of development:** `~/.bash_history`; `git config --global --list` (name and
   e-mail); the `known_hosts` of your computer. Optional: services BMO does not use
   (`sudo systemctl disable --now rpcbind.socket rpcbind`, Bluetooth, CUPS) after checking
   nothing else needs them.

### 8d. Data: what stays and what goes

The gift itself (the story, the dialogue, the music and images of the game, BMO's personality)
is in the code and the built screen, not in `data/`: cleaning `data/` never removes it. What
`data/` holds was made while testing: adventure saves (`data/game`), photos taken with BMO
(`data/photos`), memories and conversation history (`data/assistant/assistant.db`), usage
counters, the logins above.

- Decide what he receives: a fresh adventure (the title menu's slots), the test photos (the
  album deletes them one by one: down on the D-pad opens it, then a photo → Apagar), the memories (ask BMO what it
  remembers; it forgets on request).
- Anything removed by hand: only with BMO stopped (`bmo.sh maintenance on`, `bmo.sh stop`), only
  after 8a, and only the files you mean. Never `git clean -x`.

### 8e. After

`bmo.sh status` and `bmo.sh diag` without warnings; a conversation with the keys that stay;
Spotify and YouTube with his accounts; SSH and `git fetch` as decided; the backup drive kept
apart. Note the date in [release-readiness.md](release-readiness.md).

## 9. Risks and what is not validated

- **Run on the Pi 5 on 2026-12-28, not all of it.** Results are in §11. The run found five
  problems, all fixed in this change:
  - a translate bubble over the face;
  - labwc's arrow until the first touch;
  - `journalctl --user` empty on Raspberry Pi OS;
  - `bmo.sh kiosk restart` failing on the lock;
  - the desktop showing while the kiosk waited 20 s for the backend.

  The policy works in the Pi's Chromium 156. The waiting page reaches the backend from a local
  file there (BMO opened 2 s after the backend answered).

- **Not run on the Pi yet** (each one is an item of the consolidated checklist,
  [raspberry-pi.md §7a](raspberry-pi.md#7a-pending-validation-h-01h-21)): a power cut, an
  offline start, the 90 s state (checked on a PC), a rollback (updates were run, §11 P11), an
  hour idle, a restart with music playing, a talk with BMO through the kiosk with the real
  microphone, the wake word during music or video, a Wi-Fi change, touch without a mouse, a
  backup and a restore, the buttons, the camera, temperature and power with every peripheral,
  a long run.
- **Physical buttons and camera module:** implemented and covered by tests with fakes. On the
  Pi the GPIO adapter opens its seven lines (lgpio, pull-up, both edges), but no button is wired
  yet, and there is no camera module (`BMO_CAMERA_SOURCE=screen`). Pending physical validation.
- **YouTube login across a reboot:** after the Pi's boot of 2026-12-28 17:16:53 there was no
  saved YouTube login (`data/assistant/youtube.json` absent 43 s after the boot), although the
  login had been reported working that day, and no trace of it was found on the disk. Until
  this is explained, the login surviving a reboot is **not validated**.
- **Offline voice:** it needs whisper.cpp and a local model (Ollama), and `install.sh` installs
  neither. On the Pi both were installed by hand on 2026-12-28
  ([raspberry-pi.md §3a](raspberry-pi.md#3a-optional-offline-voice-whispercpp-and-ollama)), and
  Ollama was measured with the music on: no throttling, 72 °C at most after 5 min of answers
  back to back, the screen and the music unaffected. Not yet heard through the kiosk without
  internet (H-02).
- **Audio and media:** the 2026-12-28 review fixed what it could reproduce in code (see the
  pull request); what it left open is listed in
  [release-readiness.md](release-readiness.md#6-known-limitations).
- **Desktop popups over the kiosk:** the panel (`wf-panel-pi`) and XDG autostart (an on-screen
  keyboard `squeekboard`, `pwrkey`, `pprompt`) are the system's and left alone. None showed over
  BMO in the Pi tests; watch for one that does.
- **Logs vanish on reboot:** Raspberry Pi OS keeps the journal in RAM (`Storage=volatile`,
  which spares the SD card). After a crash and a reboot, `bmo.sh logs` starts empty; the
  deployment history in `~/.local/state/bmo/` survives. Keeping logs is the owner's choice (a
  journald drop-in with `Storage=persistent`); the installer does not change it.
- **Already known:** acoustic echo cancellation and feedback are not validated physically. Piper
  and whisper.cpp are installed by hand. A backend crash while the music is ducked can lose the
  volume to restore. The backups are unencrypted.
- **Video mode and autoplay:** the YouTube player is an iframe from another site. The policy's
  `AutoplayAllowlist` applies to the whole BMO page, iframes included, like the old
  `--autoplay-policy` flag did ([video-mode.md](video-mode.md) measured it with the flag). On
  2026-12-28 she reported videos playing with sound on the Pi (checklist row 29).
- **Removed:** alarms and timers were removed on 2026-12-24 (e283b70).

## 10. Tests: what was run where

| Kind                                                                | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Result                                        |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Automated (pytest)                                                  | `tests/test_production.py` (serving, caching, types, fallback, warnings, diagnostics), `tests/test_kiosk.py` (the real `kiosk.sh` with a fake Chromium and backend), `tests/test_pi_scripts.py` (`install.sh`, `build-frontend.sh`, `bmo.sh` on a fake Pi, including a real git rollback)                                                                                                                                                                                                                                                                                                                                                       | pass                                          |
| Automated (vitest)                                                  | `src/device/kiosk.test.ts` (pointer only on the production kiosk)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | pass                                          |
| Unit file                                                           | `systemd-analyze --user verify` on the rendered unit (systemd 249: `RestartSteps` ignored there, supported on the Pi's 257)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | pass                                          |
| Browser (headless Chrome 158, 800×480)                              | the production build from the backend; the waiting page opening BMO when the backend comes up; the 90 s state; maintenance; a non-local address refused; no pointer; no scroll; headers; SIGTERM in ≤ 5.2 s with a stalled client                                                                                                                                                                                                                                                                                                                                                                                                               | 17/17                                         |
| Whole suite, 2026-12-28 hardening (PC: Python 3.10.12, Node 22.0.0) | `make test` (last run: with main 9b702e3 merged in, the Spotify QR code fix and the local model's time limit): backend 1006 passed, 2 skipped, 1 failed (`test_provider_switching_needs_no_other_change`: `google-genai` is not installed in that venv; it fails the same way without this change); frontend 1310 passed, 1 skipped. `make lint` and `make build`: exit 0. Before the change: backend 977 passed, frontend 1299                                                                                                                                                                                                                 | pass (one known failure from the environment) |
| New tests of the 2026-12-28 hardening                               | backend: `test_lan_guard.py`, `test_buttons_check.py`, and additions to `test_ai_routing.py`, `test_physical_buttons.py`, `test_pi_device.py`, `test_production.py` (secrets in tracked files and the bundle, logs without queries, GPIO fallback), `test_install.py`, `test_spotify.py`, `test_rest.py`, `test_assistant_m3.py`, `test_assistant_orchestrator.py`, `test_bmo_voice.py`, `test_video.py`; frontend: `input.test.ts`, `useVoice.test.ts`, `webPlayer.test.ts`, `state.test.ts`. Most were seen failing on the code before the fix. All use fakes: none replaces a check on the Pi ([release-readiness.md](release-readiness.md)) | pass                                          |
| Hardware                                                            | Pi 5, 2026-12-28: §11 (results after the table); [raspberry-pi.md §7](raspberry-pi.md#7-physical-checklist-raspberry-pi-5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | partial: §11                                  |

## 11. Hardware checklist for production (on the Pi)

In addition to [raspberry-pi.md §7](raspberry-pi.md#7-physical-checklist-raspberry-pi-5)
(items 1–4 and 21 overlap). Anything not run stays **pending**.

| #   | What                   | How                                                                                             | Passes when                                                                                            | Result |
| --- | ---------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------ |
| P1  | Install from the clone | §2, then `bmo.sh status`                                                                        | SUMMARY without ✘; status: service active, health ok, no warnings, policy present                      | ✔      |
| P2  | Cold boot              | power off and on; time it                                                                       | BMO's face without touching anything; no desktop, no Chromium dialog; note the seconds                 | ◐      |
| P3  | Backend late           | `bmo.sh stop`, `bmo.sh kiosk restart`, wait 2 min, `bmo.sh start`                               | waiting page, then "não conseguiu acordar" at 90 s, then BMO opens by itself within ~10 s of the start | ◐      |
| P4  | Policy                 | the kiosk's `chrome://policy` (see §9); talk to BMO; a sound on start                           | the three policies listed for 127.0.0.1:8000; no microphone prompt; sound without a tap                | ◐      |
| P5  | Crash relaunch         | `pkill -f 'user-data-dir=.*bmo-kiosk'` three times in a row                                     | Chromium comes back each time; `bmo.sh logs kiosk` shows the growing delay                             | ◐      |
| P6  | One kiosk              | run `deploy/pi/kiosk.sh` by hand while it runs                                                  | "already running"; still one Chromium                                                                  | ✔      |
| P7  | Pointer and touch      | boot without a mouse; tap the face, menus and the game                                          | no arrow anywhere; every tap acts once                                                                 | ◐      |
| P8  | No blanking            | leave it 1 h idle (rest mode off)                                                               | the screen stays on (BMO's own dimming only when rest is on)                                           | ☐      |
| P9  | Maintenance            | `bmo.sh maintenance on`, `bmo.sh stop`, `bmo.sh start`, `bmo.sh maintenance off`                | "em manutenção" the whole time; BMO back afterwards; still in maintenance after a reboot in between    | ◐      |
| P10 | Kiosk off              | `bmo.sh kiosk off`; reboot; `bmo.sh kiosk on`                                                   | desktop after the reboot; BMO back after `on`                                                          | ☐      |
| P11 | Update and rollback    | `git pull` + `bmo.sh update`; then `bmo.sh rollback`; then `git checkout main && bmo.sh update` | each step ends healthy; rollback offline uses `dist.prev`; `data/` intact                              | ☐      |
| P12 | Offline start          | Wi-Fi off; reboot                                                                               | BMO's face and the game work; the face shows offline                                                   | ☐      |
| P13 | Restart under load     | music playing in the kiosk; `bmo.sh restart`                                                    | back within seconds (never the 20 s stop timeout); the screen reconnects by itself                     | ◐      |

### Results on the Pi 5 (2026-12-28)

Chromium 156.0.8078.159 and labwc 0.20.2, run over SSH, with screenshots of the real screen
(`grim`). ✔ passed; ◐ partly run; ☐ pending.

- **P1 ✔** Install and admin from the clone, then the install again: SUMMARY without ✘ both
  times, `.env: nada a mudar` the second time, `bmo.sh status` healthy.
- **P2 ◐** A reboot, not a power cut: BMO's face 27–32 s after boot, no dialog. After the fixes,
  no translate bubble and no arrow. Later the same day, files the system writes only while
  shutting down (ALSA state, backlight) show an orderly shutdown at 16:02, then the Pi stayed off
  until a boot at 17:16:53: the screen's WebSocket was connected 17.6 s after the kernel started
  (§6). Who switched it off and on, and how, was not recorded, so this is not yet the timed cold
  start of H-01.
- **P3 ◐** Backend stopped for 35 s: the waiting page ("Ligando…"), then BMO 2 s after the
  backend answered. The 90 s state was not waited for on the Pi.
- **P4 ◐** A throwaway headless Chromium on the Pi, under the same machine policy: microphone
  and sound without a prompt on `127.0.0.1:8000` and `localhost:8000`, refused on
  `127.0.0.2:8000`. Talking to BMO through the kiosk is still to do.
- **P5 ◐** Chromium killed once: reopened, the screen back in 4 s, no arrow.
- **P6 ✔** `deploy/pi/kiosk.sh` by hand: "already running", still one Chromium.
- **P7 ◐** No arrow after a boot, with the mouse receiver plugged in. Taps not checked.
- **P9 ◐** The maintenance page through `stop` and `start`; BMO back 8 s after
  `maintenance off`. Not checked across a reboot.
- **P11 ◐** Updates only: `git pull` + `bmo.sh update` to d091f1d (exit 0, 258 s) and to
  28db7c5 (exit 0, 118 s), then to 0693915 by another session (exit 0, 254 s), all on
  2026-12-28; `bmo.sh diag` healthy after each; the saves, memories and the Spotify login were
  still there. Then to c0fae96, this hardening, at 22:02 (exit 0, ~4 min; `.env: nada a mudar`,
  `data/` made private): `bmo.sh diag` ok, with the adventure progress and the Spotify player
  ready; the rollback target is 0693915. No rollback yet.
- **P13 ◐** `bmo.sh restart` without music: answering in 3 s, the screen back in 5 s. On
  c0fae96 (22:05): the screen back 4 s after `bmo.sh restart`.
- Also: `bmo.sh kiosk restart` twice in a row after the lock fix, the screen back in 5 s and
  2 s. Spotify's Widevine module was in the kiosk profile a minute after the first boot.
- Also: Ollama with the local model, measured with the music on (raspberry-pi.md §3a): no
  throttling, 72.2 °C at most after 5 min of answers back to back, no audio error, the screen and
  the backend as fast as without it.
