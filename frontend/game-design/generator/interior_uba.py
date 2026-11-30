"""UBA Taverna (`uba_taverna`): tiles, furniture and the Tiled map.

A pixel-art reimagining of the real Ubaiano bar near UNESP Bauru, from the owner's reference
photos: a low clay roof on red columns over an open veranda with grey-and-white patterned
ceramic, a white-and-red service building with two counters and half-open red metal
shutters, a pool table in front of a white wall with purple lettering, and an uneven concrete
courtyard with plastic chairs and big trees. It is an adaptation, not a floor plan.

Unlike the apartments it mixes covered, enclosed and open-air areas in one scene:

    north   service building (counters, fridges, shelves, bartender)
    west    pool table
    centre  covered veranda (tables, students, the portable speaker)
    east    social area (more tables, a quieter one for Luís and Babi)
    south   courtyard (concrete, trees, yellow chairs) and the street (exit)

Layers: Ground, Pattern (the ceramic), Walls, Furniture, Vegetation, Decorations, Overhead
(tree canopies, beams, lamps), Roof (faded out while Luís is under it) and Collisions; object
layers for areas, interactions, transitions, spawns, NPCs and their routes, seats, Babi's
spots, roof zones and light sources (lights are drawn at runtime, see uba_fx.LIGHTS).

Every sprite is original pixel art. The patrons are fictional (uba_cast.py).
"""

from __future__ import annotations

import random

import sprites as S
import tiles as TL
from interior import Interior, outlined_rect, shadow
from pixel import Canvas, Color, rgb, shade
from sprites import OUT, Sprite, ui_text, ui_text_width
from tiled_io import TILE, TiledObject, TileMap

MAP_ID = "uba_taverna"
LOCATION_ID = "bar_uba"
T = TILE
W, H = 46, 34

TILE_LAYERS = ["Ground", "Pattern", "Walls", "Furniture", "Vegetation", "Decorations", "Overhead", "Roof", "Collisions"]
OBJECT_LAYERS = [
    "Areas",
    "Interactive",
    "Entrances",
    "Transitions",
    "Spawns",
    "NPCs",
    "NpcRoutes",
    "Seats",
    "NpcSpots",
    "RoofZones",
    "Lighting",
]

# --- palette: red, cream, terracotta, dark green, warm amber ---------------------------
P = {
    "grass": rgb("4f8a45"),
    "grass_d": rgb("3f7238"),
    "grass_l": rgb("66a055"),
    "cer": rgb("8f8b82"),  # veranda ceramic: grey with a white curvy pattern
    "cer_d": rgb("77736b"),
    "cer_w": rgb("d2cdbf"),
    "svc": rgb("e6e0d2"),
    "svc_d": rgb("cbc3b0"),
    "wall": rgb("f1ece0"),
    "wall_d": rgb("dcd4c2"),
    "wall_stain": rgb("d6cbb2"),
    "red": rgb("c23a2e"),
    "red_d": rgb("962c23"),
    "red_l": rgb("d9574a"),
    "cap": rgb("7a3a2c"),
    "cap_l": rgb("9a4c3a"),
    "cap_d": rgb("5a2a20"),
    "roof": rgb("a54b35"),
    "roof_d": rgb("843a2a"),
    "roof_l": rgb("bd5f45"),
    "beam": rgb("b8332b"),
    "beam_d": rgb("8c2620"),
    "beam_l": rgb("d4483c"),
    "wood": rgb("6a4632"),
    "wood_d": rgb("4c3224"),
    "wood_l": rgb("8a5e42"),
    "felt": rgb("267e60"),
    "felt_l": rgb("2f946f"),
    "felt_d": rgb("1c624a"),
    "base": rgb("3a3f3e"),
    "purple": rgb("6a3f9a"),
    "amber": rgb("f6c065"),
    "amber_l": rgb("ffe3a5"),
    "glass": rgb("bfe3ee"),
    "steel": rgb("c9d0d6"),
    "steel_d": rgb("98a2ab"),
    "yellow": rgb("e8b33a"),
    "yellow_d": rgb("c48f22"),
    "chair_red": rgb("c9473a"),
    "black": rgb("34383a"),
    "table": rgb("c2b8a0"),
    "table_d": rgb("8f8672"),
    "cream": rgb("f6eedb"),
    "orange": rgb("e8833a"),
    "teal": rgb("3f8f8a"),
}

# --- the plan --------------------------------------------------------------------------
#   g night grass   c courtyard concrete   d dirt path   w sidewalk   a street
#   p veranda ceramic   s service floor (behind the counters)
#   C wall top      U wall face (white)    L wall face (white over red skirting)
#   F front wall (white over red, the service building's facade under the veranda)
SOLID = set("CULF")
FLOORS = set("gcdwaps")

COLUMNS = [(1, 11), (1, 16), (10, 16), (19, 16), (28, 16), (36, 16), (36, 11)]
ROOF_RECT = (1, 0, 36, 16)  # x0, y0, x1, y1 (inclusive) in tiles
WINDOWS = [(14, 20), (23, 31)]  # service windows (x0, x1) on the facade row y=6


def make_plan() -> list[str]:
    grid = [["g"] * W for _ in range(H)]

    def fill(ch: str, x0: int, y0: int, x1: int, y1: int) -> None:
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                grid[y][x] = ch

    # courtyard: uneven concrete with a wobbly edge (poured in several sessions)
    rng = random.Random(7)
    for y in range(17, 30):
        for x in range(1, 45):
            edge = min(x - 1, 44 - x, y - 17 + 3)
            if edge > 1 or rng.random() < 0.7:
                grid[y][x] = "c"
    fill("c", 37, 4, 44, 16)  # east social area
    for x in range(37, 45):  # a ragged top edge there
        if rng.random() < 0.4:
            grid[4][x] = "g"
    fill("d", 0, 22, 3, 23)  # dirt path to the west street
    fill("w", 0, 30, W - 1, 30)
    fill("a", 0, 31, W - 1, H - 1)
    # the covered part
    fill("p", 2, 4, 11, 16)  # pool corner
    fill("p", 2, 7, 36, 16)  # veranda
    fill("s", 13, 4, 33, 6)  # behind the counters
    # building walls
    fill("C", 1, 1, 34, 1)
    fill("C", 1, 2, 1, 6)
    fill("C", 12, 2, 12, 5)
    fill("C", 34, 2, 34, 5)
    fill("U", 2, 2, 11, 2)
    fill("L", 2, 3, 11, 3)
    fill("U", 13, 2, 33, 2)
    fill("L", 13, 3, 33, 3)
    for x in (12, 13, 21, 22, 32, 33, 34):
        grid[6][x] = "F"
    return ["".join(row) for row in grid]


