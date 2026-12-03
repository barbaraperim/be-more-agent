"""Tool registry: the only way the model can make BMO *do* something.

The model may request a call; the backend validates the arguments against a strict Pydantic
model, checks capabilities, runs a fixed handler with a timeout, and reports the real result.
No tool runs shell commands or touches paths chosen by the model. Milestone 1 ships only
harmless tools; more arrive with their features (alarms, music, game, memory, camera).
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, ValidationError

from app.assistant.types import ToolSpec

log = logging.getLogger(__name__)

SideEffect = Literal["none", "device", "persistent"]
Permission = Literal["always", "opt_in"]


class ToolArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")


@dataclass(frozen=True)
class ToolContext:
    """What handlers may use. Built by the orchestrator for every call."""

    set_expression: Callable[[str], Awaitable[None]]
    device_status: Callable[[], dict[str, Any]]
    timezone: str
    now: Callable[[], datetime] = field(default=lambda: datetime.now().astimezone())


Handler = Callable[[Any, ToolContext], Awaitable[dict[str, Any]]]


@dataclass(frozen=True)
class ToolDefinition:
    name: str
    description: str
    args: type[ToolArgs]
    handler: Handler
    side_effect: SideEffect = "none"
    permission: Permission = "always"
    required_capabilities: frozenset[str] = frozenset()
    timeout_s: float = 5.0

    def spec(self) -> ToolSpec:
        schema = self.args.model_json_schema()
        schema.pop("title", None)
        return ToolSpec(name=self.name, description=self.description, parameters=schema)


@dataclass(frozen=True)
class ToolOutcome:
    ok: bool
    status: Literal["completed", "invalid_arguments", "unavailable", "failed", "timeout"]
    data: dict[str, Any]
    arguments: dict[str, Any]  # validated (or raw, if invalid)
    duration_ms: int


class ToolRegistry:
    def __init__(self, tools: list[ToolDefinition] | None = None) -> None:
        self._tools: dict[str, ToolDefinition] = {}
        for t in tools or []:
            self.register(t)

    def register(self, tool: ToolDefinition) -> None:
        if tool.name in self._tools:
            raise ValueError(f"duplicate tool: {tool.name}")
        self._tools[tool.name] = tool

    def get(self, name: str) -> ToolDefinition | None:
        return self._tools.get(name)

    def available(
        self, capabilities: set[str], opted_in: set[str] | None = None
    ) -> list[ToolDefinition]:
        """Only tools that can run here and now are shown to the model."""
        opted_in = opted_in or set()
        return [
            t
            for t in self._tools.values()
            if t.required_capabilities <= capabilities
            and (t.permission == "always" or t.name in opted_in)
        ]

    async def execute(
        self,
        name: str,
        raw_args: dict[str, Any],
        ctx: ToolContext,
        *,
        capabilities: set[str],
        opted_in: set[str] | None = None,
        fail: bool = False,
    ) -> ToolOutcome:
        start = time.monotonic()

        def done(status: Any, ok: bool, data: dict[str, Any], args: dict[str, Any]) -> ToolOutcome:
            ms = int((time.monotonic() - start) * 1000)
            return ToolOutcome(ok=ok, status=status, data=data, arguments=args, duration_ms=ms)

        tool = self._tools.get(name)
        if tool is None:
            return done("unavailable", False, {"error": "unknown_tool"}, raw_args)
        if tool not in self.available(capabilities, opted_in):
            return done("unavailable", False, {"error": "unavailable_here"}, raw_args)
        try:
            args = tool.args.model_validate(raw_args)
        except ValidationError as exc:
            errors = [f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors()][:3]
            return done(
                "invalid_arguments",
                False,
                {"error": "invalid_arguments", "details": errors},
                raw_args,
            )
        validated = args.model_dump()
        if fail:
            return done("failed", False, {"error": "simulated_failure"}, validated)
        try:
            data = await asyncio.wait_for(tool.handler(args, ctx), tool.timeout_s)
        except asyncio.TimeoutError:
            return done("timeout", False, {"error": "timeout"}, validated)
        except Exception:
            log.exception("tool %s failed", name)
            return done("failed", False, {"error": "failed"}, validated)
        return done("completed", True, data, validated)


# --- Milestone 1 tools ------------------------------------------------------------------

WEEKDAYS = [
    "segunda-feira",
    "terça-feira",
    "quarta-feira",
    "quinta-feira",
    "sexta-feira",
    "sábado",
    "domingo",
]


class NoArgs(ToolArgs):
    pass


async def _current_time(_: NoArgs, ctx: ToolContext) -> dict[str, Any]:
    now = ctx.now().astimezone(ZoneInfo(ctx.timezone))
    return {
        "time": now.strftime("%H:%M"),
        "date": now.strftime("%d/%m/%Y"),
        "weekday": WEEKDAYS[now.weekday()],
        "timezone": ctx.timezone,
    }


ToolExpression = Literal["neutral", "happy", "sad", "surprised", "sleepy", "confused"]


class SetExpressionArgs(ToolArgs):
    expression: ToolExpression


async def _set_expression(args: SetExpressionArgs, ctx: ToolContext) -> dict[str, Any]:
    await ctx.set_expression(args.expression)
    return {"expression": args.expression}


async def _device_status(_: NoArgs, ctx: ToolContext) -> dict[str, Any]:
    return ctx.device_status()


def default_tools() -> list[ToolDefinition]:
    return [
        ToolDefinition(
            name="get_current_time",
            description="Retorna a data e a hora atuais no fuso horário do aparelho.",
            args=NoArgs,
            handler=_current_time,
        ),
        ToolDefinition(
            name="set_expression",
            description=(
                "Muda a expressão do rosto do BMO na tela. Use quando a conversa pedir "
                "uma reação visível (alegria, surpresa, sono...)."
            ),
            args=SetExpressionArgs,
            handler=_set_expression,
            side_effect="device",
        ),
        ToolDefinition(
            name="get_device_status",
            description=(
                "Retorna o estado do aparelho: conectividade, bateria (se disponível), "
                "câmera, microfone e se há um jogo aberto."
            ),
            args=NoArgs,
            handler=_device_status,
        ),
    ]
