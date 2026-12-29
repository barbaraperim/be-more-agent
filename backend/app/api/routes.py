import asyncio

from fastapi import APIRouter, HTTPException, Request
from pydantic import ValidationError

from app.core.production import production_warnings
from app.core.runtime import Runtime
from app.device.build import summary as build_summary
from app.hardware import MockHardware
from app.protocol import PROTOCOL_VERSION, ButtonAction, ButtonName, server_event_adapter

router = APIRouter(prefix="/api")


def _runtime(request: Request) -> Runtime:
    return request.app.state.runtime


@router.get("/health")
async def health(request: Request) -> dict[str, object]:
    runtime = _runtime(request)
    return {
        "status": "ok",
        "protocolVersion": PROTOCOL_VERSION,
        "env": runtime.settings.env,
        # BMO_HARDWARE, and what really runs: "mock" when the GPIO did not open (the reason is
        # in the warnings and in /api/device/buttons).
        "hardware": runtime.settings.hardware,
        "hardwareActive": runtime.hardware_info()["adapter"],
        "clients": runtime.hub.client_count,
        # Which screen build is served and whether it matches this backend (no checksums
        # here: that is the installer's job).
        "build": build_summary(runtime.settings.frontend_dist, PROTOCOL_VERSION),
        # Mocks or simulations left on in production (app/core/production.py).
        "warnings": production_warnings(runtime.settings, hardware_error=runtime.hardware_error),
    }


@router.get("/device/buttons")
async def device_buttons(request: Request) -> dict[str, object]:
    """The physical buttons as the running backend sees them: the adapter in use (real GPIO or
    the mock fallback, and why), the pins, what is held now and the last presses. Read-only, so
    `scripts/pi/bmo.sh buttons` can test each button without opening a GPIO line itself."""
    return _runtime(request).hardware_info()


@router.get("/device/diagnostics")
async def device_diagnostics(request: Request) -> dict[str, object]:
    """Is this Raspberry Pi ready to be BMO? Read-only checks (docs/raspberry-pi.md §6)."""
    from app.device.diagnostics import Diagnostics

    runtime = _runtime(request)
    # A few short commands (vcgencmd, aplay...): off the event loop.
    return await asyncio.to_thread(Diagnostics(runtime.settings, runtime=runtime).report)


# --- Development-only tools (router only mounted when BMO_ENV=development) -------------

dev_router = APIRouter(prefix="/api/dev", tags=["dev"])


@dev_router.post("/events")
async def send_mock_event(request: Request) -> dict[str, str]:
    """Validate any server event and broadcast it to all screens."""
    try:
        event = server_event_adapter.validate_json(await request.body())
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=exc.errors(include_url=False)) from exc
    await _runtime(request).controller.publish(event)
    return {"sent": event.type}


@dev_router.post("/hardware/buttons/{button}")
async def simulate_hardware_button(
    request: Request, button: ButtonName, action: ButtonAction = "press"
) -> dict[str, str]:
    """Pretend a physical GPIO button was pressed."""
    hardware = _runtime(request).hardware
    if not isinstance(hardware, MockHardware):
        raise HTTPException(status_code=409, detail="only available with mock hardware")
    hardware.simulate_button(button, action)
    return {"button": button, "action": action}
