"""Web search: the Tavily client, the service (cache, daily limit), the tool and its wiring."""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import Any

import httpx
import pytest
from pydantic import SecretStr

from app.assistant.orchestrator import SEARCHING_LINE, ToolServices
from app.assistant.providers.mock import MockLLMProvider
from app.assistant.types import (
    Message,
    ToolCall,
)
from app.assistant.web_search import (
    SearchResult,
    TavilySearch,
    WebSearchError,
    WebSearchService,
    create_web_search,
)
from app.core.config import Settings
from tests.assistant_helpers import make_orchestrator, run_to_completion
from tests.test_api import make_client

pytestmark = pytest.mark.anyio

TAVILY_REPLY = {
    "query": "previsão do tempo Campinas amanhã",
    "answer": "Amanhã deve chover à tarde em Campinas, com máxima de 27 °C.",
    "results": [
        {
            "title": "Previsão do tempo para Campinas",
            "url": "https://www.climatempo.com.br/previsao/campinas",
            "content": "Chuva à tarde. " * 60,
            "score": 0.9,
        },
        {"title": "Campinas", "url": "https://tempo.example.org/x", "content": "Nublado."},
    ],
    "response_time": 0.8,
}


def tavily(handler: Any) -> TavilySearch:
    return TavilySearch("tvly-test-key-123456", transport=httpx.MockTransport(handler))


# --- Tavily client ---------------------------------------------------------------------------


async def test_tavily_request_and_trimmed_results() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json=TAVILY_REPLY)

    result = await tavily(handler).search("previsão do tempo Campinas amanhã", "general", 3)
    req = seen[0]
    assert req.url == "https://api.tavily.com/search"
    assert req.headers["authorization"] == "Bearer tvly-test-key-123456"
    body = json.loads(req.content)
    assert body["search_depth"] == "basic"  # 1 credit
    assert body["max_results"] == 3 and body["country"] == "brazil"
    assert result.answer and "chover" in result.answer
    first = result.hits[0]
    assert first.source == "climatempo.com.br"
    assert len(first.snippet) <= 301 and first.snippet.endswith("…")
    model = result.for_model()
    assert "url" not in model["results"][0]  # BMO never reads addresses aloud
    assert "tvly" not in json.dumps(model)


async def test_news_searches_have_no_country() -> None:
    bodies: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        bodies.append(json.loads(request.content))
        return httpx.Response(200, json={"results": []})

    await tavily(handler).search("eleições", "news", 2)
    assert bodies[0]["topic"] == "news" and "country" not in bodies[0]
    assert bodies[0]["time_range"] == "month"  # never last year's "notícias de hoje"


async def test_markdown_is_removed_from_snippets() -> None:
    page = (
        "# Previsão para Campinas ## Amanhã **chuva** à tarde, veja [o mapa](https://x.y/z) | 27 °C"
    )

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200, json={"results": [{"title": "T", "url": "https://a.b", "content": page}]}
        )

    result = await tavily(handler).search("tempo", "general", 1)
    assert (
        result.hits[0].snippet == "Previsão para Campinas Amanhã chuva à tarde, veja o mapa 27 °C"
    )


@pytest.mark.parametrize(
    ("status", "kind"),
    [(401, "auth"), (429, "rate_limit"), (432, "rate_limit"), (500, "failed")],
)
async def test_tavily_errors(status: int, kind: str) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status, json={"detail": {"error": "nope tvly-secretsecret"}})

    with pytest.raises(WebSearchError) as info:
        await tavily(handler).search("x y", "general", 3)
    assert info.value.kind == kind
    assert "secretsecret" not in info.value.detail


