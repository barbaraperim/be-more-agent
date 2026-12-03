"""Ollama: optional local conversation through the local HTTP API (``/api/chat``).

Small quantized models (Qwen 2.5 0.5B/1.5B, Gemma 3 1B, Llama 3.2 3B) are experiments, not
validated choices. By default they get no tools (``OLLAMA_TOOLS=false``): device commands
use the deterministic command router, and the model only chats. Images are not sent.
"""

from __future__ import annotations

import base64
import json
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from app.assistant.local_models import LocalModelManager, keep_alive_value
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

PROVIDER = "ollama"

# Small models get a short version of the personality: the full one plus the context is
# ~2,600 tokens, more than the default 2,048-token window, and Ollama would silently cut
# the beginning (the instructions). Same rules, fewer words.
LOCAL_PERSONALITY = (
    (Path(__file__).resolve().parents[1] / "personality" / "bmo.local.pt-BR.md")
    .read_text(encoding="utf-8")
    .strip()
)
CONTEXT_HEADING = "\n# Contexto atual"
# Small models ramble and loop: short answers, discouraged repetition.
LOCAL_MAX_TOKENS = 160
REPEAT_PENALTY = 1.15


def local_system(system: str) -> str:
    """The compact personality plus the current context of the full system text."""
    _, sep, context = system.partition(CONTEXT_HEADING)
    return LOCAL_PERSONALITY + ("\n" + sep + context if sep else "")


NO_IMAGE_NOTE = "[uma imagem foi omitida: o modelo local não vê imagens]"


def to_ollama_messages(request: LLMRequest, *, images: bool = False) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = [{"role": "system", "content": local_system(request.system)}]
    for m in request.messages:
        if m.role == "user":
            msg: dict[str, Any] = {"role": "user", "content": m.text}
            if m.images and images:
                msg["images"] = [base64.b64encode(i.data).decode() for i in m.images]
            elif m.images:
                msg["content"] = f"{m.text}\n{NO_IMAGE_NOTE}".strip()
            out.append(msg)
        elif m.role == "assistant":
            msg = {"role": "assistant", "content": m.text}
            if m.tool_calls:
                msg["tool_calls"] = [
                    {"function": {"name": c.name, "arguments": c.arguments}} for c in m.tool_calls
                ]
            out.append(msg)
        else:
            for r in m.tool_results:
                out.append(
                    {
                        "role": "tool",
                        "tool_name": r.name,
                        "content": json.dumps({"ok": r.ok, **r.data}, ensure_ascii=False),
                    }
                )
    return out


class OllamaProvider:
    def __init__(self, manager: LocalModelManager) -> None:
        self.manager = manager

    def capabilities(self) -> ProviderCapabilities:
        opts = self.manager.options
        return ProviderCapabilities(
            name=PROVIDER,
            model=opts.model,
            configured=opts.enabled,
            tools=opts.tools,
            images=False,
            local=True,
            note=(
                "Local (Ollama). Nada sai do aparelho."
                if opts.enabled
                else "Desligado (OLLAMA_ENABLED=false)."
            ),
        )

    def payload(self, request: LLMRequest) -> dict[str, Any]:
        opts = self.manager.options
        options: dict[str, Any] = {
            "num_ctx": opts.context_size,
            "num_predict": opts.max_tokens
            or min(request.max_output_tokens or LOCAL_MAX_TOKENS, LOCAL_MAX_TOKENS),
            "repeat_penalty": REPEAT_PENALTY,
        }
        if opts.num_thread:
            options["num_thread"] = opts.num_thread
        if request.temperature is not None:
            options["temperature"] = request.temperature
        body: dict[str, Any] = {
            "model": opts.model,
            "messages": to_ollama_messages(request),
            "stream": True,
            "keep_alive": keep_alive_value(opts.keep_alive),
            "options": options,
        }
        if opts.tools and request.tools:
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
        return body

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMEvent]:
        if not self.manager.options.enabled:
            raise ProviderError("local_unavailable", "Ollama desligado (OLLAMA_ENABLED=false)")
        text: list[str] = []
        calls: list[ToolCall] = []
        usage = Usage()
        async for line in self.manager.chat_stream(self.payload(request)):
            if line.get("error"):
                raise ProviderError("unavailable", f"Ollama: {str(line['error'])[:200]}")
            message = line.get("message") or {}
            piece = message.get("content")
            if piece:
                text.append(piece)
                yield TextDelta(piece)
            for tc in message.get("tool_calls") or []:
                fn = tc.get("function") or {}
                args = fn.get("arguments")
                if isinstance(args, str):
                    try:
                        args = json.loads(args)
                    except ValueError:
                        args = {"_invalid_json": args[:200]}
                calls.append(
                    ToolCall(
                        id=f"ollama-{len(calls)}",
                        name=str(fn.get("name", "")),
                        arguments=args if isinstance(args, dict) else {},
                    )
                )
            if line.get("done"):
                eval_count = line.get("eval_count")
                eval_ns = line.get("eval_duration")
                usage = Usage(
                    input_tokens=line.get("prompt_eval_count"),
                    output_tokens=eval_count,
                    tokens_per_second=(
                        round(eval_count / eval_ns * 1e9, 1) if eval_count and eval_ns else None
                    ),
                )
        yield Completed(
            message=Message(
                role="assistant",
                text="".join(text),
                tool_calls=tuple(calls) if self.manager.options.tools else (),
                provider=PROVIDER,
            ),
            usage=usage,
        )

    async def generate(self, request: LLMRequest) -> LLMResponse:
        return await generate_from_stream(self, request)
