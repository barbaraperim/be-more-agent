"""ConversationOrchestrator with deterministic providers (no network, no keys)."""

import asyncio

import pytest

from app.assistant.orchestrator import ConversationOrchestrator, OrchestratorConfig, speech_time_s
from app.assistant.providers import FaultInjectingProvider, MockLLMProvider, UnavailableProvider
from app.assistant.simulation import Simulation
from app.assistant.types import Message, ToolCall
from app.core.config import Settings
from tests.assistant_helpers import (
    FailingProvider,
    HangingProvider,
    SleepRecorder,
    finish_speech,
    make_orchestrator,
    run_to_completion,
)

pytestmark = pytest.mark.anyio


async def test_text_conversation_streams_and_returns_to_idle() -> None:
    orch, rec, _ = make_orchestrator(MockLLMProvider(chunk_delay_s=0))
    rid = await orch.submit_text("BMO, o que você está fazendo?")
    await finish_speech(orch, rid)

    assert rec.types()[:2] == ["assistant_user_message", "assistant_state"]
    assert rec.states() == ["thinking", "speaking", "idle"]
    assert len(rec.of("assistant_response_started")) == 1
    chunks = "".join(e.text for e in rec.of("assistant_response_chunk"))
    done = rec.of("assistant_response_completed")[0]
    assert done.text == chunks.strip()
    assert "sonham" in done.text and done.fallback is False
    assert all(e.request_id == rid for e in rec.of("assistant_response_chunk"))
    assert orch.state == "idle" and not orch.busy
    assert [(u.text, a.text) for u, a in orch.history.turns()] == [
        ("BMO, o que você está fazendo?", done.text)
    ]


async def test_tool_call_is_executed_and_its_real_result_is_used() -> None:
    orch, rec, _ = make_orchestrator(MockLLMProvider(chunk_delay_s=0))
    rid = await orch.submit_text("Que horas são?")
    await finish_speech(orch, rid)

    assert rec.states() == ["thinking", "executing_tool", "thinking", "speaking", "idle"]
    [requested] = rec.of("assistant_tool_requested")
    [completed] = rec.of("assistant_tool_completed")
    assert requested.name == completed.name == "get_current_time"
    assert completed.result["time"] == "15:30"  # 18:30 UTC in São Paulo
    assert "15:30" in rec.of("assistant_response_completed")[0].text


async def test_set_expression_tool_changes_the_face_only_through_the_device() -> None:
    orch, rec, device = make_orchestrator(MockLLMProvider(chunk_delay_s=0))
    await finish_speech(orch, await orch.submit_text("Fica feliz!"))
    assert device.expressions == ["happy"]
    assert rec.of("assistant_tool_completed")[0].arguments == {"expression": "happy"}


async def test_invalid_tool_arguments_are_rejected_not_executed() -> None:
    script = [
        Message(
            role="assistant",
            tool_calls=(ToolCall("c1", "set_expression", {"expression": "angry"}),),
        ),
        Message(role="assistant", text="Não consegui mudar o rosto."),
    ]
    orch, rec, device = make_orchestrator(MockLLMProvider(script, chunk_delay_s=0))
    await finish_speech(orch, await orch.submit_text("fica bravo"))
    [failed] = rec.of("assistant_tool_failed")
    assert failed.status == "invalid_arguments"
    assert device.expressions == []
    # The model received the failure, not a fake success.
    provider = orch.provider
    assert isinstance(provider, MockLLMProvider)
    tool_msg = provider.requests[1].messages[-1]
    assert tool_msg.role == "tool" and tool_msg.tool_results[0].ok is False


async def test_unknown_tool_is_unavailable() -> None:
    script = [
        Message(role="assistant", tool_calls=(ToolCall("c1", "run_shell", {"cmd": "rm -rf /"}),)),
        Message(role="assistant", text="BMO não sabe fazer isso."),
    ]
    orch, rec, _ = make_orchestrator(MockLLMProvider(script, chunk_delay_s=0))
    await finish_speech(orch, await orch.submit_text("apaga tudo"))
    assert rec.of("assistant_tool_failed")[0].status == "unavailable"


