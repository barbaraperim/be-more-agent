"""BMO's faces (docs/faces.md): which ones exist, which the model may choose, asking for one,
the faces of fixed moments, and every face passing after a while."""

from __future__ import annotations

import asyncio
import re
from pathlib import Path
from typing import Any, get_args

import pytest
from pydantic import BaseModel

from app.assistant.providers.commands import match_command
from app.assistant.tools import (
    FACE_WORDS,
    MakeFaceArgs,
    ToolContext,
    ToolError,
    ToolExpression,
    _make_face,
    default_tools,
    face_named,
)
from app.device.controller import DeviceController
from app.device.rest import WAKE_FACES
from app.game.adventure import ACK_FACES, ACK_LINES
from app.protocol import Expression, ExpressionEvent
from tests.test_adventure import save, summary
from tests.test_api import make_client

pytestmark = pytest.mark.anyio

FACES = set(get_args(Expression))
ROOT = Path(__file__).resolve().parents[2]


# --- the list ---------------------------------------------------------------------------------


def test_the_screen_and_the_backend_know_the_same_faces() -> None:
    source = (ROOT / "frontend" / "src" / "protocol" / "events.ts").read_text()
    block = re.search(r"export const expressions = \[(.*?)\] as const", source, re.S)
    assert block is not None
    assert re.findall(r"'([a-z]+)'", block.group(1)) == list(get_args(Expression))
    assert set(FACE_WORDS) == FACES  # every face can be asked for by name


def test_the_model_chooses_only_gentle_reactions() -> None:
    model = set(get_args(ToolExpression))
    assert model <= FACES
    # Never by itself: angry or crying faces, nor the device's own moments.
    assert model.isdisjoint({"angry", "grumpy", "crying", "gloom", "dizzy", "hearts", "sleepy"})
    tool = next(t for t in default_tools() if t.name == "set_expression")
    for face in model:
        assert face in tool.description  # each one explained to the model


# --- asking for a face ----------------------------------------------------------------------


def ctx(text: str, shown: list[str]) -> ToolContext:
    async def set_expression(value: str) -> None:
        shown.append(value)

    return ToolContext(
        set_expression=set_expression, device_status=dict, timezone="UTC", user_text=text
    )


async def test_any_face_when_the_person_asks_for_it() -> None:
    shown: list[str] = []
    for text, face in [
        ("BMO, faz cara de bravo!", "angry"),
        ("mostra uma carinha de choro", "crying"),
        ("fica com fome", "hungry"),
        ("faz uma careta engraçada", "laughing"),  # the model picks; a gentle one is fine
    ]:
        assert await _make_face(MakeFaceArgs(expression=face), ctx(text, shown)) == {
            "expression": face
        }
    assert shown == ["angry", "crying", "hungry", "laughing"]


async def test_no_face_nobody_asked_for() -> None:
    shown: list[str] = []
    for text, face in [
        ("vai fazer sol amanhã?", "happy"),  # no face asked for at all
        ("onde fica a padaria?", "happy"),
        ("faz cara de feliz", "angry"),  # not the one asked for
        ("faz uma careta", "crying"),  # strong faces need their own word
    ]:
        with pytest.raises(ToolError) as err:
            await _make_face(MakeFaceArgs(expression=face), ctx(text, shown))
        assert err.value.code == "not_requested", text
    assert shown == []


def test_asking_for_a_face_needs_no_model() -> None:
    for text, face in [
        ("BMO, faz cara de bravo", "angry"),
        ("faz uma carinha triste", "sad"),
        ("mostra sua cara de sono", "sleepy"),
        ("cara de choro", "crying"),
        ("fica com fome", "hungry"),
        ("fica todo envergonhado", "shy"),
        ("BMO, fica zangado", "grumpy"),
        ("faz cara de apaixonado", "hearts"),
        ("faz olhos de estrela", None),  # not a phrase BMO knows: the model decides
        ("fica quieto", None),
        ("onde fica a padaria", None),
        ("faz cara de feliz e triste", None),  # two faces: not a simple command
    ]:
        call = match_command(text)
        if face is None:
            assert call is None or call.name != "make_face", text
        else:
            assert call is not None and call.name == "make_face", text
            assert call.arguments == {"expression": face}, text
    assert face_named("com fome") == "hungry"
    assert face_named("mal humorado") == "grumpy"


def test_asked_faces_are_gated_like_every_acting_tool() -> None:
    tool = next(t for t in default_tools() if t.name == "make_face")
    assert tool.intent_checked and tool.side_effect == "device"


# --- every face passes ------------------------------------------------------------------------


def controller(hold: float = 0.05, strong: float = 0.01) -> tuple[DeviceController, list[str]]:
    sent: list[str] = []

    async def emit(event: BaseModel) -> None:
        if isinstance(event, ExpressionEvent):
            sent.append(event.value)

    return DeviceController(emit, expression_hold_s=hold, strong_hold_s=strong), sent


