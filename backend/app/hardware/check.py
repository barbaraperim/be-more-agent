"""``scripts/pi/bmo.sh buttons``: test the physical buttons one by one, through the running BMO.

Read-only and safe next to the service: it never opens a GPIO line (the backend owns them).
It polls ``GET /api/device/buttons`` (app/api/routes.py), which says which adapter is really in
use (the GPIO, or the mock after a fallback, and why) and the last edges and events. Without
the backend it falls back to ``pinctrl get``: the levels only, also read-only. The bring-up
procedure is in docs/raspberry-pi.md §2b.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import urllib.request
from collections.abc import Callable
from typing import Any

# BCM GPIO -> physical pin on the 40-pin header (2-27, what BMO_GPIO_PINS accepts).
HEADER = {
    2: 3, 3: 5, 4: 7, 5: 29, 6: 31, 7: 26, 8: 24, 9: 21, 10: 19, 11: 23, 12: 32, 13: 33, 14: 8,
    15: 10, 16: 36, 17: 11, 18: 12, 19: 35, 20: 38, 21: 40, 22: 15, 23: 16, 24: 18, 25: 22,
    26: 37, 27: 13,
}  # fmt: skip
NAMES = {
    "up": "cima",
    "down": "baixo",
    "left": "esquerda",
    "right": "direita",
    "red": "vermelho",
    "green": "verde",
    "triangle": "triângulo",
}
EVENTS = {
    "a": "A",
    "b": "B",
    "select": "SELECT (toque no triângulo)",
    "start": "START (triângulo segurado)",
    "up": "cima",
    "down": "baixo",
    "left": "esquerda",
    "right": "direita",
}
ACTIONS = {"press": "apertou", "release": "soltou"}

Get = Callable[[int], "dict[str, Any] | None"]
Out = Callable[[str], None]


def fetch(port: int) -> dict[str, Any] | None:
    url = f"http://127.0.0.1:{port}/api/device/buttons"
    try:
        with urllib.request.urlopen(url, timeout=2) as response:  # noqa: S310 (loopback)
            data = json.load(response)
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _where(pin: Any) -> str:
    return f"GPIO{pin} (pino {HEADER.get(pin, '?')})"


def _line(event: dict[str, Any], pins: dict[str, int]) -> str:
    clock = time.strftime("%H:%M:%S", time.localtime(float(event.get("t") or 0)))
    action = ACTIONS.get(str(event.get("action")), str(event.get("action")))
    button = str(event.get("button"))
    if event.get("kind") == "edge":
        return f"{clock}  {NAMES.get(button, button):<10} {_where(pins.get(button))}  {action}"
    return f"{clock}      → o BMO recebeu {EVENTS.get(button, button)} {action}"


def watch(
    port: int,
    seconds: float,
    *,
    get: Get = fetch,
    sleep: Callable[[float], None] = time.sleep,
    clock: Callable[[], float] = time.monotonic,
    out: Out = print,
    levels: Callable[[], int] | None = None,
) -> int:
    info = get(port)
    if info is None:
        out(f"O BMO não respondeu em :{port} (bmo.sh status).")
        return levels() if levels else 1
    if info.get("adapter") != "gpio":
        if info.get("error"):
            out("✘ BOTÕES SIMULADOS: BMO_HARDWARE=gpio, mas o GPIO não abriu: " + info["error"])
            out("  bmo.sh diag explica (grupo gpio, BMO_GPIO_PINS); depois: bmo.sh restart")
        else:
            out(
                f"✘ BOTÕES SIMULADOS: BMO_HARDWARE={info.get('configured')} "
                "(no Pi: BMO_HARDWARE=gpio no .env, depois bmo.sh restart)"
            )
        return 1
    pins: dict[str, int] = info.get("pins") or {}
    pressed: dict[str, Any] = info.get("pressed") or {}
    out(
        f"✔ GPIO real ({info.get('pinFactory') or '?'}) · debounce {info.get('bounceMs')} ms · "
        f"segurar o triângulo: {info.get('holdMs')} ms"
    )
    for name, pin in pins.items():
        state = pressed.get(name)
        now = "APERTADO" if state else "solto" if state is False else "?"
        out(f"  {NAMES.get(name, name):<10} {_where(pin):<18} {now}")
    stuck = [NAMES.get(n, n) for n, v in pressed.items() if v]
    if stuck:
        out("! já aparece apertado sem ninguém apertar: " + ", ".join(stuck))
        out("  (fio encostando no GND, botão preso ou ligado no pino errado)")
    out(f"Aperte e solte cada botão, um de cada vez ({seconds:g} s; Ctrl+C termina antes).")
    last = max((int(e.get("seq") or 0) for e in info.get("recent") or []), default=0)
    seen: dict[str, set[str]] = {n: set() for n in pins}
    deadline = clock() + seconds
    try:
        while clock() < deadline:
            sleep(0.2)
            current = get(port)
            if current is None:
                out("! o BMO parou de responder")
                break
            for event in current.get("recent") or []:
                seq = int(event.get("seq") or 0)
                if seq <= last:
                    continue
                last = seq
                out(_line(event, pins))
                name = str(event.get("button"))
                if event.get("kind") == "edge" and name in seen:
                    seen[name].add(str(event.get("action")))
    except KeyboardInterrupt:
        out("")
    done = [n for n in pins if {"press", "release"} <= seen[n]]
    missing = [n for n in pins if n not in done]
    out("apertou e soltou: " + (", ".join(NAMES.get(n, n) for n in done) or "nenhum"))
    if missing:
        out("faltam: " + ", ".join(NAMES.get(n, n) for n in missing))
    return 0


def pin_levels(
    pins: dict[str, int],
    *,
    run: Callable[..., Any] = subprocess.run,
    out: Out = print,
) -> int:
    """With BMO stopped: what each button's pin reads now (``pinctrl get``, read-only)."""
    try:
        result = run(
            ["pinctrl", "get", ",".join(str(p) for p in pins.values())],
            capture_output=True,
            text=True,
            timeout=5,
        )
    except (OSError, subprocess.SubprocessError):
        out("Sem pinctrl: com o BMO parado não dá para ler os pinos.")
        return 1
    by_pin = {pin: name for name, pin in pins.items()}
    out("Níveis agora (pinctrl, só leitura). Com pull-up: hi = solto, lo = apertado.")
    for row in str(result.stdout).splitlines():
        # " 5: ip    pu | hi // GPIO5 = input"
        head, _, rest = row.partition(":")
        try:
            pin = int(head.strip())
        except ValueError:
            continue
        setting, _, level_part = rest.partition("|")
        level = level_part.split()[0] if level_part.split() else "?"
        pull = "pu" in setting.split()
        name = by_pin.get(pin, "?")
        meaning = "apertado" if level == "lo" else "solto" if level == "hi" else "?"
        if not pull:
            meaning = "sem pull-up agora: o nível não diz nada (o BMO liga o pull-up ao abrir)"
        out(f"  {NAMES.get(name, name):<10} {_where(pin):<18} {level}  {meaning}")
    return 0


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    try:
        seconds = float(args[0]) if args else 60.0
    except ValueError:
        print("uso: bmo.sh buttons [segundos]", file=sys.stderr)
        return 2
    port = int(os.environ.get("BMO_PORT", "8000"))

    def levels() -> int:
        from app.core.config import Settings
        from app.hardware.gpio import parse_pins

        return pin_levels(dict(parse_pins(Settings().gpio_pins)))

    return watch(port, seconds, levels=levels)


if __name__ == "__main__":
    raise SystemExit(main())
