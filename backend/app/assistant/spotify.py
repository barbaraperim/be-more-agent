"""Spotify: BMO controls playback on a Spotify Connect device (docs/spotify.md).

Spotify plays on a Connect device: ideally BMO's own screen, where Spotify's Web Playback SDK
runs under the name "BMO" (frontend ``features/music/webPlayer.ts``), or any Spotify app of
the same account (phone, desktop). The backend holds the OAuth tokens (PKCE, no client
secret) and calls the Web API. Needs a Premium account (Spotify's rule for playback).

Tokens live in ``assistant_data_dir/spotify.json`` (mode 600), never in the repository. Only
the short-lived access token goes to the screen on this machine, because the SDK needs it
(``player_token``); the refresh token never leaves the backend.
"""

from __future__ import annotations

import asyncio
import base64
import contextlib
import hashlib
import json
import logging
import os
import secrets
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal
from urllib.parse import urlencode

import httpx

log = logging.getLogger(__name__)


def _fsync_dir(path: Path) -> None:
    """Makes the rename durable (not available everywhere; best effort)."""
    try:
        fd = os.open(path, os.O_RDONLY)
    except OSError:
        return
    try:
        os.fsync(fd)
    except OSError:
        pass
    finally:
        os.close(fd)


AUTH_URL = "https://accounts.spotify.com/authorize"
TOKEN_URL = "https://accounts.spotify.com/api/token"
API = "https://api.spotify.com/v1"
SCOPES = (
    "user-read-playback-state user-modify-playback-state user-read-currently-playing "
    # The Web Playback SDK on BMO's screen (Spotify requires all three).
    "streaming user-read-email user-read-private"
)
STREAM_SCOPE = "streaming"
# Personal tier (Feb 2026): search returns at most 10 results.
SEARCH_LIMIT = 5

Kind = Literal["track", "artist", "album", "playlist"]


class SpotifyError(Exception):
    """``code`` is what the tool reports: not_connected, needs_reconnect, no_device, not_found,
    premium_required, rate_limited, auth_failed, unavailable."""

    def __init__(self, code: str, detail: str = "", *, retry_after_s: float | None = None) -> None:
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code
        self.detail = detail
        self.retry_after_s = retry_after_s  # rate_limited: what Spotify asked (Retry-After)


@dataclass(frozen=True)
class Found:
    kind: Kind
    uri: str
    name: str
    by: str  # artist(s) or playlist owner; empty for an artist

    def view(self) -> dict[str, Any]:
        return {"kind": self.kind, "name": self.name, "by": self.by or None}


def _pkce() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(64)[:96]
    digest = hashlib.sha256(verifier.encode()).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode()
    return verifier, challenge


