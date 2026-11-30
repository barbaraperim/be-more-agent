#!/usr/bin/env python3
"""Generate the Be More Affection overworld: tileset, Tiled map, player sprite and pixel font.

Usage (from the repo root):

    python3 frontend/game-design/generator/build_overworld.py            # build
    python3 frontend/game-design/generator/build_overworld.py --force    # overwrite hand edits

This is a *bootstrap* tool. After the first run, `overworld.tmx` is meant to be edited in
Tiled. The script refuses to overwrite a .tmx that was changed since it last generated it,
unless you pass --force. Requires Pillow (`pip install pillow`).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from collections import deque
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import cast  # noqa: E402
import font  # noqa: E402
from tiled_io import TILE, TileMap, Tileset  # noqa: E402
from world import OBJECT_LAYERS, TILE_LAYERS, build_world  # noqa: E402

FRONTEND = HERE.parent.parent
REPO = FRONTEND.parent
PUBLIC = FRONTEND / "public" / "assets" / "games"
TILED = FRONTEND / "game-design" / "tiled"

TILESET_PNG = PUBLIC / "tilesets" / "overworld-tiles.png"
TILESET_TSX = TILED / "tilesets" / "overworld-tiles.tsx"
MAP_TMX = TILED / "maps" / "overworld.tmx"
MAP_JSON = PUBLIC / "tilemaps" / "overworld.json"
CHARACTERS_DIR = PUBLIC / "sprites" / "characters"
FONT_PNG = PUBLIC / "fonts" / "bmo-pixel.png"
FONT_XML = PUBLIC / "fonts" / "bmo-pixel.xml"
PREVIEW = REPO / "docs" / "images" / "overworld-preview.png"
STAMP = HERE / ".last-generated.json"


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


def render_preview(tm: TileMap, ts: Tileset, scale: float) -> Image.Image:
    img = Image.new("RGBA", (tm.width * TILE, tm.height * TILE), (0, 0, 0, 255))
    tiles = [t.im for t in ts.tiles]
    for layer in tm.layers:
        if layer.kind != "tile" or not layer.visible or layer.data is None:
            continue
        for i, gid in enumerate(layer.data):
            if gid:
                x, y = (i % tm.width) * TILE, (i // tm.width) * TILE
                img.alpha_composite(tiles[gid - 1], (x, y))
    if scale != 1:
        img = img.resize((int(img.width * scale), int(img.height * scale)), Image.NEAREST)
    return img


def validate(tm: TileMap) -> list[str]:
    """Every entrance / interactable must be reachable on foot from the default spawn."""
    solid = set()
    coll = tm.layer("Collisions").data
    assert coll is not None
    for i, gid in enumerate(coll):
        if gid:
            solid.add((i % tm.width, i // tm.width))
    spawns = {o.name: o for o in tm.layer("Spawns").objects}
    start = spawns["luis_apartment"]
    sx, sy = int(start.x // TILE), int(start.y // TILE)
    problems = []
    if (sx, sy) in solid:
        problems.append("default spawn is inside a collision tile")
    seen = {(sx, sy)}
    queue = deque([(sx, sy)])
    while queue:
        x, y = queue.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            n = (x + dx, y + dy)
            if 0 <= n[0] < tm.width and 0 <= n[1] < tm.height and n not in solid and n not in seen:
                seen.add(n)
                queue.append(n)
    for layer_name in ("Entrances", "Interactive", "Discovery"):
        for o in tm.layer(layer_name).objects:
            cells = {
                (x, y)
                for x in range(int(o.x // TILE), int((o.x + o.width - 1) // TILE) + 1)
                for y in range(int(o.y // TILE), int((o.y + o.height - 1) // TILE) + 1)
            }
            if not cells & seen:
                problems.append(f"{layer_name}/{o.name} is not reachable from the spawn")
    for o in tm.layer("Spawns").objects:
        if (int(o.x // TILE), int(o.y // TILE)) not in seen:
            problems.append(f"spawn {o.name} is not reachable")
    return problems


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--force", action="store_true", help="overwrite a hand-edited overworld.tmx")
    ap.add_argument("--no-preview", action="store_true", help="skip docs/images/overworld-preview.png")
    args = ap.parse_args()
    check_hand_edits(args.force)

    world = build_world()
    tm = world.finalize()
    problems = validate(tm)
    if problems:
        sys.exit("Map validation failed:\n  " + "\n  ".join(problems))

    ts = world.ts
    ts.save_png(TILESET_PNG)
    ts.write_tsx(TILESET_TSX, "../../../public/assets/games/tilesets/overworld-tiles.png")
    tm.write_tmx(MAP_TMX, "../tilesets/overworld-tiles.tsx", "../../../public/assets/games/tilemaps/overworld.json")
    tm.write_json(MAP_JSON, ts, "../tilesets/overworld-tiles.png")
    cast.build_cast(CHARACTERS_DIR)
    font.build_font(FONT_PNG, FONT_XML)
    STAMP.write_text(json.dumps({"tmx": sha(MAP_TMX)}, indent=2) + "\n")

    if not args.no_preview:
        PREVIEW.parent.mkdir(parents=True, exist_ok=True)
        render_preview(tm, ts, 0.5).convert("RGB").save(PREVIEW, optimize=True)

    names = [layer.name for layer in tm.layers]
    assert names == TILE_LAYERS + OBJECT_LAYERS, names
    counts = {name: len(tm.layer(name).objects) for name in OBJECT_LAYERS}
    print(f"tiles in tileset: {len(ts.tiles)}  ({TILESET_PNG.stat().st_size // 1024} KB)")
    print(f"map: {tm.width}x{tm.height} tiles, objects: {counts}")
    print(f"json: {MAP_JSON.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
