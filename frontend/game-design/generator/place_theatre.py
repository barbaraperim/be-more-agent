#!/usr/bin/env python3
"""Puts the Théâtre des Vampires in the bosque of the overworld (docs/theatre.md).

The overworld map is edited by hand now (Tiled is the source of truth, docs/overworld.md), so
this patches it in place instead of regenerating it. It patches both `overworld.tmx` and its
exported `overworld.json`:

- it clears the trees on the site;
- it makes the building's footprint solid;
- it paves the little square in front of the door;
- it adds the objects: the place's zone, the door, the arrival spawn and the discovery zone.

The façade itself is a sprite drawn by the overworld scene (`sprites/theatre/facade.png`,
`theatre_fx.facade()`), at `THEATRE_SITE` in `theatre/content.ts`, which must match `SITE` here
(theatre/map.test.ts checks it).

Running it again changes nothing.

    python3 frontend/game-design/generator/place_theatre.py
"""

from __future__ import annotations

import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
FRONTEND = HERE.parent.parent
MAP_TMX = FRONTEND / "game-design" / "tiled" / "maps" / "overworld.tmx"
MAP_JSON = FRONTEND / "public" / "assets" / "games" / "tilemaps" / "overworld.json"
T = 16
W = 160

# The building: 9 × 7 tiles inside the loop of the dirt trail, door in the middle of its front.
SITE = {"x": 26, "y": 224, "w": 9, "h": 7}
DOOR_X = SITE["x"] + SITE["w"] // 2
FRONT_Y = SITE["y"] + SITE["h"]  # the first row in front of the façade
# The little square in front of the door (light paving, as in front of the Galleria).
SQUARE = {"x": DOOR_X - 2, "y": FRONT_Y, "w": 5, "h": 2}
# The trees cleared around it: one tile of grass around the building and the square. Trunks
# up to two rows below are cleared too, so no crown hangs over the square.
CLEAR = {"x": SITE["x"] - 1, "y": SITE["y"] - 2, "w": SITE["w"] + 2, "h": SITE["h"] + 2 + SQUARE["h"]}
PAVING = {"tl": 1571, "t": 1572, "tr": 1573, "l": 1574, "m": 1575, "r": 1577, "bl": 1578, "b": 1579, "br": 1580}

LOCATION_ID = "theatre_vampires"
NAME = "Théâtre des Vampires"
DOOR_ID = "theatre_vampires_door"


