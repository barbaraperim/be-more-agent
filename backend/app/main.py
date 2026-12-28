import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api import (
    ai,
    assistant,
    data,
    game,
    local,
    music,
    network,
    photos,
    player,
    power,
    rest,
    routes,
    share,
    video,
    volume,
    ws,
)
from app.core.config import Settings, get_settings
from app.core.frontend import FrontendFiles
from app.core.lan import LanGuard
from app.core.production import production_warnings
from app.core.runtime import Runtime

log = logging.getLogger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    logging.basicConfig(
        level=settings.log_level.upper(), format="%(levelname)s %(name)s: %(message)s"
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        runtime = Runtime(settings)
        app.state.runtime = runtime
        runtime.start()
        for warning in production_warnings(settings):
            log.warning("production: %s", warning)
        try:
            yield
        finally:
            await runtime.stop()

    app = FastAPI(title="BMO backend", lifespan=lifespan)
    app.include_router(routes.router)
    app.include_router(ws.router)
    app.include_router(game.router)
    app.include_router(assistant.router)
    app.include_router(local.router)
    app.include_router(music.router)
    app.include_router(player.router)
    app.include_router(network.router)
    app.include_router(power.router)
    app.include_router(data.router)
    app.include_router(rest.router)
    app.include_router(volume.router)
    app.include_router(photos.router)
    app.include_router(share.router)
    app.include_router(video.router)
    if settings.dev_tools_enabled:
        app.include_router(routes.dev_router)
        app.include_router(assistant.dev_router)
        app.include_router(ai.router)

    # Other machines on the network see only the photo share pages (unless BMO_LAN_ACCESS=all).
    app.add_middleware(LanGuard, mode=settings.lan_access)

    # In production the backend also serves the built screen: one process on the Pi
    # (single-page fallback, cache headers and module types: app/core/frontend.py).
    if settings.frontend_dist.is_dir():
        app.mount("/", FrontendFiles(settings.frontend_dist), name="frontend")

    return app


app = create_app()
