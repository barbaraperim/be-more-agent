"""Connect Spotify from a phone: a QR code on BMO's screen (docs/spotify.md §1b).

Spotify only redirects to 127.0.0.1 or to HTTPS, and a phone can reach neither on the Pi.
So the login goes:

1. BMO shows a QR code with Spotify's authorize URL. Its redirect URI is a static HTTPS
   page on GitHub Pages (``frontend/public/spotify-callback.html``, the "relay").
2. The ``state`` carries BMO's local address (``http://192.168.x.y:8765``). After login the
   relay page, on the phone, navigates there with ``code`` and ``state``.
3. A tiny listener, open on the local network **only while the QR code is on screen**,
   accepts exactly that one request, trades the code for tokens and closes.

The code is useless without the PKCE verifier, which never leaves this process. Nothing
else of the backend is exposed to the network.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import socket
import time
from collections.abc import Awaitable, Callable
from html import escape
from typing import Any, Literal
from urllib.parse import parse_qs, urlsplit

from app.assistant.spotify import SpotifyError, SpotifyService

log = logging.getLogger(__name__)

PairingStatus = Literal["waiting", "connected", "expired", "failed", "cancelled"]
OnStatus = Callable[[PairingStatus, dict[str, Any]], Awaitable[None]]

CALLBACK_PATH = "/spotify/callback"
MAX_HEAD = 8192


def detect_lan_ip() -> str:
    """The address other devices on the Wi-Fi reach this one at (no packet is sent)."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("10.254.254.254", 1))
            ip = s.getsockname()[0]
        except OSError as exc:
            raise SpotifyError("no_network") from exc
    if ip.startswith("127."):
        raise SpotifyError("no_network")
    return ip


def _page(title: str, text: str, status: str = "200 OK") -> bytes:
    body = (
        "<!doctype html><meta charset=utf-8>"
        "<meta name=viewport content='width=device-width,initial-scale=1'>"
        "<title>BMO + Spotify</title>"
        "<body style='font-family:sans-serif;background:#7fd1b9;color:#1d3b33;"
        "display:grid;place-items:center;min-height:100vh;margin:0;text-align:center'>"
        f"<div style='padding:24px'><h1>{escape(title)}</h1><p>{escape(text)}</p></div>"
    ).encode()
    head = (
        f"HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\n"
        f"Content-Length: {len(body)}\r\nCache-Control: no-store\r\n"
        "Referrer-Policy: no-referrer\r\nConnection: close\r\n\r\n"
    ).encode()
    return head + body


class SpotifyPairing:
    def __init__(
        self,
        spotify: SpotifyService,
        *,
        relay_uri: str | None,
        port: int = 8765,
        host: str | None = None,
        ttl_s: float = 600.0,
        on_status: OnStatus | None = None,
        lan_ip: Callable[[], str] = detect_lan_ip,
    ) -> None:
        self.spotify = spotify
        self.relay_uri = relay_uri
        self.port = port
        self._host = host
        self.ttl_s = ttl_s
        self.on_status = on_status
        self._lan_ip = lan_ip
        self._server: asyncio.Server | None = None
        self._expiry: asyncio.Task[None] | None = None
        self._state: str | None = None
        self._url: str | None = None
        self._deadline = 0.0

    @property
    def available(self) -> bool:
        return self.spotify.configured and bool(self.relay_uri)

    @property
    def active(self) -> bool:
        return self._server is not None

    def view(self) -> dict[str, Any]:
        if not self.active:
            return {"active": False}
        left = max(0, int(self._deadline - time.monotonic()))
        return {"active": True, "url": self._url, "expiresInS": left}

    async def start(self) -> dict[str, Any]:
        """Open the listener and return what the QR code shows. Restarts a pairing that is
        already on screen (new code, new deadline)."""
        if not self.relay_uri:
            raise SpotifyError("not_configured", "SPOTIFY_RELAY_URI")
        await self._close()
        host = self._host or self._lan_ip()
        try:
            self._server = await asyncio.start_server(self._handle, host, self.port)
        except OSError as exc:
            raise SpotifyError("pairing_port_busy", f"{host}:{self.port}") from exc
        url, state = self.spotify.authorize(
            self.relay_uri, return_to=f"http://{host}:{self.port}", choose_account=True
        )
        self._state, self._url = state, url
        self._deadline = time.monotonic() + self.ttl_s
        self._expiry = asyncio.create_task(self._expire())
        log.info("spotify pairing open on %s:%s", host, self.port)
        view = self.view()
        await self._notify("waiting", {"url": url, "expiresInS": view["expiresInS"]})
        return view

    async def cancel(self) -> None:
        if self.active:
            await self._close()
            await self._notify("cancelled", {})

    async def _expire(self) -> None:
        await asyncio.sleep(self.ttl_s)
        self._expiry = None  # this task is ending: _close must not cancel it
        await self._close()
        await self._notify("expired", {})

    async def _close(self) -> None:
        if self._expiry is not None:
            self._expiry.cancel()
            self._expiry = None
        server, self._server = self._server, None
        self._state = self._url = None
        if server is not None:
            server.close()
            with contextlib.suppress(Exception):
                await asyncio.wait_for(server.wait_closed(), 2)

    async def _notify(self, status: PairingStatus, data: dict[str, Any]) -> None:
        if self.on_status is not None:
            try:
                await self.on_status(status, data)
            except Exception:
                log.exception("pairing status callback failed")

    async def _handle(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), 5)
            reply, outcome = await self._respond(head[:MAX_HEAD])
        except (asyncio.TimeoutError, asyncio.IncompleteReadError, asyncio.LimitOverrunError):
            reply, outcome = _page("Hmm", "Pedido inválido.", "400 Bad Request"), None
        try:
            writer.write(reply)
            await writer.drain()
        finally:
            writer.close()
        if outcome is not None:
            await self._close()
            await self._notify(outcome, {})

    async def _respond(self, head: bytes) -> tuple[bytes, PairingStatus | None]:
        line = head.split(b"\r\n", 1)[0].decode("latin-1")
        parts = line.split(" ")
        if len(parts) != 3 or parts[0] != "GET":
            return _page("Hmm", "Pedido inválido.", "405 Method Not Allowed"), None
        url = urlsplit(parts[1])
        if url.path != CALLBACK_PATH:
            return _page("Hmm", "Nada aqui.", "404 Not Found"), None
        query = {k: v[0] for k, v in parse_qs(url.query).items()}
        state = query.get("state", "")
        # Only the login this QR code started (a stray request changes nothing).
        if not self._state or state != self._state:
            return _page(
                "Esse código expirou", "Peça ao BMO um QR code novo.", "400 Bad Request"
            ), None
        if query.get("error") or not query.get("code"):
            return (
                _page("Não conectou", "O login no Spotify foi cancelado. Tente de novo."),
                "failed",
            )
        try:
            await self.spotify.finish_login(query["code"], state)
        except SpotifyError as exc:
            log.warning("spotify pairing failed: %s", exc)
            return (
                _page(
                    "Não conectou",
                    "O Spotify recusou. Essa conta precisa estar liberada no app do BMO "
                    "(User Management) e ser Premium.",
                ),
                "failed",
            )
        return (
            _page("Pronto! 🎶", "O BMO já pode tocar as suas músicas. Pode fechar esta página."),
            "connected",
        )
