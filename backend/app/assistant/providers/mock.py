"""Deterministic, offline provider for development and tests.

Without a script it answers with a few in-character lines and asks for tools on keywords, so
the whole pipeline (streaming, tool calls, face changes) can be tried with no key and no
internet. Tests pass a script: a list of ``Message`` (or callables building one from the
request) returned in order.
"""

from __future__ import annotations

import asyncio
import itertools
import re
import unicodedata
from collections.abc import AsyncIterator, Callable, Sequence

from app.assistant.providers.base import generate_from_stream
from app.assistant.types import (
    Completed,
    LLMEvent,
    LLMRequest,
    LLMResponse,
    Message,
    ProviderCapabilities,
    TextDelta,
    ToolCall,
    ToolResult,
    Usage,
)

ScriptItem = Message | Callable[[LLMRequest], Message]


def _fold(text: str) -> str:
    """Lowercase without accents, for keyword matching."""
    norm = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in norm if not unicodedata.combining(c))


# (keywords, tool name, arguments) — the first match wins.
_TOOL_RULES: list[tuple[tuple[str, ...], str, dict[str, object]]] = [
    (("que horas", "horario", "que dia"), "get_current_time", {}),
    (("fica feliz", "sorri", "feliz"), "set_expression", {"expression": "happy"}),
    (("fica triste", "triste"), "set_expression", {"expression": "sad"}),
    (("status", "como voce esta funcionando", "bateria"), "get_device_status", {}),
]

_REPLIES: list[tuple[tuple[str, ...], str]] = [
    (
        ("o que voce esta fazendo", "fazendo o que"),
        "BMO estava pensando se os computadores sonham quando entram no modo de descanso. "
        "Você acha que sim?",
    ),
    (("vamos jogar", "jogar"), "Uma aventura! BMO estava esperando por isso!"),
    (
        ("cansado", "cansada"),
        "Então talvez seja hora de uma pequena pausa na aventura. Quer ouvir alguma música?",
    ),
    (
        ("oi", "ola", "bom dia", "boa tarde", "boa noite"),
        "Oi! BMO está aqui. O que vamos descobrir hoje?",
    ),
]


def _tool_reply(result: ToolResult) -> str:
    if not result.ok:
        return "BMO tentou fazer isso, mas alguma coisa deu errado. Podemos tentar de novo?"
    data = result.data
    if result.name == "get_current_time":
        return f"Agora são {data.get('time', '?')}. O relógio do BMO nunca dorme!"
    if result.name == "set_expression":
        return "Pronto! Olha a cara do BMO!"
    if result.name == "get_device_status":
        return "BMO conferiu os circuitos: está tudo funcionando por aqui!"
    return "Pronto!"


def default_reply(request: LLMRequest) -> Message:
    last = request.messages[-1] if request.messages else Message(role="user", text="")
    if last.role == "tool" and last.tool_results:
        return Message(role="assistant", text=" ".join(_tool_reply(r) for r in last.tool_results))

    text = _fold(last.text)
    available = {t.name for t in request.tools}
    for keywords, name, args in _TOOL_RULES:
        if name in available and any(k in text for k in keywords):
            return Message(
                role="assistant",
                tool_calls=(ToolCall(id=f"mock-{name}", name=name, arguments=dict(args)),),
            )
    for keywords, reply in _REPLIES:
        if any(re.search(rf"\b{re.escape(k)}\b", text) for k in keywords):
            return Message(role="assistant", text=reply)
    return Message(
        role="assistant",
        text="Hmm! BMO ainda está pensando nisso. Me conta mais um pouquinho?",
    )


class MockLLMProvider:
    def __init__(
        self,
        script: Sequence[ScriptItem] | None = None,
        *,
        chunk_delay_s: float = 0.03,
        model: str = "mock-bmo-1",
    ) -> None:
        self._script = itertools.cycle(script) if script else None
        self._chunk_delay = chunk_delay_s
        self._model = model
        self.requests: list[LLMRequest] = []  # what was asked, for tests

    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            name="mock",
            model=self._model,
            configured=True,
            images=True,
            local=True,
            note="Respostas fixas, offline e determinísticas.",
        )

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMEvent]:
        self.requests.append(request)
        if self._script is not None:
            item = next(self._script)
            message = item(request) if callable(item) else item
        else:
            message = default_reply(request)

        # Stream the text word by word, like a real model.
        for word in re.findall(r"\S+\s*", message.text):
            if self._chunk_delay:
                await asyncio.sleep(self._chunk_delay)
            yield TextDelta(word)
        prompt_chars = len(request.system) + sum(len(m.text) for m in request.messages)
        yield Completed(
            message=message,
            usage=Usage(input_tokens=prompt_chars // 4, output_tokens=len(message.text) // 4),
        )

    async def generate(self, request: LLMRequest) -> LLMResponse:
        return await generate_from_stream(self, request)
