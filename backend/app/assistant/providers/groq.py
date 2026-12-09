"""Groq (OpenAI-compatible chat completions over HTTPS, streamed as server-sent events).

Used for ordinary conversation: fast, tool calling, text only (unless the configured model
is one of Groq's vision models). Model ids are configuration (``GROQ_MODEL``,
``GROQ_REASONING_MODEL``); see https://console.groq.com/docs/models.
"""

from __future__ import annotations

import base64
import json
import logging
import re
from collections.abc import AsyncIterator
from typing import Any

import httpx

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

PROVIDER = "groq"
# Groq's image-capable chat models (https://console.groq.com/docs/vision).
VISION_MODELS = frozenset({"qwen/qwen3.8-27b", "meta-models/muse-spark-open"})
_KEY_RE = re.compile(r"gsk_[0-9A-Za-z]{16,}")
NO_IMAGE_NOTE = "[uma imagem foi omitida: este modelo não vê imagens]"


def redact(text: str) -> str:
    return _KEY_RE.sub("[redacted]", text)[:500]


def _data_url(mime: str, data: bytes) -> str:
    return f"data:{mime};base64,{base64.b64encode(data).decode()}"


def to_openai_messages(request: LLMRequest, *, vision: bool) -> list[dict[str, Any]]:
    """The neutral conversation in OpenAI chat format (Groq, and other compatible servers)."""

    def content(text: str, images: tuple[Any, ...]) -> Any:
        if not images:
            return text
        if not vision:
            return f"{text}\n{NO_IMAGE_NOTE}".strip()
        parts: list[dict[str, Any]] = [{"type": "text", "text": text or "Imagem:"}]
        parts += [
            {"type": "image_url", "image_url": {"url": _data_url(i.mime_type, i.data)}}
            for i in images
        ]
        return parts

    out: list[dict[str, Any]] = [{"role": "system", "content": request.system}]
    for m in request.messages:
        if m.role == "user":
            out.append({"role": "user", "content": content(m.text, m.images)})
        elif m.role == "assistant":
            msg: dict[str, Any] = {"role": "assistant", "content": m.text or None}
            if m.tool_calls:
                msg["tool_calls"] = [
                    {
                        "id": c.id,
                        "type": "function",
                        "function": {
                            "name": c.name,
                            "arguments": json.dumps(c.arguments, ensure_ascii=False),
                        },
                    }
                    for c in m.tool_calls
                ]
            if msg["content"] is None and "tool_calls" not in msg:
                msg["content"] = ""
            out.append(msg)
        else:
            for r in m.tool_results:
                out.append(
                    {
                        "role": "tool",
                        "tool_call_id": r.call_id,
                        "name": r.name,
                        "content": json.dumps({"ok": r.ok, **r.data}, ensure_ascii=False),
                    }
                )
            if m.images:  # a photo a tool took goes right after the results
                out.append({"role": "user", "content": content("Foto da câmera:", m.images)})
    return out


def map_status(status: int, body: str, retry_after: str | None) -> ProviderError:
    detail = redact(f"HTTP {status}: {body}")
    wait: float | None = None
    try:
        wait = float(retry_after) if retry_after else None
    except ValueError:
        wait = None
    if status == 429:
        return ProviderError("rate_limit", detail, retry_after=wait)
    if status in (401, 403):
        return ProviderError("auth", detail)
    if status == 404:
        return ProviderError("not_found", detail)
    if status in (408, 504):
        return ProviderError("timeout", detail)
    if status in (498, 500, 502, 503) or status >= 500:
        return ProviderError("unavailable", detail, retry_after=wait)
    return ProviderError("invalid_request", detail)


