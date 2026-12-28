"""Adventure saves as JSON files, written atomically, with rotating backups.

Why JSON files and not SQLite: a save is one small document (a few KB) read once at boot and
written now and then; files need no dependency or schema, stay human-readable for recovery,
and atomic replacement + fsync gives the same crash safety for a single document.

Layout (``<save_dir>``, default ``data/game``; git-ignored)::

    slots/<slot>/save.json          current save
    slots/<slot>/backup-1.json      the previous valid save (updated on every write)
    slots/<slot>/backup-2.json      historical, rotated at most every ``backup_interval`` s
    slots/<slot>/backup-3.json      (or before destructive operations / migrations)
    slots/<slot>/corrupted/*.json   unreadable copies, moved aside, never deleted
    settings.json                   game preferences (separate from adventures)

A write never loses the last good state:

1. the new save goes to ``save.json.tmp``, flushed and fsynced;
2. ``save.json`` is renamed to ``backup-1.json`` (it was valid) — a corrupt one is moved to
   ``corrupted/`` instead, so backups never fill up with bad data;
3. the temp file is renamed over ``save.json``; the directory is fsynced.

A crash between steps leaves either the old ``save.json`` or ``backup-1.json``, and loading
falls back from the primary to the newest valid backup. Renames, not copies: few bytes
written to the Pi's microSD card.

The server only checks what it needs (an object with ``version`` and ``meta.saveId`` /
``meta.revision``); the game validates and migrates the content. It refuses (409):

- a write older than the stored revision of the same adventure (stale async write);
- a write of an older schema over a newer one (a downgraded game must not destroy a save),

unless ``force`` (new adventure, import, restore), which always backs the current one up.
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
from pathlib import Path
from typing import Any

log = logging.getLogger(__name__)

SLOT_PATTERN = re.compile(r"^[a-z0-9_-]{1,32}$")
SOURCE_PATTERN = re.compile(r"^(primary|backup:[1-9])$")


class SaveValidationError(ValueError):
    """The payload is not a save."""


class SaveConflictError(RuntimeError):
    """The stored save is newer than the one being written."""


def _fsync_dir(path: Path) -> None:
    # Makes the renames durable. Not available on every platform (e.g. Windows).
    try:
        fd = os.open(path, os.O_RDONLY)
    except OSError:
        return
    try:
        os.fsync(fd)
    except OSError:
        pass
    finally:
        os.close(fd)


def atomic_write(path: Path, text: str) -> None:
    """Writes ``text`` so that ``path`` holds either the old or the new content, never half."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)
    _fsync_dir(path.parent)


def _parse(text: str | None) -> dict[str, Any] | None:
    if not text:
        return None
    try:
        data = json.loads(text)
    except ValueError:
        return None
    return data if isinstance(data, dict) else None


def _save_id(save: dict[str, Any]) -> object:
    meta = save.get("meta")
    return meta.get("saveId") if isinstance(meta, dict) else None


def validate_save(save: object) -> dict[str, Any]:
    if not isinstance(save, dict):
        raise SaveValidationError("save must be an object")
    version = save.get("version")
    if not isinstance(version, int) or isinstance(version, bool) or version < 1:
        raise SaveValidationError("save.version must be a positive integer")
    meta = save.get("meta")
    if not isinstance(meta, dict) or not isinstance(meta.get("saveId"), str):
        raise SaveValidationError("save.meta.saveId is required")
    revision = meta.get("revision")
    if not isinstance(revision, int) or isinstance(revision, bool) or revision < 0:
        raise SaveValidationError("save.meta.revision must be a non-negative integer")
    return save


