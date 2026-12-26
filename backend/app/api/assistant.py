"""Assistant and device API (docs/assistant.md). Streaming goes over ``/ws``."""

import re
from dataclasses import asdict
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.assistant.context import MAX_USER_TEXT
from app.assistant.simulation import SimulationPatch
from app.assistant.speech import InvalidAudio
from app.assistant.speech.audio import MAX_UPLOAD_BYTES
from app.assistant.state import POLICIES
from app.assistant.types import ProviderError
from app.core.runtime import Runtime

router = APIRouter(prefix="/api", tags=["assistant"])
dev_router = APIRouter(prefix="/api/dev/assistant", tags=["dev"])


def _rt(request: Request) -> Runtime:
    return request.app.state.runtime


class _Body(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


class MessageBody(_Body):
    text: Annotated[str, Field(min_length=1, max_length=MAX_USER_TEXT)]
    # "voice": transcribed on the screen (browser speech recognition).
    source: Literal["text", "voice"] = "text"


async def _read_wav(request: Request) -> bytes:
    """Raw ``audio/wav`` body, size-capped while reading."""
    ctype = request.headers.get("content-type", "").split(";")[0].strip()
    if ctype not in ("audio/wav", "audio/x-wav", "audio/wave"):
        raise HTTPException(status_code=415, detail="send 16-bit PCM WAV as audio/wav")
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="audio too large")
    return bytes(data)


def _camel(d: dict[str, object]) -> dict[str, object]:
    return {to_camel(k): v for k, v in d.items()}


@router.get("/device/capabilities")
async def device_capabilities(request: Request) -> dict[str, object]:
    """What the backend side of the device can do. The browser reports its own mic/camera."""
    rt = _rt(request)
    caps = rt.device.capabilities()
    sim = rt.simulation
    return {
        "mode": rt.settings.device_mode,
        "gpio": "gpio" in caps,
        "internet": "internet" in caps,
        # Backend-managed microphone/camera arrive with Device Mode (milestones 5-6).
        "microphone": False,
        "camera": False,
        "speaker": False,
        "wakeWord": False,
        "simulated": {
            "missingMicrophone": sim.missing_microphone,
            "missingCamera": sim.missing_camera,
        },
    }


@router.get("/device/status")
async def device_status(request: Request) -> dict[str, object]:
    return _rt(request).device.device_status()


@router.get("/assistant/status")
async def assistant_status(request: Request) -> dict[str, object]:
    """Everything the dashboard shows, in one call."""
    rt = _rt(request)
    orch = rt.assistant
    caps = rt.provider.capabilities()
    tools = orch.tools.available(rt.device.capabilities())
    return {
        "state": orch.state,
        "requestId": orch.sm.request_id,
        "policy": asdict(POLICIES[orch.state]),
        "provider": _camel(asdict(caps)),
        "usage": rt.usage.snapshot(),
        "tools": [
            {
                "name": t.name,
                "description": t.description,
                "sideEffect": t.side_effect,
                "permission": t.permission,
                "parameters": t.spec().parameters,
            }
            for t in tools
        ],
        "speech": _speech_config(rt),
        "mode": rt.controller.mode,
        "memoryEnabled": rt.memory is not None,
        "camera": {
            "enabled": rt.settings.camera_enabled,
            "available": "camera" in rt.device.capabilities(),
            "maxSize": rt.camera.max_size,
            "countdownMs": rt.camera.countdown_ms,
        },
        "history": [{"user": u.text, "assistant": a.text} for u, a in orch.history.turns()],
        "simulation": rt.simulation.model_dump(by_alias=True)
        if rt.settings.dev_tools_enabled
        else None,
    }


@router.post("/assistant/message", status_code=status.HTTP_202_ACCEPTED)
async def assistant_message(request: Request, body: MessageBody) -> dict[str, str]:
    """Start an interaction. The answer streams over /ws (assistant_* events)."""
    try:
        request_id = await _rt(request).assistant.submit_text(body.text, source=body.source)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"requestId": request_id}


@router.post("/assistant/audio", status_code=status.HTTP_202_ACCEPTED)
async def assistant_audio(request: Request) -> dict[str, str]:
    """A push-to-talk recording (16-bit PCM WAV). Transcribed, then answered over /ws."""
    wav = await _read_wav(request)
    try:
        request_id = await _rt(request).assistant.submit_audio(wav)
    except InvalidAudio as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"requestId": request_id}


@router.post("/speech/transcribe")
async def speech_transcribe(request: Request) -> dict[str, object]:
    """Transcription only, for testing the microphone path (no conversation)."""
    rt = _rt(request)
    wav = await _read_wav(request)
    try:
        text = await rt.assistant.transcribe(wav)
    except InvalidAudio as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except ProviderError as exc:
        raise HTTPException(status_code=502, detail=f"{exc.kind}: {exc.detail}") from exc
    return {"text": text, "provider": rt.stt.capabilities().name}