PLAN = make_plan()


def _rng(*key: object) -> random.Random:
    return random.Random("/".join(map(str, key)))


# --- floors -------------------------------------------------------------------------
def night_grass(x: int, y: int) -> Canvas:
    cv = Canvas(T, T, P["grass"])
    rng = _rng("grass", x % 5, y % 3)
    cv.speckle(rng, 0, 0, T, T, [P["grass_d"]], 8)
    cv.speckle(rng, 0, 0, T, T, [P["grass_l"]], 3)
    return cv


def ceramic(x: int, y: int) -> Canvas:
    """Grey cement tiles with a white curvy lens pattern (from the Ubaiano's floor)."""
    cv = Canvas(T, T, P["cer"])
    for yy in range(T):
        for xx in range(T):
            # two arcs make a lens per 16 px cell, alternating direction per tile
            u, v = (xx - 7.5) / 8, (yy - 7.5) / 8
            if (x + y) % 2:
                u, v = v, u
            arc1 = abs((u - 0.0) ** 2 + (v + 0.75) ** 2 - 1.15)
            arc2 = abs((u - 0.0) ** 2 + (v - 0.75) ** 2 - 1.15)
            if (arc1 < 0.14 and v > -0.1) or (arc2 < 0.14 and v < 0.1):
                cv.px(xx, yy, P["cer_w"])
    cv.hline(0, 0, T, P["cer_d"])
    cv.vline(0, 0, T, P["cer_d"])
    rng = _rng("cer", x, y)
    if rng.random() < 0.25:  # a chipped corner or a stain: years of nights out
        cv.rect(rng.randrange(2, 13), rng.randrange(2, 13), 2, 1, P["cer_d"])
    return cv


def service_floor(x: int, y: int) -> Canvas:
    cv = Canvas(T, T, P["svc"])
    cv.hline(0, 7, T, P["svc_d"])
    cv.hline(0, 15, T, P["svc_d"])
    cv.vline(7 if y % 2 else 15, 0, T, P["svc_d"])
    return cv


def wall_top(x: int, y: int, plan: list[str]) -> Canvas:
    cv = Canvas(T, T, P["cap"])
    for side, (dx, dy) in (("l", (-1, 0)), ("r", (1, 0)), ("u", (0, -1)), ("d", (0, 1))):
        n = plan[y + dy][x + dx] if 0 <= y + dy < H and 0 <= x + dx < W else "g"
        if n in SOLID:
            continue
        if side == "l":
            cv.vline(0, 0, T, P["cap_l"])
        elif side == "r":
            cv.vline(T - 1, 0, T, P["cap_d"])
        elif side == "u":
            cv.hline(0, 0, T, P["cap_l"])
        else:
            cv.hline(0, T - 1, T, P["cap_d"])
    cv.speckle(_rng("cap", x, y), 1, 1, T - 2, T - 2, [P["cap_d"]], 4)
    return cv


def wall_face(kind: str, x: int) -> Canvas:
    """White plaster; the lower part is painted red (as on the real bar's walls)."""
    cv = Canvas(T, T, P["wall"])
    rng = _rng("wall", kind, x)
    cv.speckle(rng, 0, 0, T, T, [P["wall_stain"]], 5)
    if kind == "U":
        cv.hline(0, 0, T, P["wall_d"])
    if kind == "L":
        cv.rect(0, 9, T, 7, P["red"])
        cv.hline(0, 9, T, P["red_d"])
        cv.hline(0, T - 1, T, P["red_d"])
    if kind == "F":
        cv.hline(0, 0, T, P["wall_d"])
        cv.rect(0, 7, T, 9, P["red"])
        cv.hline(0, 7, T, P["red_d"])
        cv.hline(0, T - 1, T, P["red_d"])
    return cv


# --- furniture ----------------------------------------------------------------------
def pool_table() -> Sprite:
    """Green felt, dark grey base, pockets, a few balls and a cue lying across. 4x2."""
    cv = Canvas(64, 32)
    shadow(cv, 2, 26, 60, 6)
    outlined_rect(cv, 1, 2, 62, 26, P["base"])
    cv.rect(3, 4, 58, 18, P["wood_d"])  # cushions
    cv.rect(5, 6, 54, 14, P["felt"])
    cv.hline(5, 6, 54, P["felt_l"])
    cv.rect(2, 23, 60, 4, P["black"])
    for px_, py_ in ((4, 5), (31, 4), (58, 5), (4, 19), (31, 20), (58, 19)):
        cv.rect(px_, py_, 3, 3, rgb("111111"))
    cv.rect(46, 24, 10, 3, rgb("f0d45a"))  # a sticker on the base
    for bx, by, col in ((16, 12, rgb("ffffff")), (38, 10, rgb("d7b83e")), (43, 14, rgb("b34239")), (35, 15, rgb("2a2a2a"))):
        cv.rect(bx, by, 2, 2, col)
        cv.px(bx, by, shade(col, 1.25))
    cv.line(8, 18, 30, 9, rgb("c8a473"))
    cv.line(8, 19, 30, 10, rgb("8a6a42"))
    return Sprite(cv, collide=["####", "####"], layer="Furniture")


def cue_rack() -> Sprite:
    cv = Canvas(16, 32)
    outlined_rect(cv, 3, 2, 10, 4, P["wood"])
    for i, col in enumerate((rgb("c8a473"), rgb("a0784a"), rgb("d8b483"))):
        cv.vline(5 + i * 3, 3, 26, col)
        cv.px(5 + i * 3, 2, rgb("2a5a8a"))
    cv.ellipse(1, 20, 14, 10, rgb("8a8578"))  # an old tabletop leaning on the wall
    cv.ellipse(3, 21, 10, 8, rgb("a59f90"))
    return Sprite(cv, collide=[".", "#"], layer="Decorations")


