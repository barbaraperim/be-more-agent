"""Speech: audio validation, speech-to-text providers behind a router (Groq, Gemini,
whisper.cpp, mock), and Piper for local synthesis. Browser recognition and voices run on the
screen."""

import logging
from collections.abc import Callable

from app.assistant.simulation import Simulation
from app.assistant.speech.audio import AudioClip, InvalidAudio, normalize_transcript, parse_wav
from app.assistant.speech.local import GroqSpeechToText, PiperTTS, WhisperCppSpeechToText
from app.assistant.speech.router import SpeechEntry, SpeechRouter
from app.assistant.speech.stt import (
    GeminiSpeechToText,
    MockSpeechToText,
    SpeechToTextProvider,
    Transcription,
    UnavailableSpeechToText,
)
from app.assistant.types import ProviderError
from app.core.config import Settings

log = logging.getLogger(__name__)


def _gemini_stt(settings: Settings) -> SpeechToTextProvider:
    key = settings.gemini_api_key.get_secret_value() if settings.gemini_api_key else ""
    if not key:
        return UnavailableSpeechToText("GEMINI_API_KEY não configurada.")
    try:
        return GeminiSpeechToText(
            key, settings.stt_gemini_model or settings.gemini_model, timeout_s=settings.ai_timeout_s
        )
    except ProviderError as exc:
        log.warning("speech: gemini unavailable: %s", exc.detail)
        return UnavailableSpeechToText(exc.detail)


def _groq_stt(settings: Settings) -> SpeechToTextProvider:
    key = settings.groq_api_key.get_secret_value() if settings.groq_api_key else ""
    if not key:
        return UnavailableSpeechToText("GROQ_API_KEY não configurada.")
    return GroqSpeechToText(
        key,
        settings.groq_stt_model,
        base_url=settings.groq_base_url,
        timeout_s=settings.ai_timeout_s,
    )


def create_stt(
    settings: Settings,
    simulation: Callable[[], Simulation] = Simulation,
    local_only: Callable[[], bool] | None = None,
    offline: Callable[[], bool] = lambda: False,
) -> SpeechRouter:
    """The backend transcriber: a router over the configured providers. With
    ``STT_PROVIDER=browser`` the screen transcribes, and this is only the fallback for
    browsers without speech recognition."""
    if settings.stt_provider == "mock":
        return SpeechRouter(
            [SpeechEntry("mock", MockSpeechToText(settings.mock_transcript), False)]
        )
    whisper = WhisperCppSpeechToText(
        settings.whisper_cpp_bin, settings.whisper_cpp_model, threads=settings.whisper_cpp_threads
    )
    cloud = {"groq": _groq_stt(settings), "gemini": _gemini_stt(settings)}
    order = {
        "groq": ["groq", "gemini"],
        "gemini": ["gemini", "groq"],
        "browser": ["groq", "gemini"],
        "whisper_cpp": [],
    }[settings.stt_provider]
    entries = [SpeechEntry(name, cloud[name], True) for name in order]
    if settings.stt_provider == "whisper_cpp":
        entries.insert(0, SpeechEntry("whisper_cpp", whisper, False))
    elif settings.offline_stt_provider == "whisper_cpp":
        entries.append(SpeechEntry("whisper_cpp", whisper, False))
    return SpeechRouter(
        entries,
        simulation=simulation,
        local_only=local_only or (lambda: settings.local_only_mode),
        offline=offline,
    )


__all__ = [
    "AudioClip",
    "InvalidAudio",
    "MockSpeechToText",
    "PiperTTS",
    "SpeechRouter",
    "SpeechToTextProvider",
    "Transcription",
    "create_stt",
    "normalize_transcript",
    "parse_wav",
]
