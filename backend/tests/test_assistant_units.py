"""State machine, context builder, spoiler safety, usage manager, tools, provider factory."""

import json
from datetime import date
from pathlib import Path

import pytest
from pydantic import SecretStr, ValidationError

from app.assistant.context import AppContext, ContextBuilder, ConversationHistory
from app.assistant.providers import MockLLMProvider, UnavailableProvider, create_provider
from app.assistant.state import (
    ASSISTANT_STATES,
    POLICIES,
    TRANSITIONS,
    AssistantStateMachine,
    InvalidTransition,
)
from app.assistant.tools import ToolContext, ToolRegistry, default_tools
from app.assistant.types import Message
from app.assistant.usage import AIUsageManager
from app.core.config import Settings
from tests.assistant_helpers import FIXED_NOW, PERSONALITY

# --- state machine ----------------------------------------------------------------------


def test_every_state_has_a_policy_and_transitions() -> None:
    assert set(POLICIES) == set(ASSISTANT_STATES) == set(TRANSITIONS)
    for targets in TRANSITIONS.values():
        assert targets <= set(ASSISTANT_STATES)


def test_every_state_can_reach_idle() -> None:
    for start in ASSISTANT_STATES:
        seen, frontier = {start}, [start]
        while frontier:
            for nxt in TRANSITIONS[frontier.pop()]:
                if nxt not in seen:
                    seen.add(nxt)
                    frontier.append(nxt)
        assert "idle" in seen, f"{start} can get stuck"


def test_invalid_transition_raises() -> None:
    sm = AssistantStateMachine()
    with pytest.raises(InvalidTransition):
        sm.force("speaking")  # idle -> speaking skips thinking


def test_stale_request_cannot_move_the_state() -> None:
    sm = AssistantStateMachine()
    sm.begin("r1")
    assert sm.transition("speaking", "r1")
    sm.request_id = None
    sm.force("interrupted")
    sm.begin("r2")
    assert sm.transition("speaking", "r1") is False
    assert sm.state == "thinking"
    assert sm.finish("r1", "idle") is False
    assert sm.state == "thinking" and sm.request_id == "r2"


def test_finish_clears_the_request() -> None:
    sm = AssistantStateMachine()
    sm.begin("r1")
    sm.transition("speaking", "r1")
    assert sm.finish("r1")
    assert sm.state == "idle" and sm.request_id is None


# --- context and spoiler safety ---------------------------------------------------------

# Hidden narrative content of the RPG (docs/narrative-ending.md, docs/lich.md) and the
# people in it. None of it may ever reach the model through the assistant's context.
FORBIDDEN = [
    "rede de afetos",
    "cartografia",
    "lich",
    "constituir",
    "luís",
    "luis",
    "babi",
    "mensagem final",
    "unesp",
]


def _builder(budget: int = 4000) -> ContextBuilder:
    return ContextBuilder(
        PERSONALITY, timezone="America/Sao_Paulo", token_budget=budget, max_output_tokens=200
    )


def test_request_never_contains_hidden_narrative_content() -> None:
    history = ConversationHistory(8)
    tools = [t.spec() for t in default_tools()]
    for game_open in (False, True):
        req = _builder().build(
            user=Message(role="user", text="Oi BMO"),
            history=history,
            tools=tools,
            app=AppContext(game_open=game_open, capabilities=("screen",)),
            now=FIXED_NOW,
        )
        blob = (req.system + json.dumps([t.parameters for t in tools])).lower()
        blob += " ".join(t.description.lower() for t in tools)
        for term in FORBIDDEN:
            assert term not in blob, term


def test_personality_and_context_are_in_the_system_text() -> None:
    req = _builder().build(
        user=Message(role="user", text="oi"),
        history=ConversationHistory(8),
        tools=[],
        app=AppContext(game_open=True, capabilities=("screen", "internet")),
        now=FIXED_NOW,
    )
    assert req.system.startswith("# Instrução principal")
    assert "português do Brasil" in req.system
    assert "03/12/2026 15:30" in req.system
    assert "um jogo está aberto" in req.system


def test_history_is_bounded_by_turns_and_token_budget() -> None:
    history = ConversationHistory(3)
    for i in range(10):
        history.add(
            Message(role="user", text=f"pergunta {i}"), Message(role="assistant", text="ok")
        )
    assert len(history.turns()) == 3

    req = _builder().build(
        user=Message(role="user", text="agora"),
        history=history,
        tools=[],
        app=AppContext(False, ()),
        now=FIXED_NOW,
    )
    assert [m.text for m in req.messages] == [
        "pergunta 7",
        "ok",
        "pergunta 8",
        "ok",
        "pergunta 9",
        "ok",
        "agora",
    ]

    big = ConversationHistory(8)
    for _ in range(8):
        big.add(Message(role="user", text="x" * 2000), Message(role="assistant", text="y"))
    tight = ContextBuilder(PERSONALITY, timezone="UTC", token_budget=2000, max_output_tokens=100)
    req = tight.build(
        user=Message(role="user", text="agora"),
        history=big,
        tools=[],
        app=AppContext(False, ()),
        now=FIXED_NOW,
    )
    assert len(req.messages) < 1 + 2 * 8
    assert req.messages[-1].text == "agora"


