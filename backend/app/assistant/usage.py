"""Local accounting of AI usage, and the local budget (docs/assistant.md §6).

The limits are this app's own policy. They say nothing about the provider's real quota.
Counters are kept per day in a small JSON file under ``data/assistant/`` (git-ignored).
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from collections.abc import Callable
from dataclasses import asdict, dataclass
from datetime import date, datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

log = logging.getLogger(__name__)

KEEP_DAYS = 62


@dataclass
class DayUsage:
    requests: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    image_requests: int = 0
    errors: int = 0
    rate_limits: int = 0
    latency_ms_total: int = 0
    latency_samples: int = 0


class AIUsageManager:
    def __init__(
        self,
        path: Path | None,
        *,
        daily_limit: int,
        min_interval_ms: int,
        timezone: str,
        clock: Callable[[], float] = time.monotonic,
        today: Callable[[], date] | None = None,
    ) -> None:
        self._path = path
        self.daily_limit = daily_limit  # 0 = unlimited (only with paid usage allowed)
        self._min_interval = min_interval_ms / 1000
        self._clock = clock
        tz = ZoneInfo(timezone)
        self._today = today or (lambda: datetime.now(tz).date())
        self._days: dict[str, DayUsage] = {}
        self._last_request: float | None = None
        self.last_latency_ms: int | None = None
        self.last_error: dict[str, str] | None = None
        self._load()

    # --- persistence ---------------------------------------------------------------------

    def _load(self) -> None:
        if self._path is None or not self._path.is_file():
            return
        try:
            raw = json.loads(self._path.read_text())
            self._days = {k: DayUsage(**v) for k, v in raw.get("days", {}).items()}
        except (ValueError, TypeError) as exc:
            log.warning("usage file unreadable, starting from zero: %s", exc)

    def _save(self) -> None:
        if self._path is None:
            return
        keys = sorted(self._days)[-KEEP_DAYS:]
        self._days = {k: self._days[k] for k in keys}
        self._path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self._path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"days": {k: asdict(v) for k, v in self._days.items()}}))
        tmp.replace(self._path)

    def _day(self) -> DayUsage:
        return self._days.setdefault(self._today().isoformat(), DayUsage())

    # --- policy --------------------------------------------------------------------------

    def remaining_today(self) -> int | None:
        if self.daily_limit == 0:
            return None
        return max(0, self.daily_limit - self._day().requests)

    def allowed(self) -> bool:
        remaining = self.remaining_today()
        return remaining is None or remaining > 0

    async def throttle(self) -> None:
        """Wait so consecutive requests are at least ``min_interval`` apart."""
        if self._last_request is not None:
            wait = self._min_interval - (self._clock() - self._last_request)
            if wait > 0:
                await asyncio.sleep(wait)
        self._last_request = self._clock()

    # --- recording -----------------------------------------------------------------------

    def record_request(
        self,
        *,
        latency_ms: int,
        input_tokens: int | None,
        output_tokens: int | None,
        images: int = 0,
    ) -> None:
        d = self._day()
        d.requests += 1
        d.input_tokens += input_tokens or 0
        d.output_tokens += output_tokens or 0
        d.image_requests += 1 if images else 0
        d.latency_ms_total += latency_ms
        d.latency_samples += 1
        self.last_latency_ms = latency_ms
        self._save()

    def record_error(self, kind: str, detail: str) -> None:
        d = self._day()
        d.errors += 1
        if kind == "rate_limit":
            d.rate_limits += 1
        # Failed calls still count against the budget: they reached (or tried) the provider.
        if kind not in ("not_configured", "budget"):
            d.requests += 1
        self.last_error = {"kind": kind, "detail": detail[:500]}
        self._save()

    # --- reporting -----------------------------------------------------------------------

    def snapshot(self) -> dict[str, Any]:
        today = self._today()
        day = self._days.get(today.isoformat(), DayUsage())
        month = DayUsage()
        prefix = today.strftime("%Y-%m")
        for key, d in self._days.items():
            if key.startswith(prefix):
                for f in month.__dataclass_fields__:
                    setattr(month, f, getattr(month, f) + getattr(d, f))

        def view(d: DayUsage) -> dict[str, Any]:
            avg = d.latency_ms_total // d.latency_samples if d.latency_samples else None
            return {
                "requests": d.requests,
                "inputTokens": d.input_tokens,
                "outputTokens": d.output_tokens,
                "imageRequests": d.image_requests,
                "errors": d.errors,
                "rateLimits": d.rate_limits,
                "avgLatencyMs": avg,
            }

        return {
            "today": view(day),
            "month": view(month),
            "dailyLimit": self.daily_limit or None,
            "remainingToday": self.remaining_today(),
            "lastLatencyMs": self.last_latency_ms,
            "lastError": self.last_error,
        }
