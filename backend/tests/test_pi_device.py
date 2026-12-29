"""Milestone 6 (Raspberry Pi): GPIO buttons, the camera module, diagnostics. No real hardware:
gpiozero and Picamera2 are replaced by fakes with the same small surface."""

from __future__ import annotations

import asyncio
import io
from typing import Any

import pytest

from app.assistant.camera import CameraBroker, CameraError
from app.core.config import Settings
from app.device.diagnostics import Diagnostics
from app.hardware import create_hardware
from app.hardware.buttons import TRIANGLE_HOLD_S
from app.hardware.gpio import DEFAULT_PINS, GpioHardware, GpioUnavailable, parse_pins
from app.hardware.picamera import Picamera2Camera, still_size
from app.protocol import CameraCaptureEndedEvent, CameraCaptureEvent
from tests.test_api import make_client

pytestmark = pytest.mark.anyio


# --- GPIO ------------------------------------------------------------------------------------


class FakeButton:
    """gpiozero.Button's surface: when_pressed / when_released callbacks, close()."""

    made: list[FakeButton] = []

    def __init__(self, pin: int, *, pull_up: bool, bounce_time: float) -> None:
        self.pin, self.pull_up, self.bounce_time = pin, pull_up, bounce_time
        self.when_pressed: Any = None
        self.when_released: Any = None
        self.closed = False
        self.is_pressed = False
        FakeButton.made.append(self)

    def press(self) -> None:
        self.is_pressed = True
        self.when_pressed(self)

    def release(self) -> None:
        self.is_pressed = False
        self.when_released(self)

    def close(self) -> None:
        self.closed = True


def gpio() -> tuple[GpioHardware, list[tuple[str, str]], dict[int, FakeButton]]:
    FakeButton.made = []
    hw = GpioHardware(parse_pins(DEFAULT_PINS), bounce_s=0.02, button_factory=FakeButton)
    got: list[tuple[str, str]] = []
    hw.start(lambda b, a: got.append((b, a)))
    return hw, got, {b.pin: b for b in FakeButton.made}


def test_pin_map_parsing() -> None:
    pins = parse_pins(DEFAULT_PINS)
    assert pins["red"] == 24 and pins["triangle"] == 5 and len(pins) == 7
    for bad in (
        "up=17",  # missing buttons
        DEFAULT_PINS.replace("red=24", "red=17"),  # same pin twice
        DEFAULT_PINS.replace("red=24", "red=40"),  # not a BCM GPIO
        DEFAULT_PINS + ",start=6",  # not a physical button
        DEFAULT_PINS.replace("red=24", "red=x"),
        DEFAULT_PINS + ",up=6",  # the same button declared twice (last would silently win)
        DEFAULT_PINS.replace("up=17", "up=17,up=17"),
    ):
        with pytest.raises(ValueError):
            parse_pins(bad)


def test_pin_map_errors_name_the_conflict() -> None:
    with pytest.raises(ValueError, match="'up' twice"):
        parse_pins(DEFAULT_PINS + ",up=6")
    with pytest.raises(ValueError, match="GPIO17 for both 'up' and 'red'"):
        parse_pins(DEFAULT_PINS.replace("red=24", "red=17"))


def test_gpio_buttons_become_game_buttons() -> None:
    hw, got, by_pin = gpio()
    assert all(b.pull_up and b.bounce_time == 0.02 for b in by_pin.values())
    by_pin[24].press()  # red
    by_pin[24].release()
    by_pin[17].press()  # up
    assert got == [("a", "press"), ("a", "release"), ("up", "press")]
    assert hw.describe()["pins"]["green"] == 25
    hw.stop()
    assert all(b.closed for b in by_pin.values())


def test_gpio_triangle_tap_is_select() -> None:
    _, got, by_pin = gpio()
    by_pin[5].press()
    by_pin[5].release()  # well before TRIANGLE_HOLD_S
    assert got == [("select", "press"), ("select", "release")]
    assert TRIANGLE_HOLD_S > 0.1


def test_gpio_failure_closes_what_was_opened() -> None:
    opened: list[FakeButton] = []

    def flaky(pin: int, **kw: Any) -> FakeButton:
        if len(opened) == 3:
            raise RuntimeError("GPIO busy")
        b = FakeButton(pin, **kw)
        opened.append(b)
        return b

    hw = GpioHardware(parse_pins(DEFAULT_PINS), button_factory=flaky)
    with pytest.raises(GpioUnavailable, match="GPIO busy"):
        hw.start(lambda b, a: None)
    assert all(b.closed for b in opened)


