"""The Wi-Fi as the screen sees it: explicit states, one operation at a time, and what must
happen when BMO changes networks (docs/network.md).

States: ``disconnected``, ``scanning``, ``connecting``, ``connected``, ``auth_failed``,
``unavailable`` (out of reach), ``no_internet`` (Wi-Fi without internet), and
``manager_unavailable`` (no NetworkManager, no permission).

After a network change, things tied to the old address stop: photo share links and the
Spotify QR code (their address is printed in a QR code), and services that use the internet
are asked again. Saves and photos are files on the device: they are never touched.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable
from typing import Any, Literal

from app.network.manager import NetworkError, NetworkManager, NetworkStatus

log = logging.getLogger(__name__)

Phase = Literal[
    "disconnected",
    "scanning",
    "connecting",
    "connected",
    "auth_failed",
    "unavailable",
    "no_internet",
    "manager_unavailable",
]
OnChange = Callable[[NetworkStatus, NetworkStatus], Awaitable[None]]


def phase_of(status: NetworkStatus) -> Phase:
    if not status.available:
        return "manager_unavailable"
    if not status.connected:
        return "disconnected"
    if status.internet in ("none", "limited", "portal"):
        return "no_internet"
    return "connected"


class NetworkService:
    def __init__(self, manager: NetworkManager, *, on_change: OnChange | None = None) -> None:
        self.manager = manager
        self.on_change = on_change
        self._lock = asyncio.Lock()
        self._busy: Phase | None = None  # scanning / connecting, while it lasts
        self._last_error: Phase | None = None
        self._last: NetworkStatus | None = None

    @property
    def adapter(self) -> str:
        return self.manager.name

    async def status(self) -> dict[str, Any]:
        status = await self.manager.status()
        await self._changed(status)
        phase: Phase = self._busy or phase_of(status)
        return {
            **status.to_json(),
            "phase": phase,
            "lastError": self._last_error,
            "simulated": self.manager.name == "simulated",
        }

    async def scan(self) -> dict[str, Any]:
        if self._lock.locked():
            return {"networks": [], "busy": True}
        async with self._lock:
            self._busy = "scanning"
            try:
                networks = await self.manager.scan(rescan=True)
            except NetworkError as exc:
                self._last_error = "manager_unavailable"
                return {"networks": [], "error": exc.code}
            finally:
                self._busy = None
        return {"networks": [n.to_json() for n in networks]}

    async def connect(
        self, ssid: str, password: str | None, *, hidden: bool = False
    ) -> dict[str, Any]:
        """Connect and report the outcome. The password is used once and dropped here."""
        if self._lock.locked():
            return {"ok": False, "error": "busy"}
        async with self._lock:
            self._busy = "connecting"
            self._last_error = None
            try:
                await self.manager.connect(ssid, password, hidden=hidden)
            except NetworkError as exc:
                self._last_error = (
                    exc.code  # type: ignore[assignment]
                    if exc.code in ("auth_failed", "unavailable", "manager_unavailable")
                    else None
                )
                return {"ok": False, "error": exc.code}
            finally:
                self._busy = None
                password = None  # noqa: F841 - do not keep it around
        return {"ok": True, **(await self.status())}

    async def disconnect(self) -> dict[str, Any]:
        async with self._lock:
            try:
                await self.manager.disconnect()
            except NetworkError as exc:
                return {"ok": False, "error": exc.code}
        return {"ok": True, **(await self.status())}

    async def forget(self, ssid: str) -> dict[str, Any]:
        async with self._lock:
            try:
                await self.manager.forget(ssid)
            except NetworkError as exc:
                return {"ok": False, "error": exc.code}
        return {"ok": True, **(await self.status())}

    async def _changed(self, status: NetworkStatus) -> None:
        old, self._last = self._last, status
        if old is None or self.on_change is None:
            return
        if (old.connected, old.ssid) != (status.connected, status.ssid) or (
            old.internet != status.internet
        ):
            try:
                await self.on_change(old, status)
            except Exception:
                log.exception("network change handler failed")
