"""Tracks connected screens and broadcasts server events to them."""

import logging

from fastapi import WebSocket
from pydantic import BaseModel

from app.protocol import dump_event

log = logging.getLogger(__name__)


class ConnectionHub:
    def __init__(self) -> None:
        self._clients: set[WebSocket] = set()

    @property
    def client_count(self) -> int:
        return len(self._clients)

    def add(self, ws: WebSocket) -> None:
        self._clients.add(ws)

    def remove(self, ws: WebSocket) -> None:
        self._clients.discard(ws)

    async def send(self, ws: WebSocket, event: BaseModel) -> None:
        await ws.send_text(dump_event(event))

    async def broadcast(self, event: BaseModel) -> None:
        message = dump_event(event)
        for ws in list(self._clients):
            try:
                await ws.send_text(message)
            except Exception:  # a dead socket must not break the others
                log.info("dropping unreachable client")
                self.remove(ws)
