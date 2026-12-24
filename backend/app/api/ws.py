import logging
from urllib.parse import urlsplit

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import ValidationError

from app.core.runtime import Runtime
from app.protocol import AlarmRingingEvent, ErrorEvent, SpotifyPairingEvent, parse_client_event

log = logging.getLogger(__name__)

router = APIRouter()

LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


def origin_allowed(origin: str | None, host: str | None) -> bool:
    """Refuse WebSockets opened by other websites (browsers send ``Origin``; CORS does not
    protect WebSockets). Allowed: no Origin (non-browser clients), the backend's own host
    (production), and localhost (the Vite dev server)."""
    if origin is None:
        return True
    parsed = urlsplit(origin)
    if parsed.hostname in LOCAL_HOSTS:
        return True
    return host is not None and parsed.netloc == host


@router.websocket("/ws")
async def websocket_endpoint(ws: WebSocket) -> None:
    runtime: Runtime = ws.app.state.runtime
    if not origin_allowed(ws.headers.get("origin"), ws.headers.get("host")):
        log.warning("refusing websocket from origin %s", ws.headers.get("origin"))
        await ws.close(code=1008)
        return
    await ws.accept()
    runtime.hub.add(ws)
    try:
        await runtime.hub.send(ws, runtime.controller.snapshot())
        await runtime.hub.send(ws, runtime.assistant.state_event())
        await runtime.hub.send(ws, runtime.controller.mode_event())
        for alarm in runtime.alarms.ringing():  # a screen connecting while an alarm rings
            await runtime.hub.send(
                ws,
                AlarmRingingEvent(
                    alarm_id=alarm["id"],
                    kind=alarm["kind"],
                    label=alarm["label"],
                    time=alarm["time"],
                ),
            )
        pairing = runtime.spotify_pairing.view()
        if pairing["active"]:  # a screen (re)connecting while the QR code is up
            await runtime.hub.send(
                ws,
                SpotifyPairingEvent(
                    status="waiting", url=pairing["url"], expires_in_s=pairing["expiresInS"]
                ),
            )
        while True:
            raw = await ws.receive_text()
            try:
                event = parse_client_event(raw)
            except ValidationError as exc:
                log.warning("invalid client event: %s", raw[:200])
                await runtime.hub.send(ws, ErrorEvent(message=_short_error(exc)))
                continue
            await runtime.controller.handle_client_event(event)
    except WebSocketDisconnect:
        pass
    finally:
        runtime.hub.remove(ws)


def _short_error(exc: ValidationError) -> str:
    first = exc.errors()[0]
    loc = ".".join(str(p) for p in first["loc"]) or "message"
    return f"invalid event: {loc}: {first['msg']}"[:500]
