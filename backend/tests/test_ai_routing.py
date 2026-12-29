"""Hybrid AI routing: Groq, Gemini fallback, optional Ollama, the deterministic command
router, local-only mode, resources, speech providers (docs/assistant.md §3)."""

from __future__ import annotations

import asyncio
import json
import stat
from array import array
from pathlib import Path
from typing import Any

import httpx
import pytest

from app.assistant.local_models import LocalModelManager, LocalModelOptions
from app.assistant.providers.commands import LocalCommandProvider, match_command
from app.assistant.providers.faults import FaultInjectingProvider, UnavailableProvider
from app.assistant.providers.groq import GroqProvider, to_openai_messages
from app.assistant.providers.mock import MockLLMProvider
from app.assistant.providers.ollama import OllamaProvider
from app.assistant.providers.router import AIProviderRouter, RouteEntry, RoutingPreferences
from app.assistant.resources import ResourceMonitor, ResourcePolicy, ResourceThresholds
from app.assistant.simulation import Simulation
from app.assistant.speech.audio import AudioClip, normalize_transcript
from app.assistant.speech.local import (
    VOCABULARY_PROMPT,
    GroqSpeechToText,
    PiperTTS,
    WhisperCppSpeechToText,
    drop_prompt_echo,
)
from app.assistant.speech.router import SpeechEntry, SpeechRouter
from app.assistant.speech.stt import MockSpeechToText
from app.assistant.types import (
    Completed,
    ImageAttachment,
    LLMRequest,
    Message,
    ProviderCapabilities,
    ProviderError,
    RouteHints,
    TextDelta,
    ToolCall,
    ToolResult,
    ToolSpec,
)
from app.assistant.usage import AIUsageManager
from tests.assistant_helpers import Recorder, make_orchestrator, run_to_completion
from tests.test_api import make_client

pytestmark = pytest.mark.anyio
TIME_TOOL = ToolSpec("get_current_time", "horas", {"type": "object", "properties": {}})


def req(
    text: str = "oi", *, images: bool = False, iid: str | None = "r1", **hints: Any
) -> LLMRequest:
    msg = Message(
        role="user",
        text=text,
        images=(ImageAttachment("image/jpeg", b"\xff\xd8\xff"),) if images else (),
    )
    return LLMRequest(
        system="sys",
        messages=[msg],
        tools=[TIME_TOOL],
        hints=RouteHints(interaction_id=iid, user_text=text, **hints),
    )


async def collect(provider: Any, request: LLMRequest) -> tuple[str, Completed]:
    text = []
    done = None
    async for e in provider.stream(request):
        if isinstance(e, TextDelta):
            text.append(e.text)
        elif isinstance(e, Completed):
            done = e
    assert done is not None
    return "".join(text), done


class Named:
    """A scripted provider reporting a chosen name and capabilities."""

    def __init__(
        self,
        name: str,
        reply: str = "",
        *,
        images: bool = False,
        fail: ProviderError | None = None,
        fail_after_text: bool = False,
    ) -> None:
        self.name = name
        self.reply = reply or f"resposta de {name}"
        self.images = images
        self.fail = fail
        self.fail_after_text = fail_after_text
        self.calls = 0

    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            name=self.name, model=f"{self.name}-model", configured=True, images=self.images
        )

    async def stream(self, request: LLMRequest):  # type: ignore[no-untyped-def]
        self.calls += 1
        if self.fail and not self.fail_after_text:
            raise self.fail
        yield TextDelta(self.reply)
        if self.fail:
            raise self.fail
        yield Completed(Message(role="assistant", text=self.reply, provider=self.name))

    async def generate(self, request: LLMRequest):  # type: ignore[no-untyped-def]
        raise NotImplementedError


class SlowNamed(Named):
    """Answers like Named, after `delay` seconds (the local model on the Pi's CPU)."""

    def __init__(self, name: str, delay: float) -> None:
        super().__init__(name)
        self.delay = delay

    async def stream(self, request: LLMRequest):  # type: ignore[no-untyped-def]
        await asyncio.sleep(self.delay)
        async for event in super().stream(request):
            yield event


class FakeLocal:
    def __init__(self, available: bool = True, timeout_s: float = 90.0) -> None:
        self.available = available
        self.options = LocalModelOptions(enabled=True, model="qwen2.5:1.5b")
        self.timeout_s = timeout_s

    def model_installed(self, model: str | None = None) -> bool:
        return True

    def cached_status(self) -> dict[str, Any]:
        return {"reason": "ok" if self.available else "Ollama não está rodando"}


def make_router(
    *,
    groq: Any = None,
    gemini: Any = None,
    ollama: Any = None,
    sim: Simulation | None = None,
    prefs: RoutingPreferences | None = None,
    local: Any = None,
    policy: ResourcePolicy | None = None,
    groq_usage: AIUsageManager | None = None,
) -> tuple[AIProviderRouter, list[tuple[str, dict[str, Any]]]]:
    sim = sim or Simulation()
    events: list[tuple[str, dict[str, Any]]] = []

    async def on_event(kind: str, data: dict[str, Any]) -> None:
        events.append((kind, data))

    entries = {
        "groq": RouteEntry(
            FaultInjectingProvider(
                groq or Named("groq"), lambda: sim, name="groq", primary=lambda: "groq"
            ),
            True,
            True,
            groq_usage,
        ),
        "gemini": RouteEntry(
            FaultInjectingProvider(
                gemini or Named("gemini", images=True),
                lambda: sim,
                name="gemini",
                primary=lambda: "groq",
            ),
            True,
            True,
        ),
        "ollama": RouteEntry(ollama or Named("ollama"), False, False),
        "mock": RouteEntry(MockLLMProvider(chunk_delay_s=0), False, True),
        "commands": RouteEntry(LocalCommandProvider(), False, False),
    }
    router = AIProviderRouter(
        entries,
        prefs or RoutingPreferences(reasoning=None),
        simulation=lambda: sim,
        local=local if local is not None else FakeLocal(),
        policy=policy,
        on_event=on_event,
    )
    return router, events


