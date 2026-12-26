"""SpeechRouter: which speech-to-text provider transcribes this clip.

Primary (``STT_PROVIDER``, Groq by default), then the other cloud one, then the offline one
(``OFFLINE_STT_PROVIDER``, whisper.cpp). Cloud providers are skipped offline and always in
local-only mode. Same contract as a single provider, so the orchestrator does not change.
"""

from __future__ import annotations

import logging
import time
from collections import deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from app.assistant.simulation import Simulation
from app.assistant.speech.audio import AudioClip
from app.assistant.speech.stt import SpeechToTextProvider, STTCapabilities, Transcription
from app.assistant.types import ProviderError

log = logging.getLogger(__name__)


@dataclass
class SpeechEntry:
    name: str
    provider: SpeechToTextProvider
    cloud: bool


class SpeechRouter:
    def __init__(
        self,
        entries: list[SpeechEntry],
        *,
        simulation: Callable[[], Simulation] = Simulation,
        local_only: Callable[[], bool] = lambda: False,
        offline: Callable[[], bool] = lambda: False,
        on_event: Callable[[str, dict[str, Any]], Awaitable[None]] | None = None,
    ) -> None:
        self.entries = entries
        self._simulation = simulation
        self._local_only = local_only
        self._network_offline = offline
        self.on_event = on_event
        self.calls: deque[dict[str, Any]] = deque(maxlen=30)

    def _offline(self) -> bool:
        return self._simulation().internet_loss or self._network_offline()

    def usable(self) -> list[tuple[SpeechEntry, str]]:
        out: list[tuple[SpeechEntry, str]] = []
        for e in self.entries:
            caps = e.provider.capabilities()
            if not caps.configured:
                continue
            if e.cloud and (self._local_only() or self._offline()):
                continue
            out.append((e, "ok"))
        return out

    def capabilities(self) -> STTCapabilities:
        """The provider that would transcribe right now."""
        usable = self.usable()
        if usable:
            return usable[0][0].provider.capabilities()
        first = self.entries[0].provider.capabilities() if self.entries else None
        note = "nenhuma transcrição disponível"
        if self._local_only():
            note = "modo só local: instale o whisper.cpp (WHISPER_CPP_MODEL)"
        elif first is not None and first.note:
            note = first.note
        return STTCapabilities(
            name=first.name if first else "none", configured=False, local=True, note=note
        )

    def status(self) -> dict[str, Any]:
        return {
            "providers": [
                {
                    "name": e.name,
                    "cloud": e.cloud,
                    **{k: v for k, v in vars(e.provider.capabilities()).items() if k != "name"},
                }
                for e in self.entries
            ],
            "calls": list(self.calls)[-10:],
        }

    async def transcribe(self, clip: AudioClip, *, language: str) -> Transcription:
        usable = self.usable()
        if not usable:
            kind = (
                "local_unavailable"
                if self._local_only()
                else ("offline" if self._offline() else "not_configured")
            )
            raise ProviderError(kind, self.capabilities().note or "no speech-to-text")
        last: ProviderError | None = None
        fallback_from: str | None = None
        for entry, _ in usable[:3]:
            if self.on_event is not None:
                await self.on_event(
                    "route",
                    {
                        "requestId": None,
                        "provider": entry.name,
                        "model": None,
                        "reason": "transcrição da fala",
                        "cloud": entry.cloud,
                        "sends": ["audio"],
                        "fallbackFrom": fallback_from,
                    },
                )
            start = time.monotonic()
            try:
                result = await entry.provider.transcribe(clip, language=language)
            except ProviderError as err:
                ms = int((time.monotonic() - start) * 1000)
                self.calls.append(
                    {
                        "provider": entry.name,
                        "ok": False,
                        "error": err.kind,
                        "ms": ms,
                        "at": time.time(),
                    }
                )
                if err.kind in ("no_speech", "invalid_audio"):
                    raise
                log.info("stt: %s failed (%s)", entry.name, err.kind)
                last = err
                fallback_from = entry.name
                continue
            ms = int((time.monotonic() - start) * 1000)
            self.calls.append(
                {
                    "provider": entry.name,
                    "ok": True,
                    "error": None,
                    "ms": ms,
                    "audioS": round(clip.duration_s, 2),
                    "at": time.time(),
                }
            )
            return result
        assert last is not None
        raise last
