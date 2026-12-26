"""BMO's photo album: the photos someone asked BMO to keep ("BMO, tira uma foto").

Separate from the assistant's camera (``app/assistant/camera.py``), whose frames are never
stored. Photos kept here stay on the device: never sent to an AI provider, never logged,
never shown to the assistant (it only knows how many there are).

Layout (``<photos_dir>``, default ``data/photos``; git-ignored)::

    index.json                  [{id, mime, width, height, bytes, thumb, createdAt}, ...]
    <id>.jpg | <id>.png         the photo
    <id>.thumb.jpg              small copy for the gallery grid (made by the screen; optional)

Every file is written to ``.tmp``, fsynced and renamed. The image goes to disk before the
index, so a crash while adding leaves at worst an orphan file: ``load`` reconciles the index
with the directory (orphans are adopted, entries without a file dropped), which also
rebuilds a lost or corrupt index.

Deleting must never bring a photo back. Its commit point is one atomic rename of the photo
into ``.trash/`` (fsynced): from then on the photo is gone even if the power drops, because
reconciliation only adopts files in the album folder and drops index entries without one.
Then the thumbnail follows, the index is rewritten and ``.trash/`` is emptied. Whatever a
crash leaves behind (files in ``.trash/``, a thumbnail without its photo, a half-written
``.tmp``) is removed by the next ``load``.

Durability, in order: a new ``.trash/`` is fsynced into the album folder before anything is
renamed into it; after the photo's rename both the album folder (source) and ``.trash/``
(destination) are fsynced; the index is written with fsync (file and folder). These make the
order survive a power cut on ext4; a microSD card that lies about flushing its cache can
still lose the last moments before the cut (docs/photos.md).
"""

from __future__ import annotations

import json
import logging
import os
import re
import secrets
import shutil
import struct
import threading
import time
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.saves.store import _fsync_dir, atomic_write

log = logging.getLogger(__name__)

ID_PATTERN = re.compile(r"^\d{8}-\d{6}-[0-9a-f]{4}$")
_EXT = {"image/jpeg": "jpg", "image/png": "png"}
_MIME = {v: k for k, v in _EXT.items()}
_FILE = re.compile(r"^(\d{8}-\d{6}-[0-9a-f]{4})\.(jpg|png)$")
_THUMB = re.compile(r"^(\d{8}-\d{6}-[0-9a-f]{4})\.thumb\.jpg$")
TRASH = ".trash"  # photos being deleted (never adopted back)


class PhotoError(Exception):
    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(f"{code}: {detail}")
        self.code = code  # full | disk_full | invalid | not_found


@dataclass(frozen=True)
class Photo:
    id: str
    mime: str
    width: int
    height: int
    bytes: int
    thumb: bool
    created_at: str  # ISO 8601, UTC

    def to_json(self) -> dict[str, Any]:
        d = asdict(self)
        d["createdAt"] = d.pop("created_at")
        return d

    @classmethod
    def from_json(cls, d: dict[str, Any]) -> Photo:
        return cls(
            id=str(d["id"]),
            mime=str(d["mime"]),
            width=int(d["width"]),
            height=int(d["height"]),
            bytes=int(d["bytes"]),
            thumb=bool(d.get("thumb", False)),
            created_at=str(d["createdAt"]),
        )


def image_size(data: bytes) -> tuple[int, int] | None:
    """Width and height from a JPEG or PNG header (no image library needed)."""
    if data.startswith(b"\x89PNG\r\n\x1a\n") and len(data) >= 24:
        return struct.unpack(">II", data[16:24])
    if not data.startswith(b"\xff\xd8"):
        return None
    i = 2
    while i + 9 < len(data):
        if data[i] != 0xFF:
            return None
        marker = data[i + 1]
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
            i += 2
            continue
        (length,) = struct.unpack(">H", data[i + 2 : i + 4])
        # SOF0..SOF15, except DHT (C4), JPG (C8) and DAC (CC).
        if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
            h, w = struct.unpack(">HH", data[i + 5 : i + 9])
            return w, h
        i += 2 + length
    return None


def _write_bytes(path: Path, data: bytes) -> None:
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