# --- routing -------------------------------------------------------------------------------


async def test_ordinary_conversation_goes_to_groq_only() -> None:
    groq, gemini = Named("groq"), Named("gemini", images=True)
    router, events = make_router(groq=groq, gemini=gemini)
    text, _ = await collect(router, req("me conta uma história curta"))
    assert text == "resposta de groq" and gemini.calls == 0
    route = events[0][1]
    assert (
        route["provider"] == "groq"
        and route["cloud"] is True
        and route["reason"] == "conversa normal"
    )


async def test_rate_limited_groq_falls_back_to_gemini_once_and_cools_down() -> None:
    groq = Named("groq", fail=ProviderError("rate_limit", "429", retry_after=20))
    gemini = Named("gemini", images=True)
    router, events = make_router(groq=groq, gemini=gemini)
    text, _ = await collect(router, req())
    assert text == "resposta de gemini"
    routes = [d for k, d in events if k == "route"]
    assert [r["provider"] for r in routes] == ["groq", "gemini"]
    assert routes[1]["fallbackFrom"] == "groq"
    # Groq is now cooling down: the next request goes straight to Gemini.
    await collect(router, req(iid="r2"))
    assert groq.calls == 1 and gemini.calls == 2


async def test_no_fallback_after_text_was_shown() -> None:
    groq = Named("groq", fail=ProviderError("unavailable", "boom"), fail_after_text=True)
    gemini = Named("gemini")
    router, _ = make_router(groq=groq, gemini=gemini)
    with pytest.raises(ProviderError):
        await collect(router, req())
    assert gemini.calls == 0  # a half answer is never repeated by another provider


async def test_images_go_to_the_vision_provider() -> None:
    groq, gemini = Named("groq"), Named("gemini", images=True)
    router, events = make_router(groq=groq, gemini=gemini)
    await collect(router, req("o que é isso?", images=True))
    assert groq.calls == 0 and gemini.calls == 1
    assert events[0][1]["sends"] == ["text", "image"]
    assert router.can_see()


async def test_simple_commands_need_no_model_and_stay_local() -> None:
    groq = Named("groq")
    router, events = make_router(groq=groq)
    _, done = await collect(router, req("BMO, que horas são?"))
    assert done.message.tool_calls[0].name == "get_current_time"
    assert events[0][1]["provider"] == "commands" and events[0][1]["cloud"] is False
    # The tool-result round of the same interaction stays on the command router.
    follow = req("BMO, que horas são?")
    follow.messages += [
        done.message,
        Message(
            role="tool",
            tool_results=(ToolResult("cmd-commands", "get_current_time", True, {"time": "10:00"}),),
        ),
    ]
    text, _ = await collect(router, follow)
    assert "10:00" in text and groq.calls == 0

    # "Que dia é hoje?": the same clock, but the date in the answer (not the time).
    clock = {"time": "10:00", "date": "26/12/2026", "weekday": "sábado"}
    for question in ("BMO, que dia é hoje?", "qual a data de hoje?"):
        _, done = await collect(router, req(question))
        assert done.message.tool_calls[0].name == "get_current_time"
        follow = req(question)
        follow.messages += [
            done.message,
            Message(
                role="tool",
                tool_results=(ToolResult("cmd-commands", "get_current_time", True, clock),),
            ),
        ]
        text, _ = await collect(router, follow)
        assert "sábado, 26/12/2026" in text and "10:00" not in text


async def test_offline_uses_the_local_model() -> None:
    sim = Simulation(internet_loss=True)
    ollama = Named("ollama")
    router, events = make_router(sim=sim, ollama=ollama)
    text, _ = await collect(router, req())
    assert text == "resposta de ollama"
    assert events[0][1]["reason"].startswith("sem internet")


def test_the_local_model_gets_a_longer_wait_only_when_it_answers_first() -> None:
    question = req("me conta uma curiosidade sobre o espaço")
    offline = Simulation(internet_loss=True)
    assert make_router(sim=offline)[0].answer_timeout_s(question) == 90.0  # OLLAMA_TIMEOUT_S
    router, _ = make_router(prefs=RoutingPreferences(reasoning=None, local_only=True))
    assert router.answer_timeout_s(question) == 90.0
    # A simple command answers at once; if it cannot, the local model behind it still can.
    assert router.answer_timeout_s(req("BMO, que horas são?")) == 90.0
    # Online the cloud answers first (the local model is only the last resort).
    assert make_router()[0].answer_timeout_s(question) is None
    # Offline with the game open the local model does not run.
    policy = ResourcePolicy(ResourceMonitor(), ResourceThresholds(min_free_memory_mb=0))
    router, _ = make_router(sim=offline, policy=policy)
    assert router.answer_timeout_s(req(app_mode="game")) is None