async def test_a_face_passes_back_to_neutral() -> None:
    c, sent = controller()
    await c.set_expression("happy")
    await asyncio.sleep(0.02)
    assert c.state.expression == "happy"
    await asyncio.sleep(0.06)
    assert c.state.expression == "neutral" and sent == ["happy", "neutral"]


async def test_a_newer_face_replaces_the_wait() -> None:
    c, sent = controller(hold=0.06)
    await c.set_expression("happy")
    await asyncio.sleep(0.04)
    await c.set_expression("sad")
    await asyncio.sleep(0.04)  # the first wait would have ended here
    assert c.state.expression == "sad"
    await asyncio.sleep(0.05)
    assert sent == ["happy", "sad", "neutral"]


async def test_strong_faces_pass_sooner_and_some_stay() -> None:
    c, sent = controller(hold=1.0, strong=0.01)
    await c.set_expression("angry")
    await asyncio.sleep(0.03)
    assert c.state.expression == "neutral"
    await c.handle_button("start", "press")  # the triangle's sleepy face stays
    await asyncio.sleep(0.03)
    assert c.state.expression == "sleepy"
    await c.set_expression("calm", hold_s=0.01)
    await asyncio.sleep(0.03)
    assert c.state.expression == "neutral"
    c.cancel_settle()


# --- fixed moments ------------------------------------------------------------------------------


def test_every_game_line_has_a_face() -> None:
    assert set(ACK_FACES) == set(ACK_LINES)
    assert set(ACK_FACES.values()) <= FACES
    assert ACK_FACES["lich"] == "teary"  # moved, not sobbing


async def test_back_from_the_game_with_a_face(tmp_path: Path) -> None:
    with make_client(save_dir=tmp_path) as client:
        rt = client.app.state.runtime  # type: ignore[attr-defined]
        rt.saves.write("main", save("z", 1), force=True)
        rt.adventure.store("main", save("z", 1), summary())
        before = rt.adventure.snapshot()
        rt.saves.write("main", save("z", 2), force=True)
        rt.adventure.store("main", save("z", 2), summary(transit={"lines": 5, "unlocked": True}))
        await rt._acknowledge(before, wait_s=0)
        assert rt.controller.state.expression == "starry"  # proud of the railway


async def test_waking_up_serene_and_worried_when_power_fails(tmp_path: Path) -> None:
    with make_client(
        save_dir=tmp_path / "game",
        assistant_data_dir=tmp_path / "assistant",
        backlight_dir=tmp_path / "backlight",
    ) as client:
        rt = client.app.state.runtime  # type: ignore[attr-defined]
        assert await rt.start_rest()
        await rt.controller.handle_button("right", "press")  # only wakes him
        assert rt.controller.state.expression in {f for f, _ in WAKE_FACES}
        await rt._power_failed("poweroff")
        assert rt.controller.state.expression == "worried"
        await rt._pairing_status("connected", {})
        assert rt.controller.state.expression == "starry"


async def test_amazed_after_taking_a_photo(tmp_path: Path) -> None:
    from app.assistant.orchestrator import ToolServices
    from app.assistant.providers.mock import MockLLMProvider
    from tests.assistant_helpers import make_orchestrator, run_to_completion
    from tests.test_photos import make_album

    album, _ = make_album(tmp_path)
    orch, _, device = make_orchestrator(MockLLMProvider(chunk_delay_s=0))
    orch.services = ToolServices(camera=album.camera, photos=album)
    device.extra_caps = {"photos"}
    await orch.submit_text("BMO, tira uma foto")
    await run_to_completion(orch)
    assert album.store.count() == 1 and device.expressions == ["amazed"]


# --- the whole way, as the screen sees it ---------------------------------------------------


def test_faz_cara_de_bravo_locally(tmp_path: Path) -> None:
    from tests.test_api import skip_snapshot
    from tests.test_offline import ask

    with make_client(
        env="development",
        llm_provider="groq",  # a cloud model, unreachable: the device answers by itself
        save_dir=tmp_path / "game",
        assistant_data_dir=tmp_path / "a",
    ) as client:
        rt: Any = client.app.state.runtime  # type: ignore[attr-defined]
        rt.simulation.internet_loss = True
        with client.websocket_connect("/ws") as ws:
            skip_snapshot(ws)
            out = ask(client, ws, "BMO, faz cara de bravo")
        assert set(out["routes"]) == {"commands"} and not out["error"]
        assert out["text"] == "Grrr! É só de brincadeira."
        assert rt.controller.state.expression == "angry"


def test_waking_up_picks_a_face_the_serene_one_most_often(tmp_path: Path) -> None:
    import random
    from collections import Counter

    from app.device.rest import RestPolicy

    rest = RestPolicy(tmp_path, rng=random.Random(7))
    seen = Counter(rest.wake_face() for _ in range(2000))
    assert set(seen) == {f for f, _ in WAKE_FACES}  # every one of them shows up
    assert seen.most_common(1)[0][0] == "calm"
    assert 0.3 < seen["calm"] / 2000 < 0.5  # about 40%
