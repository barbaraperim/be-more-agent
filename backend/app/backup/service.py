"""Making and restoring backups from BMO's own screen (docs/backup.md).

Destinations are referred to by id, never by a path from the request: ``internal``
(``data/backups/`` on the microSD, a stepping stone) and ``usb:<name>`` for each USB drive
mounted under the configured roots (``/media/<user>/<name>``), into ``BMO-backups/``. Nothing
goes to the network.

Restoring is two steps, like turning BMO off: ``prepare`` checks the file completely and
returns what it holds plus a one-time token; only ``confirm`` with it (after a button press on
the screen) changes anything. Then, with no game, conversation, photo or shutdown under way:

1. the current data is saved as a backup first (``bmo-antes-de-restaurar-<date>.zip``);
2. the backup is extracted next to the live data and checked again file by file; the
   memories are checked and brought up to the current schema there;
3. with the stores locked, the memories, BMO's preferences, the game folder and the photos
   are put in place as **one transaction** (``journal.py``): a power cut at any moment leaves,
   after the next start, either everything as it was or everything restored.

**One operation at a time, in its own task.** Each operation (create, check, restore) runs in
a task of its own, not in the HTTP request: a screen that reloads or disconnects does not
stop it (``asyncio.shield``, like turning BMO off). Work on files runs in a thread, and a
thread is never abandoned: even if the task is cancelled, it waits until the thread really
ended before removing anything or letting another operation start. ``status`` tells a screen
that came back what is under way and how the last operation ended; ``wait_idle`` (turning
BMO off, stopping the service) waits for the real end.
"""

from __future__ import annotations

import asyncio
import contextlib
import errno
import logging
import re
import secrets
import shutil
import sqlite3
import threading
import time
from collections.abc import Awaitable, Callable, Iterator
from contextlib import ExitStack
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, TypeVar

from app.assistant.db import SCHEMA_VERSION
from app.backup import archive, journal
from app.backup.archive import BackupError, DataDirs

log = logging.getLogger(__name__)

FOLDER = "BMO-backups"  # on a USB drive
NAME = re.compile(r"^bmo-(backup|antes-de-restaurar)-\d{8}-\d{6}(-\d+)?\.zip$")
_USB_NAME = re.compile(r"^[^/\x00]{1,64}$")
T = TypeVar("T")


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
    """What must not write while a backup takes its still copy or a restore swaps the data
    (the stores' own locks), and the album's cache to forget after a restore."""

    saves: threading.Lock
    photos: threading.Lock
    reset_photos: Callable[[], None] = lambda: None
    others: tuple[threading.Lock, ...] = field(default_factory=tuple)


def _size(path: Path) -> int:
    try:
        return path.stat().st_size
    except OSError:
        return 0


def _io_code(exc: OSError, default: str) -> str:
    if exc.errno in (errno.ENOSPC, errno.EDQUOT):
        return "no_space"
    return default


