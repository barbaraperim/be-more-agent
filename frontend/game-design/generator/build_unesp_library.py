#!/usr/bin/env python3
"""Generate the Biblioteca da UNESP and its hidden dungeon: both tilesets and Tiled maps,
the effect sprites, the mural close-up, book covers, the light texture, the sounds and the
library's fictional cast.

Usage (from the repo root):

    python3 frontend/game-design/generator/build_unesp_library.py            # build
    python3 frontend/game-design/generator/build_unesp_library.py --force    # overwrite hand edits

Like the other builders this is a bootstrap tool: once `unesp_library.tmx` or
`unesp_library_dungeon.tmx` is edited in Tiled, the script refuses to overwrite it unless you
pass --force.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import interior_dungeon  # noqa: E402
import interior_library  # noqa: E402
import library_cast  # noqa: E402
import library_fx  # noqa: E402
from build_interior import render, validate  # noqa: E402
from uba_fx import _sheet  # noqa: E402

FRONTEND = HERE.parent.parent
REPO = FRONTEND.parent
PUBLIC = FRONTEND / "public" / "assets" / "games"
TILED = FRONTEND / "game-design" / "tiled"
FX_DIR = PUBLIC / "sprites" / "unesp"
AUDIO_DIR = PUBLIC / "audio" / "unesp"
CAST_DIR = PUBLIC / "sprites" / "characters"
STAMP = HERE / ".last-generated-unesp-library.json"

MAPS = {
    "library": (interior_library, "unesp-library-tiles", REPO / "docs" / "images" / "unesp-library-preview.png"),
    "dungeon": (interior_dungeon, "unesp-dungeon-tiles", REPO / "docs" / "images" / "unesp-library-dungeon-preview.png"),
}


def tmx_path(module) -> Path:
    return TILED / "maps" / f"{module.MAP_ID}.tmx"


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_hand_edits(force: bool) -> None:
    if force:
        return
    recorded = json.loads(STAMP.read_text()) if STAMP.exists() else {}
    for key, (module, _ts, _preview) in MAPS.items():
        path = tmx_path(module)
        if path.exists() and recorded.get(key) != sha(path):
            sys.exit(
                f"{path.relative_to(REPO)} was edited after it was generated.\n"
                "Re-run with --force to overwrite those edits (they will be lost)."
            )


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--force", action="store_true", help="overwrite hand-edited maps")
    ap.add_argument("--no-preview", action="store_true", help="skip the docs/images previews")
    args = ap.parse_args()
    check_hand_edits(args.force)

    stamp: dict[str, str] = {}
    for key, (module, ts_name, preview) in MAPS.items():
        interior, tm = module.build_interior()
        problems = validate(tm)
        if problems:
            sys.exit(f"{module.MAP_ID}: map validation failed:\n  " + "\n  ".join(problems))
        ts = interior.ts
        png = PUBLIC / "tilesets" / f"{ts_name}.png"
        ts.save_png(png)
        ts.write_tsx(TILED / "tilesets" / f"{ts_name}.tsx", f"../../../public/assets/games/tilesets/{ts_name}.png")
        tm.write_tmx(tmx_path(module), f"../tilesets/{ts_name}.tsx", f"../../../public/assets/games/tilemaps/{module.MAP_ID}.json")
        tm.write_json(PUBLIC / "tilemaps" / f"{module.MAP_ID}.json", ts, f"../tilesets/{ts_name}.png")
        stamp[key] = sha(tmx_path(module))
        if not args.no_preview:
            preview.parent.mkdir(parents=True, exist_ok=True)
            render(tm, ts, 2).convert("RGB").save(preview, optimize=True)
        assert [layer.name for layer in tm.layers] == module.TILE_LAYERS + module.OBJECT_LAYERS
        counts = {name: len(tm.layer(name).objects) for name in module.OBJECT_LAYERS}
        print(f"{module.MAP_ID}: {tm.width}x{tm.height} tiles, {len(ts.tiles)} unique tiles, objects: {counts}")

    library_fx.build_fx(FX_DIR, AUDIO_DIR)
    _sheet(interior_dungeon.gate_sheet(), 2).save(FX_DIR / "gate.png", optimize=True)
    library_cast.build(CAST_DIR)
    STAMP.write_text(json.dumps(stamp, indent=2) + "\n")


if __name__ == "__main__":
    main()
