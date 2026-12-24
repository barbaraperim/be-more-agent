"""Turning BMO off (or restarting it) without losing anything (docs/power.md).

Two steps, both from BMO's own screen: ``request`` returns a one-time token (valid
``TOKEN_TTL_S``), shown as the confirmation dialog; ``confirm`` with that token runs the
shutdown. Voice and the assistant can only open the dialog: confirming takes a button.

The shutdown is a list of steps, each with a timeout. A failing optional step is logged and
skipped (BMO still turns off); a failing critical step (blocking new work, flushing data to
the card) aborts and BMO goes back to normal. If the power command itself fails, it is tried
once more, then BMO goes back to normal and says so. Nothing is deleted: no credentials,
no accounts, no saved networks.
"""

from __future__ import annotations

import asyncio
import logging
import secrets
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any, Literal

from app.power.adapter import PowerAction, PowerAdapter, PowerError, SimulatedPower

log = logging.getLogger(__name__)

TOKEN_TTL_S = 30.0
Phase = Literal["idle", "running", "failed", "done"]


@dataclass(frozen=True)
class Step:
    name: str
    run: Callable[[], Awaitable[Any]]
    timeout_s: float
    critical: bool = False


class PowerService:
    def __init__(
        self,
        adapter: PowerAdapter,
        steps: Callable[[PowerAction], list[Step]],
        *,
        set_shutting_down: Callable[[bool], Awaitable[None]],
        on_failed: Callable[[PowerAction], Awaitable[None]] | None = None,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        retry_after_s: float = 1.0,
        simulated_wake_s: float = 6.0,
    ) -> None:
        self.adapter = adapter
        self._steps = steps
        self._set_shutting_down = set_shutting_down
        self._on_failed = on_failed
        self._clock = clock
        self._sleep = sleep
        self._retry_after_s = retry_after_s
        self._simulated_wake_s = simulated_wake_s
        self._pending: tuple[str, PowerAction, float] | None = None
        self._lock = asyncio.Lock()
        self.phase: Phase = "idle"
        self.action: PowerAction | None = None
        self.report: list[dict[str, Any]] = []
        self.error: str | None = None

    @property
    def simulated(self) -> bool:
        return isinstance(self.adapter, SimulatedPower)

    def status(self) -> dict[str, Any]:
        return {
            "phase": self.phase,
            "action": self.action,
            "steps": self.report,
            "error": self.error,
            "adapter": self.adapter.name,
            "simulated": self.simulated,
        }

    def request(self, action: PowerAction) -> dict[str, Any]:
        """The confirmation dialog opens: a fresh token replaces any earlier one."""
        token = secrets.token_urlsafe(16)
        self._pending = (token, action, self._clock() + TOKEN_TTL_S)
        return {"token": token, "action": action, "expiresInS": int(TOKEN_TTL_S)}

    def cancel_request(self) -> None:
        self._pending = None

    def _take(self, token: str) -> PowerAction | None:
        pending, self._pending = self._pending, None  # single use, even when wrong
        if pending is None:
            return None
        expected, action, deadline = pending
        if self._clock() > deadline or not secrets.compare_digest(expected, token):
            return None
        return action

    async def confirm(self, token: str) -> dict[str, Any]:
        if self._lock.locked():
            return {"ok": False, "error": "busy"}
        action = self._take(token)
        if action is None:
            return {"ok": False, "error": "not_confirmed"}
        async with self._lock:
            return await self._shutdown(action)

    async def _shutdown(self, action: PowerAction) -> dict[str, Any]:
        self.phase, self.action, self.report, self.error = "running", action, [], None
        log.warning("%s requested from the screen", action)
        try:
            await asyncio.wait_for(self._set_shutting_down(True), 5.0)
        except Exception as exc:
            log.exception("could not block new work")
            return await self._abort(action, "block", exc)
        self.report.append({"name": "block", "ok": True})
        for step in self._steps(action):
            started = self._clock()
            try:
                await asyncio.wait_for(step.run(), step.timeout_s)
            except Exception as exc:  # noqa: BLE001 - every failure is reported, none escapes
                failure = "timeout" if isinstance(exc, asyncio.TimeoutError) else type(exc).__name__
                self.report.append({"name": step.name, "ok": False, "error": failure})
                log.warning("shutdown step %s failed: %s", step.name, failure)
                if step.critical:
                    return await self._abort(action, step.name, exc)
                continue
            self.report.append(
                {"name": step.name, "ok": True, "s": round(self._clock() - started, 2)}
            )
        for attempt in (1, 2):
            try:
                await self.adapter.run(action)
                break
            except PowerError as exc:
                log.error("%s failed (attempt %d): %s", action, attempt, exc)
                if attempt == 2:
                    return await self._abort(action, "power", exc)
                await self._sleep(self._retry_after_s)
        self.report.append({"name": "power", "ok": True})
        self.phase = "done"
        if self.simulated:
            asyncio.get_running_loop().create_task(self._wake_simulated())
        return {"ok": True, **self.status()}

    async def _abort(self, action: PowerAction, step: str, exc: BaseException) -> dict[str, Any]:
        self.phase = "failed"
        self.error = f"{step}_failed"
        try:
            await self._set_shutting_down(False)
        except Exception:
            log.exception("could not leave the shutdown mode")
        if self._on_failed is not None:
            try:
                await self._on_failed(action)
            except Exception:
                log.exception("power failure notice failed")
        return {"ok": False, "error": self.error, **self.status()}

    async def _wake_simulated(self) -> None:
        """Development: the computer stays on, so BMO 'wakes up' after a moment."""
        await self._sleep(self._simulated_wake_s)
        if self.phase == "done":
            self.phase = "idle"
            await self._set_shutting_down(False)
