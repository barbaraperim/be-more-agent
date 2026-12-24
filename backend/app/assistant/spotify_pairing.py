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

Lifecycle. Each QR code is a *session* with its own generation number, listener, state and
expiry task. Only one session is current; starting a new one retires the old one first. A
session ends exactly once (connected, failed, expired, cancelled or replaced), and only the
session that is still current may close the listener, notify the screen or keep tokens: a
late callback, expiry or cancellation of an old session changes nothing. The listener is
closed on every path, including a failure right after it opened. The first valid callback
claims the session; a duplicate gets "already in progress" and is not exchanged again.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import socket
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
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


@dataclass(eq=False)
class _Session:
    generation: int
    host: str
    server: asyncio.Server | None = None
    state: str | None = None
    url: str | None = None
    deadline: float = 0.0
    expiry: asyncio.Task[None] | None = None
    claimed: bool = False  # a valid callback is being exchanged for tokens
    ended: bool = False
    settled: asyncio.Event = field(default_factory=asyncio.Event)  # the claim is over
    handlers: set[asyncio.Task[Any]] = field(default_factory=set)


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
        self._session: _Session | None = None
        self._generation = 0
        self._lock = asyncio.Lock()

    @property
    def available(self) -> bool:
        return self.spotify.configured and bool(self.relay_uri)

    @property
    def active(self) -> bool:
        return self._session is not None

    @property
    def generation(self) -> int:
        return self._generation

    def view(self) -> dict[str, Any]:
        s = self._session
        if s is None:
            return {"active": False}
        left = max(0, int(s.deadline - time.monotonic()))
        return {"active": True, "url": s.url, "expiresInS": left}

    async def start(self) -> dict[str, Any]:
        """Open the listener and return what the QR code shows. Restarts a pairing that is
        already on screen (new code, new deadline): the old one can no longer finish."""
        if not self.relay_uri:
            raise SpotifyError("not_configured", "SPOTIFY_RELAY_URI")
        async with self._lock:
            old = self._session
            if old is not None:
                await self._end(old)  # replaced: the new "waiting" says it all
            host = self._host or self._lan_ip()
            self._generation += 1
            session = _Session(self._generation, host)
            try:
                session.server = await asyncio.start_server(
                    lambda r, w: self._handle(session, r, w), host, self.port
                )
            except OSError as exc:
                raise SpotifyError("pairing_port_busy", f"{host}:{self.port}") from exc
            try:
                url, state = self.spotify.authorize(
                    self.relay_uri, return_to=f"http://{host}:{self.port}", choose_account=True
                )
            except BaseException:
                await self._close_server(session)  # never leave the port open
                raise
            session.state, session.url = state, url
            session.deadline = time.monotonic() + self.ttl_s
            session.expiry = asyncio.create_task(self._expire(session))
            self._session = session
            log.info("spotify pairing #%d open on %s:%s", session.generation, host, self.port)
            view = self.view()
        await self._notify("waiting", {"url": url, "expiresInS": view["expiresInS"]})
        return view

    async def cancel(self) -> None:
        """Close the QR code now (dismissed, network changed, shutting down)."""
        async with self._lock:
            session = self._session
            ended = session is not None and await self._end(session)
        if ended:
            await self._notify("cancelled", {})

    async def _expire(self, session: _Session) -> None:
        await asyncio.sleep(self.ttl_s)
        if session.claimed:
            # A login is being exchanged right at the deadline: let it finish (bounded by
            # the token request's own timeout).
            with contextlib.suppress(asyncio.TimeoutError):
                await asyncio.wait_for(session.settled.wait(), 30)
        async with self._lock:
            ended = await self._end(session, from_expiry=True)
        if ended:
            await self._notify("expired", {})

    async def _end(self, session: _Session, *, from_expiry: bool = False) -> bool:
        """End ``session`` if it is still the current one. Caller holds the lock."""
        if session.ended or self._session not in (session, None):
            return False
        session.ended = True
        if self._session is session:
            self._session = None
        if session.expiry is not None and not from_expiry:
            session.expiry.cancel()
        session.expiry = None
        session.state = session.url = None
        await self._close_server(session)
        return True

    async def _close_server(self, session: _Session) -> None:
        """Stop listening now (the socket closes synchronously) and drop other connections.
        Not ``wait_closed()``: it would wait for the handler that may be calling this."""
        server, session.server = session.server, None
        if server is None:
            return
        server.close()
        current = asyncio.current_task()
        for task in list(session.handlers):
            if task is not current:
                task.cancel()

    async def _notify(self, status: PairingStatus, data: dict[str, Any]) -> None:
        if self.on_status is not None:
            try:
                await self.on_status(status, data)
            except Exception:
                log.exception("pairing status callback failed")

    async def _handle(
        self, session: _Session, reader: asyncio.StreamReader, writer: asyncio.StreamWriter
    ) -> None:
        task = asyncio.current_task()
        if task is not None:
            session.handlers.add(task)
        try:
            try:
                head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), 5)
                reply, outcome = await self._respond(session, head[:MAX_HEAD])
            except (asyncio.TimeoutError, asyncio.IncompleteReadError, asyncio.LimitOverrunError):
                reply, outcome = _page("Hmm", "Pedido inválido.", "400 Bad Request"), None
            if outcome is not None:
                # The screen knows before the phone does; the listener closes either way.
                async with self._lock:
                    ended = await self._end(session)
                if ended:
                    await self._notify(outcome, {})
            with contextlib.suppress(ConnectionError):
                writer.write(reply)
                await writer.drain()
        finally:
            writer.close()
            if session.claimed:
                session.settled.set()
            if task is not None:
                session.handlers.discard(task)

    def _accepts(self, session: _Session) -> bool:
        return not session.ended and self._session is session

    async def _respond(self, session: _Session, head: bytes) -> tuple[bytes, PairingStatus | None]:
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
        if not self._accepts(session) or not session.state or state != session.state:
            return _page(
                "Esse código expirou", "Peça ao BMO um QR code novo.", "400 Bad Request"
            ), None
        if session.claimed:
            return _page(
                "Já estou conectando", "Esse login já chegou. Olhe a tela do BMO.", "409 Conflict"
            ), None
        session.claimed = True
        if query.get("error") or not query.get("code"):
            return (
                _page("Não conectou", "O login no Spotify foi cancelado. Tente de novo."),
                "failed",
            )
        try:
            # Tokens are kept only if this session is still the current one by then.
            await self.spotify.finish_login(
                query["code"], state, accept=lambda: self._accepts(session)
            )
        except SpotifyError as exc:
            log.warning("spotify pairing failed: %s", exc.code)
            if exc.code == "superseded":
                return _page("Esse código expirou", "Peça ao BMO um QR code novo."), None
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
