"""`scripts/pi/bmo.sh buttons` (app/hardware/check.py): the button-by-button wiring check. It only
reads: the running backend's GET /api/device/buttons, or `pinctrl get` when BMO is stopped."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

from app.hardware.check import HEADER, pin_levels, watch
from app.hardware.gpio import DEFAULT_PINS, parse_pins

PINS = dict(parse_pins(DEFAULT_PINS))


def gpio_info(recent: list[dict[str, Any]], **extra: Any) -> dict[str, Any]:
    return {
        "configured": "gpio",
        "error": None,
        "adapter": "gpio",
        "pinFactory": "LGPIOFactory",
        "pins": PINS,
        "open": True,
        "bounceMs": 30,
        "holdMs": 600,
        "pressed": {name: False for name in PINS},
        "recent": recent,
        **extra,
    }


def edge(seq: int, button: str, action: str, kind: str = "edge") -> dict[str, Any]:
    return {"seq": seq, "t": 1798489019.0 + seq, "kind": kind, "button": button, "action": action}


def run_watch(answers: list[dict[str, Any] | None], seconds: float = 1.0) -> tuple[int, str]:
    lines: list[str] = []
    now = [0.0]
    queue = list(answers)

    def get(port: int) -> dict[str, Any] | None:
        return queue.pop(0) if len(queue) > 1 else queue[0]

    def sleep(s: float) -> None:
        now[0] += s

    code = watch(8000, seconds, get=get, sleep=sleep, clock=lambda: now[0], out=lines.append)
    return code, "\n".join(lines)


def test_the_header_map_matches_the_wiring_table() -> None:
    # docs/raspberry-pi.md §2: BCM -> physical pin for the seven buttons.
    assert {name: HEADER[pin] for name, pin in PINS.items()} == {
        "up": 11,
        "down": 13,
        "left": 15,
        "right": 16,
        "red": 18,
        "green": 22,
        "triangle": 29,
    }


def test_watch_shows_each_press_and_what_is_still_missing() -> None:
    old = [edge(7, "up", "press"), edge(8, "up", "release")]  # before the check started
    new = [
        edge(9, "red", "press"),
        edge(10, "a", "press", "event"),
        edge(11, "red", "release"),
        edge(12, "a", "release", "event"),
        edge(13, "triangle", "press"),
        edge(14, "start", "press", "event"),
    ]
    code, out = run_watch([gpio_info(old), gpio_info(old + new)])
    assert code == 0
    assert "✔ GPIO real (LGPIOFactory) · debounce 30 ms · segurar o triângulo: 600 ms" in out
    assert "vermelho   GPIO24 (pino 18)  apertou" in out
    assert "o BMO recebeu A apertou" in out and "START (triângulo segurado) apertou" in out
    assert "apertou e soltou: vermelho" in out  # the triangle was not released yet
    assert "faltam: cima, baixo, esquerda, direita, verde, triângulo" in out
    assert out.count("cima ") <= 2  # the presses from before the check are not shown


def test_watch_says_when_a_button_reads_pressed_on_its_own() -> None:
    stuck = gpio_info([], pressed={**{n: False for n in PINS}, "green": True})
    _, out = run_watch([stuck], seconds=0.2)
    assert "já aparece apertado sem ninguém apertar: verde" in out


def test_watch_refuses_the_mock_and_says_why() -> None:
    fallback = {"configured": "gpio", "error": "could not open the GPIO pins: busy"}
    fallback["adapter"] = "mock"
    code, out = run_watch([fallback])
    assert code == 1 and "BOTÕES SIMULADOS" in out and "busy" in out
    code, out = run_watch([{"configured": "mock", "error": None, "adapter": "mock"}])
    assert code == 1 and "BMO_HARDWARE=mock" in out


def test_without_the_backend_it_reads_the_levels_only() -> None:
    lines: list[str] = []
    called: list[list[str]] = []
    pinctrl = (
        " 5: ip    pu | hi // GPIO5 = input\n"
        "17: ip    pu | lo // GPIO17 = input\n"
        "22: ip    pd | lo // GPIO22 = input\n"
    )

    def run(cmd: list[str], **kw: Any) -> Any:
        called.append(cmd)
        return SimpleNamespace(stdout=pinctrl)

    assert pin_levels(PINS, run=run, out=lines.append) == 0
    assert called == [["pinctrl", "get", "17,27,22,23,24,25,5"]]  # `get` only: never `set`
    out = "\n".join(lines)
    assert "triângulo  GPIO5 (pino 29)" in out and "hi  solto" in out
    assert "cima       GPIO17 (pino 11)" in out and "lo  apertado" in out
    assert "sem pull-up agora" in out  # GPIO22 with a pull-down: the level says nothing
    levels_used: list[bool] = []

    def levels() -> int:
        levels_used.append(True)
        return 0

    assert watch(8000, 1, get=lambda port: None, out=lines.append, levels=levels) == 0
    assert levels_used == [True]
