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

**Never in a backup**: Spotify tokens (`spotify.json`), the YouTube login (`youtube.json`),
API keys and `.env`, web search settings, usage counters, Wi-Fi passwords (NetworkManager
keeps them, outside BMO's data), the frontend build, models, dependencies, caches, temp
files, and the saves' own history (`backup-1..3.json`, `corrupted/`). The adventure projection (`summary.json`) is not copied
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

First a still copy of the files, taken while the save, photo and adventure stores are locked
(a few milliseconds: hard links on BMO's card, a plain copy if the folders are on another
filesystem), so a save and the game settings, or the album and its index, belong to the same
moment; the memories are copied with SQLite's online backup through their own connection.
Then the ZIP is built as a hidden temp file in the destination folder, read back and verified
completely, fsynced, then renamed: an unplugged drive or a full card leaves no half backup (the
temp file and the still copy are removed by the same thread that used them, and any leftover
is cleaned at the next start). Free space is checked first; running out of it on the way says
so ("Não tem espaço suficiente para isso."), a drive pulled out says "O pendrive ainda está
conectado?".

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
   each live part (`.restore-new-<name>`), every byte checked against the manifest that was
   confirmed, every listed file required, everything fsynced. The memories are checked there
   (`quick_check`) and an older memory schema is brought up to date (alarms stay removed).
   Nothing live has changed yet.
3. **One transaction** (`backend/app/backup/journal.py`), with the save, photo and adventure
   stores locked:
   - the **journal** (`.restore-journal.json` in the backups folder) is written atomically
     (temp file, fsync, rename, fsync of the folder): which parts, whether each existed,
     state `applying`;
   - part by part — the memories (`assistant.db`, copied in with SQLite's backup API: one
     SQLite transaction, the live connection sees it on its next read), BMO's preferences
     (`preferences.json`), the game folder (saves, game settings, last slot, acknowledged
     milestones), the photos folder (photos and index) — the live one is kept aside
     (`.restore-old-<name>`: renamed for files and folders, a complete fsynced copy for the
     database) and the new one put in its place;
   - the journal becomes `committed` (atomically). This is the moment the restore happened.
   - Only then is what was kept aside removed, the restore recorded (`.last-restore.json`:
     its id, for a screen that reloaded) and the journal removed.
4. The screen forgets the game's browser copies (journals, settings, last slot: they would
   otherwise win over the restored files) and reloads. No restart of the service is needed.

A failure while applying puts every part back at once and says "BMO não conseguiu
restaurar. Tudo continua como estava." A failure after the commit does not undo it: what is
left is cleaned on the next start.

**A power cut at any moment.** On every start (and before any backup operation), the journal
is read and the transaction finished one way or the other: not committed → every part goes
back to how it was (a kept-aside part that exists is always the previous content);
committed → the kept-aside parts are removed. Each step can run again, so a power cut during
that recovery just continues on the next start. Paths come from the configured folders,
never from the journal. If the card refuses (I/O errors), the journal stays, every backup
operation answers "BMO ainda está arrumando uma restauração que não terminou" and tries
again, and the diagnostics say so. Restoring replaces: an adventure that is not in the backup
is gone after it (it is in the safety backup). Memories are left as they are if the backup
has none, and so are BMO's preferences (older backups do not have them). Spotify, YouTube,
Wi-Fi and the other settings are untouched.

## One operation at a time

