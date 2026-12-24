"""One photo, on request: the backend asks the screen's camera for a single frame.

In Browser Mode the webcam belongs to the screen, so a capture is a round trip: the backend
emits ``camera_capture``; the screen opens the camera with a visible preview and countdown,
takes one frame (resized, JPEG), uploads it to ``POST /api/camera/frames/{id}`` and closes the
camera. On the device the camera module may belong to the backend instead (``DeviceCamera``,
Picamera2): the screen then only shows the countdown and the "camera on" light, and the
backend takes the still itself.

Nothing is stored: the frame lives in memory for the one model request that needs it and is
never written to disk, logged, or kept in the conversation history. No continuous video, no
face recognition.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Literal, Protocol

from pydantic import BaseModel

from app.assistant.types import ImageAttachment
from app.protocol import CameraCaptureEndedEvent, CameraCaptureEvent

log = logging.getLogger(__name__)

MAX_FRAME_BYTES = 2_000_000
_MAGIC = {b"\xff\xd8\xff": "image/jpeg", b"\x89PNG\r\n\x1a\n": "image/png"}

# Reasons the screen (or the broker) may give. The model receives the code.
CameraFailure = str  # denied | missing | busy | insecure | unsupported | failed | no_screen ...


class CameraError(Exception):
    def __init__(self, code: CameraFailure, detail: str = "") -> None:
        super().__init__(f"{code}: {detail}")
        self.code = code
        self.detail = detail


@dataclass(frozen=True)
class Frame:
    image: ImageAttachment
    width: int
    height: int


def sniff_image(data: bytes) -> str | None:
    for magic, mime in _MAGIC.items():
        if data.startswith(magic):
            return mime
    return None


class DeviceCamera(Protocol):
    """A camera the backend reads itself (the Pi's camera module)."""

    async def capture(self, max_size: int) -> Frame: ...


class CameraBroker:
    def __init__(
        self,
        emit: Callable[[BaseModel], Awaitable[None]],
        *,
        screens: Callable[[], int],
        available: Callable[[], bool] = lambda: True,
        max_size: int = 768,
        countdown_ms: int = 2000,
        timeout_s: float = 25.0,
        device: DeviceCamera | None = None,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self.device = device
        self._sleep = sleep
        self._emit = emit
        self._screens = screens
        self._available = available
        self.max_size = max_size
        self.countdown_ms = countdown_ms
        self.timeout_s = timeout_s
        self._pending: dict[str, asyncio.Future[Frame]] = {}

    @property
    def pending(self) -> frozenset[str]:
        return frozenset(self._pending)

    async def capture(self) -> Frame:
        """Ask the screen for one frame. Raises ``CameraError``."""
        if not self._available():
            raise CameraError("missing", "camera unavailable")
        if self.device is None and self._screens() == 0:
            raise CameraError("no_screen", "no screen connected")
        if self._pending:
            raise CameraError("busy", "another capture is running")
        cid = uuid.uuid4().hex[:12]
        future: asyncio.Future[Frame] = asyncio.get_running_loop().create_future()
        self._pending[cid] = future
        reason: Literal["done", "timeout", "cancelled", "failed"] = "failed"
        try:
            await self._emit(
                CameraCaptureEvent(
                    capture_id=cid,
                    max_size=self.max_size,
                    countdown_ms=self.countdown_ms,
                    source="screen" if self.device is None else "device",
                )
            )
            if self.device is None:
                frame = await asyncio.wait_for(future, self.timeout_s)
            else:
                # The screen shows the same countdown; then the backend takes the still.
                await self._sleep(self.countdown_ms / 1000)
                frame = await asyncio.wait_for(self.device.capture(self.max_size), self.timeout_s)
            reason = "done"
            return frame
        except asyncio.TimeoutError as exc:
            reason = "timeout"
            raise CameraError("timeout", f"no frame in {self.timeout_s:g}s") from exc
        except CameraError:
            reason = "failed"
            raise
        except asyncio.CancelledError:
            reason = "cancelled"  # the request was interrupted
            raise
        finally:
            self._pending.pop(cid, None)
            # Always tell the screen to close the camera, whatever happened.
            with contextlib.suppress(Exception):
                await self._emit(CameraCaptureEndedEvent(capture_id=cid, reason=reason))

    def deliver(self, capture_id: str, data: bytes, width: int, height: int) -> None:
        """The screen uploaded the frame. Raises ``KeyError`` (unknown id) or ``ValueError``."""
        future = self._pending[capture_id]
        if len(data) > MAX_FRAME_BYTES:
            raise ValueError("frame too large")
        mime = sniff_image(data)
        if mime is None:
            raise ValueError("not a JPEG or PNG image")
        if not (0 < width <= 4096 and 0 < height <= 4096):
            raise ValueError("invalid dimensions")
        if not future.done():
            future.set_result(Frame(ImageAttachment(mime, data), width, height))

    def fail(self, capture_id: str, code: str) -> None:
        future = self._pending[capture_id]
        if not future.done():
            future.set_exception(CameraError(code, "reported by the screen"))
