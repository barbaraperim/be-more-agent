"""Flow 23 of the stabilisation spec: BMO with no internet at all.

What must keep working with the network gone: simple questions answered locally (time,
the adventure), resting and waking, backups and restores, the game's saves, diagnostics.
What needs the internet says so in BMO's words instead of hanging. Everything goes through
the app's own HTTP and WebSocket endpoints, like the screen.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from tests.test_api import make_client, skip_snapshot

LOCAL = {"X-BMO-Local": "1"}


def ask(client: Any, ws: Any, text: str) -> dict[str, Any]:
    """BMO's answer: ``{"text", "routes", "error"}``."""
    assert client.post("/api/assistant/message", json={"text": text}).status_code == 202
    routes: list[str] = []
    error = False
    for _ in range(80):
        event = ws.receive_json()
        if event["type"] == "assistant_route":
            routes.append(event["provider"])
        if event["type"] == "assistant_error":
            error = True  # BMO's line follows, as the answer
        if event["type"] == "assistant_response_completed":
            rid = event["requestId"]
            # What the screen reports when it finished saying it.
            ws.send_json({"type": "speech", "requestId": rid, "status": "completed"})
            return {"text": event["text"], "routes": routes, "error": error or event["fallback"]}
    raise AssertionError("no answer")


def test_everything_local_works_without_internet(tmp_path: Path) -> None:
    with make_client(
        env="development",
        llm_provider="groq",  # a cloud model, unreachable
        save_dir=tmp_path / "game",
        assistant_data_dir=tmp_path / "assistant",
        backup_dir=tmp_path / "backups",
        backlight_dir=tmp_path / "nothing",
    ) as client:
        rt = client.app.state.runtime  # type: ignore[attr-defined]
        rt.simulation.internet_loss = True

        # The game saves.
        save = {"version": 1, "meta": {"saveId": "s1", "revision": 1, "savedAt": "x"}}
        res = client.put("/api/game/saves/main", json={"save": save, "force": True})
        assert res.status_code == 200, res.text

        with client.websocket_connect("/ws") as ws:
            skip_snapshot(ws)
            # Simple questions: answered on the device, no model.
            out = ask(client, ws, "que horas são?")
            assert not out["error"] and set(out["routes"]) == {"commands"}
            out = ask(client, ws, "quais gatos a gente já encontrou?")
            assert not out["error"] and set(out["routes"]) == {"commands"}
            # Something that needs a model: an honest line, not a hang.
            out = ask(client, ws, "me conta uma história sobre dragões")
            assert out["error"] and out["text"]

        # Resting and waking (the first button only wakes).
        assert client.post("/api/rest/start", headers=LOCAL).json() == {"ok": True}
        assert client.get("/api/rest", headers=LOCAL).json()["resting"] is True
        client.post("/api/dev/hardware/buttons/right")
        assert client.get("/api/rest", headers=LOCAL).json()["resting"] is False
        assert rt.controller.mode == "companion"

        # Backups and restores.
        made = client.post("/api/data/backup", json={"destination": "internal"}, headers=LOCAL)
        assert made.json()["ok"]
        backup = client.get("/api/data/storage", headers=LOCAL).json()["backupList"][0]["id"]
        prep = client.post("/api/data/restore/prepare", json={"backup": backup}, headers=LOCAL)
        done = client.post(
            "/api/data/restore/confirm", json={"token": prep.json()["token"]}, headers=LOCAL
        )
        assert done.json()["ok"]
        restored = json.loads((tmp_path / "game" / "slots" / "main" / "save.json").read_text())
        assert restored["meta"]["saveId"] == "s1"

        # Diagnostics.
        checks = client.get("/api/device/diagnostics").json()["checks"]
        assert {c["id"] for c in checks} >= {"saves", "backups", "rest"}
