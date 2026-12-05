"""Shared fakes for assistant tests: no network, no hardware, deterministic time."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pydantic import BaseModel

from app.assistant.context import ContextBuilder, ConversationHistory
from app.assistant.orchestrator import ConversationOrchestrator, OrchestratorConfig
from app.assistant.personality import load_personality
from app.assistant.providers.base import LLMProvider, generate_from_stream
from app.assistant.simulation import Simulation
from app.assistant.tools import ToolRegistry, default_tools
from app.assistant.types import (
    LLMEvent,
    LLMRequest,
    LLMResponse,
    ProviderCapabilities,
    ProviderError,
)
from app.assistant.usage import AIUsageManager
from app.core.config import Settings

FIXED_NOW = datetime(2026, 12, 3, 18, 30, tzinfo=timezone.utc)  # 15:30 in São Paulo
PERSONALITY = load_personality(Settings(_env_file=None).personality_file)  # type: ignore[call-arg]


class Recorder:
    def __init__(self) -> None:
        self.events: list[BaseModel] = []
        self._changed = asyncio.Event()

    async def __call__(self, event: BaseModel) -> None:
        self.events.append(event)
        self._changed.set()

    async def wait_for(self, type_: str, timeout: float = 2.0) -> None:
        """Wait until at least one event of this type was emitted."""

        async def wait() -> None:
            while not self.of(type_):
                self._changed.clear()
                await self._changed.wait()

        await asyncio.wait_for(wait(), timeout)

    def types(self) -> list[str]:
        return [e.type for e in self.events]  # type: ignore[attr-defined]

    def of(self, type_: str) -> list[Any]:
        return [e for e in self.events if e.type == type_]  # type: ignore[attr-defined]

    def states(self) -> list[str]:
        return [e.state for e in self.of("assistant_state")]


class FakeDevice:
    def __init__(self) -> None:
        self.expressions: list[str] = []
        self.game = False
        self.extra_caps: set[str] = set()  # e.g. {"alarms", "memory", "game"}

    async def set_expression(self, value: str) -> None:
        self.expressions.append(value)

    def game_open(self) -> bool:
        return self.game

    def capabilities(self) -> set[str]:
        return {"screen", "buttons", "internet", *self.extra_caps}

    def device_status(self) -> dict[str, Any]:
        return {"connectivity": "online", "battery": {"available": False}}


class FailingProvider:
    """Fails with the given kinds, in order, then delegates to ``then``."""

    def __init__(self, kinds: list[str], then: LLMProvider | None = None) -> None:
        self.kinds = list(kinds)
        self.then = then
        self.calls = 0

    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(name="failing", model=None, configured=True)

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMEvent]:
        self.calls += 1
        if self.kinds:
            raise ProviderError(self.kinds.pop(0), "test failure")  # type: ignore[arg-type]
        assert self.then is not None
        async for e in self.then.stream(request):
            yield e

    async def generate(self, request: LLMRequest) -> LLMResponse:
        return await generate_from_stream(self, request)


class HangingProvider:
    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(name="hanging", model=None, configured=True)

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMEvent]:
        await asyncio.sleep(3600)
        yield  # type: ignore[misc]

    async def generate(self, request: LLMRequest) -> LLMResponse:
        return await generate_from_stream(self, request)


class SleepRecorder:
    """Records requested delays; real sleeps are skipped (retry backoff)."""

    def __init__(self) -> None:
        self.delays: list[float] = []

    async def __call__(self, delay: float) -> None:
        self.delays.append(delay)
        await asyncio.sleep(0)


def make_orchestrator(
    provider: LLMProvider,
    *,
    usage_path: Path | None = None,
    daily_limit: int = 100,
    simulation: Callable[[], Simulation] = Simulation,
    sleep: Callable[[float], Any] | None = None,
    history_turns: int = 8,
    stt: Any = None,
    token_budget: int = 4000,
    services: Any = None,
    **config: Any,
) -> tuple[ConversationOrchestrator, Recorder, FakeDevice]:
    rec = Recorder()
    device = FakeDevice()
    cfg = {"retry_base_s": 1.0, "timeout_s": 2.0, "speech_safety_timeout_s": 5.0, **config}
    orch = ConversationOrchestrator(
        provider=provider,
        tools=ToolRegistry(default_tools()),
        context=ContextBuilder(
            PERSONALITY,
            timezone="America/Sao_Paulo",
            token_budget=token_budget,
            max_output_tokens=200,
        ),
        history=ConversationHistory(history_turns),
        usage=AIUsageManager(
            usage_path, daily_limit=daily_limit, min_interval_ms=0, timezone="America/Sao_Paulo"
        ),
        device=device,
        emit=rec,
        simulation=simulation,
        stt=stt,
        services=services,
        config=OrchestratorConfig(**cfg),
        sleep=sleep or asyncio.sleep,
        now=lambda: FIXED_NOW,
    )
    return orch, rec, device


async def run_to_completion(orch: ConversationOrchestrator, timeout: float = 2.0) -> None:
    """Wait until the current request's answer is complete (not its speech)."""
    task = orch._task
    if task is not None:
        await asyncio.wait_for(asyncio.shield(task), timeout)


async def finish_speech(orch: ConversationOrchestrator, rid: str) -> None:
    await run_to_completion(orch)
    await orch.speech_event(rid, "completed")
