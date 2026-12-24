"""AI providers and local models for the development dashboard (docs/assistant.md §3, §9).

Development only (registered with the other dev routes). Changes made here last until the
backend restarts; ``.env`` stays the source of truth.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.assistant.compare import compare
from app.assistant.types import ProviderError
from app.core.runtime import Runtime

router = APIRouter(prefix="/api/dev/ai", tags=["dev"])

Provider = Literal["groq", "groq_reasoning", "gemini", "ollama", "mock", "commands"]


def _rt(request: Request) -> Runtime:
    return request.app.state.runtime


class _Body(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


@router.get("/status")
async def ai_status(request: Request) -> dict[str, Any]:
    rt = _rt(request)
    return {
        "routing": rt.provider.status(rt.controller.mode),
        "local": rt.local_models.cached_status(),
        "resources": rt.resources.sample(),
        "policy": {
            **rt.policy.describe(),
            "canRunLocal": rt.policy.can_run_local(rt.controller.mode),
        },
        "speech": {
            "stt": rt.stt.status(),
            "piper": {
                "available": rt.tts.available,
                "note": rt.tts.missing(),
                "lastMs": rt.tts.last_latency_ms,
            },
        },
        "webSearch": {
            "configured": rt.web_search is not None,
            "available": "web_search" in rt.device.capabilities(),
            **(rt.web_search.status() if rt.web_search is not None else {}),
        },
        "allowPaidUsage": rt.settings.allow_paid_ai_usage,
    }


class OllamaPatch(_Body):
    enabled: bool | None = None
    model: Annotated[str, Field(min_length=1, max_length=100, pattern=r"^[\w.:/-]+$")] | None = None
    context_size: Annotated[int, Field(ge=256, le=32768)] | None = None
    keep_alive: Annotated[str, Field(pattern=r"^(-1|0|\d+(\.\d+)?(ms|s|m|h)?)$")] | None = None
    max_tokens: Annotated[int, Field(ge=16, le=4096)] | None = None
    num_thread: Annotated[int, Field(ge=0, le=64)] | None = None
    tools: bool | None = None


class PreferencesPatch(_Body):
    primary: Literal["groq", "gemini", "ollama", "mock"] | None = None
    auto_routing: bool | None = None
    local_only: bool | None = None
    local_commands: bool | None = None
    ollama: OllamaPatch | None = None


@router.patch("/preferences")
async def patch_preferences(request: Request, body: PreferencesPatch) -> dict[str, Any]:
    rt = _rt(request)
    prefs = rt.provider.prefs
    if body.primary is not None:
        prefs.primary = body.primary
    if body.auto_routing is not None:
        prefs.auto_routing = body.auto_routing
    if body.local_only is not None:
        prefs.local_only = body.local_only
    if body.local_commands is not None:
        prefs.local_commands = body.local_commands
    if body.ollama is not None:
        opts = rt.local_models.options
        for key, value in body.ollama.model_dump(exclude_none=True).items():
            setattr(opts, key, value)
        if body.ollama.enabled:
            rt.local_models.start()
        await rt.local_models.refresh()
    return await ai_status(request)


@router.post("/ollama/refresh")
async def ollama_refresh(request: Request) -> dict[str, Any]:
    return await _rt(request).local_models.refresh()


class ModelBody(_Body):
    model: Annotated[str, Field(min_length=1, max_length=100, pattern=r"^[\w.:/-]+$")] | None = None


@router.post("/ollama/load")
async def ollama_load(request: Request, body: ModelBody) -> dict[str, Any]:
    rt = _rt(request)
    ok, why = rt.policy.can_run_local(rt.controller.mode)
    if not ok:
        raise HTTPException(status_code=409, detail=f"recursos: {why}")
    try:
        return await rt.local_models.load(body.model)
    except ProviderError as exc:
        raise HTTPException(status_code=502, detail=f"{exc.kind}: {exc.detail}") from exc


@router.post("/ollama/unload")
async def ollama_unload(request: Request, body: ModelBody) -> dict[str, Any]:
    return await _rt(request).local_models.unload(body.model)


@router.post("/cancel")
async def cancel_generation(request: Request) -> dict[str, Any]:
    rt = _rt(request)
    cancelled = await rt.assistant.cancel()
    local = rt.local_models.cancel()
    return {"assistantCancelled": cancelled, "localGenerationsCancelled": local}


class CompareBody(_Body):
    prompt: Annotated[str, Field(min_length=1, max_length=500)]
    providers: Annotated[list[Provider], Field(min_length=1, max_length=6)]
    with_tools: bool = False


@router.post("/compare")
async def compare_providers(request: Request, body: CompareBody) -> dict[str, Any]:
    rt = _rt(request)
    caps = rt.device.capabilities()
    tools = [t.spec() for t in rt.assistant.tools.available(caps)] if body.with_tools else []
    results = await compare(
        rt.provider,
        rt.assistant.context,
        prompt=body.prompt,
        providers=list(dict.fromkeys(body.providers)),
        tools=tools,
        capabilities=tuple(sorted(caps)),
        now=rt.assistant._now(),
        monitor=rt.resources,
    )
    return {"results": results, "device": rt.resources.device}