async def test_simulated_tool_failure_is_reported_as_failure() -> None:
    orch, rec, device = make_orchestrator(
        MockLLMProvider(chunk_delay_s=0), simulation=lambda: Simulation(tool_failure=True)
    )
    await finish_speech(orch, await orch.submit_text("Fica feliz!"))
    assert rec.of("assistant_tool_failed")[0].status == "failed"
    assert device.expressions == []
    assert "deu errado" in rec.of("assistant_response_completed")[0].text


async def test_tool_loop_is_bounded() -> None:
    always_tools = Message(
        role="assistant", tool_calls=(ToolCall("c", "get_current_time", {}),) * 3
    )
    orch, rec, _ = make_orchestrator(
        MockLLMProvider([always_tools], chunk_delay_s=0), max_model_iterations=3, max_tool_calls=4
    )
    await finish_speech(orch, await orch.submit_text("loop"))
    assert len(rec.of("assistant_tool_requested")) == 4
    [error] = rec.of("assistant_error")
    assert error.kind == "tool_limit"
    assert rec.of("assistant_response_completed")[0].fallback is True
    assert orch.state == "idle"


async def test_cancel_mid_stream_stops_everything() -> None:
    long = Message(role="assistant", text=" ".join(["palavra"] * 200))
    orch, rec, _ = make_orchestrator(MockLLMProvider([long], chunk_delay_s=0.01))
    rid = await orch.submit_text("conta uma história longa")
    await rec.wait_for("assistant_response_chunk")
    assert await orch.cancel() is True
    chunks_at_cancel = len(rec.of("assistant_response_chunk"))
    await asyncio.sleep(0.05)

    assert len(rec.of("assistant_response_chunk")) == chunks_at_cancel
    assert rec.of("assistant_response_cancelled")[0].request_id == rid
    assert not rec.of("assistant_response_completed")
    assert rec.states()[-2:] == ["interrupted", "idle"]
    assert orch.history.turns() == []  # a cancelled answer is not remembered
    assert await orch.cancel() is False


async def test_new_message_interrupts_and_old_request_is_stale() -> None:
    long = Message(role="assistant", text=" ".join(["um"] * 100))
    short = Message(role="assistant", text="Oi!")
    orch, rec, _ = make_orchestrator(MockLLMProvider([long, short], chunk_delay_s=0.01))
    first = await orch.submit_text("primeira")
    await rec.wait_for("assistant_response_chunk")
    second = await orch.submit_text("segunda")
    await finish_speech(orch, second)
    # A late speech report for the old request changes nothing.
    await orch.speech_event(first, "completed")

    completed = rec.of("assistant_response_completed")
    assert [c.request_id for c in completed] == [second]
    assert rec.of("assistant_response_cancelled")[0].request_id == first
    assert all(c.request_id == first for c in rec.of("assistant_response_chunk")[:-1])
    assert orch.state == "idle"


async def test_b_button_interrupts_bmo() -> None:
    long = Message(role="assistant", text=" ".join(["la"] * 100))
    orch, rec, _ = make_orchestrator(MockLLMProvider([long], chunk_delay_s=0.01))
    await orch.submit_text("canta")
    assert await orch.handle_button("a") is False
    assert await orch.handle_button("b") is True
    assert orch.state == "idle"
    assert await orch.handle_button("b") is False  # nothing left to interrupt


async def test_rate_limit_is_retried_with_backoff() -> None:
    sleep = SleepRecorder()
    provider = FailingProvider(["rate_limit", "rate_limit"], then=MockLLMProvider(chunk_delay_s=0))
    orch, rec, _ = make_orchestrator(provider, sleep=sleep, max_retries=2)
    await finish_speech(orch, await orch.submit_text("oi"))
    assert sleep.delays[:2] == [1.0, 2.0]
    assert rec.of("assistant_response_completed")[0].fallback is False
    assert orch.usage.snapshot()["today"]["rateLimits"] == 2


async def test_rate_limit_exhausted_gives_a_friendly_line_and_details() -> None:
    sleep = SleepRecorder()
    orch, rec, _ = make_orchestrator(
        FailingProvider(["rate_limit"] * 5), sleep=sleep, max_retries=2
    )
    rid = await orch.submit_text("oi")
    await run_to_completion(orch)
    [error] = rec.of("assistant_error")
    assert error.kind == "rate_limit" and error.detail == "test failure"
    line = rec.of("assistant_response_completed")[0]
    assert line.fallback and "429" not in line.text and "fôlego" in line.text
    assert orch.state == "error"
    await orch.speech_event(rid, "completed")
    assert orch.state == "idle"