def lettering(text: str, color: Color, width_tiles: int) -> Sprite:
    """Painted letters on the white wall (the 'UBAIANO' of the pool corner)."""
    cv = Canvas(width_tiles * T, T)
    tw = ui_text_width(text, 1)
    x0 = (cv.w - tw) // 2
    for dx, dy in ((1, 1),):
        ui_text(cv, x0 + dx, 6 + dy, text, shade(color, 0.7))
    ui_text(cv, x0, 6, text, color)
    return Sprite(cv, collide=["." * width_tiles], layer="Decorations")


def counter(width: int, kind: str) -> Sprite:
    """A service counter in a window of the facade, with the red metal shutter half rolled
    down above it. `kind`: 'food' (glass display with salgados) or 'drinks'."""
    cv = Canvas(width * T, T)
    rng = _rng("counter", kind)
    w = cv.w
    # shutter: corrugated red, rolled down to about a third of the window
    for yy in range(0, 5):
        cv.hline(0, yy, w, P["red"] if yy % 2 else P["red_d"])
    cv.hline(0, 5, w, OUT)
    # counter top (warm orange-brown) and its red front
    cv.rect(0, 6, w, 4, rgb("b5562c"))
    cv.hline(0, 6, w, rgb("d17a45"))
    cv.rect(0, 10, w, 6, P["red"])
    cv.hline(0, 10, w, P["red_d"])
    cv.hline(0, T - 1, w, P["red_d"])
    if kind == "food":
        outlined_rect(cv, 6, 4, 50, 7, P["steel_d"])
        cv.rect(7, 5, 48, 5, P["glass"])
        for k in range(8):  # coxinhas, pastéis, pão de queijo
            col = rng.choice([rgb("e0a050"), rgb("c8823a"), rgb("f0d080"), rgb("d9b060")])
            cv.ellipse(9 + k * 6, 6, 4, 3, col)
        cv.rect(70, 5, 6, 4, rgb("f2efe6"))  # napkin holder
        cv.rect(84, 4, 3, 6, rgb("d9443a"))  # ketchup
        cv.rect(88, 4, 3, 6, rgb("e8c33a"))  # mustard
    else:
        for k in range(10):
            bx = 6 + k * 13 + rng.randrange(0, 4)
            col = rng.choice([rgb("a0521e"), rgb("2e7a3c"), rgb("a0521e"), rgb("4fa3d9")])
            cv.rect(bx, 2, 3, 7, OUT)
            cv.rect(bx + 1, 3, 1, 5, col)
        for gx in range(20, w - 10, 26):
            cv.rect(gx, 6, 3, 3, rgb("f6e7a0"))
            cv.px(gx, 6, rgb("ffffff"))
    return Sprite(cv, collide=["#" * width], layer="Furniture")


def wall_shelf(kind: str) -> Sprite:
    """Shelf on the back wall of the service area: bottles or snacks. 3x2 (on the wall)."""
    cv = Canvas(48, 32)
    rng = _rng("shelf", kind)
    for sy in (8, 20):
        cv.rect(1, sy + 6, 46, 2, P["wood"])
        cv.hline(1, sy + 6, 46, P["wood_l"])
        for k in range(11):
            x = 3 + k * 4
            if kind == "bottles":
                col = rng.choice([rgb("2e7a3c"), rgb("a0521e"), rgb("e8b33a"), rgb("d9443a"), rgb("4fa3d9"), rgb("f2efe6")])
                cv.rect(x, sy, 3, 6, OUT)
                cv.rect(x + 1, sy + 1, 1, 5, col)
                cv.px(x + 1, sy - 1, OUT)
            else:
                col = rng.choice([rgb("d9443a"), rgb("e8b33a"), rgb("4fa3d9"), rgb("3fa36a"), rgb("e86aa0")])
                cv.rect(x, sy + 1, 4, 5, col)
                cv.hline(x, sy + 1, 4, shade(col, 1.3))
    return Sprite(cv, collide=["...", "..."], layer="Decorations")


def fridge(seed: int) -> Sprite:
    """Glass-door drinks fridge, glowing a little. 1x2 (top drawn over the wall)."""
    cv = Canvas(16, 32)
    rng = _rng("fridge", seed)
    outlined_rect(cv, 1, 1, 14, 30, P["red"], P["red_l"])
    cv.rect(3, 4, 10, 22, rgb("dff2f6"))
    for sy in range(6, 26, 5):
        cv.hline(3, sy + 4, 10, P["steel_d"])
        for k in range(3):
            col = rng.choice([rgb("a0521e"), rgb("2e7a3c"), rgb("d9443a"), rgb("f2c14e")])
            cv.rect(4 + k * 3, sy, 2, 4, col)
    cv.rect(3, 2, 10, 1, rgb("f2efe6"))  # brand strip (no real brand)
    cv.vline(12, 6, 10, P["steel"])  # handle
    return Sprite(cv, above=1, collide=[".", "#"], layer="Furniture")


def menu_board() -> Sprite:
    """Handwritten chalkboard on the wall (fictional prices left blank on purpose)."""
    cv = Canvas(32, 16)
    outlined_rect(cv, 1, 1, 30, 14, rgb("2e3a33"))
    ui_text(cv, 4, 3, "MENU", rgb("f2efe6"))
    for i, w in enumerate((18, 14, 20)):  # chalk lines (no prices: no economy yet)
        cv.hline(4, 9 + i * 2, w, rgb("b9c4bd"))
        cv.px(25, 9 + i * 2, rgb("f2c14e"))
    return Sprite(cv, collide=[".."], layer="Decorations")


POSTER_ART = {
    "festa": (rgb("e86aa0"), rgb("f6d44c")),
    "cultural": (rgb("4fa3d9"), rgb("f2efe6")),
    "assembleia": (rgb("d9443a"), rgb("f2efe6")),
    "banda": (rgb("2b2b33"), rgb("b8e04a")),
    "gato": (rgb("f2efe6"), rgb("2b2b33")),
    "guerreiro": (rgb("e8c88a"), rgb("8a3a1a")),
}


