"""Speech: audio validation and speech-to-text providers. Text-to-speech runs on the screen
in Browser Mode (milestone 2); Piper on the backend arrives with milestone 5."""

import logging

from app.assistant.speech.audio import AudioClip, InvalidAudio, normalize_transcript, parse_wav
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


def create_stt(settings: Settings) -> SpeechToTextProvider:
    """The backend transcriber. With ``BMO_STT_PROVIDER=browser`` the screen transcribes, and
    this is only the fallback for browsers without speech recognition (Gemini if a key exists)."""
    if settings.stt_provider == "mock":
        return MockSpeechToText(settings.mock_transcript)
    key = settings.gemini_api_key.get_secret_value() if settings.gemini_api_key else ""
    if not key:
        return UnavailableSpeechToText(
            "Sem transcrição no backend: configure GEMINI_API_KEY, use BMO_STT_PROVIDER=mock, "
            "ou o reconhecimento do navegador."
        )
    try:
        return GeminiSpeechToText(
            key, settings.stt_gemini_model or settings.gemini_model, timeout_s=settings.ai_timeout_s
        )
    except ProviderError as exc:
        log.warning("speech: gemini unavailable: %s", exc.detail)
        return UnavailableSpeechToText(exc.detail)


__all__ = [
    "AudioClip",
    "InvalidAudio",
    "MockSpeechToText",
    "SpeechToTextProvider",
    "Transcription",
    "create_stt",
    "normalize_transcript",
    "parse_wav",
]
