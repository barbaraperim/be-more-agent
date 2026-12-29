"""BMO resting (docs/rest-mode.md): the timer, the lines, the backlight, waking up."""

from __future__ import annotations

import os
import random
from pathlib import Path
from typing import Any

import pytest

from app.device.rest import ENTER_LINES, WAKE_LINES, Backlight, RestPolicy
from app.protocol import ButtonInputEvent, GameEndedEvent, TouchEvent
from tests.test_api import make_client

pytestmark = pytest.mark.anyio


class Clock:
    def __init__(self) -> None:
        self.t = 1000.0

    def __call__(self) -> float:
        return self.t


# --- the timer and the setting ------------------------------------------------------------------


def test_rests_after_the_chosen_minutes_of_nothing(tmp_path: Path) -> None:
    clock = Clock()
    rest = RestPolicy(tmp_path, default_after_min=10, clock=clock)
    assert rest.after_min == 10
    clock.t += 9 * 60
    assert not rest.due(None)
    clock.t += 61
    assert rest.due(None)
    rest.activity()  # a button
    assert not rest.due(None)


def test_anything_under_way_restarts_the_wait(tmp_path: Path) -> None:
    clock = Clock()
    rest = RestPolicy(tmp_path, default_after_min=5, clock=clock)
    clock.t += 20 * 60
    assert not rest.due("game")  # 20 minutes of RPG: not now ...
    clock.t += 4 * 60
    assert not rest.due(None)  # ... nor 4 minutes after it closed
    clock.t += 61
    assert rest.due(None)


def test_never_and_the_options(tmp_path: Path) -> None:
    clock = Clock()
    rest = RestPolicy(tmp_path, clock=clock)
    rest.set_after_min(0)
    clock.t += 10 * 3600
    assert not rest.due(None)
    for minutes in (5, 10, 15, 30):
        rest.set_after_min(minutes)
        assert RestPolicy(tmp_path).after_min == minutes  # kept on disk
    with pytest.raises(ValueError):
        rest.set_after_min(7)
    (tmp_path / "preferences.json").write_text('{"restAfterMin": 999}')
    assert rest.after_min == 10  # a bad file falls back to the default
    (tmp_path / "preferences.json").write_text("not json")
    assert rest.after_min == 10


def test_lines_only_now_and_then(tmp_path: Path) -> None:
    clock = Clock()
    rest = RestPolicy(tmp_path, clock=clock, rng=random.Random(1), line_gap_s=3600)
    # Asked to rest: the first line, always.
    assert rest.enter_line(auto=False) == ENTER_LINES[0]
    # Right after, nothing (too soon), whatever the dice say.
    assert all(rest.wake_line() is None for _ in range(50))
    clock.t += 3601
    said = []
    for _ in range(200):
        line = rest.enter_line(auto=True)
        if line:
            said.append(line)
            clock.t += 3601
    # Not every automatic rest says something, but some do, from the spec's lines.
    assert 0 < len(said) < 200 and set(said) <= set(ENTER_LINES)
    woke = []
    for _ in range(200):
        line = rest.wake_line()
        if line:
            woke.append(line)
        clock.t += 3601
    assert 0 < len(woke) < 200 and set(woke) <= set(WAKE_LINES)


# --- the backlight ------------------------------------------------------------------------------


def fake_backlight(tmp_path: Path, writable: bool = True) -> Path:
    dev = tmp_path / "backlight" / "10-0045"
    dev.mkdir(parents=True)
    (dev / "max_brightness").write_text("255\n")
    (dev / "brightness").write_text("200\n")
    if not writable:
        os.chmod(dev / "brightness", 0o444)
    return dev


def test_dims_and_restores_the_backlight(tmp_path: Path) -> None:
    dev = fake_backlight(tmp_path)
    light = Backlight(tmp_path / "backlight")
    assert light.status() == {"control": "backlight", "device": "10-0045"}
    assert light.dim(20)
    assert (dev / "brightness").read_text() == "51"
    light.restore()
    assert (dev / "brightness").read_text() == "200"
    light.restore()  # twice: nothing
    assert (dev / "brightness").read_text() == "200"


