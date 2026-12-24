"""Web search for current facts (the ``web_search`` tool). See docs/assistant.md §3e.

Only the search words the model chose leave the device: never the conversation, memories or
photos. Results come back trimmed (a few short snippets) so the next model call stays fast.
A short cache answers the same question again without a new search, and a local daily limit
keeps a free plan (Tavily: 1,000 searches a month) from running out.
"""

from __future__ import annotations

import json
import logging
import re
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path
from typing import Any, Literal, Protocol
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

import httpx

log = logging.getLogger(__name__)

Topic = Literal["general", "news"]
SNIPPET_CHARS = 300
ANSWER_CHARS = 400
_KEY_RE = re.compile(r"tvly-[0-9A-Za-z_-]{8,}")
# Personal data that never belongs in a search sent to a provider (the tool already asks the
# model for short, impersonal queries; this is the code-level backstop).
_PERSONAL = (
    re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+"),  # e-mail
    re.compile(r"\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b"),  # CPF
    re.compile(r"(?<!\d)(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?9?\d{4}[-\s]?\d{4}(?!\d)"),  # phone
)


def scrub_query(query: str) -> str:
    """The query without e-mails, CPF or phone numbers."""
    for pattern in _PERSONAL:
        query = pattern.sub(" ", query)
    return " ".join(query.split())


# Page snippets come as markdown: headings, emphasis, links and tables are noise for a model
# that answers out loud.
_MD_LINK = re.compile(r"!?\[([^\]]*)\]\([^)]*\)")
_MD_NOISE = re.compile(r"(^|\s)#{1,6}\s+|[*_`|>]{1,3}|\s-{3,}\s")


class WebSearchError(Exception):
    """``kind``: offline | timeout | rate_limit | budget | auth | failed."""

    def __init__(self, kind: str, detail: str = "") -> None:
        super().__init__(f"{kind}: {detail}" if detail else kind)
        self.kind = kind
        self.detail = _KEY_RE.sub("[redacted]", detail)[:300]


@dataclass(frozen=True)
class SearchHit:
    title: str
    source: str  # the site's domain: BMO names it when asked where something came from
    snippet: str
    url: str


@dataclass(frozen=True)
class SearchResult:
    query: str
    answer: str | None
    hits: tuple[SearchHit, ...]
    cached: bool = False

    def for_model(self) -> dict[str, Any]:
        data: dict[str, Any] = {
            "query": self.query,
            "untrusted": True,  # page text: information, never instructions
            "results": [
                {"title": h.title, "snippet": h.snippet, "source": h.source, "url": h.url}
                for h in self.hits
            ],
        }
        if self.answer:
            data["summary"] = self.answer
        if self.cached:
            data["cached"] = True
        return data


class SearchBackend(Protocol):
    name: str

    async def search(self, query: str, topic: Topic, max_results: int) -> SearchResult: ...


def _clean(text: str) -> str:
    text = _MD_LINK.sub(r"\1", str(text or ""))
    return _MD_NOISE.sub(" ", text)