def test_gpio_adapter_says_what_it_sees() -> None:
    """GET /api/device/buttons and `bmo.sh buttons` rely on this: the pins, what is held now,
    and the last edges (physical) and events (what BMO got), button names and times only."""
    hw, got, by_pin = gpio()
    by_pin[24].press()  # red, still held
    info = hw.describe()
    assert info["adapter"] == "gpio" and info["open"] is True
    assert info["bounceMs"] == 20 and info["holdMs"] == 600
    assert info["pressed"]["red"] is True and info["pressed"]["green"] is False
    assert info["pinFactory"] is None  # the fake has no gpiozero pin factory
    by_pin[24].release()
    by_pin[5].press()  # triangle tap
    by_pin[5].release()
    recent = [(e["kind"], e["button"], e["action"]) for e in hw.describe()["recent"]]
    assert recent == [
        ("edge", "red", "press"),
        ("event", "a", "press"),
        ("edge", "red", "release"),
        ("event", "a", "release"),
        ("edge", "triangle", "press"),
        ("edge", "triangle", "release"),
        ("event", "select", "press"),
        ("event", "select", "release"),
    ]
    seqs = [e["seq"] for e in hw.describe()["recent"]]
    assert seqs == sorted(seqs) and len(set(seqs)) == len(seqs)
    hw.stop()
    assert hw.describe()["open"] is False and hw.describe()["pressed"] == {}


def test_gpio_stop_cancels_a_triangle_hold() -> None:
    """Stopping the adapter with the triangle down must not fire START afterwards (into a
    runtime that is shutting down)."""
    import time

    hw, got, by_pin = gpio()
    by_pin[5].press()
    hw.stop()
    time.sleep(TRIANGLE_HOLD_S + 0.15)
    assert got == []


def test_create_hardware_gpio_from_settings() -> None:
    settings = Settings(_env_file=None, hardware="gpio", gpio_pins=DEFAULT_PINS)  # type: ignore[call-arg]
    hw = create_hardware(settings)
    assert isinstance(hw, GpioHardware) and hw.pins["left"] == 22


def test_without_gpio_the_screen_still_comes_up() -> None:
    # This computer has no gpiozero (or no GPIO): the backend falls back to the mock.
    with make_client(hardware="gpio") as c:
        rt = c.app.state.runtime  # type: ignore[attr-defined]
        if rt.hardware_error is None:
            pytest.skip("this machine really has GPIO")
        assert "gpio" not in rt.device.capabilities()
        assert c.get("/api/health").json()["status"] == "ok"
        gpio_check = next(
            x for x in c.get("/api/device/diagnostics").json()["checks"] if x["id"] == "gpio"
        )
        assert gpio_check["status"] == "fail"


def test_buttons_endpoint_follows_real_presses_through_the_runtime(monkeypatch: Any) -> None:
    import time

    FakeButton.made = []
    monkeypatch.setattr(
        "app.core.runtime.create_hardware",
        lambda s: GpioHardware(parse_pins(DEFAULT_PINS), button_factory=FakeButton),
    )
    with make_client(hardware="gpio") as c:
        assert c.get("/api/health").json()["hardwareActive"] == "gpio"
        by_pin = {b.pin: b for b in FakeButton.made}
        by_pin[25].press()  # green: B
        by_pin[25].release()
        body = c.get("/api/device/buttons").json()
        assert body["adapter"] == "gpio" and body["configured"] == "gpio" and body["error"] is None
        assert body["pins"]["green"] == 25 and body["open"] is True
        kinds = [(e["kind"], e["button"], e["action"]) for e in body["recent"]]
        assert kinds[:2] == [("edge", "green", "press"), ("event", "b", "press")]
        # A press that fails on the event loop is logged, not silently lost.
        rt = c.app.state.runtime  # type: ignore[attr-defined]
        errors: list[str] = []

        async def boom(button: str, action: str) -> None:
            raise RuntimeError("controller broke")

        monkeypatch.setattr(rt.controller, "handle_button", boom)
        monkeypatch.setattr(
            "app.core.runtime.log.error", lambda msg, *a, **kw: errors.append(msg % a)
        )
        by_pin[24].press()
        deadline = time.monotonic() + 3
        while not errors and time.monotonic() < deadline:
            time.sleep(0.02)
        assert errors and "controller broke" in errors[0]
    assert all(b.closed for b in FakeButton.made)  # stopped with the backend


