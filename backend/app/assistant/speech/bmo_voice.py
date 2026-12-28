"""BMO's voice: shapes a Brazilian Portuguese Piper voice toward BMO's.

Piper has no Brazilian BMO voice, and the English BMO voice (brenpoly's ``bmo.onnx``) reads
Portuguese badly. So BMO speaks with a pt-BR Piper voice (``pt_BR-faber-medium``) reshaped by
the WORLD vocoder, which changes pitch, intonation and timbre independently (a plain speed-up
raises them together and sounds like a chipmunk).

The defaults were measured on BMO speaking in a reference clip (docs/assistant.md §4b):
median pitch ~276 Hz, intonation ~1.45× wider than faber's, a smaller/brighter timbre, and
little energy below 300 Hz (a small speaker) with more presence at 2–5 kHz.

Optional dependency (``pip install -e ".[voice]"``): numpy + pyworld. Without them Piper's
voice is used as it is.
"""

from __future__ import annotations

import io
import warnings
import wave
from dataclasses import dataclass, replace
from typing import Any

try:  # optional: the "voice" extra
    import numpy as np

    with warnings.catch_warnings():
        warnings.simplefilter("ignore")  # pyworld 0.3.x: "pkg_resources is deprecated"
        import pyworld

    AVAILABLE = True
except ImportError:  # pragma: no cover - depends on the environment
    np = None  # type: ignore[assignment]
    pyworld = None
    AVAILABLE = False


@dataclass(frozen=True)
class BmoVoice:
    enabled: bool = True
    #: Median pitch of the result (Hz). Faber speaks around 150 Hz.
    pitch_hz: float = 276.0
    #: Intonation: how much wider the pitch moves around the median (1 = as Piper says it).
    intonation: float = 1.45
    #: Timbre: spectral envelope shift (1 = Piper's; >1 smaller, more toy-like).
    timbre: float = 1.2
    #: Small-speaker colour: cut below 300 Hz, lift 2.2–5.5 kHz.
    presence: bool = True
    #: Multiplies Piper's length scale while the effect is on (>1 slower).
    length: float = 1.1
    #: Analysis step (ms). 10 is ~35% faster than 5 (for the Pi), slightly less smooth.
    frame_ms: float = 5.0

    LIMITS = {
        "pitch_hz": (120.0, 500.0),
        "intonation": (0.5, 2.5),
        "timbre": (0.8, 1.6),
        "length": (0.6, 1.8),
    }

    def with_overrides(self, overrides: dict[str, Any] | None) -> BmoVoice:
        """The screen's adjustments (dashboard), clamped to safe ranges."""
        if not overrides:
            return self
        changes: dict[str, Any] = {}
        for key in ("enabled", "presence"):
            if isinstance(overrides.get(key), bool):
                changes[key] = overrides[key]
        for key, (lo, hi) in self.LIMITS.items():
            value = overrides.get(key)
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                changes[key] = min(hi, max(lo, float(value)))
        return replace(self, **changes)


def apply(wav: bytes, voice: BmoVoice) -> bytes:
    """Reshape one Piper WAV (16-bit mono). Returns the input unchanged when off/unavailable."""
    if not voice.enabled or not AVAILABLE:
        return wav
    with wave.open(io.BytesIO(wav)) as w:
        rate = w.getframerate()
        channels = w.getnchannels()
        raw = w.readframes(w.getnframes())
    x = np.frombuffer(raw, np.int16).astype(np.float64) / 32768
    if channels > 1:
        x = x.reshape(-1, channels).mean(axis=1)
    if len(x) < rate // 20:  # too short to analyse
        return wav

    # DIO + StoneMask: ~2.5× faster than Harvest, and it sounded as good (Pi budget).
    f0, t = pyworld.dio(x, rate, f0_floor=70.0, f0_ceil=500.0, frame_period=voice.frame_ms)
    f0 = pyworld.stonemask(x, f0, t, rate)
    sp = pyworld.cheaptrick(x, f0, t, rate)
    ap = pyworld.d4c(x, f0, t, rate)

    voiced = f0 > 0
    if voiced.any():
        median = float(np.median(f0[voiced]))
        f0 = f0.copy()
        f0[voiced] = voice.pitch_hz * np.exp(np.log(f0[voiced] / median) * voice.intonation)

    if voice.timbre != 1.0:
        bins = sp.shape[1]
        idx = np.arange(bins)
        src = np.clip(idx / voice.timbre, 0, bins - 1)
        sp = np.array([np.interp(src, idx, frame) for frame in sp])
        ap = np.array([np.interp(src, idx, frame) for frame in ap])

    y = pyworld.synthesize(f0, sp, ap, rate, frame_period=voice.frame_ms)
    if voice.presence:
        y = _small_speaker(y, rate)
    if not np.all(np.isfinite(y)):
        raise ValueError("voice effect produced non-finite samples")
    peak = float(np.abs(y).max()) or 1.0
    y = np.clip(y / peak * 0.9, -1, 1)

    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes((y * 32767).astype(np.int16).tobytes())
    return out.getvalue()


def _small_speaker(y: Any, rate: int) -> Any:
    # A power-of-two FFT size: odd lengths with large prime factors are many times slower.
    n = 1 << (len(y) - 1).bit_length()
    spectrum = np.fft.rfft(y, n)
    freqs = np.fft.rfftfreq(n, 1 / rate)
    gain = np.ones_like(freqs)
    low = freqs < 300
    gain[low] = (freqs[low] / 300) ** 2
    gain[(freqs >= 1000) & (freqs < 2200)] *= 1.2
    gain[(freqs >= 2200) & (freqs <= 5500)] *= 2.6
    return np.fft.irfft(spectrum * gain, n)[: len(y)]