def objects() -> dict[str, dict]:
    """The new objects, by layer, in pixels (Tiled's format)."""
    px = lambda tiles: tiles * T  # noqa: E731
    return {
        "Locations": {
            "name": "Theatre",
            "type": "location",
            "x": px(CLEAR["x"]),
            "y": px(CLEAR["y"]),
            "width": px(CLEAR["w"]),
            "height": px(CLEAR["h"]),
            "properties": {"locationId": LOCATION_ID, "displayName": NAME, "subtitle": "Bosque"},
        },
        "Interactive": {
            "name": DOOR_ID,
            "type": "interactable",
            "x": px(DOOR_X - 1),
            "y": px(FRONT_Y - 1),
            "width": px(3),
            "height": px(2),
            "properties": {
                "interactionId": DOOR_ID,
                "locationId": LOCATION_ID,
                "displayName": NAME,
                "landmark": True,
                # The scene answers it (OverworldScene: the ticket); this is only the fallback.
                "dialogue": "As portas estão trancadas.",
            },
        },
        "Spawns": {
            "name": LOCATION_ID,
            "type": "spawn",
            "x": float(px(DOOR_X) + T // 2),
            "y": float(px(FRONT_Y + 1) + T // 2),
            "point": True,
            "properties": {"locationId": LOCATION_ID, "facing": "up"},
        },
        "Discovery": {
            "name": "discover_theatre_vampires",
            "type": "discovery",
            "x": px(SQUARE["x"]),
            "y": px(SQUARE["y"]),
            "width": px(SQUARE["w"]),
            "height": px(SQUARE["h"]),
            "properties": {"locationId": LOCATION_ID},
        },
    }


def edit_layers(get, put) -> None:
    """Clears the site, paves the square, makes the building solid. `get(layer, x, y)`."""
    trunks = []
    for y in range(CLEAR["y"], CLEAR["y"] + CLEAR["h"] + 2):
        for x in range(CLEAR["x"], CLEAR["x"] + CLEAR["w"]):
            if get("Vegetation", x, y):
                trunks.append((x, y))
    # A tree is up to two tiles wide: take its other half too, even outside the area.
    for x, y in list(trunks):
        for side in (x - 1, x + 1):
            if (side, y) not in trunks and get("Vegetation", side, y):
                trunks.append((side, y))
    for x, y in trunks:
        put("Vegetation", x, y, 0)
        put("Collisions", x, y, 0)
        for up in (1, 2):
            if not get("Vegetation", x, y - up):
                put("AbovePlayer", x, y - up, 0)
    for y in range(CLEAR["y"], CLEAR["y"] + CLEAR["h"]):
        for x in range(CLEAR["x"], CLEAR["x"] + CLEAR["w"]):
            put("Decorations", x, y, 0)
    s = SQUARE
    for y in range(s["y"], s["y"] + s["h"]):
        for x in range(s["x"], s["x"] + s["w"]):
            row = "t" if y == s["y"] else "b" if y == s["y"] + s["h"] - 1 else ""
            col = "l" if x == s["x"] else "r" if x == s["x"] + s["w"] - 1 else ""
            put("Terrain", x, y, PAVING[(row + col) or ("m" if not row else row)])
    solid = 189
    for y in range(SITE["y"], SITE["y"] + SITE["h"]):
        for x in range(SITE["x"], SITE["x"] + SITE["w"]):
            put("Collisions", x, y, solid)
            put("AbovePlayer", x, y, 0)


# --- the JSON -------------------------------------------------------------------------------


def patch_json() -> bool:
    text = MAP_JSON.read_text()
    m = json.loads(text)
    layers = {l["name"]: l for l in m["layers"]}
    if any(o["name"] == DOOR_ID for o in layers["Interactive"]["objects"]):
        return False

    def get(name: str, x: int, y: int) -> int:
        return layers[name]["data"][y * W + x]

    def put(name: str, x: int, y: int, gid: int) -> None:
        layers[name]["data"][y * W + x] = gid

    edit_layers(get, put)
    for layer, o in objects().items():
        obj = {"id": m["nextobjectid"], "name": o["name"], "type": o["type"], "x": o["x"], "y": o["y"]}
        obj.update({"width": o.get("width", 0), "height": o.get("height", 0), "rotation": 0, "visible": True})
        if o.get("point"):
            obj["point"] = True
        obj["properties"] = [
            {"name": k, "type": "bool" if isinstance(v, bool) else "string", "value": v}
            for k, v in o["properties"].items()
        ]
        layers[layer]["objects"].append(obj)
        o["id"] = m["nextobjectid"]
        m["nextobjectid"] += 1
    out = json.dumps(m, separators=(",", ":"), ensure_ascii=False)
    MAP_JSON.write_text(out + ("\n" if text.endswith("\n") else ""))
    return True


# --- the TMX --------------------------------------------------------------------------------


def _xml(v: str) -> str:
    return v.replace("&", "&amp;").replace('"', "&quot;").replace("<", "&lt;").replace(">", "&gt;")


LAYER = r'<layer id="\d+" name="([^"]+)"[^>]*>(?:(?!</layer>).)*?<data encoding="csv">\n(.*?)</data>'


def patch_tmx() -> bool:
    text = MAP_TMX.read_text()
    if f'name="{DOOR_ID}"' in text:
        return False
    grids: dict[str, list[int]] = {}
    for name, body in re.findall(LAYER, text, re.S):
        grids[name] = [int(v) for v in body.replace("\n", "").split(",") if v.strip()]

    def get(name: str, x: int, y: int) -> int:
        return grids[name][y * W + x]

    def put(name: str, x: int, y: int, gid: int) -> None:
        grids[name][y * W + x] = gid

    edit_layers(get, put)

    def csv(name: str) -> str:
        g = grids[name]
        rows = [",".join(str(v) for v in g[r * W : (r + 1) * W]) for r in range(len(g) // W)]
        return ",\n".join(rows) + "\n"

    for name in grids:
        text = re.sub(
            rf'(<layer id="\d+" name="{re.escape(name)}"[^>]*>(?:(?!</layer>).)*?<data encoding="csv">\n)(.*?)(</data>)',
            lambda mt: mt.group(1) + csv(name) + mt.group(3),
            text,
            count=1,
            flags=re.S,
        )
    next_id = int(re.search(r'nextobjectid="(\d+)"', text).group(1))
    for layer, o in objects().items():
        size = "" if o.get("point") else f' width="{o["width"]}" height="{o["height"]}"'
        x, y = o["x"], o["y"]
        lines = [f'  <object id="{next_id}" name="{o["name"]}" type="{o["type"]}" x="{x:g}" y="{y:g}"{size}>', "   <properties>"]
        for k, v in o["properties"].items():
            if isinstance(v, bool):
                lines.append(f'    <property name="{k}" type="bool" value="{str(v).lower()}"/>')
            else:
                lines.append(f'    <property name="{k}" value="{_xml(v)}"/>')
        lines.append("   </properties>")
        if o.get("point"):
            lines.append("   <point/>")
        lines.append("  </object>")
        text = re.sub(
            rf'(<objectgroup id="\d+" name="{layer}">.*?)(\n </objectgroup>)',
            lambda mt: mt.group(1) + "\n" + "\n".join(lines) + mt.group(2),
            text,
            count=1,
            flags=re.S,
        )
        next_id += 1
    text = re.sub(r'nextobjectid="\d+"', f'nextobjectid="{next_id}"', text, count=1)
    MAP_TMX.write_text(text)
    return True


def main() -> None:
    changed = [p.name for p, done in ((MAP_JSON, patch_json()), (MAP_TMX, patch_tmx())) if done]
    print("patched: " + ", ".join(changed) if changed else "already there: nothing to do")


if __name__ == "__main__":
    main()