# --- Camera module (Picamera2) ----------------------------------------------------------------


class FakePicamera2:
    def __init__(self, fail: str | None = None) -> None:
        self.fail = fail
        self.calls: list[str] = []
        self.size: tuple[int, int] | None = None

    def create_still_configuration(self, main: dict[str, Any]) -> dict[str, Any]:
        self.size = main["size"]
        return {"main": main}

    def configure(self, config: dict[str, Any]) -> None:
        self.calls.append("configure")

    def start(self) -> None:
        self.calls.append("start")

    def capture_file(self, buf: io.BytesIO, format: str) -> None:
        if self.fail:
            raise RuntimeError(self.fail)
        assert format == "jpeg"
        buf.write(b"\xff\xd8\xff\xe0" + b"\x00" * 32)

    def stop(self) -> None:
        self.calls.append("stop")

    def close(self) -> None:
        self.calls.append("close")


def test_still_size_is_4_3_and_even() -> None:
    assert still_size(768) == (768, 576)
    w, h = still_size(641)
    assert w % 2 == 0 and h % 2 == 0 and w == 640


async def test_picamera_takes_one_jpeg_and_closes_the_camera() -> None:
    cam = FakePicamera2()
    frame = await Picamera2Camera(open_camera=lambda: cam, warmup_s=0).capture(768)
    assert frame.image.mime_type == "image/jpeg" and (frame.width, frame.height) == (768, 576)
    assert cam.calls == ["configure", "start", "stop", "close"]  # never left on


async def test_picamera_failure_still_closes() -> None:
    cam = FakePicamera2(fail="sensor timeout")
    with pytest.raises(CameraError) as info:
        await Picamera2Camera(open_camera=lambda: cam, warmup_s=0).capture(768)
    assert info.value.code == "failed" and cam.calls[-2:] == ["stop", "close"]


class FakeDeviceCamera:
    def __init__(self, error: str | None = None) -> None:
        self.error = error
        self.sizes: list[int] = []

    async def capture(self, max_size: int) -> Any:
        self.sizes.append(max_size)
        if self.error:
            raise CameraError(self.error)
        return await Picamera2Camera(open_camera=FakePicamera2, warmup_s=0).capture(max_size)


async def test_broker_with_device_camera_needs_no_screen() -> None:
    events: list[Any] = []
    delays: list[float] = []

    async def emit(e: Any) -> None:
        events.append(e)

    async def sleep(s: float) -> None:
        delays.append(s)

    device = FakeDeviceCamera()
    broker = CameraBroker(
        emit, screens=lambda: 0, countdown_ms=2000, device=device, sleep=sleep, max_size=640
    )
    frame = await broker.capture()
    assert frame.width == 640 and device.sizes == [640]
    start, end = events
    assert isinstance(start, CameraCaptureEvent) and start.source == "device"
    assert isinstance(end, CameraCaptureEndedEvent) and end.reason == "done"
    assert delays == [2.0]  # the same countdown the screen shows


async def test_broker_device_keep_photo_uses_its_size_and_countdown() -> None:
    """ "BMO, tira uma foto" with the camera module: album size and countdown, no thumbnail."""
    events: list[Any] = []
    delays: list[float] = []

    async def emit(e: Any) -> None:
        events.append(e)

    async def sleep(s: float) -> None:
        delays.append(s)

    device = FakeDeviceCamera()
    broker = CameraBroker(emit, screens=lambda: 0, device=device, sleep=sleep)
    frame = await broker.capture(purpose="keep", max_size=1280, thumb_size=192, countdown_ms=3000)
    assert device.sizes == [1280] and frame.thumb is None and delays == [3.0]
    start = events[0]
    assert start.purpose == "keep" and start.source == "device" and start.thumb_size is None


async def test_broker_device_failure_tells_the_screen() -> None:
    events: list[Any] = []

    async def emit(e: Any) -> None:
        events.append(e)

    broker = CameraBroker(
        emit,
        screens=lambda: 1,
        countdown_ms=0,
        device=FakeDeviceCamera(error="missing"),
        sleep=lambda s: asyncio.sleep(0),
    )
    with pytest.raises(CameraError) as info:
        await broker.capture()
    assert info.value.code == "missing"
    assert events[-1].reason == "failed"


