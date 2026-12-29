"""The Pi scripts, run for real against a throwaway copy of the repository with every system
command replaced by a stub: the build manifest, the build that swaps in only when complete,
and ``install.sh --update`` never using sudo nor hiding a failed build."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from app.device import build, desktop, labwc
from app.protocol import PROTOCOL_VERSION

REPO = Path(__file__).resolve().parents[2]
pytestmark = pytest.mark.skipif(shutil.which("bash") is None, reason="needs bash")


def make_dist(dist: Path, *, js: str = "console.log('bmo')") -> None:
    (dist / "assets").mkdir(parents=True)
    (dist / "assets" / "app.js").write_text(js)
    (dist / "index.html").write_text('<script type="module" src="./assets/app.js"></script>')


def test_manifest_lists_every_file_and_catches_old_or_broken_builds(tmp_path: Path) -> None:
    dist = tmp_path / "dist"
    make_dist(dist)
    m = build.write(dist, REPO)
    assert m["protocolVersion"] == PROTOCOL_VERSION and m["commit"]
    assert [a["path"] for a in m["assets"]] == ["assets/app.js", "index.html"]
    assert build.verify(dist, PROTOCOL_VERSION) == []
    assert build.verify(dist, PROTOCOL_VERSION + 1)[0].startswith("protocolo da tela")
    (dist / "assets" / "app.js").write_text("console.log('other')")  # same size? no: changed
    assert any("assets/app.js" in p for p in build.verify(dist, PROTOCOL_VERSION))
    (dist / "assets" / "app.js").unlink()
    assert "falta assets/app.js" in build.verify(dist, PROTOCOL_VERSION)
    (dist / build.MANIFEST).unlink()
    assert build.verify(dist, PROTOCOL_VERSION) == [
        "sem build-manifest.json (build antigo ou incompleto)"
    ]
    s = build.summary(dist, PROTOCOL_VERSION)
    assert s["present"] and not s["compatible"]


def test_manifest_rejects_paths_outside_the_build(tmp_path: Path) -> None:
    dist = tmp_path / "dist"
    make_dist(dist)
    build.write(dist, REPO)
    data = json.loads((dist / build.MANIFEST).read_text())
    data["assets"].append({"path": "../secret", "size": 1, "sha256": "x"})
    (dist / build.MANIFEST).write_text(json.dumps(data))
    assert "caminho fora do build: ../secret" in build.verify(dist, PROTOCOL_VERSION)


# --- a fake Pi ---------------------------------------------------------------------------

STUB = """#!/bin/bash
echo "$(basename "$0") $*" >>"$FAKE_LOG"
"""


def stub(bin_dir: Path, name: str, body: str = "exit 0") -> None:
    p = bin_dir / name
    p.write_text(STUB + body + "\n")
    p.chmod(0o755)


def fake_repo(tmp_path: Path) -> tuple[Path, dict[str, str]]:
    root = tmp_path / "repo"
    for rel in (
        "scripts/pi/install.sh",
        "scripts/pi/build-frontend.sh",
        "backend/app/device/build.py",
        "backend/app/protocol.py",
        "frontend/src/protocol/events.ts",
        "deploy/pi/bmo-backend.service",
        "deploy/pi/50-bmo.rules",
        "deploy/pi/chromium-policy.json",
        "scripts/pi/bmo.sh",
        "backend/app/device/labwc.py",
        "backend/app/device/desktop.py",
        "deploy/pi/wallpaper.png",
    ):
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO / rel, root / rel)
    (root / "scripts" / "fetch-wakeword-models.sh").write_text("#!/bin/bash\nexit 0\n")
    (root / "scripts" / "fetch-wakeword-models.sh").chmod(0o755)
    (root / "backend" / "app" / "device" / "envmigrate.py").write_text("")
    (root / "data").mkdir()
    (root / "data" / "save.json").write_text('{"keep": true}')

    bins = tmp_path / "bin"
    bins.mkdir()
    real_py = sys.executable
    fake_py = f"""
