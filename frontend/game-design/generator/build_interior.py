#!/usr/bin/env python3
"""Generate Warrior Luís's apartment: tileset, Tiled map and the interaction sprites.

Usage (from the repo root):

    python3 frontend/game-design/generator/build_interior.py            # build
    python3 frontend/game-design/generator/build_interior.py --force    # overwrite hand edits

Like build_overworld.py this is a bootstrap tool: once `luis_apartment_interior.tmx` is edited
in Tiled, the script refuses to overwrite it unless you pass --force.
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

import apartment_fx  # noqa: E402
from interior import MAP_ID, OBJECT_LAYERS, TILE_LAYERS, build_interior  # noqa: E402
from tiled_io import TILE, TileMap, Tileset  # noqa: E402

FRONTEND = HERE.parent.parent
REPO = FRONTEND.parent
PUBLIC = FRONTEND / "public" / "assets" / "games"
TILED = FRONTEND / "game-design" / "tiled"

TILESET_PNG = PUBLIC / "tilesets" / "interior-tiles.png"
TILESET_TSX = TILED / "tilesets" / "interior-tiles.tsx"
MAP_TMX = TILED / "maps" / f"{MAP_ID}.tmx"
MAP_JSON = PUBLIC / "tilemaps" / f"{MAP_ID}.json"
FX_DIR = PUBLIC / "sprites" / "apartment"
PREVIEW = REPO / "docs" / "images" / "apartment-preview.png"
STAMP = HERE / ".last-generated-interior.json"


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


def render(tm: TileMap, ts: Tileset, scale: int) -> Image.Image:
    img = Image.new("RGBA", (tm.width * TILE, tm.height * TILE), (29, 43, 42, 255))
    tiles = [t.im for t in ts.tiles]
    for layer in tm.layers:
        if layer.kind != "tile" or not layer.visible or layer.data is None:
            continue
        for i, gid in enumerate(layer.data):
            if gid:
                img.alpha_composite(tiles[gid - 1], ((i % tm.width) * TILE, (i // tm.width) * TILE))
    return img.resize((img.width * scale, img.height * scale), Image.NEAREST) if scale != 1 else img


def validate(tm: TileMap) -> list[str]:
    """Everything interactive must be reachable on foot from the entrance spawn."""
    coll = tm.layer("Collisions").data
    assert coll is not None
    solid = {(i % tm.width, i // tm.width) for i, gid in enumerate(coll) if gid}
    spawns = {o.name: o for o in tm.layer("Spawns").objects}
    start = spawns["entrance"]
    sx, sy = int(start.x // TILE), int(start.y // TILE)
    problems = []
    if (sx, sy) in solid:
        problems.append("entrance spawn is inside a collision tile")
    seen = {(sx, sy)}
    queue = deque([(sx, sy)])
    while queue:
        x, y = queue.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            n = (x + dx, y + dy)
            if 0 <= n[0] < tm.width and 0 <= n[1] < tm.height and n not in solid and n not in seen:
                seen.add(n)
                queue.append(n)

    def cells(o) -> set[tuple[int, int]]:
        return {
            (x, y)
            for x in range(int(o.x // TILE), int((o.x + max(o.width, 1) - 1) // TILE) + 1)
            for y in range(int(o.y // TILE), int((o.y + max(o.height, 1) - 1) // TILE) + 1)
        }

    def touches(cs: set[tuple[int, int]]) -> bool:
        return any((x + dx, y + dy) in seen for x, y in cs for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)))

    for layer_name in ("Interactive", "Entrances", "Transitions"):
        for o in tm.layer(layer_name).objects:
            if not touches(cells(o)):
                problems.append(f"{layer_name}/{o.name} cannot be reached from the entrance")
    names = {layer.name for layer in tm.layers}
    for layer_name in ("Spawns", "NPCs", "CatSpots"):
        if layer_name not in names:
            continue
        for o in tm.layer(layer_name).objects:
            if o.properties.get("enclosed") is True:  # e.g. a bartender behind the counter
                continue
            on_furniture = o.properties.get("onFurniture") is True
            cell = (int(o.x // TILE), int(o.y // TILE))
            if on_furniture and not touches({cell}):
                problems.append(f"{layer_name}/{o.name} is not next to a walkable tile")
            if not on_furniture and cell not in seen:
                problems.append(f"{layer_name}/{o.name} is not on a reachable floor tile")
    interactions = {o.name for o in tm.layer("Interactive").objects}
    interactions |= {o.properties.get("interactionId") for o in tm.layer("Interactive").objects}
    for o in tm.layer("Seats").objects if "Seats" in names else []:  # seats sit on furniture: its interaction must exist
        if o.properties.get("interactionId") not in interactions:
            problems.append(f"Seats/{o.name} points to an unknown interaction")
    return problems


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--force", action="store_true", help=f"overwrite a hand-edited {MAP_ID}.tmx")
    ap.add_argument("--no-preview", action="store_true", help="skip docs/images/apartment-preview.png")
    args = ap.parse_args()
    check_hand_edits(args.force)

    interior, tm = build_interior()
    problems = validate(tm)
    if problems:
        sys.exit("Map validation failed:\n  " + "\n  ".join(problems))

    ts = interior.ts
    ts.save_png(TILESET_PNG)
    ts.write_tsx(TILESET_TSX, "../../../public/assets/games/tilesets/interior-tiles.png")
    tm.write_tmx(MAP_TMX, "../tilesets/interior-tiles.tsx", f"../../../public/assets/games/tilemaps/{MAP_ID}.json")
    tm.write_json(MAP_JSON, ts, "../tilesets/interior-tiles.png")
    apartment_fx.build_fx(FX_DIR)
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
