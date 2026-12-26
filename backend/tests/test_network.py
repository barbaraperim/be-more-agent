"""Wi-Fi from BMO's screen: nmcli with structured arguments (password on stdin only), the
simulated neighbourhood, the states, what a network change invalidates, and who may call."""

from __future__ import annotations

from typing import Any

import pytest

from app.network.manager import (
    NetworkError,
    NmcliNetwork,
    SimulatedNetwork,
    classify_failure,
    split_terse,
    validate_password,
    validate_ssid,
)
from app.network.service import NetworkService
from tests.test_api import make_client

pytestmark = pytest.mark.anyio
SECRET = "senha-super-secreta"
LOCAL = {"X-BMO-Local": "1"}


class FakeNmcli:
    """Answers nmcli calls like NetworkManager would; records argv and stdin. Saved profiles
    have a UUID, a NAME that need not be the SSID, and the real SSID."""

    def __init__(self) -> None:
        self.calls: list[tuple[list[str], str | None]] = []
        # uuid -> [name, ssid, active, timestamp]
        self.profiles: dict[str, list[Any]] = {"u-casa": ["preconfigured", "Casa", True, 100]}
        self.connect_result: tuple[int, str] = (0, "")
        self.scan_fails = False
        self.device_fails: str | None = None
        self.next_uuid = 0

    @property
    def saved(self) -> set[str]:
        return {p[1] for p in self.profiles.values()}

    @property
    def active(self) -> str | None:
        return next((p[1] for p in self.profiles.values() if p[2]), None)

    def _new(self, ssid: str, active: bool) -> str:
        self.next_uuid += 1
        uuid = f"u-new-{self.next_uuid}"
        names = {p[0] for p in self.profiles.values()}
        name = ssid if ssid not in names else f"{ssid} 1"
        if active:
            for p in self.profiles.values():
                p[2] = False
        self.profiles[uuid] = [name, ssid, active, 200 + self.next_uuid]
        return uuid

    async def __call__(self, argv: list[str], stdin: str | None, timeout: float) -> Any:
        self.calls.append((argv, stdin))
        a = argv[1:]
        if a[:4] == ["-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "device"]:
            if self.device_fails == "timeout":
                raise NetworkError("timeout", "-t")
            if self.device_fails:
                return 8, "", "Error: NetworkManager is not running."
            return 0, "wlan0:wifi:connected:x\nlo:loopback:unmanaged:\n", ""
        if a[:3] == ["-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY"]:
            if self.scan_fails:
                return 1, "", "Error: Scanning not allowed while unavailable."
            rows = [
                f"{'*' if self.active == 'Casa' else ' '}:Casa:80:WPA2",
                " :Casa:40:WPA2",  # a second access point of the same network
                f"{'*' if self.active == 'Café: Esquina' else ' '}:Café\\: Esquina:60:",
                " ::70:WPA2",  # hidden: no name
            ]
            return 0, "\n".join(rows) + "\n", ""
        if a[:4] == ["-t", "-f", "UUID,TYPE,ACTIVE,TIMESTAMP,NAME", "connection"]:
            esc = lambda t: t.replace("\\", "\\\\").replace(":", "\\:")  # noqa: E731
            lines = [
                f"{u}:802-11-wireless:{'yes' if p[2] else 'no'}:{p[3]}:{esc(p[0])}"
                for u, p in self.profiles.items()
            ]
            return 0, "\n".join([*lines, "u-eth:802-3-ethernet:yes:1:eth"]) + "\n", ""
        if a[:2] == ["-g", "802-11-wireless.ssid"]:
            p = self.profiles.get(a[-1])
            if p is None:
                return 10, "", "Error: no such connection"
            return 0, p[1].replace("\\", "\\\\").replace(":", "\\:") + "\n", ""
        if a[:3] == ["networking", "connectivity", "check"]:
            return 0, "full\n", ""
        if "connect" in a and "wifi" in a:
            ssid = a[a.index("connect") + 1]
            code, err = self.connect_result
            if code == 0:
                self._new(ssid, True)
            elif code != 10:
                self._new(ssid, False)  # nmcli saves a failed profile too
            if code == -1:
                raise NetworkError("timeout", "connect")
            return code, "", err
        if "up" in a and "uuid" in a:
            uuid = a[-1]
            if uuid not in self.profiles:
                return 10, "", "Error: unknown connection"
            if a[0] == "--wait" and self.connect_result[0] != 0:
                return self.connect_result[0], "", self.connect_result[1]
            for u, p in self.profiles.items():
                p[2] = u == uuid
            return 0, "", ""
        if a[:3] == ["connection", "delete", "uuid"]:
            self.profiles.pop(a[3], None)
            return 0, "", ""
        if "id" in a:
            raise AssertionError(f"a profile was addressed by name: {argv}")
        return 0, "", ""


def test_terse_output_and_validation() -> None:
    assert split_terse(r"*:Café\: Esquina:60:WPA2") == ["*", "Café: Esquina", "60", "WPA2"]
    assert split_terse(r"a\\b:c") == ["a\\b", "c"]
    assert validate_ssid("Casa do BMO") == "Casa do BMO"
    for bad in ("", "x" * 33, "--help", "a\nb"):
        with pytest.raises(NetworkError):
            validate_ssid(bad)
    assert validate_password("") is None
    assert validate_password("a" * 63) == "a" * 63
    for bad in ("curta", "x" * 64 + "y", "acentuação!"):
        with pytest.raises(NetworkError) as exc:
            validate_password(bad)
        assert bad not in str(exc.value)  # never echoed
    assert classify_failure(4, "Error: Secrets were required, but not provided.") == "auth_failed"
    assert classify_failure(10, "Error: No network with SSID 'x' found.") == "unavailable"
    assert classify_failure(1, "Error: Not authorized to control networking.") == (
        "manager_unavailable"
    )


async def test_scan_merges_access_points_and_skips_hidden() -> None:
    nm = NmcliNetwork(run=FakeNmcli())
    nets = await nm.scan()
    assert [(n.ssid, n.signal, n.secure, n.saved, n.active) for n in nets] == [
        ("Casa", 80, True, True, True),
        ("Café: Esquina", 60, False, False, False),
    ]
    status = await nm.status()
    assert status.connected and status.ssid == "Casa" and status.internet == "full"


async def test_password_goes_on_stdin_never_in_argv() -> None:
    fake = FakeNmcli()
    nm = NmcliNetwork(run=fake)
    await nm.connect("Café: Esquina", SECRET)
    argv, stdin = next(c for c in fake.calls if "connect" in c[0])
    assert SECRET not in " ".join(argv)
    assert "--ask" in argv and stdin == SECRET + "\n"
    assert argv[-1] == "Café: Esquina"  # one argument, whatever it contains
    await nm.connect("Escondida", None, hidden=True)
    argv = next(c[0] for c in reversed(fake.calls) if "connect" in c[0])
    assert argv[-2:] == ["hidden", "yes"] and "--ask" not in argv


async def test_wrong_password_cleans_its_own_profile_and_goes_back() -> None:
    fake = FakeNmcli()
    fake.connect_result = (4, "Error: Secrets were required, but not provided.")
    nm = NmcliNetwork(run=fake)
    with pytest.raises(NetworkError) as exc:
        await nm.connect("Vizinha", SECRET)
    assert exc.value.code == "auth_failed" and SECRET not in str(exc.value)
    assert "Vizinha" not in fake.saved  # the profile it just created is gone
    assert "Casa" in fake.saved  # networks saved before are never deleted
    assert ["nmcli", "connection", "up", "uuid", "u-casa"] in [c[0] for c in fake.calls]


async def test_a_saved_network_that_fails_is_not_deleted() -> None:
    fake = FakeNmcli()
    fake.connect_result = (4, "Error: Secrets were required, but not provided.")
    with pytest.raises(NetworkError):
        await NmcliNetwork(run=fake).connect("Casa", SECRET)
    assert "Casa" in fake.saved


async def test_profiles_are_told_apart_by_uuid_and_real_ssid() -> None:
    fake = FakeNmcli()
    # The installer's profile is called "preconfigured"; a custom label hides "Biblioteca";
    # another profile is *named* like a different network.
    fake.profiles["u-bib"] = ["Rede da escola", "Biblioteca", False, 50]
    fake.profiles["u-trap"] = ["Casa", "Café: Esquina", False, 10]
    nm = NmcliNetwork(run=fake)
    status = await nm.status()
    assert status.ssid == "Casa" and status.signal == 80
    nets = {n.ssid: n for n in await nm.scan()}
    assert nets["Casa"].saved and nets["Café: Esquina"].saved
    await nm.forget("Biblioteca")
    assert set(fake.profiles) == {"u-casa", "u-trap"}  # by uuid, only that ssid
    await nm.forget("Café: Esquina")
    assert set(fake.profiles) == {"u-casa"}  # the one *named* "Casa" went, Casa stayed
    with pytest.raises(NetworkError):
        await nm.forget("Biblioteca")


async def test_several_profiles_for_one_ssid() -> None:
    fake = FakeNmcli()
    fake.profiles["u-casa-old"] = ["Casa velha", "Casa", False, 5]
    fake.profiles["u-cafe"] = ["Café", "Café: Esquina", False, 1]
    fake.profiles["u-cafe2"] = ["Café 2", "Café: Esquina", False, 90]
    nm = NmcliNetwork(run=fake)
    await nm.connect("Café: Esquina", None)  # saved: the most recently used profile
    assert fake.profiles["u-cafe2"][2] and not fake.profiles["u-cafe"][2]
    assert not any("wifi" in c[0] and "connect" in c[0] for c in fake.calls)
    await nm.forget("Casa")  # forgetting a network removes all of its profiles
    assert set(fake.profiles) == {"u-cafe", "u-cafe2"}


async def test_a_failure_keeps_profiles_that_existed_with_the_same_ssid() -> None:
    fake = FakeNmcli()
    fake.profiles["u-viz"] = ["Vizinha antiga", "Vizinha", False, 3]
    fake.connect_result = (4, "Error: Secrets were required, but not provided.")
    with pytest.raises(NetworkError):
        await NmcliNetwork(run=fake).connect("Vizinha", SECRET)
    assert "u-viz" in fake.profiles  # older profile for the same network: kept
    assert [u for u in fake.profiles if u.startswith("u-new")] == []  # the new one: gone


async def test_timeout_and_cancellation_clean_up_and_go_back() -> None:
    import asyncio

    fake = FakeNmcli()
    fake.connect_result = (-1, "")  # the runner times out
    nm = NmcliNetwork(run=fake)
    with pytest.raises(NetworkError) as exc:
        await nm.connect("Vizinha", SECRET)
    assert exc.value.code == "timeout" and "Vizinha" not in fake.saved
    assert fake.active == "Casa"

    started = asyncio.Event()

    async def hangs(argv: list[str], stdin: str | None, timeout: float) -> Any:
        if "connect" in argv and "wifi" in argv:
            fake.calls.append((argv, stdin))
            fake._new("Vizinha", False)
            started.set()
            await asyncio.sleep(10)
        return await fake(argv, stdin, timeout)

    fake2 = fake
    nm = NmcliNetwork(run=hangs)
    task = asyncio.create_task(nm.connect("Vizinha", SECRET))
    await started.wait()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert "Vizinha" not in fake2.saved and fake2.active == "Casa"


async def test_unknown_profiles_before_means_nothing_is_deleted() -> None:
    fake = FakeNmcli()
    fake.connect_result = (4, "Error: Secrets were required, but not provided.")
    first = [True]

    async def flaky(argv: list[str], stdin: str | None, timeout: float) -> Any:
        if "UUID,TYPE,ACTIVE,TIMESTAMP,NAME" in argv and first[0]:
            first[0] = False
            return 1, "", "Error: temporary"
        return await fake(argv, stdin, timeout)

    with pytest.raises(NetworkError):
        await NmcliNetwork(run=flaky).connect("Vizinha", SECRET)
    assert "Vizinha" in fake.saved  # not provably ours: left alone (and logged)
    assert not any("delete" in c[0] for c in fake.calls)


async def test_a_real_subprocess_is_killed_on_timeout_and_cancel(tmp_path: Any) -> None:
    import asyncio
    import os

    from app.network.manager import run_process

    pidfile = tmp_path / "pid"
    script = f"echo $$ > {pidfile}; exec sleep 30"
    with pytest.raises(NetworkError) as exc:
        await run_process(["/bin/sh", "-c", script], None, 0.3)
    assert exc.value.code == "timeout"
    pid = int(pidfile.read_text())
    with pytest.raises(ProcessLookupError):
        os.kill(pid, 0)  # gone and reaped

    pidfile.unlink()
    task = asyncio.create_task(run_process(["/bin/sh", "-c", script], None, 30))
    for _ in range(100):
        if pidfile.exists() and pidfile.read_text().strip():
            break
        await asyncio.sleep(0.02)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    pid = int(pidfile.read_text())
    with pytest.raises(ProcessLookupError):
        os.kill(pid, 0)


async def test_status_survives_a_failing_scan_and_a_silent_manager() -> None:
    fake = FakeNmcli()
    fake.scan_fails = True
    nm = NmcliNetwork(run=fake)
    status = await nm.status()
    assert status.connected and status.ssid == "Casa" and status.signal is None
    svc = NetworkService(nm)
    out = await svc.scan()
    assert out["error"] == "scan_unavailable" and out["networks"] == []
    first = await svc.status()
    assert first["phase"] == "connected" and first["stale"] is False
    assert first["lastError"] is None  # a failed scan is not a broken manager
    fake.device_fails = "timeout"
    later = await svc.status()
    assert later["stale"] is True and later["ssid"] == "Casa" and later["phase"] == "connected"
    assert (await NetworkService(nm).status())["phase"] == "unknown"  # nothing known yet
    fake.device_fails = "down"
    gone = await svc.status()
    assert gone["phase"] == "manager_unavailable" and gone["stale"] is False


async def test_without_nmcli_the_manager_is_unavailable() -> None:
    async def missing(argv: list[str], stdin: str | None, timeout: float) -> Any:
        raise FileNotFoundError("nmcli")

    svc = NetworkService(NmcliNetwork(run=missing))
    status = await svc.status()
    assert status["phase"] == "manager_unavailable" and not status["available"]


async def test_service_states_and_change_hook() -> None:
    sim = SimulatedNetwork(delay_s=0)
    changes: list[tuple[Any, Any]] = []

    async def changed(old: Any, new: Any) -> None:
        changes.append((old.ssid, new.ssid))

    svc = NetworkService(sim, on_change=changed)
    assert (await svc.status())["phase"] == "connected"
    out = await svc.connect("Biblioteca", "errada123")
    assert out == {"ok": False, "error": "auth_failed"}
    assert (await svc.status())["lastError"] == "auth_failed"
    assert (await svc.connect("Wi-Fi da Vizinha", "bmo12345"))["error"] == "unavailable"
    ok = await svc.connect("Biblioteca", "bmo12345")
    assert ok["ok"] and ok["ssid"] == "Biblioteca" and ok["phase"] == "connected"
    assert changes == [("Casa do BMO", "Biblioteca")]
    sim.internet = "portal"
    assert (await svc.status())["phase"] == "no_internet"  # Wi-Fi is not internet
    assert (await svc.disconnect())["phase"] == "disconnected"
    assert (await svc.forget("Biblioteca"))["ok"]
    assert (await svc.forget("Biblioteca"))["error"] == "unavailable"


def test_network_api_is_screen_only_and_never_echoes_the_password() -> None:
    with make_client() as client:
        assert client.get("/api/network/status").status_code == 403
        assert (
            client.get(
                "/api/network/status", headers={**LOCAL, "Origin": "http://evil.example"}
            ).status_code
            == 403
        )
        status = client.get("/api/network/status", headers=LOCAL).json()
        assert status["simulated"] is True and status["adapter"] == "simulated"
        scan = client.post("/api/network/scan", headers=LOCAL).json()
        assert any(n["ssid"] == "Café da Esquina" for n in scan["networks"])
        bad = client.post(
            "/api/network/connect",
            json={"ssid": "Biblioteca", "password": "curta"},
            headers=LOCAL,
        )
        assert bad.json() == {"ok": False, "error": "invalid"} and "curta" not in bad.text
        wrong = client.post(
            "/api/network/connect", json={"ssid": "Biblioteca", "password": 12345678}, headers=LOCAL
        )
        assert wrong.json() == {"ok": False, "error": "invalid"} and "12345678" not in wrong.text


def test_changing_network_revokes_share_links_and_the_spotify_qr() -> None:
    import asyncio

    with make_client() as client:
        rt = client.app.state.runtime  # type: ignore[attr-defined]
        rt.shares.create(("x",))
        asyncio.run(rt.network.status())  # remember the current network
        asyncio.run(rt.network.connect("Biblioteca", "bmo12345"))
        assert rt.shares._shares == {}
