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
    """Answers nmcli calls like NetworkManager would; records argv and stdin."""

    def __init__(self) -> None:
        self.calls: list[tuple[list[str], str | None]] = []
        self.saved = {"Casa"}
        self.active = "Casa"
        self.connect_result: tuple[int, str] = (0, "")

    async def __call__(self, argv: list[str], stdin: str | None, timeout: float) -> Any:
        self.calls.append((argv, stdin))
        a = argv[1:]
        if a[:4] == ["-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "device"]:
            return 0, "wlan0:wifi:connected:Casa\nlo:loopback:unmanaged:\n", ""
        if a[:3] == ["-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY"]:
            rows = [
                f"{'*' if self.active == 'Casa' else ' '}:Casa:80:WPA2",
                " :Casa:40:WPA2",  # a second access point of the same network
                " :Café\\: Esquina:60:",  # an open network with a colon in its name
                " ::70:WPA2",  # hidden: no name
            ]
            return 0, "\n".join(rows) + "\n", ""
        if a[:4] == ["-t", "-f", "NAME,TYPE", "connection"]:
            return 0, "".join(f"{n}:802-11-wireless\n" for n in self.saved) + "eth:ethernet\n", ""
        if a[:3] == ["networking", "connectivity", "check"]:
            return 0, "full\n", ""
        if "connect" in a and "wifi" in a:
            code, err = self.connect_result
            if code == 0:
                self.active = a[a.index("connect") + 1]
                self.saved.add(self.active)
            else:
                self.saved.add(a[a.index("connect") + 1])  # nmcli saves a failed profile too
            return code, "", err
        if a[:3] == ["connection", "delete", "id"]:
            self.saved.discard(a[3])
            return 0, "", ""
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
    assert ["nmcli", "connection", "up", "id", "Casa"] in [c[0] for c in fake.calls]


async def test_a_saved_network_that_fails_is_not_deleted() -> None:
    fake = FakeNmcli()
    fake.connect_result = (4, "Error: Secrets were required, but not provided.")
    with pytest.raises(NetworkError):
        await NmcliNetwork(run=fake).connect("Casa", SECRET)
    assert "Casa" in fake.saved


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
