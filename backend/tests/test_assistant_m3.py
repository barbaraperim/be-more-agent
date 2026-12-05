"""Milestone 3: memory, alarms and timers, game and sleep tools, application modes."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from pydantic import BaseModel

from app.assistant.alarms import AlarmCallbacks, AlarmError, AlarmService, resolve_alarm_time
from app.assistant.db import open_db
from app.assistant.memory import MAX_MEMORIES, MemoryFull, MemoryStore
from app.assistant.orchestrator import ToolServices
from app.assistant.providers.mock import MockLLMProvider
from app.assistant.tools import ToolContext, ToolRegistry, default_tools
from app.device.controller import DeviceController, app_mode
from app.protocol import ButtonInputEvent, TouchEvent
from tests.assistant_helpers import FIXED_NOW, finish_speech, make_orchestrator, run_to_completion
from tests.test_api import make_client, skip_snapshot

SP = ZoneInfo("America/Sao_Paulo")
pytestmark = pytest.mark.anyio


class Clock:
    def __init__(self, start: datetime = FIXED_NOW) -> None:
        self.t = start

    def __call__(self) -> datetime:
        return self.t

    def advance(self, **kw: float) -> None:
        self.t += timedelta(**kw)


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


# --- alarm time resolution --------------------------------------------------------------


def test_alarm_time_resolution() -> None:
    now = FIXED_NOW  # Thursday 03/12/2026 15:30 in São Paulo
    assert resolve_alarm_time("16:00", None, now, SP) == datetime(2026, 12, 3, 16, 0, tzinfo=SP)
    # Already passed today: tomorrow.
    assert resolve_alarm_time("8:00", None, now, SP) == datetime(2026, 12, 4, 8, 0, tzinfo=SP)
    assert resolve_alarm_time("08:00", "2026-12-04", now, SP).day == 4
    for args, code in [
        (("25:00", None), "invalid_time"),
        (("08:00", "2026-12-03"), "in_the_past"),
        (("08:00", "2027-03-01"), "too_far"),
        (("08:00", "2026-13-01"), "invalid_date"),
    ]:
        with pytest.raises(AlarmError) as exc:
            resolve_alarm_time(*args, now, SP)
        assert exc.value.code == code


# --- alarm service ------------------------------------------------------------------------


def make_alarms(clock: Clock, ring_seconds: float = 60) -> tuple[AlarmService, list[str]]:
    log: list[str] = []

    async def ringing(a: dict[str, Any]) -> None:
        log.append(f"ring {a['kind']} {a['time']}")

    async def stopped(a: dict[str, Any], reason: str) -> None:
        log.append(f"stop {a['kind']} {reason}")

    service = AlarmService(
        open_db(":memory:"),
        timezone_name="America/Sao_Paulo",
        callbacks=AlarmCallbacks(ringing=ringing, stopped=stopped),
        ring_seconds=ring_seconds,
        now=clock,
    )
    return service, log


async def test_timer_rings_then_times_out() -> None:
    clock = Clock()
    service, log = make_alarms(clock)
    timer = service.create_timer(300, "macarrão")
    assert timer["secondsLeft"] == 300 and timer["day"] == "hoje"
    await service.check()
    assert log == []
    clock.advance(seconds=300)
    await service.check()
    assert log == ["ring timer 15:35"]
    assert [a["status"] for a in service.active()] == ["ringing"]
    clock.advance(seconds=61)
    await service.check()
    assert log[-1] == "stop timer timeout"
    assert service.active() == [] and service.recent()[0]["endReason"] == "timeout"


async def test_alarm_stop_cancel_and_missed() -> None:
    clock = Clock()
    service, log = make_alarms(clock)
    alarm = service.create_alarm("08:00", label="acordar")
    assert alarm["day"] == "amanhã" and alarm["date"] == "04/12/2026"
    late = service.create_timer(60)
    cancelled = service.create_timer(30)
    assert (await service.cancel(cancelled["id"]))["status"] == "cancelled"  # type: ignore[index]
    assert await service.cancel(cancelled["id"]) is None

    # Device off for an hour: the old timer is missed, not rung late.
    clock.advance(hours=1)
    await service.check()
    assert service.get(late["id"])["status"] == "missed"  # type: ignore[index]

    clock.t = datetime(2026, 12, 4, 8, 0, 5, tzinfo=SP).astimezone(timezone.utc)
    await service.check()
    assert log == ["ring alarm 08:00"]
    assert await service.stop_ringing() == 1
    assert log[-1] == "stop alarm stopped"


async def test_cancelling_a_ringing_alarm_silences_it_and_limit() -> None:
    clock = Clock()
    service, log = make_alarms(clock)
    t = service.create_timer(5)
    clock.advance(seconds=5)
    await service.check()
    await service.cancel(t["id"])
    assert log == ["ring timer 15:30", "stop timer cancelled"]
    for _ in range(20):
        service.create_timer(600)
    with pytest.raises(AlarmError):
        service.create_timer(600)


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


CAPS = {"memory", "alarms", "game"}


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
    names = {t.name for t in reg.available({"alarms", "game"})}
    assert "remember_information" not in names and "create_alarm" in names
    out = await reg.execute("search_memory", {}, ctx("oi"), capabilities={"alarms"})
    assert out.status == "unavailable"


async def test_alarm_tools() -> None:
    reg = ToolRegistry(default_tools())
    service, _ = make_alarms(Clock())
    c = ctx("", alarms=service)
    out = await reg.execute("create_alarm", {"time": "8:00"}, c, capabilities=CAPS)
    assert out.ok and out.data["day"] == "amanhã" and out.data["time"] == "08:00"
    out = await reg.execute("create_alarm", {"time": "8h"}, c, capabilities=CAPS)
    assert out.status == "invalid_arguments"
    out = await reg.execute(
        "create_alarm", {"time": "08:00", "date": "2026-12-01"}, c, capabilities=CAPS
    )
    assert out.data["error"] == "in_the_past"
    await reg.execute("create_alarm", {"time": "09:30"}, c, capabilities=CAPS)
    out = await reg.execute("cancel_alarm", {}, c, capabilities=CAPS)
    assert out.data["error"] == "ambiguous"
    out = await reg.execute("cancel_alarm", {"time": "9:30"}, c, capabilities=CAPS)
    assert out.ok and out.data["time"] == "09:30"
    out = await reg.execute("create_timer", {"duration_seconds": 300}, c, capabilities=CAPS)
    assert out.ok
    out = await reg.execute("cancel_timer", {}, c, capabilities=CAPS)
    assert out.ok and out.data["kind"] == "timer"
    out = await reg.execute("list_alarms", {}, c, capabilities=CAPS)
    assert [a["time"] for a in out.data["active"]] == ["08:00"]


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
    alarms, _ = make_alarms(Clock())
    return ToolServices(memory=store, alarms=alarms, game=game or FakeGame()), store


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


async def test_alarm_by_conversation() -> None:
    svc, _ = services()
    orch, rec, device = make_orchestrator(MockLLMProvider(chunk_delay_s=0), services=svc)
    device.extra_caps = {"alarms"}
    rid = await orch.submit_text("BMO, coloca um alarme para amanhã às oito")
    await finish_speech(orch, rid)
    done = rec.of("assistant_tool_completed")[-1]
    assert done.name == "create_alarm" and done.result["time"] == "08:00"
    assert "amanhã às 08:00" in rec.of("assistant_response_completed")[-1].text
    assert svc.alarms and len(svc.alarms.active()) == 1


# --- modes and the controller ---------------------------------------------------------------


def test_app_mode_priority() -> None:
    assert app_mode(game_open=True, ringing=True, sleeping=True) == "alarm"
    assert app_mode(game_open=True, ringing=False, sleeping=True) == "game"
    assert app_mode(game_open=False, ringing=False, sleeping=True) == "sleep"
    assert app_mode(game_open=False, ringing=False, sleeping=False) == "companion"


async def test_buttons_stop_alarms_and_wake_bmo() -> None:
    sent: list[BaseModel] = []

    async def emit(e: BaseModel) -> None:
        sent.append(e)

    clock = Clock()
    alarms, log = make_alarms(clock)
    svc = ToolServices(alarms=alarms)
    orch, _, _ = make_orchestrator(MockLLMProvider(chunk_delay_s=0), services=svc)
    controller = DeviceController(emit)
    controller.assistant = orch
    controller.alarms = alarms

    alarms.create_timer(5)
    clock.advance(seconds=5)
    await alarms.check()
    await controller.sync_mode()
    assert controller.mode == "alarm"
    await controller.handle_client_event(ButtonInputEvent(button="select", action="press"))
    assert log[-1] == "stop timer stopped"
    await controller.sync_mode()
    assert controller.mode == "companion"
    assert controller.state.expression == "neutral"  # the press only silenced the alarm

    await orch.sleep()
    await controller.sync_mode()
    assert controller.mode == "sleep"
    await controller.handle_client_event(TouchEvent(target="face"))
    assert orch.state == "idle" and controller.state.expression == "neutral"
    modes = [e.mode for e in sent if e.type == "app_mode"]  # type: ignore[attr-defined]
    assert modes == ["alarm", "companion", "sleep"]


# --- REST ------------------------------------------------------------------------------------


def test_memory_and_alarm_api() -> None:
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

        res = client.post("/api/alarms", json={"kind": "timer", "durationSeconds": 60})
        assert res.status_code == 201
        tid = res.json()["id"]
        assert client.post("/api/alarms", json={"kind": "alarm"}).status_code == 422
        assert (
            client.post("/api/alarms", json={"kind": "timer", "durationSeconds": 1}).status_code
            == 422
        )
        assert [a["id"] for a in client.get("/api/alarms").json()["active"]] == [tid]
        assert client.delete(f"/api/alarms/{tid}").json()["status"] == "cancelled"
        assert client.delete(f"/api/alarms/{tid}").status_code == 404
        assert client.post("/api/alarms/stop").json() == {"stopped": 0}
        assert client.get("/api/device/status").json()["appMode"] == "companion"


def test_memory_api_disabled() -> None:
    with make_client(assistant_memory_enabled=False) as client:
        assert client.get("/api/memory").status_code == 404
        tools = {t["name"] for t in client.get("/api/assistant/status").json()["tools"]}
        assert "remember_information" not in tools


def test_alarm_rings_over_the_websocket() -> None:
    with make_client(env="development") as client, client.websocket_connect("/ws") as ws:
        skip_snapshot(ws)
        rt = client.app.state.runtime  # type: ignore[attr-defined]
        alarm = rt.alarms.create_timer(5)
        rt.alarms._now = lambda: datetime.now(timezone.utc) + timedelta(seconds=6)
        rt.alarms._wake.set()
        ringing = ws.receive_json()
        assert ringing["type"] == "alarm_ringing" and ringing["alarmId"] == alarm["id"]
        assert ws.receive_json() == {"type": "app_mode", "mode": "alarm"}
        ws.send_json({"type": "button", "button": "b", "action": "press"})
        assert ws.receive_json() == {
            "type": "alarm_stopped",
            "alarmId": alarm["id"],
            "reason": "stopped",
        }
        assert ws.receive_json() == {"type": "app_mode", "mode": "companion"}
