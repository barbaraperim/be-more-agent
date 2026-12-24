"""The Raspberry Pi camera module through Picamera2 (``BMO_CAMERA_SOURCE=picamera2``).

The camera is opened for one still and closed right after: never left on, never video, the
frame stays in memory (same rules as the screen's webcam, docs/assistant.md §4f). Picamera2
comes from apt on Raspberry Pi OS (``python3-picamera2``) and is imported lazily, so the
backend runs anywhere; ``open_camera`` is injectable for tests.
"""

from __future__ import annotations

import asyncio
import io
import logging
import threading
from collections.abc import Callable
from typing import Any

from app.assistant.camera import CameraError, Frame
from app.assistant.types import ImageAttachment

log = logging.getLogger(__name__)


def still_size(max_size: int) -> tuple[int, int]:
    """4:3 (the sensors' native shape), longest side ``max_size``, even numbers."""
    width = max_size - max_size % 2
    height = (width * 3 // 4) & ~1
    return width, height


def _open_picamera2() -> Any:
    try:
        from picamera2 import Picamera2  # type: ignore[import-not-found]
    except ImportError as exc:  # pragma: no cover - depends on the machine
        raise CameraError(
            "missing",
            "picamera2 is not installed (sudo apt install python3-picamera2; venv with "
            "--system-site-packages)",
        ) from exc
    if not Picamera2.global_camera_info():
        raise CameraError("missing", "no camera module connected")
    try:
        return Picamera2()
    except RuntimeError as exc:  # another process holds the camera
        raise CameraError("busy", str(exc)[:200]) from exc


class Picamera2Camera:
    """``capture`` takes one JPEG at ``max_size``; blocking work runs in a thread."""

    def __init__(
        self,
        *,
        open_camera: Callable[[], Any] = _open_picamera2,
        warmup_s: float = 0.4,  # auto exposure settles before the still
    ) -> None:
        self._open = open_camera
        self._warmup = warmup_s
        self._lock = threading.Lock()

    def available(self) -> bool:
        try:
            from picamera2 import Picamera2  # type: ignore[import-not-found]
        except ImportError:
            return False
        try:
            return bool(Picamera2.global_camera_info())
        except Exception:  # pragma: no cover - libcamera trouble
            return False

    async def capture(self, max_size: int) -> Frame:
        return await asyncio.to_thread(self._capture, max_size)

    def _capture(self, max_size: int) -> Frame:
        if not self._lock.acquire(blocking=False):
            raise CameraError("busy", "another capture is running")
        cam = None
        try:
            cam = self._open()
            width, height = still_size(max_size)
            cam.configure(cam.create_still_configuration(main={"size": (width, height)}))
            cam.start()
            if self._warmup:
                threading.Event().wait(self._warmup)
            buf = io.BytesIO()
            cam.capture_file(buf, format="jpeg")
            data = buf.getvalue()
            if not data.startswith(b"\xff\xd8\xff"):
                raise CameraError("failed", "the camera did not return a JPEG")
            return Frame(ImageAttachment("image/jpeg", data), width, height)
        except CameraError:
            raise
        except Exception as exc:
            log.warning("picamera2 capture failed: %s", exc)
            raise CameraError("failed", str(exc)[:200]) from exc
        finally:
            if cam is not None:
                for step in ("stop", "close"):
                    try:
                        getattr(cam, step)()
                    except Exception:  # pragma: no cover - best effort
                        log.debug("picamera2 %s failed", step, exc_info=True)
            self._lock.release()
