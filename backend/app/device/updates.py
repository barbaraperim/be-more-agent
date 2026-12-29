"""Updates from GitHub, offered on BMO's screen (docs/updates.md).

BMO's code on the Pi is a git clone. On start and every few hours this looks at the branch on
GitHub (``git fetch``; the repository is public, no credentials). When it has new commits that
can be applied as they are (a fast-forward, no local changes), BMO opens Configurações →
Atualizar and asks: "Atualizar agora" or "Depois". Nothing is installed without that button.

Installing runs ``scripts/pi/upgrade.sh`` in its own systemd user unit (``bmo-upgrade``), so it
survives the backend restarting in the middle: it moves the code to the offered commit, runs
``bmo.sh update`` (rebuild the screen, migrate, restart), and if that fails puts the previous
commit back and runs it again. It writes its progress to ``~/.local/state/bmo/upgrade.json``,
which this module reads: while it runs (for the screen) and on the next start (BMO says how it
went, once).

"Depois" is remembered per commit: that version is not offered again by itself, but stays in
Configurações → Atualizar, and a newer one is offered as usual.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import shutil
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

log = logging.getLogger(__name__)

UNIT = "bmo-upgrade"
FETCH_TIMEOUT_S = 90.0
GIT_TIMEOUT_S = 20.0
MAX_NOTES = 6
# upgrade.sh phases while it works; "done" and "failed" are the ends.
RUNNING = ("starting", "downloading", "installing", "reverting")
# Older than this, a "running" phase is a script that died (power cut): not running anymore.
STALE_S = 45 * 60

Git = Callable[..., Awaitable[tuple[int, str]]]
Launch = Callable[[list[str]], Awaitable[tuple[int, str]]]


async def run_command(
    args: list[str], *, cwd: Path | None = None, timeout: float
) -> tuple[int, str]:
    """Run a command; (exit code, output). Never raises for the command's own failure."""
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "LC_ALL": "C"}
    try:
        proc = await asyncio.create_subprocess_exec(
            *args,
            cwd=cwd,
            env=env,
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )
    except OSError as exc:
        return 127, str(exc)
    try:
        out, _ = await asyncio.wait_for(proc.communicate(), timeout)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        return 124, "timeout"
    return proc.returncode or 0, out.decode("utf-8", "replace").strip()


def release_notes(log_text: str) -> list[str]:
    """What changed, from ``git log --first-parent --format=%s%x1f%b%x1e``: a merged pull
    request by its title (the merge commit's body), a plain commit by its subject. Other merges
    (``Merge branch``...) say nothing to the person and are skipped."""
    notes: list[str] = []
    for entry in log_text.split("\x1e"):
        if not entry.strip():
            continue
        subject, _, body = entry.strip("\n").partition("\x1f")
        subject = subject.strip()
        if subject.startswith("Merge pull request"):
            line = next((x.strip() for x in body.splitlines() if x.strip()), "")
        elif subject.startswith(("Merge branch", "Merge remote-tracking")):
            continue
        else:
            line = subject
        if line and line not in notes:
            notes.append(line)
    return notes[:MAX_NOTES]


@dataclass
class Commit:
    commit: str
    date: str  # ISO 8601, the commit's date

    def public(self) -> dict[str, str]:
        return {"commit": self.commit, "short": self.commit[:7], "date": self.date}


@dataclass
class Check:
    state: str = "idle"  # idle | checking | up_to_date | available | blocked | error
    current: Commit | None = None
    latest: Commit | None = None
    behind: int = 0
    notes: list[str] = field(default_factory=list)
    reason: str | None = None  # blocked: local_changes | diverged; error: offline | git
    checked_at: float | None = None