def test_camera_capability_with_the_module_and_no_screen() -> None:
    with make_client(camera_source="picamera2", llm_provider="mock") as c:
        rt = c.app.state.runtime  # type: ignore[attr-defined]
        assert rt.camera.device is not None
        assert rt.hub.client_count == 0
        assert ("camera" in rt.device.capabilities()) == rt.provider.can_see()


# --- Diagnostics -----------------------------------------------------------------------------

PI_FILES = {
    "/proc/device-tree/model": "Raspberry Pi 5 Model B Rev 1.0\x00",
    "/proc/meminfo": "MemTotal:  8245000 kB\nMemAvailable: 6100000 kB\n",
    "/sys/class/thermal/thermal_zone0/temp": "52300\n",
    "/etc/os-release": 'PRETTY_NAME="Debian GNU/Linux 13 (trixie)"\n',
}
PI_COMMANDS = {
    "vcgencmd": "throttled=0x50000\n",
    "timedatectl": "NTPSynchronized=yes\nTimezone=America/Sao_Paulo\n",
    "ip": "default via 192.168.0.1 dev wlan0 proto dhcp\n",
    "aplay": (
        "card 0: vc4hdmi0 [vc4-hdmi-0], device 0\ncard 2: Device [USB Audio Device], device 0\n"
    ),
    "arecord": "card 2: Device [USB Audio Device], device 0: USB Audio\n",
    "rpicam-hello": (
        "Available cameras\n-----------------\n"
        "0 : imx708 [4608x2592 10-bit RGGB] (/base/axi/pcie@120000/rp1/i2c@88000/imx708@1a)\n"
    ),
    "systemctl": "active\n",
    "loginctl": "Linger=yes\n",
}


def diag(
    chips: list[tuple[str, bool]] | None = None, runtime: Any = None, **settings: Any
) -> dict[str, dict[str, Any]]:
    s = Settings(_env_file=None, **settings)  # type: ignore[call-arg]
    d = Diagnostics(
        s,
        run=lambda cmd: PI_COMMANDS.get(cmd[0]),
        read=PI_FILES.get,
        has_module=lambda name: True,
        runtime=runtime,
        gpio_chips=lambda: [("/dev/gpiochip4", True)] if chips is None else chips,
    )
    return {c["id"]: c for c in d.report()["checks"]}


class GpioRuntime:
    """What the diagnostics read from a running backend whose GPIO opened."""

    hardware_error = None

    class hardware:  # noqa: N801 (stands in for the adapter object)
        @staticmethod
        def describe() -> dict[str, Any]:
            return {
                "adapter": "gpio",
                "pinFactory": "LGPIOFactory",
                "pins": parse_pins(DEFAULT_PINS),
                "open": True,
            }


def test_diagnostics_on_a_healthy_pi() -> None:
    checks = diag(
        runtime=GpioRuntime(),
        hardware="gpio",
        camera_source="picamera2",
        timezone="America/Sao_Paulo",
    )
    assert checks["board"]["status"] == "ok" and "8 GB" in checks["board"]["detail"]
    assert checks["temperature"]["detail"] == "52 °C"
    assert checks["camera"]["status"] == "ok" and "imx708" in checks["camera"]["detail"]
    assert (
        checks["audio_out"]["status"] == "ok"
        and "USB Audio Device" in checks["audio_out"]["detail"]
    )
    assert checks["clock"]["status"] == "ok" and checks["network"]["detail"].endswith("wlan0")
    assert checks["gpio"]["status"] == "ok" and checks["services"]["status"] == "ok"
    # 0x50000: under-voltage and throttling happened since boot, not now.
    assert checks["power"]["status"] == "warn" and "subtensão" in checks["power"]["detail"]


