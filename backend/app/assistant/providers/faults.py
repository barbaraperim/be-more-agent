"""Wraps any provider and injects the faults toggled in the dev simulation."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Callable

from app.assistant.providers.base import LLMProvider, generate_from_stream
from app.assistant.simulation import Simulation
from app.assistant.types import (
    LLMEvent,
    LLMRequest,
    LLMResponse,
    ProviderCapabilities,
    ProviderError,
)


class FaultInjectingProvider:
    def __init__(self, inner: LLMProvider, simulation: Callable[[], Simulation]) -> None:
        self.inner = inner
        self._simulation = simulation

    def capabilities(self) -> ProviderCapabilities:
        return self.inner.capabilities()

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMEvent]:
        sim = self._simulation()
        if sim.internet_loss:
            raise ProviderError("offline", "simulated: internet loss")
        if sim.rate_limit:
            raise ProviderError("rate_limit", "simulated: 429 rate limit")
        if sim.provider_timeout:
            await asyncio.sleep(3600)  # the orchestrator's timeout fires first
        async for event in self.inner.stream(request):
            yield event

    async def generate(self, request: LLMRequest) -> LLMResponse:
        return await generate_from_stream(self, request)


class UnavailableProvider:
    """Stands in when the configured provider cannot be created (e.g. no API key)."""

    def __init__(self, name: str, model: str | None, reason: str) -> None:
        self._name = name
        self._model = model
        self.reason = reason

    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            name=self._name, model=self._model, configured=False, note=self.reason
        )

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMEvent]:
        raise ProviderError("not_configured", self.reason)
        yield  # pragma: no cover - makes this an async generator

    async def generate(self, request: LLMRequest) -> LLMResponse:
        return await generate_from_stream(self, request)
