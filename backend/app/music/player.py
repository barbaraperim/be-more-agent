"""The music mode's player: what is playing and the buttons (docs/music-mode.md).

Spotify plays on BMO's own screen (Spotify's Web Playback SDK, frontend
``features/music/webPlayer.ts``) or on another device of the account. The screen reports its
player here (``report``): its Connect device id, what it plays and its audio focus. Audio
focus is applied on the screen, next to the sound (docs/audio-focus.md); the backend only
counts what the person asked for (``user_intervened``), so the screen never undoes it.

State. The screen's report is used first (free, instant, progress estimated from the clock).
Otherwise the Web API is asked at most every ``poll_s`` seconds; in between, the cached state
is returned with the progress estimated from the clock. Errors back off (5 s → 60 s, or
Spotify's ``Retry-After``). Nobody asks anything while the music mode is closed: the screen
polls only while it is open.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import time
from collections.abc import Awaitable, Callable
from typing import Any, Literal

from app.assistant.spotify import SpotifyError, SpotifyService

log = logging.getLogger(__name__)

Action = Literal["play_pause", "play", "pause", "next", "previous", "volume_up", "volume_down"]
VOLUME_STEP = 10
BACKOFF_MIN_S = 5.0
BACKOFF_MAX_S = 60.0
# The screen reports every 15 s while its player is ready: older than this, it went away
# without saying so (page reloaded or closed).
REPORT_TTL_S = 45.0
PLAYBACK_ACTIONS = ("play", "pause", "play_pause", "next", "previous", "play_music")
VOLUME_ACTIONS = ("volume", "volume_up", "volume_down")


class MusicPlayer:
    def __init__(
        self,
        spotify: SpotifyService,
        *,
        poll_s: float = 5.0,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self.spotify = spotify
        self.poll_s = poll_s
        self._clock = clock
        self._sleep = sleep
        self._cache: dict[str, Any] | None = None
        self._cached_at = 0.0
        self._backoff_s = 0.0
        self._retry_at = 0.0
        self._last_error: str | None = None
        # The screen's web player, as last reported.
        self._local_view: dict[str, Any] | None = None
        self._reported_at: float | None = None
        self._player_ready = False
        self._focus: dict[str, Any] | None = None
        # What the person asked for, counted (the screen's focus compares them).
        self._actions = {"playback": 0, "volume": 0}
        spotify.on_user_action = self.user_intervened

    # --- the screen's web player -------------------------------------------------------------

    def report(
        self,
        device_id: str | None,
        playback: dict[str, Any] | None,
        focus: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """The screen's web player: ready (its device id) or gone (None), what it plays
        (None: nothing loaded) and its audio focus. Answers what the person did so far."""
        self.spotify.web_device_id = device_id
        self._player_ready = device_id is not None
        self._reported_at = self._clock()
        self._local_view = (
            {
                **playback,
                "local": True,
                "device": {"name": self.spotify.device_name, "isBmo": True},
            }
            if device_id is not None and playback is not None
            else None
        )
        self._focus = focus
        return {"userActions": dict(self._actions)}

    def _fresh_report(self) -> bool:
        return self._reported_at is not None and self._clock() - self._reported_at <= REPORT_TTL_S

    def _local(self) -> dict[str, Any] | None:
        if self._local_view is None or not self._fresh_report():
            return None
        assert self._reported_at is not None
        view = dict(self._local_view)
        item = view.get("item")
        if item and view.get("playing"):
            elapsed_ms = int((self._clock() - self._reported_at) * 1000)
            item = dict(item)
            item["progressMs"] = min(item["durationMs"], item["progressMs"] + elapsed_ms)
            view["item"] = item
        return view

    def receiver_view(self) -> dict[str, Any]:
        """For the diagnostics: is the screen's player there, and its audio focus."""
        if self._reported_at is None:
            return {"player": "unknown", "focus": None}
        fresh = self._fresh_report()
        return {
            "player": "online" if fresh and self._player_ready else "offline",
            "focus": self._focus if fresh else None,
        }

    # --- state -----------------------------------------------------------------------------

    async def state(self, *, fresh: bool = False) -> dict[str, Any]:
        """What the music mode shows. Never contains tokens."""
        local = self._local()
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
        """Shutting down: pause BMO's own player if it plays (through the Web API: the screen
        may already be closing). Another device's music is never touched (the person may be
        listening there)."""
        local = self._local()
        if local is None or not local.get("playing"):
            return
        with contextlib.suppress(SpotifyError):
            await self.spotify.pause()

    # --- buttons (the person's own intent) -------------------------------------------------

    async def control(self, action: Action) -> dict[str, Any]:
        """A button in the music mode. Returns the new state (asked again right away)."""
        try:
            await self._web_control(action)
        except SpotifyError as exc:
            if exc.code == "no_device":
                return self._view("no_device", None, error="no_device")
            if exc.code == "premium_required":
                return self._view("offline", None, error="premium_required")
            return self._failed(exc)
        await self._sleep(0.3)  # let Spotify apply it before asking
        return await self.state(fresh=True)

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
        """The person played, paused, skipped or changed the volume (voice or buttons): the
        screen's audio focus must not undo it, and the next state is asked again."""
        if action in PLAYBACK_ACTIONS:
            self._actions["playback"] += 1
        if action in VOLUME_ACTIONS:
            self._actions["volume"] += 1
        self._cached_at = 0.0