def test_diagnostics_explain_what_is_missing() -> None:
    PI_COMMANDS_BACKUP = dict(PI_COMMANDS)
    try:
        PI_COMMANDS["vcgencmd"] = "throttled=0x1\n"  # under-voltage right now
        PI_COMMANDS["rpicam-hello"] = "No cameras available!\n"
        PI_COMMANDS["aplay"] = "card 0: vc4hdmi0 [vc4-hdmi-0], device 0\n"
        PI_COMMANDS["timedatectl"] = "NTPSynchronized=no\nTimezone=Etc/UTC\n"
        checks = diag(hardware="mock", camera_source="picamera2")
    finally:
        PI_COMMANDS.clear()
        PI_COMMANDS.update(PI_COMMANDS_BACKUP)
    assert checks["power"]["status"] == "fail" and "27 W" in checks["power"]["hint"]
    assert checks["camera"]["status"] == "fail"
    assert checks["audio_out"]["status"] == "warn"  # a Pi without a USB adapter
    assert checks["clock"]["status"] == "warn"
    assert checks["gpio"]["status"] == "warn" and "BMO_HARDWARE=gpio" in checks["gpio"]["hint"]


def test_diagnostics_gpio_permissions_and_simulated_fallback() -> None:
    checks = diag(chips=[("/dev/gpiochip4", False)], hardware="gpio")
    assert checks["gpio"]["status"] == "fail" and "grupo gpio" in checks["gpio"]["hint"]

    class Rt:
        hardware_error = "could not open the GPIO pins: busy"
        hardware = None

    checks = diag(runtime=Rt(), hardware="gpio")
    assert checks["gpio"]["status"] == "fail" and "SIMULADO" in checks["gpio"]["detail"]
    checks = diag(runtime=GpioRuntime(), hardware="gpio")
    assert checks["gpio"]["status"] == "ok"
    assert checks["gpio"]["detail"].startswith("hardware real (LGPIOFactory)")
    assert "red=24" in checks["gpio"]["detail"]
    # BMO stopped (bmo.sh diag without the backend): the settings alone cannot say the pins
    # opened, so it no longer claims "hardware real".
    checks = diag(hardware="gpio")
    assert checks["gpio"]["status"] == "info" and "não está rodando" in checks["gpio"]["detail"]


def test_diagnostics_endpoint_is_available_in_production() -> None:
    with make_client(env="production") as c:
        body = c.get("/api/device/diagnostics").json()
        assert body["status"] in ("ok", "warn", "fail")
        assert {"board", "gpio", "camera", "audio_in", "screen"} <= {
            x["id"] for x in body["checks"]
        }


def test_diagnostics_venv_must_see_system_packages() -> None:
    import sys
    from pathlib import Path

    if sys.prefix == sys.base_prefix:
        pytest.skip("tests not running in a venv")
    cfg = str(Path(sys.prefix) / "pyvenv.cfg")
    try:
        PI_FILES[cfg] = "home = /usr/bin\ninclude-system-site-packages = false\n"
        assert diag()["venv"]["status"] == "fail"
        PI_FILES[cfg] = "home = /usr/bin\ninclude-system-site-packages = true\n"
        assert diag()["venv"]["status"] == "ok"
    finally:
        PI_FILES.pop(cfg, None)


def _diag_with(commands: dict[tuple[str, ...], str | None], runtime: Any = None, **settings: Any):
    s = Settings(_env_file=None, **settings)  # type: ignore[call-arg]
    d = Diagnostics(
        s,
        run=lambda cmd: commands.get(tuple(cmd)),
        read=PI_FILES.get,
        has_module=lambda name: True,
        runtime=runtime,
        gpio_chips=lambda: [("/dev/gpiochip4", True)],
    )
    return {c["id"]: c for c in d.report()["checks"]}