case "$1" in
  -c) case "$2" in *version_info*) echo 3.11;; *find_spec*) exit 1;;
        *pyworld*) [[ -z "${{FAKE_NO_PYWORLD:-}}" ]];; esac; exit $?;;
  -m) exit 0;;
  *envmigrate.py) exit 0;;
esac
exec "{real_py}" "$@"
"""
    stub(bins, "python3", fake_py)
    venv = root / "backend" / ".venv" / "bin"
    venv.mkdir(parents=True)
    stub(venv, "python", fake_py)
    stub(venv, "pip", '[[ -n "${FAKE_NO_PYWORLD:-}" && "$*" == *pyworld* ]] && exit 1; exit 0')
    (root / "backend" / ".venv" / "pyvenv.cfg").write_text("include-system-site-packages = true\n")
    stub(bins, "sudo")  # recorded: an update must never get here
    stub(bins, "systemctl", '[[ "$*" == *is-failed* ]] && exit 1; exit 0')
    stub(bins, "loginctl", 'echo "${FAKE_LINGER:-yes}"')
    stub(bins, "curl")
    stub(bins, "journalctl")
    stub(bins, "node", 'echo "${FAKE_NODE:-v18.0.0}"')
    stub(
        bins,
        "npm",
        """[[ "$1" == ci ]] && exit 0
