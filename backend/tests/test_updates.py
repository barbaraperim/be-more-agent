"""Updates from GitHub (app/device/updates.py, scripts/pi/upgrade.sh; docs/updates.md).

Real git repositories in a temporary folder: a bare "GitHub", the Pi's clone, a developer
pushing to main. upgrade.sh runs for real against a fake bmo.sh.
"""

from __future__ import annotations

import asyncio
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.device.updates import Updates, release_notes
from app.main import create_app

REPO = Path(__file__).resolve().parents[2]
UPGRADE = REPO / "scripts" / "pi" / "upgrade.sh"


def git(cwd: Path, *args: str) -> str:
    env = {
        **os.environ,
        "GIT_AUTHOR_NAME": "t",
        "GIT_AUTHOR_EMAIL": "t@example.com",
        "GIT_COMMITTER_NAME": "t",
        "GIT_COMMITTER_EMAIL": "t@example.com",
        "GIT_CONFIG_GLOBAL": "/dev/null",
    }
    out = subprocess.run(
        ["git", *args], cwd=cwd, env=env, check=True, capture_output=True, text=True
    )
    return out.stdout.strip()


def commit(repo: Path, name: str, message: str) -> str:
    (repo / name).write_text(message)
    git(repo, "add", name)
    git(repo, "commit", "-q", "-m", message)
    return git(repo, "rev-parse", "HEAD")


def merge_pr(repo: Path, number: int, title: str) -> str:
    """A GitHub-style merge commit: "Merge pull request #N from ...", the title in the body."""
    git(repo, "checkout", "-q", "-b", f"pr{number}")
    commit(repo, f"pr{number}.txt", f"work for {number}")
    git(repo, "checkout", "-q", "main")
    git(
        repo,
        "merge",
        "-q",
        "--no-ff",
        f"pr{number}",
        "-m",
        f"Merge pull request #{number} from someone/pr{number}",
        "-m",
        title,
    )
    return git(repo, "rev-parse", "HEAD")


@pytest.fixture
def world(tmp_path: Path) -> dict[str, Path]:
    hub = tmp_path / "github.git"
    dev = tmp_path / "dev"
    pi = tmp_path / "pi"
    subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(hub)], check=True)
    dev.mkdir()
    git(dev, "init", "-q", "-b", "main")
    commit(dev, "a.txt", "first")
    git(dev, "remote", "add", "origin", str(hub))
    git(dev, "push", "-q", "origin", "main")
    git(tmp_path, "clone", "-q", str(hub), str(pi))
    return {"hub": hub, "dev": dev, "pi": pi, "tmp": tmp_path}


def updates(w: dict[str, Path], **kw: object) -> Updates:
    defaults: dict[str, object] = {"enabled": True, "can_install": True}
    defaults.update(kw)
    return Updates(
        w["pi"],
        w["tmp"] / "prefs.json",
        w["tmp"] / "upgrade.json",
        **defaults,  # type: ignore[arg-type]
    )


def check(u: Updates) -> dict:
    return asyncio.run(u.check())


def test_release_notes_use_the_pull_request_titles() -> None:
    log = (
        "Merge pull request #82 from x/belly\x1fBelly: oito conversas\n\x1e"
        "Fix typo\x1f\x1e"
        "Merge branch 'main' into x\x1f\x1e"
        "Merge pull request #83 from x/fundo\x1f\nPi: fundo do BMO\nmore\x1e"
    )
    assert release_notes(log) == ["Belly: oito conversas", "Fix typo", "Pi: fundo do BMO"]


def test_finds_a_new_version_with_its_notes(world: dict[str, Path]) -> None:
    u = updates(world)
    assert check(u)["state"] == "up_to_date"
    merge_pr(world["dev"], 82, "Belly: oito conversas novas")
    latest = merge_pr(world["dev"], 83, "Pi: rosto do BMO no fundo")
    git(world["dev"], "push", "-q", "origin", "main")
    s = check(u)
    assert s["state"] == "available"
    assert s["latest"]["commit"] == latest and s["latest"]["short"] == latest[:7]
    assert s["behind"] == 2
    assert s["notes"] == ["Pi: rosto do BMO no fundo", "Belly: oito conversas novas"]
    assert s["offer"] is False  # not offered on the screen yet
    assert u.should_offer()


