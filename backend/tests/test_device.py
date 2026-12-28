"""Device behavior, tested without WebSockets or hardware."""

import asyncio

from pydantic import BaseModel

from app.device.controller import START_GAME_ID, DeviceController
from app.protocol import (
    ButtonInputEvent,
    GameEndedEvent,
    GameStartedEvent,
    TouchEvent,
)


def make_controller() -> tuple[DeviceController, list[BaseModel]]:
    sent: list[BaseModel] = []

    async def emit(event: BaseModel) -> None:
        sent.append(event)

    return DeviceController(emit), sent


def types(events: list[BaseModel]) -> list[str]:
    return [e.type for e in events]  # type: ignore[attr-defined]


def run(coro) -> None:
    asyncio.run(coro)


def test_a_button_is_push_to_talk_handled_by_the_screen() -> None:
    # In Browser Mode the microphone is on the screen, which sends push_to_talk itself.
    controller, sent = make_controller()
    run(controller.handle_button("a", "press"))
    assert sent == []


def test_release_is_ignored() -> None:
    controller, sent = make_controller()
    run(controller.handle_button("a", "release"))
    assert sent == []


def test_triangle_tap_opens_the_overworld_and_buttons_go_quiet_while_playing() -> None:
    controller, sent = make_controller()
    run(controller.handle_button("select", "press"))
    assert types(sent) == ["open_game", "app_mode"]
    assert controller.state.game_id == START_GAME_ID
    assert controller.mode == "game"

    sent.clear()
    run(controller.handle_button("start", "press"))
    assert sent == []


def test_triangle_hold_toggles_sleepy() -> None:
    controller, _ = make_controller()
    run(controller.handle_button("start", "press"))
    assert controller.state.expression == "sleepy"
    run(controller.handle_button("start", "press"))
    assert controller.state.expression == "neutral"


def test_game_lifecycle_updates_state() -> None:
    controller, sent = make_controller()
    run(controller.handle_client_event(GameStartedEvent(game_id="demo")))
    assert controller.state.game_id == "demo"
    run(controller.handle_client_event(GameEndedEvent(game_id="demo", reason="completed")))
    assert controller.state.game_id is None
    assert controller.state.expression == "happy"
    assert types(sent) == ["app_mode", "app_mode", "expression", "show_message"]


def test_client_button_event_routes_to_button_handler() -> None:
    controller, _ = make_controller()
    run(controller.handle_client_event(ButtonInputEvent(button="start", action="press")))
    assert controller.state.expression == "sleepy"


def test_touching_the_face_leaves_the_expression_to_the_screen() -> None:
    # Awake, the screen makes him dodge the finger ('') without changing his expression.
    controller, _ = make_controller()
    run(controller.handle_client_event(TouchEvent(target="face")))
    assert controller.state.expression == "neutral"


def test_snapshot_reflects_state() -> None:
    controller, _ = make_controller()
    run(controller.handle_button("select", "press"))
    snap = controller.snapshot()
    assert snap.game_id == START_GAME_ID
    assert snap.expression == "neutral"


# --- Modes: one overlay at a time, never over the game or a shutdown --------------------------


def test_face_buttons_open_music_and_settings_one_at_a_time() -> None:
    from app.protocol import OverlayClosedEvent

    controller, _ = make_controller()
    run(controller.handle_button("up", "press"))
    assert controller.mode == "music"
    # The music mode owns the buttons: down does not open the gallery on top of it.
    run(controller.handle_button("down", "press"))
    assert controller.mode == "music"
    run(controller.handle_client_event(OverlayClosedEvent(overlay="settings")))
    assert controller.mode == "music"  # closing another overlay changes nothing
    run(controller.handle_client_event(OverlayClosedEvent(overlay="music")))
    assert controller.mode == "companion"
    run(controller.handle_button("right", "press"))
    assert controller.mode == "settings"


def test_the_game_is_never_interrupted_by_an_overlay() -> None:
    controller, _ = make_controller()
    run(controller.handle_button("select", "press"))
    assert controller.mode == "game"
    assert run_value(controller.open_music()) is False
    assert controller.mode == "game" and controller.state.overlay is None


def test_shutdown_wins_over_everything_and_blocks_new_screens() -> None:
    controller, _ = make_controller()
    run(controller.open_overlay("settings"))
    run(controller.set_shutting_down(True))
    assert controller.mode == "shutdown" and controller.state.overlay is None
    run(controller.handle_button("select", "press"))  # no game while shutting down
    assert controller.state.game_id is None
    assert run_value(controller.open_music()) is False
    run(controller.set_shutting_down(False))  # a shutdown that could not proceed
    assert controller.mode == "companion"


def test_opening_the_game_closes_an_overlay() -> None:
    controller, _ = make_controller()
    run(controller.open_music())
    run(controller.handle_client_event(GameStartedEvent(game_id="overworld")))
    assert controller.mode == "game" and controller.state.overlay is None


def run_value(coro):  # type: ignore[no-untyped-def]
    return asyncio.run(coro)
