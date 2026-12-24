"""Who actually powers BMO off (docs/power.md).

``SystemdPower`` asks systemd-logind (``systemctl poweroff`` / ``reboot`` as BMO's own user),
which checks polkit: deploy/pi/50-bmo.rules allows exactly these two actions to that user.
No root, no sudo, no shell. ``SimulatedPower`` (development, browser mode) only records.
"""

from __future__ import annotations

import asyncio
import logging
import os
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Literal, Protocol

log = logging.getLogger(__name__)

PowerAction = Literal["poweroff", "reboot"]
Runner = Callable[[list[str], float], Awaitable[tuple[int, str, str]]]


class PowerError(Exception):
    pass


class PowerAdapter(Protocol):
    name: str

    async def can(self, action: PowerAction) -> str: ...

    async def run(self, action: PowerAction) -> None: ...


async def run_process(argv: list[str], timeout_s: float) -> tuple[int, str, str]:
    proc = await asyncio.create_subprocess_exec(
        *argv,
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        env={**os.environ, "LC_ALL": "C.UTF-8"},
    )
    try:
        out, err = await asyncio.wait_for(proc.communicate(), timeout_s)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        raise PowerError("timeout") from None
    return proc.returncode or 0, out.decode(errors="replace"), err.decode(errors="replace")


_LOGIND = ["busctl", "call", "org.freedesktop.login1", "/org/freedesktop/login1"]
_CAN = {"poweroff": "CanPowerOff", "reboot": "CanReboot"}


@dataclass
class SystemdPower:
    run_cmd: Runner = run_process
    name: str = "systemd"

    async def can(self, action: PowerAction) -> str:
        """logind's answer: ``yes`` (allowed), ``challenge`` (would ask a password, so: no),
        ``no``, ``na`` or ``unknown`` when logind cannot be asked."""
        try:
            code, out, _ = await self.run_cmd(
                [*_LOGIND, "org.freedesktop.login1.Manager", _CAN[action]], 5.0
            )
        except (OSError, PowerError):
            return "unknown"
        if code != 0:
            return "unknown"
        # busctl prints: s "yes"
        return out.strip().split(" ", 1)[-1].strip('"') or "unknown"

    async def run(self, action: PowerAction) -> None:
        try:
            code, _, err = await self.run_cmd(["systemctl", action, "--no-wall"], 15.0)
        except OSError as exc:
            raise PowerError("systemctl missing") from exc
        if code != 0:
            raise PowerError(err.strip()[:200] or f"exit {code}")


@dataclass
class SimulatedPower:
    name: str = "simulated"
    calls: list[PowerAction] = field(default_factory=list)

    async def can(self, action: PowerAction) -> str:
        return "yes"

    async def run(self, action: PowerAction) -> None:
        log.warning("simulated %s: the computer stays on", action)
        self.calls.append(action)


def create_power(adapter: str, device_mode: str) -> PowerAdapter:
    """Only a BMO in device mode can really turn itself off; anywhere else it is simulated
    (a development computer is never powered off by BMO)."""
    if device_mode != "device" or adapter == "simulated":
        return SimulatedPower()
    return SystemdPower()