@router.get("/speech/config")
async def speech_config(request: Request) -> dict[str, object]:
    """How the screen should listen and speak."""
    return _speech_config(_rt(request))


def _speech_config(rt: Runtime) -> dict[str, object]:
    s = rt.settings
    stt = rt.stt.capabilities()
    local_only = rt.provider.prefs.local_only
    tts = s.tts_provider
    if tts == "piper" and not rt.tts.available:
        tts = "browser"  # Piper not installed: the browser's voices (local ones in local-only)
    return {
        # Where transcription happens: "browser" (Web Speech, on the screen) or "backend".
        # Web Speech sends audio to the browser vendor, so local-only mode never uses it.
        "sttMode": "browser" if s.stt_provider == "browser" and not local_only else "backend",
        "backendStt": _camel(asdict(stt)),
        "ttsProvider": tts,
        "piper": {"available": rt.tts.available, "note": rt.tts.missing()},
        # BMO's voice effect on Piper's output: its defaults (BMO_VOICE_*) for the dashboard.
        "bmoVoice": {
            "available": rt.tts.effect_available,
            "note": None if rt.tts.effect_available else 'instale o extra "voice" (pyworld)',
            "defaults": _camel(asdict(rt.tts.voice)),
            # Times the effect failed and Piper's own voice was used (since start).
            "failures": rt.tts.effect_failures,
        },
        # Only voices that run on this machine (no online browser voices).
        "localOnly": local_only,
        "language": s.stt_language,
        "maxSeconds": s.stt_max_seconds,
        "microphoneAvailable": not rt.simulation.missing_microphone,
    }


class BmoVoiceBody(_Body):
    """The screen's adjustments to BMO's voice (dashboard); missing fields keep the defaults
    (BMO_VOICE_*). Values are clamped to safe ranges by ``BmoVoice.with_overrides``."""

    enabled: bool | None = None
    pitch_hz: float | None = None
    intonation: float | None = None
    timbre: float | None = None
    presence: bool | None = None
    length: float | None = None

    def overrides(self) -> dict[str, object]:
        return self.model_dump(exclude_none=True)


class SynthesizeBody(BaseModel):
    text: Annotated[str, Field(min_length=1, max_length=1000)]
    voice: BmoVoiceBody | None = None


@router.post("/speech/synthesize")
async def speech_synthesize(request: Request, body: SynthesizeBody) -> Response:
    """Piper (local): one sentence of BMO's answer as WAV, for the screen to play."""
    rt = _rt(request)
    try:
        wav = await rt.tts.synthesize(
            re.sub(r"\bBMO\b", "Bimo", body.text),
            body.voice.overrides() if body.voice else None,
        )
    except ProviderError as exc:
        status = 503 if exc.kind == "not_configured" else 502
        raise HTTPException(status_code=status, detail=f"{exc.kind}: {exc.detail}") from exc
    return Response(
        content=wav,
        media_type="audio/wav",
        headers={
            "X-Synthesis-Ms": str(rt.tts.last_latency_ms or 0),
            "X-Voice-Effect-Ms": str(rt.tts.last_effect_ms or 0),
            "Cache-Control": "no-store",
        },
    )


@router.post("/assistant/cancel")
async def assistant_cancel(request: Request) -> dict[str, bool]:
    return {"cancelled": await _rt(request).assistant.cancel()}


@router.post("/assistant/conversation/clear")
async def assistant_clear(request: Request) -> dict[str, bool]:
    _rt(request).assistant.clear_history()
    return {"cleared": True}


@router.get("/assistant/providers")
async def assistant_providers(request: Request) -> dict[str, object]:
    rt = _rt(request)
    active = rt.provider.capabilities()
    status = rt.provider.status(rt.controller.mode)
    return {
        "active": _camel(asdict(active)),
        "available": [
            {
                "name": p["name"],
                "implemented": True,
                "local": not p["cloud"],
                "configured": p["configured"],
                "usable": p["usable"],
                "why": p["why"],
            }
            for p in status["providers"]
        ],
        "routing": status["preferences"],
        "allowPaidUsage": rt.settings.allow_paid_ai_usage,
    }


@router.get("/assistant/usage")
async def assistant_usage(request: Request) -> dict[str, object]:
    return _rt(request).usage.snapshot()


# --- Development only -------------------------------------------------------------------


@dev_router.get("/simulation")
async def get_simulation(request: Request) -> dict[str, object]:
    return _rt(request).simulation.model_dump(by_alias=True)


@dev_router.patch("/simulation")
async def patch_simulation(request: Request, body: SimulationPatch) -> dict[str, object]:
    rt = _rt(request)
    changes = body.model_dump(exclude_none=True)
    rt.simulation = rt.simulation.model_copy(update=changes)
    return rt.simulation.model_dump(by_alias=True)
