"""The screen's build manifest (``frontend/dist/build-manifest.json``; docs/raspberry-pi.md).

Written right after a build (``scripts/pi/build-frontend.sh``), it says which code the screen
came from and lists every file with its size and SHA-256, so an update can tell a complete,
matching build from an old or half-copied one:

    {"format": 1, "commit": "a1b2c3d", "dirty": false, "builtAt": "2026-12-25T21:00:00Z",
     "protocolVersion": 1, "assets": [{"path": "index.html", "size": 512, "sha256": "…"}]}

Standard library only: the installer runs it with the system Python, before any venv exists
(``python3 backend/app/device/build.py write|verify <dist>``). Exit 0 when valid, 1 with the
problems printed otherwise.
"""

from __future__ import annotations

import hashlib
import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

MANIFEST = "build-manifest.json"
FORMAT = 1
REPO = Path(__file__).resolve().parents[3]
_ASSET_REF = re.compile(r'(?:src|href)="(?:\./|/)?(assets/[^"]+)"')


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def _protocol(path: Path, pattern: str) -> int | None:
    try:
        m = re.search(pattern, path.read_text(encoding="utf-8"))
    except OSError:
        return None
    return int(m.group(1)) if m else None


def frontend_protocol(repo: Path = REPO) -> int | None:
    """The protocol version the screen's code speaks (what the build embeds)."""
    return _protocol(
        repo / "frontend" / "src" / "protocol" / "events.ts",
        r"export const PROTOCOL_VERSION = (\d+)",
    )


def backend_protocol(repo: Path = REPO) -> int | None:
    return _protocol(repo / "backend" / "app" / "protocol.py", r"(?m)^PROTOCOL_VERSION = (\d+)")


def _git(repo: Path, *args: str) -> str | None:
    try:
        out = subprocess.run(
            ["git", "-C", str(repo), *args], capture_output=True, text=True, timeout=10
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return out.stdout.strip() if out.returncode == 0 else None


def write(dist: Path, repo: Path = REPO) -> dict[str, Any]:
    assets = [
        {"path": p.relative_to(dist).as_posix(), "size": p.stat().st_size, "sha256": _sha256(p)}
        for p in sorted(dist.rglob("*"))
        if p.is_file() and not p.is_symlink() and p.name != MANIFEST
    ]
    commit = _git(repo, "rev-parse", "--short=12", "HEAD")
    manifest = {
        "format": FORMAT,
        "commit": commit or "unknown",
        "dirty": bool(_git(repo, "status", "--porcelain", "--untracked-files=no"))
        if commit
        else None,
        "builtAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "protocolVersion": frontend_protocol(repo),
        "assets": assets,
    }
    (dist / MANIFEST).write_text(json.dumps(manifest, indent=1) + "\n", encoding="utf-8")
    return manifest


def read(dist: Path) -> dict[str, Any] | None:
    try:
        data = json.loads((dist / MANIFEST).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def verify(dist: Path, protocol: int | None, *, checksums: bool = True) -> list[str]:
    """Problems with the build in ``dist`` (empty when it is complete and matches)."""
    index = dist / "index.html"
    if not index.is_file() or index.stat().st_size == 0:
        return ["index.html ausente"]
    manifest = read(dist)
    if manifest is None:
        return ["sem build-manifest.json (build antigo ou incompleto)"]
    problems: list[str] = []
    if manifest.get("format") != FORMAT:
        problems.append(f"formato do manifesto desconhecido: {manifest.get('format')!r}")
    if protocol is not None and manifest.get("protocolVersion") != protocol:
        problems.append(f"protocolo da tela {manifest.get('protocolVersion')} ≠ backend {protocol}")
    listed: dict[str, dict[str, Any]] = {}
    for a in manifest.get("assets") or []:
        if isinstance(a, dict) and isinstance(a.get("path"), str):
            listed[a["path"]] = a
    for ref in _ASSET_REF.findall(index.read_text(encoding="utf-8", errors="replace")):
        if ref not in listed:
            problems.append(f"index.html usa {ref}, fora do manifesto")
    root = dist.resolve()
    for path, a in listed.items():
        p = (dist / path).resolve()
        if root not in p.parents:
            problems.append(f"caminho fora do build: {path}")
            continue
        if not p.is_file():
            problems.append(f"falta {path}")
        elif p.stat().st_size != a.get("size"):
            problems.append(f"tamanho errado: {path}")
        elif checksums and _sha256(p) != a.get("sha256"):
            problems.append(f"conteúdo diferente: {path}")
    return problems


def summary(dist: Path, protocol: int | None) -> dict[str, Any]:
    """For /api/health and the diagnostics: which build is served, and does it match."""
    manifest = read(dist) or {}
    problems = verify(dist, protocol, checksums=False)
    return {
        "present": (dist / "index.html").is_file(),
        "commit": manifest.get("commit"),
        "builtAt": manifest.get("builtAt"),
        "protocolVersion": manifest.get("protocolVersion"),
        "compatible": not problems,
        "problems": problems[:5],
    }


def main(argv: list[str]) -> int:
    if len(argv) != 2 or argv[0] not in ("write", "verify"):
        print("usage: build.py write|verify <dist>", file=sys.stderr)
        return 2
    dist = Path(argv[1])
    if argv[0] == "write":
        m = write(dist)
        print(f"manifesto: commit {m['commit']}, {len(m['assets'])} arquivos")
        return 0
    problems = verify(dist, backend_protocol())
    for p in problems:
        print(f"  - {p}", file=sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
