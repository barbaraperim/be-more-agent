"""End-to-end through FastAPI: health, WebSocket, dev endpoints, mock hardware."""

import tempfile
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


def make_client(**overrides: object) -> TestClient:
    # Point frontend_dist somewhere empty so tests never depend on a frontend build.
    overrides.setdefault("llm_provider", "mock")
    overrides.setdefault("assistant_data_dir", tempfile.mkdtemp(prefix="bmo-test-"))
    overrides.setdefault("photos_dir", tempfile.mkdtemp(prefix="bmo-photos-"))
    overrides.setdefault("backup_dir", tempfile.mkdtemp(prefix="bmo-backups-"))
    settings = Settings(_env_file=None, frontend_dist="/nonexistent", **overrides)  # type: ignore[call-arg]
    return TestClient(create_app(settings))


def skip_snapshot(ws: object, mode: str = "companion") -> dict:
    """On connect the backend sends the device snapshot, the assistant state, the mode."""
    first = ws.receive_json()  # type: ignore[attr-defined]
    assert ws.receive_json() == {"type": "assistant_state", "state": "idle", "requestId": None}  # type: ignore[attr-defined]
    assert ws.receive_json() == {"type": "app_mode", "mode": mode}  # type: ignore[attr-defined]
    return first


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
        assert skip_snapshot(ws) == {
            "type": "state",
            "protocolVersion": 1,
            "expression": "neutral",
            "gameId": None,
        }


def test_ws_button_event_triggers_behavior(client: TestClient) -> None:
    with client.websocket_connect("/ws") as ws:
        skip_snapshot(ws)
        ws.send_json({"type": "button", "button": "start", "action": "press"})
        assert ws.receive_json() == {"type": "expression", "value": "sleepy"}


def test_ws_invalid_event_returns_error_and_keeps_connection(client: TestClient) -> None:
    with client.websocket_connect("/ws") as ws:
        skip_snapshot(ws)
        ws.send_text('{"type": "button", "button": "turbo"}')
        assert ws.receive_json()["type"] == "error"
        ws.send_text("not json")
        assert ws.receive_json()["type"] == "error"
        ws.send_json({"type": "touch", "target": "face"})  # valid: no error comes back
        ws.send_text("not json again")
        assert ws.receive_json()["type"] == "error"


def test_dev_mock_event_is_broadcast_to_all_screens(client: TestClient) -> None:
    with client.websocket_connect("/ws") as ws1, client.websocket_connect("/ws") as ws2:
        skip_snapshot(ws1)
        skip_snapshot(ws2)
        res = client.post("/api/dev/events", json={"type": "expression", "value": "sad"})
        assert res.status_code == 200
        assert ws1.receive_json() == {"type": "expression", "value": "sad"}
        assert ws2.receive_json() == {"type": "expression", "value": "sad"}


def test_dev_mock_event_updates_snapshot_for_new_screens(client: TestClient) -> None:
    client.post("/api/dev/events", json={"type": "open_game", "gameId": "demo"})
    with client.websocket_connect("/ws") as ws:
        assert skip_snapshot(ws, mode="game")["gameId"] == "demo"


def test_dev_mock_event_rejects_invalid(client: TestClient) -> None:
    res = client.post("/api/dev/events", json={"type": "expression", "value": "furious"})
    assert res.status_code == 422


def test_mock_hardware_button_reaches_screen_and_behavior(client: TestClient) -> None:
    with client.websocket_connect("/ws") as ws:
        skip_snapshot(ws)
        assert client.post("/api/dev/hardware/buttons/select").status_code == 200
        assert ws.receive_json() == {"type": "button", "button": "select", "action": "press"}
        assert ws.receive_json() == {"type": "open_game", "gameId": "overworld", "resume": False}


def test_dev_endpoints_absent_in_production() -> None:
    with make_client(env="production") as c:
        assert c.post("/api/dev/events", json={"type": "close_game"}).status_code == 404
        assert c.post("/api/dev/hardware/buttons/a").status_code == 404
