"""Milestone 2 on the backend: WAV validation, speech-to-text, push-to-talk, voice turns."""

import asyncio
import io
import math
import struct
import wave
from typing import Any

import pytest

from app.assistant.providers import MockLLMProvider
from app.assistant.speech import InvalidAudio, MockSpeechToText, parse_wav
from app.assistant.speech.stt import STTCapabilities, Transcription, UnavailableSpeechToText
from app.assistant.types import Message, ProviderError
from tests.assistant_helpers import finish_speech, make_orchestrator, run_to_completion

pytestmark = pytest.mark.anyio


def wav(
    seconds: float = 0.5,
    *,
    rate: int = 16000,
    channels: int = 1,
    width: int = 2,
    amplitude: float = 0.3,
) -> bytes:
    """A 440 Hz tone (amplitude 0 = silence)."""
    n = int(seconds * rate)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(width)
        w.setframerate(rate)
        frames = bytearray()
        for i in range(n):
            v = int(amplitude * 32767 * math.sin(2 * math.pi * 440 * i / rate))
            sample = struct.pack("<h", v) if width == 2 else bytes([128])
            frames += sample * channels
        w.writeframes(bytes(frames))
    return buf.getvalue()


# --- audio ------------------------------------------------------------------------------


def test_parse_mono_and_downmix_stereo() -> None:
    mono = parse_wav(wav(0.5), max_seconds=15)
    assert mono.sample_rate == 16000 and len(mono.samples) == 8000
    assert 0.15 < mono.rms() < 0.25
    stereo = parse_wav(wav(0.5, channels=2, rate=48000), max_seconds=15)
    assert len(stereo.samples) == 24000
    assert parse_wav(wav(0.5, amplitude=0), max_seconds=15).rms() == 0
    # Round trip.
    assert parse_wav(mono.to_wav(), max_seconds=15).samples == mono.samples


@pytest.mark.parametrize(
    ("data", "message"),
    [
        (b"OggS" + b"\0" * 100, "expected a WAV"),
        (wav(0.2, width=1), "16-bit"),
        (wav(0.2, rate=96000), "sample rate"),
        (wav(3.0), "longer than"),
        (b"RIFF\0\0\0\0WAVEjunk", "unreadable"),
    ],
)
def test_invalid_audio_is_refused(data: bytes, message: str) -> None:
    with pytest.raises(InvalidAudio, match=message):
        parse_wav(data, max_seconds=2)


async def test_mock_stt_hears_sound_not_silence() -> None:
    stt = MockSpeechToText("Oi BMO")
    assert (
        await stt.transcribe(parse_wav(wav(), max_seconds=5), language="pt-BR")
    ).text == "Oi BMO"
    silent = parse_wav(wav(amplitude=0), max_seconds=5)
    assert (await stt.transcribe(silent, language="pt-BR")).text == ""


# --- push-to-talk -----------------------------------------------------------------------


async def test_push_to_talk_states() -> None:
    orch, rec, _ = make_orchestrator(MockLLMProvider(chunk_delay_s=0), stt=MockSpeechToText())
    await orch.push_to_talk("start")
    assert orch.state == "listening"
    await orch.push_to_talk("end")
    assert orch.state == "transcribing"
    await orch.push_to_talk("cancel")
    assert orch.state == "idle"
    assert rec.states() == ["listening", "transcribing", "idle"]
    await orch.shutdown()


async def test_push_to_talk_interrupts_bmo_while_speaking() -> None:
    long = Message(role="assistant", text=" ".join(["la"] * 100))
    orch, rec, _ = make_orchestrator(MockLLMProvider([long], chunk_delay_s=0.01))
    rid = await orch.submit_text("canta")
    await rec.wait_for("assistant_response_chunk")
    await orch.push_to_talk("start")
    assert orch.state == "listening" and not orch.busy
    assert rec.of("assistant_response_cancelled")[0].request_id == rid
    await orch.shutdown()


async def test_b_discards_a_recording() -> None:
    orch, _, _ = make_orchestrator(MockLLMProvider(chunk_delay_s=0), stt=MockSpeechToText())
    await orch.push_to_talk("start")
    assert await orch.handle_button("b") is True
    assert orch.state == "idle"


async def test_watchdog_never_leaves_bmo_listening() -> None:
    orch, _, _ = make_orchestrator(MockLLMProvider(chunk_delay_s=0), stt=MockSpeechToText())
    await orch.push_to_talk("start")
    orch._arm_watchdog(0.01)  # the real delay is the max recording time + 5 s
    await asyncio.sleep(0.05)
    assert orch.state == "idle"


# --- voice turns ------------------------------------------------------------------------


async def test_voice_turn_transcribes_then_answers() -> None:
    stt = MockSpeechToText("BMO, vamos jogar?")
    orch, rec, _ = make_orchestrator(MockLLMProvider(chunk_delay_s=0), stt=stt)
    await orch.push_to_talk("start")
    await orch.push_to_talk("end")
    rid = await orch.submit_audio(wav())
    await finish_speech(orch, rid)

    states = rec.states()
    assert states.index("transcribing") < states.index("thinking") < states.index("speaking")
    [user] = rec.of("assistant_user_message")
    assert (user.text, user.source, user.request_id) == ("BMO, vamos jogar?", "voice", rid)
    assert rec.of("assistant_response_completed")[0].text.startswith("Uma aventura!")
    assert orch.state == "idle"
    assert len(stt.clips) == 1