[[ -n "${FAKE_NPM_FAIL:-}" ]] && { echo "build broke" >&2; exit 1; }
out=dist; for a in "$@"; do [[ "$prev" == --outDir ]] && out="$a"; prev="$a"; done
mkdir -p "$out/assets"; echo "console.log('new')" >"$out/assets/new.js"
echo '<script src="./assets/new.js"></script>' >"$out/index.html"
""",
    )
    home = tmp_path / "home"
    home.mkdir()
    env = {
        "PATH": f"{bins}:/usr/bin:/bin",
        "HOME": str(home),
        "USER": os.environ.get("USER", "bmo"),
        "FAKE_LOG": str(tmp_path / "calls.log"),
        "LANG": "C.UTF-8",
    }
    (tmp_path / "calls.log").write_text("")
    return root, env


def calls(env: dict[str, str]) -> list[str]:
    return Path(env["FAKE_LOG"]).read_text().splitlines()


def run(root: Path, env: dict[str, str], *args: str, **extra: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["bash", str(root / "scripts/pi/install.sh"), *args],
        env={**env, **extra},
        capture_output=True,
        text=True,
        timeout=120,
    )


def test_build_swaps_in_only_a_complete_build(tmp_path: Path) -> None:
    root, env = fake_repo(tmp_path)
    old = root / "frontend" / "dist"
    make_dist(old, js="old")
    script = str(root / "scripts/pi/build-frontend.sh")
    bad = subprocess.run(
        ["bash", script], env={**env, "FAKE_NPM_FAIL": "1"}, capture_output=True, text=True
    )
    assert bad.returncode != 0
    assert (old / "assets" / "app.js").read_text() == "old"  # untouched
    assert not (root / "frontend" / "dist.new").exists()
    good = subprocess.run(["bash", script], env=env, capture_output=True, text=True)
    assert good.returncode == 0, good.stderr
    assert (old / "assets" / "new.js").exists() and not (old / "assets" / "app.js").exists()
    assert build.verify(old, PROTOCOL_VERSION) == []
    # The replaced build is kept for bmo.sh rollback (only the last one).
    assert (root / "frontend" / "dist.prev" / "assets" / "app.js").read_text() == "old"


def test_update_never_uses_sudo_and_says_when_admin_is_needed(tmp_path: Path) -> None:
    root, env = fake_repo(tmp_path)
    dist = root / "frontend" / "dist"
    make_dist(dist)
    build.write(dist, root)
    out = run(root, env, "--update", FAKE_LINGER="no")
    assert out.returncode == 0, out.stdout + out.stderr
    assert not [c for c in calls(env) if c.startswith("sudo")]
    assert "BUG: sudo" not in out.stderr
    assert "install.sh --admin" in out.stdout and "linger desligado" in out.stdout
    assert "regra do polkit nova" in out.stdout  # never installed from here
    assert "política do Chromium nova" in out.stdout
    assert (root / "data" / "save.json").read_text() == '{"keep": true}'


def test_admin_installs_the_rule_and_update_then_sees_it(tmp_path: Path) -> None:
    root, env = fake_repo(tmp_path)
    dist = root / "frontend" / "dist"
    make_dist(dist)
    build.write(dist, root)
    out = run(root, env, "--admin")
    assert out.returncode == 0, out.stderr
    assert any(c.startswith("sudo tee /etc/polkit-1/rules.d/50-bmo.rules") for c in calls(env))
    # The kiosk's narrow permissions: a policy that names only BMO's address.
    policy = "/etc/chromium/policies/managed/bmo-kiosk.json"
    assert "sudo install -d -m 755 /etc/chromium/policies/managed" in calls(env)
    assert f"sudo tee {policy}.tmp" in calls(env)
    assert "Chromium: microfone, câmera e som liberados só para a tela do BMO" in out.stdout
    Path(env["FAKE_LOG"]).write_text("")
    out = run(root, env, "--update")
    assert "regra do polkit nova" not in out.stdout
    assert "política do Chromium nova" not in out.stdout
    assert not [c for c in calls(env) if c.startswith("sudo")]


def test_a_failed_build_is_not_hidden_by_the_old_screen(tmp_path: Path) -> None:
    root, env = fake_repo(tmp_path)
    dist = root / "frontend" / "dist"
    make_dist(dist)
    build.write(dist, root)
    out = run(root, env, "--update", FAKE_NODE="v22.1.0", FAKE_NPM_FAIL="1")
    assert out.returncode == 1
    assert "o build da tela falhou" in out.stdout
    assert build.verify(dist, PROTOCOL_VERSION) == []  # the old one is still there, intact


def test_an_old_build_without_manifest_or_another_protocol_fails(tmp_path: Path) -> None:
    root, env = fake_repo(tmp_path)
    dist = root / "frontend" / "dist"
    make_dist(dist)
    out = run(root, env, "--update")
    assert out.returncode == 1 and "tela ausente, incompleta ou de outra versão" in out.stdout
    build.write(dist, root)
    data = json.loads((dist / build.MANIFEST).read_text())
    data["protocolVersion"] = PROTOCOL_VERSION + 1
    (dist / build.MANIFEST).write_text(json.dumps(data))
    out = run(root, env, "--update")
    assert out.returncode == 1 and "protocolo da tela" in out.stderr


def test_voice_effect_is_optional_and_never_assumes_a_wheel(tmp_path: Path) -> None:
    """No pyworld wheel and no compiler: Piper's own voice, a "!" line, never a ✘."""
    root, env = fake_repo(tmp_path)
    dist = root / "frontend" / "dist"
    make_dist(dist)
    build.write(dist, root)
    out = run(root, env, "--update", FAKE_NO_PYWORLD="1")
    assert out.returncode == 0, out.stdout + out.stderr
    assert "efeito de voz do BMO indisponível" in out.stdout
    assert "✘" not in out.stdout
    pip = [c for c in calls(env) if c.startswith("pip install") and "pyworld" in c]
    assert pip and all("--only-binary=pyworld" in c for c in pip)  # no blind source build
    ok = run(root, env, "--update")
    assert "✔ efeito de voz do BMO (pyworld)" in ok.stdout


