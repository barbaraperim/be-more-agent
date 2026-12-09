"""Alarms and timers: created by deterministic code, persisted locally, fired by a scheduler.

The model only *asks* for an alarm through a validated tool; this module computes the time in
the configured timezone, stores it, and rings it later on its own: nothing depends on the
model remembering anything. Works offline. While an alarm rings, the screen shows it and plays
a sound (Browser Mode); any button on BMO's face, or a tap, stops it. A game is never closed.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import re
import sqlite3
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Literal
from zoneinfo import ZoneInfo

log = logging.getLogger(__name__)

AlarmKind = Literal["alarm", "timer"]
AlarmStatus = Literal["scheduled", "ringing", "done", "cancelled", "missed"]
EndReason = Literal["stopped", "timeout", "cancelled", "missed"]

MAX_ACTIVE = 20
MAX_AHEAD = timedelta(days=31)
MIN_TIMER_S = 5
MAX_TIMER_S = 24 * 3600
# Alarms that came due while the device was off ring on start if they are this recent.
LATE_GRACE = timedelta(minutes=10)
HHMM = re.compile(r"^([01]?\d|2[0-3]):([0-5]\d)$")

WEEKDAYS = [
    "segunda-feira",
    "terça-feira",
    "quarta-feira",
    "quinta-feira",
    "sexta-feira",
    "sábado",
    "domingo",
]


class AlarmError(Exception):
    """A request that cannot become an alarm. ``code`` is shown to the model."""

    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(f"{code}: {detail}")
        self.code = code
        self.detail = detail


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds")


def _parse(s: str | None) -> datetime | None:
    return datetime.fromisoformat(s) if s else None


def resolve_alarm_time(hhmm: str, day: str | None, now: datetime, tz: ZoneInfo) -> datetime:
    """``hhmm`` at ``day`` (YYYY-MM-DD) in ``tz``; without a day, the next time it happens."""
    m = HHMM.match(hhmm.strip())
    if not m:
        raise AlarmError("invalid_time", "use HH:MM (24 h)")
    at = time(int(m.group(1)), int(m.group(2)))
    local_now = now.astimezone(tz)
    if day:
        try:
            d = date.fromisoformat(day)
        except ValueError as exc:
            raise AlarmError("invalid_date", "use YYYY-MM-DD") from exc
        when = datetime.combine(d, at, tz)
        if when <= local_now:
            raise AlarmError("in_the_past", when.strftime("%d/%m/%Y %H:%M"))
    else:
        when = datetime.combine(local_now.date(), at, tz)
        if when <= local_now:
            when = datetime.combine(local_now.date() + timedelta(days=1), at, tz)
    if when - local_now > MAX_AHEAD:
        raise AlarmError("too_far", "até 31 dias")
    return when


@dataclass
class AlarmCallbacks:
    """How the service reaches the rest of the device."""

    ringing: Callable[[dict[str, Any]], Awaitable[None]]
    stopped: Callable[[dict[str, Any], str], Awaitable[None]]


class AlarmService:
    def __init__(
        self,
        conn: sqlite3.Connection,
        *,
        timezone_name: str,
        callbacks: AlarmCallbacks | None = None,
        ring_seconds: float = 120.0,
        now: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
    ) -> None:
        self._db = conn
        self.tz = ZoneInfo(timezone_name)
        self.callbacks = callbacks
        self.ring_seconds = ring_seconds
        self._now = now
        self._wake = asyncio.Event()
        self._task: asyncio.Task[None] | None = None

    # --- views -----------------------------------------------------------------------------

    def view(self, r: sqlite3.Row | dict[str, Any]) -> dict[str, Any]:
        fire = _parse(r["fire_at"])
        assert fire is not None
        local = fire.astimezone(self.tz)
        now_local = self._now().astimezone(self.tz)
        days = (local.date() - now_local.date()).days
        day_word = {0: "hoje", 1: "amanhã"}.get(days, WEEKDAYS[local.weekday()])
        return {
            "id": r["id"],
            "kind": r["kind"],
            "label": r["label"],
            "status": r["status"],
            "fireAt": r["fire_at"],
            "time": local.strftime("%H:%M"),
            "date": local.strftime("%d/%m/%Y"),
            "day": day_word,
            "durationSeconds": r["duration_s"],
            "secondsLeft": max(0, int((fire - self._now()).total_seconds())),
            "endReason": r["end_reason"],
        }

    def get(self, alarm_id: str) -> dict[str, Any] | None:
        r = self._db.execute("SELECT * FROM alarms WHERE id = ?", (alarm_id,)).fetchone()
        return self.view(r) if r else None

    def active(self, kind: AlarmKind | None = None) -> list[dict[str, Any]]:
        sql = "SELECT * FROM alarms WHERE status IN ('scheduled', 'ringing')"
        args: tuple[Any, ...] = ()
        if kind:
            sql += " AND kind = ?"
            args = (kind,)
        rows = self._db.execute(sql + " ORDER BY fire_at", args)
        return [self.view(r) for r in rows]

    def recent(self, limit: int = 20) -> list[dict[str, Any]]:
        rows = self._db.execute(
            "SELECT * FROM alarms WHERE status NOT IN ('scheduled', 'ringing') "
            "ORDER BY COALESCE(ended_at, fire_at) DESC LIMIT ?",
            (limit,),
        )
        return [self.view(r) for r in rows]

    def ringing(self) -> list[dict[str, Any]]:
        return [a for a in self.active() if a["status"] == "ringing"]

    # --- creating and cancelling ---------------------------------------------------------

    def _insert(self, kind: AlarmKind, fire: datetime, label: str, duration: int | None) -> str:
        count = self._db.execute(
            "SELECT COUNT(*) FROM alarms WHERE status = 'scheduled'"
        ).fetchone()[0]
        if count >= MAX_ACTIVE:
            raise AlarmError("too_many", f"máximo de {MAX_ACTIVE}")
        aid = uuid.uuid4().hex[:8]
        self._db.execute(
            "INSERT INTO alarms (id, kind, label, fire_at, duration_s, status, created_at) "
            "VALUES (?, ?, ?, ?, ?, 'scheduled', ?)",
            (aid, kind, " ".join(label.split())[:60], _iso(fire), duration, _iso(self._now())),
        )
        self._wake.set()
        return aid

    def create_alarm(self, hhmm: str, day: str | None = None, label: str = "") -> dict[str, Any]:
        when = resolve_alarm_time(hhmm, day, self._now(), self.tz)
        aid = self._insert("alarm", when, label, None)
        return self.get(aid) or {}

    def create_timer(self, seconds: int, label: str = "") -> dict[str, Any]:
        if not MIN_TIMER_S <= seconds <= MAX_TIMER_S:
            raise AlarmError("invalid_duration", f"entre {MIN_TIMER_S} s e 24 h")
        fire = self._now() + timedelta(seconds=seconds)
        aid = self._insert("timer", fire, label, seconds)
        return self.get(aid) or {}

    async def cancel(self, alarm_id: str) -> dict[str, Any] | None:
        r = self._db.execute("SELECT * FROM alarms WHERE id = ?", (alarm_id,)).fetchone()
        if r is None or r["status"] not in ("scheduled", "ringing"):
            return None
        if r["status"] == "ringing":
            await self.stop_ringing(alarm_id, "cancelled")
        else:
            self._end(alarm_id, "cancelled", "cancelled")
        self._wake.set()
        return self.get(alarm_id)

    def _end(self, alarm_id: str, status: AlarmStatus, reason: EndReason) -> None:
        self._db.execute(
            "UPDATE alarms SET status = ?, end_reason = ?, ended_at = ? WHERE id = ?",
            (status, reason, _iso(self._now()), alarm_id),
        )

    async def stop_ringing(self, alarm_id: str | None = None, reason: EndReason = "stopped") -> int:
        """Stop one ringing alarm (or all). Returns how many stopped."""
        stopped = 0
        for a in self.ringing():
            if alarm_id and a["id"] != alarm_id:
                continue
            self._end(a["id"], "done", reason)
            stopped += 1
            if self.callbacks:
                await self.callbacks.stopped(self.get(a["id"]) or a, reason)
        return stopped

    # --- scheduling ------------------------------------------------------------------------

    async def check(self) -> None:
        """Ring what is due and time out what rang too long. Called by the loop (and tests)."""
        now = self._now()
        for r in self._db.execute("SELECT * FROM alarms WHERE status = 'ringing'").fetchall():
            rang = _parse(r["rang_at"]) or now
            if (now - rang).total_seconds() >= self.ring_seconds:
                await self.stop_ringing(r["id"], "timeout")
        due = self._db.execute(
            "SELECT * FROM alarms WHERE status = 'scheduled' AND fire_at <= ? ORDER BY fire_at",
            (_iso(now),),
        ).fetchall()
        for r in due:
            fire = _parse(r["fire_at"]) or now
            if now - fire > LATE_GRACE:
                log.info("alarm %s missed while BMO was off", r["id"])
                self._end(r["id"], "missed", "missed")
                continue
            self._db.execute(
                "UPDATE alarms SET status = 'ringing', rang_at = ? WHERE id = ?",
                (_iso(now), r["id"]),
            )
            log.info("%s %s ringing", r["kind"], r["id"])
            if self.callbacks:
                await self.callbacks.ringing(self.get(r["id"]) or {})

    def _next_wait(self) -> float:
        now = self._now()
        waits = [30.0]
        nxt = self._db.execute(
            "SELECT MIN(fire_at) FROM alarms WHERE status = 'scheduled'"
        ).fetchone()[0]
        if nxt:
            waits.append(((_parse(nxt) or now) - now).total_seconds())
        if self.ringing():
            waits.append(1.0)
        return max(0.05, min(waits))

    def start(self) -> None:
        self._task = asyncio.create_task(self._loop(), name="alarms")

    async def stop(self) -> None:
        task, self._task = self._task, None
        if task:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task

    async def _loop(self) -> None:
        while True:
            try:
                await self.check()
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("alarm check failed")
            self._wake.clear()
            # Woken early when an alarm is created or cancelled.
            with contextlib.suppress(asyncio.TimeoutError):
                await asyncio.wait_for(self._wake.wait(), self._next_wait())