async def test_tavily_timeout_and_offline() -> None:
    def slow(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow", request=request)

    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("no route", request=request)

    with pytest.raises(WebSearchError) as info:
        await tavily(slow).search("x y", "general", 3)
    assert info.value.kind == "timeout"
    with pytest.raises(WebSearchError) as info:
        await tavily(down).search("x y", "general", 3)
    assert info.value.kind == "offline"


# --- Service: cache and daily limit ------------------------------------------------------------


class FakeBackend:
    name = "fake"

    def __init__(self, error: str | None = None) -> None:
        self.calls: list[str] = []
        self.error = error

    async def search(self, query: str, topic: Any, max_results: int) -> SearchResult:
        self.calls.append(query)
        if self.error:
            raise WebSearchError(self.error)
        return SearchResult(query=query, answer="Vai chover amanhã à tarde.", hits=())


def service(backend: FakeBackend, **kw: Any) -> tuple[WebSearchService, list[float]]:
    clock = [0.0]
    svc = WebSearchService(
        backend=backend, clock=lambda: clock[0], today=lambda: date(2026, 12, 24), **kw
    )
    return svc, clock


async def test_same_question_is_cached_for_a_while() -> None:
    backend = FakeBackend()
    svc, clock = service(backend, cache_s=300)
    await svc.search("Tempo  em Campinas")
    again = await svc.search("tempo em campinas")
    assert again.cached and backend.calls == ["Tempo  em Campinas"]
    clock[0] = 301
    assert not (await svc.search("tempo em campinas")).cached
    assert len(backend.calls) == 2 and svc.used_today() == 2


async def test_daily_limit_is_kept_across_restarts(tmp_path: Path) -> None:
    path = tmp_path / "web_search.json"
    svc, _ = service(FakeBackend(), daily_limit=2, cache_s=0, path=path)
    await svc.search("a b")
    await svc.search("c d")
    restarted, _ = service(FakeBackend(), daily_limit=2, cache_s=0, path=path)
    assert restarted.used_today() == 2
    with pytest.raises(WebSearchError) as info:
        await restarted.search("e f")
    assert info.value.kind == "budget"


def test_no_key_no_search() -> None:
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert create_web_search(settings) is None
    off = Settings(
        _env_file=None,  # type: ignore[call-arg]
        tavily_api_key=SecretStr("tvly-x"),
        web_search_provider="none",
    )
    assert create_web_search(off) is None
    on = Settings(_env_file=None, tavily_api_key=SecretStr("tvly-x"))  # type: ignore[call-arg]
    assert create_web_search(on) is not None


# --- The tool, through the orchestrator -------------------------------------------------------


def search_call(query: str = "previsão do tempo Campinas amanhã") -> Message:
    return Message(role="assistant", tool_calls=(ToolCall("s1", "web_search", {"query": query}),))


def say(text: str) -> Message:
    return Message(role="assistant", text=text)


def searching_orchestrator(provider: MockLLMProvider, backend: FakeBackend) -> Any:
    svc, _ = service(backend)
    orch, rec, device = make_orchestrator(provider, services=ToolServices(web_search=svc))
    device.extra_caps = {"web_search"}
    return orch, rec


async def test_bmo_says_it_is_looking_then_answers() -> None:
    provider = MockLLMProvider(
        [search_call(), say("Amanhã deve chover à tarde em Campinas.")], chunk_delay_s=0
    )
    backend = FakeBackend()
    orch, rec = searching_orchestrator(provider, backend)
    await orch.submit_text("vai chover amanhã em Campinas?")
    await run_to_completion(orch)
    chunks = [e.text for e in rec.of("assistant_response_chunk")]
    assert chunks[0] == SEARCHING_LINE  # said at once, before the search
    assert backend.calls == ["previsão do tempo Campinas amanhã"]
    done = rec.of("assistant_tool_completed")[0]
    assert done.result["summary"] == "Vai chover amanhã à tarde."
    final = rec.of("assistant_response_completed")[0].text
    assert final.startswith("Deixa eu dar uma olhadinha") and final.endswith("Campinas.")
    states = rec.states()
    assert states.index("speaking") < states.index("executing_tool")


async def test_a_failed_search_still_gets_an_answer() -> None:
    provider = MockLLMProvider(
        [search_call(), say("Não consegui conferir agora, mas acho que pode chover.")],
        chunk_delay_s=0,
    )
    orch, rec = searching_orchestrator(provider, FakeBackend(error="timeout"))
    await orch.submit_text("vai chover amanhã?")
    await run_to_completion(orch)
    failed = rec.of("assistant_tool_failed")[0]
    assert failed.result["error"] == "search_unavailable"
    assert failed.result["reason"] == "timeout"
    assert "Não consegui conferir" in rec.of("assistant_response_completed")[0].text
    assert not rec.of("assistant_error")


async def test_no_capability_no_tool() -> None:
    provider = MockLLMProvider([say("Oi!")], chunk_delay_s=0)
    orch, _, _ = make_orchestrator(provider)
    await orch.submit_text("vai chover amanhã?")
    await run_to_completion(orch)
    assert "web_search" not in {t.name for t in provider.requests[0].tools}


# --- Runtime: when the capability exists ------------------------------------------------------


def test_capability_needs_key_internet_and_not_local_only() -> None:
    with make_client(tavily_api_key=SecretStr("tvly-x")) as c:
        rt = c.app.state.runtime  # type: ignore[attr-defined]
        assert "web_search" in rt.device.capabilities()
        assert c.get("/api/dev/ai/status").json()["webSearch"]["available"] is True
        rt.simulation.internet_loss = True
        assert "web_search" not in rt.device.capabilities()
        rt.simulation.internet_loss = False
        rt.provider.prefs.local_only = True
        assert "web_search" not in rt.device.capabilities()
    with make_client() as c:
        rt = c.app.state.runtime  # type: ignore[attr-defined]
        assert "web_search" not in rt.device.capabilities()
        assert c.get("/api/dev/ai/status").json()["webSearch"] == {
            "configured": False,
            "available": False,
        }