class Updates:
    def __init__(
        self,
        root: Path,
        prefs_path: Path,
        result_path: Path,
        *,
        enabled: bool,
        can_install: bool,
        remote: str = "origin",
        branch: str = "main",
        git: Git | None = None,
        launch: Launch | None = None,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self.root = root
        self.prefs_path = prefs_path
        self.result_path = result_path
        self.enabled = enabled
        self.can_install = can_install
        self.remote = remote
        self.branch = branch
        self._git = git or self._run_git
        self._launch = launch or self._systemd_run
        self._clock = clock
        self._check = Check()
        self._lock = asyncio.Lock()

    # --- settings and files -------------------------------------------------------------------

    @staticmethod
    def wanted(mode: str, device_mode: str, root: Path) -> bool:
        if mode == "off":
            return False
        is_clone = (root / ".git").exists()
        if mode == "on":
            return is_clone
        return device_mode == "device" and is_clone

    @staticmethod
    def installable(device_mode: str, root: Path) -> bool:
        """Only on the device, never on a development computer: the script restarts BMO."""
        return (
            device_mode == "device"
            and (root / "scripts" / "pi" / "upgrade.sh").exists()
            and shutil.which("systemd-run") is not None
        )

    def _prefs(self) -> dict[str, Any]:
        try:
            data = json.loads(self.prefs_path.read_text())
        except (OSError, ValueError):
            return {}
        return data if isinstance(data, dict) else {}

    def _save_prefs(self, **changes: Any) -> None:
        data = {**self._prefs(), **changes}
        self.prefs_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.prefs_path.with_name(self.prefs_path.name + ".tmp")
        tmp.write_text(json.dumps(data))
        os.replace(tmp, self.prefs_path)

    def result(self) -> dict[str, Any] | None:
        """upgrade.sh's last report, or None. A "running" phase left by a script that died
        (a power cut) reads as failed."""
        try:
            data = json.loads(self.result_path.read_text())
        except (OSError, ValueError):
            return None
        if not isinstance(data, dict) or not isinstance(data.get("phase"), str):
            return None
        at = data.get("at")
        stale = isinstance(at, (int, float)) and self._clock() - at > STALE_S
        if data["phase"] in RUNNING and stale:
            return {**data, "phase": "failed", "error": "interrupted"}
        return data

    def installing(self) -> bool:
        r = self.result()
        return r is not None and r["phase"] in RUNNING

    # --- git ------------------------------------------------------------------------------------

    async def _run_git(self, *args: str, timeout: float = GIT_TIMEOUT_S) -> tuple[int, str]:
        return await run_command(["git", "-C", str(self.root), *args], timeout=timeout)

    async def _out(self, *args: str) -> str | None:
        code, out = await self._git(*args)
        return out if code == 0 else None

    async def _commit(self, ref: str) -> Commit | None:
        out = await self._out("log", "-1", "--format=%H%x1f%cI", ref)
        if not out or "\x1f" not in out:
            return None
        sha, _, date = out.partition("\x1f")
        return Commit(sha.strip(), date.strip())

    async def check(self) -> dict[str, Any]:
        """Look at GitHub now. Safe to call anytime; one check at a time."""
        if not self.enabled:
            return self.status()
        async with self._lock:
            self._check.state = "checking"
            self._check = await self._look()
            self._check.checked_at = self._clock()
            log.info(
                "update check: %s%s",
                self._check.state,
                f" ({self._check.behind} new)" if self._check.state == "available" else "",
            )
        return self.status()

    async def _look(self) -> Check:
        current = await self._commit("HEAD")
        if current is None:
            return Check(state="error", reason="git")
        code, out = await self._git(
            "fetch", "--quiet", "--no-tags", self.remote, self.branch, timeout=FETCH_TIMEOUT_S
        )
        if code != 0:
            log.info("update check: fetch failed (%s)", out[-200:])
            return Check(state="error", reason="offline", current=current)
        latest = await self._commit(f"refs/remotes/{self.remote}/{self.branch}")
        if latest is None:
            return Check(state="error", reason="git", current=current)
        if latest.commit == current.commit:
            return Check(state="up_to_date", current=current, latest=latest)
        ancestor, _ = await self._git("merge-base", "--is-ancestor", "HEAD", latest.commit)
        if ancestor != 0:
            # HEAD has commits GitHub does not (or is elsewhere): only a person sorts that out.
            return Check(state="blocked", reason="diverged", current=current, latest=latest)
        dirty = await self._out("status", "--porcelain", "--untracked-files=no")
        if dirty is None or dirty.strip():
            return Check(state="blocked", reason="local_changes", current=current, latest=latest)
        count = await self._out("rev-list", "--count", "--first-parent", f"HEAD..{latest.commit}")
        notes = await self._out(
            "log", "--first-parent", "--format=%s%x1f%b%x1e", f"HEAD..{latest.commit}"
        )
        return Check(
            state="available",
            current=current,
            latest=latest,
            behind=int(count) if count and count.isdigit() else 0,
            notes=release_notes(notes or ""),
        )

    # --- offering -----------------------------------------------------------------------------

    def should_offer(self) -> bool:
        """A version BMO has not asked about yet (nor been told "Depois")."""
        c = self._check
        if c.state != "available" or c.latest is None or not self.can_install or self.installing():
            return False
        prefs = self._prefs()
        return c.latest.commit not in (prefs.get("dismissed"), prefs.get("offered"))

    def mark_offered(self) -> None:
        if self._check.latest is not None:
            self._save_prefs(offered=self._check.latest.commit)

    def unmark_offered(self) -> None:
        self._save_prefs(offered=None)

    def dismiss(self) -> None:
        """ "Depois": not offered again by itself (a newer version is)."""
        if self._check.latest is not None:
            self._save_prefs(dismissed=self._check.latest.commit)

    def status(self) -> dict[str, Any]:
        c = self._check
        prefs = self._prefs()
        offer = (
            c.state == "available"
            and c.latest is not None
            and prefs.get("offered") == c.latest.commit
            and prefs.get("dismissed") != c.latest.commit
            and not self.installing()
        )
        return {
            "enabled": self.enabled,
            "canInstall": self.can_install,
            "state": c.state,
            "reason": c.reason,
            "current": c.current.public() if c.current else None,
            "latest": c.latest.public() if c.latest else None,
            "behind": c.behind,
            "notes": c.notes,
            "checkedAt": c.checked_at,
            "offer": offer,
            "upgrade": self.result(),
        }

    # --- installing ---------------------------------------------------------------------------

    async def start(self, commit: str) -> dict[str, Any]:
        """Install the offered version (the screen's "Atualizar agora")."""
        c = self._check
        if not self.can_install:
            return {"ok": False, "error": "not_allowed"}
        if self.installing():
            return {"ok": False, "error": "busy"}
        if c.state != "available" or c.latest is None or c.latest.commit != commit:
            return {"ok": False, "error": "not_available"}
        report = {
            "phase": "starting",
            "from": c.current.commit if c.current else None,
            "to": commit,
            "at": self._clock(),
        }
        self.result_path.parent.mkdir(parents=True, exist_ok=True)
        self.result_path.write_text(json.dumps(report))
        self._save_prefs(announced=None)
        code, out = await self._launch(
            [str(self.root / "scripts" / "pi" / "upgrade.sh"), commit, str(self.result_path)]
        )
        if code != 0:
            log.error("update: could not start %s: %s", UNIT, out[-300:])
            self.result_path.write_text(
                json.dumps({**report, "phase": "failed", "error": "launch"})
            )
            return {"ok": False, "error": "launch"}
        log.info("update: %s started for %s", UNIT, commit[:12])
        return {"ok": True}

    async def _systemd_run(self, script: list[str]) -> tuple[int, str]:
        # Its own unit: the backend restarts in the middle, the update goes on.
        return await run_command(
            [
                "systemd-run",
                "--user",
                f"--unit={UNIT}",
                "--collect",
                "--quiet",
                "--no-block",
                "--",
                "bash",
                *script,
            ],
            timeout=GIT_TIMEOUT_S,
        )

    def _announcement(self) -> tuple[str, dict[str, Any]] | None:
        r = self.result()
        if r is None or r["phase"] in RUNNING:
            return None
        key = f"{r.get('to')}:{r.get('at')}"
        if self._prefs().get("announced") == key:
            return None
        return key, r

    def peek_announcement(self) -> str | None:
        """What BMO will say about the last update, without marking it said."""
        found = self._announcement()
        return None if found is None else self._line(found[1])

    def take_announcement(self) -> str | None:
        """How the last update went, once (said by BMO on the next start)."""
        found = self._announcement()
        if found is None:
            return None
        key, r = found
        self._save_prefs(announced=key)
        return self._line(r)

    @staticmethod
    def _line(r: dict[str, Any]) -> str:
        if r["phase"] == "done":
            return "BMO se atualizou! Agora ele está na versão mais nova."
        return "BMO não conseguiu se atualizar e voltou para a versão de antes."