@pytest.mark.skipif(os.geteuid() == 0, reason="root can write anything")
def test_visual_dimming_when_the_backlight_is_not_ours(tmp_path: Path) -> None:
    fake_backlight(tmp_path, writable=False)
    light = Backlight(tmp_path / "backlight")
    assert light.status()["control"] == "visual"
    assert not light.dim(20)
    assert Backlight(tmp_path / "nothing").status() == {
        "control": "visual",
        "reason": "no_backlight",
    }


# --- the device -------------------------------------------------------------------------------


def client(tmp_path: Path, **kw: Any) -> Any:
    return make_client(
        save_dir=tmp_path / "game",
        assistant_data_dir=tmp_path / "assistant",
        backlight_dir=tmp_path / "backlight",
        **kw,
    )


def capture(rt: Any) -> list[Any]:
    sent: list[Any] = []
    real = rt.hub.broadcast

    async def broadcast(event: Any) -> None:
        sent.append(event)
        await real(event)

    rt.hub.broadcast = broadcast
    return sent


def lines(sent: list[Any]) -> list[str]:
    return [e.text for e in sent if getattr(e, "type", "") == "show_message"]


async def test_resting_from_the_settings_keeps_the_app_and_dims(tmp_path: Path) -> None:
    dev = fake_backlight(tmp_path)
    with client(tmp_path) as c:
        rt = c.app.state.runtime  # type: ignore[attr-defined]
        sent = capture(rt)
        await rt.controller.open_overlay("settings")
        assert await rt.start_rest()
        assert rt.assistant.state == "sleeping" and rt.controller.mode == "sleep"
        assert rt.controller.state.overlay is None  # the settings closed
        assert lines(sent) == [ENTER_LINES[0]]
        assert (dev / "brightness").read_text() == "51"
        # The first button only wakes BMO: ▶ does not open the settings again.
        await rt.controller.handle_button("right", "press")
        assert rt.assistant.state == "idle" and rt.controller.mode == "companion"
        assert (dev / "brightness").read_text() == "200"


async def test_music_keeps_playing_and_comes_back(tmp_path: Path) -> None:
    with client(tmp_path) as c:
        rt = c.app.state.runtime  # type: ignore[attr-defined]
        paused: list[bool] = []

        async def pause_local() -> None:
            paused.append(True)

        rt.music.pause_local = pause_local
        await rt.controller.open_music()
        assert rt.rest_blocked() is None  # listening to music is not "doing something"
        assert await rt.start_rest(auto=True)
        assert rt.controller.mode == "sleep"
        await rt.controller.handle_client_event(TouchEvent(target="face"))
        assert rt.controller.mode == "music"  # back to the music screen
        assert paused == []  # the music was never paused


async def test_never_rests_by_himself_in_the_middle_of_something(tmp_path: Path) -> None:
    with client(tmp_path) as c:
        rt = c.app.state.runtime  # type: ignore[attr-defined]
        await rt.controller.open_game()
        assert rt.rest_blocked() == "game"
        assert not await rt.start_rest(auto=True)
        await rt.controller.handle_client_event(
            GameEndedEvent(game_id="overworld", reason="exited")
        )
        await rt.controller.open_overlay("settings")
        assert rt.rest_blocked() == "settings"  # e.g. typing a Wi-Fi password
        await rt.controller.close_overlay()
        assert rt.rest_blocked() is None
        rt.assistant.sm.force("listening")
        assert rt.rest_blocked() == "assistant"  # a recording or a conversation
        rt.assistant.sm.force("idle")
        rt.backups.phase = "restoring"
        assert rt.rest_blocked() == "backup"
        rt.backups.phase = "idle"
        rt.network._busy = "connecting"
        assert rt.rest_blocked() == "network"
        rt.network._busy = None
        assert rt.assistant.state == "idle"


