"""Speech providers that need no internet, and Groq Whisper (docs/assistant.md §4a, §4b).

- ``GroqSpeechToText``: one push-to-talk clip to Groq's Whisper (cloud).
- ``WhisperCppSpeechToText``: whisper.cpp's command-line tool, fully local.
- ``PiperTTS``: Piper's command-line tool, fully local; WAV bytes for the screen to play.

The local tools are optional binaries: when missing (or without a model file) they report
themselves unconfigured and the app keeps working. Temporary audio files live in a private
temporary directory and are deleted right after use.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import re
import shutil
import tempfile
import time
from pathlib import Path

import httpx

from app.assistant.speech import bmo_voice
from app.assistant.speech.audio import AudioClip
from app.assistant.speech.stt import SILENCE_RMS, STTCapabilities, Transcription
from app.assistant.types import ProviderError

log = logging.getLogger(__name__)

# Whisper's vocabulary hint, for Groq and whisper.cpp alike. Without it whisper.cpp's base
# model heard the name in 4 of 48 test clips ("Vimo", "Fimo", "Emo"); with it, 34 (BE-85).
VOCABULARY_PROMPT = "BMO (pronuncia-se Bimo), o console de Hora de Aventura."
# Now and then Whisper writes part of the hint back into the transcript.
_PROMPT_ECHO = re.compile(
    r"\s*\(\s*pronuncia-se\s[^)]*\)|,?\s*o console de hora de aventura\b", re.IGNORECASE
)


def drop_prompt_echo(text: str) -> str:
    """``BMO (pronuncia-se Bimo), conta 9 vezes 6.`` -> ``BMO, conta 9 vezes 6.``"""
    return " ".join(_PROMPT_ECHO.sub("", text).split())


def _lang(language: str) -> str:
    return language.split("-")[0].lower()


class GroqSpeechToText:
    def __init__(
        self,
        api_key: str,
        model: str,
        *,
        base_url: str = "https://api.groq.com/openai/v1",
        timeout_s: float = 20.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._key = api_key
        self._model = model
        self._base = base_url.rstrip("/")
        self._timeout = timeout_s
        self._transport = transport

    def capabilities(self) -> STTCapabilities:
        return STTCapabilities(
            name="groq",
            configured=True,
            local=False,
            note=f"Whisper no Groq ({self._model}): o trecho gravado vai para a nuvem.",
        )

    async def transcribe(self, clip: AudioClip, *, language: str) -> Transcription:
        from app.assistant.providers.groq import map_status, redact

        if clip.rms() < SILENCE_RMS:
            return Transcription(text="", provider="groq")
        try:
            async with httpx.AsyncClient(
                timeout=self._timeout, transport=self._transport
            ) as client:
                resp = await client.post(
                    f"{self._base}/audio/transcriptions",
                    headers={"Authorization": f"Bearer {self._key}"},
                    files={"file": ("clip.wav", clip.to_wav(), "audio/wav")},
                    data={
                        "model": self._model,
                        "language": _lang(language),
                        "response_format": "json",
                        "temperature": "0",
                        "prompt": VOCABULARY_PROMPT,
                    },
                )
        except httpx.TimeoutException as exc:
            raise ProviderError("timeout", f"groq stt: {type(exc).__name__}") from exc
        except httpx.TransportError as exc:
            raise ProviderError("offline", redact(f"groq stt: {exc}")) from exc
        if resp.status_code != 200:
            raise map_status(resp.status_code, resp.text[:300], resp.headers.get("retry-after"))
        try:
            text = str(resp.json().get("text", ""))
        except ValueError as exc:
            raise ProviderError("unknown", "groq stt: invalid JSON") from exc
        return Transcription(text=drop_prompt_echo(text), provider="groq")


class WhisperCppSpeechToText:
    """``whisper-cli -m MODEL -f clip.wav -l pt --prompt HINT -nt -np``: transcript on stdout."""

    def __init__(
        self, binary: str, model: Path | None, *, threads: int = 4, timeout_s: float = 30.0
    ) -> None:
        self._bin = binary
        self._model = model
        self._threads = threads
        self._timeout = timeout_s

    def _missing(self) -> str | None:
        if shutil.which(self._bin) is None:
            return f"whisper.cpp não encontrado ({self._bin})"
        if self._model is None or not Path(self._model).is_file():
            return "modelo do whisper.cpp não configurado (WHISPER_CPP_MODEL)"
        return None

    def capabilities(self) -> STTCapabilities:
        missing = self._missing()
        return STTCapabilities(
            name="whisper_cpp",
            configured=missing is None,
            local=True,
            note=missing or "Local (whisper.cpp): o áudio não sai do aparelho.",
        )

    async def transcribe(self, clip: AudioClip, *, language: str) -> Transcription:
        missing = self._missing()
        if missing:
            raise ProviderError("not_configured", missing)
        if clip.rms() < SILENCE_RMS:
            return Transcription(text="", provider="whisper_cpp")
        with tempfile.TemporaryDirectory(prefix="bmo-stt-") as tmp:
            path = Path(tmp) / "clip.wav"
            path.write_bytes(clip.to_wav())
            os.chmod(path, 0o600)
            out = await _run(
                [
                    self._bin,
                    "-m",
                    str(self._model),
                    "-f",
                    str(path),
                    "-l",
                    _lang(language),
                    "-t",
                    str(self._threads),
                    "--prompt",
                    VOCABULARY_PROMPT,
                    "-nt",
                    "-np",
                ],
                timeout=self._timeout,
            )
        return Transcription(
            text=drop_prompt_echo(out.decode(errors="replace")), provider="whisper_cpp"
        )


async def _run(cmd: list[str], *, timeout: float, stdin: bytes | None = None) -> bytes:
    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdin=asyncio.subprocess.PIPE if stdin is not None else asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
    except OSError as exc:
        raise ProviderError("not_configured", f"{cmd[0]}: {exc}") from exc
    try:
        out, err = await asyncio.wait_for(proc.communicate(stdin), timeout)
    except (asyncio.TimeoutError, asyncio.CancelledError) as exc:
        with contextlib.suppress(ProcessLookupError):
            proc.kill()
        await proc.wait()
        if isinstance(exc, asyncio.TimeoutError):  # a cancellation stays a cancellation
            raise ProviderError(
                "timeout", f"{Path(cmd[0]).name}: no answer in {timeout:g} s"
            ) from exc
        raise
    if proc.returncode != 0:
        raise ProviderError(
            "unavailable", f"{Path(cmd[0]).name} falhou: {err.decode(errors='replace')[-200:]}"
        )
    return out


class PiperTTS:
    """``piper --model M --output_file out.wav`` with the text on stdin, then BMO's voice
    effect (``bmo_voice``) when it is on and installed."""

    def __init__(
        self,
        binary: str,
        model: Path | None,
        *,
        length_scale: float = 1.0,
        timeout_s: float = 20.0,
        voice: bmo_voice.BmoVoice | None = None,
    ) -> None:
        self._bin = binary
        self._model = model
        self._length = length_scale
        self._timeout = timeout_s
        #: The configured BMO voice (BMO_VOICE_*); the screen may adjust it per request.
        self.voice = voice or bmo_voice.BmoVoice(enabled=False)
        self.last_latency_ms: int | None = None
        self.last_effect_ms: int | None = None
        #: Times the optional voice effect failed and the plain Piper voice was used.
        self.effect_failures = 0

    @property
    def effect_available(self) -> bool:
        return bmo_voice.AVAILABLE

    def missing(self) -> str | None:
        if shutil.which(self._bin) is None:
            return f"Piper não encontrado ({self._bin})"
        if self._model is None or not Path(self._model).is_file():
            return "voz do Piper não configurada (PIPER_MODEL)"
        return None

    @property
    def available(self) -> bool:
        return self.missing() is None

    async def synthesize(self, text: str, voice: dict[str, object] | None = None) -> bytes:
        """One sentence as WAV. ``voice``: the screen's adjustments to BMO's voice."""
        missing = self.missing()
        if missing:
            raise ProviderError("not_configured", missing)
        effect = self.voice.with_overrides(voice)
        on = effect.enabled and bmo_voice.AVAILABLE
        length = self._length * (effect.length if on else 1.0)
        start = time.monotonic()
        with tempfile.TemporaryDirectory(prefix="bmo-tts-") as tmp:
            path = Path(tmp) / "speech.wav"
            await _run(
                [
                    self._bin,
                    "--model",
                    str(self._model),
                    "--output_file",
                    str(path),
                    "--length_scale",
                    f"{length:g}",
                ],
                timeout=self._timeout,
                stdin=text.encode(),
            )
            data = path.read_bytes()
        self.last_effect_ms = None
        if on:
            shaped = time.monotonic()
            try:
                # CPU work (~0.1 s per second of speech on a laptop): off the event loop.
                data = await asyncio.to_thread(bmo_voice.apply, data, effect)
                self.last_effect_ms = int((time.monotonic() - shaped) * 1000)
            except Exception as exc:  # noqa: BLE001 - optional effect: never lose the speech
                # The effect is optional: BMO keeps talking with Piper's own voice.
                self.effect_failures += 1
                log.warning("bmo voice effect failed, using Piper's voice: %s", exc)
        self.last_latency_ms = int((time.monotonic() - start) * 1000)
        return data
