"""Making and restoring backups from BMO's own screen (docs/backup.md).

Destinations are referred to by id, never by a path from the request: ``internal``
(``data/backups/`` on the microSD, a stepping stone) and ``usb:<name>`` for each USB drive
mounted under the configured roots (``/media/<user>/<name>``), into ``BMO-backups/``. Nothing
goes to the network.

Restoring is two steps, like turning BMO off: ``prepare`` checks the file completely and
returns what it holds plus a one-time token; only ``confirm`` with it (after a button press on
the screen) changes anything. Then, with no game, conversation, photo or shutdown under way:

1. the current data is saved as a backup first (``bmo-antes-de-restaurar-<date>.zip``);
2. the backup is extracted next to the live folders and checked again file by file;
3. memories are restored through SQLite's backup API into the live database (one
   transaction) and brought up to the current schema;
4. with the save and photo stores locked, the folders are swapped (a marker records the swap,
   so a power cut is rolled back on the next start), the old ones removed.

Any failure before the end puts everything back as it was.
"""

from __future__ import annotations

import asyncio
import logging
import re
import secrets
import shutil
import sqlite3
import threading
import time
from collections.abc import Callable
from contextlib import ExitStack
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from app.assistant.db import SCHEMA_VERSION, migrate
from app.backup import archive
from app.backup.archive import BackupError, DataDirs
from app.saves.store import atomic_write

log = logging.getLogger(__name__)

FOLDER = "BMO-backups"  # on a USB drive
NAME = re.compile(r"^bmo-(backup|antes-de-restaurar)-\d{8}-\d{6}(-\d+)?\.zip$")
_USB_NAME = re.compile(r"^[^/\x00]{1,64}$")


@dataclass
class Destination:
    id: str
    label: str
    kind: str  # internal | usb
    folder: Path

    def json(self) -> dict[str, Any]:
        try:
            free = shutil.disk_usage(self.folder if self.folder.exists() else self.folder.parent)
            free_b: int | None = free.free
        except OSError:
            free_b = None
        return {"id": self.id, "label": self.label, "kind": self.kind, "freeBytes": free_b}


@dataclass
class _Pending:
    token: str
    path: Path
    manifest: dict[str, Any]
    expires: float


@dataclass
class Locks:
    """What must not write while a restore swaps folders (the stores' own locks)."""

    saves: threading.Lock
    photos: threading.Lock
    reset_photos: Callable[[], None] = lambda: None


