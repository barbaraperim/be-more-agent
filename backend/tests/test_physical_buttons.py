"""The physical buttons of the printed BMO become the game's semantic buttons."""

from collections.abc import Callable

from app.hardware.buttons import TRIANGLE_HOLD_S, PhysicalButtons


class FakeTimers:
    def __init__(self) -> None:
        self.pending: list[tuple[float, Callable[[], None]]] = []
        self.cancelled = 0

    def start(self, seconds: float, fn: Callable[[], None]) -> Callable[[], None]:
        entry = (seconds, fn)
        self.pending.append(entry)

        def cancel() -> None:
            if entry in self.pending:
                self.pending.remove(entry)
                self.cancelled += 1

        return cancel

    def fire(self) -> None:
        for _, fn in list(self.pending):
            self.pending.remove((_, fn))
            fn()


def make() -> tuple[PhysicalButtons, list[tuple[str, str]], FakeTimers]:
    got: list[tuple[str, str]] = []
    timers = FakeTimers()
    return PhysicalButtons(lambda b, a: got.append((b, a)), timers.start), got, timers


def test_red_green_and_dpad_map_directly() -> None:
    pb, got, _ = make()
    for b in ("red", "green", "up", "left"):
        pb.handle(b, "press")  # type: ignore[arg-type]
        pb.handle(b, "release")  # type: ignore[arg-type]
    assert got == [
        ("a", "press"),
        ("a", "release"),
        ("b", "press"),
        ("b", "release"),
        ("up", "press"),
        ("up", "release"),
        ("left", "press"),
        ("left", "release"),
    ]


def test_triangle_tap_is_select() -> None:
    pb, got, timers = make()
    pb.handle("triangle", "press")
    assert got == [] and timers.pending[0][0] == TRIANGLE_HOLD_S
    pb.handle("triangle", "release")
    assert got == [("select", "press"), ("select", "release")]
    assert timers.pending == [] and timers.cancelled == 1


def test_triangle_hold_is_start() -> None:
    pb, got, timers = make()
    pb.handle("triangle", "press")
    pb.handle("triangle", "press")  # bounce: ignored
    timers.fire()
    assert got == [("start", "press")]
    pb.handle("triangle", "release")
    assert got == [("start", "press"), ("start", "release")]
    pb.handle("triangle", "release")  # stray release: ignored
    assert len(got) == 2


def test_an_old_hold_timer_never_turns_a_new_tap_into_start() -> None:
    """A tap ends just as its hold timer fires, and the triangle is pressed again at once: the
    late timer belongs to the first press and must not make the second one START."""
    pb, got, timers = make()
    pb.handle("triangle", "press")
    late = timers.pending[0][1]  # already running: cancelling it can no longer stop it
    pb.handle("triangle", "release")
    pb.handle("triangle", "press")
    late()
    assert got == [("select", "press"), ("select", "release")]
    timers.fire()  # the second press's own timer still works
    assert got[-1] == ("start", "press")


def test_the_triangle_reports_in_order_under_its_lock() -> None:
    """START's press and release (and SELECT's pair) are emitted while holding the lock, so a
    release from the GPIO thread can never overtake the hold timer's press."""
    held: list[bool] = []
    timers = FakeTimers()
    pb: PhysicalButtons

    def emit(button: str, action: str) -> None:
        held.append(pb._lock.locked())

    pb = PhysicalButtons(emit, timers.start)  # type: ignore[arg-type]
    pb.handle("triangle", "press")
    timers.fire()
    pb.handle("triangle", "release")
    pb.handle("triangle", "press")
    pb.handle("triangle", "release")
    assert held == [True, True, True, True]


def test_close_cancels_a_pending_hold_and_ignores_what_comes_after() -> None:
    pb, got, timers = make()
    pb.handle("triangle", "press")
    late = timers.pending[0][1]
    pb.close()
    assert timers.pending == [] and timers.cancelled == 1
    late()  # a timer that was already firing
    pb.handle("triangle", "release")
    pb.handle("red", "press")
    assert got == []


def test_the_hold_time_and_the_pins_match_the_screen_and_the_wiring() -> None:
    """The screen (keyboard, touch) and the GPIO adapter must agree on the triangle's hold, and
    the default pins are the wiring table of docs/raspberry-pi.md §2."""
    import re
    from pathlib import Path

    from app.core.config import Settings
    from app.hardware.gpio import DEFAULT_PINS, parse_pins

    input_ts = Path(__file__).resolve().parents[2] / "frontend/src/services/input.ts"
    ms = re.search(r"TRIANGLE_HOLD_MS = (\d+);", input_ts.read_text())
    assert ms is not None and int(ms.group(1)) == round(TRIANGLE_HOLD_S * 1000) == 600
    assert parse_pins(DEFAULT_PINS) == {
        "up": 17,
        "down": 27,
        "left": 22,
        "right": 23,
        "red": 24,
        "green": 25,
        "triangle": 5,
    }
    defaults = Settings(_env_file=None)  # type: ignore[call-arg]
    assert defaults.gpio_pins == DEFAULT_PINS and defaults.gpio_bounce_ms == 30
