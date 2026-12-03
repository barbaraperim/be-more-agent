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
