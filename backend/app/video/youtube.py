"""YouTube search for the video mode (docs/video-mode.md).

The YouTube Data API v3 with an API key (``YOUTUBE_API_KEY``): no Google login. The key
stays here, in the backend; the screen only gets video ids and titles, and plays them in
YouTube's own embedded player. Only videos that may be embedded and played outside YouTube
come back (``videoEmbeddable``, ``videoSyndicated``).

A search costs 100 of the 10,000 free daily quota units, so repeated searches are kept for
a day, and once the quota is gone BMO stops asking for an hour. What was searched is never
logged.
"""

from __future__ import annotations

import html
import logging
import re
import time
import unicodedata
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Literal

import httpx

log = logging.getLogger(__name__)

SEARCH_URL = "https://www.googleapis.com/youtube/v3/search"
VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")

VideoErrorCode = Literal[
    "not_configured",
    "no_network",
    "quota_exceeded",
    "key_rejected",
    "unavailable",
    "not_found",
    "not_open",
    # Her account (account.py).
    "not_connected",
    "client_rejected",
]

# Reasons Google gives (error.errors[].reason, or error.details[].reason).
_QUOTA = {"quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded", "userRateLimitExceeded"}
_KEY = {
    "keyInvalid",
    "keyExpired",
    "API_KEY_INVALID",
    "API_KEY_SERVICE_BLOCKED",
    "API_KEY_HTTP_REFERRER_BLOCKED",
    "API_KEY_IP_ADDRESS_BLOCKED",
    "accessNotConfigured",
    "SERVICE_DISABLED",
    "ipRefererBlocked",
    "forbidden",
}


class _HideSearches(logging.Filter):
    """httpx logs every request URL at INFO. A search URL carries what was searched, and her
    account's carry her playlists and channels: no request to Google is logged."""

    def filter(self, record: logging.LogRecord) -> bool:
        return "googleapis.com" not in record.getMessage()


logging.getLogger("httpx").addFilter(_HideSearches())


class VideoError(Exception):
    def __init__(self, code: VideoErrorCode, detail: str = "") -> None:
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code: VideoErrorCode = code


@dataclass(frozen=True)
class Video:
    id: str
    title: str
    channel: str

    def view(self) -> dict[str, str]:
        return {"id": self.id, "title": self.title, "channel": self.channel}


def _fold(text: str) -> str:
    norm = unicodedata.normalize("NFKD", text.lower())
    return " ".join("".join(c for c in norm if not unicodedata.combining(c)).split())


# "(Official Music Video)", "[Clipe Oficial]", "| Vevo": what BMO does not read aloud.
_TAIL = re.compile(r"\s*(\([^()]*\)|\[[^\[\]]*\]|\|[^|]*)\s*$")


def short_title(title: str) -> str:
    """The title without the bracketed tails ("(Official Video)", "[4K]") for BMO to say."""
    short = title.strip()
    while True:
        cut = _TAIL.sub("", short)
        if cut == short or not cut.strip():
            return short
        short = cut


def _reasons(data: Any) -> set[str]:
    err = data.get("error") if isinstance(data, dict) else None
    if not isinstance(err, dict):
        return set()
    found = {str(e.get("reason")) for e in err.get("errors") or [] if isinstance(e, dict)}
    found |= {str(d.get("reason")) for d in err.get("details") or [] if isinstance(d, dict)}
    return found


