# BMO in production: service, kiosk, maintenance

How BMO runs as an appliance on the Raspberry Pi. One backend process serves both the API and
the built screen. The Chromium kiosk opens it full screen, comes back by itself, and can be put
in maintenance or rolled back without a keyboard on the device. Hardware, wiring and the
installer's steps are in [raspberry-pi.md](raspberry-pi.md); this page covers running and
looking after it.

**Status (2026-12-28):** everything below passes the automated tests and was checked in a
headless Chrome (§10). None of it has run on the Pi yet. The Pi is still on `make dev`, and
switching it to production (§2) is the first real test.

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
matches), the connected screens, and `warnings`. A warning means a mock or a simulation is still
on in production (`BMO_LLM_PROVIDER=mock`, `BMO_DEVICE_MODE=browser` on a Pi, a missing
`frontend/dist`...). The same warnings are logged at start and shown in `make diag` under
_Produção_. They never stop the backend.

## 2. First install on the Pi (from the git clone)

The Pi already has the clone in `~/be-more-agent`, `.env`, linger and the polkit rule. Today it
runs `make dev`. On the Pi, in a terminal (keyboard or SSH):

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

`bmo.sh` refuses to change anything off a Raspberry Pi, so a development computer never gets
BMO's service, kiosk or permissions (`status`, `logs` and `diag` still work there). It never
runs `git pull` or touches git credentials, and never uses sudo outside `install`, `admin` and
`uninstall --admin`.

## 4. Updating

**Git clone (the Pi today):** a person decides when.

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
- **Touch.** No pinch zoom, no swipe back. The labwc touch mapping is the system's, untouched.
- **Screen blanking.** The installer runs `raspi-config nonint do_blanking 1`. `make diag`
  warns if a `swayidle` is running. BMO's own rest mode dims the backlight on purpose
  ([rest-mode.md](rest-mode.md)).
- **Logs.** `journalctl -t bmo-kiosk` has the loop's decisions and Chromium's output. Not
  `journalctl --user`: Raspberry Pi OS keeps the journal in RAM (`Storage=volatile`), with no
  per-user file. The logs are gone after a reboot.
- **Flags it never uses:** `--no-sandbox`, `--disable-web-security`, `--remote-debugging-*`,
  certificate or insecure-origin overrides. A test enforces this (`tests/test_kiosk.py`).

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

Real shutdown and reboot are only on the screen (▶ → Energia, with confirmation) or with
`sudo reboot`. No script here shuts the device down.

## 8. Security handoff checklist

Before giving BMO away. Each line is checked on the Pi by a person. Nothing here is done
automatically: removing access is never automatic.

- [ ] **Pi password:** the `bmo` user still has the password used during development. Change it
      (`passwd`), or keep SSH off: `sudo systemctl disable --now ssh`.
- [ ] **SSH:** password logins are on, and `~/.ssh/authorized_keys` does not exist. Either turn
      SSH off, or add a key and set `PasswordAuthentication no` (in
      `/etc/ssh/sshd_config.d/`, with a backup).
- [ ] **GitHub access from the Pi:** the clone uses `git@github.com:…`, so a key on the Pi can
      read the repository. Remove that deploy key in GitHub (or the key on the Pi) if it should
      not keep access. No `~/.git-credentials` or `gh` login was found (2026-12-28).
- [ ] **API keys:** in `~/be-more-agent/.env` only (mode 600, git-ignored, never in the bundle:
      a test scans for this). Decide whether the gift keeps your Groq, Gemini and Tavily keys
      (and their free quotas), or rotate them and put new ones in.
- [ ] **Spotify:** the paired account's tokens are in `data/`. Unpair it ("Meus dados", or
      revoke the app in the Spotify account) if it should not stay.
- [ ] **sudo:** it asks for a password on this Pi (checked 2026-12-28; no `NOPASSWD`). Keep it so.
      BMO needs no sudo at runtime: polkit covers Wi-Fi and power for this user only.
- [ ] **Network exposure:** `BMO_HOST=0.0.0.0` with `BMO_LAN_ACCESS=share_only` exposes only the
      photo share pages (`/share/...`) on the Wi-Fi. `BMO_LAN_ACCESS=all` must not be left on.
- [ ] **Backups:** "Meus dados" backups are not encrypted ([backup.md](backup.md)). Whoever holds
      the USB drive can read the photos and memories.
- [ ] **Public repository:** the repository and the GitHub Pages build are public and contain
      the story's ending, and the commits carry a personal e-mail address. Decide before sharing
      links.
- [ ] **Chromium policy:** `bmo-kiosk.json` affects every Chromium profile on the Pi, but names
      only BMO's own address. `bmo.sh uninstall --admin` removes it.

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

- **Not run on the Pi yet:** a power cut, an offline start, the 90 s state (checked on a PC),
  update and rollback, an hour idle, a restart with music playing, a talk with BMO through the
  kiosk.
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
  `--autoplay-policy` flag did ([video-mode.md](video-mode.md) measured it with the flag). Check
  that a video starts with sound on the Pi (checklist row 29).
- **Removed:** alarms and timers were removed on 2026-12-24 (e283b70).

## 10. Tests: what was run where

| Kind                                   | What                                                                                                                                                                                                                                                                                      | Result       |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Automated (pytest)                     | `tests/test_production.py` (serving, caching, types, fallback, warnings, diagnostics), `tests/test_kiosk.py` (the real `kiosk.sh` with a fake Chromium and backend), `tests/test_pi_scripts.py` (`install.sh`, `build-frontend.sh`, `bmo.sh` on a fake Pi, including a real git rollback) | pass         |
| Automated (vitest)                     | `src/device/kiosk.test.ts` (pointer only on the production kiosk)                                                                                                                                                                                                                         | pass         |
| Unit file                              | `systemd-analyze --user verify` on the rendered unit (systemd 249: `RestartSteps` ignored there, supported on the Pi's 257)                                                                                                                                                               | pass         |
| Browser (headless Chrome 158, 800×480) | the production build from the backend; the waiting page opening BMO when the backend comes up; the 90 s state; maintenance; a non-local address refused; no pointer; no scroll; headers; SIGTERM in ≤ 5.2 s with a stalled client                                                         | 17/17        |
| Hardware                               | Pi 5, 2026-12-28: §11 (results after the table); [raspberry-pi.md §7](raspberry-pi.md#7-physical-checklist-raspberry-pi-5)                                                                                                                                                                | partial: §11 |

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
  no translate bubble and no arrow.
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
- **P13 ◐** `bmo.sh restart` without music: answering in 3 s, the screen back in 5 s.
- Also: `bmo.sh kiosk restart` twice in a row after the lock fix, the screen back in 5 s and
  2 s. Spotify's Widevine module was in the kiosk profile a minute after the first boot.