async def test_auto_rest_when_due_and_waking_says_something_sometimes(tmp_path: Path) -> None:
    with client(tmp_path) as c:
        rt = c.app.state.runtime  # type: ignore[attr-defined]
        sent = capture(rt)
        rt.rest.enter_chance = 0.0  # this time, silent
        rt.rest.wake_chance = 1.0
        rt.rest.last_activity -= 11 * 60
        assert rt.rest.due(rt.rest_blocked())
        assert await rt.start_rest(auto=True)
        assert lines(sent) == []
        await rt.controller.handle_client_event(ButtonInputEvent(button="a", action="press"))
        assert rt.assistant.state == "idle"
        assert len(lines(sent)) == 1 and lines(sent)[0] in WAKE_LINES


async def test_rests_while_offline(tmp_path: Path) -> None:
    with client(tmp_path) as c:
        rt = c.app.state.runtime  # type: ignore[attr-defined]
        rt.assistant.sm.force("offline")
        assert rt.rest_blocked() is None
        assert await rt.start_rest(auto=True)
        assert rt.assistant.state == "sleeping"


def test_rest_api(tmp_path: Path) -> None:
    local = {"X-BMO-Local": "1"}
    with client(tmp_path) as c:
        assert c.get("/api/rest").status_code == 403
        body = c.get("/api/rest", headers=local).json()
        assert body["afterMin"] == 10 and body["options"] == [0, 5, 10, 15, 30]
        assert body["brightness"]["control"] == "visual"
        res = c.post("/api/rest/settings", json={"afterMin": 30}, headers=local)
        assert res.json() == {"ok": True, "afterMin": 30}
        bad = c.post("/api/rest/settings", json={"afterMin": 3}, headers=local)
        assert bad.status_code == 422
        assert c.post("/api/rest/start", headers=local).json() == {"ok": True}
        assert c.get("/api/rest", headers=local).json()["resting"] is True
        # The choice travels with backups (non-sensitive).
        res = c.post("/api/data/backup", json={"destination": "internal"}, headers=local).json()
        assert res["ok"]


def test_the_setting_is_in_backups(tmp_path: Path) -> None:
    from app.backup import archive
    from app.backup.archive import DataDirs

    a = tmp_path / "assistant"
    a.mkdir()
    (a / "preferences.json").write_text('{"restAfterMin": 30}')
    names = [n for n, _ in archive.collect(DataDirs(tmp_path / "g", tmp_path / "p", a))]
    assert names == ["assistant/preferences.json"]


def test_local_voice_commands() -> None:
    from app.assistant.providers.commands import match_command

    for text in ("BMO, vai dormir", "vai descansar um pouco", "modo de repouso", "modo descanso"):
        call = match_command(text)
        assert call is not None and call.name == "start_sleep_mode", text
    for text in ("você precisa descansar?", "o que é repouso absoluto"):
        call = match_command(text)
        assert call is None or call.name != "start_sleep_mode", text


def test_rest_minutes_can_come_from_the_env_file(monkeypatch: Any, tmp_path: Any) -> None:
    """The .env and the environment carry text: BMO_REST_AFTER_MIN=10 must start BMO (it used
    to stop the backend from starting, in a restart loop), and a value outside the menu's
    choices is still refused."""
    import pydantic

    from app.core.config import Settings

    monkeypatch.setenv("BMO_REST_AFTER_MIN", "10")
    assert Settings(_env_file=None).rest_after_min == 10  # type: ignore[call-arg]
    env = tmp_path / ".env"
    env.write_text("BMO_REST_AFTER_MIN=30\n")
    monkeypatch.delenv("BMO_REST_AFTER_MIN")
    assert Settings(_env_file=env).rest_after_min == 30  # type: ignore[call-arg]
    monkeypatch.setenv("BMO_REST_AFTER_MIN", "7")
    with pytest.raises(pydantic.ValidationError):
        Settings(_env_file=None)  # type: ignore[call-arg]
