"""End-to-end through FastAPI: health, WebSocket, dev endpoints, mock hardware."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


def make_client(**overrides: object) -> TestClient:
    # Point frontend_dist somewhere empty so tests never depend on a frontend build.
    settings = Settings(_env_file=None, frontend_dist="/nonexistent", **overrides)  # type: ignore[call-arg]
    return TestClient(create_app(settings))


@pytest.fixture
def client() -> Iterator[TestClient]:
    with make_client(env="development") as c:
        yield c


def test_health(client: TestClient) -> None:
    body = client.get("/api/health").json()
    assert body["status"] == "ok"
    assert body["protocolVersion"] == 1
    assert body["hardware"] == "mock"


def test_ws_sends_state_snapshot_on_connect(client: TestClient) -> None:
    with client.websocket_connect("/ws") as ws:
        assert ws.receive_json() == {
            "type": "state",
            "protocolVersion": 1,
            "expression": "neutral",
            "gameId": None,
        }


def test_ws_button_event_triggers_behavior(client: TestClient) -> None:
    with client.websocket_connect("/ws") as ws:
        ws.receive_json()  # snapshot
        ws.send_json({"type": "button", "button": "a", "action": "press"})
        assert ws.receive_json() == {"type": "expression", "value": "happy"}
        assert ws.receive_json()["type"] == "show_message"


def test_ws_invalid_event_returns_error_and_keeps_connection(client: TestClient) -> None:
    with client.websocket_connect("/ws") as ws:
        ws.receive_json()
        ws.send_text('{"type": "button", "button": "turbo"}')
        assert ws.receive_json()["type"] == "error"
        ws.send_text("not json")
        assert ws.receive_json()["type"] == "error"
        ws.send_json({"type": "touch", "target": "face"})
        assert ws.receive_json() == {"type": "expression", "value": "surprised"}


def test_dev_mock_event_is_broadcast_to_all_screens(client: TestClient) -> None:
    with client.websocket_connect("/ws") as ws1, client.websocket_connect("/ws") as ws2:
        ws1.receive_json()
        ws2.receive_json()
        res = client.post("/api/dev/events", json={"type": "expression", "value": "sad"})
        assert res.status_code == 200
        assert ws1.receive_json() == {"type": "expression", "value": "sad"}
        assert ws2.receive_json() == {"type": "expression", "value": "sad"}


def test_dev_mock_event_updates_snapshot_for_new_screens(client: TestClient) -> None:
    client.post("/api/dev/events", json={"type": "open_game", "gameId": "demo"})
    with client.websocket_connect("/ws") as ws:
        assert ws.receive_json()["gameId"] == "demo"


def test_dev_mock_event_rejects_invalid(client: TestClient) -> None:
    res = client.post("/api/dev/events", json={"type": "expression", "value": "angry"})
    assert res.status_code == 422


def test_mock_hardware_button_reaches_screen_and_behavior(client: TestClient) -> None:
    with client.websocket_connect("/ws") as ws:
        ws.receive_json()
        assert client.post("/api/dev/hardware/buttons/start").status_code == 200
        assert ws.receive_json() == {"type": "button", "button": "start", "action": "press"}
        assert ws.receive_json() == {"type": "open_game", "gameId": "overworld"}


def test_dev_endpoints_absent_in_production() -> None:
    with make_client(env="production") as c:
        assert c.post("/api/dev/events", json={"type": "close_game"}).status_code == 404
        assert c.post("/api/dev/hardware/buttons/a").status_code == 404