def test_offer_once_and_depois_is_remembered_per_version(world: dict[str, Path]) -> None:
    u = updates(world)
    commit(world["dev"], "b.txt", "one")
    git(world["dev"], "push", "-q", "origin", "main")
    check(u)
    assert u.should_offer()
    u.mark_offered()
    assert not u.should_offer() and u.status()["offer"] is True
    u.dismiss()
    assert u.status()["offer"] is False
    check(u)
    assert not u.should_offer()  # "Depois": not again by itself
    commit(world["dev"], "c.txt", "two")
    git(world["dev"], "push", "-q", "origin", "main")
    check(u)
    assert u.should_offer()  # a newer one is


def test_never_offers_over_local_changes_or_local_commits(world: dict[str, Path]) -> None:
    commit(world["dev"], "b.txt", "new")
    git(world["dev"], "push", "-q", "origin", "main")
    (world["pi"] / "a.txt").write_text("edited on the Pi")
    u = updates(world)
    s = check(u)
    assert (s["state"], s["reason"]) == ("blocked", "local_changes")
    git(world["pi"], "checkout", "-q", "a.txt")
    commit(world["pi"], "mine.txt", "a commit made on the Pi")
    s = check(u)
    assert (s["state"], s["reason"]) == ("blocked", "diverged")
    assert not u.should_offer()


def test_offline_is_an_error_not_a_crash(world: dict[str, Path]) -> None:
    git(world["pi"], "remote", "set-url", "origin", str(world["tmp"] / "nowhere.git"))
    s = check(updates(world))
    assert (s["state"], s["reason"]) == ("error", "offline")
    assert s["current"]["commit"] == git(world["pi"], "rev-parse", "HEAD")


def test_off_and_development_computers(world: dict[str, Path], tmp_path: Path) -> None:
    pi = world["pi"]
    assert Updates.wanted("auto", "device", pi) and not Updates.wanted("auto", "browser", pi)
    assert Updates.wanted("on", "browser", pi) and not Updates.wanted("off", "device", pi)
    assert not Updates.wanted("auto", "device", tmp_path / "not-a-clone")
    assert not Updates.installable("browser", REPO)  # never restarts a development computer
    u = updates(world, can_install=False)
    commit(world["dev"], "b.txt", "new")
    git(world["dev"], "push", "-q", "origin", "main")
    s = check(u)
    assert s["state"] == "available" and not u.should_offer()
    out = asyncio.run(u.start(s["latest"]["commit"]))
    assert out == {"ok": False, "error": "not_allowed"}


def test_start_launches_only_the_version_found(world: dict[str, Path]) -> None:
    launched: list[list[str]] = []

    async def launch(script: list[str]) -> tuple[int, str]:
        launched.append(script)
        return 0, ""

    u = updates(world, launch=launch)
    latest = commit(world["dev"], "b.txt", "new")
    git(world["dev"], "push", "-q", "origin", "main")
    check(u)
    assert asyncio.run(u.start("0" * 40)) == {"ok": False, "error": "not_available"}
    assert asyncio.run(u.start(latest)) == {"ok": True}
    assert launched[0][1:] == [latest, str(world["tmp"] / "upgrade.json")]
    assert launched[0][0].endswith("scripts/pi/upgrade.sh")
    assert u.installing() and u.status()["upgrade"]["phase"] == "starting"
    assert asyncio.run(u.start(latest)) == {"ok": False, "error": "busy"}
    assert not u.should_offer()


