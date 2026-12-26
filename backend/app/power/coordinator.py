"""Turning BMO off (or restarting it) without losing anything (docs/power.md).

Two steps, both from BMO's own screen: ``request`` returns a one-time token (valid
``TOKEN_TTL_S``), shown as the confirmation dialog; ``confirm`` with that token runs the
shutdown. Voice and the assistant can only open the dialog: confirming takes a button. An
expired token is reported as such (``expired``) and never renewed: the screen asks again.

The shutdown runs in its own task, not in the HTTP request: a screen that disconnects or a
request that is cancelled does not stop a confirmed shutdown halfway. If the task itself is
cancelled, or anything unexpected fails, *before* the operating system accepted the power
command, BMO leaves the shutdown mode and can try again; once the command was accepted,
nothing tries to wake it back up.

Phases: ``idle``, ``running`` (``step`` says which: ``block``, the steps, ``power``),
``accepted`` (the operating system took the command) and ``failed`` (recoverable).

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

from app.power.adapter import PowerAction, PowerAdapter, SimulatedPower

log = logging.getLogger(__name__)

TOKEN_TTL_S = 30.0
Phase = Literal["idle", "running", "accepted", "failed"]


@dataclass(frozen=True)
class Step:
    name: str
    run: Callable[[], Awaitable[Any]]
    timeout_s: float
    critical: bool = False


class _Abort(Exception):
    """A critical step or the power command failed: leave the shutdown mode."""

    def __init__(self, step: str) -> None:
        super().__init__(step)
        self.step = step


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
        self._task: asyncio.Task[dict[str, Any]] | None = None
        self.phase: Phase = "idle"
        self.step: str | None = None
        self.action: PowerAction | None = None
        self.report: list[dict[str, Any]] = []
        self.error: str | None = None

    @property
    def simulated(self) -> bool:
        return isinstance(self.adapter, SimulatedPower)

    @property
    def busy(self) -> bool:
        return self.phase in ("running", "accepted")

    def status(self) -> dict[str, Any]:
        return {
            "phase": self.phase,
            "step": self.step,
            "action": self.action,
            "steps": self.report,
            "error": self.error,
            "awaitingConfirmation": self._pending is not None and self._clock() <= self._pending[2],
            "adapter": self.adapter.name,
            "simulated": self.simulated,
        }

    def request(self, action: PowerAction) -> dict[str, Any]:
        """The confirmation dialog opens: a fresh token replaces any earlier one."""
        if self.busy:
            return {"ok": False, "error": "busy"}
        token = secrets.token_urlsafe(16)
        self._pending = (token, action, self._clock() + TOKEN_TTL_S)
        return {"ok": True, "token": token, "action": action, "expiresInS": int(TOKEN_TTL_S)}

    def cancel_request(self) -> None:
        self._pending = None

    def _take(self, token: str) -> tuple[PowerAction | None, str | None]:
        pending, self._pending = self._pending, None  # single use, even when wrong
        if pending is None:
            return None, "not_confirmed"
        expected, action, deadline = pending
        if self._clock() > deadline:
            return None, "expired"
        if not secrets.compare_digest(expected, token):
            return None, "not_confirmed"
        return action, None

    async def confirm(self, token: str) -> dict[str, Any]:
        if self.busy:
            return {"ok": False, "error": "busy"}
        action, problem = self._take(token)
        if action is None:
            return {"ok": False, "error": problem}
        self.phase, self.step, self.action, self.report, self.error = (
            "running",
            "block",
            action,
            [],
            None,
        )
        self._task = asyncio.get_running_loop().create_task(self._run(action))
        # The request may go away (screen reloaded, client gone): the task keeps going.
        return await asyncio.shield(self._task)

    async def wait(self) -> dict[str, Any] | None:
        """The running shutdown's result (tests, the runtime on exit)."""
        return await self._task if self._task is not None else None

    async def _run(self, action: PowerAction) -> dict[str, Any]:
        log.warning("%s requested from the screen", action)
        try:
            await self._shutdown(action)
        except _Abort as exc:
            return await self._abort(action, f"{exc.step}_failed")
        except asyncio.CancelledError:
            if self.phase != "accepted":
                log.warning("%s cancelled during %s", action, self.step)
                await self._abort(action, "cancelled")
            raise  # never swallowed
        except Exception:
            log.exception("%s failed unexpectedly during %s", action, self.step)
            if self.phase == "accepted":
                return {"ok": True, **self.status()}
            return await self._abort(action, "unexpected")
        if self.simulated:
            asyncio.get_running_loop().create_task(self._wake_simulated())
        return {"ok": True, **self.status()}

    async def _shutdown(self, action: PowerAction) -> None:
        try:
            await asyncio.wait_for(self._set_shutting_down(True), 5.0)
        except Exception as exc:
            log.error("could not block new work: %r", exc)
            raise _Abort("block") from exc
        self.report.append({"name": "block", "ok": True})
        for step in self._steps(action):
            self.step = step.name
            started = self._clock()
            try:
                await asyncio.wait_for(step.run(), step.timeout_s)
            except Exception as exc:  # noqa: BLE001 - every failure is reported
                failure = "timeout" if isinstance(exc, asyncio.TimeoutError) else type(exc).__name__
                self.report.append({"name": step.name, "ok": False, "error": failure})
                log.warning("shutdown step %s failed: %s", step.name, failure)
                if step.critical:
                    raise _Abort(step.name) from exc
                continue
            self.report.append(
                {"name": step.name, "ok": True, "s": round(self._clock() - started, 2)}
            )
        self.step = "power"
        for attempt in (1, 2):
            try:
                await self.adapter.run(action)
                break
            except Exception as exc:  # noqa: BLE001 - PowerError or anything unexpected
                log.error("%s failed (attempt %d): %r", action, attempt, exc)
                if attempt == 2:
                    raise _Abort("power") from exc
                await self._sleep(self._retry_after_s)
        # The operating system took the command: from here on, nothing wakes BMO back up.
        self.phase = "accepted"
        self.report.append({"name": "power", "ok": True})

    async def _abort(self, action: PowerAction, error: str) -> dict[str, Any]:
        self.phase = "failed"
        self.error = error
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
        await asyncio.sleep(self._simulated_wake_s)
        if self.phase == "accepted":
            self.phase, self.step = "idle", None
            await self._set_shutting_down(False)
