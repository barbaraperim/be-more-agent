#!/usr/bin/env python3
"""Generate Princess Babi's apartment: tileset, Tiled map, interaction sprites and sounds.

Usage (from the repo root):

    python3 frontend/game-design/generator/build_babi_interior.py            # build
    python3 frontend/game-design/generator/build_babi_interior.py --force    # overwrite hand edits

Like the other builders this is a bootstrap tool: once `babi_apartment_interior.tmx` is edited
in Tiled, the script refuses to overwrite it unless you pass --force.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import babi_fx  # noqa: E402
from build_interior import render, validate  # noqa: E402
from interior_babi import MAP_ID, OBJECT_LAYERS, TILE_LAYERS, build_interior  # noqa: E402

FRONTEND = HERE.parent.parent
REPO = FRONTEND.parent
PUBLIC = FRONTEND / "public" / "assets" / "games"
TILED = FRONTEND / "game-design" / "tiled"

TILESET_PNG = PUBLIC / "tilesets" / "babi-interior-tiles.png"
TILESET_TSX = TILED / "tilesets" / "babi-interior-tiles.tsx"
MAP_TMX = TILED / "maps" / f"{MAP_ID}.tmx"
MAP_JSON = PUBLIC / "tilemaps" / f"{MAP_ID}.json"
FX_DIR = PUBLIC / "sprites" / "babi"
AUDIO_DIR = PUBLIC / "audio" / "babi"
PREVIEW = REPO / "docs" / "images" / "babi-apartment-preview.png"
STAMP = HERE / ".last-generated-babi-interior.json"


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_hand_edits(force: bool) -> None:
    if force or not MAP_TMX.exists():
        return
    recorded = json.loads(STAMP.read_text())["tmx"] if STAMP.exists() else None
    if recorded != sha(MAP_TMX):
        sys.exit(
            f"{MAP_TMX.relative_to(REPO)} was edited after it was generated.\n"
            "Re-run with --force to overwrite those edits (they will be lost)."
        )


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--force", action="store_true", help=f"overwrite a hand-edited {MAP_ID}.tmx")
    ap.add_argument("--no-preview", action="store_true", help="skip docs/images/babi-apartment-preview.png")
    args = ap.parse_args()
    check_hand_edits(args.force)

    interior, tm = build_interior()
    problems = validate(tm)
    if problems:
        sys.exit("Map validation failed:\n  " + "\n  ".join(problems))

    ts = interior.ts
    ts.save_png(TILESET_PNG)
    ts.write_tsx(TILESET_TSX, "../../../public/assets/games/tilesets/babi-interior-tiles.png")
    tm.write_tmx(MAP_TMX, "../tilesets/babi-interior-tiles.tsx", f"../../../public/assets/games/tilemaps/{MAP_ID}.json")
    tm.write_json(MAP_JSON, ts, "../tilesets/babi-interior-tiles.png")
    babi_fx.build_fx(FX_DIR, AUDIO_DIR)
    STAMP.write_text(json.dumps({"tmx": sha(MAP_TMX)}, indent=2) + "\n")

    if not args.no_preview:
        PREVIEW.parent.mkdir(parents=True, exist_ok=True)
        render(tm, ts, 2).convert("RGB").save(PREVIEW, optimize=True)

    assert [layer.name for layer in tm.layers] == TILE_LAYERS + OBJECT_LAYERS
    counts = {name: len(tm.layer(name).objects) for name in OBJECT_LAYERS}
    print(f"tiles in tileset: {len(ts.tiles)}  ({TILESET_PNG.stat().st_size // 1024} KB)")
    print(f"map: {tm.width}x{tm.height} tiles, objects: {counts}")


if __name__ == "__main__":
    main()