def test_announces_how_it_went_once(world: dict[str, Path]) -> None:
    now = [1000.0]
    u = updates(world, clock=lambda: now[0])
    report = world["tmp"] / "upgrade.json"
    report.write_text(json.dumps({"phase": "installing", "to": "x", "at": 1000}))
    assert u.installing() and u.take_announcement() is None
    report.write_text(json.dumps({"phase": "done", "to": "x", "at": 1000}))
    assert "se atualizou" in (u.take_announcement() or "")
    assert u.take_announcement() is None  # once
    report.write_text(json.dumps({"phase": "installing", "to": "y", "at": 2000}))
    now[0] = 2000 + 3600  # the script died an hour ago (a power cut)
    assert not u.installing()
    assert "não conseguiu" in (u.take_announcement() or "")


# --- scripts/pi/upgrade.sh, for real ----------------------------------------------------------


def pi_scripts(pi: Path, bmo_body: str) -> None:
    scripts = pi / "scripts" / "pi"
    scripts.mkdir(parents=True)
    shutil.copy2(UPGRADE, scripts / "upgrade.sh")
    (scripts / "bmo.sh").write_text("#!/bin/bash\n" + bmo_body + "\n")
    (scripts / "bmo.sh").chmod(0o755)
    (pi / ".gitignore").write_text("scripts/\nupdate-calls.log\n")
    git(pi, "add", ".gitignore")
    git(pi, "commit", "-q", "-m", "ignore the test scripts")
    git(pi, "push", "-q", "origin", "main")


def upgrade(pi: Path, target: str, report: Path) -> subprocess.CompletedProcess:
    env = {**os.environ, "GIT_CONFIG_GLOBAL": "/dev/null", "XDG_RUNTIME_DIR": str(report.parent)}
    return subprocess.run(
        ["bash", str(pi / "scripts" / "pi" / "upgrade.sh"), target, str(report)],
        cwd=pi,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )


def test_upgrade_moves_the_code_and_runs_bmo_update(world: dict[str, Path]) -> None:
    pi = world["pi"]
    pi_scripts(pi, 'echo "update at $(git rev-parse HEAD)" >>update-calls.log')
    git(world["dev"], "pull", "-q", "origin", "main")
    before = git(pi, "rev-parse", "HEAD")
    latest = merge_pr(world["dev"], 90, "Nova versão")
    git(world["dev"], "push", "-q", "origin", "main")
    report = world["tmp"] / "upgrade.json"
    out = upgrade(pi, latest, report)
    assert out.returncode == 0, out.stdout + out.stderr
    assert git(pi, "rev-parse", "HEAD") == latest
    assert git(pi, "symbolic-ref", "--short", "HEAD") == "main"
    assert (pi / "update-calls.log").read_text().split() == ["update", "at", latest]
    r = json.loads(report.read_text())
    assert (r["phase"], r["from"], r["to"], r["error"]) == ("done", before, latest, None)


def test_a_failed_update_goes_back_to_the_version_that_worked(world: dict[str, Path]) -> None:
    pi = world["pi"]
    # The new version's update fails; the old one's works.
    pi_scripts(pi, 'echo "$(git rev-parse HEAD)" >>update-calls.log; [[ ! -f broken.txt ]]')
    before = git(pi, "rev-parse", "HEAD")
    git(world["dev"], "pull", "-q", "origin", "main")
    latest = commit(world["dev"], "broken.txt", "a version that does not start")
    git(world["dev"], "push", "-q", "origin", "main")
    report = world["tmp"] / "upgrade.json"
    out = upgrade(pi, latest, report)
    assert out.returncode == 1
    assert git(pi, "rev-parse", "HEAD") == before
    assert (pi / "update-calls.log").read_text().split() == [latest, before]
    r = json.loads(report.read_text())
    assert (r["phase"], r["error"]) == ("failed", "update_failed")


