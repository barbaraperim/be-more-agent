"""Wi-Fi from BMO's own screen (docs/network.md): scan, connect, disconnect, forget.

Two adapters behind one small interface:

- ``NmcliNetwork``: NetworkManager on Raspberry Pi OS, through ``nmcli`` run with an argument
  list (never a shell, never a string built from user input). The password goes to nmcli on
  its standard input (``--ask``), so it never appears in the process list, a log or an
  error. NetworkManager keeps it in its own protected store. The backend is not root: a
  polkit rule (``deploy/pi/50-bmo.rules``) lets this one user manage Wi-Fi, nothing else.
- ``SimulatedNetwork``: a pretend neighbourhood for development in the browser and tests.

Wi-Fi and internet are different things: ``internet`` comes from NetworkManager's own
connectivity check (``full``, ``limited``, ``portal``, ``none``).
"""

from __future__ import annotations

import asyncio
import logging
import re
import shutil
from collections.abc import Awaitable, Callable
from dataclasses import asdict, dataclass, field
from typing import Any, Literal, Protocol

log = logging.getLogger(__name__)

Internet = Literal["full", "limited", "portal", "none", "unknown"]
Failure = Literal[
    "auth_failed", "unavailable", "manager_unavailable", "invalid", "timeout", "failed"
]


class NetworkError(Exception):
    """``code`` is one of ``Failure``; ``detail`` never contains a password."""

    def __init__(self, code: Failure, detail: str = "") -> None:
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code: Failure = code
        self.detail = detail


