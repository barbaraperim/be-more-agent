"""BMO's speaker volume from its own screen (``/api/volume``; docs/raspberry-pi.md).
``screen_only``: only BMO's screen may change it."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from app.api.player import screen_only
from app.core.runtime import Runtime
from app.device.volume import STEP, VolumeError, VolumeState

router = APIRouter(prefix="/api/volume", tags=["volume"], dependencies=[Depends(screen_only)])


def _rt(request: Request) -> Runtime:
    return request.app.state.runtime


def _out(rt: Runtime, state: VolumeState) -> dict[str, Any]:
    return {
        "percent": state.percent,
        "muted": state.muted,
        "step": STEP,
        "adapter": rt.volume.name,
    }


@router.get("")
async def volume_status(request: Request) -> dict[str, Any]:
    rt = _rt(request)
    try:
        return _out(rt, await rt.volume.get())
    except VolumeError as exc:
        raise HTTPException(status_code=503, detail="volume_unavailable") from exc


class VolumeBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    percent: int = Field(ge=0, le=100)


@router.post("")
async def volume_set(request: Request, body: VolumeBody) -> dict[str, Any]:
    rt = _rt(request)
    try:
        return _out(rt, await rt.volume.set(body.percent))
    except VolumeError as exc:
        raise HTTPException(status_code=503, detail="volume_unavailable") from exc