def test_upgrade_refuses_local_changes_and_unknown_commits(world: dict[str, Path]) -> None:
    pi = world["pi"]
    pi_scripts(pi, "echo called >>update-calls.log")
    git(world["dev"], "pull", "-q", "origin", "main")
    latest = commit(world["dev"], "b.txt", "new")
    git(world["dev"], "push", "-q", "origin", "main")
    report = world["tmp"] / "upgrade.json"
    before = git(pi, "rev-parse", "HEAD")
    (pi / "a.txt").write_text("edited on the Pi")
    out = upgrade(pi, latest, report)
    assert out.returncode == 1 and json.loads(report.read_text())["error"] == "local_changes"
    git(pi, "checkout", "-q", "a.txt")
    out = upgrade(pi, "f" * 40, report)
    assert json.loads(report.read_text())["error"] == "not_found"
    assert git(pi, "rev-parse", "HEAD") == before
    assert not (pi / "update-calls.log").exists()


# --- the screen's API ---------------------------------------------------------------------------


def test_api_is_for_the_screen_only_and_off_on_a_development_computer() -> None:
    settings = Settings(  # type: ignore[call-arg]
        _env_file=None,
        frontend_dist="/nonexistent",
        llm_provider="mock",
        assistant_data_dir=tempfile.mkdtemp(prefix="bmo-test-"),
    )
    with TestClient(create_app(settings)) as client:
        assert client.get("/api/update").status_code == 403  # no X-BMO-Local
        body = client.get("/api/update", headers={"X-BMO-Local": "1"}).json()
        assert body["enabled"] is False and body["canInstall"] is False
        assert body["offer"] is False
        bad = client.post("/api/update/start", json={"commit": "x"}, headers={"X-BMO-Local": "1"})
        assert bad.status_code == 422
        out = client.post(
            "/api/update/start", json={"commit": "a" * 40}, headers={"X-BMO-Local": "1"}
        ).json()
        assert out == {"ok": False, "error": "not_allowed"}


def test_offers_on_the_screen_only_when_bmo_is_free() -> None:
    settings = Settings(  # type: ignore[call-arg]
        _env_file=None,
        frontend_dist="/nonexistent",
        llm_provider="mock",
        assistant_data_dir=tempfile.mkdtemp(prefix="bmo-test-"),
    )
    app = create_app(settings)

    class Offer:
        offered = 0

        def mark_offered(self) -> None:
            self.offered += 1

        def unmark_offered(self) -> None:
            self.offered -= 1

    with TestClient(app) as client:
        rt = app.state.runtime
        rt.updates = Offer()
        assert client.portal.call(rt.controller.open_game, "overworld") is None
        assert client.portal.call(rt._offer_update) is False  # never over the game
        assert rt.updates.offered == 0
        rt.controller.state.game_id = None  # the game closed
        assert client.portal.call(rt._offer_update) is True
        assert rt.controller.mode == "settings" and rt.updates.offered == 1


def test_says_how_the_update_went_once_a_screen_is_there(world: dict[str, Path]) -> None:
    settings = Settings(  # type: ignore[call-arg]
        _env_file=None,
        frontend_dist="/nonexistent",
        llm_provider="mock",
        assistant_data_dir=tempfile.mkdtemp(prefix="bmo-test-"),
    )
    app = create_app(settings)
    u = updates(world)
    (world["tmp"] / "upgrade.json").write_text(json.dumps({"phase": "done", "to": "x", "at": 1}))
    with TestClient(app) as client:
        rt = app.state.runtime
        rt.updates = u
        with client.websocket_connect("/ws", headers={"X-BMO-Local": "1"}) as ws:
            client.portal.call(rt._announce_update)
            seen = [ws.receive_json() for _ in range(3)]  # the snapshot on connect
            while (event := ws.receive_json()).get("type") != "show_message":
                seen.append(event)
        assert event["text"] == "BMO se atualizou! Agora ele está na versão mais nova."
        assert any(e.get("type") == "expression" and "starry" in e.values() for e in seen)
        assert u.take_announcement() is None  # said once
