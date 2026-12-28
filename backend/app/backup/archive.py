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
paths, no ``..``, no symlinks, no directories, no duplicates), the manifest must have the
expected shape, sizes are capped, and each file must match the manifest's size and checksum
before anything on the device changes. Extracting checks every byte again, and that every
listed file arrived: the file on a USB stick may change (or vanish) after it was checked.

Restoring the extracted files is ``journal.py``'s job.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import os
import re
import shutil
import sqlite3
import stat
import tempfile
import zipfile
import zlib
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from typing import Any

FORMAT = 1
MANIFEST = "manifest.json"
MAX_ENTRIES = 3000
MAX_FILE_BYTES = 64 * 1024 * 1024
MAX_TOTAL_BYTES = 4 * 1024 * 1024 * 1024
MAX_MANIFEST_BYTES = 2 * 1024 * 1024
MAX_RATIO = 200  # uncompressed / compressed, for anything bigger than 1 MB
CHUNK = 1 << 16

# The restore marker of BMO versions before the journal (journal.py still reads it).
MARKER = ".restore-in-progress.json"

_SLOT = r"[a-z0-9_-]{1,32}"
_PHOTO = r"\d{8}-\d{6}-[0-9a-f]{4}"
_SHA256 = re.compile(r"^[0-9a-f]{64}$")
ALLOWED = [
    re.compile(rf"^game/slots/{_SLOT}/save\.json$"),
    re.compile(r"^game/(settings|active-slot|acknowledged)\.json$"),
    re.compile(r"^photos/index\.json$"),
    re.compile(rf"^photos/{_PHOTO}\.(jpg|png)$"),
    re.compile(rf"^photos/{_PHOTO}\.thumb\.jpg$"),
    re.compile(r"^assistant/assistant\.db$"),
    re.compile(r"^assistant/preferences\.json$"),
]

Progress = Callable[[float], None]
Hold = Callable[[], AbstractContextManager[Any]]


def _no_progress(_: float) -> None:
    return None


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


def fsync_tree(root: Path) -> None:
    """Every directory under ``root`` (files are fsynced as they are written), deepest
    first, so the names inside survive a power cut once ``root`` is renamed into place."""
    if not root.is_dir():
        return
    for here, _dirs, _files in os.walk(root, topdown=False):
        _fsync_dir(Path(here))


def _unlink_quietly(path: Path) -> None:
    """For temp files: a drive that was pulled out raises on unlink too."""
    with contextlib.suppress(OSError):
        path.unlink(missing_ok=True)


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


def _freeze(files: list[tuple[str, Path]], into: Path) -> list[tuple[str, Path]]:
    """A still copy of ``files`` in ``into``: hard links (instant, and the stores replace
    files by renaming, so a link keeps the content of this moment), or a copy when the folder
    is on another filesystem. A file that vanished in between is left out."""
    out: list[tuple[str, Path]] = []
    for name, src in files:
        dst = into / name
        dst.parent.mkdir(parents=True, exist_ok=True)
        try:
            try:
                os.link(src, dst)
            except OSError as exc:
                if isinstance(exc, FileNotFoundError):
                    raise
                shutil.copy2(src, dst)
        except FileNotFoundError:
            continue
        out.append((name, dst))
    return out


def snapshot_sqlite(src: Path, dest: Path) -> None:
    """A consistent copy of the database at ``src`` (SQLite's online backup, through its own
    connection: the live one belongs to the event loop), as a standalone file, fsynced."""
    source = sqlite3.connect(f"file:{src}?mode=rw", uri=True, timeout=30)
    try:
        target = sqlite3.connect(str(dest))
        try:
            source.backup(target)
            target.execute("PRAGMA journal_mode=DELETE")  # one file, no -wal beside it
        finally:
            target.close()
    finally:
        source.close()
    _fsync_file(dest)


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
                version = json.loads(path.read_text("utf-8")).get("version")
            except (OSError, ValueError, AttributeError):
                version = None
            ok = isinstance(version, int) and not isinstance(version, bool)
            saves[name.split("/")[2]] = version if ok else None
    return {"assistantDb": db_version, "saves": saves}


# --- create ---------------------------------------------------------------------------------------


@contextlib.contextmanager
def _nothing() -> Iterator[None]:
    yield