class SpotifyService:
    def __init__(
        self,
        *,
        client_id: str | None,
        redirect_uri: str,
        token_file: Path,
        device_name: str = "BMO",
        timeout_s: float = 8.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.client_id = client_id
        self.redirect_uri = redirect_uri
        self.device_name = device_name
        self._file = token_file
        self._timeout = timeout_s
        self._transport = transport
        # state -> (PKCE verifier, created, redirect URI used for that login)
        self._pending: dict[str, tuple[str, float, str]] = {}
        self._tokens: dict[str, Any] = self._load()
        self._lock = asyncio.Lock()
        # Told about every playback change the person asked for (the music player tells the
        # screen, so audio focus does not undo it: app/music/player.py).
        self.on_user_action: Callable[[str], None] | None = None
        # The Connect device id of the Web Playback SDK on BMO's screen, while it is ready.
        self.web_device_id: str | None = None

    def _user_action(self, action: str) -> None:
        if self.on_user_action is not None:
            self.on_user_action(action)

    # --- state ------------------------------------------------------------------------

    @property
    def configured(self) -> bool:
        return bool(self.client_id)

    @property
    def connected(self) -> bool:
        return self.configured and bool(self._tokens.get("refresh_token"))

    @property
    def can_stream(self) -> bool:
        """The login allows playing on BMO's screen. A login from before the web player
        (no ``streaming`` scope) still controls other devices: connect again to fix it."""
        return self.connected and STREAM_SCOPE in str(self._tokens.get("scope", "")).split()

    def status(self) -> dict[str, Any]:
        return {
            "configured": self.configured,
            "connected": self.connected,
            "canStream": self.can_stream,
            "deviceName": self.device_name,
            "redirectUri": self.redirect_uri,
        }

    def _load(self) -> dict[str, Any]:
        try:
            data = json.loads(self._file.read_text())
            return data if isinstance(data, dict) else {}
        except (OSError, ValueError):
            return {}

    def _save(self) -> None:
        self._file.parent.mkdir(parents=True, exist_ok=True)
        tmp = self._file.with_suffix(".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump(self._tokens, f)
            # On disk before it counts: a power cut right after a login (a portable BMO) must
            # not leave an empty file or lose the login (like app/saves/store.py).
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, self._file)
        _fsync_dir(self._file.parent)

    def disconnect(self) -> None:
        self._tokens = {}
        self._file.unlink(missing_ok=True)

    # --- OAuth (authorization code + PKCE) ----------------------------------------------

    def login_url(self) -> str:
        """Login in a browser on this machine: Spotify comes back to 127.0.0.1."""
        return self.authorize(self.redirect_uri)[0]

    def authorize(
        self, redirect_uri: str, *, return_to: str | None = None, choose_account: bool = False
    ) -> tuple[str, str]:
        """The Spotify authorize URL and its ``state``. ``return_to`` (phone pairing) rides in
        the state so the HTTPS relay page knows where on the local network to send the code;
        it is not secret, the PKCE verifier never leaves this process."""
        if not self.client_id:
            raise SpotifyError("not_configured")
        now = time.monotonic()
        self._pending = {s: v for s, v in self._pending.items() if now - v[1] < 600}
        state = secrets.token_urlsafe(18)
        if return_to:
            state += "." + base64.urlsafe_b64encode(return_to.encode()).rstrip(b"=").decode()
        verifier, challenge = _pkce()
        self._pending[state] = (verifier, now, redirect_uri)
        query = {
            "client_id": self.client_id,
            "response_type": "code",
            "redirect_uri": redirect_uri,
            "code_challenge_method": "S256",
            "code_challenge": challenge,
            "scope": SCOPES,
            "state": state,
        }
        if choose_account:
            query["show_dialog"] = "true"  # lets someone else log in on a shared phone
        return f"{AUTH_URL}?{urlencode(query)}", state

    def pending(self, state: str) -> bool:
        return state in self._pending

    async def finish_login(
        self, code: str, state: str, *, accept: Callable[[], bool] | None = None
    ) -> None:
        """Trade the code for tokens. ``accept`` (phone pairing) is asked right before the
        tokens are kept: a login whose QR code was cancelled or replaced meanwhile is
        dropped (``superseded``) and the current account stays."""
        pending = self._pending.pop(state, None)  # one use per state, even if this fails
        if pending is None or not self.client_id:
            raise SpotifyError("auth_failed", "unknown or expired state")
        data = {
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": pending[2],
            "client_id": self.client_id,
            "code_verifier": pending[0],
        }
        # Serialized with token refreshes: a refresh of the old account finishing late must
        # not overwrite the new account's tokens.
        async with self._lock:
            await self._token_request(data, accept=accept)

    def forget_pending(self) -> None:
        """Drop every login in progress (their codes can no longer be exchanged)."""
        self._pending.clear()

    async def _token_request(
        self, data: dict[str, str], *, accept: Callable[[], bool] | None = None
    ) -> None:
        async with self._client() as client:
            try:
                r = await client.post(TOKEN_URL, data=data)
            except httpx.HTTPError as exc:
                raise SpotifyError("unavailable", type(exc).__name__) from exc
        if r.status_code != 200:
            if data["grant_type"] == "refresh_token" and r.status_code == 400:
                self.disconnect()  # revoked: the dashboard shows "connect" again
                raise SpotifyError("not_connected", "refresh token rejected")
            raise SpotifyError("auth_failed", f"token endpoint {r.status_code}")
        body = r.json()
        if accept is not None and not accept():
            raise SpotifyError("superseded", "login no longer wanted")
        refreshing = data["grant_type"] == "refresh_token"
        self._tokens = {
            "access_token": body["access_token"],
            # Spotify may or may not rotate the refresh token.
            "refresh_token": body.get("refresh_token") or self._tokens.get("refresh_token"),
            "expires_at": time.time() + int(body.get("expires_in", 3600)) - 60,
            # What this login allows (a refresh keeps it when Spotify leaves it out).
            "scope": str(
                body.get("scope") or (self._tokens.get("scope", "") if refreshing else "")
            ),
        }
        self._save()

    async def _access_token(self) -> str:
        if not self.connected:
            raise SpotifyError("not_connected")
        async with self._lock:
            if time.time() >= float(self._tokens.get("expires_at", 0)):
                await self._token_request(
                    {
                        "grant_type": "refresh_token",
                        "refresh_token": self._tokens["refresh_token"],
                        "client_id": self.client_id or "",
                    }
                )
            return str(self._tokens["access_token"])

    async def player_token(self) -> dict[str, Any]:
        """The access token for the Web Playback SDK on BMO's screen, and when it expires
        (ms since the epoch). Never the refresh token."""
        if self.connected and not self.can_stream:
            raise SpotifyError("needs_reconnect")
        token = await self._access_token()
        return {"token": token, "expiresAt": int(float(self._tokens["expires_at"]) * 1000)}

    # --- Web API ------------------------------------------------------------------------

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(timeout=self._timeout, transport=self._transport)

    async def _api(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        json_body: dict[str, Any] | None = None,
    ) -> dict[str, Any] | None:
        token = await self._access_token()
        async with self._client() as client:
            try:
                r = await client.request(
                    method,
                    f"{API}{path}",
                    params=params,
                    json=json_body,
                    headers={"Authorization": f"Bearer {token}"},
                )
            except httpx.HTTPError as exc:
                raise SpotifyError("unavailable", type(exc).__name__) from exc
        if r.status_code in (200, 201) and r.content:
            return r.json()
        if r.status_code < 300:
            return None
        reason = ""
        with contextlib.suppress(ValueError, AttributeError):
            reason = str(r.json().get("error", {}).get("reason", ""))
        if r.status_code == 401:
            self._tokens["expires_at"] = 0  # refresh on the next call
            raise SpotifyError("auth_failed", "401")
        if r.status_code == 403 and reason == "PREMIUM_REQUIRED":
            raise SpotifyError("premium_required")
        if r.status_code == 404 and reason == "NO_ACTIVE_DEVICE":
            raise SpotifyError("no_device")
        if r.status_code == 429:
            retry = None
            with contextlib.suppress(TypeError, ValueError):
                retry = float(r.headers.get("retry-after"))
            raise SpotifyError("rate_limited", retry_after_s=retry)
        raise SpotifyError("unavailable", f"{method} {path} -> {r.status_code} {reason}")

    async def device_id(self) -> str:
        """BMO's own Connect device if it is online (the screen's web player, else a device
        with BMO's name), else whatever is playing now, else the only device there is.
        Raises ``no_device`` otherwise, or ``needs_reconnect`` when the login is too old to
        play on BMO's screen."""
        data = await self._api("GET", "/me/player/devices") or {}
        devices = [d for d in data.get("devices", []) if d.get("id") and not d.get("is_restricted")]
        wanted = self.device_name.casefold()
        for pick in (
            [d for d in devices if self.web_device_id and d.get("id") == self.web_device_id],
            [d for d in devices if str(d.get("name", "")).casefold() == wanted],
            [d for d in devices if d.get("is_active")],
            devices if len(devices) == 1 else [],
        ):
            if pick:
                return str(pick[0]["id"])
        raise SpotifyError("no_device" if self.can_stream else "needs_reconnect")

    async def search(self, query: str, kind: Kind) -> Found:
        data = await self._api(
            "GET", "/search", params={"q": query, "type": kind, "limit": SEARCH_LIMIT}
        )
        items = [i for i in ((data or {}).get(f"{kind}s", {}).get("items") or []) if i]
        if not items:
            raise SpotifyError("not_found")
        item = items[0]
        if kind == "artist":
            by = ""
        elif kind == "playlist":
            by = str((item.get("owner") or {}).get("display_name") or "")
        else:
            by = ", ".join(a.get("name", "") for a in item.get("artists", [])[:2])
        return Found(kind=kind, uri=str(item["uri"]), name=str(item.get("name", "")), by=by)

    async def play(self, found: Found, device_id: str) -> None:
        body = {"uris": [found.uri]} if found.kind == "track" else {"context_uri": found.uri}
        await self._api("PUT", "/me/player/play", params={"device_id": device_id}, json_body=body)
        self._user_action("play_music")

    async def pause(self) -> None:
        await self._api("PUT", "/me/player/pause")
        self._user_action("pause")

    async def resume(self) -> None:
        await self._api("PUT", "/me/player/play", params={"device_id": await self.device_id()})
        self._user_action("play")

    async def next(self) -> None:
        await self._api("POST", "/me/player/next")
        self._user_action("next")

    async def previous(self) -> None:
        await self._api("POST", "/me/player/previous")
        self._user_action("previous")

    async def set_volume(self, percent: int) -> None:
        await self._api("PUT", "/me/player/volume", params={"volume_percent": percent})
        self._user_action("volume")

    async def now_playing(self) -> dict[str, Any]:
        data = await self._api("GET", "/me/player")  # 204 (None): nothing anywhere
        item = (data or {}).get("item")
        volume = ((data or {}).get("device") or {}).get("volume_percent")
        if not item:
            return {"playing": False, "volume": volume}
        return {
            "volume": volume,
            "playing": bool(data and data.get("is_playing")),
            "name": item.get("name"),
            "by": ", ".join(a.get("name", "") for a in item.get("artists", [])[:2]) or None,
            "album": (item.get("album") or {}).get("name"),
        }

    async def playback(self) -> dict[str, Any]:
        """The music mode's view of ``GET /me/player``: track, cover, progress, volume and
        which device plays (never assumed to be BMO). No tokens in it."""
        data = await self._api("GET", "/me/player") or {}
        device = data.get("device") or {}
        name = str(device.get("name") or "")
        view: dict[str, Any] = {
            "local": False,
            "playing": bool(data.get("is_playing")),
            "volume": device.get("volume_percent"),
            "device": (
                {
                    "name": name,
                    "type": device.get("type"),
                    "isBmo": bool(self.web_device_id and device.get("id") == self.web_device_id)
                    or name.casefold() == self.device_name.casefold(),
                }
                if device
                else None
            ),
            "item": None,
        }
        item = data.get("item")
        if item:
            images = (item.get("album") or {}).get("images") or []
            # The smallest cover that is still sharp on an 800 × 480 screen (~300 px).
            images = sorted(images, key=lambda i: int(i.get("width") or 0))
            image = next((i for i in images if int(i.get("width") or 0) >= 250), None) or (
                images[-1] if images else None
            )
            view["item"] = {
                "name": item.get("name"),
                "by": ", ".join(a.get("name", "") for a in item.get("artists", [])[:2]) or None,
                "album": (item.get("album") or {}).get("name"),
                "image": image.get("url") if image else None,
                "durationMs": int(item.get("duration_ms") or 0),
                "progressMs": int(data.get("progress_ms") or 0),
                "uri": item.get("uri"),
            }
        return view
