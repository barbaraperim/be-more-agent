"""BMO's backups: a plain ZIP with a manifest (docs/backup.md).

What goes in (and nothing else):

    manifest.json                      format, app version, date, files, sizes, SHA-256, schemas
    game/slots/<slot>/save.json        each adventure (the current save of each slot)
    game/settings.json                 the game's preferences
    game/active-slot.json, acknowledged.json   which adventure was last played, BMO's notes
    photos/index.json, photos/<id>.jpg|png, photos/<id>.thumb.jpg
    assistant/assistant.db             memories (a consistent copy, SQLite's backup API)
    assistant/preferences.json         BMO's own non-sensitive settings (when to rest)

Never: Spotify tokens, API keys, ``.env``, Wi-Fi passwords (NetworkManager keeps them), caches,
usage counters, models, the frontend build, dependencies, save backups/quarantine, temp files.

The ZIP is **not encrypted**: whoever has the file can read the photos and memories. The
checksums detect damage, not tampering.

Reading a backup trusts nothing: every entry name must match the layout above (no absolute
paths, no ``..``, no symlinks, no directories), sizes are capped, and each file must match the
manifest's size and checksum before anything on the device changes.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import sqlite3
import stat
import tempfile
import time
import zipfile
import zlib
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from typing import Any

FORMAT = 1
MANIFEST = "manifest.json"
MAX_ENTRIES = 3000
MAX_FILE_BYTES = 64 * 1024 * 1024
MAX_TOTAL_BYTES = 4 * 1024 * 1024 * 1024
MAX_RATIO = 200  # uncompressed / compressed, for anything bigger than 1 MB

_SLOT = r"[a-z0-9_-]{1,32}"
_PHOTO = r"\d{8}-\d{6}-[0-9a-f]{4}"
ALLOWED = [
    re.compile(rf"^game/slots/{_SLOT}/save\.json$"),
    re.compile(r"^game/(settings|active-slot|acknowledged)\.json$"),
    re.compile(r"^photos/index\.json$"),
    re.compile(rf"^photos/{_PHOTO}\.(jpg|png)$"),
    re.compile(rf"^photos/{_PHOTO}\.thumb\.jpg$"),
    re.compile(r"^assistant/assistant\.db$"),
    re.compile(r"^assistant/preferences\.json$"),
]


class BackupError(Exception):
    """``code`` is what the screen explains; ``detail`` never holds personal content."""

    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code
        self.detail = detail


@dataclass(frozen=True)
class DataDirs:
    game: Path
    photos: Path
    assistant: Path

    @property
    def db(self) -> Path:
        return self.assistant / "assistant.db"


def allowed(name: str) -> bool:
    return any(p.match(name) for p in ALLOWED)


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def _fsync_file(path: Path) -> None:
    with path.open("rb") as f:
        os.fsync(f.fileno())


def _fsync_dir(path: Path) -> None:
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


# --- what to copy -------------------------------------------------------------------------------


def collect(dirs: DataDirs) -> list[tuple[str, Path]]:
    """(name in the archive, file on disk) for everything a backup holds, except the db."""
    out: list[tuple[str, Path]] = []
    slots = dirs.game / "slots"
    if slots.is_dir():
        for d in sorted(slots.iterdir()):
            f = d / "save.json"
            name = f"game/slots/{d.name}/save.json"
            if f.is_file() and not f.is_symlink() and allowed(name):
                out.append((name, f))
    for n in ("settings", "active-slot", "acknowledged"):
        f = dirs.game / f"{n}.json"
        if f.is_file() and not f.is_symlink():
            out.append((f"game/{n}.json", f))
    prefs = dirs.assistant / "preferences.json"  # BMO's own settings (resting)
    if prefs.is_file() and not prefs.is_symlink():
        out.append(("assistant/preferences.json", prefs))
    if dirs.photos.is_dir():
        for f in sorted(dirs.photos.iterdir()):
            name = f"photos/{f.name}"
            if f.is_file() and not f.is_symlink() and allowed(name):
                out.append((name, f))
    return out


def snapshot_db(conn: sqlite3.Connection | None, dest: Path) -> bool:
    """A consistent copy of the live database (SQLite's online backup), or False."""
    if conn is None:
        return False
    target = sqlite3.connect(str(dest))
    try:
        conn.backup(target)
    finally:
        target.close()
    return True


def app_version() -> dict[str, Any]:
    from app.device.build import REPO
    from app.device.build import read as read_build
    from app.protocol import PROTOCOL_VERSION

    build = read_build(REPO / "frontend" / "dist") or {}
    return {"protocol": PROTOCOL_VERSION, "commit": build.get("commit")}


def schemas(files: list[tuple[str, Path]], db_version: int | None) -> dict[str, Any]:
    saves: dict[str, Any] = {}
    for name, path in files:
        if name.endswith("/save.json"):
            try:
                saves[name.split("/")[2]] = json.loads(path.read_text("utf-8")).get("version")
            except (OSError, ValueError, AttributeError):
                saves[name.split("/")[2]] = None
    return {"assistantDb": db_version, "saves": saves}


# --- create ---------------------------------------------------------------------------------------


def create(
    dirs: DataDirs,
    dest_dir: Path,
    *,
    db_snapshot: Path | None,
    db_version: int | None,
    prefix: str = "bmo-backup",
    now: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
    progress: Callable[[float], None] = lambda _: None,
) -> Path:
    """Write ``<prefix>-<date>.zip`` into ``dest_dir``: built as a hidden temp file in the
    same folder, read back and verified, fsynced, then renamed (never a half file)."""
    files = collect(dirs)
    if db_snapshot is not None:
        files.append(("assistant/assistant.db", db_snapshot))
    total = sum(p.stat().st_size for _, p in files)
    free = shutil.disk_usage(dest_dir).free
    if free < total * 1.1 + 5_000_000:
        raise BackupError("no_space", f"{total} bytes needed")
    entries = []
    stamp = now()
    local = stamp.astimezone()  # the name is read by people: BMO's local time
    final = dest_dir / f"{prefix}-{local:%Y%m%d-%H%M%S}.zip"
    n = 1
    while final.exists():
        n += 1
        final = dest_dir / f"{prefix}-{local:%Y%m%d-%H%M%S}-{n}.zip"
    fd, tmp_name = tempfile.mkstemp(prefix=".bmo-backup-", suffix=".tmp", dir=dest_dir)
    os.close(fd)
    tmp = Path(tmp_name)
    try:
        with zipfile.ZipFile(tmp, "w") as zf:
            done = 0
            for i, (name, path) in enumerate(files):
                data = path.read_bytes()
                entries.append(
                    {"path": name, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}
                )
                photo = name.endswith((".jpg", ".png"))  # already compressed
                kind = zipfile.ZIP_STORED if photo else zipfile.ZIP_DEFLATED
                zf.writestr(_entry(name, stamp), data, compress_type=kind)
                done += len(data)
                progress(0.9 * done / max(1, total) if total else 0.9 * (i + 1) / len(files))
            manifest = {
                "format": FORMAT,
                "app": app_version(),
                "createdAt": stamp.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "encrypted": False,
                "note": "Cópia das aventuras, fotos e memórias do BMO. Não é criptografada.",
                "files": entries,
                "totalBytes": sum(e["size"] for e in entries),
                "schemas": schemas(files, db_version),
            }
            zf.writestr(_entry(MANIFEST, stamp), json.dumps(manifest, indent=1, ensure_ascii=False))
        _fsync_file(tmp)
        verify(tmp)  # read it back before calling it a backup
        progress(1.0)
        os.replace(tmp, final)
        _fsync_dir(dest_dir)
        return final
    finally:
        tmp.unlink(missing_ok=True)


def _entry(name: str, stamp: datetime) -> zipfile.ZipInfo:
    info = zipfile.ZipInfo(name, date_time=stamp.timetuple()[:6])
    info.external_attr = (stat.S_IFREG | 0o600) << 16
    return info


# --- read and check -------------------------------------------------------------------------------


def _safe_name(name: str) -> bool:
    p = PurePosixPath(name)
    return (
        not p.is_absolute()
        and ".." not in p.parts
        and "\\" not in name
        and not name.endswith("/")
        and (name == MANIFEST or allowed(name))
    )


def verify(path: Path) -> dict[str, Any]:
    """The manifest, after every check passed; ``BackupError`` otherwise. Changes nothing."""
    try:
        zf = zipfile.ZipFile(path)
    except (OSError, zipfile.BadZipFile) as exc:
        raise BackupError("corrupt", "not a zip") from exc
    with zf:
        infos = zf.infolist()
        if len(infos) > MAX_ENTRIES:
            raise BackupError("too_big", "too many entries")
        names = [i.filename for i in infos]
        if len(set(names)) != len(names):
            raise BackupError("unexpected_file", "duplicate entry")
        total = 0
        for i in infos:
            mode = i.external_attr >> 16
            if stat.S_ISLNK(mode) or i.is_dir():
                raise BackupError("unexpected_file", "link or directory")
            if not _safe_name(i.filename):
                raise BackupError("unexpected_file", "name outside the layout")
            if i.file_size > MAX_FILE_BYTES:
                raise BackupError("too_big", "entry too large")
            if i.file_size > 1_000_000 and i.file_size > MAX_RATIO * max(1, i.compress_size):
                raise BackupError("too_big", "compression ratio")
            total += i.file_size
        if total > MAX_TOTAL_BYTES:
            raise BackupError("too_big", "total too large")
        if MANIFEST not in names:
            raise BackupError("bad_manifest", "missing")
        try:
            manifest = json.loads(zf.read(MANIFEST).decode("utf-8"))
        except (ValueError, zipfile.BadZipFile, OSError, EOFError, zlib.error) as exc:
            raise BackupError("bad_manifest", "unreadable") from exc
        if not isinstance(manifest, dict) or not isinstance(manifest.get("files"), list):
            raise BackupError("bad_manifest", "shape")
        if manifest.get("format") != FORMAT:
            raise BackupError("incompatible", f"format {manifest.get('format')!r}")
        from app.assistant.db import SCHEMA_VERSION

        db_version = (manifest.get("schemas") or {}).get("assistantDb")
        if isinstance(db_version, int) and db_version > SCHEMA_VERSION:
            raise BackupError("incompatible", "memories from a newer version")
        listed = {}
        for e in manifest["files"]:
            if not isinstance(e, dict) or not isinstance(e.get("path"), str):
                raise BackupError("bad_manifest", "entry")
            listed[e["path"]] = e
        if set(listed) != set(names) - {MANIFEST}:
            raise BackupError("bad_manifest", "files do not match")
        for name, e in listed.items():
            try:
                data = zf.read(name)
            except (zipfile.BadZipFile, OSError, EOFError, zlib.error) as exc:  # CRC, damage
                raise BackupError("corrupt", "unreadable entry") from exc
            if len(data) != e.get("size") or hashlib.sha256(data).hexdigest() != e.get("sha256"):
                raise BackupError("corrupt", "checksum")
        return manifest


def describe(manifest: dict[str, Any]) -> dict[str, Any]:
    """What the confirmation screen shows (counts and date, no content)."""
    files = [e["path"] for e in manifest["files"]]
    return {
        "createdAt": manifest.get("createdAt"),
        "adventures": sum(1 for f in files if f.endswith("/save.json")),
        "photos": sum(1 for f in files if re.match(rf"^photos/{_PHOTO}\.(jpg|png)$", f)),
        "memories": "assistant/assistant.db" in files,
        "totalBytes": manifest.get("totalBytes"),
    }


# --- restore --------------------------------------------------------------------------------------

MARKER = ".restore-in-progress.json"


def extract(path: Path, targets: dict[str, Path], manifest: dict[str, Any]) -> None:
    """Each entry into the staging folder of its top-level part (``game``, ``photos``,
    ``assistant``), checked again against the manifest as it lands: the file on a USB stick
    may have changed since it was verified."""
    expected = {e["path"]: e for e in manifest["files"]}
    with zipfile.ZipFile(path) as zf:
        for name in zf.namelist():
            if name == MANIFEST:
                continue
            e = expected.get(name)
            if e is None or not _safe_name(name):
                raise BackupError("unexpected_file", "changed since it was checked")
            top, rest = name.split("/", 1)
            target = targets[top] / rest
            target.parent.mkdir(parents=True, exist_ok=True)
            h, size = hashlib.sha256(), 0
            with zf.open(name) as src, target.open("wb") as dst:
                for chunk in iter(lambda: src.read(1 << 16), b""):
                    size += len(chunk)
                    if size > MAX_FILE_BYTES:
                        raise BackupError("too_big", "entry too large")
                    h.update(chunk)
                    dst.write(chunk)
                dst.flush()
                os.fsync(dst.fileno())
            if size != e["size"] or h.hexdigest() != e["sha256"]:
                raise BackupError("corrupt", "changed since it was checked")


def swap_dirs(root: Path, pairs: list[tuple[Path, Path]]) -> list[tuple[Path, Path]]:
    """Put each new directory in place, keeping the old one aside. A marker in ``root``
    lists them first, so an interruption is rolled back on the next start (``recover``)."""
    stamp = time.strftime("%Y%m%d-%H%M%S")
    plan = [
        (new, live, live.with_name(f".{live.name}.before-restore-{stamp}")) for new, live in pairs
    ]
    marker = root / MARKER
    marker.write_text(
        json.dumps(
            [{"live": str(live), "old": str(old), "hadOld": live.exists()} for _, live, old in plan]
        ),
        "utf-8",
    )
    _fsync_file(marker)
    _fsync_dir(root)
    moved: list[tuple[Path, Path]] = []
    for new, live, old in plan:
        if live.exists():
            os.replace(live, old)
        os.replace(new, live)
        _fsync_dir(live.parent)
        moved.append((live, old))
    return moved


def commit(root: Path, moved: list[tuple[Path, Path]]) -> None:
    """The restore is complete: the marker goes, then the old directories."""
    (root / MARKER).unlink(missing_ok=True)
    _fsync_dir(root)
    for _, old in moved:
        shutil.rmtree(old, ignore_errors=True)


def recover(root: Path) -> bool:
    """A restore cut short (power, crash, error): put the previous data back. True if a
    restore was in progress."""
    marker = root / MARKER
    try:
        plan = json.loads(marker.read_text("utf-8"))
    except (OSError, ValueError):
        return False
    for item in reversed(plan):
        live, old = Path(item["live"]), Path(item["old"])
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
