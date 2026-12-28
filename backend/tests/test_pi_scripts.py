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

from app.device import build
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
    assert not (root / "frontend" / "dist.prev").exists()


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
    assert (root / "data" / "save.json").read_text() == '{"keep": true}'


def test_admin_installs_the_rule_and_update_then_sees_it(tmp_path: Path) -> None:
    root, env = fake_repo(tmp_path)
    dist = root / "frontend" / "dist"
    make_dist(dist)
    build.write(dist, root)
    out = run(root, env, "--admin")
    assert out.returncode == 0, out.stderr
    assert any(c.startswith("sudo tee /etc/polkit-1/rules.d/50-bmo.rules") for c in calls(env))
    Path(env["FAKE_LOG"]).write_text("")
    out = run(root, env, "--update")
    assert "regra do polkit nova" not in out.stdout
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
