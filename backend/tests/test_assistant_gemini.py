"""GeminiProvider against real SDK types, with a fake transport (no network, no key).

The live test at the end only runs with ``BMO_TEST_GEMINI=1`` and a real ``GEMINI_API_KEY``
(``make test-gemini``); it spends one or two requests of the free quota.
"""

import os
from collections.abc import AsyncIterator
from typing import Any

import pytest

genai_types = pytest.importorskip("google.genai.types")
from google.genai import errors  # noqa: E402

from app.assistant.providers.gemini import GeminiProvider, map_error, redact  # noqa: E402
from app.assistant.types import (  # noqa: E402
    Completed,
    LLMRequest,
    Message,
    TextDelta,
    ToolResult,
    ToolSpec,
)

pytestmark = pytest.mark.anyio


def chunk(parts: list[dict[str, Any]], usage: dict[str, int] | None = None) -> Any:
    data: dict[str, Any] = {"candidates": [{"content": {"role": "model", "parts": parts}}]}
    if usage:
        data["usage_metadata"] = usage
    return genai_types.GenerateContentResponse.model_validate(data)


class FakeModels:
    def __init__(self, chunks: list[Any] | Exception) -> None:
        self.chunks = chunks
        self.calls: list[dict[str, Any]] = []

    async def generate_content_stream(self, **kwargs: Any) -> AsyncIterator[Any]:
        self.calls.append(kwargs)
        if isinstance(self.chunks, Exception):
            raise self.chunks

        async def gen() -> AsyncIterator[Any]:
            for c in self.chunks:  # type: ignore[union-attr]
                yield c

        return gen()


def provider_with(chunks: list[Any] | Exception) -> tuple[GeminiProvider, FakeModels]:
    p = GeminiProvider("test-key", "gemini-test")
    models = FakeModels(chunks)

    class Aio:
        pass

    class Client:
        aio = Aio()

    Client.aio.models = models  # type: ignore[attr-defined]
    p._client = Client()  # type: ignore[assignment]
    return p, models


REQUEST = LLMRequest(
    system="Você é o BMO.",
    messages=[Message(role="user", text="Que horas são?")],
    tools=[ToolSpec("get_current_time", "hora", {"type": "object", "properties": {}})],
    max_output_tokens=100,
)


async def test_streams_text_and_usage() -> None:
    p, models = provider_with(
        [
            chunk([{"text": "Oi, "}]),
            chunk([{"text": "amigo!"}], {"prompt_token_count": 12, "candidates_token_count": 4}),
        ]
    )
    events = [e async for e in p.stream(REQUEST)]
    assert [e.text for e in events if isinstance(e, TextDelta)] == ["Oi, ", "amigo!"]
    done = events[-1]
    assert isinstance(done, Completed)
    assert done.message.text == "Oi, amigo!"
    assert (done.usage.input_tokens, done.usage.output_tokens) == (12, 4)

    config = models.calls[0]["config"]
    assert models.calls[0]["model"] == "gemini-test"
    assert config.system_instruction == "Você é o BMO."
    assert config.automatic_function_calling.disable is True
    assert config.tools[0].function_declarations[0].name == "get_current_time"


async def test_function_call_keeps_thought_signature_for_the_next_call() -> None:
    sig = b"signature-bytes"
    p, models = provider_with(
        [
            chunk(
                [
                    {
                        "function_call": {"name": "get_current_time", "args": {}},
                        "thought_signature": sig,
                    }
                ]
            )
        ]
    )
    done = [e async for e in p.stream(REQUEST)][-1]
    assert isinstance(done, Completed)
    [call] = done.message.tool_calls
    assert call.name == "get_current_time" and call.arguments == {}

    follow_up = [
        REQUEST.messages[0],
        done.message,
        Message(
            role="tool", tool_results=(ToolResult(call.id, call.name, True, {"time": "15:30"}),)
        ),
    ]
    contents = p.to_contents(follow_up)
    assert [c.role for c in contents] == ["user", "model", "user"]
    assert contents[1].parts[0].thought_signature == sig  # replayed unchanged
    response = contents[2].parts[0].function_response
    assert response.name == "get_current_time"
    assert response.response == {"ok": True, "time": "15:30"}


async def test_thoughts_are_not_spoken() -> None:
    p, _ = provider_with([chunk([{"text": "pensando...", "thought": True}, {"text": "Oi!"}])])
    events = [e async for e in p.stream(REQUEST)]
    assert [e.text for e in events if isinstance(e, TextDelta)] == ["Oi!"]


