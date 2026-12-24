"""Turning BMO off from its own screen (``/api/power``; docs/power.md).

Only BMO's own screen may call these (``screen_only``: loopback, the ``X-BMO-Local`` header,
no foreign Origin), never the network or another web page. Outside device mode the adapter
is simulated: a development computer is never powered off. ``request`` opens the dialog and
returns a one-time token; only ``confirm`` with it, after a button press, turns BMO off.
"""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field

from app.api.player import screen_only
from app.core.runtime import Runtime

router = APIRouter(prefix="/api/power", tags=["power"], dependencies=[Depends(screen_only)])


def _rt(request: Request) -> Runtime:
    return request.app.state.runtime


@router.get("/status")
async def power_status(request: Request) -> dict[str, Any]:
    rt = _rt(request)
    return {**rt.power.status(), "allowed": await rt.power.adapter.can("poweroff")}


class RequestBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["poweroff", "reboot"]


@router.post("/request")
async def power_request(request: Request, body: RequestBody) -> dict[str, Any]:
    return _rt(request).power.request(body.action)


@router.post("/cancel")
async def power_cancel(request: Request) -> dict[str, bool]:
    _rt(request).power.cancel_request()
    return {"ok": True}


class ConfirmBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(min_length=1, max_length=64)


@router.post("/confirm")
async def power_confirm(request: Request, body: ConfirmBody) -> dict[str, Any]:
    return await _rt(request).power.confirm(body.token)