def test_update_removes_the_old_spotify_receiver(tmp_path: Path) -> None:
    """Spotify refuses go-librespot the audio keys: an update stops and removes it (its folder
    holds the paired account's credentials), and leaves the rest alone."""
    root, env = fake_repo(tmp_path)
    dist = root / "frontend" / "dist"
    make_dist(dist)
    build.write(dist, root)
    home = Path(env["HOME"])
    unit = home / ".config" / "systemd" / "user" / "bmo-librespot.service"
    binary = home / ".local" / "bin" / "go-librespot"
    state = home / ".config" / "go-librespot" / "state.json"
    for f in (unit, binary, state):
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text("x")
    out = run(root, env, "--update")
    assert out.returncode == 0, out.stdout + out.stderr
    assert "receptor go-librespot antigo removido" in out.stdout
    assert "systemctl --user disable --now bmo-librespot.service" in calls(env)
    assert not unit.exists() and not binary.exists() and not state.parent.exists()
    assert (root / "data" / "save.json").read_text() == '{"keep": true}'
    # Nothing to remove the next time: no line about it.
    again = run(root, env, "--update")
    assert "go-librespot" not in again.stdout


def test_a_successful_install_is_recorded_for_rollback(tmp_path: Path) -> None:
    root, env = fake_repo(tmp_path)
    dist = root / "frontend" / "dist"
    make_dist(dist)
    commit = build.write(dist, root)["commit"]
    history = Path(env["HOME"]) / ".local" / "state" / "bmo" / "deployments.log"
    assert run(root, env, "--update").returncode == 0
    line = history.read_text().splitlines()[-1].split("\t")
    assert line[1:] == ["update", "-", commit]  # not a git checkout: no code commit
    failed = run(root, env, "--update", FAKE_NODE="v22.1.0", FAKE_NPM_FAIL="1")
    assert failed.returncode == 1
    assert len(history.read_text().splitlines()) == 1  # a failed update is not a deployment


# --- scripts/pi/bmo.sh -----------------------------------------------------------------------


def bmo(root: Path, env: dict[str, str], *args: str, stdin: str = "", **extra: str):
    return subprocess.run(
        ["bash", str(root / "scripts/pi/bmo.sh"), *args],
        env={**env, "BMO_ALLOW_NON_PI": "1", **extra},
        input=stdin,
        capture_output=True,
        text=True,
        timeout=120,
    )


def bmo_env(tmp_path: Path) -> tuple[Path, dict[str, str]]:
    root, env = fake_repo(tmp_path)
    bins = Path(env["PATH"].split(":")[0])
    stub(bins, "pgrep", "exit 1")  # nothing running
    stub(bins, "setsid")
    env["BMO_KIOSK_START_WAIT_S"] = "1"
    return root, env


def test_bmo_switches_the_kiosk_and_maintenance(tmp_path: Path) -> None:
    root, env = bmo_env(tmp_path)
    conf = Path(env["HOME"]) / ".config" / "bmo"
    out = bmo(root, env, "kiosk", "off")
    assert out.returncode == 0, out.stderr
    assert (conf / "kiosk-off").exists()
    assert "desligado (bmo.sh kiosk on)" in bmo(root, env, "status").stdout
    out = bmo(root, env, "kiosk", "on")
    assert not (conf / "kiosk-off").exists()
    assert any(c.startswith("setsid -f") and c.endswith("deploy/pi/kiosk.sh") for c in calls(env))
    bmo(root, env, "maintenance", "on")
    assert (conf / "maintenance").exists()
    assert "em manutenção" in bmo(root, env, "status").stdout
    bmo(root, env, "maintenance", "off")
    assert not (conf / "maintenance").exists()


def test_bmo_changes_nothing_off_a_pi(tmp_path: Path) -> None:
    root, env = bmo_env(tmp_path)
    out = bmo(root, env, "kiosk", "off", BMO_ALLOW_NON_PI="0")
    assert out.returncode == 1 and "não parece um Raspberry Pi" in out.stderr
    assert not (Path(env["HOME"]) / ".config" / "bmo" / "kiosk-off").exists()
    assert bmo(root, env, "status", BMO_ALLOW_NON_PI="0").returncode == 0  # reading is fine


