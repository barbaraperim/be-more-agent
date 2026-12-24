"""Wi-Fi from BMO's screen (``/api/network``; docs/network.md). Only BMO's own screen may
call these (``screen_only``): never the network, never another web page. A password is
passed straight to NetworkManager and never stored, logged or returned."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, ValidationError

from app.api.player import screen_only
from app.core.runtime import Runtime

router = APIRouter(prefix="/api/network", tags=["network"], dependencies=[Depends(screen_only)])


def _rt(request: Request) -> Runtime:
    return request.app.state.runtime


@router.get("/status")
async def network_status(request: Request) -> dict[str, Any]:
    return await _rt(request).network.status()


@router.post("/scan")
async def network_scan(request: Request) -> dict[str, Any]:
    return await _rt(request).network.scan()


class ConnectBody(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)
    ssid: str
    password: str | None = None
    hidden: bool = False


@router.post("/connect")
async def network_connect(request: Request) -> dict[str, Any]:
    # Parsed here, not by FastAPI: its 422 answer echoes the request body (the password).
    # Length and character rules live in the adapter, which answers a plain "invalid".
    try:
        body = ConnectBody.model_validate(await request.json())
    except (ValueError, ValidationError):
        return {"ok": False, "error": "invalid"}
    return await _rt(request).network.connect(body.ssid, body.password, hidden=body.hidden)


@router.post("/disconnect")
async def network_disconnect(request: Request) -> dict[str, Any]:
    return await _rt(request).network.disconnect()


class ForgetBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ssid: str


@router.post("/forget")
async def network_forget(request: Request, body: ForgetBody) -> dict[str, Any]:
    return await _rt(request).network.forget(body.ssid)