def poster(kind: str) -> Sprite:
    """A small paper poster taped to the wall (contents are in uba/content.ts)."""
    paper, ink = POSTER_ART[kind]
    cv = Canvas(16, 16)
    rng = _rng("poster", kind)
    tilt = rng.choice((0, 1))
    outlined_rect(cv, 2, 2 + tilt, 12, 12, paper)
    if kind == "gato":
        cv.rect(5, 5 + tilt, 6, 4, rgb("2b2b33"))  # a little black cat
        cv.px(5, 4 + tilt, rgb("2b2b33"))
        cv.px(10, 4 + tilt, rgb("2b2b33"))
        cv.hline(4, 11 + tilt, 8, ink)
    elif kind == "guerreiro":
        cv.rect(7, 4 + tilt, 2, 7, ink)  # a sword
        cv.hline(5, 9 + tilt, 6, ink)
        cv.hline(4, 12 + tilt, 8, ink)
    else:
        for k in range(3):
            cv.hline(4, 5 + tilt + k * 3, 8 - (k % 2) * 3, ink)
        cv.px(11, 11 + tilt, ink)
    cv.px(3, 3 + tilt, rgb("cfd6df"))  # tape
    cv.px(12, 3 + tilt, rgb("cfd6df"))
    return Sprite(cv, collide=["."], layer="Decorations")


def round_table(seed: int) -> Sprite:
    """Round grey table with bottles and glasses (the chairs are separate). 2x2."""
    cv = Canvas(32, 32)
    rng = _rng("rtable", seed)
    shadow(cv, 4, 22, 24, 7)
    cv.ellipse(3, 4, 26, 22, OUT)
    cv.ellipse(4, 5, 24, 20, P["table_d"])
    cv.ellipse(4, 5, 24, 18, P["table"])
    cv.ellipse(8, 8, 8, 4, shade(P["table"], 1.08))
    amber, green = rgb("a0521e"), rgb("2e7a3c")
    for i in range(rng.randrange(1, 4)):
        bx = 9 + i * 5 + rng.randrange(0, 2)
        cv.rect(bx, 7, 3, 8, OUT)
        cv.rect(bx + 1, 8, 1, 6, rng.choice((amber, amber, green)))
    for gx, gy in ((21, 13), (12, 17)):
        cv.rect(gx, gy, 3, 4, rgb("f6e7a0"))
        cv.px(gx, gy, rgb("ffffff"))
    return Sprite(cv, collide=["##", "##"], layer="Furniture")


def square_table(color: Color, seed: int) -> Sprite:
    """Square plastic boteco table (courtyard). 2x2."""
    cv = Canvas(32, 32)
    rng = _rng("stable", seed)
    shadow(cv, 2, 24, 28, 7)
    outlined_rect(cv, 3, 5, 26, 20, color, shade(color, 1.2))
    cv.rect(4, 21, 24, 3, shade(color, 0.75))
    cv.vline(5, 25, 4, OUT)
    cv.vline(26, 25, 4, OUT)
    for i in range(rng.randrange(1, 3)):
        bx = 9 + i * 7
        cv.rect(bx, 6, 3, 9, OUT)
        cv.rect(bx + 1, 7, 1, 7, rgb("a0521e"))
    cv.rect(20, 13, 3, 4, rgb("f6e7a0"))
    return Sprite(cv, collide=["##", "##"], layer="Furniture")


def chair(color: Color, facing: str) -> Sprite:
    """Plastic chair; `facing` is where someone sitting on it looks."""
    cv = Canvas(16, 16)
    shadow(cv, 3, 11, 10, 4)
    cv.rect(3, 4, 10, 10, OUT)
    cv.rect(4, 5, 8, 8, color)
    back = {"down": (3, 2, 10, 4), "up": (3, 12, 10, 3), "left": (11, 3, 3, 10), "right": (2, 3, 3, 10)}[facing]
    cv.rect(back[0], back[1], back[2], back[3], OUT)
    cv.rect(back[0] + 1, back[1] + 1, max(1, back[2] - 2), max(1, back[3] - 2), shade(color, 0.78))
    cv.px(5, 6, shade(color, 1.3))
    return Sprite(cv, collide=["#"], layer="Furniture")


def speaker_box() -> Sprite:
    """The portable party speaker on the floor (its LEDs are animated in game)."""
    cv = Canvas(16, 16)
    shadow(cv, 2, 12, 12, 4)
    outlined_rect(cv, 3, 1, 10, 14, rgb("1f2228"))
    cv.ellipse(4, 3, 8, 8, rgb("2c3038"))
    cv.ellipse(6, 5, 4, 4, rgb("111317"))
    cv.rect(5, 12, 6, 2, rgb("2c3038"))
    cv.hline(6, 0, 4, rgb("5d6475"))  # handle
    return Sprite(cv, collide=["#"], layer="Furniture")


def red_column() -> Sprite:
    """A red-painted column holding the roof. 1x2: the top meets the beams (overhead)."""
    cv = Canvas(16, 32)
    shadow(cv, 2, 27, 12, 4)
    cv.rect(5, 0, 6, 31, OUT)
    cv.rect(6, 0, 4, 30, P["beam"])
    cv.vline(9, 0, 30, P["beam_d"])
    cv.vline(6, 0, 30, P["beam_l"])
    cv.rect(4, 27, 8, 4, OUT)
    cv.rect(5, 27, 6, 3, P["beam_d"])
    return Sprite(cv, above=1, collide=[".", "#"], layer="Furniture")


def garden_bench() -> Sprite:
    cv = Canvas(32, 16)
    shadow(cv, 1, 11, 30, 5)
    outlined_rect(cv, 1, 3, 30, 9, P["wood"], P["wood_l"])
    cv.hline(2, 7, 28, P["wood_d"])
    for lx in (4, 26):
        cv.rect(lx, 12, 2, 3, OUT)
    return Sprite(cv, collide=["##"], layer="Furniture")