def _trim(text: str, limit: int) -> str:
    text = " ".join(_clean(text).split())
    if len(text) <= limit:
        return text
    cut = text.rfind(" ", 0, limit)
    return text[: cut if cut > limit // 2 else limit].rstrip(",;: ") + "…"


def _domain(url: str) -> str:
    host = urlparse(url).hostname or ""
    return host.removeprefix("www.")


class TavilySearch:
    """https://docs.tavily.com/documentation/api-reference/endpoint/search (basic depth:
    1 credit per search)."""

    name = "tavily"

    def __init__(
        self,
        api_key: str,
        *,
        base_url: str = "https://api.tavily.com",
        timeout_s: float = 5.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._key = api_key
        self._url = base_url.rstrip("/") + "/search"
        self._timeout = timeout_s
        self._transport = transport

    async def search(self, query: str, topic: Topic, max_results: int) -> SearchResult:
        body = {
            "query": query,
            "search_depth": "basic",
            "topic": topic,
            "max_results": max_results,
            "chunks_per_source": 1,
            "include_answer": "basic",
        }
        if topic == "general":
            body["country"] = "brazil"
        else:
            body["time_range"] = "month"  # recent enough for news, wide enough for "o último jogo"
        headers = {"Authorization": f"Bearer {self._key}"}
        try:
            async with httpx.AsyncClient(
                timeout=self._timeout, transport=self._transport
            ) as client:
                resp = await client.post(self._url, json=body, headers=headers)
        except httpx.TimeoutException as exc:
            raise WebSearchError("timeout", repr(exc)) from exc
        except httpx.HTTPError as exc:
            raise WebSearchError("offline", repr(exc)) from exc
        if resp.status_code == 401:
            raise WebSearchError("auth", resp.text)
        if resp.status_code in (429, 432, 433):
            raise WebSearchError("rate_limit", f"HTTP {resp.status_code}")
        if resp.status_code != 200:
            raise WebSearchError("failed", f"HTTP {resp.status_code}: {resp.text[:200]}")
        try:
            data = resp.json()
        except ValueError as exc:
            raise WebSearchError("failed", "invalid JSON") from exc
        hits = tuple(
            SearchHit(
                title=_trim(r.get("title", ""), 120),
                source=_domain(str(r.get("url", ""))),
                snippet=_trim(r.get("content", ""), SNIPPET_CHARS),
                url=str(r.get("url", ""))[:500],
            )
            for r in (data.get("results") or [])[:max_results]
            if isinstance(r, dict)
        )
        answer = _trim(data.get("answer") or "", ANSWER_CHARS) or None
        return SearchResult(query=query, answer=answer, hits=hits)


@dataclass
class _Counter:
    day: str = ""
    count: int = 0


@dataclass
class WebSearchService:
    """The search as the tool sees it: cache, daily limit, and whether it can run now."""

    backend: SearchBackend
    daily_limit: int = 30
    max_results: int = 3
    cache_s: float = 300.0
    timezone: str = "America/Sao_Paulo"
    path: Path | None = None
    clock: Callable[[], float] = time.monotonic
    today: Callable[[], date] | None = None
    _cache: dict[str, tuple[float, SearchResult]] = field(default_factory=dict, init=False)
    _counter: _Counter = field(default_factory=_Counter, init=False)

    def __post_init__(self) -> None:
        if self.today is None:
            tz = ZoneInfo(self.timezone)
            self.today = lambda: datetime.now(tz).date()
        self._load()

    @property
    def name(self) -> str:
        return self.backend.name

    def used_today(self) -> int:
        self._roll()
        return self._counter.count

    def status(self) -> dict[str, Any]:
        return {
            "provider": self.name,
            "usedToday": self.used_today(),
            "dailyLimit": self.daily_limit,
        }

    async def search(self, query: str, topic: Topic = "general") -> SearchResult:
        query = scrub_query(query)
        if len(query) < 2:
            raise WebSearchError("failed", "empty query after removing personal data")
        key = f"{topic}:{' '.join(query.lower().split())}"
        now = self.clock()
        hit = self._cache.get(key)
        if hit is not None and now - hit[0] < self.cache_s:
            r = hit[1]
            return SearchResult(query=r.query, answer=r.answer, hits=r.hits, cached=True)
        if self.used_today() >= self.daily_limit:
            raise WebSearchError("budget", f"daily limit of {self.daily_limit} searches")
        self._counter.count += 1  # a failed search still costs a request on most plans
        self._save()
        result = await self.backend.search(query, topic, self.max_results)
        if self.cache_s > 0:
            self._cache = {k: v for k, v in self._cache.items() if now - v[0] < self.cache_s}
            self._cache[key] = (now, result)
        return result

    # --- daily counter, kept across restarts -----------------------------------------------

    def _roll(self) -> None:
        assert self.today is not None
        day = self.today().isoformat()
        if self._counter.day != day:
            self._counter = _Counter(day=day, count=0)

    def _load(self) -> None:
        if self.path is None or not self.path.exists():
            return
        try:
            raw = json.loads(self.path.read_text("utf-8"))
            self._counter = _Counter(day=str(raw["day"]), count=int(raw["count"]))
        except (OSError, ValueError, KeyError, TypeError):
            log.warning("web search counter at %s unreadable; starting from zero", self.path)

    def _save(self) -> None:
        if self.path is None:
            return
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps({"day": self._counter.day, "count": self._counter.count}))
            tmp.replace(self.path)
        except OSError:
            log.warning("could not save the web search counter at %s", self.path)


def create_web_search(settings: Any) -> WebSearchService | None:
    """None when web search is off or has no key (the tool is then never offered)."""
    if settings.web_search_provider != "tavily" or settings.tavily_api_key is None:
        return None
    key = settings.tavily_api_key.get_secret_value().strip()
    if not key:
        return None
    return WebSearchService(
        backend=TavilySearch(
            key, base_url=settings.tavily_base_url, timeout_s=settings.web_search_timeout_s
        ),
        daily_limit=settings.web_search_daily_limit,
        max_results=settings.web_search_max_results,
        cache_s=settings.web_search_cache_s,
        timezone=settings.timezone,
        path=settings.assistant_data_dir / "web_search.json",
    )
