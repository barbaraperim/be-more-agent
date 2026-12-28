"""Her YouTube account in the video mode (docs/video-mode.md, "Her account").

Google's login for TVs (the OAuth 2.0 device flow): BMO asks Google for a short code, shows
it with a QR code to google.com/device, and asks again every few seconds until she types it
on her phone and allows it. Read-only (``youtube.readonly``): her playlists, the videos she
liked, the channels she follows. "Watch later" and the history are not offered by Google.

The refresh token is kept in ``assistant_data_dir/youtube.json`` (mode 600; not in backups)
and never leaves the backend; the access token lives in memory only. Nothing of her account
is logged (the httpx filter in youtube.py hides every request to Google). The videos play
in YouTube's embedded player like a search's: only the ones that may be embedded.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
import re
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

import httpx

from app.video.youtube import _QUOTA, VIDEO_ID, Video, VideoError, _reasons

log = logging.getLogger(__name__)

DEVICE_CODE_URL = "https://oauth2.googleapis.com/device/code"
TOKEN_URL = "https://oauth2.googleapis.com/token"
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
API_URL = "https://www.googleapis.com/youtube/v3"
SCOPE = "https://www.googleapis.com/auth/youtube.readonly"
DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code"

PLAYLIST_ID = re.compile(r"^[A-Za-z0-9_-]{2,64}$")
CHANNEL_ID = re.compile(r"^UC[A-Za-z0-9_-]{22}$")
MAX_ITEMS = 50  # one page of the API; also the most a list on the screen holds

LoginStatus = Literal["idle", "waiting", "connected", "denied", "expired", "failed"]


@dataclass(frozen=True)
class Playlist:
    id: str
    title: str
    count: int

    def view(self) -> dict[str, Any]:
        return {"id": self.id, "title": self.title, "count": self.count}


@dataclass(frozen=True)
class Channel:
    id: str
    title: str

    def view(self) -> dict[str, str]:
        return {"id": self.id, "title": self.title}


@dataclass
class _Login:
    device_code: str
    user_code: str
    url: str
    deadline: float
    interval: float


def _text(value: Any, limit: int) -> str:
    return str(value or "").strip()[:limit]


class YouTubeAccount:
    def __init__(
        self,
        client_id: str | None,
        client_secret: str | None,
        token_file: Path,
        *,
        timeout_s: float = 8.0,
        transport: httpx.AsyncBaseTransport | None = None,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self._client_id = (client_id or "").strip()
        self._client_secret = (client_secret or "").strip()
        self._file = token_file
        self._timeout = timeout_s
        self._transport = transport
        self._clock = clock
        self._sleep = sleep
        self._refresh_token: str | None = self._load()
        self._access: tuple[str, float] | None = None  # token, expiry (clock)
        self._login: _Login | None = None
        self._poller: asyncio.Task[None] | None = None
        self.status: LoginStatus = "connected" if self._refresh_token else "idle"
        # Google refused the saved login (revoked, or 7 days in "Testing"): ask again.
        self.lost = False

    # --- state ------------------------------------------------------------------------------

    @property
    def configured(self) -> bool:
        return bool(self._client_id and self._client_secret)

    @property
    def connected(self) -> bool:
        return self.configured and self._refresh_token is not None

    def view(self) -> dict[str, Any]:
        """For the screen and the diagnostics: never a token."""
        login = None
        if self._login is not None and self.status == "waiting":
            login = {
                "code": self._login.user_code,
                "url": self._login.url,
                "seconds": max(0, round(self._login.deadline - self._clock())),
            }
        return {
            "configured": self.configured,
            "connected": self.connected,
            "status": self.status,
            "lost": self.lost,
            "login": login,
        }

    def _load(self) -> str | None:
        try:
            data = json.loads(self._file.read_text())
        except (OSError, ValueError):
            return None
        token = data.get("refresh_token") if isinstance(data, dict) else None
        return token if isinstance(token, str) and token else None

    def _save(self, refresh_token: str) -> None:
        self._file.parent.mkdir(parents=True, exist_ok=True)
        tmp = self._file.with_suffix(".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump({"refresh_token": refresh_token, "scope": SCOPE}, f)
        os.replace(tmp, self._file)

    def _forget(self) -> None:
        self._refresh_token = None
        self._access = None
        self._file.unlink(missing_ok=True)

    # --- HTTP -------------------------------------------------------------------------------

    async def _post(self, url: str, data: dict[str, str]) -> tuple[int, Any]:
        try:
            async with httpx.AsyncClient(
                timeout=self._timeout, transport=self._transport
            ) as client:
                resp = await client.post(url, data=data)
        except httpx.TimeoutException as exc:
            raise VideoError("unavailable", "timeout") from exc
        except httpx.HTTPError as exc:
            raise VideoError("no_network", type(exc).__name__) from exc
        try:
            return resp.status_code, resp.json()
        except ValueError:
            return resp.status_code, None

    # --- the login --------------------------------------------------------------------------

    async def start_login(self) -> dict[str, Any]:
        """A new code to type at google.com/device; BMO asks Google until she does."""
        if not self.configured:
            raise VideoError("not_configured")
        await self.cancel_login()
        status, data = await self._post(
            DEVICE_CODE_URL, {"client_id": self._client_id, "scope": SCOPE}
        )
        if status != 200 or not isinstance(data, dict) or "device_code" not in data:
            error = data.get("error") if isinstance(data, dict) else None
            log.warning("youtube login: no code (HTTP %s, %s)", status, error)
            raise VideoError(
                "client_rejected"
                if error in ("invalid_client", "unauthorized_client")
                else "unavailable",
                f"HTTP {status}",
            )
        self._login = _Login(
            device_code=str(data["device_code"]),
            user_code=_text(data.get("user_code"), 32),
            url=_text(data.get("verification_url") or data.get("verification_uri"), 200)
            or "https://www.google.com/device",
            deadline=self._clock() + float(data.get("expires_in") or 1800),
            interval=max(float(data.get("interval") or 5), 1.0),
        )
        self.status = "waiting"
        self.lost = False
        self._poller = asyncio.create_task(self._poll(self._login))
        return self.view()

    async def cancel_login(self) -> None:
        poller, self._poller = self._poller, None
        if poller is not None and not poller.done():
            poller.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await poller
        if self._login is not None and self.status == "waiting":
            self.status = "connected" if self._refresh_token else "idle"
        self._login = None

    async def _poll(self, login: _Login) -> None:
        interval = login.interval
        while True:
            await self._sleep(interval)
            if self._login is not login:
                return
            if self._clock() >= login.deadline:
                self._end(login, "expired")
                return
            try:
                status, data = await self._post(
                    TOKEN_URL,
                    {
                        "client_id": self._client_id,
                        "client_secret": self._client_secret,
                        "device_code": login.device_code,
                        "grant_type": DEVICE_GRANT,
                    },
                )
            except VideoError:
                continue  # a network blip: ask again at the next turn
            if self._login is not login:
                return
            error = data.get("error") if isinstance(data, dict) else None
            if status == 200 and isinstance(data, dict) and data.get("refresh_token"):
                self._save(str(data["refresh_token"]))
                self._refresh_token = str(data["refresh_token"])
                expires = float(data.get("expires_in") or 3600)
                if data.get("access_token"):
                    self._access = (str(data["access_token"]), self._clock() + expires - 60)
                self._end(login, "connected")
                log.info("youtube: account connected")
                return
            if error == "authorization_pending":
                continue
            if error == "slow_down":
                interval += 5
                continue
            outcome: LoginStatus = (
                "denied"
                if error == "access_denied"
                else "expired"
                if error == "expired_token"
                else "failed"
            )
            log.warning("youtube login ended: %s", error or f"HTTP {status}")
            self._end(login, outcome)
            return

    def _end(self, login: _Login, status: LoginStatus) -> None:
        if self._login is login:
            self._login = None
            self._poller = None
            self.status = status

    async def disconnect(self) -> None:
        """Forget the login here and ask Google to revoke it (best effort)."""
        await self.cancel_login()
        token = self._refresh_token
        self._forget()
        self.status = "idle"
        self.lost = False
        if token:
            with contextlib.suppress(VideoError):
                await self._post(REVOKE_URL, {"token": token})

    async def aclose(self) -> None:
        await self.cancel_login()

    # --- the API ----------------------------------------------------------------------------

    async def _token(self) -> str:
        if not self.connected:
            raise VideoError("not_connected")
        if self._access is not None and self._access[1] > self._clock():
            return self._access[0]
        assert self._refresh_token is not None
        status, data = await self._post(
            TOKEN_URL,
            {
                "client_id": self._client_id,
                "client_secret": self._client_secret,
                "refresh_token": self._refresh_token,
                "grant_type": "refresh_token",
            },
        )
        error = data.get("error") if isinstance(data, dict) else None
        if status == 200 and isinstance(data, dict) and data.get("access_token"):
            expires = float(data.get("expires_in") or 3600)
            self._access = (str(data["access_token"]), self._clock() + expires - 60)
            return self._access[0]
        if error == "invalid_grant":  # revoked, or the 7 days of an app in "Testing"
            log.warning("youtube: the saved login was refused; she must connect again")
            self._forget()
            self.status = "idle"
            self.lost = True
            raise VideoError("not_connected", "invalid_grant")
        if error in ("invalid_client", "unauthorized_client"):
            raise VideoError("client_rejected", str(error))
        raise VideoError("unavailable", f"token HTTP {status}")

    async def _get(self, path: str, params: dict[str, str], *, retry: bool = True) -> Any:
        token = await self._token()
        try:
            async with httpx.AsyncClient(
                timeout=self._timeout, transport=self._transport
            ) as client:
                resp = await client.get(
                    f"{API_URL}/{path}",
                    params=params,
                    headers={"Authorization": f"Bearer {token}"},
                )
        except httpx.TimeoutException as exc:
            raise VideoError("unavailable", "timeout") from exc
        except httpx.HTTPError as exc:
            raise VideoError("no_network", type(exc).__name__) from exc
        try:
            data = resp.json()
        except ValueError:
            data = None
        if resp.status_code == 401 and retry:
            self._access = None  # expired early: one new token, once
            return await self._get(path, params, retry=False)
        if resp.status_code != 200:
            if resp.status_code == 429 or _reasons(data) & _QUOTA:
                raise VideoError("quota_exceeded", f"HTTP {resp.status_code}")
            raise VideoError("unavailable", f"HTTP {resp.status_code}")
        if not isinstance(data, dict):
            raise VideoError("unavailable", "invalid JSON")
        return data

    async def playlists(self) -> tuple[Playlist, ...]:
        data = await self._get(
            "playlists",
            {"part": "snippet,contentDetails", "mine": "true", "maxResults": str(MAX_ITEMS)},
        )
        found: list[Playlist] = []
        for item in data.get("items") or []:
            if not isinstance(item, dict) or not PLAYLIST_ID.match(str(item.get("id", ""))):
                continue
            snippet = item.get("snippet") if isinstance(item.get("snippet"), dict) else {}
            details = item.get("contentDetails")
            count = details.get("itemCount") if isinstance(details, dict) else 0
            found.append(
                Playlist(
                    id=str(item["id"]),
                    title=_text(snippet.get("title"), 200) or "Playlist",
                    count=count if isinstance(count, int) and count >= 0 else 0,
                )
            )
        return tuple(found)

    async def subscriptions(self) -> tuple[Channel, ...]:
        data = await self._get(
            "subscriptions",
            {
                "part": "snippet",
                "mine": "true",
                "order": "alphabetical",
                "maxResults": str(MAX_ITEMS),
            },
        )
        found: list[Channel] = []
        for item in data.get("items") or []:
            snippet = item.get("snippet") if isinstance(item, dict) else None
            if not isinstance(snippet, dict):
                continue
            resource = snippet.get("resourceId")
            cid = resource.get("channelId") if isinstance(resource, dict) else None
            if not isinstance(cid, str) or not CHANNEL_ID.match(cid):
                continue
            found.append(Channel(id=cid, title=_text(snippet.get("title"), 100) or "Canal"))
        return tuple(found)

    async def liked(self) -> tuple[Video, ...]:
        data = await self._get(
            "videos",
            {"part": "snippet,status", "myRating": "like", "maxResults": str(MAX_ITEMS)},
        )
        found: list[Video] = []
        for item in data.get("items") or []:
            video = self._playable(item, str(item.get("id", "")) if isinstance(item, dict) else "")
            if video is not None and all(v.id != video.id for v in found):
                found.append(video)
        if not found:
            raise VideoError("not_found")
        return tuple(found)

    async def playlist_videos(self, playlist_id: str) -> tuple[Video, ...]:
        if not PLAYLIST_ID.match(playlist_id):
            raise VideoError("not_found")
        data = await self._get(
            "playlistItems",
            {"part": "snippet", "playlistId": playlist_id, "maxResults": str(MAX_ITEMS)},
        )
        ids: list[str] = []
        for item in data.get("items") or []:
            snippet = item.get("snippet") if isinstance(item, dict) else None
            resource = snippet.get("resourceId") if isinstance(snippet, dict) else None
            vid = resource.get("videoId") if isinstance(resource, dict) else None
            if isinstance(vid, str) and VIDEO_ID.match(vid) and vid not in ids:
                ids.append(vid)
        return await self._details(ids)

    async def channel_videos(self, channel_id: str) -> tuple[Video, ...]:
        """A channel's latest uploads (its "uploads" playlist: UC… → UU…)."""
        if not CHANNEL_ID.match(channel_id):
            raise VideoError("not_found")
        return await self.playlist_videos("UU" + channel_id[2:])

    async def _details(self, ids: list[str]) -> tuple[Video, ...]:
        """Titles, channels and whether each one may play here, in the list's order: deleted,
        private and not embeddable videos are left out (one call for up to 50)."""
        if not ids:
            raise VideoError("not_found")
        data = await self._get(
            "videos", {"part": "snippet,status", "id": ",".join(ids[:MAX_ITEMS])}
        )
        by_id = {
            str(item.get("id")): item for item in data.get("items") or [] if isinstance(item, dict)
        }
        found = [v for vid in ids if (v := self._playable(by_id.get(vid), vid)) is not None]
        if not found:
            raise VideoError("not_found")
        return tuple(found)

    @staticmethod
    def _playable(item: Any, vid: str) -> Video | None:
        if not isinstance(item, dict) or not VIDEO_ID.match(vid):
            return None
        snippet = item.get("snippet") if isinstance(item.get("snippet"), dict) else {}
        status = item.get("status") if isinstance(item.get("status"), dict) else {}
        if status.get("embeddable") is False or status.get("privacyStatus") == "private":
            return None
        if snippet.get("liveBroadcastContent") == "upcoming":
            return None
        return Video(
            id=vid,
            title=_text(snippet.get("title"), 200) or "Vídeo",
            channel=_text(snippet.get("channelTitle"), 100),
        )
