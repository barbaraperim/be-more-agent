"""Sending photos to a phone: BMO shows a QR code with a short-lived link (docs/photos.md).

A share is a random token naming a fixed set of photos (one, or the whole album at that
moment), valid for a few minutes. Tokens live only in memory: a restart revokes them all.
The phone reaches ``/share/{token}`` over the local network; nothing else of the backend is
reachable from there (``LanGuard`` in ``app/core/lan.py``).
"""

from __future__ import annotations

import secrets
import socket
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass

TOKEN_PATTERN = r"^[A-Za-z0-9_-]{16,64}$"


@dataclass(frozen=True)
class Share:
    token: str
    photo_ids: tuple[str, ...]
    expires_at: float  # epoch seconds


class PhotoShares:
    def __init__(
        self, *, ttl_s: float = 300.0, max_active: int = 8, clock: Callable[[], float] = time.time
    ) -> None:
        self.ttl_s = ttl_s
        self.max_active = max_active
        self._clock = clock
        self._lock = threading.Lock()
        self._shares: dict[str, Share] = {}

    def create(self, photo_ids: tuple[str, ...]) -> Share:
        with self._lock:
            self._purge()
            while len(self._shares) >= self.max_active:  # the oldest goes first
                oldest = min(self._shares.values(), key=lambda s: s.expires_at)
                del self._shares[oldest.token]
            share = Share(secrets.token_urlsafe(16), photo_ids, self._clock() + self.ttl_s)
            self._shares[share.token] = share
            return share

    def get(self, token: str) -> Share | None:
        """The live share for ``token``; ``None`` when unknown or expired (indistinguishable)."""
        with self._lock:
            self._purge()
            return self._shares.get(token)

    def revoke_all(self) -> None:
        with self._lock:
            self._shares.clear()

    def _purge(self) -> None:
        now = self._clock()
        for token in [t for t, s in self._shares.items() if s.expires_at <= now]:
            del self._shares[token]


_LOOPBACK = {"127.0.0.1", "localhost", "::1"}
_ANY = {"0.0.0.0", "::", ""}


def lan_reachable(host: str) -> bool:
    """Whether the backend listens beyond this machine (a phone can open the link)."""
    return host not in _LOOPBACK


def lan_address(host: str) -> str:
    """The address a phone on the same network should use."""
    if host not in _LOOPBACK and host not in _ANY:
        return host
    try:
        # No packet is sent: connecting a UDP socket only picks the outgoing interface.
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))
            return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