class YouTubeSearch:
    """Search with a day-long cache and a pause after the quota runs out."""

    def __init__(
        self,
        api_key: str | None,
        *,
        max_results: int = 5,
        region: str = "BR",
        language: str = "pt",
        cache_s: float = 24 * 3600,
        cache_size: int = 200,
        quota_pause_s: float = 3600,
        timeout_s: float = 6.0,
        transport: httpx.AsyncBaseTransport | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._key = (api_key or "").strip()
        self.max_results = max_results
        self.region = region
        self.language = language
        self.cache_s = cache_s
        self.cache_size = cache_size
        self.quota_pause_s = quota_pause_s
        self._timeout = timeout_s
        self._transport = transport
        self._clock = clock
        self._cache: OrderedDict[str, tuple[float, tuple[Video, ...]]] = OrderedDict()
        self._quota_until = 0.0
        self.searches = 0  # real API calls since start (not cache hits)
        # The last real search: "ok" or an error code (diagnostics; never the words).
        self.last_result: str | None = None

    @property
    def configured(self) -> bool:
        return bool(self._key)

    async def search(self, query: str) -> tuple[Video, ...]:
        if not self.configured:
            raise VideoError("not_configured")
        key = _fold(query)
        if not key:
            raise VideoError("not_found")
        now = self._clock()
        hit = self._cache.get(key)
        if hit is not None and hit[0] > now:
            self._cache.move_to_end(key)
            return hit[1]
        if now < self._quota_until:
            raise VideoError("quota_exceeded", "waiting for the daily quota")
        try:
            videos = await self._fetch(query)
        except VideoError as exc:
            self.last_result = exc.code
            if exc.code == "quota_exceeded":
                self._quota_until = now + self.quota_pause_s
            log.warning("youtube search failed: %s", exc.code)
            raise
        self.last_result = "ok"
        self._cache[key] = (now + self.cache_s, videos)
        self._cache.move_to_end(key)
        while len(self._cache) > self.cache_size:
            self._cache.popitem(last=False)
        if not videos:
            raise VideoError("not_found")
        return videos

    async def _fetch(self, query: str) -> tuple[Video, ...]:
        params = {
            "part": "snippet",
            "type": "video",
            "q": query,
            "maxResults": str(self.max_results),
            "videoEmbeddable": "true",
            "videoSyndicated": "true",
            "regionCode": self.region,
            "relevanceLanguage": self.language,
            # The person's choice (docs/video-mode.md): no SafeSearch filtering.
            "safeSearch": "none",
        }
        self.searches += 1
        try:
            async with httpx.AsyncClient(
                timeout=self._timeout, transport=self._transport
            ) as client:
                # The key goes in a header, never in the URL (URLs end up in logs).
                resp = await client.get(
                    SEARCH_URL, params=params, headers={"X-Goog-Api-Key": self._key}
                )
        except httpx.TimeoutException as exc:
            raise VideoError("unavailable", "timeout") from exc
        except httpx.HTTPError as exc:
            raise VideoError("no_network", type(exc).__name__) from exc
        try:
            data = resp.json()
        except ValueError:
            data = None
        if resp.status_code != 200:
            reasons = _reasons(data)
            if resp.status_code == 429 or reasons & _QUOTA:
                raise VideoError("quota_exceeded", f"HTTP {resp.status_code}")
            message = str((data or {}).get("error", {}).get("message", "")) if data else ""
            if reasons & _KEY or (resp.status_code == 400 and "API key" in message):
                raise VideoError("key_rejected", f"HTTP {resp.status_code}")
            raise VideoError("unavailable", f"HTTP {resp.status_code}")
        if not isinstance(data, dict):
            raise VideoError("unavailable", "invalid JSON")
        return tuple(self._videos(data.get("items") or []))

    def _videos(self, items: list[Any]) -> list[Video]:
        found: list[Video] = []
        for item in items:
            if not isinstance(item, dict):
                continue
            ids = item.get("id")
            vid = ids.get("videoId") if isinstance(ids, dict) else None
            snippet = item.get("snippet") if isinstance(item.get("snippet"), dict) else {}
            if not isinstance(vid, str) or not VIDEO_ID.match(vid):
                continue
            if snippet.get("liveBroadcastContent") == "upcoming":
                continue  # a premiere that has not started cannot play yet
            title = html.unescape(str(snippet.get("title") or "")).strip()[:200] or "Vídeo"
            channel = html.unescape(str(snippet.get("channelTitle") or "")).strip()[:100]
            if any(v.id == vid for v in found):
                continue
            found.append(Video(id=vid, title=title, channel=channel))
        return found
