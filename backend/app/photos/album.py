"""Taking a photo for the album: one ``keep`` capture through the camera broker, saved by
``PhotoStore``, announced with ``photos_changed``. Used by the ``take_photo`` tool ("BMO, tira
uma foto") and by the gallery's triangle (``POST /api/photos/capture``). No model sees it."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable

from pydantic import BaseModel

from app.assistant.camera import CameraBroker
from app.photos.store import Photo, PhotoError, PhotoStore
from app.protocol import PhotosChangedEvent


class PhotoAlbum:
    def __init__(
        self,
        store: PhotoStore,
        camera: CameraBroker,
        emit: Callable[[BaseModel], Awaitable[None]],
        *,
        max_size: int = 1280,
        thumb_size: int = 192,
        countdown_ms: int = 3000,
    ) -> None:
        self.store = store
        self.camera = camera
        self._emit = emit
        self.max_size = max_size
        self.thumb_size = thumb_size
        self.countdown_ms = countdown_ms
        # The gallery on the screen (set by the runtime: the device controller's photos mode).
        self.show: Callable[[], Awaitable[None]] | None = None
        self.shown: Callable[[], bool] = lambda: False

    async def take(self) -> Photo:
        """Raises ``PhotoError`` (album or disk full) before opening the camera, ``CameraError``
        if the capture fails."""
        if await asyncio.to_thread(self.store.count) >= self.store.max_photos:
            raise PhotoError("full", f"{self.store.max_photos} photos")
        frame = await self.camera.capture(
            purpose="keep",
            max_size=self.max_size,
            thumb_size=self.thumb_size,
            countdown_ms=self.countdown_ms,
        )
        photo = await asyncio.to_thread(
            self.store.add, frame.image.data, frame.image.mime_type, thumb=frame.thumb
        )
        await self._changed("added", photo.id)
        return photo

    async def delete(self, photo_id: str) -> None:
        await asyncio.to_thread(self.store.delete, photo_id)
        await self._changed("deleted", photo_id)

    async def _changed(self, action: str, photo_id: str) -> None:
        count = await asyncio.to_thread(self.store.count)
        await self._emit(PhotosChangedEvent(action=action, photo_id=photo_id, count=count))  # type: ignore[arg-type]
