"""ResourceMonitor and a lightweight policy for local inference (docs/assistant.md §5b).

Reads what Linux exposes (``/proc``, ``/sys``, ``vcgencmd`` on a Raspberry Pi) without extra
dependencies; anything unavailable is reported as ``None``, never guessed. The thresholds are
initial, unvalidated guesses (configurable), not measured Raspberry Pi targets.
"""

from __future__ import annotations

import os
import platform
import shutil
import subprocess
import time
from collections.abc import Callable
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class ResourceThresholds:
    min_free_memory_mb: int = 1200
    max_cpu_temp_c: float = 80.0
    max_cpu_percent: float = 95.0
    allow_during_game: bool = False


def _read(path: str) -> str | None:
    try:
        return Path(path).read_text()
    except OSError:
        return None


def device_label() -> dict[str, Any]:
    """Where measurements come from: a development computer or the real Raspberry Pi."""
    model = (_read("/proc/device-tree/model") or "").strip("\x00\n ")
    is_pi = "raspberry pi" in model.lower()
    return {
        "kind": "raspberry-pi" if is_pi else "computer",
        "model": model or None,
        "machine": platform.machine(),
        "system": platform.system(),
        "cpus": os.cpu_count(),
    }


class ResourceMonitor:
    def __init__(
        self,
        *,
        active_inference: Callable[[], int] = lambda: 0,
        app_mode: Callable[[], str] = lambda: "companion",
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._active = active_inference
        self._mode = app_mode
        self._clock = clock
        self._cpu_prev: tuple[int, int] | None = None
        self._throttle: tuple[float, dict[str, Any] | None] = (0.0, None)
        self.fps: float | None = None  # reported by the screen while a game runs
        self.fps_at: float | None = None
        self.device = device_label()

    # --- readers (all optional) -----------------------------------------------------------

    @staticmethod
    def memory() -> dict[str, int | None]:
        info: dict[str, int] = {}
        for line in (_read("/proc/meminfo") or "").splitlines():
            key, _, rest = line.partition(":")
            parts = rest.split()
            if parts and parts[0].isdigit():
                info[key] = int(parts[0]) // 1024  # kB -> MB
        rss = None
        for line in (_read("/proc/self/status") or "").splitlines():
            if line.startswith("VmRSS:"):
                rss = int(line.split()[1]) // 1024
        return {
            "totalMb": info.get("MemTotal"),
            "availableMb": info.get("MemAvailable"),
            "processMb": rss,
        }

    def cpu_percent(self) -> float | None:
        line = (_read("/proc/stat") or "").splitlines()[:1]
        if not line or not line[0].startswith("cpu "):
            return None
        values = [int(v) for v in line[0].split()[1:]]
        idle = values[3] + (values[4] if len(values) > 4 else 0)
        total = sum(values)
        prev = self._cpu_prev
        self._cpu_prev = (idle, total)
        if prev is None or total == prev[1]:
            return None
        return round(100.0 * (1 - (idle - prev[0]) / (total - prev[1])), 1)

    @staticmethod
    def temperature_c() -> float | None:
        raw = _read("/sys/class/thermal/thermal_zone0/temp")
        try:
            return round(int(raw.strip()) / 1000, 1) if raw else None
        except ValueError:
            return None

    def throttling(self) -> dict[str, Any] | None:
        """Raspberry Pi only (``vcgencmd get_throttled``), cached for 10 s."""
        at, cached = self._throttle
        if self._clock() - at < 10:
            return cached
        result: dict[str, Any] | None = None
        if shutil.which("vcgencmd"):
            try:
                out = subprocess.run(
                    ["vcgencmd", "get_throttled"], capture_output=True, text=True, timeout=2
                ).stdout
                value = int(out.strip().split("=")[1], 16)
                result = {
                    "raw": hex(value),
                    "throttledNow": bool(value & 0x4),
                    "underVoltageNow": bool(value & 0x1),
                    "softTempLimitNow": bool(value & 0x8),
                }
            except (OSError, ValueError, IndexError, subprocess.SubprocessError):
                result = None
        self._throttle = (self._clock(), result)
        return result

    def report_fps(self, fps: float) -> None:
        self.fps = round(fps, 1)
        self.fps_at = self._clock()

    def sample(self) -> dict[str, Any]:
        fps = self.fps if self.fps_at and self._clock() - self.fps_at < 15 else None
        return {
            "memory": self.memory(),
            "cpuPercent": self.cpu_percent(),
            "temperatureC": self.temperature_c(),
            "throttling": self.throttling(),
            "activeInference": self._active(),
            "appMode": self._mode(),
            "gameFps": fps,
            "device": self.device,
        }


class ResourcePolicy:
    """Whether local inference may start now (and why not)."""

    def __init__(self, monitor: ResourceMonitor, thresholds: ResourceThresholds) -> None:
        self.monitor = monitor
        self.thresholds = thresholds

    def can_run_local(self, app_mode: str) -> tuple[bool, str]:
        th = self.thresholds
        if app_mode == "game" and not th.allow_during_game:
            return False, "o jogo está aberto (o modelo local não disputa CPU com o RPG)"
        mem = self.monitor.memory()
        free = mem.get("availableMb")
        if free is not None and free < th.min_free_memory_mb:
            return False, f"memória livre baixa ({free} MB < {th.min_free_memory_mb} MB)"
        temp = self.monitor.temperature_c()
        if temp is not None and temp >= th.max_cpu_temp_c:
            return False, f"CPU quente ({temp} °C)"
        throttled = self.monitor.throttling()
        if throttled and throttled.get("throttledNow"):
            return False, "a CPU está limitada (throttling)"
        return True, "ok"

    def describe(self) -> dict[str, Any]:
        return asdict(self.thresholds)
