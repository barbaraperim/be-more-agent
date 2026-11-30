#!/usr/bin/env python3
"""Generate the world map ("Mapa de Aventuras") assets from the exported overworld.

Usage (from the repo root):

    python3 frontend/game-design/generator/build_worldmap.py

Reads `public/assets/games/tilemaps/overworld.json` (so hand edits made in Tiled are picked up)
and writes into `public/assets/games/worldmap/`:

- minimap.png      the whole town at 1/8 scale (2 px per tile), in a soft parchment palette
- landmarks.png    64x48 frames: row 1 colour illustrations, row 2 ink sketches (same order
                   as worldmap_art.LANDMARK_IDS)
- ui.png           16x16 frames (worldmap_art.UI_FRAMES)
- compass.png      32x32
- ../audio/discovery/*.wav   original discovery jingles (worldmap_sounds.SOUNDS)

Safe to re-run any time: it never touches the Tiled maps.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import worldmap_art as A  # noqa: E402
import worldmap_sounds  # noqa: E402

FRONTEND = HERE.parent.parent
REPO = FRONTEND.parent
PUBLIC = FRONTEND / "public" / "assets" / "games"
MAP_JSON = PUBLIC / "tilemaps" / "overworld.json"
OUT = PUBLIC / "worldmap"
AUDIO = PUBLIC / "audio" / "discovery"
PREVIEW = REPO / "docs" / "images" / "worldmap-preview.png"

SCALE = 2  # minimap pixels per tile
DRAWN_LAYERS = ["Ground", "Terrain", "Roads", "Vegetation", "Buildings", "Decorations", "AbovePlayer"]


def render_minimap() -> Image.Image:
    data = json.loads(MAP_JSON.read_text())
    tile = data["tilewidth"]
    ts = data["tilesets"][0]
    first = ts["firstgid"]
    cols = ts["columns"]
    margin, spacing = ts.get("margin", 0), ts.get("spacing", 0)
    sheet = Image.open((MAP_JSON.parent / ts["image"]).resolve()).convert("RGBA")
    layers = [l for l in data["layers"] if l["name"] in DRAWN_LAYERS and l.get("data")]
    w, h = data["width"], data["height"]
    tiles: dict[int, Image.Image] = {}

    def tile_img(gid: int) -> Image.Image:
        gid &= 0x1FFFFFFF
        if gid not in tiles:
            i = gid - first
            x0 = margin + (i % cols) * (tile + spacing)
            y0 = margin + (i // cols) * (tile + spacing)
            tiles[gid] = sheet.crop((x0, y0, x0 + tile, y0 + tile))
        return tiles[gid]

    cache: dict[tuple[int, ...], Image.Image] = {}
    out = Image.new("RGBA", (w * SCALE, h * SCALE), A.PARCH)
    for y in range(h):
        for x in range(w):
            key = tuple(l["data"][y * w + x] for l in layers)
            small = cache.get(key)
            if small is None:
                stack = Image.new("RGBA", (tile, tile), A.PARCH)
                for gid in key:
                    if gid:
                        stack.alpha_composite(tile_img(gid))
                small = stack.resize((SCALE, SCALE), Image.BOX)
                px = small.load()
                for yy in range(SCALE):
                    for xx in range(SCALE):
                        px[xx, yy] = A.tint_sepia(px[xx, yy], 0.22)
                cache[key] = small
            out.paste(small, (x * SCALE, y * SCALE))
    return out


def sheet(frames: list[A.Canvas], cols: int) -> Image.Image:
    fw, fh = frames[0].w, frames[0].h
    rows = (len(frames) + cols - 1) // cols
    img = Image.new("RGBA", (cols * fw, rows * fh), (0, 0, 0, 0))
    for i, cv in enumerate(frames):
        img.alpha_composite(cv.im, ((i % cols) * fw, (i // cols) * fh))
    return img


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    minimap = render_minimap()
    minimap.save(OUT / "minimap.png", optimize=True)

    colour = [A.landmark(i) for i in A.LANDMARK_IDS]
    sketch = [A.outline(c) for c in colour]
    sheet(colour + sketch, len(A.LANDMARK_IDS)).save(OUT / "landmarks.png", optimize=True)
    sheet(A.ui_frames(), 8).save(OUT / "ui.png", optimize=True)
    A.compass().im.save(OUT / "compass.png", optimize=True)
    sounds = worldmap_sounds.build_sounds(AUDIO)

    # Docs preview: the landmarks (colour + sketch) at 3x, then the UI sheet.
    lm = sheet(colour + sketch, len(A.LANDMARK_IDS))
    ui = sheet(A.ui_frames(), 9)
    prev = Image.new("RGBA", (max(lm.width, ui.width + 40), lm.height + ui.height + 8), A.PARCH)
    prev.alpha_composite(lm, (0, 0))
    prev.alpha_composite(ui, (0, lm.height + 8))
    prev.alpha_composite(A.compass().im, (ui.width + 6, lm.height + 8))
    PREVIEW.parent.mkdir(parents=True, exist_ok=True)
    prev.resize((prev.width * 3, prev.height * 3), Image.NEAREST).convert("RGB").save(PREVIEW, optimize=True)

    print(f"minimap: {minimap.width}x{minimap.height}")
    print(f"landmarks: {len(colour)}  ui frames: {len(A.UI_FRAMES)}  sounds: {len(sounds)}")
    total = sum(p.stat().st_size for p in sounds) // 1024
    print(f"audio: {total} KB")


if __name__ == "__main__":
    main()