def test_history_can_be_disabled() -> None:
    history = ConversationHistory(0)
    history.add(Message(role="user", text="a"), Message(role="assistant", text="b"))
    assert history.turns() == []


# --- tools ------------------------------------------------------------------------------


@pytest.mark.anyio
async def test_tools_respect_required_capabilities() -> None:
    from dataclasses import replace

    tools = default_tools()
    tools[0] = replace(tools[0], required_capabilities=frozenset({"camera"}))
    registry = ToolRegistry(tools)
    names = {t.name for t in registry.available({"screen"})}
    assert tools[0].name not in names

    async def nop(_: str) -> None: ...

    ctx = ToolContext(set_expression=nop, device_status=dict, timezone="UTC")
    outcome = await registry.execute(tools[0].name, {}, ctx, capabilities={"screen"})
    assert outcome.status == "unavailable" and not outcome.ok


def test_duplicate_tool_names_are_refused() -> None:
    with pytest.raises(ValueError):
        ToolRegistry(default_tools() + default_tools())


def test_tool_schemas_are_strict_objects() -> None:
    for tool in default_tools():
        spec = tool.spec()
        assert spec.parameters["type"] == "object"
        assert spec.parameters.get("additionalProperties") is False


# --- usage ------------------------------------------------------------------------------


def test_usage_persists_and_aggregates(tmp_path: Path) -> None:
    path = tmp_path / "usage.json"
    day = {"d": date(2026, 12, 3)}
    usage = AIUsageManager(
        path, daily_limit=3, min_interval_ms=0, timezone="UTC", today=lambda: day["d"]
    )
    usage.record_request(latency_ms=100, input_tokens=50, output_tokens=10)
    usage.record_request(latency_ms=300, input_tokens=None, output_tokens=None, images=1)
    usage.record_error("rate_limit", "429")

    again = AIUsageManager(
        path, daily_limit=3, min_interval_ms=0, timezone="UTC", today=lambda: day["d"]
    )
    snap = again.snapshot()
    assert snap["today"] == {
        "requests": 3,
        "inputTokens": 50,
        "outputTokens": 10,
        "imageRequests": 1,
        "errors": 1,
        "rateLimits": 1,
        "avgLatencyMs": 200,
    }
    assert snap["remainingToday"] == 0 and not again.allowed()

    day["d"] = date(2026, 12, 4)
    assert again.allowed() and again.snapshot()["month"]["requests"] == 3
    day["d"] = date(2027, 1, 1)
    assert again.snapshot()["month"]["requests"] == 0


def test_not_configured_errors_do_not_use_the_budget() -> None:
    usage = AIUsageManager(None, daily_limit=1, min_interval_ms=0, timezone="UTC")
    usage.record_error("not_configured", "no key")
    assert usage.allowed()


@pytest.mark.anyio
async def test_throttle_spaces_requests(monkeypatch: pytest.MonkeyPatch) -> None:
    import app.assistant.usage as usage_module

    waits: list[float] = []

    async def fake_sleep(delay: float) -> None:
        waits.append(delay)

    monkeypatch.setattr(usage_module.asyncio, "sleep", fake_sleep)
    t = {"now": 10.0}
    usage = AIUsageManager(
        None, daily_limit=5, min_interval_ms=1000, timezone="UTC", clock=lambda: t["now"]
    )
    await usage.throttle()  # first request: no wait
    t["now"] = 10.25
    await usage.throttle()
    t["now"] = 20.0
    await usage.throttle()  # long after: no wait
    assert waits == [pytest.approx(0.75)]


# --- configuration and provider factory -------------------------------------------------


def _settings(**kw: object) -> Settings:
    return Settings(_env_file=None, **kw)  # type: ignore[call-arg]


def test_unlimited_budget_needs_paid_opt_in() -> None:
    with pytest.raises(ValidationError):
        _settings(ai_daily_request_limit=0)
    assert _settings(ai_daily_request_limit=0, allow_paid_ai_usage=True).ai_daily_request_limit == 0


def test_provider_switching_needs_no_other_change() -> None:
    assert isinstance(create_provider(_settings(llm_provider="mock")), MockLLMProvider)

    missing = create_provider(_settings(llm_provider="gemini", gemini_api_key=None))
    assert isinstance(missing, UnavailableProvider)
    assert missing.capabilities().configured is False

    gemini = create_provider(
        _settings(llm_provider="gemini", gemini_api_key=SecretStr("test-key"), gemini_model="m-1")
    )
    caps = gemini.capabilities()
    assert (caps.name, caps.model, caps.configured, caps.tools) == ("gemini", "m-1", True, True)


def test_gemini_key_accepts_the_sdk_variable_name(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "k-123")
    assert _settings().gemini_api_key.get_secret_value() == "k-123"  # type: ignore[union-attr]