def bottle_crates() -> Sprite:
    cv = Canvas(16, 32)
    shadow(cv, 1, 27, 14, 4)
    for i, col in enumerate((P["red"], P["yellow"], P["red"])):
        y = 20 - i * 8
        outlined_rect(cv, 1, y, 14, 9, col)
        cv.hline(2, y + 3, 12, shade(col, 0.75))
        for bx in range(3, 13, 3):
            cv.px(bx, y + 1, rgb("a0521e"))
    return Sprite(cv, above=1, collide=[".", "#"], layer="Furniture")


def patron_silhouette(seed: int) -> Sprite:
    """Background patrons: two simple figures chatting at a table edge (not individual
    characters, just atmosphere; they never move). 2x2, drawn behind the table."""
    cv = Canvas(32, 32)
    rng = _rng("patrons", seed)
    tops = [rgb("6a3a52"), rgb("3a4f6a"), rgb("7a5a2a"), rgb("2f5a4a"), rgb("8a3a3a"), rgb("4a4a6a")]
    hairs = [rgb("2a1d17"), rgb("15110f"), rgb("6b4026"), rgb("8a6a42"), rgb("1c1418")]
    skins = [rgb("f1c9a5"), rgb("d9a273"), rgb("a8714a"), rgb("7a4b30")]
    for k, x in enumerate((3, 18)):
        top = rng.choice(tops)
        cv.rect(x, 16, 11, 12, OUT)
        cv.rect(x + 1, 17, 9, 10, top)
        cv.ellipse(x + 1, 5, 10, 11, OUT)
        cv.ellipse(x + 2, 6, 8, 9, rng.choice(skins))
        cv.rect(x + 2, 5, 8, 4, rng.choice(hairs))
        if k == 0:
            cv.rect(x + 9, 18, 3, 5, rgb("a0521e"))  # a raised bottle
    return Sprite(cv, collide=["..", "##"], layer="Decorations")


def street_lamp() -> Sprite:
    return S.lamp("modern")


# --- overhead: the exposed roof structure, lamps -----------------------------------------
def beam_tile(kind: str) -> Canvas:
    """Wooden roof beams seen from below (only visible while the roof is faded out)."""
    cv = Canvas(T, T)
    wood, dark = (106, 70, 50, 190), (76, 50, 36, 190)
    if kind in ("h", "x"):
        cv.rect(0, 6, T, 3, wood)
        cv.hline(0, 8, T, dark)
    if kind in ("v", "x"):
        cv.rect(6, 0, 3, T, wood)
        cv.vline(8, 0, T, dark)
    if kind == "x":  # a hanging bulb where beams cross
        cv.vline(7, 8, 3, OUT)
        cv.rect(6, 11, 3, 3, P["amber_l"])
        cv.px(7, 12, rgb("ffffff"))
    return cv


# --- the roof -----------------------------------------------------------------------
def roof_canvas() -> Canvas:
    """Low reddish-brown clay roof over the building and veranda, with the front beam, the
    warm bulbs under it and the 'UBA Taverna' sign. Faded out while Luís is underneath."""
    x0, y0, x1, y1 = ROOF_RECT
    w, h = (x1 - x0 + 1) * T, (y1 - y0 + 1) * T
    cv = Canvas(w, h)
    rng = _rng("roof")
    S.tiled_roof(cv, 0, 0, w, h - 10, P["roof"])
    ridge = 7 * T
    cv.hline(10, ridge, w - 20, P["roof_l"])
    cv.hline(10, ridge + 1, w - 20, P["roof_d"])
    for i in range(10):  # hips at both ends
        cv.line(i, ridge - i * 10, i, h - 10, shade(P["roof"], 0.88))
        cv.line(w - 1 - i, ridge - i * 10, w - 1 - i, h - 10, shade(P["roof"], 0.88))
    for _ in range(90):  # old tiles: moss, replaced ones, a few darker
        x, y = rng.randrange(4, w - 4), rng.randrange(4, h - 16)
        cv.rect(x, y, rng.randrange(2, 6), 2, rng.choice([P["roof_d"], rgb("6e6a3a"), P["roof_l"], rgb("7a3a2a")]))
    # the front beam (red, wooden) along the eave
    cv.rect(0, h - 12, w, 8, OUT)
    cv.rect(1, h - 11, w - 2, 6, P["beam"])
    cv.hline(1, h - 11, w - 2, P["beam_l"])
    cv.hline(1, h - 6, w - 2, P["beam_d"])
    for x in range(12, w - 8, 22):
        cv.vline(x, h - 5, 2, OUT)
        cv.rect(x - 1, h - 3, 3, 3, P["amber_l"])
    # the sign
    label = "UBA Taverna"
    lw = ui_text_width(label, 2)
    sx = 18 * T - x0 * T - lw // 2 - 8
    cv.rect(sx, h - 34, lw + 16, 26, OUT)
    cv.rect(sx + 1, h - 33, lw + 14, 24, rgb("3a2a22"))
    cv.hline(sx + 1, h - 33, lw + 14, rgb("5a4030"))
    ui_text(cv, sx + 9, h - 26, label, rgb("7a3a12"), 2)
    ui_text(cv, sx + 8, h - 27, label, rgb("f2c14e"), 2)
    return cv


