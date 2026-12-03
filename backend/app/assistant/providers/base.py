from collections.abc import AsyncIterator
from typing import Protocol

from app.assistant.types import (
    Completed,
    LLMEvent,
    LLMRequest,
    LLMResponse,
    ProviderCapabilities,
    ProviderError,
)


class LLMProvider(Protocol):
    """A language model. Implementations raise ``ProviderError`` for every failure.

    Cancellation: the orchestrator cancels the task consuming ``stream``; providers must let
    ``asyncio.CancelledError`` propagate (and close their connection).
    """

    def stream(self, request: LLMRequest) -> AsyncIterator[LLMEvent]: ...

    async def generate(self, request: LLMRequest) -> LLMResponse: ...

    def capabilities(self) -> ProviderCapabilities: ...


async def generate_from_stream(provider: LLMProvider, request: LLMRequest) -> LLMResponse:
    """Default ``generate``: consume the stream and return the final message."""
    async for event in provider.stream(request):
        if isinstance(event, Completed):
            return LLMResponse(message=event.message, usage=event.usage)
    raise ProviderError("unknown", "stream ended without a completed event")