class SaveFileStore:
    def __init__(
        self,
        root: Path,
        *,
        backups: int = 3,
        backup_interval: float = 600.0,
        max_bytes: int = 1_000_000,
        clock: Any = time.time,
    ) -> None:
        self.root = Path(root)
        self.backups = backups
        self.backup_interval = backup_interval
        self.max_bytes = max_bytes
        self._clock = clock
        self._lock = threading.Lock()

    # --- paths ---------------------------------------------------------------------------------

    def _slot_dir(self, slot: str) -> Path:
        if not SLOT_PATTERN.match(slot):
            raise SaveValidationError(f"invalid slot {slot!r}")
        return self.root / "slots" / slot

    def _file(self, slot: str, source: str) -> Path:
        if not SOURCE_PATTERN.match(source):
            raise SaveValidationError(f"invalid source {source!r}")
        d = self._slot_dir(slot)
        if source == "primary":
            return d / "save.json"
        return d / f"backup-{source.split(':')[1]}.json"

    @staticmethod
    def _read(path: Path) -> str | None:
        try:
            return path.read_text(encoding="utf-8")
        except FileNotFoundError:
            return None
        except (OSError, UnicodeDecodeError):
            return ""  # unreadable: reported as a (corrupt) candidate

    # --- reading -------------------------------------------------------------------------------

    def load(self, slot: str) -> list[dict[str, str | None]]:
        """Primary first, then backups newest → oldest, as stored (the game validates them)."""
        sources = ["primary", *(f"backup:{i}" for i in range(1, self.backups + 1))]
        with self._lock:
            return [{"source": s, "text": self._read(self._file(slot, s))} for s in sources]

    def list_slots(self) -> list[dict[str, Any]]:
        slots_dir = self.root / "slots"
        if not slots_dir.is_dir():
            return []
        out = []
        dirs = [p for p in slots_dir.iterdir() if p.is_dir() and SLOT_PATTERN.match(p.name)]
        for d in sorted(dirs):
            data = _parse(self._read(d / "save.json"))
            meta = data.get("meta") if data else None
            if not (d / "save.json").exists() and not any(d.glob("backup-*.json")):
                continue
            out.append(
                {
                    "slot": d.name,
                    "savedAt": meta.get("savedAt") if isinstance(meta, dict) else None,
                    "backups": sum(
                        1 for i in range(1, self.backups + 1) if (d / f"backup-{i}.json").exists()
                    ),
                }
            )
        return out

    # --- writing -------------------------------------------------------------------------------

    def write(
        self,
        slot: str,
        save: object,
        *,
        reason: str = "autosave",
        backup: bool = False,
        force: bool = False,
    ) -> dict[str, Any]:
        data = validate_save(save)
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        if len(text.encode("utf-8")) > self.max_bytes:
            raise SaveValidationError("save too large")
        d = self._slot_dir(slot)
        primary = d / "save.json"
        with self._lock:
            d.mkdir(parents=True, exist_ok=True)
            current_text = self._read(primary)
            current = _parse(current_text)
            if current is not None and not force:
                self._guard(current, data)
            if current_text == text:
                return self._result(data)
            # 1. the new content, durable, next to the primary
            tmp = primary.with_name("save.json.tmp")
            with open(tmp, "w", encoding="utf-8") as f:
                f.write(text)
                f.flush()
                os.fsync(f.fileno())
            # 2. keep the previous valid save; never let a corrupt one into the backups. Another
            #    adventure (a new game, a restored copy) never overwrites the last backup of the
            #    one before it: the backups rotate first, on the switch and on the write after.
            if current is not None:
                incoming_id = data["meta"]["saveId"]
                switching = _save_id(current) != incoming_id or self._holds_other(
                    d / "backup-1.json", incoming_id
                )
                if backup or force or switching or self._backup_due(d):
                    self._rotate(d)
                os.replace(primary, d / "backup-1.json")
            elif current_text is not None:
                self._quarantine_file(d, primary, "primary")
            # 3. publish
            os.replace(tmp, primary)
            _fsync_dir(d)
        log.debug("saved slot %s (%s) revision %s", slot, reason, data["meta"]["revision"])
        return self._result(data)

    def restore(self, slot: str, source: str) -> dict[str, Any]:
        """Makes a backup the current save (the current one is backed up first)."""
        if source == "primary":
            raise SaveValidationError("choose a backup")
        data = _parse(self._read(self._file(slot, source)))
        if data is None:
            raise SaveValidationError(f"{source} is not readable")
        return self.write(slot, data, reason="restore", backup=True, force=True)

    def quarantine(self, slot: str, source: str) -> bool:
        """Moves an unreadable copy to ``corrupted/`` (kept for debugging, never deleted)."""
        path = self._file(slot, source)
        with self._lock:
            if not path.exists():
                return False
            self._quarantine_file(self._slot_dir(slot), path, source)
            _fsync_dir(path.parent)
        return True

    # --- settings ------------------------------------------------------------------------------

    def load_settings(self) -> dict[str, Any] | None:
        return _parse(self._read(self.root / "settings.json"))

    def write_settings(self, settings: object) -> None:
        if not isinstance(settings, dict):
            raise SaveValidationError("settings must be an object")
        text = json.dumps(settings, ensure_ascii=False, separators=(",", ":"))
        if len(text) > 20_000:
            raise SaveValidationError("settings too large")
        with self._lock:
            atomic_write(self.root / "settings.json", text)

    # --- internals -----------------------------------------------------------------------------

    @staticmethod
    def _guard(current: dict[str, Any], incoming: dict[str, Any]) -> None:
        stored_version = current.get("version")
        if isinstance(stored_version, int) and stored_version > incoming["version"]:
            raise SaveConflictError("the stored save is from a newer game version")
        meta = current.get("meta")
        if not isinstance(meta, dict) or meta.get("saveId") != incoming["meta"]["saveId"]:
            return
        stored_revision = meta.get("revision")
        if isinstance(stored_revision, int) and stored_revision > incoming["meta"]["revision"]:
            raise SaveConflictError("a newer revision is already saved")

    def _holds_other(self, path: Path, save_id: str) -> bool:
        """The file is a valid save of another adventure."""
        other = _parse(self._read(path))
        return other is not None and _save_id(other) != save_id

    def _backup_due(self, d: Path) -> bool:
        stamp = d / ".backup-at"
        try:
            last = float(stamp.read_text())
        except (OSError, ValueError):
            last = 0.0
        return self._clock() - last >= self.backup_interval

    def _rotate(self, d: Path) -> None:
        """backup-2 → backup-3, backup-1 → backup-2 (renames). backup-1 is refilled next."""
        for i in range(self.backups, 1, -1):
            older = d / f"backup-{i - 1}.json"
            if older.exists() and _parse(self._read(older)) is not None:
                os.replace(older, d / f"backup-{i}.json")
        (d / ".backup-at").write_text(str(self._clock()))

    def _quarantine_file(self, d: Path, path: Path, source: str) -> None:
        target_dir = d / "corrupted"
        target_dir.mkdir(exist_ok=True)
        name = f"{int(self._clock() * 1000)}-{source.replace(':', '-')}.json"
        os.replace(path, target_dir / name)
        log.warning("moved unreadable save %s to %s", path, target_dir / name)

    @staticmethod
    def _result(data: dict[str, Any]) -> dict[str, Any]:
        meta = data["meta"]
        return {"revision": meta["revision"], "savedAt": meta.get("savedAt")}
