"""The video mode's list, as the backend knows it (docs/video-mode.md).

The video itself plays on the screen, in YouTube's embedded player: the backend finds the
videos, opens the mode with the list (``video_queue``), passes on what was asked by voice
(``video_control``), and hears back what the player is doing (``video_state``) so BMO does
not rest by himself in the middle of a video.

Without a list the mode shows its menu (◀ on the face): the screen types a search on BMO's
keyboard, the backend keeps the results (``found``) and plays the one picked from them.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from typing import Any, Literal

from pydantic import BaseModel

from app.device.controller import DeviceController
from app.protocol import VideoControlEvent, VideoItem, VideoQueueEvent, VideoStateEvent
from app.video.youtube import Video, VideoError, YouTubeSearch

Emit = Callable[[BaseModel], Awaitable[None]]
VideoStatus = Literal["idle", "loading", "playing", "paused", "ended", "failed"]
VideoAction = Literal["pause", "resume", "next", "previous"]


class VideoSession:
    def __init__(self, search: YouTubeSearch, controller: DeviceController, emit: Emit) -> None:
        self.search = search
        self._controller = controller
        self._emit = emit
        self.items: tuple[Video, ...] = ()
        # The last search typed on the screen's keyboard, to play the one picked from it.
        self.found: tuple[Video, ...] = ()
        self.seq = 0
        self.index = 0
        self.status: VideoStatus = "idle"

    @property
    def configured(self) -> bool:
        return self.search.configured

    @property
    def open(self) -> bool:
        return self._controller.state.overlay == "video"

    @property
    def playing(self) -> bool:
        """A video is on screen and playing (paused, ended or failed: not playing)."""
        return self.open and self.status == "playing"

    def can_show(self) -> bool:
        """The mode can open now: never over the game, nor while shutting down."""
        state = self._controller.state
        return state.game_id is None and not state.shutting_down

    async def find(self, query: str) -> tuple[Video, ...]:
        """The videos for a request (raises ``VideoError``)."""
        return await self.search.search(query)

    async def show(self, videos: tuple[Video, ...], index: int = 0) -> bool:
        """Open the mode with a new list, from video ``index``. Returns whether it opened."""
        if not videos or not self.can_show():
            return False
        self.seq += 1
        self.items = videos[:10]
        self.index = min(max(index, 0), len(self.items) - 1)
        self.status = "loading"
        event = self.queue_event()
        assert event is not None
        await self._emit(event)  # the list first, so the screen has it when the mode opens
        return await self._controller.open_overlay("video")

    async def menu(self) -> bool:
        """Open the mode on its menu, with no list (◀ on the face)."""
        if not self.can_show():
            return False
        self.back_to_menu()
        return await self._controller.open_overlay("video")

    def back_to_menu(self) -> None:
        """The list is gone (B on the player): what the old player still reports is ignored."""
        self.seq += 1
        self.items = ()
        self.index = 0
        self.status = "idle"

    async def search_typed(self, query: str) -> tuple[Video, ...]:
        """A search typed on the screen's keyboard (raises ``VideoError``)."""
        self.found = await self.find(query)
        return self.found

    async def play_found(self, index: int) -> bool:
        """Play the typed search's results from the one picked."""
        if not 0 <= index < len(self.found):
            return False
        return await self.show(self.found, index)

    async def control(self, action: VideoAction) -> None:
        if not self.open:
            raise VideoError("not_open")
        await self._emit(VideoControlEvent(action=action))

    async def close(self) -> None:
        await self._controller.close_overlay("video")

    def report(self, event: VideoStateEvent) -> None:
        """The screen's player changed state. An old list's news is ignored."""
        if event.seq != self.seq or event.index >= len(self.items):
            return
        self.index = event.index
        self.status = event.status

    def queue_event(self) -> VideoQueueEvent | None:
        """The current list (also for a screen that reconnects with the mode open)."""
        if not self.items:
            return None
        return VideoQueueEvent(
            seq=self.seq,
            items=[VideoItem(**v.view()) for v in self.items],
            index=min(self.index, len(self.items) - 1),
        )

    def view(self) -> dict[str, Any]:
        """For the diagnostics: never the titles nor what was searched."""
        return {
            "configured": self.configured,
            "open": self.open,
            "status": self.status if self.open else "idle",
            "searches": self.search.searches,
            "lastSearch": self.search.last_result,
        }
