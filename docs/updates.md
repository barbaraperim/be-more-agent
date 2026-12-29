# Updates from GitHub (Configurações → Atualizar BMO)

BMO looks for a new version by himself and asks before installing it. Nothing changes on the
device without someone pressing **Atualizar agora**.

## What the person sees

- **On start and every 6 hours**, BMO runs `git fetch` on `main` (the repository is public, no
  credentials). When `main` has new commits, BMO waits until he is free and opens
  **Configurações → Atualizar BMO**. Free means on his face, not talking or recording, no game,
  no backup.
  - The screen shows "Tem uma novidade para o BMO!", today's version and the new one (date ·
    commit), and up to 4 lines of what changed (the merged pull requests' titles).
  - Two choices, with **Depois** selected first. B also means Depois.
- **Depois**: BMO goes back to his face and does not offer that version again by himself. It
  stays in Configurações → Atualizar BMO, marked "nova!" in the menu. A newer version is offered
  as usual.
- **Atualizar agora**: "BMO está se atualizando…". It takes a few minutes (the screen is rebuilt
  on the Pi), with no way out. Then BMO restarts. Back on his face, he says how it went:
  - "BMO se atualizou! Agora ele está na versão mais nova.", with a starry face; or
  - "BMO não conseguiu se atualizar e voltou para a versão de antes.", with a worried face.
- From the menu, **Atualizar BMO** shows the current version and **Procurar de novo**.

## What it never does

- Install without the button, or offer anything on a development computer. The offer needs
  `BMO_DEVICE_MODE=device`, a git clone, `scripts/pi/upgrade.sh` and `systemd-run`.
- Update over local changes, or over commits made on the Pi that GitHub does not have. The
  screen says that a person is needed; a person sorts it out by hand.
- Touch `data/` (saves, photos, memories, logins) or `.env`, or use sudo.

## How it works

| Piece                             | What it does                                                                                                                                                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/app/device/updates.py`   | The check (`fetch`; a fast-forward with no local changes, or "blocked"), the notes, the offer and "Depois" per commit (`data/assistant/updates.json`), the launch, and the message on the next start.                           |
| `Runtime._watch_updates`          | First check 60 s after start, then every `BMO_UPDATE_EVERY_H`. A version found while BMO is busy waits, checked every 30 s.                                                                                                     |
| `/api/update`                     | `GET` status, `POST check`, `dismiss`, `start {commit}`. Screen only (`X-BMO-Local`). `start` installs only the commit the last check found.                                                                                    |
| `scripts/pi/upgrade.sh`           | Runs in its own systemd user unit `bmo-upgrade`, so it survives the backend restart. Checks again, moves `main` to the commit, runs `bmo.sh update`. If that fails, it puts the previous commit back and runs it again.         |
| `~/.local/state/bmo/upgrade.json` | The script's progress: `downloading`, `installing`, `reverting`, then `done` or `failed` with an error. The screen polls it; the backend reads it on start. A "running" phase older than 45 min (a power cut) counts as failed. |

Errors in `upgrade.json`:

- `offline`, `not_found`, `not_on_branch`: GitHub could not be reached, or the commit is not on the branch.
- `diverged`, `local_changes`: code changed on the Pi.
- `update_failed`: the new version did not come up and the old one is back.
- `revert_failed`: going back failed too. Use `bmo.sh rollback` and `bmo.sh logs` by hand.

Logs: `journalctl --user-unit=bmo-upgrade` (in RAM on Raspberry Pi OS: gone after a reboot) and
`bmo.sh logs`.

## Settings (`.env`)

| Variable             | Default  | Meaning                                                     |
| -------------------- | -------- | ----------------------------------------------------------- |
| `BMO_UPDATE_CHECK`   | `auto`   | `auto`: on in device mode; `on`: always check; `off`: never |
| `BMO_UPDATE_BRANCH`  | `main`   | The branch BMO follows                                      |
| `BMO_UPDATE_REMOTE`  | `origin` | The git remote                                              |
| `BMO_UPDATE_EVERY_H` | `6`      | Hours between checks                                        |

Every merge to `main` becomes an update offered on the device (owner's decision, 2026-12-29).
Merge to `main` only what is ready for Luís's BMO.
