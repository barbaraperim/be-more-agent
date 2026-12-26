"""Restoring as one transaction (docs/backup.md, "Restoring").

A restore replaces four parts of BMO's data, which must always belong to the same backup:

    db       assistant/assistant.db   memories (copied in with SQLite's backup API: one step)
    prefs    assistant/preferences.json   BMO's own settings
    game     the game folder          saves, game settings, last slot, acknowledged milestones
    photos   the photos folder        the photos and their index

Everything new is extracted, checked and fsynced first, next to each live part
(``.restore-new-<name>``). Then, with the stores locked:

1. the **journal** (``.restore-journal.json`` in the backups folder) is written atomically:
   which parts, whether each existed, state ``applying``. Nothing changed before this;
2. part by part: the live one is kept aside (``.restore-old-<name>``: renamed for files and
   folders, a fsynced snapshot for the database), the new one put in its place;
3. the journal becomes ``committed`` (atomically): the restore is done and durable;
4. only then the old parts are removed, the restore is recorded (``.last-restore.json``, so a
   screen that reloaded learns about it), and the journal is removed.

``recover`` (every start, and before any backup operation) reads the journal and finishes the
transaction one way or the other: **not committed** → every part goes back to how it was (an
``old`` that exists is always the previous content); **committed** → the old parts are
removed. Each step can run again after an interruption, so recovery itself can be cut short
and continue on the next start. Paths are never read from the journal: each part's paths
follow from the configured folders.
"""

from __future__ import annotations

import contextlib
import json
import logging
import os
import shutil
import sqlite3
import time
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.backup.archive import (
    MARKER,
    BackupError,
    DataDirs,
    Hold,
    _fsync_dir,
    _fsync_file,
    fsync_tree,
    snapshot_sqlite,
)
from app.saves.store import atomic_write

log = logging.getLogger(__name__)

JOURNAL = ".restore-journal.json"
LAST = ".last-restore.json"
ORDER = ("db", "prefs", "game", "photos")
_SQLITE_SIDECARS = ("-journal", "-wal", "-shm")


def reached(point: str) -> None:
    """Each step of a restore and of its recovery passes here (fault-injection tests stop
    BMO at any of them); nothing happens in production."""


@dataclass(frozen=True)
class Part:
    key: str
    live: Path
    sqlite: bool = False

    def _beside(self, tag: str) -> Path:
        return self.live.with_name(f".restore-{tag}-{self.live.name}")

    @property
    def new(self) -> Path:
        return self._beside("new")

    @property
    def old(self) -> Path:
        return self._beside("old")

    @property
    def discard(self) -> Path:
        return self._beside("discard")


def parts(dirs: DataDirs) -> dict[str, Part]:
    return {
        "db": Part("db", dirs.db, sqlite=True),
        "prefs": Part("prefs", dirs.assistant / "preferences.json"),
        "game": Part("game", dirs.game),
        "photos": Part("photos", dirs.photos),
    }


# --- small, repeatable file operations --------------------------------------------------------


def _exists(path: Path) -> bool:
    return path.exists() or path.is_symlink()


def _remove(path: Path) -> None:
    """Gone, whatever it is (raises if it cannot be removed: recovery will try again)."""
    if path.is_dir() and not path.is_symlink():
        shutil.rmtree(path)
    elif _exists(path):
        path.unlink()


def remove_db_file(path: Path) -> None:
    for p in (path, *(path.with_name(path.name + s) for s in _SQLITE_SIDECARS)):
        _remove(p)


def _move(src: Path, dst: Path) -> None:
    os.replace(src, dst)
    _fsync_dir(dst.parent)


def _sqlite_copy(src: Path, live: Path) -> None:
    """``src``'s content into the live database: one SQLite transaction (WAL), durable when it
    returns. The live connection sees it on its next read."""
    source = sqlite3.connect(f"file:{src}?mode=ro", uri=True)
    try:
        target = sqlite3.connect(f"file:{live}?mode=rw", uri=True, timeout=30)
        try:
            target.execute("PRAGMA synchronous=FULL")
            source.backup(target)
        finally:
            target.close()
    finally:
        source.close()


def _sqlite_keep(live: Path, old: Path) -> None:
    """A complete, fsynced copy of the live database at ``old``, or nothing there."""
    tmp = old.with_name(old.name + ".tmp")
    remove_db_file(tmp)
    snapshot_sqlite(live, tmp)
    _move(tmp, old)


def prepare_db(path: Path) -> None:
    """The extracted memories: readable, not newer than this BMO, brought up to the current
    schema (so putting them in place is a single step), one standalone file, fsynced."""
    from app.assistant.db import SCHEMA_VERSION, migrate

    try:
        conn = sqlite3.connect(str(path))
        try:
            version = conn.execute("PRAGMA user_version").fetchone()[0]
            ok = conn.execute("PRAGMA quick_check").fetchone()[0]
            if ok != "ok":
                raise BackupError("corrupt", "memories")
            conn.execute("SELECT count(*) FROM memories").fetchone()
            if version > SCHEMA_VERSION:
                raise BackupError("incompatible", "memories from a newer version")
            migrate(conn)
            conn.execute("PRAGMA journal_mode=DELETE")
        finally:
            conn.close()
    except sqlite3.DatabaseError as exc:
        raise BackupError("corrupt", "memories") from exc
    _fsync_file(path)