async def test_offline_a_slow_local_answer_is_not_cut_at_the_cloud_limit() -> None:
    """On the Pi 5 the local model took ~21 s to the first word after a cold start, and as
    long for a long answer: past BMO_AI_TIMEOUT_S (20 s, docs/raspberry-pi.md §3a). Scaled
    down: 0.2 s answers, a 0.05 s limit, 1 s for the local model (OLLAMA_TIMEOUT_S)."""

    async def ask(router: AIProviderRouter, timeout_s: float) -> Recorder:
        orch, rec, _ = make_orchestrator(router, timeout_s=timeout_s, max_retries=0)
        await orch.submit_text("me conta uma curiosidade sobre o espaço")
        await run_to_completion(orch)
        return rec

    offline = Simulation(internet_loss=True)
    slow_local = SlowNamed("ollama", 0.2)
    router, _ = make_router(sim=offline, ollama=slow_local, local=FakeLocal(timeout_s=1.0))
    rec = await ask(router, 0.05)
    assert not rec.of("assistant_error")
    assert rec.of("assistant_response_completed")[0].text == "resposta de ollama"
    # The cloud keeps its limit: a stalled answer still ends in time.
    router, _ = make_router(groq=SlowNamed("groq", 0.2), local=FakeLocal(timeout_s=1.0))
    assert (await ask(router, 0.05)).of("assistant_error")[0].kind == "timeout"
    # And the local model's limit never shortens BMO_AI_TIMEOUT_S.
    router, _ = make_router(sim=offline, ollama=slow_local, local=FakeLocal(timeout_s=0.01))
    assert not (await ask(router, 1.0)).of("assistant_error")


async def test_local_only_never_touches_the_cloud() -> None:
    groq, gemini = Named("groq"), Named("gemini", images=True)
    prefs = RoutingPreferences(reasoning=None, local_only=True)
    router, _ = make_router(groq=groq, gemini=gemini, prefs=prefs, local=FakeLocal(available=False))
    with pytest.raises(ProviderError) as err:
        await collect(router, req())
    assert err.value.kind == "local_unavailable"
    assert groq.calls == 0 and gemini.calls == 0
    assert not router.can_see()  # no camera in local-only mode


async def test_local_model_paused_while_the_game_runs() -> None:
    monitor = ResourceMonitor()
    policy = ResourcePolicy(monitor, ResourceThresholds(min_free_memory_mb=0))
    sim = Simulation(internet_loss=True)
    ollama = Named("ollama")
    router, _ = make_router(sim=sim, ollama=ollama, policy=policy)
    with pytest.raises(ProviderError) as err:
        await collect(router, req(app_mode="game"))
    assert err.value.kind == "offline" and ollama.calls == 0
    reasons = [s["reason"] for s in router.last_plan["skipped"]]  # type: ignore[index]
    assert any("jogo" in r for r in reasons)


async def test_each_cloud_provider_has_its_own_budget(tmp_path: Path) -> None:
    usage = AIUsageManager(tmp_path / "g.json", daily_limit=1, min_interval_ms=0, timezone="UTC")
    groq, gemini = Named("groq"), Named("gemini")
    router, _ = make_router(groq=groq, gemini=gemini, groq_usage=usage)
    await collect(router, req(iid="a"))
    await collect(router, req(iid="b"))
    assert groq.calls == 1 and gemini.calls == 1


async def test_overall_budget_counts_only_internet_providers(tmp_path: Path) -> None:
    """BMO_AI_DAILY_REQUEST_LIMIT never blocks (or counts) Ollama and local commands."""
    overall = AIUsageManager(
        tmp_path / "all.json", daily_limit=1, min_interval_ms=0, timezone="UTC"
    )
    groq, gemini, ollama = Named("groq"), Named("gemini"), Named("ollama")
    router, _ = make_router(groq=groq, gemini=gemini, ollama=ollama)
    router.metered = overall
    await collect(router, req(iid="a"))
    assert groq.calls == 1 and overall.snapshot()["today"]["requests"] == 1
    # Budget spent: the cloud is skipped, the local model still answers.
    text, _ = await collect(router, req(iid="b"))
    assert text == "resposta de ollama" and gemini.calls == 0
    assert router.usable("groq") == (False, "limite diário local atingido")
    router.prefs.primary = "ollama"
    for i in range(3):
        await collect(router, req(iid=f"o{i}"))
    assert ollama.calls == 4 and overall.snapshot()["today"]["requests"] == 1


def test_the_app_meters_the_overall_budget_in_the_router(tmp_path: Path) -> None:
    with make_client(
        env="development",
        llm_provider="mock",
        ai_daily_request_limit=1,
        ai_min_interval_ms=0,
        assistant_data_dir=tmp_path,
    ) as c:
        rt = c.app.state.runtime
        assert rt.provider.metered is rt.usage and rt.assistant._router_meters


async def test_mock_mode_calls_nothing_else() -> None:
    groq = Named("groq")
    router, _ = make_router(groq=groq, prefs=RoutingPreferences(primary="mock", reasoning=None))
    text, _ = await collect(router, req("que horas são?"))
    assert groq.calls == 0


async def test_complex_questions_may_use_the_reasoning_model() -> None:
    from app.assistant.providers.router import is_complex

    assert is_complex("BMO, explica passo a passo como funciona um arco-íris")
    assert not is_complex("oi BMO")
    reasoning = Named("groq_reasoning")
    router, events = make_router(prefs=RoutingPreferences(reasoning="groq_reasoning"))
    router.entries["groq_reasoning"] = RouteEntry(reasoning, True, True)
    await collect(router, req("BMO, explica passo a passo como funciona um arco-íris"))
    assert reasoning.calls == 1 and events[0][1]["reason"] == "pergunta complexa"