# --- the map -----------------------------------------------------------------------
class TavernMap(Interior):
    floors = FLOORS
    tile_layers = TILE_LAYERS
    object_layers = OBJECT_LAYERS

    def floor_tile(self, ch: str, x: int, y: int) -> Canvas:
        if ch == "g":
            return night_grass(x, y)
        if ch in "cd":
            kind = "patio" if ch == "c" else "dirt"
            mask = 0
            for bit, dx, dy in TL.DIRS:
                n = self.ch(x + dx, y + dy)
                if n == ch or (ch == "c" and n in "pdw") or n == " ":
                    mask |= bit
            under = night_grass(x, y)
            under.paste(TL.blob(kind, TL.normalize(mask), (x * 7 + y * 13) % 4), 0, 0)
            return under
        if ch == "w":
            curb = TL.S if self.ch(x, y + 1) == "a" else 0
            return TL.sidewalk(curb, 0)
        if ch == "a":
            if y == 32 and x % 3 != 2:
                return TL.asphalt_line("n")
            return TL.asphalt((x * 7 + y * 13) % 3)
        if ch == "p":
            return ceramic(x, y)
        return service_floor(x, y)

    def build_shell(self) -> None:
        for y in range(self.h):
            for x in range(self.w):
                ch = self.ch(x, y)
                if ch in "ps":
                    self.cells["Ground"][(x, y)] = self.ts.gid(night_grass(x, y))
                    self.cells["Pattern"][(x, y)] = self.ts.gid(self.floor_tile(ch, x, y))
                elif ch in self.floors:
                    self.cells["Ground"][(x, y)] = self.ts.gid(self.floor_tile(ch, x, y))
                elif ch == "C":
                    self.solid.add((x, y))
                    self.cells["Walls"][(x, y)] = self.ts.gid(wall_top(x, y, self.plan))
                else:
                    self.solid.add((x, y))
                    self.cells["Walls"][(x, y)] = self.ts.gid(wall_face(ch, x))

    def place(self, sp: Sprite, x: int, y: int) -> None:
        """Like Interior.place, but the rows above the player go to `Overhead`."""
        grid = self.ts.sprite(sp.cv)
        for ty, row in enumerate(grid):
            for tx, gid in enumerate(row):
                c = (x + tx, y + ty)
                layer = "Overhead" if ty < sp.above else sp.layer
                if gid:
                    if c in self.cells[layer]:
                        raise ValueError(f"{layer} already has a tile at {c}")
                    self.cells[layer][c] = gid
                if sp.solid(tx, ty):
                    self.solid.add(c)

    def fits(self, sp: Sprite, x: int, y: int) -> bool:
        """True when the sprite would not overlap tiles, walls or solid furniture."""
        grid = self.ts.sprite(sp.cv)
        for ty, row in enumerate(grid):
            for tx, gid in enumerate(row):
                c = (x + tx, y + ty)
                if not (0 <= c[0] < self.w and 0 <= c[1] < self.h):
                    return False
                layer = "Overhead" if ty < sp.above else sp.layer
                if gid and c in self.cells[layer]:
                    return False
                if sp.solid(tx, ty) and (c in self.solid or self.ch(*c) not in "gcd"):
                    return False
        return True

    def try_place(self, sp: Sprite, x: int, y: int) -> bool:
        if self.fits(sp, x, y):
            self.place(sp, x, y)
            return True
        return False

    def finalize(self) -> TileMap:
        tm = super().finalize()
        tm.properties = {"title": self.title, "mapId": self.map_id, "defaultSpawn": "entrance", "night": True}
        for layer in tm.layers:
            if layer.name == "Overhead":
                layer.properties = {"abovePlayer": True}
            if layer.name == "Roof":
                layer.properties = {"abovePlayer": True, "fadeUnder": "RoofZones"}
        return tm


# --- content placement ------------------------------------------------------------------
# Tables: id -> (kind, x, y, chairs). Chairs: (dx, dy, facing, color). The first chair is
# Luís's seat, the second Babi's (beside or across), the others are for patrons.
YEL, RED, BLK = P["yellow"], P["chair_red"], P["black"]
TABLES: dict[str, tuple[str, int, int, list[tuple[int, int, str, Color]]]] = {
    # covered veranda
    "mesa_filosofia": ("round", 13, 9, [(-1, 1, "right", YEL), (2, 1, "left", BLK), (0, -1, "down", RED), (1, 2, "up", YEL)]),
    "mesa_engenharia": ("round", 21, 12, [(-1, 0, "right", RED), (2, 1, "left", YEL), (1, -1, "down", YEL)]),
    "mesa_sono": ("round", 28, 9, [(-1, 1, "right", YEL), (2, 0, "left", RED), (0, 2, "up", BLK)]),
    "mesa_coluna": ("round", 32, 13, [(-1, 1, "right", BLK), (2, 1, "left", YEL)]),
    "mesa_sinuca": ("round", 6, 12, [(2, 1, "left", RED), (-1, 1, "right", YEL)]),
    # courtyard
    "mesa_patio": ("square_y", 17, 20, [(-1, 1, "right", YEL), (2, 1, "left", YEL), (0, 2, "up", YEL)]),
    "mesa_arvore": ("square_r", 28, 21, [(-1, 0, "right", YEL), (2, 1, "left", YEL), (1, 2, "up", RED)]),
    "mesa_artes": ("square_y", 11, 25, [(-1, 1, "right", YEL), (2, 0, "left", YEL), (0, 2, "up", RED)]),
    # east social area: the quiet table is for Luís and Babi
    "mesa_social": ("round", 39, 7, [(-1, 1, "right", RED), (2, 1, "left", YEL), (0, 2, "up", BLK)]),
    "mesa_quieta": ("round", 41, 13, [(-1, 1, "right", YEL), (2, 1, "left", RED)]),
}

# NPCs: id -> (characterId, where, facing, pose, role, route). `where` is a tile, or a
# (table, chair index) for the patrons who are seated: those chairs are not offered to Luís.
NPCS: list[tuple[str, str, object, str, str, str, str]] = [
    ("bartender", "uba_bartender", (22, 5), "down", "stand", "bartender", "balcao"),
    ("filosofia", "uba_philosopher", ("mesa_filosofia", 0), "right", "sit", "philosopher", ""),
    ("psicologia", "uba_psychologist", ("mesa_filosofia", 1), "left", "sit", "psychologist", ""),
    ("engenharia", "uba_engineer", ("mesa_engenharia", 2), "down", "sit", "engineer", ""),
    ("sono", "uba_sleepy", ("mesa_sono", 1), "left", "sit", "sleepy", ""),
    ("artes", "uba_artist", ("mesa_artes", 1), "left", "sit", "artist", ""),
    ("vampiro", "uba_vampire_fan", ("mesa_arvore", 2), "up", "sit", "vampire_fan", ""),
    ("musica", "uba_musician", (24, 8), "down", "stand", "musician", "caixa_de_som"),
    ("sinuca", "uba_pool_player", (8, 9), "up", "stand", "pool_player", "sinuca"),
]


def npc_tile(where: object) -> tuple[int, int]:
    if isinstance(where[0], str):  # type: ignore[index]
        tid, k = where  # type: ignore[misc]
        _kind, x, y, chairs = TABLES[tid]
        dx, dy, _f, _c = chairs[k]
        return x + dx, y + dy
    return where  # type: ignore[return-value]


