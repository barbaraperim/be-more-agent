"""Recorded audio as it reaches the backend: validated, never stored.

The screen records 16 kHz mono PCM16 WAV (frontend/src/features/voice/wav.ts), so the backend
needs no external converter. Other PCM16 WAVs (8–48 kHz, mono or stereo) are accepted and
downmixed to mono. Compressed formats (webm/ogg from MediaRecorder) are refused with a clear
error instead of being half-supported.
"""

from __future__ import annotations

import io
import math
import re
import wave
from array import array
from dataclasses import dataclass

MAX_UPLOAD_BYTES = 4 * 1024 * 1024  # ~2 min of 16 kHz mono; the duration limit is stricter


class InvalidAudio(ValueError):
    pass


@dataclass(frozen=True)
class AudioClip:
    """Mono PCM16 audio."""

    samples: array  # array('h')
    sample_rate: int

    @property
    def duration_s(self) -> float:
        return len(self.samples) / self.sample_rate

    def rms(self) -> float:
        """Root mean square level, 0..1."""
        if not self.samples:
            return 0.0
        total = sum(s * s for s in self.samples)
        return math.sqrt(total / len(self.samples)) / 32768

    def to_wav(self) -> bytes:
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(self.sample_rate)
            w.writeframes(self.samples.tobytes())
        return buf.getvalue()


def parse_wav(data: bytes, *, max_seconds: float) -> AudioClip:
    if len(data) > MAX_UPLOAD_BYTES:
        raise InvalidAudio("audio too large")
    if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise InvalidAudio("expected a WAV file (RIFF/WAVE, PCM 16-bit)")
    try:
        with wave.open(io.BytesIO(data), "rb") as w:
            channels, width, rate = w.getnchannels(), w.getsampwidth(), w.getframerate()
            frames = w.getnframes()
            if width != 2:
                raise InvalidAudio("only 16-bit PCM WAV is supported")
            if channels not in (1, 2):
                raise InvalidAudio("only mono or stereo WAV is supported")
            if not 8000 <= rate <= 48000:
                raise InvalidAudio(f"unsupported sample rate {rate} Hz")
            if frames / rate > max_seconds + 0.5:
                raise InvalidAudio(f"recording longer than {max_seconds:g} s")
            raw = w.readframes(frames)
    except (wave.Error, EOFError) as exc:
        raise InvalidAudio(f"unreadable WAV: {exc}") from exc

    samples = array("h")
    samples.frombytes(raw[: len(raw) - len(raw) % 2])
    if channels == 2:
        samples = array(
            "h", ((samples[i] + samples[i + 1]) // 2 for i in range(0, len(samples) - 1, 2))
        )
    return AudioClip(samples=samples, sample_rate=rate)


# Speech recognition writes BMO's name the way it is said ("Bimo", "Beemo"...). The conversation
# uses the written name, so tools and memories see "BMO" (docs/assistant.md §4a).
# whisper.cpp's small models also hear "Pimo"; none of these is a Portuguese word.
_NAME_HEARD = re.compile(
    r"\b(?:bimo|bimô|bímo|beemo|bemo|pimo|pímo|bmo|b\.m\.o\.?)(?![\w])", re.IGNORECASE
)
# "Oi, Bimo" said in one breath comes back as "O Ibimo" (Groq's Whisper).
_GREETING_HEARD = re.compile(r"\b(?:o\s+)?ibimo(?![\w])", re.IGNORECASE)


def normalize_transcript(text: str) -> str:
    # Whisper turns noise into "." or "...": nothing with a letter or digit is nothing heard.
    if not any(ch.isalnum() for ch in text):
        return ""
    return _NAME_HEARD.sub("BMO", _GREETING_HEARD.sub("Oi, BMO", text))