def create(
    dirs: DataDirs,
    dest_dir: Path,
    *,
    work_dir: Path,
    db: Path | None,
    db_version: int | None,
    prefix: str = "bmo-backup",
    hold: Hold = _nothing,
    now: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
    progress: Progress = _no_progress,
) -> Path:
    """Write ``<prefix>-<date>.zip`` into ``dest_dir``.

    First a still copy of the files, taken while ``hold`` keeps the stores from writing (so a
    save and its settings, or the album and its index, belong to the same moment), and of the
    database; then the ZIP is built as a hidden temp file in the destination, read back and
    verified, fsynced, then renamed (never a half file). ``work_dir`` (on BMO's card) holds
    the still copy until the end; everything temporary is removed by this same call."""
    work_dir.mkdir(parents=True, exist_ok=True)
    still = Path(tempfile.mkdtemp(prefix=".bmo-snapshot-", dir=work_dir))
    tmp: Path | None = None
    try:
        with hold():
            files = _freeze(collect(dirs), still)
        if db is not None and db.exists():
            snap = still / "assistant" / "assistant.db"
            snap.parent.mkdir(parents=True, exist_ok=True)
            snapshot_sqlite(db, snap)
            files.append(("assistant/assistant.db", snap))
        else:
            db_version = None
        total = sum(p.stat().st_size for _, p in files)
        if shutil.disk_usage(dest_dir).free < total * 1.1 + 5_000_000:
            raise BackupError("no_space", f"{total} bytes needed")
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
        entries = []
        with zipfile.ZipFile(tmp, "w") as zf:
            done = 0
            for name, path in files:
                photo = name.endswith((".jpg", ".png"))  # already compressed
                info = _entry(name, stamp)
                info.compress_type = zipfile.ZIP_STORED if photo else zipfile.ZIP_DEFLATED
                h, size = hashlib.sha256(), 0
                with path.open("rb") as src, zf.open(info, "w") as dst:
                    for chunk in iter(lambda: src.read(CHUNK), b""):
                        h.update(chunk)
                        dst.write(chunk)
                        size += len(chunk)
                entries.append({"path": name, "size": size, "sha256": h.hexdigest()})
                done += size
                progress(0.8 * done / total if total else 0.8)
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
        # Read it back before calling it a backup.
        verify(tmp, progress=lambda f: progress(0.8 + 0.2 * f))
        os.replace(tmp, final)
        tmp = None
        _fsync_dir(dest_dir)
        progress(1.0)
        return final
    finally:
        if tmp is not None:
            _unlink_quietly(tmp)
        shutil.rmtree(still, ignore_errors=True)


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


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def check_manifest(manifest: Any) -> dict[str, Any]:
    """The manifest's shape, field by field; a normalized copy (``totalBytes`` computed)."""
    if not isinstance(manifest, dict) or not isinstance(manifest.get("files"), list):
        raise BackupError("bad_manifest", "shape")
    fmt = manifest.get("format")
    if not _is_int(fmt):
        raise BackupError("bad_manifest", "format")
    if fmt != FORMAT:
        raise BackupError("incompatible", f"format {fmt!r}")
    created = manifest.get("createdAt")
    if created is not None and (not isinstance(created, str) or len(created) > 40):
        raise BackupError("bad_manifest", "createdAt")
    schemas_ = manifest.get("schemas")
    if schemas_ is None:
        schemas_ = {}
    if not isinstance(schemas_, dict):
        raise BackupError("bad_manifest", "schemas")
    db_version = schemas_.get("assistantDb")
    if db_version is not None and (not _is_int(db_version) or db_version < 0):
        raise BackupError("bad_manifest", "assistantDb")
    from app.assistant.db import SCHEMA_VERSION

    if db_version is not None and db_version > SCHEMA_VERSION:
        raise BackupError("incompatible", "memories from a newer version")
    saves = schemas_.get("saves")
    if saves is not None and (
        not isinstance(saves, dict) or any(v is not None and not _is_int(v) for v in saves.values())
    ):
        raise BackupError("bad_manifest", "saves")
    files: list[dict[str, Any]] = []
    seen: set[str] = set()
    for e in manifest["files"]:
        if not isinstance(e, dict):
            raise BackupError("bad_manifest", "entry")
        path, size, digest = e.get("path"), e.get("size"), e.get("sha256")
        if not isinstance(path, str) or not _is_int(size) or size < 0:
            raise BackupError("bad_manifest", "entry")
        if not isinstance(digest, str) or not _SHA256.match(digest):
            raise BackupError("bad_manifest", "checksum")
        if path in seen:
            raise BackupError("bad_manifest", "duplicate entry")
        seen.add(path)
        files.append({"path": path, "size": size, "sha256": digest})
    total = sum(e["size"] for e in files)
    declared = manifest.get("totalBytes")
    if declared is not None and (not _is_int(declared) or declared != total):
        raise BackupError("bad_manifest", "total size")
    return {**manifest, "files": files, "totalBytes": total, "schemas": schemas_}


def _open_zip(path: Path, damaged: str = "corrupt") -> zipfile.ZipFile:
    try:
        return zipfile.ZipFile(path)
    except FileNotFoundError as exc:
        raise BackupError("not_found", "file") from exc
    except zipfile.BadZipFile as exc:
        raise BackupError(damaged, "not a zip") from exc
    except OSError as exc:  # a drive pulled out while reading
        raise BackupError("not_found", "unreadable") from exc