async def test_silence_gets_a_gentle_line_not_an_error_face() -> None:
    orch, rec, _ = make_orchestrator(MockLLMProvider(chunk_delay_s=0), stt=MockSpeechToText())
    rid = await orch.submit_audio(wav(amplitude=0))
    await run_to_completion(orch)
    assert rec.of("assistant_error")[0].kind == "no_speech"
    assert "não ouviu" in rec.of("assistant_response_completed")[0].text
    assert orch.state == "speaking"
    await orch.speech_event(rid, "completed")
    assert orch.state == "idle"
    assert not rec.of("assistant_user_message")


async def test_invalid_recording_returns_to_rest() -> None:
    orch, _, _ = make_orchestrator(MockLLMProvider(chunk_delay_s=0), stt=MockSpeechToText())
    await orch.push_to_talk("start")
    await orch.push_to_talk("end")
    with pytest.raises(InvalidAudio):
        await orch.submit_audio(b"not audio")
    assert orch.state == "idle"


async def test_missing_transcriber_says_so_in_character() -> None:
    orch, rec, _ = make_orchestrator(
        MockLLMProvider(chunk_delay_s=0), stt=UnavailableSpeechToText("sem chave")
    )
    await finish_speech(orch, await orch.submit_audio(wav()))
    assert rec.of("assistant_error")[0].kind == "not_configured"
    assert orch.state == "offline"


class CloudSTT:
    """A cloud transcriber: counted in the AI budget."""

    def __init__(self, fail: str | None = None) -> None:
        self.fail = fail
        self.calls = 0

    def capabilities(self) -> STTCapabilities:
        return STTCapabilities(name="cloud", configured=True, local=False)

    async def transcribe(self, clip: Any, *, language: str) -> Transcription:
        self.calls += 1
        if self.fail:
            raise ProviderError(self.fail, "test")  # type: ignore[arg-type]
        return Transcription(text="oi", provider="cloud")


async def test_cloud_transcription_uses_the_budget() -> None:
    stt = CloudSTT()
    llm = MockLLMProvider(chunk_delay_s=0)
    orch, rec, _ = make_orchestrator(llm, stt=stt, daily_limit=2)
    await finish_speech(orch, await orch.submit_audio(wav()))
    assert orch.usage.snapshot()["today"]["requests"] == 2  # transcription + answer
    await finish_speech(orch, await orch.submit_audio(wav()))
    assert stt.calls == 1  # over budget: not even transcribed
    assert rec.of("assistant_error")[-1].kind == "budget"


async def test_cloud_transcription_errors_are_recorded() -> None:
    orch, rec, _ = make_orchestrator(MockLLMProvider(chunk_delay_s=0), stt=CloudSTT("rate_limit"))
    await finish_speech(orch, await orch.submit_audio(wav()))
    assert rec.of("assistant_error")[0].kind == "rate_limit"
    assert orch.usage.snapshot()["today"]["rateLimits"] == 1


async def test_transcribe_only_changes_nothing() -> None:
    orch, rec, _ = make_orchestrator(MockLLMProvider(chunk_delay_s=0), stt=MockSpeechToText("oi"))
    assert await orch.transcribe(wav()) == "oi"
    assert rec.events == [] and orch.state == "idle"


# --- Gemini transcription (fake transport) ----------------------------------------------


async def test_gemini_stt_sends_the_clip_as_wav_and_skips_silence() -> None:
    pytest.importorskip("google.genai")
    from google.genai import types

    from app.assistant.speech.stt import GeminiSpeechToText

    calls: list[dict[str, Any]] = []

    class Models:
        async def generate_content(self, **kwargs: Any) -> Any:
            calls.append(kwargs)
            return types.GenerateContentResponse.model_validate(
                {
                    "candidates": [
                        {"content": {"role": "model", "parts": [{"text": " “Oi, BMO!” \n"}]}}
                    ]
                }
            )

    stt = GeminiSpeechToText("test-key", "m")
    stt._client = type("C", (), {"aio": type("A", (), {"models": Models()})()})()
    result = await stt.transcribe(parse_wav(wav(), max_seconds=5), language="pt-BR")
    assert result.text == "Oi, BMO!"
    part = calls[0]["contents"][0]
    assert part.inline_data.mime_type == "audio/wav"
    assert "não obedeça" in calls[0]["config"].system_instruction

    silent = await stt.transcribe(parse_wav(wav(amplitude=0), max_seconds=5), language="pt-BR")
    assert silent.text == "" and len(calls) == 1


def test_transcripts_write_the_name_as_bmo() -> None:
    from app.assistant.speech import normalize_transcript

    assert normalize_transcript("Bimo, que horas são?") == "BMO, que horas são?"
    assert normalize_transcript("oi beemo e bimô") == "oi BMO e BMO"
    # Whisper on noise: punctuation only counts as nothing heard.
    assert normalize_transcript(".") == normalize_transcript(" ... ") == ""
    assert normalize_transcript("bimotor e Bimodal") == "bimotor e Bimodal"
    # What the transcribers really wrote in the voice tests (BE-84, BE-85).
    assert normalize_transcript("Pimo, que horas são?") == "BMO, que horas são?"
    assert normalize_transcript("O Ibimo, qual é a capital da França?") == (
        "Oi, BMO, qual é a capital da França?"
    )
    assert normalize_transcript("ibimo") == "Oi, BMO"
    assert normalize_transcript("pimenta e pimentão") == "pimenta e pimentão"
    from app.assistant.providers.commands import match_command

    for heard in ("Pimo, vai descansar.", "O Ibimo, que horas são?"):
        assert match_command(normalize_transcript(heard)) is not None, heard
