"""The assistant through FastAPI: REST to start/cancel, events over /ws (mock provider)."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.api.ws import origin_allowed
from tests.test_api import make_client, skip_snapshot


@pytest.fixture
def client() -> Any:
    with make_client(env="development", ai_min_interval_ms=0) as c:
        c.app.state.runtime.assistant.provider.inner._chunk_delay = 0  # type: ignore[attr-defined]
        yield c


def receive_until(ws: Any, type_: str, limit: int = 200) -> list[dict[str, Any]]:
    seen = []
    for _ in range(limit):
        event = ws.receive_json()
        seen.append(event)
        if event["type"] == type_:
            return seen
    raise AssertionError(f"no {type_} in {[e['type'] for e in seen]}")


def test_message_streams_over_the_websocket(client: TestClient) -> None:
    with client.websocket_connect("/ws") as ws:
        skip_snapshot(ws)
        res = client.post("/api/assistant/message", json={"text": "BMO, vamos jogar?"})
        assert res.status_code == 202
        rid = res.json()["requestId"]
        events = receive_until(ws, "assistant_response_completed")
        assert events[0] == {
            "type": "assistant_user_message",
            "requestId": rid,
            "text": "BMO, vamos jogar?",
            "source": "text",
        }
        assert {"type": "assistant_state", "state": "thinking", "requestId": rid} in events
        assert events[-1]["text"] == "Uma aventura! BMO estava esperando por isso!"

        ws.send_json({"type": "speech", "requestId": rid, "status": "completed"})
        assert ws.receive_json() == {"type": "assistant_state", "state": "idle", "requestId": None}

    status = client.get("/api/assistant/status").json()
    assert status["state"] == "idle"
    assert status["provider"]["name"] == "mock"
    assert status["usage"]["today"]["requests"] == 1
    assert status["history"][0]["user"] == "BMO, vamos jogar?"
    assert {t["name"] for t in status["tools"]} == {
        "get_current_time",
        "set_expression",
        "get_device_status",
    }


def test_tool_events_reach_the_screen(client: TestClient) -> None:
    with client.websocket_connect("/ws") as ws:
        skip_snapshot(ws)
        client.post("/api/assistant/message", json={"text": "fica feliz"})
        events = receive_until(ws, "assistant_response_completed")
        types = [e["type"] for e in events]
        assert types.index("assistant_tool_requested") < types.index("expression")
        assert types.index("expression") < types.index("assistant_tool_completed")
        assert {"type": "expression", "value": "happy"} in events


def test_listening_from_the_screen(client: TestClient) -> None:
    with client.websocket_connect("/ws") as ws:
        skip_snapshot(ws)
        ws.send_json({"type": "assistant_listening", "active": True})
        assert ws.receive_json()["state"] == "listening"
        ws.send_json({"type": "assistant_listening", "active": False})
        assert ws.receive_json()["state"] == "idle"


def test_cancel_and_clear(client: TestClient) -> None:
    assert client.post("/api/assistant/cancel").json() == {"cancelled": False}
    assert client.post("/api/assistant/conversation/clear").json() == {"cleared": True}


def test_message_validation(client: TestClient) -> None:
    assert client.post("/api/assistant/message", json={"text": ""}).status_code == 422
    assert client.post("/api/assistant/message", json={"text": "   "}).status_code == 422
    assert client.post("/api/assistant/message", json={"text": "x" * 1001}).status_code == 422
    assert client.post("/api/assistant/message", json={"text": "oi", "x": 1}).status_code == 422


def test_simulation_toggles_reach_device_and_provider(client: TestClient) -> None:
    res = client.patch(
        "/api/dev/assistant/simulation", json={"internetLoss": True, "lowBattery": True}
    )
    assert res.json()["internetLoss"] is True
    status = client.get("/api/device/status").json()
    assert status["connectivity"] == "offline"
    assert status["battery"] == {"available": True, "percent": 8, "simulated": True}
    assert client.get("/api/device/capabilities").json()["internet"] is False

    with client.websocket_connect("/ws") as ws:
        skip_snapshot(ws)
        client.post("/api/assistant/message", json={"text": "oi"})
        events = receive_until(ws, "assistant_response_completed")
        error = next(e for e in events if e["type"] == "assistant_error")
        assert error["kind"] == "offline" and error["detail"].startswith("simulated")
    assert client.patch("/api/dev/assistant/simulation", json={"bogus": True}).status_code == 422


def test_battery_is_unavailable_unless_known(client: TestClient) -> None:
    assert client.get("/api/device/status").json()["battery"] == {"available": False}


def test_providers_endpoint(client: TestClient) -> None:
    body = client.get("/api/assistant/providers").json()
    assert body["active"]["name"] == "mock"
    assert body["allowPaidUsage"] is False


def test_missing_gemini_key_still_starts() -> None:
    with make_client(env="development", llm_provider="gemini", gemini_api_key=None) as c:
        provider = c.get("/api/assistant/providers").json()["active"]
        assert provider["name"] == "gemini" and provider["configured"] is False
        assert "GEMINI_API_KEY" in provider["note"]


def test_dev_simulation_absent_in_production() -> None:
    with make_client(env="production") as c:
        assert c.get("/api/dev/assistant/simulation").status_code == 404
        assert c.get("/api/assistant/status").json()["simulation"] is None


def test_websocket_refuses_foreign_origins(client: TestClient) -> None:
    with (
        pytest.raises(WebSocketDisconnect),
        client.websocket_connect("/ws", headers={"origin": "https://evil.example"}) as ws,
    ):
        ws.receive_json()
    with client.websocket_connect("/ws", headers={"origin": "http://localhost:5173"}) as ws:
        skip_snapshot(ws)


@pytest.mark.parametrize(
    ("origin", "host", "ok"),
    [
        (None, "x", True),
        ("http://localhost:5173", "127.0.0.1:8000", True),
        ("http://127.0.0.1:8000", "127.0.0.1:8000", True),
        ("http://bmo.local:8000", "bmo.local:8000", True),
        ("https://evil.example", "127.0.0.1:8000", False),
        ("http://localhost.evil.example", "127.0.0.1:8000", False),
    ],
)
def test_origin_rules(origin: str | None, host: str, ok: bool) -> None:
    assert origin_allowed(origin, host) is ok