def test_arithmetic_is_detected() -> None:
    from app.assistant.providers.router import is_arithmetic, reasoning_reason

    for text in (
        "BMO, quanto é sete vezes oito?",
        "quanto é 12 + 15",
        "7x8",
        "quanto dá cem dividido por quatro?",
        "e vinte e cinco menos três?",
        "quanto é 2,5 vezes 4",
        "nove ao quadrado",
        "qual é a raiz quadrada de 81?",
        "quanto é 15% de 200?",
        "dois elevado a dez",
    ):
        assert is_arithmetic(text), text
    for text in (
        "oi BMO",
        "toca Os Mutantes",
        "uma vez mais, BMO!",
        "quero mais um abraço",
        "que horas são?",
        "me conta sete histórias",
        "BMO 2",
    ):
        assert not is_arithmetic(text), text
    assert reasoning_reason("quanto é sete vezes oito?") == "conta"
    assert reasoning_reason("BMO, explica passo a passo como funciona um arco-íris") == (
        "pergunta complexa"
    )
    assert reasoning_reason("oi BMO") is None


async def test_arithmetic_goes_to_the_reasoning_model() -> None:
    reasoning = Named("groq_reasoning")
    groq = Named("groq")
    router, events = make_router(groq=groq, prefs=RoutingPreferences(reasoning="groq_reasoning"))
    router.entries["groq_reasoning"] = RouteEntry(reasoning, True, True)
    await collect(router, req("BMO, quanto é sete vezes oito?"))
    assert reasoning.calls == 1 and groq.calls == 0
    assert events[0][1]["reason"] == "conta"


async def test_arithmetic_without_a_reasoning_model_uses_the_primary() -> None:
    groq = Named("groq")
    router, events = make_router(groq=groq, prefs=RoutingPreferences(reasoning=None))
    await collect(router, req("quanto é sete vezes oito?"))
    assert groq.calls == 1 and events[0][1]["reason"] == "conversa normal"


async def test_forced_provider_for_comparison_has_no_fallback() -> None:
    groq = Named("groq", fail=ProviderError("unavailable", "x"))
    gemini = Named("gemini")
    router, _ = make_router(groq=groq, gemini=gemini)
    with pytest.raises(ProviderError):
        await collect(router, req(force_provider="groq"))
    assert gemini.calls == 0


async def test_unconfigured_providers_are_skipped_honestly() -> None:
    router, _ = make_router(
        groq=UnavailableProvider("groq", "m", "GROQ_API_KEY não configurada."),
        gemini=UnavailableProvider("gemini", "m", "GEMINI_API_KEY não configurada."),
        local=FakeLocal(available=False),
    )
    with pytest.raises(ProviderError) as err:
        await collect(router, req())
    assert err.value.kind == "not_configured"


# --- tools never run twice ----------------------------------------------------------------


async def test_provider_switch_mid_interaction_does_not_repeat_tools() -> None:
    """Groq asks for a face change, then fails; Gemini takes over, sees the result, and
    even if it asks again the action is not repeated."""
    calls = {"n": 0}

    def groq_script(request: LLMRequest) -> Message:
        calls["n"] += 1
        if calls["n"] == 1:
            return Message(
                role="assistant",
                tool_calls=(ToolCall("c1", "set_expression", {"expression": "happy"}),),
                provider="groq",
            )
        raise ProviderError("unavailable", "groq down")

    class Failing(MockLLMProvider):
        async def stream(self, request):  # type: ignore[no-untyped-def,override]
            self.requests.append(request)
            message = groq_script(request)
            yield Completed(message)

    groq = Failing()
    gemini = MockLLMProvider(
        [
            Message(
                role="assistant",
                tool_calls=(ToolCall("c2", "set_expression", {"expression": "happy"}),),
                provider="gemini",
            ),
            Message(role="assistant", text="Prontinho!", provider="gemini"),
        ],
        chunk_delay_s=0,
    )
    router, _ = make_router(groq=groq, gemini=gemini)
    orch, rec, device = make_orchestrator(router)
    # (Not "fica feliz": asking for a face is a local command now, docs/faces.md.)
    await orch.submit_text("que dia lindo hoje, né?")
    await run_to_completion(orch)
    assert device.expressions == ["happy"]  # once
    assert len(rec.of("assistant_tool_completed")) == 1
    assert rec.of("assistant_response_completed")[0].text == "Prontinho!"
    # Gemini received the tool exchange that Groq started, and its repeat was not run.
    results = [r for m in gemini.requests[-1].messages if m.role == "tool" for r in m.tool_results]
    assert results[0].data == {"expression": "happy"}
    assert results[1].data == {"expression": "happy", "alreadyDone": True}


async def test_same_side_effect_twice_in_one_interaction_runs_once() -> None:
    provider = MockLLMProvider(
        [
            Message(
                role="assistant",
                tool_calls=(ToolCall("a", "set_expression", {"expression": "sad"}),),
            ),
            Message(
                role="assistant",
                tool_calls=(ToolCall("b", "set_expression", {"expression": "sad"}),),
            ),
            Message(role="assistant", text="Ok."),
        ],
        chunk_delay_s=0,
    )
    orch, _, device = make_orchestrator(provider)
    await orch.submit_text("fica triste")
    await run_to_completion(orch)
    assert device.expressions == ["sad"]
    second = provider.requests[2].messages[-1].tool_results[0]
    assert second.data["alreadyDone"] is True


