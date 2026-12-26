"""The music mode's player: what is playing, the buttons, and audio focus for Spotify.

Reuses ``SpotifyService`` (Web API, tokens stay in the backend) and, on the Pi, go-librespot's
local API (``LibrespotClient``). Docs: docs/music-mode.md and docs/audio-focus.md.

State. The local receiver is asked first (free, instant). The Web API is asked at most every
``poll_s`` seconds; in between, the cached state is returned with the progress estimated
from the clock. Errors back off (5 s → 60 s, or Spotify's ``Retry-After``). Nobody asks
anything while the music mode is closed: the screen polls only while it is open.

Audio focus. The screen's focus manager says what Spotify should be: ``active``, ``ducked``
(BMO or the person is talking) or ``suspended`` (the rhythm minigame). Only BMO's
own receiver is touched, through its local API: another device's volume is the person's
business, never changed behind their back. What focus did is remembered so it can be
undone, and forgotten as soon as the person acts: a song they paused during an interruption
stays paused, a volume they changed stays theirs.
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from typing import Any, Literal

from app.assistant.spotify import SpotifyError, SpotifyService
from app.music.librespot import LibrespotClient, LibrespotUnavailable, parse_status

log = logging.getLogger(__name__)

FocusState = Literal["active", "ducked", "suspended"]
Action = Literal["play_pause", "play", "pause", "next", "previous", "volume_up", "volume_down"]
VOLUME_STEP = 10
BACKOFF_MIN_S = 5.0
BACKOFF_MAX_S = 60.0


class MusicPlayer:
    def __init__(
        self,
        spotify: SpotifyService,
        librespot: LibrespotClient | None,
        *,
        poll_s: float = 5.0,
        duck_ratio: float = 0.3,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self.spotify = spotify
        self.librespot = librespot
        self.poll_s = poll_s
        self.duck_ratio = duck_ratio
        self._clock = clock
        self._sleep = sleep
        self._cache: dict[str, Any] | None = None
        self._cached_at = 0.0
        self._backoff_s = 0.0
        self._retry_at = 0.0
        self._last_error: str | None = None
        self._local_ok: bool | None = None  # last time we asked: is go-librespot up?
        # Audio focus (only BMO's own receiver).
        self._focus_target: FocusState = "active"
        self._focus_applied: FocusState = "active"
        self._focus_lock = asyncio.Lock()
        self._restore_volume: int | None = None
        self._ducked_to: int | None = None
        self._paused_by_focus = False
        spotify.on_user_action = self.user_intervened

    # --- state -----------------------------------------------------------------------------

    async def _local(self) -> dict[str, Any] | None:
        if self.librespot is None:
            return None
        try:
            view = parse_status(await self.librespot.status())
        except LibrespotUnavailable:
            self._local_ok = False
            return None
        self._local_ok = True
        return view

    async def state(self, *, fresh: bool = False) -> dict[str, Any]:
        """What the music mode shows. Never contains tokens."""
        local = await self._local()
        if local is not None and self._focus_target != self._focus_applied:
            # The receiver is back while BMO still owed it its volume (or a resume).
            await self.set_focus(self._focus_target)
            local = await self._local()
        if local is not None and local["item"] is not None:
            status = (
                "loading" if local.get("loading") else "playing" if local["playing"] else "paused"
            )
            return self._view(status, local)
        if not self.spotify.configured:
            return self._view("not_configured", local)
        if not self.spotify.connected:
            return self._view("not_connected", local)
        now = self._clock()
        if self._cache is not None and not fresh and now - self._cached_at < self.poll_s:
            return self._estimated()
        if now < self._retry_at:
            if self._cache is not None:
                return {**self._estimated(), "stale": True, "error": self._last_error}
            return self._view("offline", None, error=self._last_error)
        try:
            playback = await self.spotify.playback()
        except SpotifyError as exc:
            return self._failed(exc)
        self._backoff_s = 0.0
        self._last_error = None
        self._cache = playback
        self._cached_at = now
        return self._estimated()

    def _status_of(self, playback: dict[str, Any]) -> str:
        if playback.get("item") is None:
            return "idle"
        return "playing" if playback.get("playing") else "paused"

    def _estimated(self) -> dict[str, Any]:
        assert self._cache is not None
        view = dict(self._cache)
        item = view.get("item")
        if item and view.get("playing"):
            elapsed_ms = int((self._clock() - self._cached_at) * 1000)
            item = dict(item)
            item["progressMs"] = min(item["durationMs"], item["progressMs"] + elapsed_ms)
            view["item"] = item
        return self._view(self._status_of(view), view)

    def _view(
        self, status: str, playback: dict[str, Any] | None, *, error: str | None = None
    ) -> dict[str, Any]:
        playback = playback or {}
        return {
            "status": status,
            "item": playback.get("item"),
            "playing": bool(playback.get("playing")),
            "volume": playback.get("volume"),
            "device": playback.get("device"),
            "local": bool(playback.get("local")),
            "pollS": self.poll_s,
            "error": error,
        }

    def _failed(self, exc: SpotifyError) -> dict[str, Any]:
        self._backoff_s = min(BACKOFF_MAX_S, max(BACKOFF_MIN_S, self._backoff_s * 2))
        wait = exc.retry_after_s if exc.retry_after_s else self._backoff_s
        self._retry_at = self._clock() + min(BACKOFF_MAX_S * 5, wait)
        self._last_error = exc.code
        log.info("music state: %s, next try in %.0fs", exc.code, wait)
        if exc.code == "not_connected":
            return self._view("not_connected", None)
        if self._cache is not None:
            return {**self._estimated(), "stale": True, "error": exc.code}
        return self._view("offline", None, error=exc.code)

    def network_changed(self) -> None:
        """A new network: ask again right away instead of waiting out a backoff."""
        self._cached_at = 0.0
        self._retry_at = 0.0
        self._backoff_s = 0.0

    async def pause_local(self) -> None:
        """Shutting down: pause BMO's own receiver if it plays. Another device's music is
        never touched (the person may be listening there)."""
        if self.librespot is None:
            return
        try:
            view = parse_status(await self.librespot.status())
            if view is not None and view["playing"]:
                await self.librespot.pause()
        except LibrespotUnavailable:
            return

    # --- buttons (the person's own intent) -------------------------------------------------

    async def control(self, action: Action) -> dict[str, Any]:
        """A button in the music mode. Returns the new state (asked again right away)."""
        local = await self._local()
        use_local = local is not None and local["item"] is not None
        try:
            if use_local:
                await self._local_control(action, local)  # type: ignore[arg-type]
                self.user_intervened(action)
            else:
                await self._web_control(action)
        except LibrespotUnavailable:
            return self._view("offline", None, error="receiver_unavailable")
        except SpotifyError as exc:
            if exc.code == "no_device":
                return self._view("no_device", None, error="no_device")
            if exc.code == "premium_required":
                return self._view("offline", None, error="premium_required")
            return self._failed(exc)
        await self._sleep(0.3)  # let Spotify apply it before asking
        return await self.state(fresh=True)

    async def _local_control(self, action: Action, local: dict[str, Any]) -> None:
        assert self.librespot is not None
        playing = bool(local.get("playing"))
        if action == "play_pause":
            action = "pause" if playing else "play"
        if action == "pause":
            await self.librespot.pause()
        elif action == "play":
            await self.librespot.resume()
        elif action == "next":
            await self.librespot.next()
        elif action == "previous":
            await self.librespot.previous()
        else:
            step = VOLUME_STEP if action == "volume_up" else -VOLUME_STEP
            await self.librespot.set_volume(int(local.get("volume") or 0) + step)

    async def _web_control(self, action: Action) -> None:
        current = await self.state()
        if current["status"] in ("not_configured", "not_connected"):
            raise SpotifyError(current["status"])
        if action == "play_pause":
            action = "pause" if current["playing"] else "play"
        if action == "pause":
            await self.spotify.pause()
        elif action == "play":
            await self.spotify.resume()
        elif action == "next":
            await self.spotify.next()
        elif action == "previous":
            await self.spotify.previous()
        else:
            volume = current.get("volume")
            if volume is None:
                raise SpotifyError("no_device")
            step = VOLUME_STEP if action == "volume_up" else -VOLUME_STEP
            await self.spotify.set_volume(max(0, min(100, int(volume) + step)))

    def user_intervened(self, action: str) -> None:
        """The person played, paused or changed the volume: focus must not undo it later."""
        if action in ("play", "pause", "play_pause", "next", "previous", "play_music"):
            self._paused_by_focus = False
        if action in ("volume", "volume_up", "volume_down"):
            self._restore_volume = self._ducked_to = None
        self._cached_at = 0.0  # the next state is asked again

    # --- audio focus -------------------------------------------------------------------------

    def focus_view(self) -> dict[str, Any]:
        return {
            "state": self._focus_applied,
            "pausedByFocus": self._paused_by_focus,
            "ducked": self._restore_volume is not None,
            "receiver": {None: "unknown", True: "online", False: "offline"}[self._local_ok],
        }

    async def set_focus(self, state: FocusState) -> dict[str, Any]:
        """What the screen's focus manager wants for Spotify. Coalesced: quick changes
        (talk, stop, talk) end in the last state, applied once each, in order."""
        self._focus_target = state
        async with self._focus_lock:
            if self._focus_target != self._focus_applied:
                await self._apply_focus(self._focus_target)
        return self.focus_view()

    async def _apply_focus(self, target: FocusState) -> None:
        try:
            if self.librespot is None:
                raise LibrespotUnavailable("not configured")
            raw = await self.librespot.status()
        except LibrespotUnavailable:
            # Spotify plays elsewhere (or nowhere): never touch another device. A volume or
            # a pause BMO still owes the receiver stays pending: retried when it answers.
            if not self._owes(target):
                self._focus_applied = target
            return
        view = parse_status(raw)
        try:
            if view is None or view["item"] is None:
                self._focus_applied = target  # nothing playing here: nothing to do
                return
            volume = int(view["volume"] or 0)
            if target in ("ducked", "suspended") and self._restore_volume is None:
                self._restore_volume = volume
                self._ducked_to = max(1, round(volume * self.duck_ratio)) if volume else 0
                await self.librespot.set_volume(self._ducked_to)  # type: ignore[union-attr]
            if target == "suspended":
                if view["playing"]:
                    await self.librespot.pause()  # type: ignore[union-attr]
                    self._paused_by_focus = True
            else:
                if self._paused_by_focus:
                    await self.librespot.resume()  # type: ignore[union-attr]
                    self._paused_by_focus = False  # only once it really resumed
            if target == "active" and self._restore_volume is not None:
                restore, ducked_to = self._restore_volume, self._ducked_to
                if volume == ducked_to:  # the person did not change it meanwhile
                    await self.librespot.set_volume(restore)  # type: ignore[union-attr]
                # Forgotten only once restored: a failed call keeps it for the next try.
                self._restore_volume = self._ducked_to = None
        except LibrespotUnavailable:
            log.info("music focus: receiver went away while applying %s", target)
            if self._owes(target):
                return  # not applied yet: the next focus change or poll tries again
        self._focus_applied = target

    def _owes(self, target: FocusState) -> bool:
        """Back to ``active`` with the receiver still ducked or paused by BMO."""
        return target == "active" and (self._restore_volume is not None or self._paused_by_focus)