class PhotoStore:
    def __init__(
        self,
        root: Path,
        *,
        max_photos: int = 200,
        min_free_mb: int = 200,
        clock: Any = time.time,
    ) -> None:
        self.root = Path(root)
        self.max_photos = max_photos
        self.min_free_mb = min_free_mb
        self._clock = clock
        self._lock = threading.Lock()
        self._photos: list[Photo] | None = None  # oldest first

    # --- reading ---------------------------------------------------------------------------

    def list(self) -> list[Photo]:
        """Newest first."""
        with self._lock:
            return list(reversed(self._load()))

    def count(self) -> int:
        with self._lock:
            return len(self._load())

    def get(self, photo_id: str) -> Photo:
        with self._lock:
            for p in self._load():
                if p.id == photo_id:
                    return p
        raise PhotoError("not_found", photo_id)

    def path(self, photo_id: str, *, thumb: bool = False) -> tuple[Path, str]:
        """The file to serve and its type. A missing thumbnail falls back to the photo."""
        photo = self.get(photo_id)
        if thumb and photo.thumb:
            t = self.root / f"{photo.id}.thumb.jpg"
            if t.is_file():
                return t, "image/jpeg"
        return self.root / f"{photo.id}.{_EXT[photo.mime]}", photo.mime

    # --- writing ---------------------------------------------------------------------------

    def add(self, data: bytes, mime: str, *, thumb: bytes | None = None) -> Photo:
        if mime not in _EXT:
            raise PhotoError("invalid", "not a JPEG or PNG image")
        size = image_size(data)
        if size is None or not all(0 < n <= 4096 for n in size):
            raise PhotoError("invalid", "unreadable image")
        if thumb is not None and image_size(thumb) is None:
            thumb = None  # a bad thumbnail is not worth losing the photo for
        with self._lock:
            photos = self._load()
            if len(photos) >= self.max_photos:
                raise PhotoError("full", f"{self.max_photos} photos")
            self.root.mkdir(parents=True, exist_ok=True)
            free_mb = shutil.disk_usage(self.root).free / 1_000_000
            if free_mb - len(data) / 1_000_000 < self.min_free_mb:
                raise PhotoError("disk_full", f"{free_mb:.0f} MB free")
            now = datetime.fromtimestamp(self._clock(), tz=timezone.utc)
            photo = Photo(
                id=f"{now:%Y%m%d-%H%M%S}-{secrets.token_hex(2)}",
                mime=mime,
                width=size[0],
                height=size[1],
                bytes=len(data),
                thumb=thumb is not None,
                created_at=now.isoformat(timespec="seconds").replace("+00:00", "Z"),
            )
            _write_bytes(self.root / f"{photo.id}.{_EXT[mime]}", data)
            if thumb is not None:
                _write_bytes(self.root / f"{photo.id}.thumb.jpg", thumb)
            _fsync_dir(self.root)
            self._save([*photos, photo])
            return photo

    def delete(self, photo_id: str) -> None:
        with self._lock:
            photos = self._load()
            photo = next((p for p in photos if p.id == photo_id), None)
            if photo is None:
                raise PhotoError("not_found", photo_id)
            trash = self.root / TRASH
            if not trash.is_dir():
                trash.mkdir()
                _fsync_dir(self.root)  # the folder exists on disk before anything goes in
            name = f"{photo.id}.{_EXT[photo.mime]}"
            try:
                # 1. Commit point: the photo leaves the album folder in one rename.
                if (self.root / name).exists():
                    os.replace(self.root / name, trash / name)
                    _fsync_dir(self.root)
                    _fsync_dir(trash)
                # 2. The rest can fail or be cut short: the next load finishes the job.
                thumb = self.root / f"{photo.id}.thumb.jpg"
                if thumb.exists():
                    os.replace(thumb, trash / thumb.name)
                self._save([p for p in photos if p.id != photo_id])
            except BaseException:
                self._photos = None  # re-read (and reconcile) on the next access
                raise
            self._empty_trash()

    def _empty_trash(self) -> None:
        trash = self.root / TRASH
        if not trash.is_dir():
            return
        for f in trash.iterdir():
            try:
                f.unlink()
            except OSError:  # pragma: no cover - retried on the next load
                log.warning("photos: could not remove %s", f.name)
        _fsync_dir(trash)

    # --- index -----------------------------------------------------------------------------

    def _save(self, photos: list[Photo]) -> None:
        atomic_write(
            self.root / "index.json",
            json.dumps({"version": 1, "photos": [p.to_json() for p in photos]}, indent=1),
        )
        self._photos = photos

    def _load(self) -> list[Photo]:
        if self._photos is not None:
            return self._photos
        indexed: dict[str, Photo] = {}
        try:
            raw = json.loads((self.root / "index.json").read_text(encoding="utf-8"))
            for d in raw.get("photos", []):
                p = Photo.from_json(d)
                if ID_PATTERN.match(p.id) and p.mime in _EXT:
                    indexed[p.id] = p
        except FileNotFoundError:
            pass
        except (ValueError, KeyError, TypeError, AttributeError) as exc:
            log.warning("photos: index unreadable (%s), rebuilding from files", exc)
        on_disk: dict[str, str] = {}
        thumbs: list[tuple[str, Path]] = []
        if self.root.is_dir():
            self._empty_trash()  # a deletion cut short: finish it
            for f in self.root.iterdir():
                m = _FILE.match(f.name)
                if m:
                    on_disk[m.group(1)] = _MIME[m.group(2)]
                elif t := _THUMB.match(f.name):
                    thumbs.append((t.group(1), f))
                elif f.name.endswith(".tmp") and f.is_file():
                    # A write cut short (photo, thumbnail or index): never complete, never
                    # shown. Writes hold the same lock, so none is in progress now.
                    f.unlink(missing_ok=True)
        for pid, f in thumbs:
            if pid not in on_disk:  # the photo was deleted, the thumbnail was not yet
                f.unlink(missing_ok=True)
        photos = [p for p in indexed.values() if on_disk.get(p.id) == p.mime]
        changed = len(photos) != len(indexed)
        for pid, mime in on_disk.items():
            if pid in indexed and indexed[pid].mime == mime:
                continue
            adopted = self._adopt(pid, mime)
            if adopted is not None:
                photos.append(adopted)
                changed = True
        photos.sort(key=lambda p: p.id)
        self._photos = photos
        if changed:
            log.info("photos: index reconciled with %d file(s)", len(photos))
            self._save(photos)
        return photos

    def _adopt(self, pid: str, mime: str) -> Photo | None:
        path = self.root / f"{pid}.{_EXT[mime]}"
        try:
            data = path.read_bytes()
        except OSError:
            return None
        size = image_size(data)
        if size is None:
            return None
        stamp = datetime.strptime(pid[:15], "%Y%m%d-%H%M%S").replace(tzinfo=timezone.utc)
        return Photo(
            id=pid,
            mime=mime,
            width=size[0],
            height=size[1],
            bytes=len(data),
            thumb=(self.root / f"{pid}.thumb.jpg").is_file(),
            created_at=stamp.isoformat(timespec="seconds").replace("+00:00", "Z"),
        )
