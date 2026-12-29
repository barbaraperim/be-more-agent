"""BMO's voice effect on Piper's output (bmo_voice.py) and its API."""

import io
import math
import stat
import wave
from pathlib import Path

import pytest

from app.api.assistant import BmoVoiceBody
from app.assistant.speech import bmo_voice
from app.assistant.speech.bmo_voice import BmoVoice
from app.assistant.speech.local import PiperTTS
from app.assistant.types import ProviderError
from tests.test_api import make_client

needs_pyworld = pytest.mark.skipif(not bmo_voice.AVAILABLE, reason='needs the "voice" extra')


def tone_wav(f0: float = 150.0, seconds: float = 1.0, rate: int = 22050) -> bytes:
    """A voiced, speech-like test signal: harmonics of a slowly gliding pitch."""
    n = int(seconds * rate)
    phase = 0.0
    frames = bytearray()
    for i in range(n):
        f = f0 * (1 + 0.08 * math.sin(2 * math.pi * 3 * i / rate))  # gentle intonation
        phase += 2 * math.pi * f / rate
        v = sum(math.sin(k * phase) / k for k in range(1, 12)) * 0.25
        frames += int(max(-1, min(1, v)) * 32767).to_bytes(2, "little", signed=True)
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(bytes(frames))
    return out.getvalue()


def median_f0(wav: bytes) -> float:
    import numpy as np
    import pyworld

    with wave.open(io.BytesIO(wav)) as w:
        rate = w.getframerate()
        x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float64) / 32768
    f0, t = pyworld.dio(x, rate, f0_floor=70.0, f0_ceil=800.0)
    f0 = pyworld.stonemask(x, f0, t, rate)
    return float(np.median(f0[f0 > 0]))


def test_overrides_are_clamped_and_typed() -> None:
    voice = BmoVoice()
    assert voice.with_overrides(None) is voice
    tuned = voice.with_overrides(
        {"pitch_hz": 9999, "timbre": 0.1, "intonation": "alto", "enabled": False, "length": True}
    )
    assert tuned.pitch_hz == 500.0 and tuned.timbre == 0.8
    assert tuned.intonation == voice.intonation  # not a number: ignored
    assert tuned.length == voice.length  # a bool is not a number
    assert tuned.enabled is False


def test_screen_body_maps_to_overrides() -> None:
    body = BmoVoiceBody.model_validate({"pitchHz": 300, "presence": False})
    assert body.overrides() == {"pitch_hz": 300.0, "presence": False}
    with pytest.raises(ValueError):
        BmoVoiceBody.model_validate({"robot": True})


def test_off_returns_piper_as_it_is() -> None:
    wav = tone_wav()
    assert bmo_voice.apply(wav, BmoVoice(enabled=False)) == wav


@needs_pyworld
def test_moves_pitch_to_bmo_keeping_duration() -> None:
    wav = tone_wav(150.0)
    out = bmo_voice.apply(wav, BmoVoice())
    assert abs(median_f0(out) - 276.0) < 20
    with wave.open(io.BytesIO(wav)) as a, wave.open(io.BytesIO(out)) as b:
        assert b.getframerate() == a.getframerate() and b.getnchannels() == 1
        assert abs(b.getnframes() - a.getnframes()) < a.getframerate() * 0.05
    higher = bmo_voice.apply(wav, BmoVoice(pitch_hz=350.0, presence=False, timbre=1.0))
    assert abs(median_f0(higher) - 350.0) < 25


def fake_piper(tmp_path: Path, wav: bytes) -> str:
    """Writes `wav` as Piper's output and records its arguments."""
    (tmp_path / "out.wav").write_bytes(wav)
    script = tmp_path / "piper"
    script.write_text(
        "#!/bin/sh\n"
        f'echo "$@" > "{tmp_path}/args"\n'
        'while [ "$1" != "--output_file" ]; do shift; done\n'
        f'cat > /dev/null; cp "{tmp_path}/out.wav" "$2"\n'
    )
    script.chmod(script.stat().st_mode | stat.S_IEXEC)
    return str(script)


@pytest.mark.anyio
async def test_piper_applies_the_effect_and_its_pace(tmp_path: Path) -> None:
    model = tmp_path / "voice.onnx"
    model.write_bytes(b"x")
    wav = tone_wav()
    piper = PiperTTS(fake_piper(tmp_path, wav), model, length_scale=1.0, voice=BmoVoice())

    out = await piper.synthesize("Oi!", {"enabled": False})
    assert out == wav and piper.last_effect_ms is None
    assert (tmp_path / "args").read_text().split()[-2:] == ["--length_scale", "1"]

    if bmo_voice.AVAILABLE:
        out = await piper.synthesize("Oi!")
        assert out != wav and piper.last_effect_ms is not None
        assert (tmp_path / "args").read_text().split()[-2:] == ["--length_scale", "1.1"]


@pytest.mark.anyio
async def test_a_failing_effect_falls_back_to_piper_voice(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The effect is optional: if it breaks, BMO still speaks with Piper's own voice."""
    model = tmp_path / "voice.onnx"
    model.write_bytes(b"x")
    wav = tone_wav()
    piper = PiperTTS(fake_piper(tmp_path, wav), model, voice=BmoVoice())

    def broken(_wav: bytes, _voice: BmoVoice) -> bytes:
        raise MemoryError("no room for WORLD")

    monkeypatch.setattr(bmo_voice, "AVAILABLE", True)
    monkeypatch.setattr(bmo_voice, "apply", broken)
    out = await piper.synthesize("Oi!")
    assert out == wav
    assert piper.last_effect_ms is None and piper.effect_failures == 1


@pytest.mark.anyio
async def test_a_piper_that_hangs_is_a_timeout_error(tmp_path: Path) -> None:
    """Piper stuck (the Pi busy): a normal ProviderError, so the speech API answers 502 and the
    screen uses its fallback voice, instead of an unhandled 500."""
    model = tmp_path / "voice.onnx"
    model.write_bytes(b"x")
    script = tmp_path / "piper"
    script.write_text("#!/bin/sh\nexec sleep 10\n")
    script.chmod(script.stat().st_mode | stat.S_IEXEC)
    piper = PiperTTS(str(script), model, timeout_s=0.2)
    with pytest.raises(ProviderError) as exc:
        await piper.synthesize("Oi!", {"enabled": False})
    assert exc.value.kind == "timeout"


def test_speech_api_reports_and_accepts_the_voice(tmp_path: Path) -> None:
    model = tmp_path / "voice.onnx"
    model.write_bytes(b"x")
    wav = tone_wav(seconds=0.5)
    with make_client(piper_bin=fake_piper(tmp_path, wav), piper_model=str(model)) as client:
        config = client.get("/api/speech/config").json()
        assert config["bmoVoice"]["available"] is bmo_voice.AVAILABLE
        assert config["bmoVoice"]["defaults"]["pitchHz"] == 276.0
        res = client.post(
            "/api/speech/synthesize", json={"text": "Oi, BMO!", "voice": {"enabled": False}}
        )
        assert res.status_code == 200 and res.content == wav
        assert res.headers["X-Voice-Effect-Ms"] == "0"
        bad = client.post("/api/speech/synthesize", json={"text": "Oi", "voice": {"robot": 1}})
        assert bad.status_code == 422