def stage_target(dirs: DataDirs) -> Callable[[str], Path]:
    """Where each entry of a backup is extracted: next to the live part it will replace."""
    ps = parts(dirs)

    def target(name: str) -> Path:
        top, _, rest = name.partition("/")
        if top in ("game", "photos"):
            return ps[top].new / rest
        if name == "assistant/assistant.db":
            return ps["db"].new
        if name == "assistant/preferences.json":
            return ps["prefs"].new
        raise BackupError("unexpected_file", "name outside the layout")

    return target


def clear_staging(dirs: DataDirs) -> None:
    """Remove what an extraction left (only while no journal exists)."""
    for p in parts(dirs).values():
        if p.sqlite:
            remove_db_file(p.new)
        else:
            _remove(p.new)


def staged(dirs: DataDirs) -> list[str]:
    """The parts that have something new waiting (in restore order)."""
    return [k for k, p in parts(dirs).items() if _exists(p.new)]


def fsync_staging(dirs: DataDirs) -> None:
    for p in parts(dirs).values():
        if p.new.is_dir():
            fsync_tree(p.new)
        _fsync_dir(p.live.parent)


# --- the journal --------------------------------------------------------------------------------


def _write_journal(root: Path, journal: dict[str, Any]) -> None:
    atomic_write(root / JOURNAL, json.dumps(journal))


def _read_journal(root: Path) -> dict[str, Any] | None:
    path = root / JOURNAL
    if not _exists(path):
        return None
    try:
        data = json.loads(path.read_text("utf-8"))
    except (OSError, ValueError):
        data = None
    items = data.get("items") if isinstance(data, dict) else None
    valid = (
        isinstance(data, dict)
        and data.get("state") in ("applying", "committed")
        and isinstance(items, list)
        and all(
            isinstance(i, dict) and i.get("key") in ORDER and isinstance(i.get("hadLive"), bool)
            for i in items
        )
    )
    if valid:
        assert isinstance(data, dict)
        return data
    # Written atomically, so this takes a failing card. What is on disk still tells: an
    # ``old`` part that exists is the previous content. Put those back.
    log.error("backup: the restore journal is unreadable; restoring what was kept aside")
    return {"id": None, "state": "applying", "items": [{"key": k, "hadLive": True} for k in ORDER]}


def pending(root: Path) -> bool:
    """A restore that did not finish (journal or the older marker)."""
    return _exists(root / JOURNAL) or _exists(root / MARKER)


def last_restore(root: Path) -> str | None:
    """The id of the last restore that completed (the screen compares it with its own)."""
    try:
        data = json.loads((root / LAST).read_text("utf-8"))
    except (OSError, ValueError):
        return None
    value = data.get("id") if isinstance(data, dict) else None
    return value if isinstance(value, str) else None


# --- doing, undoing, finishing ----------------------------------------------------------------


def _items(dirs: DataDirs, journal: dict[str, Any]) -> Iterator[tuple[Part, bool]]:
    ps = parts(dirs)
    for item in journal["items"]:
        yield ps[item["key"]], item["hadLive"]


def _do(p: Part) -> None:
    if p.sqlite:
        _sqlite_keep(p.live, p.old)
        reached("db:kept")
        _sqlite_copy(p.new, p.live)
        reached("db")
        return
    if _exists(p.live):
        _move(p.live, p.old)
        reached(f"{p.key}:kept")
    _move(p.new, p.live)
    reached(p.key)


def _undo(p: Part, had_live: bool) -> None:
    if p.sqlite:
        if _exists(p.old):  # complete by construction (renamed into place when whole)
            _sqlite_copy(p.old, p.live)
        return
    if _exists(p.old):
        if _exists(p.live):
            _remove(p.discard)
            _move(p.live, p.discard)
        _move(p.old, p.live)
    elif not had_live and _exists(p.live) and not _exists(p.new):
        _remove(p.discard)  # the part did not exist before: the one there is the restored one
        _move(p.live, p.discard)


def rollback(dirs: DataDirs, root: Path, journal: dict[str, Any]) -> None:
    """Every part back to how it was before the restore (repeatable)."""
    done = list(_items(dirs, journal))
    for p, had_live in reversed(done):
        _undo(p, had_live)
        reached(f"undo:{p.key}")
    for p, _ in done:
        if p.sqlite:
            remove_db_file(p.old)  # the live database has the previous content again
    _remove(root / JOURNAL)
    _fsync_dir(root)
    reached("undone")
    for p, _ in done:
        _remove(p.discard)
        if p.sqlite:
            remove_db_file(p.new)
        else:
            _remove(p.new)


