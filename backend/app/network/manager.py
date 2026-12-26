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

A saved network is a NetworkManager *profile*: its UUID (what every operation uses), its
NAME (anything: the installer's "preconfigured", "Casa 1", a custom label) and the real SSID
inside it (``802-11-wireless.ssid``). Names are never taken for SSIDs, and nothing is ever
deleted or brought up by name. One SSID may have several profiles.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import re
import shutil
from collections.abc import Awaitable, Callable
from dataclasses import asdict, dataclass, field
from typing import Any, Literal, Protocol

log = logging.getLogger(__name__)

Internet = Literal["full", "limited", "portal", "none", "unknown"]
Failure = Literal[
    "auth_failed",
    "unavailable",
    "manager_unavailable",
    "invalid",
    "timeout",
    "failed",
    "scan_unavailable",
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


@dataclass(frozen=True)
class Profile:
    """A saved Wi-Fi profile in NetworkManager."""

    uuid: str
    name: str
    ssid: str | None  # None when NetworkManager could not say
    active: bool = False
    timestamp: int = 0  # last used (seconds), 0 = never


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
    """Run ``argv`` (no shell). ``stdin`` is written and closed (secrets travel here). On a
    timeout or a cancellation the process is killed and reaped, never left behind."""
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
    except BaseException as exc:  # timeout, cancellation, anything: no orphan nmcli
        _kill(proc)
        # Cancelled again while reaping: the original exception is still raised.
        with contextlib.suppress(BaseException):
            await asyncio.shield(proc.wait())
        if isinstance(exc, asyncio.TimeoutError):
            raise NetworkError("timeout", argv[1] if len(argv) > 1 else "") from None
        raise
    return proc.returncode or 0, out.decode(errors="replace"), err.decode(errors="replace")


def _kill(proc: asyncio.subprocess.Process) -> None:
    with contextlib.suppress(ProcessLookupError):
        proc.kill()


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
        """``available=False`` only when there is no manager (missing, not allowed) or no
        Wi-Fi device; a timeout or a passing error raises, so the service can keep the last
        known state. A scan that fails does not hide the status: only the signal goes."""
        try:
            device = await self._wifi_device()
        except NetworkError as exc:
            if exc.code == "manager_unavailable":
                return NetworkStatus(available=False, connected=False, adapter=self.name)
            raise
        if device is None:
            return NetworkStatus(available=False, connected=False, adapter=self.name)
        active = next((p for p in await self._profiles() if p.active), None)
        signal: int | None = None
        if active is not None and active.ssid:
            with contextlib.suppress(NetworkError):  # no signal bars, the status still stands
                signal = next(
                    (n.signal for n in await self._scan_rows(rescan=False) if n.active), None
                )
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
            ssid=(active.ssid or active.name) if active else None,
            signal=signal,
            internet=internet,
            adapter=self.name,
        )

    async def _profiles(self) -> list[Profile]:
        """Every saved Wi-Fi profile with its real SSID (one small call per profile)."""
        out = await self._ok("-t", "-f", "UUID,TYPE,ACTIVE,TIMESTAMP,NAME", "connection", "show")
        profiles: list[Profile] = []
        for line in out.splitlines():
            f = split_terse(line)
            if len(f) < 5 or f[1] not in ("802-11-wireless", "wifi"):
                continue
            uuid = f[0]
            ssid: str | None = None
            try:
                got = split_terse(
                    (
                        await self._ok(
                            "-g", "802-11-wireless.ssid", "connection", "show", "uuid", uuid
                        )
                    ).rstrip("\n")
                )
                ssid = (got[0] or None) if got else None
            except NetworkError:
                log.info("could not read the ssid of a saved profile")
            profiles.append(
                Profile(
                    uuid=uuid,
                    name=f[4],
                    ssid=ssid,
                    active=f[2] == "yes",
                    timestamp=int(f[3]) if f[3].isdigit() else 0,
                )
            )
        return profiles

    async def _saved(self) -> set[str]:
        return {p.ssid for p in await self._profiles() if p.ssid}

    async def _scan_rows(self, rescan: bool) -> list[WifiNetwork]:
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
        rows: list[WifiNetwork] = []
        for line in out.splitlines():
            f = split_terse(line)
            if len(f) < 4 or not f[1]:
                continue  # hidden networks have no name to show
            rows.append(
                WifiNetwork(
                    ssid=f[1],
                    signal=int(f[2]) if f[2].isdigit() else 0,
                    secure=f[3] not in ("", "--"),
                    active=f[0].strip() == "*",
                )
            )
        return rows

    async def scan(self, rescan: bool = True) -> list[WifiNetwork]:
        try:
            rows = await self._scan_rows(rescan)
        except NetworkError as exc:
            if exc.code == "manager_unavailable":
                raise
            raise NetworkError("scan_unavailable", exc.code) from exc
        saved = await self._saved()
        best: dict[str, WifiNetwork] = {}
        for row in rows:
            net = WifiNetwork(**{**row.to_json(), "saved": row.ssid in saved})
            old = best.get(net.ssid)
            # One row per name: the access point in use, else the strongest.
            if old is None or net.active or (not old.active and net.signal > old.signal):
                best[net.ssid] = net
        return sorted(best.values(), key=lambda n: (not n.active, -n.signal, n.ssid.lower()))

    async def connect(self, ssid: str, password: str | None, *, hidden: bool = False) -> None:
        """A saved network without a new password: its most recently used profile, by UUID.
        Otherwise ``device wifi connect`` (password on stdin). When it fails, times out or is
        cancelled, only profiles provably created by this attempt (a UUID that was not there
        before, holding this SSID) are removed, and the previous profile is brought back."""
        ssid = validate_ssid(ssid)
        password = validate_password(password)
        try:
            before: list[Profile] | None = await self._profiles()
        except NetworkError as exc:
            if exc.code == "manager_unavailable":
                raise
            before = None  # unknown: nothing will be deleted afterwards
        previous = next((p for p in before or [] if p.active), None)
        mine = sorted(
            (p for p in before or [] if p.ssid == ssid),
            key=lambda p: p.timestamp,
            reverse=True,
        )
        if password is None and mine and not hidden:
            args = ["--wait", str(int(self.connect_timeout_s)), "connection", "up", "uuid"]
            args.append(mine[0].uuid)
        else:
            args = ["--wait", str(int(self.connect_timeout_s))]
            if password is not None:
                args.append("--ask")  # the password is read from stdin, never from argv
            args += ["device", "wifi", "connect", ssid]
            if hidden:
                args += ["hidden", "yes"]
        failure: Failure
        try:
            code, _out, err = await self._nmcli(
                *args,
                stdin=(password + "\n") if password is not None else None,
                timeout_s=self.connect_timeout_s + 10,
            )
        except NetworkError as exc:
            failure = exc.code
        except asyncio.CancelledError:
            log.info("wifi connect cancelled: cleaning up")
            await self._recover_shielded(ssid, before, previous)
            raise
        else:
            if code == 0:
                return
            failure = classify_failure(code, err)
        log.info("wifi connect failed (%s)", failure)  # no ssid, no password
        await self._recover_shielded(ssid, before, previous)
        raise NetworkError(failure)

    async def _recover_shielded(
        self, ssid: str, before: list[Profile] | None, previous: Profile | None
    ) -> None:
        task = asyncio.ensure_future(self._recover(ssid, before, previous))
        try:
            await asyncio.shield(task)
        except asyncio.CancelledError:
            pass  # cancelled again: the cleanup still runs to its end in the background
        except Exception:
            log.exception("wifi recovery failed")

    async def _recover(
        self, ssid: str, before: list[Profile] | None, previous: Profile | None
    ) -> None:
        if before is None:
            log.info("wifi recovery: profiles unknown before the attempt, nothing deleted")
        else:
            known = {p.uuid for p in before}
            try:
                after = await self._profiles()
            except NetworkError as exc:
                log.warning("wifi recovery: cannot list profiles (%s), nothing deleted", exc.code)
                after = []
            for p in after:
                if p.uuid not in known and p.ssid == ssid:
                    # Created by this attempt (with the wrong password, say): remove it so it
                    # does not retry forever. Networks saved before are never touched.
                    code, _o, _e = await self._nmcli("connection", "delete", "uuid", p.uuid)
                    if code != 0:
                        log.warning("wifi recovery: could not delete the failed profile")
        if previous is not None and previous.ssid != ssid:
            # Back to where BMO was, if it can.
            try:
                code, _o, _e = await self._nmcli(
                    "connection", "up", "uuid", previous.uuid, timeout_s=30
                )
                if code != 0:
                    log.warning("wifi recovery: the previous network did not come back")
            except NetworkError as exc:
                log.warning("wifi recovery: the previous network did not come back (%s)", exc)

    async def disconnect(self) -> None:
        device = self._device or await self._wifi_device()
        if device is None:
            raise NetworkError("manager_unavailable", "no wifi device")
        await self._ok("device", "disconnect", device)

    async def forget(self, ssid: str) -> None:
        """Every profile whose real SSID is this one, each by its UUID; nothing else."""
        ssid = validate_ssid(ssid)
        profiles = [p for p in await self._profiles() if p.ssid == ssid]
        if not profiles:
            raise NetworkError("unavailable", "not saved")
        for p in profiles:
            await self._ok("connection", "delete", "uuid", p.uuid)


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
