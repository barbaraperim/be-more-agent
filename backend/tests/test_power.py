"""Turning BMO off: two-step confirmation from the screen only, the shutdown steps with
timeouts, what happens when something fails, the systemd adapter, and voice only opening
the dialog."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest

from app.assistant.providers.commands import match_command
from app.power.adapter import PowerError, SimulatedPower, SystemdPower, create_power
from app.power.coordinator import PowerService, Step
from tests.test_api import make_client, skip_snapshot

pytestmark = pytest.mark.anyio
LOCAL = {"X-BMO-Local": "1"}


class Recorder:
    def __init__(self) -> None:
        self.log: list[str] = []
        self.blocked: list[bool] = []

    async def set_shutting_down(self, value: bool) -> None:
        self.blocked.append(value)

    def step(self, name: str, *, fail: bool = False, slow: bool = False, critical: bool = False):
        async def run() -> None:
            if slow:
                await asyncio.sleep(10)
            if fail:
                raise RuntimeError("boom")
            self.log.append(name)

        return Step(name, run, 0.05, critical=critical)


class FailingPower(SimulatedPower):
    def __init__(self, failures: int) -> None:
        super().__init__()
        self.failures = failures

    async def run(self, action: Any) -> None:
        if self.failures > 0:
            self.failures -= 1
            raise PowerError("denied")
        await super().run(action)


async def _nosleep(_: float) -> None:
    return None


def service(rec: Recorder, steps: list[Step], adapter: Any = None, **kw: Any) -> PowerService:
    return PowerService(
        adapter or SimulatedPower(),
        lambda action: steps,
        set_shutting_down=rec.set_shutting_down,
        sleep=_nosleep,
        simulated_wake_s=3600,
        **kw,
    )


async def test_confirmation_needs_the_fresh_one_time_token() -> None:
    rec = Recorder()
    now = [0.0]
    power = service(rec, [], clock=lambda: now[0])
    assert (await power.confirm("guess"))["error"] == "not_confirmed"
    token = power.request("poweroff")["token"]
    assert (await power.confirm("wrong"))["error"] == "not_confirmed"
    assert (await power.confirm(token))["error"] == "not_confirmed"  # single use, even if wrong
    token = power.request("poweroff")["token"]
    now[0] = 31.0
    assert (await power.confirm(token))["error"] == "expired"  # said so, never renewed
    assert (await power.confirm(token))["error"] == "not_confirmed"  # and gone
    assert power.adapter.calls == [] and rec.blocked == []  # type: ignore[attr-defined]
    token = power.request("reboot")["token"]
    power.cancel_request()
    assert (await power.confirm(token))["error"] == "not_confirmed"


async def test_steps_run_in_order_and_optional_failures_do_not_stop_it() -> None:
    rec = Recorder()
    steps = [
        rec.step("assistant"),
        rec.step("camera", fail=True),
        rec.step("pairing", slow=True),  # times out
        rec.step("flush", critical=True),
    ]
    power = service(rec, steps)
    out = await power.confirm(power.request("poweroff")["token"])
    assert out["ok"] and out["phase"] == "accepted"
    assert rec.log == ["assistant", "flush"] and rec.blocked == [True]
    assert [(s["name"], s["ok"]) for s in out["steps"]] == [
        ("block", True),
        ("assistant", True),
        ("camera", False),
        ("pairing", False),
        ("flush", True),
        ("power", True),
    ]
    assert out["steps"][3]["error"] == "timeout"
    assert power.adapter.calls == ["poweroff"]  # type: ignore[attr-defined]


async def test_a_critical_failure_aborts_and_bmo_wakes_up() -> None:
    rec = Recorder()
    failed: list[str] = []

    async def on_failed(action: str) -> None:
        failed.append(action)

    power = service(rec, [rec.step("flush", fail=True, critical=True)], on_failed=on_failed)
    out = await power.confirm(power.request("poweroff")["token"])
    assert out == {**out, "ok": False, "error": "flush_failed", "phase": "failed"}
    assert rec.blocked == [True, False] and failed == ["poweroff"]
    assert power.adapter.calls == []  # type: ignore[attr-defined]


async def test_the_power_command_is_retried_once_then_reported() -> None:
    rec = Recorder()
    power = service(rec, [], adapter=FailingPower(1))
    assert (await power.confirm(power.request("reboot")["token"]))["ok"]
    rec = Recorder()
    power = service(rec, [], adapter=FailingPower(2))
    out = await power.confirm(power.request("reboot")["token"])
    assert out["error"] == "power_failed" and rec.blocked == [True, False]


class Gate:
    """A step that waits until the test lets it go (or cancels it)."""

    def __init__(self) -> None:
        self.started = asyncio.Event()
        self.release = asyncio.Event()

    async def run(self) -> None:
        self.started.set()
        await self.release.wait()


async def test_a_cancelled_shutdown_task_wakes_bmo_and_can_try_again() -> None:
    rec = Recorder()
    gate = Gate()
    power = service(rec, [Step("assistant", gate.run, 5.0)])
    confirm = asyncio.create_task(power.confirm(power.request("poweroff")["token"]))
    await gate.started.wait()
    assert power.status()["phase"] == "running" and power.status()["step"] == "assistant"
    assert power.request("poweroff") == {"ok": False, "error": "busy"}
    power._task.cancel()  # type: ignore[union-attr]
    with pytest.raises(asyncio.CancelledError):  # the cancellation is not swallowed
        await confirm
    assert power.phase == "failed" and power.error == "cancelled"
    assert rec.blocked == [True, False] and power.adapter.calls == []  # type: ignore[attr-defined]
    gate.release.set()
    assert (await power.confirm(power.request("poweroff")["token"]))["ok"]  # usable again


async def test_cancelled_while_blocking_or_retrying_the_power_command() -> None:
    rec = Recorder()
    blocking = asyncio.Event()

    async def slow_block(value: bool) -> None:
        rec.blocked.append(value)
        if value:
            blocking.set()
            await asyncio.sleep(10)

    power = PowerService(SimulatedPower(), lambda a: [], set_shutting_down=slow_block)
    task = asyncio.create_task(power.confirm(power.request("poweroff")["token"]))
    await blocking.wait()
    power._task.cancel()  # type: ignore[union-attr]
    with pytest.raises(asyncio.CancelledError):
        await task
    assert power.phase == "failed" and rec.blocked == [True, False]

    rec = Recorder()
    retrying = asyncio.Event()

    async def slow_sleep(_: float) -> None:
        retrying.set()
        await asyncio.sleep(10)

    power = PowerService(
        FailingPower(1), lambda a: [], set_shutting_down=rec.set_shutting_down, sleep=slow_sleep
    )
    task = asyncio.create_task(power.confirm(power.request("reboot")["token"]))
    await retrying.wait()
    assert power.step == "power"
    power._task.cancel()  # type: ignore[union-attr]
    with pytest.raises(asyncio.CancelledError):
        await task
    assert power.phase == "failed" and rec.blocked == [True, False]


async def test_a_client_that_goes_away_does_not_stop_a_confirmed_shutdown() -> None:
    rec = Recorder()
    gate = Gate()
    power = service(rec, [Step("flush", gate.run, 5.0, critical=True)])
    request = asyncio.create_task(power.confirm(power.request("poweroff")["token"]))
    await gate.started.wait()
    request.cancel()  # the HTTP request is gone
    with pytest.raises(asyncio.CancelledError):
        await request
    assert power.phase == "running"
    gate.release.set()
    out = await power.wait()
    assert out is not None and out["ok"] and power.phase == "accepted"
    assert rec.blocked == [True] and power.adapter.calls == ["poweroff"]  # type: ignore[attr-defined]


async def test_unexpected_errors_are_reported_and_recovered() -> None:
    rec = Recorder()

    def broken_steps(action: str) -> list[Step]:
        raise KeyError("oops")

    power = PowerService(SimulatedPower(), broken_steps, set_shutting_down=rec.set_shutting_down)
    out = await power.confirm(power.request("poweroff")["token"])
    assert out["ok"] is False and out["error"] == "unexpected" and rec.blocked == [True, False]

    class Weird(SimulatedPower):
        async def run(self, action: Any) -> None:
            raise ValueError("not a PowerError")

    rec = Recorder()
    power = service(rec, [], adapter=Weird())
    out = await power.confirm(power.request("poweroff")["token"])
    assert out["error"] == "power_failed" and rec.blocked == [True, False]

    async def cannot_unblock(value: bool) -> None:
        if not value:
            raise RuntimeError("controller gone")

    power = PowerService(
        SimulatedPower(),
        lambda a: [Step("x", rec.step("x", fail=True).run, 1, critical=True)],
        set_shutting_down=cannot_unblock,
    )
    out = await power.confirm(power.request("poweroff")["token"])
    assert out["error"] == "x_failed" and power.phase == "failed"  # still answers


async def test_after_the_system_accepted_nothing_wakes_bmo_up() -> None:
    rec = Recorder()

    async def accepts(argv: list[str], timeout: float) -> tuple[int, str, str]:
        return 0, "", ""

    power = PowerService(
        SystemdPower(run_cmd=accepts),
        lambda a: [],
        set_shutting_down=rec.set_shutting_down,
        sleep=_nosleep,
    )
    out = await power.confirm(power.request("poweroff")["token"])
    assert out["phase"] == "accepted" and rec.blocked == [True]
    assert power.request("poweroff") == {"ok": False, "error": "busy"}
    assert (await power.confirm("x")) == {"ok": False, "error": "busy"}
    await asyncio.sleep(0)
    assert rec.blocked == [True]  # no simulated wake on a real adapter


async def test_concurrent_confirmations_run_one_shutdown() -> None:
    rec = Recorder()
    gate = Gate()
    power = service(rec, [Step("assistant", gate.run, 5.0)])
    token = power.request("poweroff")["token"]
    first = asyncio.create_task(power.confirm(token))
    await gate.started.wait()
    assert (await power.confirm(token)) == {"ok": False, "error": "busy"}
    gate.release.set()
    assert (await first)["ok"] and power.adapter.calls == ["poweroff"]  # type: ignore[attr-defined]


async def test_systemd_adapter_uses_fixed_arguments_and_reads_logind() -> None:
    calls: list[list[str]] = []

    async def run(argv: list[str], timeout: float) -> tuple[int, str, str]:
        calls.append(argv)
        if argv[0] == "busctl":
            return 0, 's "challenge"\n', ""
        return 1, "", "Access denied"

    power = SystemdPower(run_cmd=run)
    assert await power.can("poweroff") == "challenge"
    with pytest.raises(PowerError):
        await power.run("reboot")
    assert calls[-1] == ["systemctl", "reboot", "--no-wall"]
    assert "sudo" not in " ".join(" ".join(c) for c in calls)


def test_only_device_mode_can_really_power_off() -> None:
    assert isinstance(create_power("systemd", "browser"), SimulatedPower)
    assert isinstance(create_power("auto", "browser"), SimulatedPower)
    assert isinstance(create_power("simulated", "device"), SimulatedPower)
    assert isinstance(create_power("auto", "device"), SystemdPower)


def test_voice_only_opens_the_confirmation() -> None:
    call = match_command("BMO, desliga o BMO")
    assert call is not None and call.name == "open_power_menu"
    assert call.arguments == {"action": "poweroff"}
    call = match_command("reinicia o aparelho")
    assert call is not None and call.arguments == {"action": "reboot"}
    assert match_command("desliga a música") is None or (
        match_command("desliga a música").name != "open_power_menu"  # type: ignore[union-attr]
    )


def test_power_api_is_screen_only_and_needs_the_token() -> None:
    with make_client() as client:
        assert client.post("/api/power/request", json={"action": "poweroff"}).status_code == 403
        assert (
            client.post(
                "/api/power/request",
                json={"action": "poweroff"},
                headers={**LOCAL, "Origin": "https://evil.example"},
            ).status_code
            == 403
        )
        status = client.get("/api/power/status", headers=LOCAL).json()
        assert status["simulated"] and status["phase"] == "idle"
        bad = client.post("/api/power/confirm", json={"token": "x"}, headers=LOCAL).json()
        assert bad["ok"] is False and bad["error"] == "not_confirmed"
        rt = client.app.state.runtime  # type: ignore[attr-defined]
        rt.shares.create(("x",))
        with client.websocket_connect("/ws") as ws:
            skip_snapshot(ws)
            token = client.post(
                "/api/power/request", json={"action": "poweroff"}, headers=LOCAL
            ).json()["token"]
            out = client.post("/api/power/confirm", json={"token": token}, headers=LOCAL).json()
            assert out["ok"] and out["simulated"] and out["phase"] == "accepted"
            assert ws.receive_json() == {"type": "app_mode", "mode": "shutdown"}
        assert rt.shares._shares == {}  # share links revoked on the way down
        assert rt.power.adapter.calls == ["poweroff"]


def test_voice_request_opens_settings_with_the_dialog() -> None:
    with make_client() as client:
        rt = client.app.state.runtime  # type: ignore[attr-defined]
        with client.websocket_connect("/ws") as ws:
            skip_snapshot(ws)
            asyncio.run(rt.open_power_confirm("poweroff"))
            assert ws.receive_json() == {"type": "app_mode", "mode": "settings"}
            assert ws.receive_json() == {"type": "power_confirm", "action": "poweroff"}
        assert rt.power.phase == "idle" and rt.power.adapter.calls == []