Making, checking and restoring each run in a **task of their own**, not in the HTTP request
(like turning BMO off, docs/power.md): a screen that reloads or disconnects does not stop a
confirmed operation, and the request just waits for it (`asyncio.shield`). The work on files
runs in a thread, and a thread is never abandoned: even if the task is cancelled (only when
the service itself stops), it waits for the thread to really end before removing any temp
file, releasing the stores or letting another operation start. A second operation, while one
runs, is refused ("BMO está ocupado com outra coisa"); a new one during a shutdown too ("BMO
está desligando").

- **Turning off** waits for the operation under way (the `backup` step, critical, up to
  10 min): if it takes longer, the shutdown is called off and BMO stays on, never cut in the
  middle (docs/power.md). Stopping the service waits too (up to 5 min; an unfinished restore
  is recovered on the next start anyway).
- **A screen that comes back**: `GET /api/data/status` gives `phase`, `progress`, `job` (the
  operation under way), `last` (how the last backup or restore ended, with its id) and
  `restoreId` (the last restore that completed). "Meus dados" shows an operation still
  running as running, then its result. On start and every reconnect, the screen compares
  `restoreId` with the last one it saw (`bmo:data:restore-seen` in the browser): a restore that
  ended while it was away makes it forget the game's browser copies once and reload.

### What a backup must pass

Nothing on the device changes until all of this passed:

- a readable ZIP; at most 3000 entries, 64 MB per file, 4 GB in total, and no file more than
  200 times smaller compressed than uncompressed (zip bombs); no encrypted entry, no
  compression other than stored or deflate;
- every entry name matches the layout above exactly: no absolute paths, no `..`, no
  backslashes, no directories, no symlinks, no duplicates, nothing else (a `spotify.json` or
  `.env` inside a backup is refused, not ignored);
- `manifest.json` present, readable (at most 2 MB), `format` 1, with the expected shape: each
  entry a path, a non-negative integer size and a SHA-256, no path listed twice; `totalBytes`
  equal to the sum of the sizes; `schemas` and `createdAt` of the right types (older manifests
  without `schemas`, `totalBytes` or `createdAt` are accepted);
- the manifest lists exactly the files in the ZIP, each with the right size (declared and
  read) and SHA-256 (read in chunks, so a big photo never sits in memory);
- no memory schema newer than this BMO knows ("Essa cópia é de uma versão mais nova do BMO");
- the memory database opens and passes SQLite's `quick_check`;
- enough free space for the extracted copy, the safety backup and the memories kept aside
  (from the sizes in the manifest, never the declared total).

And while extracting, again: the ZIP must still hold exactly the confirmed files with the same
checksums. A file replaced, truncated or with a file missing since the check is "A cópia mudou
enquanto BMO conferia. Nada foi mudado."; a file that vanished (the drive pulled out) is "BMO
não encontrou mais essa cópia."; a full card is "Não tem espaço suficiente para isso.".

Saves are restored byte for byte, whatever their version: the game migrates an older save when
it opens it (docs/save-system.md), and the save store accepts its next, migrated save.

Each refusal says, in BMO's words, that nothing was changed.

## Limits

- No encryption and no password: keep the drive somewhere safe. If a password is ever
  needed, it must use an established tool (e.g. age, or an encrypted filesystem on the
  drive), never something written for BMO.
- Exporting over the network is not offered.
- The USB drive must be mounted by the system (the desktop's automounter in the Pi's kiosk
  session does it); BMO does not mount drives itself, and does not run as root.
- A microSD card that lies about flushing its cache can still lose the last moments before a
  power cut (docs/photos.md); the journal relies on fsync being honest.
- A memory or photo made by voice while a restore runs (after its safety backup) is lost: the
  restore replaces everything. The buttons are blocked on the "working" screen, the voice is
  not.
- A save from a **newer** game version is restored as it is; the game then refuses to
  continue it (it never overwrites a newer save) until the game is updated. The safety backup
  brings the previous state back.
- If the journal itself became unreadable (a failing card), recovery puts back every part that
  was kept aside; after a commit whose cleanup had already started, that could mix parts. The
  journal is only ever replaced atomically, so this takes a card that corrupts written data.
- The data folders are expected to be real folders on BMO's card: a folder that is a symlink
  to elsewhere would be replaced by a real folder on restore.

## Tests

`backend/tests/test_backup.py`: full backup and restore across two "cards", credential and
history exclusion, consistent database copy, USB destination, unknown destinations, no
space, interrupted backup, pruning, corrupted file, checksum mismatch, invalid manifests,
incompatible format and schema, path traversal and unexpected names, symlinks and
directories, zip bombs, duplicates, ids that try to become paths, the token (once, in time,
cancel), activities that block a restore, a file changed after the check, a failure during
the swap (everything back), the older marker of a power cut during the swap (rolled back on
start), an older memory schema, a broken memory database, and the API (screen only, no file
served).

`backend/tests/test_backup_faults.py`: a **power cut at every step** of the transaction (before
the commit: everything as before; after it: everything restored; with a part that did not
exist before), the same with a **real process killed** (`os._exit`) mid-restore, an **error**
at every step (rolled back at once, or kept after the commit), a **recovery cut short** at each
of its own steps and resumed on the next start, an unreadable journal, **BMO starting again**
(the real runtime) on a card with a restore cut short, operations waiting for a recovery the
card refuses, **cancelling** the request or the task during a backup and during an extraction
(the thread finishes, nothing removed under it, no second operation meanwhile, the status
finds the result), **turning off during a backup** (waits; longer than the wait: BMO stays on),
a backup removed, replaced, truncated or missing a file between the check and the extraction,
a full card during a backup and during an extraction, a USB drive pulled out during a backup or
while listing, invalid manifest shapes, sizes that do not match, encrypted entries, and older
saves and manifests. Every recovered state is compared, part by part, with exactly the state
before or exactly the backup.

`frontend/src/features/settings/data.test.ts`: the screens and their buttons; an operation
found running when the screen comes back, its result; forgetting the game's browser copies
once for a restore the screen did not see end.

Pending physical validation (docs/raspberry-pi.md, items 14 and 21): a real USB drive on the
Pi (automount path, FAT32/exFAT, pulling it out during a backup and during the check of a
restore), a restore onto a fresh card, pulling the power at different moments of a restore
(during the safety backup, the extraction and the swap) and checking that after boot the
data is entirely the old or entirely the restored one, reloading the screen during a backup
and a restore, turning off from the screen during a backup, and how long a restore of a full
album takes on the Pi's card.