# --- deterministic commands ---------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "name", "args"),
    [
        ("BMO, que horas são?", "get_current_time", {}),
        ("BMO, vai dormir", "start_sleep_mode", {}),
        ("abre o jogo!", "open_game", {}),
    ],
)
def test_commands_match_whole_sentences(text: str, name: str, args: dict[str, Any]) -> None:
    call = match_command(text)
    assert call is not None and call.name == name and call.arguments == args


@pytest.mark.parametrize(
    "text",
    [
        "que horas são em Tóquio?",
        "me conta uma piada",
        "o que é um arco-íris?",
    ],
)
def test_uncertain_sentences_go_to_a_model(text: str) -> None:
    assert match_command(text) is None


# --- Groq ---------------------------------------------------------------------------------


def sse(*chunks: dict[str, Any]) -> bytes:
    return b"".join(f"data: {json.dumps(c)}\n\n".encode() for c in chunks) + b"data: [DONE]\n\n"


async def test_groq_streams_text_and_assembles_tool_calls() -> None:
    seen: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["auth"] = request.headers["authorization"]
        seen["body"] = json.loads(request.content)
        body = sse(
            {"choices": [{"delta": {"content": "Oi! "}}]},
            {
                "choices": [
                    {
                        "delta": {
                            "tool_calls": [
                                {
                                    "index": 0,
                                    "id": "call_1",
                                    "function": {"name": "get_current_time", "arguments": ""},
                                }
                            ]
                        }
                    }
                ]
            },
            {
                "choices": [
                    {"delta": {"tool_calls": [{"index": 0, "function": {"arguments": "{}"}}]}}
                ]
            },
            {
                "choices": [],
                "x_groq": {
                    "usage": {"prompt_tokens": 50, "completion_tokens": 7, "completion_time": 0.02}
                },
            },
        )
        return httpx.Response(200, content=body, headers={"content-type": "text/event-stream"})

    p = GroqProvider("gsk_test", "openai/gpt-oss-20b", transport=httpx.MockTransport(handler))
    text, done = await collect(p, req())
    assert text == "Oi! "
    assert done.message.tool_calls == (ToolCall("call_1", "get_current_time", {}),)
    assert done.usage.input_tokens == 50 and done.usage.output_tokens == 7
    assert done.usage.tokens_per_second == 350.0  # Groq's own generation time
    assert seen["url"].endswith("/openai/v1/chat/completions")
    assert seen["auth"] == "Bearer gsk_test"
    body = seen["body"]
    assert body["stream"] is True and body["max_completion_tokens"] == 400
    assert body["tools"][0]["function"]["name"] == "get_current_time"
    assert body["include_reasoning"] is False and body["reasoning_effort"] == "low"


async def test_groq_errors_are_normalized_and_redacted() -> None:
    def limited(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            429,
            json={"error": {"message": "slow down gsk_abcdefghijklmnopqrstuv"}},
            headers={"retry-after": "7"},
        )

    p = GroqProvider("gsk_abcdefghijklmnopqrstuv", "m", transport=httpx.MockTransport(limited))
    with pytest.raises(ProviderError) as err:
        await collect(p, req())
    assert err.value.kind == "rate_limit" and err.value.retry_after == 7.0
    assert "gsk_abcdefghijklmnop" not in err.value.detail

    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("no route")

    p = GroqProvider("k", "m", transport=httpx.MockTransport(down))
    with pytest.raises(ProviderError) as err:
        await collect(p, req())
    assert err.value.kind == "offline"


def test_openai_format_keeps_tool_pairs_and_drops_images_for_text_models() -> None:
    request = LLMRequest(
        system="s",
        messages=[
            Message(role="user", text="o que é isso?"),
            Message(
                role="assistant",
                tool_calls=(ToolCall("gen-0", "capture_image", {}),),
                provider="gemini",
            ),
            Message(
                role="tool",
                tool_results=(ToolResult("gen-0", "capture_image", True, {"width": 4}),),
                images=(ImageAttachment("image/jpeg", b"x"),),
            ),
        ],
    )
    out = to_openai_messages(request, vision=False)
    assert out[2]["tool_calls"][0]["id"] == "gen-0"
    assert out[3] == {
        "role": "tool",
        "tool_call_id": "gen-0",
        "name": "capture_image",
        "content": '{"ok": true, "width": 4}',
    }
    assert "omitida" in out[4]["content"]
    vision = to_openai_messages(request, vision=True)
    assert vision[4]["content"][1]["image_url"]["url"].startswith("data:image/jpeg;base64,")


async def test_groq_speech_to_text_sends_one_clip() -> None:
    seen: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["path"] = request.url.path
        seen["body"] = request.content
        return httpx.Response(200, json={"text": " Oi, BMO! "})

    stt = GroqSpeechToText("k", "whisper-large-v3-turbo", transport=httpx.MockTransport(handler))
    clip = AudioClip(samples=array("h", [9000, -9000] * 8000), sample_rate=16000)
    result = await stt.transcribe(clip, language="pt-BR")
    assert result.text == "Oi, BMO!"
    assert seen["path"] == "/openai/v1/audio/transcriptions"
    assert (
        b"whisper-large-v3-turbo" in seen["body"] and b'name="language"\r\n\r\npt' in seen["body"]
    )


# --- Ollama -------------------------------------------------------------------------------


