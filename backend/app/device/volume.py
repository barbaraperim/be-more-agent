"""BMO's speaker volume from its own screen (Configurações → Volume; ``/api/volume``).

The system's volume, not one app's: PipeWire's default output (``wpctl``), so BMO's voice,
the game, the music and Spotify all follow it. ``SimulatedVolume`` (development, browser mode)
only remembers the number: a development computer's volume is never touched by BMO.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from typing import Protocol

from app.power.adapter import PowerError, Runner, run_process

log = logging.getLogger(__name__)

SINK = "@DEFAULT_AUDIO_SINK@"
STEP = 10
_VOLUME = re.compile(r"Volume:\s*([0-9.]+)")


class VolumeError(Exception):
    pass


@dataclass
class VolumeState:
    percent: int
    muted: bool


class VolumeAdapter(Protocol):
    name: str

    async def get(self) -> VolumeState: ...

    async def set(self, percent: int) -> VolumeState: ...


def clamp(percent: int) -> int:
    return max(0, min(100, int(percent)))


@dataclass
class WpctlVolume:
    run_cmd: Runner = run_process
    name: str = "wpctl"

    async def _run(self, *args: str) -> str:
        try:
            code, out, err = await self.run_cmd(["wpctl", *args], 5.0)
        except (OSError, PowerError) as exc:
            raise VolumeError("wpctl unavailable") from exc
        if code != 0:
            raise VolumeError(err.strip()[:200] or f"exit {code}")
        return out

    async def get(self) -> VolumeState:
        # "Volume: 0.40" or "Volume: 0.40 [MUTED]"
        out = await self._run("get-volume", SINK)
        m = _VOLUME.search(out)
        if not m:
            raise VolumeError("unexpected wpctl output")
        return VolumeState(clamp(round(float(m.group(1)) * 100)), "MUTED" in out)

    async def set(self, percent: int) -> VolumeState:
        p = clamp(percent)
        # -l 1.0: never above 100% (PipeWire allows boosting, which distorts the little speaker)
        await self._run("set-volume", "-l", "1.0", SINK, f"{p / 100:.2f}")
        # choosing a volume above zero also unmutes (a muted BMO would look broken)
        await self._run("set-mute", SINK, "1" if p == 0 else "0")
        return VolumeState(p, p == 0)


@dataclass
class SimulatedVolume:
    percent: int = 80
    name: str = "simulated"

    async def get(self) -> VolumeState:
        return VolumeState(self.percent, self.percent == 0)

    async def set(self, percent: int) -> VolumeState:
        self.percent = clamp(percent)
        log.info("simulated volume: %d%%", self.percent)
        return await self.get()


def create_volume(adapter: str, device_mode: str) -> VolumeAdapter:
    """ "auto": the real speaker (wpctl) in device mode, a simulation anywhere else; "wpctl"
    forces the real one (a Pi run with ``make dev``)."""
    if adapter == "wpctl" or (adapter == "auto" and device_mode == "device"):
        return WpctlVolume()
    return SimulatedVolume()
