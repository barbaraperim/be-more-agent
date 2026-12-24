"""Who may talk to the backend from the local network.

On the Pi the screen runs on the device itself (loopback), so by default
(``BMO_LAN_ACCESS=share_only``) a client on another machine reaches only the photo share
pages (``/share/...``, opened from BMO's QR code). Everything else (API, WebSocket, the
screen) answers 403. ``all`` restores full access, e.g. to open the kiosk from another
computer during development. With ``BMO_HOST=127.0.0.1`` (the default) nothing is reachable
from the network anyway.
"""

from __future__ import annotations

import ipaddress
from typing import Any

from starlette.types import ASGIApp, Receive, Scope, Send

SHARE_PREFIX = "/share/"


def is_local(client: tuple[str, int] | None) -> bool:
    if client is None:  # unix socket
        return True
    try:
        ip = ipaddress.ip_address(client[0])
    except ValueError:
        return True  # not an IP (in-process test client): not from the network
    mapped = getattr(ip, "ipv4_mapped", None)
    return ip.is_loopback or bool(mapped and mapped.is_loopback)


class LanGuard:
    def __init__(self, app: ASGIApp, *, mode: str = "share_only") -> None:
        self.app = app
        self.mode = mode

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            self.mode == "all"
            or scope["type"] not in ("http", "websocket")
            or is_local(scope.get("client"))
            or (scope["type"] == "http" and scope["path"].startswith(SHARE_PREFIX))
        ):
            await self.app(scope, receive, send)
            return
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 1008})
            return
        body = b"BMO: only shared photos are available on the network."
        headers: list[Any] = [
            (b"content-type", b"text/plain; charset=utf-8"),
            (b"content-length", str(len(body)).encode()),
        ]
        await send({"type": "http.response.start", "status": 403, "headers": headers})
        await send({"type": "http.response.body", "body": body})