def ollama_transport(
    log: list[tuple[str, Any]], *, chat_lines: list[dict[str, Any]] | None = None, status: int = 200
) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content) if request.content else None
        log.append((request.url.path, body))
        if request.url.path == "/api/version":
            return httpx.Response(200, json={"version": "0.9.0"})
        if request.url.path == "/api/tags":
            return httpx.Response(
                200,
                json={
                    "models": [
                        {
                            "name": "qwen2.5:1.5b",
                            "size": 986 * 2**20,
                            "details": {
                                "parameter_size": "1.5B",
                                "quantization_level": "Q4_K_M",
                                "family": "qwen2",
                            },
                        }
                    ]
                },
            )
        if request.url.path == "/api/ps":
            return httpx.Response(
                200,
                json={
                    "models": [
                        {
                            "name": "qwen2.5:1.5b",
                            "size": 1200 * 2**20,
                            "size_vram": 0,
                            "expires_at": "2026-12-03T10:00:00Z",
                            "context_length": 2048,
                        }
                    ]
                },
            )
        if request.url.path == "/api/chat":
            if status != 200:
                return httpx.Response(status, json={"error": "model not found"})
            if not body.get("stream", True):
                return httpx.Response(
                    200,
                    json={
                        "done": True,
                        "done_reason": "unload" if body.get("keep_alive") == 0 else "load",
                    },
                )
            lines = chat_lines or []
            return httpx.Response(200, content="\n".join(json.dumps(x) for x in lines).encode())
        return httpx.Response(404)

    return httpx.MockTransport(handler)


async def test_ollama_streams_and_reports_speed() -> None:
    log: list[tuple[str, Any]] = []
    lines = [
        {"message": {"role": "assistant", "content": "Oi"}, "done": False},
        {"message": {"role": "assistant", "content": "!"}, "done": False},
        {
            "message": {"role": "assistant", "content": ""},
            "done": True,
            "prompt_eval_count": 80,
            "eval_count": 20,
            "eval_duration": 2_000_000_000,
        },
    ]
    manager = LocalModelManager(
        "http://127.0.0.1:11434",
        LocalModelOptions(enabled=True, model="qwen2.5:1.5b", keep_alive="60s"),
        transport=ollama_transport(log, chat_lines=lines),
    )
    text, done = await collect(OllamaProvider(manager), req())
    assert text == "Oi!" and done.usage.tokens_per_second == 10.0
    body = log[-1][1]
    assert body["keep_alive"] == "60s" and body["options"]["num_ctx"] == 2048
    assert "tools" not in body  # small local models get no tools by default


async def test_ollama_status_load_unload_and_missing_model() -> None:
    log: list[tuple[str, Any]] = []
    manager = LocalModelManager(
        "http://127.0.0.1:11434",
        LocalModelOptions(enabled=True, model="qwen2.5:1.5b"),
        transport=ollama_transport(log),
    )
    status = await manager.refresh()
    assert status["available"] and status["version"] == "0.9.0"
    assert (
        status["installed"][0]["parameters"] == "1.5B"
        and status["loaded"][0]["contextLength"] == 2048
    )
    await manager.unload()
    assert (
        "/api/chat",
        {"model": "qwen2.5:1.5b", "messages": [], "keep_alive": 0, "stream": False},
    ) in log
    await manager.load()
    assert log[-4][1]["messages"] == [] and log[-4][1]["keep_alive"] == "60s"

    missing = LocalModelManager(
        "http://x",
        LocalModelOptions(enabled=True, model="nope"),
        transport=ollama_transport([], status=404),
    )
    with pytest.raises(ProviderError) as err:
        await collect(OllamaProvider(missing), req())
    assert err.value.kind == "not_found"