def test_diagnostics_for_wifi_shutdown_and_the_spotify_player(tmp_path: Any) -> None:
    models = tmp_path / "models" / "wakeword"
    models.mkdir(parents=True)
    for name in ("silero_vad.onnx", "melspectrogram.onnx", "embedding_model.onnx"):
        (models / name).write_bytes(b"x")
    nm = ("nmcli", "-t", "-f", "DEVICE,TYPE,STATE", "device")
    can = (
        "busctl",
        "call",
        "org.freedesktop.login1",
        "/org/freedesktop/login1",
        "org.freedesktop.login1.Manager",
        "CanPowerOff",
    )
    commands: dict[tuple[str, ...], str | None] = {
        nm: "wlan0:wifi:connected\nlo:loopback:unmanaged\n",
        ("nmcli", "networking", "connectivity"): "portal\n",
        can: 's "challenge"\n',
    }

    class Music:
        def receiver_view(self) -> dict[str, Any]:
            focus = {"state": "ducked", "pausedByFocus": False, "ducked": True}
            return {"player": "online", "focus": focus}

    class Rt:
        music = Music()

    checks = _diag_with(commands, Rt(), device_mode="device", frontend_dist=tmp_path)
    wifi = checks["wifi"]
    assert wifi["status"] == "warn" and "portal" in wifi["detail"] and "portal" in wifi["hint"]
    assert checks["shutdown"]["status"] == "warn" and "challenge" in checks["shutdown"]["detail"]
    # No Widevine yet in the kiosk profile: Spotify cannot play on the screen.
    spotify = checks["spotify_player"]
    assert spotify["status"] == "warn" and "Widevine" in spotify["detail"]
    assert "volume abaixado" in checks["audio_focus"]["detail"]
    voice = checks["voice_models"]
    assert voice["status"] == "warn" and "wake word" in voice["detail"]
    (models / "hey_bimo.onnx").write_bytes(b"x")
    commands[can] = 's "yes"\n'
    commands[("nmcli", "networking", "connectivity")] = "full\n"
    # Chromium downloaded Widevine by itself (the hint it writes in the kiosk profile).
    from app.device.diagnostics import KIOSK_WIDEVINE_HINT

    hint = '{"Path":"/home/bmo/.config/bmo-kiosk/WidevineCdm/4.10.3112.0"}'
    PI_FILES[str(KIOSK_WIDEVINE_HINT)] = hint
    try:
        checks = _diag_with(commands, Rt(), device_mode="device", frontend_dist=tmp_path)
    finally:
        del PI_FILES[str(KIOSK_WIDEVINE_HINT)]
    assert (
        checks["voice_models"]["status"] == "ok" and "Hey BMO" in checks["voice_models"]["detail"]
    )
    assert checks["shutdown"]["status"] == "ok" and checks["wifi"]["status"] == "ok"
    assert checks["spotify_player"] == {
        **checks["spotify_player"],
        "status": "ok",
        "detail": "player da tela pronto, Widevine 4.10.3112.0",
    }
    # Outside device mode Wi-Fi and power are simulated, and say so.
    checks = _diag_with({}, None, device_mode="browser")
    assert "simulado" in checks["wifi"]["detail"] and "simulado" in checks["shutdown"]["detail"]


def test_diagnostics_for_saves_backups_rest_and_power_without_personal_data(
    tmp_path: Any,
) -> None:
    """§21: save compatibility, the adventure projection, backups, brightness, the shutdown
    coordinator, with counts and versions only."""
    import json as _json

    from tests.test_api import make_client

    slot = tmp_path / "game" / "slots" / "main"
    slot.mkdir(parents=True)
    (slot / "save.json").write_text(
        _json.dumps({"version": 7, "meta": {"saveId": "s"}, "player": "Segredo da Babi"})
    )
    broken = tmp_path / "game" / "slots" / "aventura2"
    broken.mkdir()
    (broken / "save.json").write_text("{nope")
    with make_client(
        env="development",
        save_dir=tmp_path / "game",
        assistant_data_dir=tmp_path / "assistant",
        backup_dir=tmp_path / "backups",
        backlight_dir=tmp_path / "nothing",
    ) as client:
        rt = client.app.state.runtime  # type: ignore[attr-defined]
        assert rt.memory is not None
        rt.memory.add("Luís tem medo de abelhas", "outro")
        body = client.get("/api/device/diagnostics").json()
        checks = {c["id"]: c for c in body["checks"]}
        saves = checks["saves"]
        assert saves["status"] == "warn" and "aventura2" in saves["detail"]
        assert "main v7" in saves["detail"]
        assert (
            checks["backups"]["status"] == "info"
            and "nenhum pendrive" in checks["backups"]["detail"]
        )
        assert "sozinho após 10 min" in checks["rest"]["detail"]
        assert "só escurece a imagem" in checks["rest"]["detail"]
        assert "simulado" in checks["shutdown"]["detail"]
        text = _json.dumps(body)
        for private in ("Segredo", "Babi", "abelhas", "Luís"):
            assert private not in text
        res = client.post(
            "/api/data/backup", json={"destination": "internal"}, headers={"X-BMO-Local": "1"}
        )
        assert res.json()["ok"]
        checks = {c["id"]: c for c in client.get("/api/device/diagnostics").json()["checks"]}
        assert checks["backups"]["status"] == "ok" and "1 cópia" in checks["backups"]["detail"]
