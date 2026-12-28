"""Configurações → Volume: PipeWire's default output (wpctl), simulated off the device."""

from __future__ import annotations

import pytest

from app.device.volume import (
    SimulatedVolume,
    VolumeError,
    WpctlVolume,
    create_volume,
)
from tests.test_api import make_client

pytestmark = pytest.mark.anyio

LOCAL = {"X-BMO-Local": "1"}


class FakeWpctl:
    def __init__(self, out: str = "Volume: 0.40\n", code: int = 0) -> None:
        self.out = out
        self.code = code
        self.calls: list[list[str]] = []

    async def __call__(self, argv: list[str], timeout_s: float) -> tuple[int, str, str]:
        self.calls.append(argv)
        return self.code, self.out, "" if self.code == 0 else "no sink"


async def test_reads_the_default_output() -> None:
    v = WpctlVolume(run_cmd=FakeWpctl("Volume: 0.40\n"))
    s = await v.get()
    assert (s.percent, s.muted) == (40, False)
    muted = await WpctlVolume(run_cmd=FakeWpctl("Volume: 0.75 [MUTED]\n")).get()
    assert (muted.percent, muted.muted) == (75, True)


async def test_sets_never_above_100_and_unmutes() -> None:
    fake = FakeWpctl()
    s = await WpctlVolume(run_cmd=fake).set(130)
    assert s.percent == 100
    assert fake.calls == [
        ["wpctl", "set-volume", "-l", "1.0", "@DEFAULT_AUDIO_SINK@", "1.00"],
        ["wpctl", "set-mute", "@DEFAULT_AUDIO_SINK@", "0"],
    ]
    fake.calls.clear()
    zero = await WpctlVolume(run_cmd=fake).set(0)
    assert zero.muted and fake.calls[1][-1] == "1"


async def test_wpctl_failures_are_volume_errors() -> None:
    with pytest.raises(VolumeError):
        await WpctlVolume(run_cmd=FakeWpctl(code=1)).get()
    with pytest.raises(VolumeError):
        await WpctlVolume(run_cmd=FakeWpctl("nothing useful")).get()

    async def missing(argv: list[str], timeout_s: float) -> tuple[int, str, str]:
        raise FileNotFoundError("wpctl")

    with pytest.raises(VolumeError):
        await WpctlVolume(run_cmd=missing).set(50)


def test_only_the_device_touches_the_real_volume() -> None:
    assert isinstance(create_volume("auto", "browser"), SimulatedVolume)
    assert isinstance(create_volume("auto", "device"), WpctlVolume)
    assert isinstance(create_volume("wpctl", "browser"), WpctlVolume)
    assert isinstance(create_volume("simulated", "device"), SimulatedVolume)


def test_volume_api_is_screen_only_and_simulated_in_development() -> None:
    with make_client() as client:
        assert client.get("/api/volume").status_code == 403
        assert (
            client.post(
                "/api/volume",
                json={"percent": 10},
                headers={**LOCAL, "Origin": "https://evil.example"},
            ).status_code
            == 403
        )
        first = client.get("/api/volume", headers=LOCAL).json()
        assert first == {"percent": 80, "muted": False, "step": 10, "adapter": "simulated"}
        out = client.post("/api/volume", json={"percent": 50}, headers=LOCAL).json()
        assert out["percent"] == 50
        assert client.get("/api/volume", headers=LOCAL).json()["percent"] == 50
        assert client.post("/api/volume", json={"percent": 101}, headers=LOCAL).status_code == 422


def test_volume_api_says_when_the_speaker_cannot_be_reached() -> None:
    with make_client() as client:
        rt = client.app.state.runtime  # type: ignore[attr-defined]
        rt.volume = WpctlVolume(run_cmd=FakeWpctl(code=1))
        r = client.get("/api/volume", headers=LOCAL)
        assert r.status_code == 503 and r.json()["detail"] == "volume_unavailable"
