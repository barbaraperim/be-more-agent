"""ConversationOrchestrator: one user interaction, from text to BMO's answer.

Bounded by design (no open-ended agent loop): at most ``max_model_iterations`` model calls and
``max_tool_calls`` tool calls per interaction, one interaction at a time, a timeout per model
call, bounded retries. Every event carries the request id; events of an outdated request are
never sent. See docs/assistant.md §5.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import time
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Protocol

from pydantic import BaseModel

from app.assistant.context import MAX_USER_TEXT, AppContext, ContextBuilder, ConversationHistory
from app.assistant.providers.base import LLMProvider
from app.assistant.simulation import Simulation
from app.assistant.state import AssistantState, AssistantStateMachine
from app.assistant.tools import ToolContext, ToolRegistry
from app.assistant.types import (
    Completed,
    LLMRequest,
    Message,
    ProviderError,
    TextDelta,
    ToolResult,
)
from app.assistant.usage import AIUsageManager
from app.protocol import (
    AssistantErrorEvent,
    AssistantResponseCancelledEvent,
    AssistantResponseChunkEvent,
    AssistantResponseCompletedEvent,
    AssistantResponseStartedEvent,
    AssistantStateEvent,
    AssistantToolCompletedEvent,
    AssistantToolFailedEvent,
    AssistantToolRequestedEvent,
    AssistantUserMessageEvent,
)

log = logging.getLogger(__name__)

Emit = Callable[[BaseModel], Awaitable[None]]

# BMO's words when something fails. Technical details go to the dashboard only.
FRIENDLY: dict[str, str] = {
    "offline": "BMO está tendo dificuldades para conversar com a internet agora. "
    "Mas ainda podemos jogar!",
    "not_configured": "BMO ainda não sabe conversar com a internet neste aparelho. "
    "Mas ainda podemos jogar!",
    "rate_limit": "BMO conversou tanto que precisa recuperar o fôlego. "
    "Tenta de novo daqui a pouquinho?",
    "timeout": "Hmm, a resposta está demorando demais para chegar. Podemos tentar de novo?",
    "budget": "BMO já conversou bastante com a internet hoje. Amanhã tem mais! "
    "Enquanto isso, ainda podemos jogar.",
    "auth": "BMO não conseguiu entrar na internet com a chave que tem. "
    "Alguém precisa olhar as configurações.",
    "not_found": "BMO não encontrou o cérebro que deveria usar. "
    "Alguém precisa olhar as configurações.",
    "tool_limit": "BMO se enrolou com tarefas demais de uma vez. "
    "Vamos tentar de um jeito mais simples?",
    "unknown": "BMO tentou fazer isso, mas alguma coisa deu errado. Podemos tentar de novo?",
}
EMPTY_REPLY = "BMO ficou sem palavras! Pode perguntar de outro jeito?"
# Resting state after the line is shown, and the state while it is shown.
OFFLINE_KINDS = {"offline", "not_configured"}


class DeviceBridge(Protocol):
    """What the orchestrator needs from the rest of the device."""

    async def set_expression(self, value: str) -> None: ...

    def game_open(self) -> bool: ...

    def capabilities(self) -> set[str]: ...

    def device_status(self) -> dict[str, Any]: ...


@dataclass(frozen=True)
class OrchestratorConfig:
    timezone: str = "America/Sao_Paulo"
    timeout_s: float = 20.0
    max_retries: int = 2
    retry_base_s: float = 1.0
    retry_max_s: float = 8.0
    max_model_iterations: int = 3
    max_tool_calls: int = 4
    speech_safety_timeout_s: float = 45.0


def reading_time_s(text: str) -> float:
    """How long the screen shows an answer before it counts as 'spoken' (M1, no audio)."""
    return min(12.0, 1.5 + len(text) * 0.06)


class ConversationOrchestrator:
    def __init__(
        self,
        *,
        provider: LLMProvider,
        tools: ToolRegistry,
        context: ContextBuilder,
        history: ConversationHistory,
        usage: AIUsageManager,
        device: DeviceBridge,
        emit: Emit,
        simulation: Callable[[], Simulation] = Simulation,
        config: OrchestratorConfig | None = None,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,  # retry backoff
        now: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
    ) -> None:
        self.provider = provider
        self.tools = tools
        self.context = context
        self.history = history
        self.usage = usage
        self.device = device
        self._emit = emit
        self._simulation = simulation
        self.config = config or OrchestratorConfig()
        self._sleep = sleep
        self._now = now
        self.sm = AssistantStateMachine()
        self._task: asyncio.Task[None] | None = None
        self._speech_timer: asyncio.Task[None] | None = None
        self._awaiting_speech: dict[str, AssistantState] = {}

    # --- public API ----------------------------------------------------------------------

    @property
    def state(self) -> AssistantState:
        return self.sm.state

    @property
    def busy(self) -> bool:
        return self.sm.request_id is not None

    def state_event(self) -> AssistantStateEvent:
        return AssistantStateEvent(state=self.sm.state, request_id=self.sm.request_id)

    async def submit_text(self, text: str, source: str = "text") -> str:
        """Start a new interaction (interrupting the current one). Returns its request id."""
        text = " ".join(text.split())[:MAX_USER_TEXT]
        if not text:
            raise ValueError("empty message")
        await self._interrupt()
        rid = uuid.uuid4().hex[:12]
        self.sm.begin(rid, "thinking")
        await self._emit(AssistantUserMessageEvent(request_id=rid, text=text, source=source))
        await self._emit(self.state_event())
        self._task = asyncio.create_task(self._run(rid, text), name=f"assistant-{rid}")
        return rid

    async def cancel(self) -> bool:
        """User cancellation. Returns False if nothing was running."""
        if not await self._interrupt():
            return False
        if self.sm.can("idle"):
            self.sm.force("idle")
            await self._emit(self.state_event())
        return True

    async def set_listening(self, active: bool) -> None:
        """The user is composing input. Never interrupts a running interaction."""
        if self.busy:
            return
        target: AssistantState = "listening" if active else "idle"
        if active and self.sm.state == "listening":
            return
        if not active and self.sm.state != "listening":
            return
        if self.sm.can(target):
            self.sm.force(target)
            await self._emit(self.state_event())

    async def speech_event(self, request_id: str, status: str) -> None:
        """The screen reports how the answer's presentation went."""
        if not self.sm.is_current(request_id) or status == "started":
            return
        await self._finish_speech(request_id)

    async def handle_button(self, button: str) -> bool:
        """B interrupts BMO while it thinks or talks. Returns True if consumed."""
        if button == "b" and self.busy:
            return await self.cancel()
        return False

    def clear_history(self) -> None:
        self.history.clear()

    async def shutdown(self) -> None:
        await self._interrupt(notify=False)

    # --- internals -----------------------------------------------------------------------

    async def _emit_for(self, rid: str, event: BaseModel) -> None:
        if self.sm.is_current(rid):
            await self._emit(event)

    async def _set_state(self, rid: str, to: AssistantState) -> None:
        if self.sm.is_current(rid) and self.sm.state != to and self.sm.transition(to, rid):
            await self._emit(self.state_event())

    async def _interrupt(self, notify: bool = True) -> bool:
        rid = self.sm.request_id
        task, self._task = self._task, None
        self._cancel_speech_timer()
        if rid is None:
            return False
        self._awaiting_speech.pop(rid, None)
        self.sm.request_id = None  # from now on, rid is stale: nothing of it gets out
        if self.sm.can("interrupted"):
            self.sm.force("interrupted")
        if task is not None and not task.done() and task is not asyncio.current_task():
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
        if notify:
            await self._emit(AssistantResponseCancelledEvent(request_id=rid))
            await self._emit(self.state_event())
        return True

    def _cancel_speech_timer(self) -> None:
        timer, self._speech_timer = self._speech_timer, None
        if timer is not None and timer is not asyncio.current_task():
            timer.cancel()

    async def _finish_speech(self, rid: str) -> None:
        final = self._awaiting_speech.pop(rid, None)
        if final is None:
            return
        self._cancel_speech_timer()
        if self.sm.finish(rid, final):
            await self._emit(self.state_event())

    async def _speech_safety(self, rid: str, delay: float) -> None:
        await asyncio.sleep(delay)  # wall clock, independent of the (injectable) retry sleep
        if self.sm.is_current(rid):
            log.info("speech of %s never reported as finished; returning to rest", rid)
            await self._finish_speech(rid)

    async def _run(self, rid: str, text: str) -> None:
        user = Message(role="user", text=text)
        fallback = False
        final: AssistantState = "idle"
        try:
            reply = await self._converse(rid, user)
            if not reply:
                reply = EMPTY_REPLY
            if self.sm.is_current(rid):
                self.history.add(user, Message(role="assistant", text=reply))
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            err = exc if isinstance(exc, ProviderError) else ProviderError("unknown", repr(exc))
            if not isinstance(exc, ProviderError):
                log.exception("assistant request %s failed", rid)
            if not getattr(err, "recorded", False):
                self.usage.record_error(err.kind, err.detail)
            log.info("assistant request %s: %s", rid, err.kind)
            fallback = True
            reply = FRIENDLY.get(err.kind, FRIENDLY["unknown"])
            await self._emit_for(
                rid,
                AssistantErrorEvent(
                    request_id=rid, kind=err.kind, message=reply, detail=err.detail[:500] or None
                ),
            )
            if err.kind in OFFLINE_KINDS:
                final = "offline"
                await self._set_state(rid, "offline")
            elif err.kind == "budget":
                await self._set_state(rid, "speaking")
            else:
                await self._set_state(rid, "error")

        if not self.sm.is_current(rid):
            return
        await self._emit(
            AssistantResponseCompletedEvent(request_id=rid, text=reply, fallback=fallback)
        )
        if not fallback:
            await self._set_state(rid, "speaking")
        # Wait for the screen to finish presenting it; never longer than the safety timeout.
        self._awaiting_speech[rid] = final
        delay = min(self.config.speech_safety_timeout_s, reading_time_s(reply) + 10)
        self._speech_timer = asyncio.create_task(self._speech_safety(rid, delay))

    async def _converse(self, rid: str, user: Message) -> str:
        cfg = self.config
        shown: list[str] = []
        turn: list[Message] = []
        tool_calls_used = 0
        capabilities = self.device.capabilities()
        specs = [t.spec() for t in self.tools.available(capabilities)]

        for _ in range(cfg.max_model_iterations):
            if not self.usage.allowed():
                raise ProviderError("budget", f"daily limit of {self.usage.daily_limit} reached")
            request = self.context.build(
                user=user,
                history=self.history,
                tools=specs if tool_calls_used < cfg.max_tool_calls else [],
                app=AppContext(
                    game_open=self.device.game_open(), capabilities=tuple(sorted(capabilities))
                ),
                now=self._now(),
                turn=turn,
            )
            message = await self._call_model(rid, request, shown)
            if not message.tool_calls:
                return "".join(shown).strip() or message.text.strip()

            turn.append(message)
            await self._set_state(rid, "executing_tool")
            results: list[ToolResult] = []
            for call in message.tool_calls:
                if tool_calls_used >= cfg.max_tool_calls:
                    results.append(ToolResult(call.id, call.name, False, {"error": "tool_limit"}))
                    continue
                tool_calls_used += 1
                results.append(await self._run_tool(rid, call.id, call.name, call.arguments))
            turn.append(Message(role="tool", tool_results=tuple(results)))
            await self._set_state(rid, "thinking")

        raise ProviderError("tool_limit", f"no final answer after {cfg.max_model_iterations} calls")

    async def _run_tool(
        self, rid: str, call_id: str, name: str, arguments: dict[str, Any]
    ) -> ToolResult:
        call_id = call_id[:64]
        await self._emit_for(
            rid,
            AssistantToolRequestedEvent(
                request_id=rid, call_id=call_id, name=name[:64] or "?", arguments=arguments
            ),
        )
        ctx = ToolContext(
            set_expression=self.device.set_expression,
            device_status=self.device.device_status,
            timezone=self.config.timezone,
            now=self._now,
        )
        outcome = await self.tools.execute(
            name,
            arguments,
            ctx,
            capabilities=self.device.capabilities(),
            fail=self._simulation().tool_failure,
        )
        common = {
            "request_id": rid,
            "call_id": call_id,
            "name": name[:64] or "?",
            "arguments": outcome.arguments,
            "duration_ms": outcome.duration_ms,
            "result": outcome.data,
        }
        if outcome.ok:
            await self._emit_for(rid, AssistantToolCompletedEvent(**common))
        else:
            await self._emit_for(rid, AssistantToolFailedEvent(**common, status=outcome.status))
        return ToolResult(call_id=call_id, name=name, ok=outcome.ok, data=outcome.data)

    async def _call_model(self, rid: str, request: LLMRequest, shown: list[str]) -> Message:
        cfg = self.config
        attempt = 0
        while True:
            await self.usage.throttle()
            shown_before = len(shown)
            start = time.monotonic()
            try:
                completed = await asyncio.wait_for(
                    self._consume(rid, request, shown), cfg.timeout_s
                )
            except asyncio.TimeoutError:
                err = ProviderError("timeout", f"no complete answer in {cfg.timeout_s:g}s")
            except ProviderError as exc:
                err = exc
            else:
                self.usage.record_request(
                    latency_ms=int((time.monotonic() - start) * 1000),
                    input_tokens=completed.usage.input_tokens,
                    output_tokens=completed.usage.output_tokens,
                    images=sum(len(m.images) for m in request.messages),
                )
                return completed.message

            self.usage.record_error(err.kind, err.detail)
            err.recorded = True  # type: ignore[attr-defined]
            # Retry only if nothing was shown yet: a half answer must not be repeated.
            if err.retryable and attempt < cfg.max_retries and len(shown) == shown_before:
                delay = min(cfg.retry_max_s, cfg.retry_base_s * 2**attempt)
                attempt += 1
                log.info("assistant %s: %s, retry %d in %.1fs", rid, err.kind, attempt, delay)
                await self._sleep(delay)
                continue
            raise err

    async def _consume(self, rid: str, request: LLMRequest, shown: list[str]) -> Completed:
        """Read one model stream in this task (SDK streams must stay in one task)."""
        stream = self.provider.stream(request)
        try:
            async for event in stream:
                if isinstance(event, TextDelta):
                    if not event.text:
                        continue
                    if not shown:
                        await self._set_state(rid, "speaking")
                        await self._emit_for(rid, AssistantResponseStartedEvent(request_id=rid))
                    shown.append(event.text)
                    for i in range(0, len(event.text), 2000):
                        await self._emit_for(
                            rid,
                            AssistantResponseChunkEvent(
                                request_id=rid, text=event.text[i : i + 2000]
                            ),
                        )
                elif isinstance(event, Completed):
                    return event
        finally:
            aclose = getattr(stream, "aclose", None)
            if aclose is not None:
                await aclose()
        raise ProviderError("unknown", "stream ended without a completed event")
