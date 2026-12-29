# Release readiness: the physical BMO (version 1.0)

The one place that says how close the device is to being handed over: what is done, what only
exists in code, what was checked on the real Raspberry Pi, and what is left. Details live in the
linked docs; this page only tracks states. **Update it at the end of every session that runs a
check, builds hardware or changes the code.**

Last updated: 2026-12-28 (audit and hardening before the physical integration; code at the merge
of this page's pull request).

## States

| State                                 | Meaning                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------ |
| **DONE**                              | implemented, covered by the automated tests where they apply, and validated on the real Pi |
| **IMPLEMENTED — AWAITING VALIDATION** | the code exists and its automated tests pass (with fakes), but nobody checked it on the Pi |
| **PARTIALLY VALIDATED**               | part of it was checked on the Pi (by a person, with a date); the rest is pending           |
| **PENDING**                           | not built, bought or run yet                                                               |
| **BLOCKED**                           | waits for something outside the code (a part to buy, a decision)                           |
| **DEFERRED**                          | consciously left for after 1.0, with the reason written down                               |

Automated tests never make anything DONE on their own: they use fakes for GPIO, the camera,
nmcli, systemd, logind and the players. A result reported by someone (not seen by the session
writing it) says so.

## 1. Current state (2026-12-28)

Software: **feature freeze.** The RPG, the assistant (voice, wake word, AI providers), Spotify,
YouTube, photos, Wi-Fi, volume, rest, shutdown, backups and the production deploy are built.
BMO runs in production on the Raspberry Pi 5 since 2026-12-28 (systemd user service and
Chromium kiosk, [production.md](production.md)), updated with `git pull` +
`scripts/pi/bmo.sh update`; since 2026-12-28 at 22:02 with this hardening (c0fae96).

Hardware: the Pi 5, the Freenove 5" display, the USB microphone and the speaker run on the
bench. Not done yet: the seven buttons (wiring), the camera module (to buy), portable power (to
decide), the case.

What blocks 1.0: the physical integration (buttons, camera, power, case), the validation
checks H-01…H-21 ([raspberry-pi.md §7a](raspberry-pi.md#7a-pending-validation-h-01h-21)), and
the transfer of ownership ([production.md §8](production.md#8-security-handoff-transferring-the-device)).

## 2. Features

| Feature                                                              | State                             | On the Pi (who, when)                                                                                                                                 | Next check                     | Doc                                                                                    |
| -------------------------------------------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------- |
| Production install: service, linger, kiosk autostart, polkit, policy | DONE                              | installed from the clone, run twice without ✘ (2026-12-28, P1)                                                                                        | —                              | [production.md](production.md)                                                         |
| Update (`git pull` + `bmo.sh update`)                                | DONE                              | three updates, exit 0, healthy after each (2026-12-28, P11)                                                                                           | H-14 (with the data hashes)    | [production.md §4](production.md#4-updating)                                           |
| Rollback (`bmo.sh rollback`)                                         | IMPLEMENTED — AWAITING VALIDATION | not run                                                                                                                                               | H-14                           | [production.md §5](production.md#5-rollback)                                           |
| Boot straight to BMO's face                                          | PARTIALLY VALIDATED               | face 27–32 s around a reboot; the screen connected 17.6 s after the kernel started (17:16:53 boot)                                                    | H-01, row 3                    | [production.md §6](production.md#6-the-kiosk-in-detail)                                |
| Kiosk recovery: Chromium relaunch, one instance, waiting page        | PARTIALLY VALIDATED               | one crash relaunched (P5); one instance ✔ (P6); backend 35 s down (P3)                                                                                | H-03, H-04                     | [production.md §6](production.md#6-the-kiosk-in-detail)                                |
| Maintenance mode, kiosk off                                          | PARTIALLY VALIDATED               | maintenance on/off without a reboot (P9)                                                                                                              | H-06, H-07                     | [production.md §3](production.md#3-day-to-day-scriptspibmosh-on-the-pi)                |
| No screen blanking, no pointer, touch                                | PARTIALLY VALIDATED               | no pointer after a boot (P7); blanking and taps not checked                                                                                           | H-08, H-13                     | [production.md §6](production.md#6-the-kiosk-in-detail)                                |
| Chromium permissions (mic, camera, autoplay only for BMO)            | PARTIALLY VALIDATED               | a throwaway Chromium under the same policy (P4)                                                                                                       | H-09                           | [production.md §1](production.md#1-architecture)                                       |
| Conversation: Groq, Gemini fallback and vision, local commands       | PARTIALLY VALIDATED               | she talked to BMO through the kiosk and got the answer while the provider was still the test one (`mock`, 2026-12-28, row 7); with Groq: not recorded | H-09                           | [assistant.md](assistant.md)                                                           |
| Push-to-talk, speech to text, BMO's voice (Piper + effect)           | PARTIALLY VALIDATED               | the same conversation (row 7); timing and failures not run                                                                                            | H-09, rows 7, 22, 23           | [assistant.md §4a, §4b](assistant.md#4b-voice-output-m2)                               |
| Wake word "Hey BMO" (Configurações → Hey BMO)                        | IMPLEMENTED — AWAITING VALIDATION | not recorded                                                                                                                                          | H-10, row 8                    | [wakeword-training.md](wakeword-training.md)                                           |
| Audio focus (ducking, pausing between voice, Spotify, video, game)   | IMPLEMENTED — AWAITING VALIDATION | not recorded                                                                                                                                          | H-10, H-11, rows 9, 25         | [audio-focus.md](audio-focus.md)                                                       |
| Spotify (QR pairing, the screen's player, music mode)                | PARTIALLY VALIDATED               | plays on the Pi through the screen's player (2026-12-28)                                                                                              | H-11, rows 10, 28              | [spotify.md](spotify.md), [music-mode.md](music-mode.md)                               |
| YouTube video mode (voice, search, menu)                             | PARTIALLY VALIDATED               | reported by her (2026-12-28): sound, ◀ ▶, B, touch                                                                                                    | H-11, row 29                   | [video-mode.md](video-mode.md)                                                         |
| YouTube account (login, her lists)                                   | PARTIALLY VALIDATED               | reported by her (2026-12-28); the login was gone after the next boot (cause unknown)                                                                  | H-11, row 30                   | [video-mode.md](video-mode.md)                                                         |
| The RPG (campaign, minigames, saves)                                 | IMPLEMENTED — AWAITING VALIDATION | not played on the device with the buttons                                                                                                             | H-16, rows 15, 16              | [overworld.md](overworld.md), [save-system.md](save-system.md)                         |
| Saves (atomic, history, refuses an older write)                      | IMPLEMENTED — AWAITING VALIDATION | power cut during a save not run                                                                                                                       | row 21                         | [save-system.md](save-system.md)                                                       |
| Memories (SQLite)                                                    | IMPLEMENTED — AWAITING VALIDATION | not recorded                                                                                                                                          | H-09                           | [assistant.md](assistant.md)                                                           |
| Photos and the album; sharing by QR code                             | IMPLEMENTED — AWAITING VALIDATION | no camera on the Pi yet                                                                                                                               | H-17                           | [photos.md](photos.md)                                                                 |
| Wi-Fi settings                                                       | IMPLEMENTED — AWAITING VALIDATION | not recorded                                                                                                                                          | H-12, row 11                   | [network.md](network.md)                                                               |
| Volume                                                               | IMPLEMENTED — AWAITING VALIDATION | not recorded                                                                                                                                          | row 5 (Configurações → Volume) | [manual-de-uso.md](manual-de-uso.md)                                                   |
| Rest mode                                                            | PARTIALLY VALIDATED               | rested by himself; the diagnostics report real backlight control                                                                                      | row 13                         | [rest-mode.md](rest-mode.md)                                                           |
| Safe shutdown and reboot from the screen or by voice                 | IMPLEMENTED — AWAITING VALIDATION | not run                                                                                                                                               | H-20, row 12                   | [power.md](power.md)                                                                   |
| Backups ("Meus dados") and restore                                   | IMPLEMENTED — AWAITING VALIDATION | no backup made on the Pi yet                                                                                                                          | H-15, row 14                   | [backup.md](backup.md)                                                                 |
| Diagnostics (`bmo.sh status`, `diag`)                                | DONE                              | used after every update (row 2 ✔)                                                                                                                     | —                              | [raspberry-pi.md §6](raspberry-pi.md#6-diagnostics)                                    |
| Physical buttons: GPIO adapter, `bmo.sh buttons`                     | IMPLEMENTED — AWAITING VALIDATION | the adapter opens its seven lines (lgpio, pull-up) and `bmo.sh buttons` reads them; nothing wired                                                     | H-16, row 5 (procedure §2b)    | [raspberry-pi.md §2](raspberry-pi.md#2-wiring-the-buttons)                             |
| Camera module (Picamera2)                                            | BLOCKED                           | the module is not bought                                                                                                                              | H-17                           | [photos.md](photos.md)                                                                 |
| Offline: face, game, photos, buttons                                 | IMPLEMENTED — AWAITING VALIDATION | not run                                                                                                                                               | H-02, row 24                   | [assistant.md §3d](assistant.md#3d-offline-behavior)                                   |
| Offline voice (whisper.cpp, Ollama)                                  | PARTIALLY VALIDATED               | installed on the Pi by hand (2026-12-28); Ollama's speed, heat and load measured with the music on; not yet heard through the kiosk without internet  | H-02, row 24                   | [raspberry-pi.md §3a](raspberry-pi.md#3a-optional-offline-voice-whispercpp-and-ollama) |
| Portable power                                                       | BLOCKED                           | not chosen                                                                                                                                            | H-18                           | [raspberry-pi.md §1a](raspberry-pi.md#1a-power-and-the-usb-ports)                      |
| Case                                                                 | PENDING                           | —                                                                                                                                                     | assembly (§5)                  | `hardware/`                                                                            |
| Security and transfer of ownership                                   | PENDING                           | audit done (findings in production.md §8); nothing changed on the device                                                                              | H-21                           | [production.md §8](production.md#8-security-handoff-transferring-the-device)           |

Removed on purpose: alarms and timers (2026-12-24, e283b70).

### Changed on 2026-12-28, awaiting validation on the Pi

Fixes from the pre-integration audit, covered by automated tests (with fakes; several were
shown to fail before the fix). On the Pi since 2026-12-28 at 22:02 (c0fae96). The last column:
✔ checked there that night, ◐ partly, ☐ still needs the device in use (a conversation, the
buttons), — does not apply:

| Change                                                                                                                                                                                                                                             | How to check it on the Pi                                                                                                                                                | On the Pi (2026-12-28)                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| The network reaches only real photo share pages (a crafted `/share/…/../` path served the screen and its files)                                                                                                                                    | from another machine: `curl -s -o /dev/null -w '%{http_code}\n' 'http://bmo.local:8000/share/a/%2e%2e/%2e%2e/'` → `403` (no connection at all with `BMO_HOST=127.0.0.1`) | ✔ from the PC: `403` for that path, for `/` and for `/api/health`                                                                            |
| Logs keep the path, never the query (searches, OAuth codes); httpx's request lines are off                                                                                                                                                         | after a search by voice, `bmo.sh logs` shows `?…`                                                                                                                        | ◐ no query in the logs since the update (one `GET /?…`) and no httpx request line from the new backend; no voice search yet                  |
| The GPIO adapter's fallback is visible: health `hardwareActive`, a production warning, `bmo.sh status` ("botões físicos"), `bmo.sh diag`, `GET /api/device/buttons`, `bmo.sh buttons`                                                              | `bmo.sh status` says "GPIO real"; `bmo.sh buttons` (H-16)                                                                                                                | ✔ `bmo.sh status`: "GPIO real"; `bmo.sh buttons`: the seven lines, all released (none wired)                                                 |
| Triangle: a hold timer from a previous press can no longer fire START; the adapter cancels it when it stops                                                                                                                                        | H-16 (tap, hold, quick taps)                                                                                                                                             | ☐ needs the buttons                                                                                                                          |
| A button held when the backend connection drops is released on the screen                                                                                                                                                                          | with the buttons wired: in the RPG, hold ▶ and run `bmo.sh restart`: the character stops                                                                                 | ☐ needs the buttons                                                                                                                          |
| `BMO_REST_AFTER_MIN` in `.env` no longer stops the backend from starting                                                                                                                                                                           | only if it is set; the service starts                                                                                                                                    | — not set on the Pi                                                                                                                          |
| `.env`, its backups and `data/` stay private to the user (install and update)                                                                                                                                                                      | `stat -c '%a %n' .env data` → `600`, `700`                                                                                                                               | ✔ `.env` and its six backups `600`, `data` `700`                                                                                             |
| The Spotify login is synced to disk before it counts                                                                                                                                                                                               | row 21 (power cut)                                                                                                                                                       | ☐ row 21                                                                                                                                     |
| `install.sh --admin` also adds the user to `gpio` and `video`                                                                                                                                                                                      | `id` lists both                                                                                                                                                          | ✔ `id` lists both (already there before the update)                                                                                          |
| An answer interrupted to talk (A, the triangle, "Hey BMO") no longer runs its action                                                                                                                                                               | "abre o jogo", then A (or "Hey BMO") while BMO answers: the game stays closed                                                                                            | ☐ needs a conversation                                                                                                                       |
| Long answers are no longer cut at 45 s (safety timer up to 180 s)                                                                                                                                                                                  | "conta uma história comprida": BMO finishes it                                                                                                                           | ☐ needs a conversation                                                                                                                       |
| A stuck Piper is a normal error: the screen switches to its fallback voice                                                                                                                                                                         | hard to provoke; logs show `timeout`                                                                                                                                     | ☐                                                                                                                                            |
| Video voice controls with only the menu on the screen: "não tem nenhum vídeo aberto na tela"                                                                                                                                                       | ◀ on the face, then "pausa o vídeo"                                                                                                                                      | ☐ needs a conversation                                                                                                                       |
| B discards a recording made in the music or video mode                                                                                                                                                                                             | music mode, tap the triangle, then B: nothing is sent, the mode closes                                                                                                   | ☐ needs the buttons                                                                                                                          |
| The screen's Spotify player starts again after a new QR code, and leaves within 15 s after a disconnect                                                                                                                                            | QR with another account; `curl -fsS -X POST http://127.0.0.1:8000/api/spotify/disconnect`                                                                                | ☐                                                                                                                                            |
| A Spotify QR code no longer stays on the screen (hiding a video) after a backend restart: the screen drops it when it reconnects                                                                                                                   | "BMO, conecta o Spotify", then `bmo.sh restart`: when BMO's face comes back, no QR code                                                                                  | ✔ 22:05: the QR code up (`POST /api/spotify/pair`), `bmo.sh restart`: the screen back 4 s later with BMO's face and no QR code (screenshots) |
| An answer the local model gives first (offline) may take `OLLAMA_TIMEOUT_S` (90 s), not `BMO_AI_TIMEOUT_S` (20 s): the first one after a boot and the longest ones are no longer cut with "a resposta está demorando demais"; the cloud keeps 20 s | H-02: the first local answer after the boot comes in full                                                                                                                | ☐ H-02                                                                                                                                       |
| `httpx` declared as a runtime dependency (it arrived only through `google-genai`)                                                                                                                                                                  | `bmo.sh update` ends healthy                                                                                                                                             | ✔ `bmo.sh update` exit 0 (~4 min), healthy                                                                                                   |

## 3. Automated tests

On the 2026-12-28 hardening branch, in a worktree (last run: with main 9b702e3 merged in, the
Spotify QR code fix and the local model's time limit):

- `make test`: backend **1006 passed**, 2 skipped, **1 failed**:
  `test_provider_switching_needs_no_other_change` needs `google-genai`, which is not installed
  in the PC's venv (it fails the same way without this change; the Pi installs it). Frontend
  **1310 passed**, 1 skipped.
- `make lint` and `make build`: exit 0. `bash -n` on `install.sh`, `bmo.sh`, `kiosk.sh`: ok
  (shellcheck is not installed there).
- Before the hardening: backend 977 passed, frontend 1299 passed. The new tests use fakes (GPIO,
  players, Piper, the network): they never count as a check on the Pi.

What they cover and what they do not: [production.md §10](production.md#10-tests-what-was-run-where).
Tests that need the real device are the checks of §4.

## 4. Validation on the Raspberry Pi (H-01…H-21)

Procedure, commands and pass criteria: [raspberry-pi.md §7a](raspberry-pi.md#7a-pending-validation-h-01h-21).
Write the observed result and the date there, and the state here.

| ID   | Check                                       | State               | Note                                                      |
| ---- | ------------------------------------------- | ------------------- | --------------------------------------------------------- |
| H-01 | Cold start after a safe shutdown            | PARTIALLY VALIDATED | a boot after an orderly shutdown, not timed from power-on |
| H-02 | Start without internet                      | PENDING             | offline voice installed (raspberry-pi.md §3a)             |
| H-03 | Repeated Chromium crashes                   | PENDING             | one crash relaunched (P5)                                 |
| H-04 | Backend down for a long time                | PENDING             | 35 s down recovered (P3)                                  |
| H-05 | Backend restart during music or video       | PENDING             |                                                           |
| H-06 | Maintenance mode survives a reboot          | PENDING             | on/off without a reboot works (P9)                        |
| H-07 | Kiosk off survives a reboot                 | PENDING             |                                                           |
| H-08 | No unexpected screen blanking               | PENDING             |                                                           |
| H-09 | Conversation with the AI through the kiosk  | PENDING             | done only with the test provider                          |
| H-10 | Wake word during music and video            | PENDING             |                                                           |
| H-11 | Spotify and YouTube in the kiosk            | PARTIALLY VALIDATED | YouTube login across a reboot not validated               |
| H-12 | Changing the Wi-Fi network                  | PENDING             |                                                           |
| H-13 | Touchscreen without a mouse                 | PENDING             |                                                           |
| H-14 | Update and rollback keep the data           | PARTIALLY VALIDATED | updates only (the last: c0fae96, 2026-12-28 22:02)        |
| H-15 | Backup and restore                          | PENDING             |                                                           |
| H-16 | The seven physical buttons                  | PENDING             | needs the wiring (§5); `bmo.sh buttons` runs              |
| H-17 | The camera module                           | BLOCKED             | module not bought                                         |
| H-18 | Temperature and power with every peripheral | BLOCKED             | power not chosen, case not built                          |
| H-19 | Long-run stability (24 h)                   | PENDING             |                                                           |
| H-20 | Safe shutdown and power on                  | PENDING             |                                                           |
| H-21 | Security and transfer of ownership          | PENDING             | her decisions (production.md §8)                          |

The full device checklist (rows 1–30) is [raspberry-pi.md §7b](raspberry-pi.md#7b-device-checklist-rows-130):
row 2 ✔; rows 1, 3, 4, 7, 13, 28, 29, 30 partly run; the rest pending.

## 5. Checklists

### Assembly

- [ ] Decide the portable power ([raspberry-pi.md §1a](raspberry-pi.md#1a-power-and-the-usb-ports)); then complete the
      manual's section 3 (charging).
- [ ] Buy the camera module; connect it with the Pi off; `bmo.sh update` detects it (H-17).
- [ ] Buttons one at a time on the breadboard ([raspberry-pi.md §2b](raspberry-pi.md#2b-bringing-up-the-buttons-one-at-a-time)),
      then the final wiring.
- [ ] The case: display, speaker, microphone, camera, buttons, ventilation, the charging port.
- [ ] Inside the case: `bmo.sh status` (botões físicos: GPIO real), `bmo.sh diag` without ✘,
      `bmo.sh buttons` for all seven, H-18.

### Validation

- [ ] H-01…H-21 run, each with its observed result and date ([raspberry-pi.md §7a](raspberry-pi.md#7a-pending-validation-h-01h-21)).
- [ ] The rest of rows 1–30 run or consciously skipped ([raspberry-pi.md §7b](raspberry-pi.md#7b-device-checklist-rows-130)).
- [ ] The YouTube login re-tested across a reboot (it was gone once, cause unknown).

### Delivery

- [ ] The final code on the Pi (`git pull` + `bmo.sh update`), its commit noted here.
- [ ] A backup on a USB drive, kept apart ([production.md §8a](production.md#8a-before-anything-a-backup)).
- [ ] Transfer of ownership done or consciously skipped step by step ([production.md §8](production.md#8-security-handoff-transferring-the-device)).
- [ ] `bmo.sh status` and `bmo.sh diag` without warnings.
- [ ] The manual ([manual-de-uso.md](manual-de-uso.md)) complete, the charger and cables with BMO.

## 6. Known limitations

Each one is either accepted for 1.0 or listed as pending; none is a data-loss or security
problem known today.

- **Offline voice** was installed by hand on this Pi, not by `install.sh` (a new SD card needs
  [raspberry-pi.md §3a](raspberry-pi.md#3a-optional-offline-voice-whispercpp-and-ollama) again).
  The local model is slow and weak: ~12 s to the first word when it is not loaded, ~21 s after
  a boot, and its answers are often wrong or odd. `ollama pull` does not work on this home
  network (IPv6 is announced but dead); the model was fetched over IPv4.
- **YouTube login after a boot:** gone once on 2026-12-28, cause unknown (left as is that day). The token
  file is written without a sync to disk (`app/video/account.py`); the Spotify one now is.
- **Audio and media, found by the 2026-12-28 review and not changed** (no user-visible fix
  without new messages, or larger than a hardening change):
  - when a cloud provider stalls (slow, not offline), its fallback is never reached: the
    provider's own timeout equals the whole wait (`BMO_AI_TIMEOUT_S`, 20 s), so BMO says it
    took too long instead of trying the next one;
  - the wake word starting and stopping in quick succession (changing screens fast) can race:
    the microphone may stay open, or BMO may say it could not turn the microphone on;
  - the microphone level redraws the screen very often while recording (CPU on the Pi not
    measured);
  - YouTube's short rate limits are treated as the daily quota (an hour without search);
  - a temporary error from Google ends a YouTube login in progress (ask for a new code);
  - Spotify Free accounts get the "offline" line in music mode (Premium is required anyway);
  - music asked for while a video is open (or resumed from the phone) plays together with the
    video, from the code review (not seen on the Pi): pause one of them;
  - a new QR code with the same Spotify account also restarts the screen's player, so a song
    playing on BMO stops; an account change through the browser login (no QR code) is not
    noticed: `bmo.sh kiosk restart`;
  - internal, low impact: the Spotify SDK's loader can wait forever if its script never calls
    back (the player then never starts until a reload); deferred actions run inside the
    WebSocket handler.
- **Logs** are kept in RAM by Raspberry Pi OS (gone after a reboot), by choice.
- **Backups** are not encrypted ([backup.md](backup.md)).
- **Local requests**: some actions (Spotify disconnect, music controls) accept any program on the
  Pi itself, not only BMO's screen; nothing on the network reaches them.
- **Third-party scripts at runtime:** the Spotify Web Playback SDK and the YouTube iframe API load
  from their sites when used.
- **The repository is public**, with the story's ending and a personal e-mail in the commits
  ([production.md §8](production.md#8-security-handoff-transferring-the-device)).

## 7. Version 1.0 is ready when

1. Every feature of §2 is DONE, or DEFERRED with a written reason (the camera may be DEFERRED by
   her decision).
2. H-01…H-21 are passed on the device as it will be handed over: in the case, on its final
   power, with the final code.
3. `make test`, `make lint` and `make build` pass on the commit installed on the Pi, and
   `bmo.sh diag` shows no ✘ and no warning there.
4. No open problem that loses data, breaks a main use (face, voice, game, music, video, photos)
   or weakens the security of the device or her accounts.
5. The transfer of ownership is done (H-21) and the delivery checklist (§5) is complete.
