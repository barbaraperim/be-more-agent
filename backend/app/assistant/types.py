"""Provider-independent models for conversations with a language model.

Every provider converts to and from these. Nothing outside ``providers/`` sees an SDK type.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal

Role = Literal["user", "assistant", "tool"]


@dataclass(frozen=True)
class ImageAttachment:
    mime_type: str
    data: bytes


@dataclass(frozen=True)
class ToolCall:
    id: str
    name: str
    arguments: dict[str, Any]


@dataclass(frozen=True)
class ToolResult:
    call_id: str
    name: str
    ok: bool
    data: dict[str, Any]


@dataclass(frozen=True)
class Message:
    role: Role
    text: str = ""
    # On a user message, or on a tool message (a photo a tool just took; sent with the
    # results). Never kept in the conversation history.
    images: tuple[ImageAttachment, ...] = ()
    tool_calls: tuple[ToolCall, ...] = ()
    tool_results: tuple[ToolResult, ...] = ()
    # Opaque, provider-specific replay data (e.g. Gemini parts with thought signatures).
    # Only the provider that produced it reads it; others fall back to text/tool_calls.
    provider: str | None = None
    provider_data: Any = None


@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str
    parameters: dict[str, Any]  # JSON schema of the arguments object


@dataclass(frozen=True)
class RouteHints:
    """What the router may use to choose a provider (never sent to any provider)."""

    interaction_id: str | None = None
    # The user's own words for this interaction (deterministic command matching).
    user_text: str = ""
    app_mode: str = "companion"
    voice: bool = False
    # A dev comparison or an explicit choice: use exactly this provider, no fallback.
    force_provider: str | None = None


@dataclass
class LLMRequest:
    system: str
    messages: list[Message]
    tools: list[ToolSpec] = field(default_factory=list)
    max_output_tokens: int = 400
    temperature: float | None = None
    hints: RouteHints = field(default_factory=RouteHints)


@dataclass(frozen=True)
class Usage:
    input_tokens: int | None = None
    output_tokens: int | None = None
    # Generation speed when the provider measures it (Ollama); otherwise computed.
    tokens_per_second: float | None = None


@dataclass(frozen=True)
class TextDelta:
    text: str
    type: Literal["text"] = "text"


@dataclass(frozen=True)
class Completed:
    """Last event of a stream: the whole assistant message and the usage, if reported."""

    message: Message
    usage: Usage = Usage()
    type: Literal["completed"] = "completed"


LLMEvent = TextDelta | Completed


@dataclass(frozen=True)
class LLMResponse:
    message: Message
    usage: Usage


@dataclass(frozen=True)
class ProviderCapabilities:
    name: str
    model: str | None
    configured: bool
    streaming: bool = True
    tools: bool = True
    images: bool = False
    local: bool = False
    note: str | None = None


ErrorKind = Literal[
    "offline",
    "timeout",
    "rate_limit",
    "auth",
    "not_found",
    "unavailable",
    "invalid_request",
    "not_configured",
    "budget",
    "tool_limit",
    "no_speech",
    "invalid_audio",
    "local_unavailable",
    "unknown",
]

RETRYABLE: frozenset[ErrorKind] = frozenset({"timeout", "rate_limit", "unavailable"})


class ProviderError(Exception):
    """A normalized provider failure. ``detail`` is technical (dashboard), never spoken."""

    def __init__(
        self, kind: ErrorKind, detail: str = "", *, retry_after: float | None = None
    ) -> None:
        super().__init__(f"{kind}: {detail}" if detail else kind)
        self.kind: ErrorKind = kind
        self.detail = detail
        # Seconds the provider asked us to wait (HTTP retry-after), if it said so.
        self.retry_after = retry_after

    @property
    def retryable(self) -> bool:
        return self.kind in RETRYABLE