async def test_timeout_never_leaves_bmo_thinking() -> None:
    orch, rec, _ = make_orchestrator(HangingProvider(), timeout_s=0.05, max_retries=0)
    rid = await orch.submit_text("oi")
    await run_to_completion(orch)
    assert rec.of("assistant_error")[0].kind == "timeout"
    await orch.speech_event(rid, "completed")
    assert orch.state == "idle"


async def test_internet_loss_goes_offline_with_an_in_character_line() -> None:
    provider = FaultInjectingProvider(
        MockLLMProvider(chunk_delay_s=0), lambda: Simulation(internet_loss=True)
    )
    orch, rec, _ = make_orchestrator(provider)
    rid = await orch.submit_text("oi")
    await finish_speech(orch, rid)
    assert rec.of("assistant_error")[0].kind == "offline"
    assert "ainda podemos jogar" in rec.of("assistant_response_completed")[0].text
    assert orch.state == "offline"
    # From offline, a new message is accepted.
    await orch.submit_text("oi de novo")
    assert orch.state == "thinking"


async def test_missing_configuration_does_not_crash() -> None:
    orch, rec, _ = make_orchestrator(UnavailableProvider("gemini", "m", "sem chave"))
    await finish_speech(orch, await orch.submit_text("oi"))
    assert rec.of("assistant_error")[0].kind == "not_configured"
    assert orch.state == "offline"


async def test_daily_budget_is_enforced_locally() -> None:
    provider = MockLLMProvider(chunk_delay_s=0)
    orch, rec, _ = make_orchestrator(provider, daily_limit=1)
    await finish_speech(orch, await orch.submit_text("oi"))
    await finish_speech(orch, await orch.submit_text("oi de novo"))
    assert len(provider.requests) == 1
    assert rec.of("assistant_error")[-1].kind == "budget"
    assert orch.usage.snapshot()["remainingToday"] == 0


async def test_speech_safety_timeout_returns_to_rest() -> None:
    orch, _, _ = make_orchestrator(MockLLMProvider(chunk_delay_s=0), speech_safety_timeout_s=0.05)
    await orch.submit_text("oi")
    await run_to_completion(orch)
    assert orch.state == "speaking"
    await asyncio.sleep(0.1)  # the screen never reports the end of the speech
    assert orch.state == "idle" and not orch.busy


async def test_speech_safety_timer_lets_a_long_answer_finish(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A story near BMO's output limit (400 tokens, ~1600 characters in Portuguese) takes a
    couple of minutes to say on the Pi. The safety timer only covers a screen that never
    reports the end: with the production cap it must not stop BMO mid-story."""
    delays: list[float] = []

    async def record(_self: ConversationOrchestrator, _rid: str, delay: float) -> None:
        delays.append(delay)  # how the timer fires is tested above

    monkeypatch.setattr(ConversationOrchestrator, "_speech_safety", record)
    cap = Settings.model_fields["speech_safety_timeout_s"].default
    assert OrchestratorConfig().speech_safety_timeout_s == cap
    story = Message(role="assistant", text=" ".join(["Era uma vez um BMO que cantava."] * 52))
    orch, rec, _ = make_orchestrator(
        MockLLMProvider([story], chunk_delay_s=0), speech_safety_timeout_s=cap
    )
    rid = await orch.submit_text("conta uma história")
    await run_to_completion(orch)
    reply = rec.of("assistant_response_completed")[0].text
    assert len(reply) >= 1600
    assert delays == [pytest.approx(speech_time_s(reply))]  # its own length, not the cap
    await orch.speech_event(rid, "completed")


async def test_listening_from_the_ui_never_interrupts() -> None:
    long = Message(role="assistant", text=" ".join(["la"] * 50))
    orch, _, _ = make_orchestrator(MockLLMProvider([long], chunk_delay_s=0.01))
    await orch.set_listening(True)
    assert orch.state == "listening"
    await orch.set_listening(False)
    assert orch.state == "idle"
    await orch.submit_text("oi")
    await orch.set_listening(True)
    assert orch.state != "listening"
    await orch.cancel()