class BackupService:
    def __init__(
        self,
        dirs: DataDirs,
        backups_dir: Path,
        *,
        db: Callable[[], sqlite3.Connection | None],
        locks: Locks,
        busy_reason: Callable[[], str | None] = lambda: None,
        stopping: Callable[[], bool] = lambda: False,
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
        self._stopping = stopping
        self.usb_roots = usb_roots or []
        self.require_mount = require_mount
        self.keep_internal = keep_internal
        self.token_ttl_s = token_ttl_s
        self._clock = clock
        self._task: asyncio.Task[dict[str, Any]] | None = None
        self._pending: _Pending | None = None
        self.phase = "idle"  # idle | creating | checking | restoring
        self.progress = 0.0
        self.job: dict[str, str] | None = None  # {"id", "action"} while one runs
        self.last: dict[str, Any] | None = None  # how the last create/restore ended
        self.restore_id = journal.last_restore(self.root)

    # --- state ----------------------------------------------------------------------------

    @property
    def busy(self) -> bool:
        return self.phase != "idle"

    @property
    def needs_recovery(self) -> bool:
        """A restore that did not finish and could not be finished yet."""
        return not self.busy and journal.pending(self.root)

    def status(self) -> dict[str, Any]:
        return {
            "phase": self.phase,
            "progress": round(self.progress, 2),
            "job": self.job,
            "last": self.last,
            "restoreId": self.restore_id,
            "awaitingConfirmation": self._pending is not None
            and self._pending.expires > self._clock(),
        }

    async def wait_idle(self) -> None:
        """Until the operation under way has really finished, threads included (before
        turning off or stopping). Waiting never cancels it."""
        task = self._task
        if task is not None and not task.done():
            await asyncio.wait({task})

    def recover_on_start(self) -> bool:
        """Finish a restore cut short (put everything back, or complete it), then drop what
        an interrupted run left behind. True if a restore was found unfinished."""
        try:
            outcome = journal.recover(self.dirs, self.root, hold=self._hold)
        except Exception:
            # The card refused: the journal stays, and every operation tries again first.
            log.exception("backup: could not finish an interrupted restore yet")
            return True
        self._recovered(outcome)
        try:
            self._sweep()
        except OSError:
            log.warning("backup: could not clean leftovers", exc_info=True)
        return outcome is not None

    def _recovered(self, outcome: str | None) -> None:
        if outcome is None:
            return
        self._locks.reset_photos()
        if outcome == "completed":
            self.restore_id = journal.last_restore(self.root)
            log.warning("backup: an interrupted restore was completed")
            self.last = {"action": "restore", "id": self.restore_id, "ok": True}
        else:
            log.warning("backup: an interrupted restore was rolled back")
            self.last = {"action": "restore", "ok": False, "error": "restore_failed"}

    def _sweep(self) -> None:
        journal.sweep(self.dirs, self.root)
        if self.root.is_dir():
            for pattern in (".restore-new-*", ".bmo-backup-*.tmp", ".bmo-snapshot-*"):
                for p in self.root.glob(pattern):  # also what older versions left here
                    shutil.rmtree(p, ignore_errors=True) if p.is_dir() else p.unlink(
                        missing_ok=True
                    )
        for dest in self._usb():
            with contextlib.suppress(OSError):
                if dest.folder.is_dir():
                    for p in dest.folder.glob(".bmo-backup-*.tmp"):
                        p.unlink(missing_ok=True)

    @contextlib.contextmanager
    def _hold(self) -> Iterator[None]:
        """The stores' locks (always in this order)."""
        with ExitStack() as stack:
            for lock in (self._locks.saves, self._locks.photos, *self._locks.others):
                stack.enter_context(lock)
            yield

    # --- running one operation --------------------------------------------------------------

    def _refusal(self, *, restore: bool = False) -> dict[str, Any] | None:
        if self._stopping():
            return {"ok": False, "error": "busy", "reason": "shutdown"}
        if restore:
            reason = self._busy_reason()
            if reason:
                return {"ok": False, "error": "busy", "reason": reason}
        if self.busy:
            return {"ok": False, "error": "busy"}
        return None

    def _launch(
        self, phase: str, action: str, body: Callable[[str], Awaitable[dict[str, Any]]]
    ) -> Awaitable[dict[str, Any]]:
        """Start ``body`` in its own task (synchronously, so no second one can slip in)."""
        job_id = secrets.token_hex(8)
        self.phase, self.progress, self.job = phase, 0.0, {"id": job_id, "action": action}
        task = asyncio.get_running_loop().create_task(self._run(job_id, action, body))
        self._task = task
        # The request may go away (screen reloaded, client gone): the task keeps going.
        return asyncio.shield(task)

    async def _run(
        self, job_id: str, action: str, body: Callable[[str], Awaitable[dict[str, Any]]]
    ) -> dict[str, Any]:
        failed = "restore_failed" if action == "restore" else "write_failed"
        try:
            result = await body(job_id)
        except BackupError as exc:
            result = {"ok": False, "error": exc.code}
        except OSError as exc:
            log.warning("backup: %s failed", action, exc_info=True)
            result = {"ok": False, "error": _io_code(exc, failed)}
        except asyncio.CancelledError:
            # Only when the service itself is torn down: every thread has ended by now.
            done = action == "restore" and journal.last_restore(self.root) == job_id
            if done:
                self.restore_id = job_id
            if action != "prepare":
                self.last = {"action": action, "id": job_id, "ok": done}
                if not done:
                    self.last["error"] = "cancelled"
            raise
        except Exception:
            log.exception("backup: %s failed", action)
            result = {"ok": False, "error": failed}
        finally:
            self.phase, self.progress, self.job = "idle", 0.0, None
        if action != "prepare":
            self.last = {"action": action, "id": job_id, **result}
        return result

    async def _thread(self, fn: Callable[..., T], /, *args: Any, **kwargs: Any) -> T:
        """``fn`` in a worker thread, awaited to its real end: if the task is cancelled
        meanwhile, it still waits for the thread, then lets the cancellation through."""
        fut = asyncio.ensure_future(asyncio.to_thread(fn, *args, **kwargs))
        interrupted = False
        while not fut.done():
            try:
                await asyncio.wait({fut})
            except asyncio.CancelledError:
                interrupted = True
        if interrupted:
            if not fut.cancelled() and fut.exception() is not None:
                log.warning("backup: work ended with an error after a cancel", exc_info=True)
            raise asyncio.CancelledError
        return fut.result()

    def _progress(self, low: float, high: float) -> Callable[[float], None]:
        def report(fraction: float) -> None:
            self.progress = low + (high - low) * min(1.0, max(0.0, fraction))

        return report

    async def _recover_first(self) -> None:
        """A restore that did not finish is finished before anything else is done."""
        if not journal.pending(self.root):
            return
        try:
            outcome = await self._thread(journal.recover, self.dirs, self.root, hold=self._hold)
        except Exception as exc:
            log.exception("backup: could not finish an interrupted restore")
            raise BackupError("recovering", "the card refused") from exc
        self._recovered(outcome)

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
                try:
                    if self.require_mount and not m.is_mount():
                        continue
                except OSError:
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
            try:  # a drive may go away while it is listed
                if not d.folder.is_dir():
                    continue
                found = sorted(d.folder.iterdir(), reverse=True)
            except OSError:
                continue
            for p in found:
                try:
                    if not (NAME.match(p.name) and p.is_file() and not p.is_symlink()):
                        continue
                    size = p.stat().st_size
                except OSError:
                    continue
                out.append(
                    {
                        "id": f"{d.id}/{p.name}",
                        "name": p.name,
                        "destination": d.id,
                        "label": d.label,
                        "sizeBytes": size,
                        "beforeRestore": p.name.startswith("bmo-antes-de-restaurar"),
                    }
                )
        return out

    def _backup_path(self, backup_id: str) -> Path:
        dest_id, _, name = backup_id.rpartition("/")
        if not NAME.match(name):
            raise BackupError("not_found", "name")
        p = self._dest(dest_id).folder / name
        try:
            if not p.is_file() or p.is_symlink():
                raise BackupError("not_found", "file")
        except OSError as exc:
            raise BackupError("not_found", "file") from exc
        return p

    def storage(self) -> dict[str, Any]:
        files = archive.collect(self.dirs)
        try:
            free: int | None = shutil.disk_usage(self.dirs.game.parent).free
        except OSError:
            free = None
        return {
            "freeBytes": free,
            "adventures": sum(1 for n, _ in files if n.endswith("/save.json")),
            "adventuresBytes": sum(_size(p) for n, p in files if n.startswith("game/")),
            "photos": sum(
                1
                for n, _ in files
                if re.match(r"^photos/[^/]+\.(jpg|png)$", n) and ".thumb." not in n
            ),
            "photosBytes": sum(_size(p) for n, p in files if n.startswith("photos/")),
            "memoriesBytes": _size(self.dirs.db),
            "backups": len(self.list_backups()),
            "usb": [d.json() for d in self._usb()],
        }

    # --- create ---------------------------------------------------------------------------

    async def create(self, dest_id: str) -> dict[str, Any]:
        refusal = self._refusal()
        if refusal:
            return refusal
        return await self._launch("creating", "create", lambda job: self._create(dest_id))

    async def _create(self, dest_id: str) -> dict[str, Any]:
        await self._recover_first()
        dest = self._dest(dest_id)
        path, size = await self._create_into(dest, "bmo-backup", (0.0, 1.0))
        return {"ok": True, "name": path.name, "destination": dest.id, "sizeBytes": size}

    async def _create_into(
        self, dest: Destination, prefix: str, span: tuple[float, float]
    ) -> tuple[Path, int]:
        has_db = self._db() is not None
        return await self._thread(self._write_backup, dest, prefix, has_db, span)

    def _write_backup(
        self, dest: Destination, prefix: str, has_db: bool, span: tuple[float, float]
    ) -> tuple[Path, int]:
        """In a worker thread, start to end (the still copy is removed by ``create``)."""
        try:
            dest.folder.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            raise BackupError(_io_code(exc, "write_failed"), "folder") from exc
        path = archive.create(
            self.dirs,
            dest.folder,
            work_dir=self.root,
            db=self.dirs.db if has_db else None,
            db_version=SCHEMA_VERSION if has_db else None,
            prefix=prefix,
            hold=self._hold,
            progress=self._progress(*span),
        )
        size = path.stat().st_size
        if dest.kind == "internal":
            self._prune(dest.folder)
        return path, size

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
        refusal = self._refusal()
        if refusal:
            return refusal
        self._pending = None
        return await self._launch("checking", "prepare", lambda job: self._prepare(backup_id))

    async def _prepare(self, backup_id: str) -> dict[str, Any]:
        await self._recover_first()
        path = self._backup_path(backup_id)
        manifest = await self._thread(archive.verify, path, progress=self._progress(0.0, 1.0))
        await self._thread(self._check_space, manifest)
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
        need = sum(e["size"] for e in manifest["files"])  # computed, never the declared total
        current = sum(_size(p) for _, p in archive.collect(self.dirs))
        db = _size(self.dirs.db)
        try:
            free = shutil.disk_usage(self.dirs.game.parent).free
        except OSError as exc:
            raise BackupError("no_space", "unknown") from exc
        # The extracted copy, the safety backup of what is there now, the memories kept
        # aside during the swap, and a margin.
        if free < need * 1.1 + (current + db) * 1.1 + db + 20_000_000:
            raise BackupError("no_space", f"{need + current} bytes needed")

    async def confirm(self, token: str) -> dict[str, Any]:
        pending, self._pending = self._pending, None
        if pending is None or not secrets.compare_digest(pending.token, token):
            return {"ok": False, "error": "not_confirmed"}
        if pending.expires <= self._clock():
            return {"ok": False, "error": "expired"}
        refusal = self._refusal(restore=True)
        if refusal:
            return refusal
        return await self._launch("restoring", "restore", lambda job: self._restore(job, pending))

    async def _restore(self, job_id: str, pending: _Pending) -> dict[str, Any]:
        await self._recover_first()
        manifest = await self._thread(
            archive.verify, pending.path, progress=self._progress(0.0, 0.15)
        )  # again: it may be on a USB stick
        if manifest["files"] != pending.manifest["files"]:
            raise BackupError("changed", "the file changed")
        await self._thread(self._check_space, manifest)
        # 1. What is here now, first.
        safety, _ = await self._create_into(
            self.destinations()[0], "bmo-antes-de-restaurar", (0.15, 0.45)
        )
        has_db = self._db() is not None
        try:
            # 2. Extract next to the live data, check everything again.
            keys = await self._thread(self._stage, pending, has_db)
            self.progress = 0.9
            # 3. One transaction.
            await self._thread(
                journal.apply,
                self.dirs,
                self.root,
                keys,
                restore_id=job_id,
                safety_backup=safety.name,
                hold=self._hold,
                after_swap=self._locks.reset_photos,
            )
        finally:
            if not journal.pending(self.root):
                await self._thread(journal.clear_staging, self.dirs)
        self.restore_id = job_id
        self.progress = 1.0
        log.info("backup: restored (safety copy %s)", safety.name)
        return {"ok": True, "safetyBackup": safety.name, "reload": True, "restoreId": job_id}

    def _stage(self, pending: _Pending, has_db: bool) -> list[str]:
        """In a worker thread: the confirmed backup, extracted and checked, ready to swap."""
        journal.clear_staging(self.dirs)
        ps = journal.parts(self.dirs)
        for key in ("game", "photos"):  # restoring replaces: an empty folder if none
            ps[key].new.mkdir(parents=True)
        archive.extract(
            pending.path,
            journal.stage_target(self.dirs),
            pending.manifest,
            progress=self._progress(0.45, 0.85),
        )
        db = ps["db"]
        if db.new.exists():
            if has_db and self.dirs.db.exists():
                journal.prepare_db(db.new)
            else:  # no memories on this BMO: nothing to put them in
                journal.remove_db_file(db.new)
        journal.fsync_staging(self.dirs)
        return journal.staged(self.dirs)