def _check_entries(infos: list[zipfile.ZipInfo]) -> None:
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
        if i.flag_bits & 0x1:
            raise BackupError("unexpected_file", "encrypted entry")
        if i.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
            raise BackupError("unexpected_file", "compression")
        if i.file_size > MAX_FILE_BYTES:
            raise BackupError("too_big", "entry too large")
        if i.file_size > 1_000_000 and i.file_size > MAX_RATIO * max(1, i.compress_size):
            raise BackupError("too_big", "compression ratio")
        total += i.file_size
    if total > MAX_TOTAL_BYTES:
        raise BackupError("too_big", "total too large")


def _stream(
    zf: zipfile.ZipFile,
    info: zipfile.ZipInfo,
    size: int,
    sink: Callable[[bytes], None],
    *,
    damaged: str,
) -> str:
    """The entry's SHA-256, feeding each chunk to ``sink``; never more than ``size`` bytes.
    A read that fails is ``not_found`` (the drive went away), damage is ``damaged``."""
    h, got = hashlib.sha256(), 0
    try:
        src = zf.open(info)
    except (zipfile.BadZipFile, EOFError, zlib.error) as exc:  # a broken local header
        raise BackupError(damaged, "unreadable entry") from exc
    except OSError as exc:
        raise BackupError("not_found", "unreadable") from exc
    with src:
        while True:
            try:
                chunk = src.read(CHUNK)
            except (zipfile.BadZipFile, EOFError, zlib.error) as exc:  # CRC, truncation
                raise BackupError(damaged, "unreadable entry") from exc
            except OSError as exc:
                raise BackupError("not_found", "unreadable") from exc
            if not chunk:
                break
            got += len(chunk)
            if got > size:
                raise BackupError(damaged, "size")
            h.update(chunk)
            sink(chunk)  # a failing write (a full card) is the caller's OSError
    if got != size:
        raise BackupError(damaged, "size")
    return h.hexdigest()


def verify(path: Path, *, progress: Progress = _no_progress) -> dict[str, Any]:
    """The manifest (normalized), after every check passed; ``BackupError`` otherwise.
    Changes nothing."""
    with _open_zip(path) as zf:
        infos = zf.infolist()
        _check_entries(infos)
        by_name = {i.filename: i for i in infos}
        man = by_name.get(MANIFEST)
        if man is None:
            raise BackupError("bad_manifest", "missing")
        if man.file_size > MAX_MANIFEST_BYTES:
            raise BackupError("bad_manifest", "too large")
        try:
            with zf.open(man) as f:
                raw = f.read(MAX_MANIFEST_BYTES + 1)
            manifest = check_manifest(json.loads(raw.decode("utf-8")))
        except (ValueError, RecursionError, zipfile.BadZipFile, EOFError, zlib.error) as exc:
            raise BackupError("bad_manifest", "unreadable") from exc
        except OSError as exc:
            raise BackupError("not_found", "unreadable") from exc
        listed = {e["path"]: e for e in manifest["files"]}
        if set(listed) != set(by_name) - {MANIFEST}:
            raise BackupError("bad_manifest", "files do not match")
        total, done = manifest["totalBytes"], 0
        for name, e in listed.items():
            info = by_name[name]
            if info.file_size != e["size"]:
                raise BackupError("corrupt", "size")
            digest = _stream(zf, info, e["size"], lambda _: None, damaged="corrupt")
            if digest != e["sha256"]:
                raise BackupError("corrupt", "checksum")
            done += e["size"]
            progress(done / total if total else 1.0)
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


# --- extract --------------------------------------------------------------------------------------


def extract(
    path: Path,
    target: Callable[[str], Path],
    manifest: dict[str, Any],
    *,
    progress: Progress = _no_progress,
) -> None:
    """Each entry to ``target(name)``, checked again against the (confirmed) manifest as it
    lands, fsynced. The ZIP must still hold exactly the listed files: one that changed,
    vanished or was replaced since the check is ``changed``, one that cannot be read any more
    (a drive pulled out) ``not_found``. A failing write (a full card) is an ``OSError``."""
    expected = {e["path"]: e for e in manifest["files"]}
    total, done = sum(e["size"] for e in expected.values()), 0
    with _open_zip(path, damaged="changed") as zf:
        infos = zf.infolist()
        try:
            _check_entries(infos)
        except BackupError as exc:
            raise BackupError("changed", exc.detail) from exc
        names = {i.filename for i in infos}
        if names - {MANIFEST} != set(expected):
            raise BackupError("changed", "files do not match")
        for info in infos:
            name = info.filename
            if name == MANIFEST:
                continue
            e = expected[name]
            if info.file_size != e["size"]:
                raise BackupError("changed", "size")
            dest = target(name)
            dest.parent.mkdir(parents=True, exist_ok=True)
            with dest.open("wb") as out:
                digest = _stream(zf, info, e["size"], out.write, damaged="changed")
                out.flush()
                os.fsync(out.fileno())
            if digest != e["sha256"]:
                raise BackupError("changed", "checksum")
            done += e["size"]
            progress(done / total if total else 1.0)