async def test_ollama_disabled_or_absent_never_blocks_anything() -> None:
    def boom(request: httpx.Request) -> httpx.Response:
        raise AssertionError("no network call when disabled")

    off = LocalModelManager(
        "http://x", LocalModelOptions(enabled=False, model="m"), transport=httpx.MockTransport(boom)
    )
    assert (await off.refresh())["available"] is False
    with pytest.raises(ProviderError) as err:
        await collect(OllamaProvider(off), req())
    assert err.value.kind == "local_unavailable"

    def refused(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused")

    absent = LocalModelManager(
        "http://x",
        LocalModelOptions(enabled=True, model="m"),
        transport=httpx.MockTransport(refused),
    )
    status = await absent.refresh()
    assert status["available"] is False and "não está rodando" in status["reason"]


async def test_one_local_generation_at_a_time() -> None:
    import asyncio

    gate = asyncio.Event()

    async def slow(request: httpx.Request) -> httpx.Response:
        await gate.wait()
        return httpx.Response(200, content=b'{"message":{"content":"ok"},"done":true}')

    manager = LocalModelManager(
        "http://x", LocalModelOptions(enabled=True, model="m"), transport=httpx.MockTransport(slow)
    )
    provider = OllamaProvider(manager)
    first = asyncio.create_task(collect(provider, req()))
    await asyncio.sleep(0.01)
    assert manager.active_count == 1
    with pytest.raises(ProviderError) as err:
        await collect(provider, req())
    assert err.value.kind == "unavailable"
    assert manager.cancel() == 1
    with pytest.raises(asyncio.CancelledError):
        await first
    assert manager.active_count == 0


# --- resources ------------------------------------------------------------------------------


def test_resource_policy_blocks_local_inference_when_short(monkeypatch: pytest.MonkeyPatch) -> None:
    monitor = ResourceMonitor()
    policy = ResourcePolicy(monitor, ResourceThresholds(min_free_memory_mb=1000, max_cpu_temp_c=80))
    monkeypatch.setattr(
        monitor, "memory", lambda: {"availableMb": 500, "totalMb": 8000, "processMb": 100}
    )
    monkeypatch.setattr(monitor, "temperature_c", lambda: 50.0)
    ok, why = policy.can_run_local("companion")
    assert not ok and "memória" in why
    monkeypatch.setattr(
        monitor, "memory", lambda: {"availableMb": 4000, "totalMb": 8000, "processMb": 100}
    )
    monkeypatch.setattr(monitor, "temperature_c", lambda: 85.0)
    assert "quente" in policy.can_run_local("companion")[1]
    monkeypatch.setattr(monitor, "temperature_c", lambda: 40.0)
    assert policy.can_run_local("companion") == (True, "ok")
    assert policy.can_run_local("game")[0] is False


def test_resource_sample_is_honest_about_unknowns() -> None:
    sample = ResourceMonitor().sample()
    assert set(sample) >= {
        "memory",
        "cpuPercent",
        "temperatureC",
        "throttling",
        "device",
        "gameFps",
    }
    assert sample["device"]["kind"] in ("computer", "raspberry-pi")


# --- speech ---------------------------------------------------------------------------------


def fake_bin(tmp_path: Path, name: str, script: str) -> str:
    path = tmp_path / name
    path.write_text("#!/bin/sh\n" + script)
    path.chmod(path.stat().st_mode | stat.S_IEXEC)
    return str(path)


async def test_whisper_cpp_and_piper_run_locally_when_installed(tmp_path: Path) -> None:
    model = tmp_path / "model.bin"
    model.write_bytes(b"x")
    whisper = WhisperCppSpeechToText(
        fake_bin(tmp_path, "whisper-cli", 'echo "  Oi,   BMO! "\n'), model
    )
    assert whisper.capabilities().configured and whisper.capabilities().local
    clip = AudioClip(samples=array("h", [9000, -9000] * 8000), sample_rate=16000)
    assert (await whisper.transcribe(clip, language="pt-BR")).text == "Oi, BMO!"

    piper_script = (
        'while [ "$1" != "--output_file" ]; do shift; done\n'
        'cat > /dev/null; printf "RIFFfake" > "$2"\n'
    )
    piper = PiperTTS(fake_bin(tmp_path, "piper", piper_script), model)
    assert piper.available
    assert await piper.synthesize("Oi!") == b"RIFFfake"
    assert piper.last_latency_ms is not None

    missing = PiperTTS("definitely-not-installed-piper", None)
    assert not missing.available and "Piper" in (missing.missing() or "")
    assert not WhisperCppSpeechToText("nope-whisper", None).capabilities().configured


async def test_whisper_cpp_gets_the_name_hint_and_drops_its_echo(tmp_path: Path) -> None:
    """The hint taught the base model the name (4 -> 34 of 48 clips, BE-85); echoes are cut."""
    model = tmp_path / "model.bin"
    model.write_bytes(b"x")
    script = (
        'while [ "$1" != "--prompt" ]; do shift; done\n'
        'echo "$2" > "$(dirname "$0")/prompt.txt"\n'
        'echo "BIMO (pronuncia-se Bimo), conta 9 vezes 6."\n'
    )
    whisper = WhisperCppSpeechToText(fake_bin(tmp_path, "whisper-cli", script), model)
    clip = AudioClip(samples=array("h", [9000, -9000] * 8000), sample_rate=16000)
    text = (await whisper.transcribe(clip, language="pt-BR")).text
    assert (tmp_path / "prompt.txt").read_text().strip() == VOCABULARY_PROMPT
    assert text == "BIMO, conta 9 vezes 6."
    assert normalize_transcript(text) == "BMO, conta 9 vezes 6."


def test_prompt_echo_is_dropped_and_nothing_else() -> None:
    assert drop_prompt_echo("BMO, o console de Hora de Aventura. Que horas são?") == (
        "BMO. Que horas são?"
    )
    assert drop_prompt_echo("  Oi,   BMO! ") == "Oi, BMO!"
    assert drop_prompt_echo("como se pronuncia isso?") == "como se pronuncia isso?"


async def test_speech_router_falls_back_and_respects_local_only() -> None:
    class Down(MockSpeechToText):
        async def transcribe(self, clip, *, language):  # type: ignore[no-untyped-def,override]
            raise ProviderError("rate_limit", "429")

    clip = AudioClip(samples=array("h", [9000, -9000] * 8000), sample_rate=16000)
    local_only = {"on": False}
    sim = Simulation()
    router = SpeechRouter(
        [
            SpeechEntry("groq", Down(), True),
            SpeechEntry("gemini", MockSpeechToText("da reserva"), True),
        ],
        simulation=lambda: sim,
        local_only=lambda: local_only["on"],
    )
    assert (await router.transcribe(clip, language="pt-BR")).text == "da reserva"
    assert [c["provider"] for c in router.calls] == ["groq", "gemini"]
    local_only["on"] = True
    with pytest.raises(ProviderError) as err:
        await router.transcribe(clip, language="pt-BR")
    assert err.value.kind == "local_unavailable"
    local_only["on"] = False
    sim.internet_loss = True
    with pytest.raises(ProviderError) as err:
        await router.transcribe(clip, language="pt-BR")
    assert err.value.kind == "offline"


# --- API --------------------------------------------------------------------------------------


def test_dev_ai_status_preferences_and_compare() -> None:
    with make_client(env="development", ai_min_interval_ms=0) as client:
        client.app.state.runtime.provider.entries["mock"].provider.inner._chunk_delay = 0  # type: ignore[attr-defined]
        status = client.get("/api/dev/ai/status").json()
        names = {p["name"] for p in status["routing"]["providers"]}
        assert names >= {"groq", "gemini", "ollama", "mock", "commands"}
        assert status["local"]["enabled"] is False
        assert status["resources"]["device"]["kind"] in ("computer", "raspberry-pi")

        res = client.post(
            "/api/dev/ai/compare", json={"prompt": "oi", "providers": ["mock", "groq", "commands"]}
        )
        rows = {r["provider"]: r for r in res.json()["results"]}
        assert rows["mock"]["ok"] and rows["mock"]["text"]
        assert rows["groq"]["ok"] is False and rows["groq"]["error"] == "not_configured"
        assert rows["commands"]["ok"] is False  # "oi" is not a command

        prefs = client.patch("/api/dev/ai/preferences", json={"localOnly": True}).json()
        assert prefs["routing"]["preferences"]["localOnly"] is True
        config = client.get("/api/speech/config").json()
        assert config["localOnly"] is True and config["sttMode"] == "backend"
        compared = client.post(
            "/api/dev/ai/compare", json={"prompt": "oi", "providers": ["gemini"]}
        ).json()
        assert compared["results"][0]["detail"].endswith("modo só local)")

        assert client.post("/api/dev/ai/ollama/load", json={}).status_code == 502  # disabled
        assert client.post("/api/dev/ai/cancel").json()["localGenerationsCancelled"] == 0


def test_ollama_can_be_switched_on_without_code_changes() -> None:
    with make_client(
        env="development", ollama_enabled=True, ollama_base_url="http://127.0.0.1:9"
    ) as client:
        status = client.post("/api/dev/ai/ollama/refresh").json()
        assert status["enabled"] is True and status["available"] is False
        assert "não está rodando" in status["reason"]


def test_paid_usage_is_never_automatic() -> None:
    from app.core.config import Settings

    with pytest.raises(ValueError):
        Settings(_env_file=None, groq_daily_request_limit=0)  # type: ignore[call-arg]
    assert (
        Settings(
            _env_file=None, groq_daily_request_limit=0, allow_paid_ai_usage=True
        ).groq_daily_request_limit
        == 0
    )  # type: ignore[call-arg]


# --- live findings (Groq adds emoji) ------------------------------------------------------


def test_emoji_never_reach_the_screen_or_the_voice() -> None:
    from app.assistant.orchestrator import strip_emoji

    assert (
        strip_emoji("Oi! Tudo bem, pronto pra aventura! 🎮")
        == "Oi! Tudo bem, pronto pra aventura! "
    )
    assert strip_emoji("BMO está feliz! 🎉👍🏽❤️ 🇧🇷") == "BMO está feliz!  "
    assert strip_emoji("Agora são 15:30, às 8h, ação, coração.") == (
        "Agora são 15:30, às 8h, ação, coração."
    )


# --- small local models: compact personality, short answers --------------------------------


def test_local_models_get_a_compact_personality_that_fits_their_window() -> None:
    from datetime import datetime, timezone
    from pathlib import Path

    from app.assistant.context import AppContext, ContextBuilder, estimate_tokens
    from app.assistant.personality import load_personality
    from app.assistant.providers.ollama import LOCAL_PERSONALITY, local_system

    full = load_personality(
        Path(__file__).resolve().parents[1] / "app/assistant/personality/bmo.pt-BR.md"
    )
    builder = ContextBuilder(
        full, timezone="America/Sao_Paulo", token_budget=2000, max_output_tokens=400
    )
    system = builder.system_text(
        AppContext(game_open=False, capabilities=("speaker",), memories=("Gosta de jazz",)),
        datetime(2026, 12, 3, 18, 0, tzinfo=timezone.utc),
    )
    local = local_system(system)
    assert local.startswith(LOCAL_PERSONALITY)
    # The current context and memories survive; the long instructions do not.
    assert "# Contexto atual" in local and "Gosta de jazz" in local
    assert "# Câmera" not in local
    # Room for history and a 160-token answer in a 2,048-token window.
    assert estimate_tokens(local) < 800 < estimate_tokens(system)
    # The same safety rules, in short.
    for rule in ("consciente", "CVV", "possessivo", "jogo", "emojis", "ferramenta"):
        assert rule in LOCAL_PERSONALITY
    assert local_system("sem contexto") == LOCAL_PERSONALITY


def test_local_answers_are_short_and_not_repetitive() -> None:
    from app.assistant.local_models import LocalModelManager, LocalModelOptions
    from app.assistant.providers.ollama import LOCAL_MAX_TOKENS, OllamaProvider

    p = OllamaProvider(
        LocalModelManager("http://127.0.0.1:11434", LocalModelOptions(enabled=True, model="m"))
    )
    options = p.payload(req())["options"]
    assert options["num_predict"] == LOCAL_MAX_TOKENS == 160
    assert options["repeat_penalty"] > 1
    assert p.payload(req())["messages"][0]["role"] == "system"
    p.manager.options.max_tokens = 64  # chosen in the dashboard
    assert p.payload(req())["options"]["num_predict"] == 64