def finish(dirs: DataDirs, root: Path, journal: dict[str, Any]) -> None:
    """A committed restore: drop what was kept aside, record it, end the journal."""
    for p, _ in _items(dirs, journal):
        if p.sqlite:
            remove_db_file(p.old)
            remove_db_file(p.new)
        else:
            _remove(p.old)
            _remove(p.new)
        _remove(p.discard)
        reached(f"clean:{p.key}")
    if isinstance(journal.get("id"), str):
        stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        atomic_write(root / LAST, json.dumps({"id": journal["id"], "at": stamp}))
    _remove(root / JOURNAL)
    _fsync_dir(root)
    reached("done")


@contextlib.contextmanager
def _nothing() -> Iterator[None]:
    yield


def apply(
    dirs: DataDirs,
    root: Path,
    keys: Iterable[str],
    *,
    restore_id: str,
    safety_backup: str | None = None,
    hold: Hold = _nothing,
    after_swap: Callable[[], None] = lambda: None,
) -> None:
    """Put the staged parts ``keys`` in place as one transaction (module docstring). Returns
    once committed; raises (after putting everything back) if it could not commit."""
    if pending(root):
        raise BackupError("recovering", "a restore did not finish")
    ps = parts(dirs)
    chosen = [ps[k] for k in ORDER if k in set(keys)]
    for p in chosen:
        if not _exists(p.new):
            raise BackupError("restore_failed", f"{p.key} not staged")
        _set_aside_orphan(p.old)
        _remove(p.discard)
    root.mkdir(parents=True, exist_ok=True)
    journal: dict[str, Any] = {
        "journal": 1,
        "id": restore_id,
        "state": "applying",
        "safetyBackup": safety_backup,
        "items": [{"key": p.key, "hadLive": _exists(p.live)} for p in chosen],
    }
    with hold():
        _write_journal(root, journal)  # if this fails, nothing changed
        try:
            reached("journal")
            for p in chosen:
                _do(p)
            journal["state"] = "committed"
            _write_journal(root, journal)
        except Exception:
            log.warning("backup: restore failed while applying; putting everything back")
            rollback(dirs, root, journal)
            raise
        # Committed: from here on the restore stands, whatever fails.
        try:
            reached("committed")
            after_swap()
        except Exception:
            log.exception("backup: after the commit")
    try:
        finish(dirs, root, journal)
    except Exception:
        # What is left is removed on the next start (the journal says committed).
        log.warning("backup: cleanup after the restore failed; retried on start", exc_info=True)


def recover(dirs: DataDirs, root: Path, *, hold: Hold = _nothing) -> str | None:
    """Finish a restore cut short: ``"rolled_back"``, ``"completed"``, or None (there was
    none). Repeatable; raises if the card refuses (the journal stays for the next try)."""
    journal = _read_journal(root)
    with hold():
        if journal is None:
            return "rolled_back" if _legacy_recover(root) else None
        if journal["state"] == "committed":
            finish(dirs, root, journal)
            return "completed"
        rollback(dirs, root, journal)
        return "rolled_back"


def sweep(dirs: DataDirs, root: Path) -> None:
    """With no restore under way: remove what an interrupted run left behind. A kept-aside
    part with no journal should never exist; if one does, it is renamed, never deleted."""
    if pending(root):
        return
    for p in parts(dirs).values():
        if p.sqlite:
            remove_db_file(p.new)
            remove_db_file(p.old.with_name(p.old.name + ".tmp"))
        else:
            _remove(p.new)
        _remove(p.discard)
        _set_aside_orphan(p.old)
    for leftover in (root / (JOURNAL + ".tmp"), root / (LAST + ".tmp")):
        _remove(leftover)


def _set_aside_orphan(path: Path) -> None:
    if not _exists(path):
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    target = path.with_name(path.name.replace(".restore-old-", ".restore-orphan-", 1) + f"-{stamp}")
    log.warning("backup: %s had no journal; kept as %s", path.name, target.name)
    _move(path, target)


def _legacy_recover(root: Path) -> bool:
    """The marker of BMO versions before the journal (folder swaps only)."""
    marker = root / MARKER
    try:
        plan = json.loads(marker.read_text("utf-8"))
    except (OSError, ValueError):
        return False
    if not isinstance(plan, list):
        plan = []
    for item in reversed(plan):
        if not isinstance(item, dict) or not isinstance(item.get("live"), str):
            continue
        live, old = Path(item["live"]), Path(str(item.get("old", "")))
        if not old.name.startswith(f".{live.name}.before-restore-") or old.parent != live.parent:
            continue  # only the names that version used, next to the live folder
        if old.exists():
            if live.exists():
                shutil.rmtree(live)
            os.replace(old, live)
        elif not item.get("hadOld", True) and live.exists():
            shutil.rmtree(live)
        _fsync_dir(live.parent)
    marker.unlink(missing_ok=True)
    _fsync_dir(root)
    return True