def taken_chairs() -> set[tuple[str, int]]:
    return {w for _i, _c, w, *_ in NPCS if isinstance(w[0], str)}  # type: ignore[index]


# Routes are axis-aligned (no pathfinding at runtime): (x, y, wait ms at that point).
ROUTES = {
    "balcao": [(16, 5, 2600), (22, 5, 1800), (29, 5, 2600), (22, 5, 1400)],
    "caixa_de_som": [(24, 8, 4200), (24, 7, 300), (35, 7, 3000), (35, 8, 2400), (35, 7, 300), (24, 7, 300)],
    "sinuca": [(8, 9, 3000), (3, 9, 2400), (3, 5, 2600), (8, 5, 3000)],
}
# Babi: where she may be found (configurable; uba/content.ts picks one per visit).
BABI_SPOTS = [
    ("mesa_quieta", 43, 14, "left", "sit", "uba_seating"),
    ("balcao", 25, 7, "up", "stand", "uba_counter"),
    ("sinuca", 6, 9, "up", "stand", "uba_pool_table"),
    ("conversa", 16, 8, "down", "stand", "uba_seating"),
    ("patio", 19, 21, "left", "sit", "uba_seating"),
]

INTERACTIONS: list[tuple[str, str, str, tuple[float, float, float, float], str]] = [
    # id, variant, displayName, (x, y, w, h), fallback dialogue
    ("uba_counter", "comida", "Balcão", (14, 6, 7, 1), "Coxinhas na estufa e um sorriso cansado."),
    ("uba_counter", "bebidas", "Balcão", (23, 6, 9, 1), "Garrafas suadas e copos americanos."),
    ("uba_pool_table", "", "Mesa de sinuca", (4, 6, 4, 2), "Feltro verde e algumas marcas de batalha."),
    ("uba_speaker", "", "Caixa de som", (22, 7, 1, 1), "Uma caixa de som com luzes coloridas."),
    ("uba_posters", "assembleia", "Cartaz", (3, 3, 1, 1), "Um cartaz colado com fita."),
    ("uba_posters", "banda", "Cartaz", (11, 3, 1, 1), "Um cartaz colado com fita."),
    ("uba_posters", "festa", "Cartaz", (21, 6, 1, 1), "Um cartaz colado com fita."),
    ("uba_posters", "cultural", "Cartaz", (12, 6, 1, 1), "Um cartaz colado com fita."),
    ("uba_posters", "guerreiro", "Cartaz", (32, 6, 1, 1), "Um cartaz colado com fita."),
    ("uba_posters", "gato", "Cartaz", (13, 6, 1, 1), "Um cartaz colado com fita."),
    ("uba_outdoor_trees", "", "Sob as árvores", (4, 25, 2, 1), "Um banco à sombra das árvores grandes."),
]
INTERACTIONS += [("uba_seating", tid, "Mesa", (x, y, 2, 2), "Uma mesa de plástico.") for tid, (_, x, y, _c) in TABLES.items()]

AREAS = [
    ("balcao", "Balcão", (13, 2, 21, 6)),
    ("sinuca", "Sinuca", (2, 2, 10, 8)),
    ("varanda", "Varanda", (2, 7, 35, 10)),
    ("social", "Área social", (37, 4, 8, 13)),
    ("patio", "Pátio", (1, 17, 44, 13)),
    ("rua", "Rua", (0, 30, W, 4)),
]

STREET_LAMPS = (6, 17, 29, 38)

# Light sources (drawn in game as additive glows): (kind, x, y) in tiles (centre).
LIGHTS: list[tuple[str, float, float]] = []


def build_lights() -> None:
    LIGHTS.clear()
    for x in (6, 14, 22, 30):  # lamps where the beams cross
        for y in (8, 12):
            LIGHTS.append(("warm", x + 0.5, y + 0.8))
    LIGHTS.append(("warm", 6.5, 4.8))
    for x0, x1 in WINDOWS:  # service windows
        for x in range(x0 + 1, x1, 3):
            LIGHTS.append(("window", x + 0.5, 6.6))
    for x in range(2, 36, 4):  # bulbs under the front beam
        LIGHTS.append(("bulb", x + 0.6, 16.9))
    for x, y in ((37, 4.4), (44, 4.4), (37, 11.2), (44, 11.2), (37.5, 17.6)):  # string light posts
        LIGHTS.append(("string", x + 0.5, y))
    for x, y in ((3.5, 21.5), (14.5, 28.5), (34.5, 26.5), (42.5, 22.5)):  # green accents on trees
        LIGHTS.append(("green", x, y))
    LIGHTS.append(("led", 22.5, 7.5))
    for x in STREET_LAMPS:
        LIGHTS.append(("street", x + 0.5, 29.6))


