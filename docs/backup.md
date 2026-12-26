# Backups: "Meus dados"

> "BMO vai guardar uma cópia das nossas aventuras. Assim elas podem viajar para outro cartão
> de memória."

Configurações → **Meus dados**: Criar backup, Restaurar backup, Informações sobre
armazenamento, Voltar. All by the buttons, all on BMO itself. Code:
`backend/app/backup/` (`archive.py`: the file and its checks; `service.py`: destinations,
restore), `backend/app/api/data.py`, `frontend/src/features/settings/data.ts`.

## What a backup holds

A plain ZIP, `bmo-backup-<date>-<time>.zip`:

| In the ZIP                                                           | From                                                                                                          |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `manifest.json`                                                      | see below                                                                                                     |
| `game/slots/<slot>/save.json`                                        | each adventure's current save                                                                                 |
| `game/settings.json`, `active-slot.json`, `acknowledged.json`        | game preferences, last slot, BMO's notes                                                                      |
| `photos/index.json`, `photos/<id>.jpg\|png`, `photos/<id>.thumb.jpg` | the album                                                                                                     |
| `assistant/assistant.db`                                             | memories (a consistent copy, SQLite's online backup API, so a write in progress never leaves half a database) |
| `assistant/preferences.json`                                         | BMO's own settings (when to rest; docs/rest-mode.md)                                                          |

**Never in a backup**: Spotify tokens (`spotify.json`), API keys and `.env`, web search
settings, usage counters, Wi-Fi passwords (NetworkManager keeps them, outside BMO's data),
the frontend build, models, dependencies, caches, temp files, and the saves' own history
(`backup-1..3.json`, `corrupted/`). The adventure projection (`summary.json`) is not copied
either: the next save brings a fresh one (docs/adventure.md).

The manifest: `format` (1), `app` (protocol version, build commit), `createdAt` (UTC),
`encrypted: false`, `files` (path, size, SHA-256 of each), `totalBytes`, `schemas`
(`assistantDb`: the memory schema version; `saves`: each slot's save version).

> **The ZIP is not encrypted, and it is not password protected.** Whoever has the file can
> see the photos, read the memories and the saves. The screen says so before a backup is
> made. The checksums detect a damaged file, not a tampered one: they prove integrity, not
> authenticity.

### Where it goes

- **A USB drive** plugged into BMO (preferred): each drive mounted under
  `BMO_BACKUP_USB_ROOTS` (default `/media/{user}` and `/run/media/{user}`, where the
  desktop's automounter puts them) is offered by name; backups go into `BMO-backups/` on it.
- **BMO's own card** (`BMO_BACKUP_DIR`, default `data/backups/`): handy before swapping cards
  with a computer, useless if the card dies. The last 5 are kept (older ones are deleted;
  never those on a USB drive).

Nothing goes to the network: no endpoint serves a backup, the photo sharing QR code is not
reused, no cloud. Destinations and backups are named by id (`internal`, `usb:<name>`), never
by a path the request chooses. The API is `screen_only` (BMO's own screen).

### Making one

Built as a hidden temp file in the destination folder, read back and verified completely,
fsynced, then renamed: an unplugged drive or a full card leaves no half backup (the temp file
is removed, and any leftover is cleaned at the next start). Free space is checked first.

## Restoring

Restoring a backup is two steps, like turning BMO off:

1. **Check** (`prepare`): the whole file is verified (below) and the screen shows what it
   holds ("Cópia de 01/12/2026: 2 aventuras, 14 fotos e as memórias"). Nothing changes.
2. **Confirm**: "Isso troca as aventuras, as fotos e as memórias de agora pelas da cópia.
   BMO guarda uma cópia de agora antes." with **"Ainda não" selected**. Only "Restaurar"
   with the one-time token (60 s; when it runs out BMO asks to check again) goes on.

Then, refused while the game is open, BMO is in a conversation, a photo is being taken or
BMO is turning off:

1. **A safety backup of what is there now** (`bmo-antes-de-restaurar-<date>.zip`, on the
   card): restoring it brings everything back.
2. The file is checked again (it may be on a USB stick that changed) and extracted next to
   the live folders, each file checked against the manifest as it lands.
3. Memories are restored through SQLite's backup API into the live database (one step), and
   an older memory schema is brought up to date (alarms stay removed).
4. With the save and photo stores locked (no write in between), `game/` and `photos/` are
   swapped for the restored ones. A marker records the swap first: if the power goes in the
   middle, the next start puts the previous folders back. The old folders are then removed.
5. The screen forgets the game's browser copies (journals, settings, last slot: they would
   otherwise win over the restored files) and reloads. No restart of the service is needed.

Any failure before the end puts everything back (folders and memories), and says
"BMO não conseguiu restaurar. Tudo continua como estava." Restoring replaces: an adventure
that is not in the backup is gone after it (it is in the safety backup). Memories are left
as they are if the backup has none. Spotify, Wi-Fi and the other settings are untouched.

### What a backup must pass

Nothing on the device changes until all of this passed:

- a readable ZIP; at most 3000 entries, 64 MB per file, 4 GB in total, and no file more than
  200 times smaller compressed than uncompressed (zip bombs);
- every entry name matches the layout above exactly: no absolute paths, no `..`, no
  backslashes, no directories, no symlinks, no duplicates, nothing else (a `spotify.json` or
  `.env` inside a backup is refused, not ignored);
- `manifest.json` present, readable, `format` 1, listing exactly the files in the ZIP, each
  with the right size and SHA-256;
- no memory schema newer than this BMO knows ("Essa cópia é de uma versão mais nova do BMO");
- the memory database opens and passes SQLite's `quick_check`;
- enough free space for the extracted copy plus the safety backup.

Each refusal says, in BMO's words, that nothing was changed.

## Limits

- No encryption and no password: keep the drive somewhere safe. If a password is ever
  needed, it must use an established tool (e.g. age, or an encrypted filesystem on the
  drive), never something written for BMO.
- Exporting over the network is not offered.
- The USB drive must be mounted by the system (the desktop's automounter in the Pi's kiosk
  session does it); BMO does not mount drives itself, and does not run as root.
- A microSD card that lies about flushing its cache can still lose the last moments before a
  power cut (docs/photos.md).

## Tests

`backend/tests/test_backup.py`: full backup and restore across two "cards", credential and
history exclusion, consistent database copy, USB destination, unknown destinations, no
space, interrupted backup, pruning, corrupted file, checksum mismatch, invalid manifests,
incompatible format and schema, path traversal and unexpected names, symlinks and
directories, zip bombs, duplicates, ids that try to become paths, the token (once, in time,
cancel), activities that block a restore, a file changed after the check, a failure during
the swap (everything back), a power cut during the swap (rolled back on start), an older
memory schema, a broken memory database, and the API (screen only, no file served).
`frontend/src/features/settings/data.test.ts`: the screens and their buttons.

Pending physical validation: a real USB drive on the Pi (automount path, FAT32/exFAT, pulling
it out during a backup), and a restore onto a fresh card.