class GroqProvider:
    def __init__(
        self,
        api_key: str,
        model: str,
        *,
        base_url: str = "https://api.groq.com/openai/v1",
        timeout_s: float = 20.0,
        reasoning_effort: str = "low",
        transport: httpx.AsyncBaseTransport | None = None,
        label: str = PROVIDER,
    ) -> None:
        self._key = api_key
        self._model = model
        self._base = base_url.rstrip("/")
        self._timeout = timeout_s
        self._effort = reasoning_effort
        self._transport = transport
        self._label = label

    @property
    def model(self) -> str:
        return self._model

    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            name=self._label,
            model=self._model,
            configured=True,
            images=self._model in VISION_MODELS,
            note="Nuvem (Groq). O texto da conversa vai para os servidores do Groq.",
        )

    def payload(self, request: LLMRequest) -> dict[str, Any]:
        body: dict[str, Any] = {
            "model": self._model,
            "messages": to_openai_messages(request, vision=self._model in VISION_MODELS),
            "stream": True,
            "max_completion_tokens": request.max_output_tokens,
        }
        if request.temperature is not None:
            body["temperature"] = request.temperature
        if request.tools:
            body["tools"] = [
                {
                    "type": "function",
                    "function": {
                        "name": t.name,
                        "description": t.description,
                        "parameters": t.parameters,
                    },
                }
                for t in request.tools
            ]
            body["tool_choice"] = "auto"
        if self._model.startswith("openai/gpt-oss"):
            # Reasoning stays hidden (never spoken); "low" keeps answers quick.
            body["include_reasoning"] = False
            if self._effort != "none":
                body["reasoning_effort"] = self._effort
        return body

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMEvent]:
        text: list[str] = []
        calls: dict[int, dict[str, str]] = {}
        usage = Usage()
        try:
            async with (
                httpx.AsyncClient(
                    timeout=httpx.Timeout(self._timeout, connect=min(self._timeout, 8.0)),
                    transport=self._transport,
                ) as client,
                client.stream(
                    "POST",
                    f"{self._base}/chat/completions",
                    headers={"Authorization": f"Bearer {self._key}"},
                    json=self.payload(request),
                ) as resp,
            ):
                if resp.status_code != 200:
                    body = (await resp.aread()).decode(errors="replace")[:400]
                    raise map_status(resp.status_code, body, resp.headers.get("retry-after"))
                async for line in resp.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        break
                    chunk = json.loads(data)
                    if "error" in chunk:
                        raise ProviderError("unavailable", redact(str(chunk["error"])))
                    raw = chunk.get("usage") or (chunk.get("x_groq") or {}).get("usage")
                    if raw:
                        out = raw.get("completion_tokens")
                        secs = raw.get("completion_time")
                        usage = Usage(
                            input_tokens=raw.get("prompt_tokens"),
                            output_tokens=out,
                            # Groq reports the generation time itself: the real model speed,
                            # not how fast the stream reached us.
                            tokens_per_second=round(out / secs, 1)
                            if out and isinstance(secs, int | float) and secs > 0
                            else None,
                        )
                    for choice in chunk.get("choices") or []:
                        delta = choice.get("delta") or {}
                        piece = delta.get("content")
                        if piece:
                            text.append(piece)
                            yield TextDelta(piece)
                        for tc in delta.get("tool_calls") or []:
                            slot = calls.setdefault(
                                int(tc.get("index", len(calls))),
                                {"id": "", "name": "", "arguments": ""},
                            )
                            fn = tc.get("function") or {}
                            slot["id"] = tc.get("id") or slot["id"]
                            slot["name"] += fn.get("name") or ""
                            slot["arguments"] += fn.get("arguments") or ""
        except ProviderError:
            raise
        except httpx.TimeoutException as exc:
            raise ProviderError("timeout", redact(f"{type(exc).__name__}: {exc}")) from exc
        except httpx.TransportError as exc:
            raise ProviderError("offline", redact(f"{type(exc).__name__}: {exc}")) from exc
        except (ValueError, KeyError) as exc:
            raise ProviderError("unknown", redact(f"bad stream: {exc}")) from exc

        tool_calls: list[ToolCall] = []
        for i, c in sorted(calls.items()):
            try:
                args = json.loads(c["arguments"]) if c["arguments"].strip() else {}
            except ValueError:
                args = {"_invalid_json": c["arguments"][:200]}
            if not isinstance(args, dict):
                args = {"_invalid_json": str(args)[:200]}
            tool_calls.append(ToolCall(id=c["id"] or f"groq-{i}", name=c["name"], arguments=args))
        yield Completed(
            message=Message(
                role="assistant",
                text="".join(text),
                tool_calls=tuple(tool_calls),
                provider=PROVIDER,
            ),
            usage=usage,
        )

    async def generate(self, request: LLMRequest) -> LLMResponse:
        return await generate_from_stream(self, request)
