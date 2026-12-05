"""Milestone 4: one photo on request (camera broker, capture_image tool, frame upload API)."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest
from pydantic import BaseModel

from app.assistant.camera import CameraBroker, CameraError
from app.assistant.orchestrator import ToolServices
from app.assistant.providers.mock import MockLLMProvider
from app.assistant.types import Message, ToolCall
from app.protocol import CameraCaptureEndedEvent, CameraCaptureEvent
from tests.assistant_helpers import make_orchestrator, run_to_completion
from tests.test_api import make_client, skip_snapshot

pytestmark = pytest.mark.anyio

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
SAD_LINE = "BMO está sem conseguir enxergar agora. Você pode verificar se a câmera está conectada?"


class Screen:
    """A fake screen: answers ``camera_capture`` with a frame, an error, or nothing."""

    def __init__(self, answer: str = "frame") -> None:
        self.answer = answer
        self.events: list[BaseModel] = []
        self.broker: CameraBroker | None = None

    async def __call__(self, event: BaseModel) -> None:
        self.events.append(event)
        if isinstance(event, CameraCaptureEvent) and self.broker is not None:
            broker, cid = self.broker, event.capture_id
            loop = asyncio.get_running_loop()
            if self.answer == "frame":
                loop.call_soon(broker.deliver, cid, JPEG, 640, 480)
            elif self.answer != "silent":
                loop.call_soon(broker.fail, cid, self.answer)


def make_broker(screen: Screen, **kw: Any) -> CameraBroker:
    broker = CameraBroker(screen, screens=kw.pop("screens", lambda: 1), **kw)
    screen.broker = broker
    return broker


# --- broker ------------------------------------------------------------------------------


async def test_broker_round_trip_closes_the_camera() -> None:
    screen = Screen()
    broker = make_broker(screen, max_size=512, countdown_ms=1500)
    frame = await broker.capture()
    assert (frame.width, frame.height, frame.image.mime_type) == (640, 480, "image/jpeg")
    ask, end = screen.events
    assert isinstance(ask, CameraCaptureEvent) and ask.max_size == 512 and ask.countdown_ms == 1500
    assert isinstance(end, CameraCaptureEndedEvent) and end.reason == "done"
    assert end.capture_id == ask.capture_id
    assert broker.pending == frozenset()


@pytest.mark.parametrize(
    ("kw", "answer", "code"),
    [
        ({"available": lambda: False}, "frame", "missing"),
        ({"screens": lambda: 0}, "frame", "no_screen"),
        ({}, "denied", "denied"),
        ({"timeout_s": 0.05}, "silent", "timeout"),
    ],
)
async def test_broker_failures(kw: dict[str, Any], answer: str, code: str) -> None:
    screen = Screen(answer)
    broker = make_broker(screen, **kw)
    with pytest.raises(CameraError) as err:
        await broker.capture()
    assert err.value.code == code
    if code in ("denied", "timeout"):  # the camera was asked for, so it is told to close
        assert isinstance(screen.events[-1], CameraCaptureEndedEvent)
    else:
        assert screen.events == []


async def test_broker_one_capture_at_a_time_and_cancel() -> None:
    screen = Screen("silent")
    broker = make_broker(screen)
    task = asyncio.create_task(broker.capture())
    await asyncio.sleep(0.01)
    with pytest.raises(CameraError) as err:
        await broker.capture()
    assert err.value.code == "busy"
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    end = screen.events[-1]
    assert isinstance(end, CameraCaptureEndedEvent) and end.reason == "cancelled"
    assert broker.pending == frozenset()


async def test_broker_rejects_what_is_not_a_photo() -> None:
    screen = Screen("silent")
    broker = make_broker(screen)
    task = asyncio.create_task(broker.capture())
    await asyncio.sleep(0.01)
    (cid,) = broker.pending
    with pytest.raises(ValueError):
        broker.deliver(cid, b"<html>", 10, 10)
    with pytest.raises(ValueError):
        broker.deliver(cid, JPEG, 0, 10)
    with pytest.raises(KeyError):
        broker.deliver("abc", JPEG, 10, 10)
    broker.deliver(cid, JPEG, 10, 10)
    assert (await task).width == 10


# --- the tool, through the orchestrator ----------------------------------------------------


def camera_orchestrator(provider: Any, answer: str = "frame", **kw: Any) -> Any:
    screen = Screen(answer)
    orch, rec, device = make_orchestrator(provider, **kw)
    broker = make_broker(screen)
    orch.services = ToolServices(camera=broker)
    device.extra_caps = {"camera"}
    return orch, rec, screen


async def test_what_is_this_takes_one_photo_and_sends_it_once() -> None:
    provider = MockLLMProvider(chunk_delay_s=0)
    orch, rec, screen = camera_orchestrator(provider)
    await orch.submit_text("BMO, o que é isso?")
    await run_to_completion(orch)

    assert [type(e).__name__ for e in screen.events] == [
        "CameraCaptureEvent",
        "CameraCaptureEndedEvent",
    ]
    done = rec.of("assistant_tool_completed")[0]
    assert done.name == "capture_image" and done.result["width"] == 640
    # The photo went to the model with the tool result...
    tool_msg = provider.requests[1].messages[-1]
    assert tool_msg.role == "tool" and tool_msg.images[0].data == JPEG
    # ...and the mock says honestly that it cannot see.
    reply = rec.of("assistant_response_completed")[0].text
    assert "640 por 480" in reply and "não consegue ver" in reply
    # Not kept: the next question carries no image at all.
    await orch.submit_text("e que horas são?")
    await run_to_completion(orch)
    assert all(not m.images for m in provider.requests[-1].messages)


async def test_camera_failure_is_explained_naturally() -> None:
    orch, rec, _ = camera_orchestrator(MockLLMProvider(chunk_delay_s=0), answer="missing")
    await orch.submit_text("o que você está vendo?")
    await run_to_completion(orch)
    failed = rec.of("assistant_tool_failed")[0]
    assert failed.result["error"] == "camera_unavailable"
    assert failed.result["reason"] == "missing"
    assert rec.of("assistant_response_completed")[0].text == SAD_LINE


async def test_the_model_cannot_take_a_photo_nobody_asked_for() -> None:
    provider = MockLLMProvider(
        [
            Message(role="assistant", tool_calls=(ToolCall("c1", "capture_image", {}),)),
            "Tudo bem!",
        ],
        chunk_delay_s=0,
    )
    orch, rec, screen = camera_orchestrator(provider)
    await orch.submit_text("me conta uma piada")
    await run_to_completion(orch)
    assert rec.of("assistant_tool_failed")[0].result["error"] == "not_requested"
    assert screen.events == []


async def test_no_camera_capability_no_tool() -> None:
    provider = MockLLMProvider(chunk_delay_s=0)
    orch, _, screen = camera_orchestrator(provider)
    orch.device.extra_caps = set()  # type: ignore[attr-defined]
    await orch.submit_text("o que é isso?")
    await run_to_completion(orch)
    assert "capture_image" not in {t.name for t in provider.requests[0].tools}
    assert screen.events == []


async def test_interrupting_closes_the_camera() -> None:
    orch, rec, screen = camera_orchestrator(MockLLMProvider(chunk_delay_s=0), answer="silent")
    await orch.submit_text("o que é isso?")
    for _ in range(50):
        if screen.events:
            break
        await asyncio.sleep(0.01)
    await orch.cancel()
    await asyncio.sleep(0.05)
    end = screen.events[-1]
    assert isinstance(end, CameraCaptureEndedEvent) and end.reason == "cancelled"
    assert rec.of("assistant_response_cancelled")


# --- API ----------------------------------------------------------------------------------


def test_frame_upload_over_http() -> None:
    with make_client(env="development") as client, client.websocket_connect("/ws") as ws:
        skip_snapshot(ws)
        assert client.post("/api/camera/frames/abc?width=1&height=1").status_code == 404
        res = client.post("/api/assistant/message", json={"text": "BMO, o que é isso?"})
        assert res.status_code == 202
        while (event := ws.receive_json())["type"] != "camera_capture":
            pass
        cid = event["captureId"]
        assert event["maxSize"] == 768
        url = f"/api/camera/frames/{cid}?width=640&height=480"
        bad = client.post(url, content=b"x", headers={"content-type": "text/plain"})
        assert bad.status_code == 415
        ok = client.post(url, content=JPEG, headers={"content-type": "image/jpeg"})
        assert ok.status_code == 204
        seen = []
        while (event := ws.receive_json())["type"] != "assistant_response_completed":
            seen.append(event["type"])
        assert "camera_capture_ended" in seen
        assert "640 por 480" in event["text"]


def test_screen_reports_a_refused_camera() -> None:
    with make_client(env="development") as client, client.websocket_connect("/ws") as ws:
        skip_snapshot(ws)
        client.post("/api/assistant/message", json={"text": "o que é isso?"})
        while (event := ws.receive_json())["type"] != "camera_capture":
            pass
        res = client.post(
            f"/api/camera/frames/{event['captureId']}/error", json={"reason": "denied"}
        )
        assert res.status_code == 204
        while (event := ws.receive_json())["type"] != "assistant_response_completed":
            pass
        assert event["text"] == SAD_LINE
