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
import re
from typing import Any

from starlette.types import ASGIApp, Receive, Scope, Send

# Exactly the share routes (app/api/share.py): /share/<token>, /share/<token>/<photo id> and
# /share/<token>/<photo id>/thumb, with the token and id formats of app/photos/share.py and
# app/photos/store.py (a test keeps them in sync). A prefix check is not enough: Starlette
# decodes "%2e%2e" and the static files resolve "..", so "/share/a/../../assets/x.js" would
# reach the screen's files (2026-12-28 audit).
SHARE_PATH = re.compile(r"/share/[A-Za-z0-9_-]{16,64}(?:/\d{8}-\d{6}-[0-9a-f]{4}(?:/thumb)?)?/?")


def is_share_path(path: str) -> bool:
    return SHARE_PATH.fullmatch(path) is not None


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
            or (scope["type"] == "http" and is_share_path(scope["path"]))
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


LOCAL_HEADER = "x-bmo-local"
_LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "[::1]", "::1"}


def screen_request_problem(
    client: tuple[str, int] | None, headers: dict[str, str] | Any
) -> str | None:
    """Why a request is not from BMO's own screen, or None.

    For actions that must never come from the network or from another web page (Wi-Fi,
    power, audio focus): the client is this machine, the request carries the
    ``X-BMO-Local: 1`` header (a cross-origin page cannot add it without a CORS preflight,
    which this backend never grants), and an ``Origin``, if sent, is a loopback address.
    """
    if not is_local(client):
        return "not_local"
    if headers.get(LOCAL_HEADER) != "1":
        return "missing_header"
    origin = headers.get("origin")
    if origin:
        from urllib.parse import urlsplit

        host = urlsplit(origin).hostname or ""
        if host not in _LOOPBACK_HOSTS and f"[{host}]" not in _LOOPBACK_HOSTS:
            return "cross_origin"
    return None