class BackupService:
    def __init__(
        self,
        dirs: DataDirs,
        backups_dir: Path,
        *,
        db: Callable[[], sqlite3.Connection | None],
        locks: Locks,
        busy_reason: Callable[[], str | None] = lambda: None,
        usb_roots: list[Path] | None = None,
        require_mount: bool = True,
        keep_internal: int = 5,
        token_ttl_s: float = 60.0,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.dirs = dirs
        self.root = backups_dir
        self._db = db
        self._locks = locks
        self._busy_reason = busy_reason
        self.usb_roots = usb_roots or []
        self.require_mount = require_mount
        self.keep_internal = keep_internal
        self.token_ttl_s = token_ttl_s
        self._clock = clock
        self._lock = asyncio.Lock()
        self._pending: _Pending | None = None
        self.phase = "idle"  # idle | creating | checking | restoring
        self.progress = 0.0
        self.last: dict[str, Any] | None = None

    # --- state ----------------------------------------------------------------------------

    @property
    def busy(self) -> bool:
        return self.phase != "idle"

    def status(self) -> dict[str, Any]:
        return {
            "phase": self.phase,
            "progress": round(self.progress, 2),
            "last": self.last,
            "awaitingConfirmation": self._pending is not None
            and self._pending.expires > self._clock(),
        }

    async def wait_idle(self) -> None:
        """Until a backup or restore under way has finished (before turning off)."""
        async with self._lock:
            pass

    def recover_on_start(self) -> bool:
        """Undo a restore cut short, and drop what an interrupted run left behind."""
        rolled_back = archive.recover(self.root)
        if rolled_back:
            log.warning("backup: an interrupted restore was rolled back")
        for parent in {self.dirs.game.parent, self.dirs.photos.parent, self.root}:
            for p in parent.glob(".restore-new-*"):
                shutil.rmtree(p, ignore_errors=True) if p.is_dir() else p.unlink(missing_ok=True)
        for p in self.root.glob(".bmo-backup-*.tmp"):
            p.unlink(missing_ok=True)
        for dest in self._usb():
            if dest.folder.is_dir():
                for p in dest.folder.glob(".bmo-backup-*.tmp"):
                    p.unlink(missing_ok=True)
        return rolled_back

    # --- where ----------------------------------------------------------------------------

    def _usb(self) -> list[Destination]:
        out = []
        for root in self.usb_roots:
            try:
                mounts = sorted(p for p in root.iterdir() if p.is_dir() and not p.is_symlink())
            except OSError:
                continue
            for m in mounts:
                if not _USB_NAME.match(m.name):
                    continue
                if self.require_mount and not m.is_mount():
                    continue
                out.append(Destination(f"usb:{m.name}", m.name, "usb", m / FOLDER))
        return out

    def destinations(self) -> list[Destination]:
        return [Destination("internal", "Cartão de memória do BMO", "internal", self.root)]

    def all_destinations(self) -> list[Destination]:
        return self.destinations() + self._usb()

    def _dest(self, dest_id: str) -> Destination:
        for d in self.all_destinations():
            if d.id == dest_id:
                return d
        raise BackupError("no_destination", "not found")

    def list_backups(self) -> list[dict[str, Any]]:
        out = []
        for d in self.all_destinations():
            if not d.folder.is_dir():
                continue
            for p in sorted(d.folder.iterdir(), reverse=True):
                if NAME.match(p.name) and p.is_file() and not p.is_symlink():
                    out.append(
                        {
                            "id": f"{d.id}/{p.name}",
                            "name": p.name,
                            "destination": d.id,
                            "label": d.label,
                            "sizeBytes": p.stat().st_size,
                            "beforeRestore": p.name.startswith("bmo-antes-de-restaurar"),
                        }
                    )
        return out

    def _backup_path(self, backup_id: str) -> Path:
        dest_id, _, name = backup_id.rpartition("/")
        if not NAME.match(name):
            raise BackupError("not_found", "name")
        p = self._dest(dest_id).folder / name
        if not p.is_file() or p.is_symlink():
            raise BackupError("not_found", "file")
        return p

    def storage(self) -> dict[str, Any]:
        def size(path: Path, pattern: str = "**/*") -> int:
            if not path.exists():
                return 0
            if path.is_file():
                return path.stat().st_size
            return sum(f.stat().st_size for f in path.glob(pattern) if f.is_file())

        files = archive.collect(self.dirs)
        try:
            free: int | None = shutil.disk_usage(self.dirs.game.parent).free
        except OSError:
            free = None
        return {
            "freeBytes": free,
            "adventures": sum(1 for n, _ in files if n.endswith("/save.json")),
            "adventuresBytes": sum(p.stat().st_size for n, p in files if n.startswith("game/")),
            "photos": sum(
                1
                for n, _ in files
                if re.match(r"^photos/[^/]+\.(jpg|png)$", n) and ".thumb." not in n
            ),
            "photosBytes": sum(p.stat().st_size for n, p in files if n.startswith("photos/")),
            "memoriesBytes": size(self.dirs.db),
            "backups": len(self.list_backups()),
            "usb": [d.json() for d in self._usb()],
        }

    # --- create ---------------------------------------------------------------------------

    async def create(self, dest_id: str) -> dict[str, Any]:
        if self._lock.locked():
            return {"ok": False, "error": "busy"}
        async with self._lock:
            self.phase, self.progress = "creating", 0.0
            try:
                dest = self._dest(dest_id)
                path = await self._create_into(dest, "bmo-backup")
                result = {
                    "ok": True,
                    "name": path.name,
                    "destination": dest.id,
                    "sizeBytes": path.stat().st_size,
                }
            except BackupError as exc:
                result = {"ok": False, "error": exc.code}
            except OSError:
                log.warning("backup: create failed", exc_info=True)
                result = {"ok": False, "error": "write_failed"}
            finally:
                self.phase, self.progress = "idle", 0.0
            self.last = {"action": "create", **result}
            return result

    async def _create_into(self, dest: Destination, prefix: str) -> Path:
        dest.folder.mkdir(parents=True, exist_ok=True)
        snap = dest.folder / f".bmo-backup-db-{secrets.token_hex(4)}.tmp"
        try:
            # The shared connection belongs to the event loop: the copy is made here (small).
            has_db = archive.snapshot_db(self._db(), snap)
            path = await asyncio.to_thread(
                archive.create,
                self.dirs,
                dest.folder,
                db_snapshot=snap if has_db else None,
                db_version=SCHEMA_VERSION if has_db else None,
                prefix=prefix,
                progress=self._set_progress,
            )
        finally:
            snap.unlink(missing_ok=True)
        if dest.kind == "internal":
            self._prune(dest.folder)
        return path

    def _set_progress(self, value: float) -> None:
        self.progress = value

    def _prune(self, folder: Path) -> None:
        backups = sorted(
            (p for p in folder.iterdir() if NAME.match(p.name)),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        for old in backups[self.keep_internal :]:
            old.unlink(missing_ok=True)

    # --- restore --------------------------------------------------------------------------

    async def prepare(self, backup_id: str) -> dict[str, Any]:
        """Check the file completely; changes nothing. A token for ``confirm``."""
        if self._lock.locked():
            return {"ok": False, "error": "busy"}
        async with self._lock:
            self.phase = "checking"
            try:
                path = self._backup_path(backup_id)
                manifest = await asyncio.to_thread(archive.verify, path)
                self._check_space(manifest)
            except BackupError as exc:
                self._pending = None
                return {"ok": False, "error": exc.code}
            finally:
                self.phase = "idle"
            token = secrets.token_urlsafe(16)
            self._pending = _Pending(token, path, manifest, self._clock() + self.token_ttl_s)
            return {
                "ok": True,
                "token": token,
                "expiresInS": int(self.token_ttl_s),
                "backup": archive.describe(manifest),
            }

    def cancel(self) -> None:
        self._pending = None

    def _check_space(self, manifest: dict[str, Any]) -> None:
        need = int(manifest.get("totalBytes") or 0)
        current = sum(p.stat().st_size for _, p in archive.collect(self.dirs))
        if self.dirs.db.exists():
            current += self.dirs.db.stat().st_size
        # The extracted copy, plus the safety backup of what is there now, plus a margin.
        free = shutil.disk_usage(self.dirs.game.parent).free
        if free < need * 1.1 + current * 1.1 + 20_000_000:
            raise BackupError("no_space", f"{need + current} bytes needed")

    async def confirm(self, token: str) -> dict[str, Any]:
        pending, self._pending = self._pending, None
        if pending is None or not secrets.compare_digest(pending.token, token):
            return {"ok": False, "error": "not_confirmed"}
        if pending.expires <= self._clock():
            return {"ok": False, "error": "expired"}
        reason = self._busy_reason()
        if reason:
            return {"ok": False, "error": "busy", "reason": reason}
        if self._lock.locked():
            return {"ok": False, "error": "busy"}
        async with self._lock:
            self.phase, self.progress = "restoring", 0.0
            try:
                result = await self._restore(pending)
            except BackupError as exc:
                result = {"ok": False, "error": exc.code}
            except Exception:
                log.exception("backup: restore failed")
                result = {"ok": False, "error": "restore_failed"}
            finally:
                self.phase, self.progress = "idle", 0.0
            self.last = {"action": "restore", **result}
            return result

    async def _restore(self, pending: _Pending) -> dict[str, Any]:
        manifest = await asyncio.to_thread(archive.verify, pending.path)  # again: USB stick
        if manifest.get("files") != pending.manifest.get("files"):
            raise BackupError("changed", "the file changed")
        self._check_space(manifest)
        # 1. What is here now, first.
        internal = self.destinations()[0]
        safety = await self._create_into(internal, "bmo-antes-de-restaurar")
        self.progress = 0.3
        stage = {
            "game": self.dirs.game.with_name(f".restore-new-{self.dirs.game.name}"),
            "photos": self.dirs.photos.with_name(f".restore-new-{self.dirs.photos.name}"),
            "assistant": self.root / ".restore-new-assistant",
        }
        for p in stage.values():
            shutil.rmtree(p, ignore_errors=True)
            p.mkdir(parents=True)
        db_before = self.root / f".restore-new-db-before-{secrets.token_hex(4)}"
        conn = self._db()
        try:
            # 2. Extract and check again.
            await asyncio.to_thread(archive.extract, pending.path, stage, manifest)
            self.progress = 0.6
            # 3. Memories (if the backup has them; otherwise they stay as they are).
            new_db = stage["assistant"] / "assistant.db"
            restored_db = False
            if new_db.exists() and conn is not None:
                _check_db(new_db)
                archive.snapshot_db(conn, db_before)
                _copy_db(new_db, conn)
                restored_db = True
            prefs = stage["assistant"] / "preferences.json"
            prefs_before = (
                (self.dirs.assistant / "preferences.json").read_text("utf-8")
                if (self.dirs.assistant / "preferences.json").exists()
                else None
            )
            if prefs.exists():
                atomic_write(self.dirs.assistant / "preferences.json", prefs.read_text("utf-8"))
            try:
                # 4. Swap the folders, with nothing writing.
                await asyncio.to_thread(self._swap, stage)
            except BaseException:
                if restored_db and conn is not None:
                    _copy_db(db_before, conn)
                live_prefs = self.dirs.assistant / "preferences.json"
                if prefs.exists() and prefs_before is not None:
                    atomic_write(live_prefs, prefs_before)
                elif prefs.exists():
                    live_prefs.unlink(missing_ok=True)
                raise
            self.progress = 1.0
        finally:
            for p in stage.values():
                shutil.rmtree(p, ignore_errors=True)
            db_before.unlink(missing_ok=True)
        log.info("backup: restored (safety copy %s)", safety.name)
        return {"ok": True, "safetyBackup": safety.name, "reload": True}

    def _swap(self, stage: dict[str, Path]) -> None:
        with ExitStack() as stack:
            stack.enter_context(self._locks.saves)
            stack.enter_context(self._locks.photos)
            try:
                moved = archive.swap_dirs(
                    self.root,
                    [(stage["game"], self.dirs.game), (stage["photos"], self.dirs.photos)],
                )
            except BaseException:
                archive.recover(self.root)
                raise
            archive.commit(self.root, moved)
            self._locks.reset_photos()  # the album reads its new index on next use


def _check_db(path: Path) -> None:
    try:
        src = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        try:
            version = src.execute("PRAGMA user_version").fetchone()[0]
            ok = src.execute("PRAGMA quick_check").fetchone()[0]
            src.execute("SELECT count(*) FROM memories").fetchone()
        finally:
            src.close()
    except sqlite3.DatabaseError as exc:
        raise BackupError("corrupt", "memories") from exc
    if ok != "ok":
        raise BackupError("corrupt", "memories")
    if version > SCHEMA_VERSION:
        raise BackupError("incompatible", "memories from a newer version")


def _copy_db(path: Path, conn: sqlite3.Connection) -> None:
    """``path``'s contents into the live database (one step), then the current schema."""
    src = sqlite3.connect(str(path))
    try:
        src.backup(conn)
    finally:
        src.close()
    migrate(conn)
