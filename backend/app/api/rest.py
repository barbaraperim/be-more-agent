"""BMO resting from its own screen (``/api/rest``; docs/rest-mode.md). ``screen_only``."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict

from app.api.player import screen_only
from app.core.runtime import Runtime
from app.device.rest import REST_OPTIONS

router = APIRouter(prefix="/api/rest", tags=["rest"], dependencies=[Depends(screen_only)])


def _rt(request: Request) -> Runtime:
    return request.app.state.runtime


@router.get("")
async def rest_status(request: Request) -> dict[str, Any]:
    rt = _rt(request)
    return {
        "afterMin": rt.rest.after_min,
        "options": list(REST_OPTIONS),
        "resting": rt.assistant.state == "sleeping",
        "brightness": rt.backlight.status(),
    }


class SettingsBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    afterMin: int


@router.post("/settings")
async def rest_settings(request: Request, body: SettingsBody) -> dict[str, Any]:
    rt = _rt(request)
    try:
        rt.rest.set_after_min(body.afterMin)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="not_an_option") from exc
    return {"ok": True, "afterMin": rt.rest.after_min}


@router.post("/start")
async def rest_start(request: Request) -> dict[str, Any]:
    return {"ok": await _rt(request).start_rest()}