async def test_images_are_sent_inline() -> None:
    from app.assistant.types import ImageAttachment

    p, _ = provider_with([])
    contents = p.to_contents(
        [
            Message(
                role="user",
                text="o que é isso?",
                images=(ImageAttachment("image/jpeg", b"\xff\xd8"),),
            )
        ]
    )
    assert contents[0].parts[1].inline_data.mime_type == "image/jpeg"


@pytest.mark.parametrize(
    ("code", "message", "kind"),
    [
        (429, "Resource exhausted", "rate_limit"),
        (400, "API key not valid. Please pass a valid API key.", "auth"),
        (403, "Permission denied", "auth"),
        (404, "models/x is not found", "not_found"),
        (503, "Unavailable", "unavailable"),
        (400, "Bad request", "invalid_request"),
    ],
)
async def test_api_errors_are_normalized(code: int, message: str, kind: str) -> None:
    exc = errors.APIError(code, {"error": {"code": code, "message": message}})
    assert map_error(exc).kind == kind
    p, _ = provider_with(exc)
    with pytest.raises(Exception) as info:
        [e async for e in p.stream(REQUEST)]
    assert getattr(info.value, "kind", None) == kind


def test_network_errors_mean_offline() -> None:
    import httpx

    assert map_error(httpx.ConnectError("no route")).kind == "offline"
    assert map_error(httpx.ReadTimeout("slow")).kind == "timeout"


def test_keys_are_redacted_from_details() -> None:
    assert "AIza" not in redact("bad key AIzaSyA1234567890abcdefghijklmnop in url")
    assert "AQ." not in redact("bad key AQ.Zz0FAKExxxxxxxxxxxxxxxxxxxxxxxx-yy in header")


@pytest.mark.skipif(
    os.environ.get("BMO_TEST_GEMINI") != "1" or not os.environ.get("GEMINI_API_KEY"),
    reason="live Gemini test: set BMO_TEST_GEMINI=1 and GEMINI_API_KEY (make test-gemini)",
)
async def test_live_gemini_answers_in_portuguese_and_calls_a_tool() -> None:
    p = GeminiProvider(
        os.environ["GEMINI_API_KEY"], os.environ.get("BMO_GEMINI_MODEL", "gemini-3.5-flash-lite")
    )
    response = await p.generate(REQUEST)
    assert response.message.tool_calls, "expected a get_current_time call"
    call = response.message.tool_calls[0]
    follow = LLMRequest(
        system=REQUEST.system,
        messages=[
            REQUEST.messages[0],
            response.message,
            Message(
                role="tool", tool_results=(ToolResult(call.id, call.name, True, {"time": "15:30"}),)
            ),
        ],
        tools=REQUEST.tools,
    )
    final = await p.generate(follow)
    assert "15" in final.message.text


async def test_a_photo_taken_by_a_tool_goes_with_the_results() -> None:
    from app.assistant.types import ImageAttachment

    p, _ = provider_with([])
    contents = p.to_contents(
        [
            Message(
                role="tool",
                tool_results=(ToolResult("c1", "capture_image", True, {"width": 4}),),
                images=(ImageAttachment("image/jpeg", b"\xff\xd8\xff"),),
            )
        ]
    )
    assert contents[0].role == "user"
    assert contents[0].parts[0].function_response.name == "capture_image"
    assert contents[0].parts[1].inline_data.mime_type == "image/jpeg"


async def test_tool_calls_from_another_provider_are_replayed_as_text() -> None:
    """Groq asked for the photo; Gemini looks at it. Groq's call has no Gemini thought
    signature, so it goes back as text, never as a function-call part."""
    from app.assistant.types import ImageAttachment, ToolCall

    p, _ = provider_with([])
    contents = p.to_contents(
        [
            Message(role="user", text="o que é isso?"),
            Message(
                role="assistant",
                tool_calls=(ToolCall("call_1", "capture_image", {}),),
                provider="groq",
            ),
            Message(
                role="tool",
                tool_results=(ToolResult("call_1", "capture_image", True, {"width": 4}),),
                images=(ImageAttachment("image/jpeg", b"\xff\xd8\xff"),),
            ),
        ]
    )
    model_turn, results = contents[1], contents[2]
    assert model_turn.parts[0].function_call is None
    assert "capture_image" in model_turn.parts[0].text
    assert results.parts[0].function_response is None
    assert "já feito" in results.parts[0].text
    assert results.parts[1].inline_data.mime_type == "image/jpeg"
