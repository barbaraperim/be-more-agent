"""Milestone 3: memory, game and sleep tools, application modes."""

from __future__ import annotations

from typing import Any

import pytest
from pydantic import BaseModel

from app.assistant.db import open_db
from app.assistant.memory import MAX_MEMORIES, MemoryFull, MemoryStore
from app.assistant.orchestrator import ToolServices
from app.assistant.providers.mock import MockLLMProvider
from app.assistant.tools import ToolContext, ToolRegistry, default_tools
from app.device.controller import DeviceController, app_mode
from app.protocol import ButtonInputEvent, TouchEvent
from tests.assistant_helpers import FIXED_NOW, finish_speech, make_orchestrator, run_to_completion
from tests.test_api import make_client, skip_snapshot

pytestmark = pytest.mark.anyio


# --- memory ------------------------------------------------------------------------------


def test_memory_add_search_update_delete() -> None:
    store = MemoryStore(open_db(":memory:"))
    jazz = store.add("Gosta de jazz e de música calma", "musica")
    store.add("Prefere ser chamado de Lu", "nome")
    store.add("O jogo favorito é Zelda", "jogos")
    # Accents and case do not matter; FTS syntax from the user is neutralized.
    assert [m["id"] for m in store.search("MÚSICA")] == [jazz["id"]]
    assert store.search('jazz" OR 1=1 --')[0]["id"] == jazz["id"]
    assert store.search("??") == []
    # Saying the same thing twice does not duplicate it.
    assert store.add("gosta de jazz e de música calma", "musica")["id"] == jazz["id"]
    assert store.count() == 3

    updated = store.update(jazz["id"], content="Gosta de bossa nova")
    assert updated and updated["content"] == "Gosta de bossa nova"
    assert store.search("jazz") == []
    assert store.search("bossa")[0]["id"] == jazz["id"]

    # Context: the preferred name always, plus what relates to the message.
    assert store.for_context("qual é o meu jogo favorito?") == [
        "Prefere ser chamado de Lu",
        "O jogo favorito é Zelda",
    ]
    assert store.delete(jazz["id"]) and not store.delete(jazz["id"])
    assert store.clear() == 2 and store.count() == 0


def test_memory_validation_and_limit() -> None:
    store = MemoryStore(open_db(":memory:"))
    with pytest.raises(ValueError):
        store.add("   ")
    with pytest.raises(ValueError):
        store.add("x", "senha")
    assert len(store.add("a" * 1000)["content"]) == 300
    for i in range(MAX_MEMORIES - 1):
        store.add(f"fato {i}")
    with pytest.raises(MemoryFull):
        store.add("um a mais")


def test_memory_persists_across_connections(tmp_path: Any) -> None:
    MemoryStore(open_db(tmp_path / "a.db")).add("Gosta de gatos", "preferencia")
    assert MemoryStore(open_db(tmp_path / "a.db")).list()[0]["content"] == "Gosta de gatos"


def test_old_database_drops_the_removed_alarms_table(tmp_path: Any) -> None:
    import sqlite3

    path = tmp_path / "assistant.db"
    old = sqlite3.connect(path)
    old.executescript(
        "CREATE TABLE memories (id TEXT PRIMARY KEY, content TEXT NOT NULL, category TEXT NOT "
        "NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, source TEXT NOT NULL, "
        "user_approved INTEGER NOT NULL DEFAULT 1);"
        "CREATE VIRTUAL TABLE memories_fts USING fts5(content, category, id UNINDEXED);"
        "CREATE TABLE alarms (id TEXT PRIMARY KEY);"
        "CREATE INDEX alarms_status ON alarms(id);"
        "PRAGMA user_version=1;"
    )
    old.close()
    conn = open_db(path)
    tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    assert "alarms" not in tables and "memories" in tables
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 2


# --- tools ----------------------------------------------------------------------------------


class FakeGame:
    def __init__(self, has_save: bool = True) -> None:
        self.opened: list[bool] = []
        self.has_save = has_save
        self.is_open = False

    def status(self) -> dict[str, Any]:
        return {"open": self.is_open, "hasSave": self.has_save, "lastSavedAt": None}

    async def open(self, resume: bool) -> None:
        self.opened.append(resume)


def ctx(user_text: str, **kw: Any) -> ToolContext:
    async def noop(_: str) -> None:
        return None

    return ToolContext(
        set_expression=noop,
        device_status=dict,
        timezone="America/Sao_Paulo",
        now=lambda: FIXED_NOW,
        user_text=user_text,
        **kw,
    )


CAPS = {"memory", "game"}


