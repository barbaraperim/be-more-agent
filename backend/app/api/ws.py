import logging

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import ValidationError

from app.core.runtime import Runtime
from app.protocol import ErrorEvent, parse_client_event

log = logging.getLogger(__name__)

router = APIRouter()


@router.websocket("/ws")
async def websocket_endpoint(ws: WebSocket) -> None:
    runtime: Runtime = ws.app.state.runtime
    await ws.accept()
    runtime.hub.add(ws)
    try:
        await runtime.hub.send(ws, runtime.controller.snapshot())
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