def build_interior() -> tuple[TavernMap, TileMap]:
    it = TavernMap(PLAN, tileset="uba-taverna-tiles", map_id=MAP_ID, title="Be More Affection — UBA Taverna")
    it.build_shell()

    # --- roof structure (overhead) and the roof itself
    for y in range(4, 16):
        for x in range(2, 36):
            if it.ch(x, y) != "p":
                continue
            v = x in (6, 14, 22, 30)
            hh = y in (8, 12)
            if v or hh:
                it.cells["Overhead"][(x, y)] = it.ts.gid(beam_tile("x" if v and hh else "v" if v else "h"))
    roof = roof_canvas()
    it.place(Sprite(roof, collide=["." * (roof.w // T)] * (roof.h // T), layer="Roof"), ROOF_RECT[0], ROOF_RECT[1])
    for x, y in COLUMNS:
        it.place(red_column(), x, y - 1)

    # --- service building: shelves, fridges, menu, counters with shutters
    it.place(wall_shelf("bottles"), 14, 2)
    it.place(wall_shelf("snacks"), 17, 2)
    it.place(menu_board(), 21, 2)
    it.place(fridge(1), 24, 3)
    it.place(fridge(2), 25, 3)
    it.place(fridge(3), 26, 3)
    it.place(wall_shelf("bottles"), 28, 2)
    it.place(bottle_crates(), 32, 4)
    it.place(counter(WINDOWS[0][1] - WINDOWS[0][0] + 1, "food"), WINDOWS[0][0], 6)
    it.place(counter(WINDOWS[1][1] - WINDOWS[1][0] + 1, "drinks"), WINDOWS[1][0], 6)

    # --- pool corner
    it.place(lettering("UBAIANO", P["purple"], 6), 4, 2)
    it.place(cue_rack(), 10, 2)
    it.place(pool_table(), 4, 6)

    # --- posters (contents in uba/content.ts)
    for iid, variant, _name, (x, y, _w, _h), _d in INTERACTIONS:
        if iid == "uba_posters":
            it.place(poster(variant), int(x), int(y))

    # --- tables and chairs
    for tid, (kind, x, y, chairs) in TABLES.items():
        if kind == "round":
            it.place(round_table(len(tid)), x, y)
        else:
            it.place(square_table(P["yellow"] if kind == "square_y" else P["chair_red"], len(tid)), x, y)
        for dx, dy, facing, col in chairs:
            it.place(chair(col, facing), x + dx, y + dy)
    it.place(speaker_box(), 22, 7)

    # background patrons (static atmosphere) and clutter
    it.place(patron_silhouette(1), 18, 18)
    it.place(patron_silhouette(2), 39, 5)
    it.place(patron_silhouette(3), 33, 11)
    it.place(bottle_crates(), 35, 4)
    it.place(garden_bench(), 4, 24)

    # --- vegetation: big shade trees, a border of bushes and trees around the yard
    for x, y, seed in ((2, 18, 1), (13, 26, 2), (33, 23, 3), (41, 19, 4), (39, 0, 5), (19, 24, 6)):
        it.place(S.big_shade_tree(seed), x, y)
    for x in range(36, W - 1, 2):  # trees behind the east social area
        it.try_place(S.round_tree("deep", x), x, 1)
    for y in range(18, 30, 2):  # and along the courtyard edges (the west path stays open)
        if not 20 <= y <= 24:
            it.try_place(S.round_tree("green" if y % 4 else "deep", y), 0, y - 1)
        it.try_place(S.round_tree("deep" if y % 4 else "green", y + 1), W - 2, y - 1)
    for x, y in ((0, 8), (0, 10), (0, 13), (37, 17), (36, 2), (44, 16)):
        it.try_place(S.bush("green", x + y), x, y)
    # street lamps on the sidewalk
    for x in STREET_LAMPS:
        it.place(S.lamp("modern"), x, 28)

    # --- objects ------------------------------------------------------------------------
    for area_id, name, (x, y, w, h) in AREAS:
        it.zone("Areas", name, "location", x, y, w, h, locationId=area_id, displayName=name, subtitle="UBA Taverna")
    for iid, variant, name, (x, y, w, h), dialogue in INTERACTIONS:
        props: dict[str, object] = {"interactionId": iid, "locationId": LOCATION_ID, "displayName": name, "dialogue": dialogue}
        if variant:
            props["variant"] = variant
        it.zone("Interactive", f"{iid}_{variant}" if variant else iid, "interactable", x, y, w, h, **props)

    # Open pathways: the street (south) and the dirt path (west) lead back to town.
    it.zone("Transitions", "to_overworld_street", "scene_transition", 0, 33, W, 1, locationId=LOCATION_ID, targetScene="overworld", targetSpawn="bar_uba", enabled=True)
    it.zone("Transitions", "to_overworld_path", "scene_transition", 0, 22, 1, 2, locationId=LOCATION_ID, targetScene="overworld", targetSpawn="bar_uba", enabled=True)
    it.point("Spawns", "entrance", "spawn", 22, 29, locationId=LOCATION_ID, facing="up", default=True)
    # Fast travel arrives in the courtyard, near the main entrance (clear of furniture).
    it.point("Spawns", "courtyard", "spawn", 23, 27, locationId=LOCATION_ID, facing="up", default=False)

    for npc_id, character, where, facing, pose, role, route in NPCS:
        x, y = npc_tile(where)
        extra: dict[str, object] = {"onFurniture": True} if pose == "sit" else {}
        if npc_id == "bartender":
            extra["enclosed"] = True  # behind the counters: Luís never goes there
        it.point("NPCs", npc_id, "npc", x, y, characterId=character, facing=facing, behavior="route" if route else "idle", pose=pose, role=role, route=route, wanderRadius=0, **extra)
    for route_id, points in ROUTES.items():
        for order, (x, y, wait) in enumerate(points):
            it.point("NpcRoutes", f"{route_id}_{order}", "route_point", x, y, routeId=route_id, order=order, waitMs=wait)

    taken = taken_chairs()
    for tid, (_kind, x, y, chairs) in TABLES.items():
        free = [c for k, c in enumerate(chairs) if (tid, k) not in taken][:2]
        for k, (dx, dy, facing, _col) in enumerate(free):
            who = "luis" if k == 0 else "babi"
            it.point("Seats", f"{tid}:{who}", "seat", x + dx, y + dy, seatId=f"{tid}:{who}", facing=facing, pose="sit", occupant=who, interactionId="uba_seating")
    it.point("Seats", "banco:luis", "seat", 4, 24, seatId="banco:luis", facing="down", pose="sit", occupant="luis", interactionId="uba_outdoor_trees")
    it.point("Seats", "banco:babi", "seat", 5, 24, seatId="banco:babi", facing="down", pose="sit", occupant="babi", interactionId="uba_outdoor_trees")
    for spot_id, x, y, facing, pose, near in BABI_SPOTS:
        it.point("NpcSpots", spot_id, "npc_spot", x, y, spotId=spot_id, characterId="babi", facing=facing, pose=pose, near=near)

    x0, y0, x1, y1 = ROOF_RECT
    it.zone("RoofZones", "veranda", "roof_zone", x0, y0 + 1, x1 - x0 + 1, y1 - y0 + 1)

    build_lights()
    for k, (kind, x, y) in enumerate(LIGHTS):
        it.objects["Lighting"].append(TiledObject(f"{kind}_{k}", "light", x * T, y * T, point=True, properties={"kind": kind}))
    return it, it.finalize()


__all__ = ["LIGHTS", "MAP_ID", "OBJECT_LAYERS", "TILE_LAYERS", "build_interior"]