@dataclass(frozen=True)
class WifiNetwork:
    ssid: str
    signal: int  # 0-100
    secure: bool
    saved: bool = False
    active: bool = False

    def to_json(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class NetworkStatus:
    available: bool  # a Wi-Fi manager answers
    connected: bool
    ssid: str | None = None
    signal: int | None = None
    internet: Internet = "unknown"
    adapter: str = "nmcli"

    def to_json(self) -> dict[str, Any]:
        return asdict(self)


class NetworkManager(Protocol):
    name: str

    async def status(self) -> NetworkStatus: ...

    async def scan(self, rescan: bool = True) -> list[WifiNetwork]: ...

    async def connect(self, ssid: str, password: str | None, *, hidden: bool = False) -> None: ...

    async def disconnect(self) -> None: ...

    async def forget(self, ssid: str) -> None: ...


# --- validation (the screen's keyboard can type anything) --------------------------------------


def validate_ssid(ssid: str) -> str:
    raw = ssid.encode("utf-8")
    if not 1 <= len(raw) <= 32:
        raise NetworkError("invalid", "ssid length")
    if any(c in ssid for c in "\x00\n\r\t") or not ssid.isprintable():
        raise NetworkError("invalid", "ssid characters")
    if ssid.startswith("-"):
        # nmcli could read it as an option; such names are vanishingly rare.
        raise NetworkError("invalid", "ssid starts with '-'")
    return ssid


def validate_password(password: str | None) -> str | None:
    """WPA/WPA2/WPA3 personal: 8-63 printable ASCII characters, or 64 hex digits."""
    if password is None or password == "":
        return None
    if re.fullmatch(r"[0-9A-Fa-f]{64}", password):
        return password
    if not 8 <= len(password) <= 63 or not all(32 <= ord(c) < 127 for c in password):
        raise NetworkError("invalid", "password must be 8-63 printable ASCII characters")
    return password


# --- nmcli ---------------------------------------------------------------------------------------

Runner = Callable[[list[str], str | None, float], Awaitable[tuple[int, str, str]]]


async def run_process(argv: list[str], stdin: str | None, timeout_s: float) -> tuple[int, str, str]:
    """Run ``argv`` (no shell). ``stdin`` is written and closed (secrets travel here)."""
    proc = await asyncio.create_subprocess_exec(
        *argv,
        stdin=asyncio.subprocess.PIPE if stdin is not None else asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        env={"LC_ALL": "C.UTF-8", "PATH": "/usr/bin:/bin:/usr/sbin:/sbin"},
    )
    try:
        out, err = await asyncio.wait_for(
            proc.communicate(stdin.encode() if stdin is not None else None), timeout_s
        )
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        raise NetworkError("timeout", argv[1] if len(argv) > 1 else "") from None
    return proc.returncode or 0, out.decode(errors="replace"), err.decode(errors="replace")


def split_terse(line: str) -> list[str]:
    """One line of ``nmcli -t`` output: fields split on ``:``, with ``\\:`` and ``\\\\``."""
    fields, cur, i = [], [], 0
    while i < len(line):
        c = line[i]
        if c == "\\" and i + 1 < len(line):
            cur.append(line[i + 1])
            i += 2
            continue
        if c == ":":
            fields.append("".join(cur))
            cur = []
        else:
            cur.append(c)
        i += 1
    fields.append("".join(cur))
    return fields


def classify_failure(code: int, stderr: str) -> Failure:
    """nmcli's exit code and message → what the screen can say."""
    text = stderr.lower()
    if "secrets were required" in text or "802-1x supplicant" in text or "psk" in text:
        return "auth_failed"
    if "no network with ssid" in text or code == 10:
        return "unavailable"
    if "not authorized" in text or "networkmanager is not running" in text or code == 8:
        return "manager_unavailable"
    return "failed"


@dataclass
class NmcliNetwork:
    """NetworkManager through nmcli (Raspberry Pi OS Bookworm and later)."""

    run: Runner = run_process
    binary: str = "nmcli"
    connect_timeout_s: float = 45.0
    name: str = "nmcli"
    _device: str | None = field(default=None, init=False)

    async def _nmcli(
        self, *args: str, stdin: str | None = None, timeout_s: float = 15.0
    ) -> tuple[int, str, str]:
        try:
            return await self.run([self.binary, *args], stdin, timeout_s)
        except FileNotFoundError as exc:
            raise NetworkError("manager_unavailable", "nmcli not found") from exc

    async def _ok(self, *args: str, timeout_s: float = 15.0) -> str:
        code, out, err = await self._nmcli(*args, timeout_s=timeout_s)
        if code != 0:
            raise NetworkError(classify_failure(code, err), err.strip()[:200])
        return out

    async def _wifi_device(self) -> str | None:
        out = await self._ok("-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "device")
        for line in out.splitlines():
            f = split_terse(line)
            if len(f) >= 2 and f[1] == "wifi":
                self._device = f[0]
                return f[0]
        return None

    async def status(self) -> NetworkStatus:
        try:
            device = await self._wifi_device()
        except NetworkError:
            return NetworkStatus(available=False, connected=False, adapter=self.name)
        if device is None:
            return NetworkStatus(available=False, connected=False, adapter=self.name)
        active = next((n for n in await self.scan(rescan=False) if n.active), None)
        internet: Internet = "unknown"
        try:
            value = (await self._ok("networking", "connectivity", "check", timeout_s=10)).strip()
            if value in ("full", "limited", "portal", "none"):
                internet = value  # type: ignore[assignment]
        except NetworkError:
            pass
        return NetworkStatus(
            available=True,
            connected=active is not None,
            ssid=active.ssid if active else None,
            signal=active.signal if active else None,
            internet=internet,
            adapter=self.name,
        )

    async def _saved(self) -> set[str]:
        out = await self._ok("-t", "-f", "NAME,TYPE", "connection", "show")
        return {
            f[0]
            for f in (split_terse(line) for line in out.splitlines())
            if len(f) >= 2 and f[1] in ("802-11-wireless", "wifi")
        }

    async def scan(self, rescan: bool = True) -> list[WifiNetwork]:
        out = await self._ok(
            "-t",
            "-f",
            "IN-USE,SSID,SIGNAL,SECURITY",
            "device",
            "wifi",
            "list",
            "--rescan",
            "yes" if rescan else "no",
            timeout_s=30,
        )
        saved = await self._saved()
        best: dict[str, WifiNetwork] = {}
        for line in out.splitlines():
            f = split_terse(line)
            if len(f) < 4 or not f[1]:
                continue  # hidden networks have no name to show
            ssid = f[1]
            net = WifiNetwork(
                ssid=ssid,
                signal=int(f[2]) if f[2].isdigit() else 0,
                secure=f[3] not in ("", "--"),
                saved=ssid in saved,
                active=f[0].strip() == "*",
            )
            old = best.get(ssid)
            # One row per name: the access point in use, else the strongest.
            if old is None or net.active or (not old.active and net.signal > old.signal):
                best[ssid] = net
        return sorted(best.values(), key=lambda n: (not n.active, -n.signal, n.ssid.lower()))

    async def connect(self, ssid: str, password: str | None, *, hidden: bool = False) -> None:
        ssid = validate_ssid(ssid)
        password = validate_password(password)
        existed = ssid in await self._saved()
        before = await self.status()
        args = ["--wait", str(int(self.connect_timeout_s))]
        if password is not None:
            args.append("--ask")  # the password is read from stdin, never from argv
        args += ["device", "wifi", "connect", ssid]
        if hidden:
            args += ["hidden", "yes"]
        code, _out, err = await self._nmcli(
            *args,
            stdin=(password + "\n") if password is not None else None,
            timeout_s=self.connect_timeout_s + 10,
        )
        if code == 0:
            return
        failure = classify_failure(code, err)
        log.info("wifi connect failed (%s, exit %d)", failure, code)  # no ssid, no password
        if not existed:
            # nmcli saved a profile for the failed attempt (with the wrong password):
            # remove it so it does not retry forever. Networks saved before are never touched.
            await self._nmcli("connection", "delete", "id", ssid)
        if before.connected and before.ssid and before.ssid != ssid:
            # Back to where BMO was, if it can (best effort).
            await self._nmcli("connection", "up", "id", before.ssid, timeout_s=30)
        raise NetworkError(failure)

    async def disconnect(self) -> None:
        device = self._device or await self._wifi_device()
        if device is None:
            raise NetworkError("manager_unavailable", "no wifi device")
        await self._ok("device", "disconnect", device)

    async def forget(self, ssid: str) -> None:
        ssid = validate_ssid(ssid)
        if ssid not in await self._saved():
            raise NetworkError("unavailable", "not saved")
        await self._ok("connection", "delete", "id", ssid)


# --- simulated --------------------------------------------------------------------------------


@dataclass
class SimulatedNetwork:
    """A pretend neighbourhood (development in the browser, tests). The password of every
    protected network is ``bmo12345``; "Wi-Fi da Vizinha" is out of reach when connecting."""

    name: str = "simulated"
    delay_s: float = 0.4
    networks: list[WifiNetwork] = field(
        default_factory=lambda: [
            WifiNetwork("Casa do BMO", 82, True, saved=True, active=True),
            WifiNetwork("Café da Esquina", 55, False),
            WifiNetwork("Wi-Fi da Vizinha", 30, True),
            WifiNetwork("Biblioteca", 18, True),
        ]
    )
    internet: Internet = "full"
    password: str = "bmo12345"
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep

    async def status(self) -> NetworkStatus:
        active = next((n for n in self.networks if n.active), None)
        return NetworkStatus(
            available=True,
            connected=active is not None,
            ssid=active.ssid if active else None,
            signal=active.signal if active else None,
            internet=self.internet if active else "none",
            adapter=self.name,
        )

    async def scan(self, rescan: bool = True) -> list[WifiNetwork]:
        if rescan:
            await self.sleep(self.delay_s)
        return sorted(self.networks, key=lambda n: (not n.active, -n.signal))

    def _set(self, ssid: str, **changes: Any) -> None:
        self.networks = [
            WifiNetwork(**{**n.to_json(), **changes}) if n.ssid == ssid else n
            for n in self.networks
        ]

    async def connect(self, ssid: str, password: str | None, *, hidden: bool = False) -> None:
        ssid = validate_ssid(ssid)
        password = validate_password(password)
        await self.sleep(self.delay_s * 2)
        net = next((n for n in self.networks if n.ssid == ssid), None)
        if net is None or ssid == "Wi-Fi da Vizinha":
            raise NetworkError("unavailable")
        if net.secure and not net.saved and password != self.password:
            raise NetworkError("auth_failed")
        self.networks = [WifiNetwork(**{**n.to_json(), "active": False}) for n in self.networks]
        self._set(ssid, active=True, saved=True)

    async def disconnect(self) -> None:
        self.networks = [WifiNetwork(**{**n.to_json(), "active": False}) for n in self.networks]

    async def forget(self, ssid: str) -> None:
        validate_ssid(ssid)
        if not any(n.ssid == ssid and n.saved for n in self.networks):
            raise NetworkError("unavailable", "not saved")
        self._set(ssid, saved=False, active=False)


def create_network(adapter: str, device_mode: str) -> NetworkManager:
    """``auto``: NetworkManager on the device when nmcli exists, the simulation otherwise."""
    if adapter == "nmcli" or (
        adapter == "auto" and device_mode == "device" and shutil.which("nmcli")
    ):
        return NmcliNetwork()
    return SimulatedNetwork()