async def test_memory_tools_need_an_explicit_request() -> None:
    reg = ToolRegistry(default_tools())
    store = MemoryStore(open_db(":memory:"))
    args = {"content": "Gosta de jazz", "category": "musica"}

    # The model decided on its own: refused, nothing stored.
    out = await reg.execute(
        "remember_information", args, ctx("eu gosto de jazz", memory=store), capabilities=CAPS
    )
    assert not out.ok and out.data["error"] == "not_requested" and store.count() == 0
    out = await reg.execute(
        "remember_information", args, ctx("não lembra disso", memory=store), capabilities=CAPS
    )
    assert not out.ok

    out = await reg.execute(
        "remember_information",
        args,
        ctx("BMO, lembra que eu gosto de jazz", memory=store),
        capabilities=CAPS,
    )
    assert out.ok and store.count() == 1

    # Forget: never guesses between several.
    store.add("Gosta de jazz ao vivo", "musica")
    out = await reg.execute(
        "forget_information",
        {"query": "jazz"},
        ctx("esquece o jazz", memory=store),
        capabilities=CAPS,
    )
    assert out.data["error"] == "ambiguous" and len(out.data["candidates"]) == 2
    target = out.data["candidates"][0]["id"]
    out = await reg.execute(
        "forget_information",
        {"query": "jazz"},
        ctx("o que você sabe?", memory=store),
        capabilities=CAPS,
    )
    assert out.data["error"] == "not_requested"
    out = await reg.execute(
        "forget_information",
        {"memory_id": target},
        ctx("apaga esse", memory=store),
        capabilities=CAPS,
    )
    assert out.ok and store.count() == 1


async def test_memory_tools_are_hidden_without_memory() -> None:
    reg = ToolRegistry(default_tools())
    names = {t.name for t in reg.available({"game"})}
    assert "remember_information" not in names and "open_game" in names
    out = await reg.execute("search_memory", {}, ctx("oi"), capabilities={"game"})
    assert out.status == "unavailable"


async def test_game_tools_act_after_speech() -> None:
    reg = ToolRegistry(default_tools())
    game = FakeGame(has_save=False)
    later: list[Any] = []
    c = ctx("", game=game, after_speech=later.append)
    out = await reg.execute("resume_game", {}, c, capabilities=CAPS)
    assert out.data["error"] == "no_save" and later == []
    out = await reg.execute("open_game", {}, c, capabilities=CAPS)
    assert out.ok and out.data["when"] == "after_this_answer" and game.opened == []
    await later[0]()
    assert game.opened == [False]
    game.is_open = True
    out = await reg.execute("open_game", {}, c, capabilities=CAPS)
    assert out.data["error"] == "already_open"


# --- through the orchestrator ------------------------------------------------------------


def services(game: FakeGame | None = None) -> tuple[ToolServices, MemoryStore]:
    store = MemoryStore(open_db(":memory:"))
    return ToolServices(memory=store, game=game or FakeGame()), store


async def test_open_game_waits_for_speech_and_is_dropped_on_interrupt() -> None:
    game = FakeGame()
    svc, _ = services(game)
    orch, rec, device = make_orchestrator(MockLLMProvider(chunk_delay_s=0), services=svc)
    device.extra_caps = {"game"}

    rid = await orch.submit_text("BMO, continua o jogo")
    await run_to_completion(orch)
    assert game.opened == []  # BMO is still saying it
    await finish_speech(orch, rid)
    assert game.opened == [True]

    rid = await orch.submit_text("abre o jogo")
    await run_to_completion(orch)
    await orch.cancel()  # B while BMO talks: nothing opens
    await orch.speech_event(rid, "completed")
    assert game.opened == [True]
    assert rec.of("assistant_tool_completed")[-1].name == "open_game"


async def test_open_game_is_dropped_when_the_screen_stops_bmo_to_listen() -> None:
    """A, the triangle or "Hey BMO" while BMO announces it: the screen stops the speech (speech
    "cancelled") and only then says push_to_talk start. BMO never acts on what it did not
    finish saying (docs/assistant.md §5.8). A broken voice (speech "failed") still acts: the
    screen showed the answer as text."""
    game = FakeGame()
    svc, _ = services(game)
    orch, _, device = make_orchestrator(MockLLMProvider(chunk_delay_s=0), services=svc)
    device.extra_caps = {"game"}

    rid = await orch.submit_text("abre o jogo")
    await run_to_completion(orch)
    await orch.speech_event(rid, "cancelled")  # in the screen's order
    await orch.push_to_talk("start")
    assert game.opened == [] and orch.state == "listening"

    await orch.push_to_talk("cancel")
    rid = await orch.submit_text("abre o jogo")
    await run_to_completion(orch)
    await orch.speech_event(rid, "failed")
    assert game.opened == [False]