def test_bmo_update_never_runs_git(tmp_path: Path) -> None:
    root, env = bmo_env(tmp_path)
    bins = Path(env["PATH"].split(":")[0])
    stub(bins, "git", "exit 1")
    dist = root / "frontend" / "dist"
    make_dist(dist)
    build.write(dist, root)
    out = bmo(root, env, "update")
    assert out.returncode == 0, out.stdout + out.stderr
    gits = [c for c in calls(env) if c.startswith("git ")]
    assert not [c for c in gits if any(w in c.split() for w in ("pull", "fetch", "checkout"))]
    assert "systemctl --user restart bmo-backend.service" in calls(env)


GIT_ENV = {
    "GIT_AUTHOR_NAME": "t",
    "GIT_AUTHOR_EMAIL": "t@example.invalid",
    "GIT_COMMITTER_NAME": "t",
    "GIT_COMMITTER_EMAIL": "t@example.invalid",
}


def git(root: Path, *args: str) -> str:
    return subprocess.run(
        ["git", "-C", str(root), *args],
        env={**os.environ, **GIT_ENV},
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()


def screen(dist: Path, commit: str, js: str) -> None:
    make_dist(dist, js=js)
    (dist / build.MANIFEST).write_text(json.dumps({"format": 1, "commit": commit}))


def test_bmo_rollback_goes_back_to_the_previous_deployment(tmp_path: Path) -> None:
    root, env = bmo_env(tmp_path)
    (root / ".gitignore").write_text("frontend/dist*/\nbackend/.venv/\ndata/\n")
    git(root, "init", "-q", "-b", "main")
    git(root, "add", "-A")
    git(root, "commit", "-qm", "A")
    a = git(root, "rev-parse", "--short=12", "HEAD")
    (root / "README.md").write_text("B\n")
    git(root, "add", "-A")
    git(root, "commit", "-qm", "B")
    b = git(root, "rev-parse", "--short=12", "HEAD")
    screen(root / "frontend" / "dist", b, "new")
    screen(root / "frontend" / "dist.prev", a, "old")
    history = Path(env["HOME"]) / ".local" / "state" / "bmo" / "deployments.log"
    history.parent.mkdir(parents=True)
    history.write_text(f"t1\tinstall\t{a}\t{a}\nt2\tupdate\t{b}\t{b}\n")
    unit = Path(env["HOME"]) / ".config" / "systemd" / "user" / "bmo-backend.service"
    unit.parent.mkdir(parents=True)
    unit.write_text("[Service]\n")

    asked = bmo(root, env, "rollback")  # no answer: nothing changes
    assert asked.returncode == 1 and "nada mudou" in asked.stderr
    assert git(root, "rev-parse", "--short=12", "HEAD") == b
    assert f"{b} -> {a}" in asked.stdout and "sem compilar" in asked.stdout

    done = bmo(root, env, "rollback", "-y")
    assert done.returncode == 0, done.stdout + done.stderr
    assert git(root, "rev-parse", "--short=12", "HEAD") == a
    assert (root / "frontend" / "dist" / "assets" / "app.js").read_text() == "old"
    assert (root / "frontend" / "dist.prev" / "assets" / "app.js").read_text() == "new"
    assert "systemctl --user restart bmo-backend.service" in calls(env)
    assert history.read_text().splitlines()[-1].split("\t")[1:] == ["rollback", a, a]
    assert "git checkout main" in done.stdout
    assert (root / "data" / "save.json").read_text() == '{"keep": true}'

    with (root / "deploy" / "pi" / "50-bmo.rules").open("a") as f:
        f.write("// local change\n")
    dirty = bmo(root, env, "rollback", "-y")
    assert dirty.returncode == 1 and "mudanças locais" in dirty.stderr


def test_bmo_uninstall_keeps_data_and_backs_up_the_autostart(tmp_path: Path) -> None:
    root, env = bmo_env(tmp_path)
    home = Path(env["HOME"])
    unit = home / ".config" / "systemd" / "user" / "bmo-backend.service"
    unit.parent.mkdir(parents=True)
    unit.write_text("[Service]\n")
    autostart = home / ".config" / "labwc" / "autostart"
    autostart.parent.mkdir(parents=True)
    kiosk_line = f"{root}/deploy/pi/kiosk.sh &"
    autostart.write_text(f"swaybg -c '#000' &\n{kiosk_line}\n")
    rcxml = autostart.parent / "rc.xml"
    rcxml.write_text(labwc.add_rule(TOUCH_RC) or "")
    (root / ".env").write_text("GROQ_API_KEY=keep\n")

    assert bmo(root, env, "uninstall").returncode == 1  # asks first
    assert unit.exists()
    out = bmo(root, env, "uninstall", "-y")
    assert out.returncode == 0, out.stderr
    assert not unit.exists()
    assert "systemctl --user disable --now bmo-backend.service" in calls(env)
    assert autostart.read_text() == "swaybg -c '#000' &\n"
    backups = list(autostart.parent.glob("autostart.bak-*"))
    assert len(backups) == 1 and kiosk_line in backups[0].read_text()
    assert rcxml.read_text() == TOUCH_RC  # the cursor rule is gone, the touch setting stays
    assert len(list(rcxml.parent.glob("rc.xml.bak-*"))) == 1
    assert (root / ".env").read_text() == "GROQ_API_KEY=keep\n"
    assert (root / "data" / "save.json").read_text() == '{"keep": true}'
    assert not [c for c in calls(env) if c.startswith("sudo")]


# --- the pointer: labwc's window rule (backend/app/device/labwc.py) ---------------------------

TOUCH_RC = """<?xml version="1.0"?>
<openbox_config xmlns="http://openbox.org/3.4/rc">
\t<touch deviceName="11-0038 generic ft5x06 (00)" mapToOutput="DSI-2" mouseEmulation="yes"/>
</openbox_config>
"""


def test_install_hides_the_pointer_when_the_kiosk_opens(tmp_path: Path) -> None:
    """The full install adds the rule to the user's rc.xml once, keeping what Raspberry Pi OS
    wrote there and a backup; bmo.sh status reports it."""
    root, env = fake_repo(tmp_path)
    make_dist(root / "frontend" / "dist")
    build.write(root / "frontend" / "dist", root)
    rcxml = Path(env["HOME"]) / ".config" / "labwc" / "rc.xml"
    rcxml.parent.mkdir(parents=True)
    rcxml.write_text(TOUCH_RC)
    for _ in range(2):  # safe to repeat
        out = run(root, env)
        assert out.returncode == 0, out.stdout + out.stderr
    text = rcxml.read_text()
    assert text.count('identifier="bmo-kiosk"') == 1 and '<action name="HideCursor" />' in text
    assert 'mouseEmulation="yes"' in text
    assert [b.read_text() for b in rcxml.parent.glob("rc.xml.bak-*")] == [TOUCH_RC]
    bins = Path(env["PATH"].split(":")[0])
    stub(bins, "pgrep", "exit 1")
    status = bmo(root, env, "status")
    assert "cursor: escondido quando o kiosk abre" in status.stdout


def test_labwc_rule_is_added_and_removed_without_touching_the_rest() -> None:
    added = labwc.add_rule(TOUCH_RC)
    assert added is not None and labwc.is_valid(added) and labwc.has_rule(added)
    assert added.startswith(TOUCH_RC.split("</openbox_config>")[0])
    assert labwc.add_rule(added) == added  # once
    assert labwc.remove_rule(added) == TOUCH_RC
    new = labwc.add_rule("")
    assert new is not None and labwc.is_valid(new) and labwc.has_rule(new)
    assert labwc.add_rule("<something_else/>") is None  # not a labwc config: left alone
    # Reformatted by another tool: still found and removed, the other rules stay.
    other = '<labwc_config><windowRules><windowRule identifier="Kodi" serverDecoration="yes"/>'
    messy = other + '<windowRule  identifier="bmo-kiosk"><action name="HideCursor"/></windowRule>'
    cleaned = labwc.remove_rule(messy + "</windowRules></labwc_config>")
    assert not labwc.has_rule(cleaned) and 'identifier="Kodi"' in cleaned
    assert labwc.is_valid(cleaned)


# --- the desktop behind the kiosk (backend/app/device/desktop.py) ----------------------------

# What Raspberry Pi OS wrote on the Pi 5 (2026-12-29), trimmed.
PI_DESKTOP = """[*]
wallpaper_mode=crop
wallpaper_common=1
wallpaper=/usr/share/rpd-wallpaper/sunrise.jpg
desktop_bg=#d6d3de
desktop_font=Nunito Sans Light 12
show_documents=0
show_home=0
show_trash=1
show_mounts=1
tmargin=41
"""


def test_desktop_keys_are_set_and_taken_out_without_touching_the_rest() -> None:
    wall = "/home/bmo/.local/share/bmo/wallpaper.png"
    done = desktop.apply(PI_DESKTOP, wall)
    assert f"wallpaper={wall}" in done and "sunrise" not in done
    assert "show_trash=0" in done and "show_mounts=0" in done
    assert "desktop_font=Nunito Sans Light 12" in done and "tmargin=41" in done
    assert done.count("wallpaper_mode=") == 1
    assert desktop.apply(done, wall) == done  # once
    assert desktop.is_applied(done, wall) and not desktop.is_applied(PI_DESKTOP, wall)
    back = desktop.remove(done, wall)
    assert "wallpaper=" not in back and "show_trash" not in back
    assert "desktop_font=Nunito Sans Light 12" in back and "tmargin=41" in back
    assert desktop.remove(desktop.apply("", wall), wall) == ""  # only ours: the file goes
    other = "[Desktop]\nfoo=1\n"
    assert desktop.apply(other, wall).startswith(other)  # another section stays as it was


def test_install_puts_bmo_on_the_desktop_and_uninstall_takes_it_out(tmp_path: Path) -> None:
    root, env = fake_repo(tmp_path)
    make_dist(root / "frontend" / "dist")
    build.write(root / "frontend" / "dist", root)
    home = Path(env["HOME"])
    folder = home / ".config" / "pcmanfm" / "default"
    folder.mkdir(parents=True)
    dsi = folder / "desktop-items-DSI-2.conf"
    dsi.write_text(PI_DESKTOP)
    for _ in range(2):  # safe to repeat
        out = run(root, env)
        assert out.returncode == 0, out.stdout + out.stderr
    wall = home / ".local" / "share" / "bmo" / "wallpaper.png"
    assert wall.read_bytes() == (REPO / "deploy/pi/wallpaper.png").read_bytes()
    assert desktop.is_applied(dsi.read_text(), str(wall))
    assert "tmargin=41" in dsi.read_text()
    assert (folder / "desktop-items-HDMI-A-1.conf").exists()  # a screen plugged in later
    assert [b.read_text() for b in folder.glob("desktop-items-DSI-2.conf.bak-*")] == [PI_DESKTOP]

    up = run(root, env, "--update")  # --update leaves the desktop alone
    assert up.returncode == 0, up.stdout + up.stderr

    bins = Path(env["PATH"].split(":")[0])
    stub(bins, "pgrep", "exit 1")
    stub(bins, "setsid")
    assert "área de trabalho: fundo do BMO, sem ícones" in bmo(root, env, "status").stdout
    gone = bmo(root, env, "uninstall", "-y")
    assert gone.returncode == 0, gone.stderr
    assert "sunrise" not in dsi.read_text() and "show_trash" not in dsi.read_text()
    assert "tmargin=41" in dsi.read_text()
    assert not (folder / "desktop-items-HDMI-A-1.conf").exists()


def test_the_wallpaper_is_the_screen_size() -> None:
    import struct

    head = (REPO / "deploy/pi/wallpaper.png").read_bytes()[:24]
    assert head[:8] == b"\x89PNG\r\n\x1a\n"
    assert struct.unpack(">II", head[16:24]) == (800, 480)
