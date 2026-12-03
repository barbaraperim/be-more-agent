"""Google Gemini through the official Google Gen AI SDK (``pip install google-genai``).

The SDK is imported lazily, so the backend runs without it (mock provider, tests).
Automatic function calling is disabled: the backend validates and runs every tool.

Thought signatures: Gemini 3.x requires the model's function-call parts to be sent back
unchanged (signatures included). The parts streamed by the model are kept in order in
``Message.provider_data`` and replayed as-is within the turn.
"""

from __future__ import annotations

import json
import logging
import re
from collections.abc import AsyncIterator
from typing import Any

from app.assistant.providers.base import generate_from_stream
from app.assistant.types import (
    Completed,
    LLMEvent,
    LLMRequest,
    LLMResponse,
    Message,
    ProviderCapabilities,
    ProviderError,
    TextDelta,
    ToolCall,
    Usage,
)

log = logging.getLogger(__name__)

PROVIDER = "gemini"
_KEY_RE = re.compile(r"AIza[0-9A-Za-z_\-]{20,}|AQ\.[0-9A-Za-z_.\-]{20,}")


def redact(text: str) -> str:
    """Remove anything that looks like a Google API key from an error message."""
    return _KEY_RE.sub("[redacted]", text)[:500]


def map_error(exc: BaseException) -> ProviderError:
    """Translate SDK / network exceptions into a ``ProviderError``."""
    try:
        import httpx
    except ImportError:  # pragma: no cover - httpx ships with the SDK
        httpx = None  # type: ignore[assignment]
    from google.genai import errors

    detail = redact(f"{type(exc).__name__}: {exc}")
    if isinstance(exc, errors.APIError):
        code = exc.code
        if code == 429:
            return ProviderError("rate_limit", detail)
        if code in (401, 403) or (code == 400 and "API key" in str(exc)):
            return ProviderError("auth", detail)
        if code == 404:
            return ProviderError("not_found", detail)
        if code in (408, 504):
            return ProviderError("timeout", detail)
        if code >= 500:
            return ProviderError("unavailable", detail)
        return ProviderError("invalid_request", detail)
    if httpx is not None:
        if isinstance(exc, httpx.TimeoutException):
            return ProviderError("timeout", detail)
        if isinstance(exc, httpx.TransportError):
            return ProviderError("offline", detail)
    if isinstance(exc, OSError):
        return ProviderError("offline", detail)
    return ProviderError("unknown", detail)


class GeminiProvider:
    def __init__(self, api_key: str, model: str, *, timeout_s: float = 20.0) -> None:
        try:
            from google import genai
            from google.genai import types
        except ImportError as exc:  # pragma: no cover - depends on the environment
            raise ProviderError(
                "not_configured", "google-genai is not installed: pip install -e '.[gemini]'"
            ) from exc
        self._types = types
        self._model = model
        self._client = genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(timeout=int(timeout_s * 1000)),
        )

    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            name=PROVIDER,
            model=self._model,
            configured=True,
            images=True,
            note="Nuvem (Google). Veja docs/assistant.md §7 sobre os dados enviados.",
        )

    # --- conversion ----------------------------------------------------------------------

    def to_contents(self, messages: list[Message]) -> list[Any]:
        """Neutral messages to Gemini contents. Tool calls made by *another* provider (the
        router switched mid-interaction, e.g. Groq asked for a photo and Gemini looks at it)
        carry no Gemini thought signature, so they are replayed as plain text instead of
        function-call parts; their results come back as a user turn of text."""
        t = self._types
        contents: list[Any] = []
        foreign: set[str] = set()
        for m in messages:
            if m.role == "user":
                parts = [t.Part(text=m.text)] if m.text else []
                parts += [t.Part.from_bytes(data=i.data, mime_type=i.mime_type) for i in m.images]
                contents.append(t.Content(role="user", parts=parts))
            elif m.role == "assistant":
                if m.provider == PROVIDER and m.provider_data:
                    contents.append(t.Content(role="model", parts=list(m.provider_data)))
                    continue
                parts = [t.Part(text=m.text)] if m.text else []
                if m.tool_calls and m.provider not in (None, PROVIDER):
                    foreign.update(c.id for c in m.tool_calls)
                    names = ", ".join(
                        f"{c.name}({json.dumps(c.arguments, ensure_ascii=False)})"
                        for c in m.tool_calls
                    )
                    parts.append(t.Part(text=f"(BMO usou as ferramentas: {names})"))
                else:
                    parts += [
                        t.Part(function_call=t.FunctionCall(name=c.name, args=c.arguments))
                        for c in m.tool_calls
                    ]
                contents.append(t.Content(role="model", parts=parts))
            else:  # tool results go back as a user turn of function responses
                parts = []
                for r in m.tool_results:
                    if r.call_id in foreign:
                        result = json.dumps({"ok": r.ok, **r.data}, ensure_ascii=False)
                        parts.append(
                            t.Part(text=f"Resultado de {r.name} (já feito, não repita): {result}")
                        )
                    else:
                        parts.append(
                            t.Part(
                                function_response=t.FunctionResponse(
                                    id=None if r.call_id.startswith("gen-") else r.call_id,
                                    name=r.name,
                                    response={"ok": r.ok, **r.data},
                                )
                            )
                        )
                parts += [t.Part.from_bytes(data=i.data, mime_type=i.mime_type) for i in m.images]
                contents.append(t.Content(role="user", parts=parts))
        return contents

    def to_config(self, request: LLMRequest) -> Any:
        t = self._types
        tools = None
        if request.tools:
            tools = [
                t.Tool(
                    function_declarations=[
                        t.FunctionDeclaration(
                            name=s.name,
                            description=s.description,
                            parameters_json_schema=s.parameters,
                        )
                        for s in request.tools
                    ]
                )
            ]
        return t.GenerateContentConfig(
            system_instruction=request.system,
            tools=tools,
            automatic_function_calling=t.AutomaticFunctionCallingConfig(disable=True),
            max_output_tokens=request.max_output_tokens,
            temperature=request.temperature,
        )

    # --- calls ---------------------------------------------------------------------------

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMEvent]:
        parts: list[Any] = []
        text: list[str] = []
        calls: list[ToolCall] = []
        usage = Usage()
        try:
            stream = await self._client.aio.models.generate_content_stream(
                model=self._model,
                contents=self.to_contents(request.messages),
                config=self.to_config(request),
            )
            async for chunk in stream:
                if chunk.usage_metadata is not None:
                    usage = Usage(
                        input_tokens=chunk.usage_metadata.prompt_token_count,
                        output_tokens=chunk.usage_metadata.candidates_token_count,
                    )
                candidate = chunk.candidates[0] if chunk.candidates else None
                if candidate is None or candidate.content is None:
                    continue
                for part in candidate.content.parts or []:
                    parts.append(part)
                    if part.function_call is not None:
                        fc = part.function_call
                        calls.append(
                            ToolCall(
                                id=fc.id or f"gen-{len(calls)}",
                                name=fc.name or "",
                                arguments=dict(fc.args or {}),
                            )
                        )
                    elif part.text and not part.thought:
                        text.append(part.text)
                        yield TextDelta(part.text)
        except ProviderError:
            raise
        except Exception as exc:  # CancelledError is a BaseException: it propagates
            raise map_error(exc) from exc

        yield Completed(
            message=Message(
                role="assistant",
                text="".join(text),
                tool_calls=tuple(calls),
                provider=PROVIDER,
                provider_data=tuple(parts),
            ),
            usage=usage,
        )

    async def generate(self, request: LLMRequest) -> LLMResponse:
        return await generate_from_stream(self, request)