async def test_sleep_tool_and_waking() -> None:
    svc, _ = services()
    orch, rec, _ = make_orchestrator(MockLLMProvider(chunk_delay_s=0), services=svc)
    rid = await orch.submit_text("BMO, vai dormir")
    await finish_speech(orch, rid)
    assert orch.state == "sleeping"
    assert await orch.wake() and orch.state == "idle"
    assert not await orch.wake()
    # Push-to-talk wakes it up straight into listening.
    await orch.sleep()
    await orch.push_to_talk("start")
    assert orch.state == "listening"
    assert "sleeping" in rec.states()


async def test_remember_and_use_memory_in_context() -> None:
    svc, store = services()
    provider = MockLLMProvider(chunk_delay_s=0)
    orch, rec, device = make_orchestrator(provider, services=svc)
    device.extra_caps = {"memory"}
    rid = await orch.submit_text("BMO, lembra que eu gosto de jazz")
    await finish_speech(orch, rid)
    assert [m["content"] for m in store.list()] == ["eu gosto de jazz"]
    assert rec.of("memory_changed")[0].action == "created"

    rid = await orch.submit_text("toca um jazz pra mim?")
    await finish_speech(orch, rid)
    system = provider.requests[-1].system
    assert "pediu para o BMO lembrar" in system and "- eu gosto de jazz" in system

    rid = await orch.submit_text("o que você lembra sobre mim?")
    await finish_speech(orch, rid)
    assert "eu gosto de jazz" in rec.of("assistant_response_completed")[-1].text


# --- modes and the controller ---------------------------------------------------------------


def test_app_mode_priority() -> None:
    assert app_mode(game_open=True, sleeping=True, shutting_down=True) == "shutdown"
    assert app_mode(game_open=True, sleeping=True) == "game"
    assert app_mode(game_open=False, sleeping=True, overlay="music") == "sleep"
    assert app_mode(game_open=False, sleeping=False, overlay="music") == "music"
    assert app_mode(game_open=False, sleeping=False) == "companion"


async def test_buttons_and_touch_wake_bmo() -> None:
    sent: list[BaseModel] = []

    async def emit(e: BaseModel) -> None:
        sent.append(e)

    orch, _, _ = make_orchestrator(MockLLMProvider(chunk_delay_s=0), services=ToolServices())
    controller = DeviceController(emit)
    controller.assistant = orch

    await orch.sleep()
    await controller.sync_mode()
    assert controller.mode == "sleep"
    await controller.handle_client_event(ButtonInputEvent(button="select", action="press"))
    assert orch.state == "idle"
    await controller.sync_mode()
    await orch.sleep()
    await controller.sync_mode()
    await controller.handle_client_event(TouchEvent(target="face"))
    assert orch.state == "idle" and controller.state.expression == "neutral"
    modes = [e.mode for e in sent if e.type == "app_mode"]  # type: ignore[attr-defined]
    assert modes == ["sleep", "companion", "sleep"]


# --- REST ------------------------------------------------------------------------------------


def test_memory_api() -> None:
    with make_client(env="development") as client, client.websocket_connect("/ws") as ws:
        skip_snapshot(ws)
        res = client.post("/api/memory", json={"content": "Gosta de gatos", "category": "outro"})
        assert res.status_code == 201
        mid = res.json()["id"]
        assert ws.receive_json() == {
            "type": "memory_changed",
            "action": "created",
            "memoryId": mid,
        }
        assert client.get("/api/memory", params={"q": "gato"}).json()["total"] == 1
        res = client.patch(f"/api/memory/{mid}", json={"category": "preferencia"})
        assert res.json()["category"] == "preferencia"
        assert client.patch("/api/memory/nope", json={"content": "x"}).status_code == 404
        assert (
            client.post("/api/memory", json={"content": "x", "category": "senha"}).status_code
            == 422
        )
        assert client.delete(f"/api/memory/{mid}").json() == {"deleted": True}
        assert client.delete("/api/memory").json() == {"deleted": 0}

        assert client.get("/api/device/status").json()["appMode"] == "companion"


def test_memory_api_disabled() -> None:
    with make_client(assistant_memory_enabled=False) as client:
        assert client.get("/api/memory").status_code == 404
        tools = {t["name"] for t in client.get("/api/assistant/status").json()["tools"]}
        assert "remember_information" not in tools
