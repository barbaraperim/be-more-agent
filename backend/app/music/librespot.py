"""go-librespot's local HTTP API: BMO's own Spotify Connect speaker on the Pi.

go-librespot (https://github.com/devgianlu/go-librespot) plays Spotify on the Pi under the
name "BMO". With ``server.enabled: true`` it answers on ``127.0.0.1:3678`` (config in
``deploy/pi/go-librespot.yml``). Through it the backend reads what is playing and changes
BMO's own volume or pauses him without the Web API: no rate limit, no internet round trip,
and never another device's volume.

Only loopback, only this process. Every call has a short timeout: a receiver that is not
running answers "unavailable" at once and the Web API is used instead.
"""

from __future__ import annotations

import logging
from typing import Any

import httpx

log = logging.getLogger(__name__)


class LibrespotUnavailable(Exception):
    pass


class LibrespotClient:
    def __init__(
        self,
        base_url: str,
        *,
        timeout_s: float = 1.5,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self._timeout = timeout_s
        self._transport = transport

    async def _call(self, method: str, path: str, body: dict[str, Any] | None = None) -> Any:
        try:
            async with httpx.AsyncClient(
                base_url=self.base_url, timeout=self._timeout, transport=self._transport
            ) as client:
                r = await client.request(method, path, json=body)
        except httpx.HTTPError as exc:
            raise LibrespotUnavailable(type(exc).__name__) from exc
        if r.status_code >= 400:
            raise LibrespotUnavailable(f"{method} {path} -> {r.status_code}")
        if not r.content:
            return None
        try:
            return r.json()
        except ValueError:
            return None

    async def status(self) -> dict[str, Any]:
        """go-librespot's ``GET /status``: device, playback and the current track."""
        data = await self._call("GET", "/status")
        return data if isinstance(data, dict) else {}

    async def pause(self) -> None:
        await self._call("POST", "/player/pause")

    async def resume(self) -> None:
        await self._call("POST", "/player/resume")

    async def next(self) -> None:
        await self._call("POST", "/player/next")

    async def previous(self) -> None:
        await self._call("POST", "/player/prev")

    async def set_volume(self, percent: int) -> None:
        """BMO's own output volume (0-100), mapped to go-librespot's volume steps."""
        status = await self.status()
        steps = int(status.get("volume_steps") or 100)
        value = round(max(0, min(100, percent)) * steps / 100)
        await self._call("POST", "/player/volume", {"volume": value})


def parse_status(data: dict[str, Any]) -> dict[str, Any] | None:
    """go-librespot's status as the music mode's playback view, or None when it has no
    session (nobody connected to "BMO" yet) or nothing loaded."""
    if not data or not data.get("username"):
        return None
    steps = int(data.get("volume_steps") or 100) or 100
    volume = round(int(data.get("volume") or 0) * 100 / steps)
    track = data.get("track") or None
    if data.get("stopped") or not isinstance(track, dict):
        return {"local": True, "item": None, "volume": volume, "playing": False}
    artists = track.get("artist_names") or []
    return {
        "local": True,
        "playing": not data.get("paused") and not data.get("buffering"),
        "loading": bool(data.get("buffering")),
        "volume": volume,
        "item": {
            "name": track.get("name"),
            "by": ", ".join(str(a) for a in artists[:2]) or None,
            "album": track.get("album_name"),
            "image": track.get("album_cover_url"),
            "durationMs": int(track.get("duration") or 0),
            "progressMs": int(track.get("position") or 0),
            "uri": track.get("uri"),
        },
        "device": {"name": data.get("device_name") or "BMO", "isBmo": True},
    }
