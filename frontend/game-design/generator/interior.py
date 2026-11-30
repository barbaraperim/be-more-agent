"""Warrior Luís's apartment (`luis_apartment_interior`): tiles, furniture and the Tiled map.

The layout follows Bárbara's hand-drawn floor plan (docs/apartment.md), one character per tile:

    R railing   # wall   E front door   (space) outside
    . wood      d doorway (wood)   g balcony glass door
    b balcony terracotta   t bathroom ceramic   k kitchen hydraulic tiles

Furniture is drawn here as multi-tile sprites (original pixel art) and placed on separate
layers, so the map stays editable in Tiled after the first generation.
"""

from __future__ import annotations

import random

from pixel import Canvas, Color, rgb, shade
from sprites import OUT, Sprite
from tiled_io import TILE, TiledObject, TileMap, Tileset

MAP_ID = "luis_apartment_interior"
T = TILE

PLAN = [
    "RRRRRRRRRRRRRR#############     ",
    "Rbbbbbbbbbbbbb#...........#     ",
    "Rbbbbbbbbbbbbb#...........#     ",
    "#######gggg####...........#     ",
    "#.............#...........######",
    "#.............#...........#tttt#",
    "#.............#...........#tttt#",
    "#.............#...........#tttt#",
    "#.............#...........#tttt#",
    "#.............#####dd######tttt#",
    "#.........................dtttt#",
    "#.........................dtttt#",
    "#.........................#tttt#",
    "#.............##################",
    "#.............#kkkkkkkkkkkkkkkk#",
    "#.............#kkkkkkkkkkkkkkkk#",
    "#.............#kkkkkkkkkkkkkkkk#",
    "#.............#kkkkkkkkkkkkkkkk#",
    "#.............dkkkkkkkkkkkkkkkk#",
    "#.............dkkkkkkkkkkkkkkkk#",
    "#.............dkkkkkkkkkkkkkkkk#",
    "#.............#kkkkkkkkkkkkkkkk#",
    "###EE###########################",
]
W, H = len(PLAN[0]), len(PLAN)
assert all(len(row) == W for row in PLAN), [len(r) for r in PLAN]

FLOORS = set(".dgbtk")
WALLS = set("#RE")

TILE_LAYERS = ["Floor", "Rugs", "Walls", "Furniture", "Decorations", "AbovePlayer", "Collisions"]
OBJECT_LAYERS = ["Rooms", "Interactive", "Entrances", "Transitions", "Spawns", "NPCs", "Seats", "CatSpots"]

# --- palette --------------------------------------------------------------------------
C = {
    "wood": rgb("c8925e"),
    "wood_l": rgb("d9a673"),
    "wood_d": rgb("a8743f"),
    "wood_seam": rgb("a5713f"),
    "wall": rgb("f1e6d2"),
    "wall_d": rgb("dccdb2"),
    "base": rgb("8a6a4a"),
    "cap": rgb("5b4a52"),
    "cap_l": rgb("76636b"),
    "cap_d": rgb("40343a"),
    "terra": rgb("c97d55"),
    "terra_d": rgb("b06646"),
    "terra_l": rgb("dc9670"),
    "bath": rgb("e3f0f1"),
    "bath_grout": rgb("bcd3d6"),
    "bath_acc": rgb("8fc3cb"),
    "hyd_bg": rgb("efe6d2"),
    "hyd_a": rgb("dc9a78"),
    "hyd_b": rgb("79b3ac"),
    "hyd_line": rgb("e0d6c0"),
    "rail": rgb("3c3a40"),
    "rail_l": rgb("6b6870"),
    "white": rgb("f7f5ef"),
    "steel": rgb("c9d0d6"),
    "steel_d": rgb("98a2ab"),
    "steel_l": rgb("e6ebef"),
    "glass": rgb("bfe3ee"),
    "black": rgb("232229"),
    "walnut": rgb("7d5136"),
    "walnut_l": rgb("9c6a48"),
    "walnut_d": rgb("5e3b27"),
    "cherry": rgb("a5582f"),
    "cherry_l": rgb("c8713f"),
    "cherry_d": rgb("7c3f22"),
    "olive": rgb("6f7d3c"),
    "olive_l": rgb("889a4c"),
    "olive_d": rgb("55602d"),
    "mustard": rgb("d9a441"),
    "rose": rgb("e08a9a"),
    "wine": rgb("9e3a4f"),
    "wine_l": rgb("b9536a"),
    "wine_d": rgb("7a2a3c"),
    "sheet": rgb("f3ead8"),
    "leaf": rgb("4f9a4a"),
    "leaf_l": rgb("74b85a"),
    "leaf_d": rgb("3a7a3c"),
    "pot": rgb("c46a3e"),
    "sand": rgb("e2c68e"),
    "sand_d": rgb("c9a86c"),
    "plastic": rgb("7f9bb0"),
    "plastic_d": rgb("617d92"),
    "red": rgb("d6453a"),
    "teal": rgb("3f8f8a"),
    "teal_d": rgb("2f6f6a"),
    "cream": rgb("f6eedb"),
    "gold": rgb("f2c14e"),
    "kibble": rgb("8a5a2b"),
}
SHADOW: Color = (40, 25, 20, 70)


def _rng(*key: object) -> random.Random:
    return random.Random("/".join(map(str, key)))


# --- floors -------------------------------------------------------------------------
def wood_floor(x: int, y: int, threshold: bool = False) -> Canvas:
    """Horizontal planks, 4 px tall, with staggered seams that line up across tiles."""
    cv = Canvas(T, T, C["wood"])
    rng = _rng("wood", x, y)
    for row in range(4):
        py = row * 4
        tone = [C["wood"], C["wood_l"], C["wood_d"], C["wood"]][(row + y * 4 + (x // 3)) % 4]
        cv.rect(0, py, T, 4, tone)
        cv.hline(0, py + 3, T, C["wood_seam"])
        seam = (row * 7 + y * 13 + 5) % 24 - x * T % 24
        for sx in (seam % 24, seam % 24 + 24):
            if 0 <= sx < T:
                cv.vline(sx, py, 3, C["wood_seam"])
        for _ in range(2):
            cv.px(rng.randrange(T), py + rng.randrange(3), shade(tone, 0.92))
    if threshold:
        cv.rect(0, 6, T, 4, C["walnut_l"])
        cv.hline(0, 6, T, C["walnut_d"])
        cv.hline(0, 9, T, C["walnut_d"])
    return cv


def terracotta(x: int, y: int) -> Canvas:
    cv = Canvas(T, T, C["terra"])
    for gx in (0, 8):
        for gy in (0, 8):
            tone = C["terra"] if (gx + gy) % 16 == 0 else C["terra_l"]
            cv.rect(gx, gy, 8, 8, tone)
            cv.hline(gx, gy + 7, 8, C["terra_d"])
            cv.vline(gx + 7, gy, 8, C["terra_d"])
    rng = _rng("terra", x, y)
    for _ in range(3):
        cv.px(rng.randrange(T), rng.randrange(T), C["terra_d"])
    return cv


def bath_tile(x: int, y: int) -> Canvas:
    cv = Canvas(T, T, C["bath"])
    cv.hline(0, 7, T, C["bath_grout"])
    cv.hline(0, 15, T, C["bath_grout"])
    cv.vline(7, 0, T, C["bath_grout"])
    cv.vline(15, 0, T, C["bath_grout"])
    if (x + y) % 3 == 0:
        cv.rect(1, 1, 6, 6, C["bath_acc"])
    cv.px(3, 10, C["white"])
    return cv


def hydraulic(x: int, y: int) -> Canvas:
    """Ladrilho hidráulico: the patterned cement tiles of old Brazilian kitchens."""
    cv = Canvas(T, T, C["hyd_bg"])
    cv.frame(0, 0, T, T, C["hyd_line"])
    a, b = (C["hyd_a"], C["hyd_b"]) if (x + y) % 2 == 0 else (C["hyd_b"], C["hyd_a"])
    for cx, cy in ((0, 0), (15, 0), (0, 15), (15, 15)):
        cv.ellipse(cx - 2, cy - 2, 5, 5, a)
    cv.rect(7, 4, 2, 8, b)
    cv.rect(4, 7, 8, 2, b)
    cv.px(7, 7, C["hyd_bg"])
    cv.px(8, 8, C["hyd_bg"])
    return cv


def glass_door_track(x: int, y: int) -> Canvas:
    cv = wood_floor(x, y)
    cv.rect(0, 0, T, 5, C["terra"])
    cv.hline(0, 5, T, C["steel_d"])
    cv.hline(0, 6, T, C["steel_l"])
    cv.hline(0, 7, T, C["steel_d"])
    return cv


# --- walls --------------------------------------------------------------------------
def wall_face(x: int, y: int) -> Canvas:
    """Wall seen from the room below it: dark cap, wall paint, baseboard."""
    cv = Canvas(T, T, C["wall"])
    cv.rect(0, 0, T, 4, C["cap"])
    cv.hline(0, 0, T, C["cap_l"])
    cv.hline(0, 4, T, C["wall_d"])
    cv.rect(0, 13, T, 3, C["base"])
    cv.hline(0, 13, T, shade(C["base"], 1.2))
    if (x * 5 + y) % 7 == 0:
        cv.px(5, 8, C["wall_d"])
    return cv


def wall_cap(edges: str) -> Canvas:
    """Top of a wall. `edges` lists the sides (l, r, u, d) that touch a floor."""
    cv = Canvas(T, T, C["cap"])
    cv.rect(2, 2, T - 4, T - 4, C["cap_l"]) if not edges else None
    cv.hline(0, 0, T, C["cap_l"]) if "u" not in edges else None
    for side in edges:
        if side == "l":
            cv.vline(0, 0, T, C["cap_d"])
            cv.vline(1, 0, T, C["cap_l"])
        if side == "r":
            cv.vline(T - 1, 0, T, C["cap_d"])
            cv.vline(T - 2, 0, T, C["cap_l"])
        if side == "u":
            cv.hline(0, 0, T, C["cap_d"])
            cv.hline(0, 1, T, C["cap_l"])
        if side == "d":
            cv.hline(0, T - 1, T, C["cap_d"])
    return cv


def railing(kind: str) -> Canvas:
    """Balcony railing: `top` (horizontal), `left` (vertical) or `corner`."""
    cv = Canvas(T, T)
    if kind in ("top", "corner"):
        cv.rect(0, 9, T, 7, C["terra"])
        cv.hline(0, 15, T, C["terra_d"])
        for bx in range(1, T, 4):
            cv.vline(bx, 3, 9, C["rail"])
        cv.rect(0, 2, T, 2, C["rail"])
        cv.hline(0, 2, T, C["rail_l"])
        cv.hline(0, 11, T, C["rail"])
    if kind in ("left", "corner"):
        if kind == "left":
            cv.rect(6, 0, 10, T, C["terra"])
            cv.vline(15, 0, T, C["terra_d"])
        for by in range(1, T, 4):
            cv.hline(2, by, 6, C["rail"])
        cv.rect(2, 0, 2, T, C["rail"])
        cv.vline(2, 0, T, C["rail_l"])
        cv.vline(7, 0, T, C["rail"])
    return cv


def front_door(half: int) -> Canvas:
    """Front door in the bottom wall, seen from inside (two tiles wide)."""
    cv = Canvas(T, T, C["cap"])
    cv.rect(0, 0, T, 3, C["walnut_d"])
    cv.rect(0, 3, T, 13, C["walnut"])
    cv.hline(0, 3, T, C["walnut_l"])
    for py in (6, 10):
        cv.rect(2, py, T - 4, 2, C["walnut_l"])
    if half == 0:
        cv.vline(0, 0, T, OUT)
        cv.rect(13, 7, 2, 3, C["gold"])
    else:
        cv.vline(T - 1, 0, T, OUT)
        cv.vline(0, 3, 13, C["walnut_d"])
    return cv


# --- furniture ----------------------------------------------------------------------
def shadow(cv: Canvas, x: int, y: int, w: int, h: int) -> None:
    sh = Canvas(w, h)
    sh.ellipse(0, 0, w, h, SHADOW)
    cv.paste(sh, x, y)


def outlined_rect(cv: Canvas, x: int, y: int, w: int, h: int, fill: Color, light: Color | None = None) -> None:
    cv.rect(x, y, w, h, OUT)
    cv.rect(x + 1, y + 1, w - 2, h - 2, fill)
    if light:
        cv.hline(x + 1, y + 1, w - 2, light)


def sofa() -> Sprite:
    """Olive velvet sofa against the left side, seat facing right (towards the TV). 2x4."""
    cv = Canvas(32, 64)
    shadow(cv, 2, 56, 30, 8)
    outlined_rect(cv, 2, 1, 28, 61, C["olive_d"])
    cv.rect(3, 2, 9, 59, C["olive"])  # backrest
    cv.vline(11, 2, 59, C["olive_d"])
    cv.rect(3, 2, 26, 5, C["olive"])  # top arm
    cv.rect(3, 56, 26, 5, C["olive"])  # bottom arm
    cv.hline(3, 2, 26, C["olive_l"])
    cv.hline(3, 56, 26, C["olive_l"])
    for i, cy in enumerate((8, 24, 40)):
        cv.rect(12, cy, 16, 15, C["olive_l"])
        cv.hline(12, cy + 14, 16, C["olive_d"])
        cv.vline(27, cy, 15, C["olive_d"])
        cv.px(19, cy + 7, C["olive_d"])
        _ = i
    # throw cushions (mustard, rose) and a crochet blanket on the back
    outlined_rect(cv, 4, 10, 9, 10, C["mustard"], shade(C["mustard"], 1.15))
    outlined_rect(cv, 4, 42, 9, 10, C["rose"], shade(C["rose"], 1.1))
    for yy in range(26, 38, 2):
        cv.hline(3, yy, 8, C["cream"] if yy % 4 == 2 else C["red"])
    return Sprite(cv, collide=["##"] * 4, layer="Furniture")


def tv_stand() -> Sprite:
    """TV on a walnut rack against the bedroom wall, screen facing left. 1x4."""
    cv = Canvas(16, 64)
    shadow(cv, 0, 56, 16, 8)
    outlined_rect(cv, 3, 2, 12, 60, C["walnut"], C["walnut_l"])
    for yy in (16, 32, 48):
        cv.hline(4, yy, 10, C["walnut_d"])
    cv.rect(5, 50, 4, 8, C["black"])  # speaker
    cv.px(6, 52, C["steel_d"])
    cv.rect(10, 51, 3, 3, C["mustard"])  # board games
    cv.rect(10, 54, 3, 3, C["red"])
    # the TV: thin bezel seen from above, screen edge on the left side
    cv.rect(1, 12, 9, 34, OUT)
    cv.rect(2, 13, 7, 32, C["black"])
    cv.vline(2, 14, 30, rgb("3b4a5a"))
    cv.rect(9, 26, 4, 8, C["black"])  # foot
    # a little plant on top
    cv.rect(6, 4, 6, 6, C["pot"])
    cv.ellipse(4, 0, 10, 6, C["leaf"])
    cv.px(7, 1, C["leaf_l"])
    return Sprite(cv, collide=["#"] * 4, layer="Furniture")


def bookshelf() -> Sprite:
    cv = Canvas(16, 32)
    outlined_rect(cv, 1, 1, 14, 30, C["walnut"], C["walnut_l"])
    rng = _rng("books")
    for shelf_y in (3, 11, 19):
        x = 3
        while x < 13:
            w = rng.choice((1, 2, 2))
            col = rng.choice([C["red"], C["teal"], C["mustard"], C["rose"], C["cream"], C["olive"], C["wine"]])
            cv.rect(x, shelf_y, w, 7, col)
            x += w + (1 if rng.random() < 0.3 else 0)
        cv.hline(2, shelf_y + 7, 12, C["walnut_d"])
    cv.rect(3, 27, 10, 3, C["walnut_d"])
    return Sprite(cv, collide=["#", "#"], layer="Furniture")


def guitar() -> Sprite:
    cv = Canvas(16, 16)
    shadow(cv, 2, 12, 12, 4)
    cv.ellipse(3, 6, 10, 9, OUT)
    cv.ellipse(4, 7, 8, 7, C["cherry_l"])
    cv.ellipse(6, 9, 3, 3, C["black"])
    cv.rect(7, 0, 2, 8, C["walnut_d"])
    cv.rect(6, 0, 4, 2, OUT)
    return Sprite(cv, collide=["#"], layer="Furniture")


def floor_plant(seed: int, tall: bool = True) -> Sprite:
    cv = Canvas(16, 32 if tall else 16)
    base = cv.h - 16
    shadow(cv, 3, base + 12, 10, 4)
    outlined_rect(cv, 4, base + 8, 8, 7, C["pot"], shade(C["pot"], 1.2))
    rng = _rng("plant", seed)
    top = 2 if tall else base + 1
    for _ in range(9 if tall else 5):
        lx = rng.randrange(1, 12)
        ly = rng.randrange(top, base + 7)
        cv.ellipse(lx, ly, 5, 4, rng.choice([C["leaf"], C["leaf_d"], C["leaf_l"]]))
    cv.vline(8, top + 4, base + 4 - top, C["leaf_d"])
    return Sprite(cv, above=1 if tall else 0, collide=([".", "#"] if tall else ["#"]), layer="Furniture")


def floor_lamp() -> Sprite:
    cv = Canvas(16, 32)
    shadow(cv, 4, 27, 8, 4)
    cv.vline(8, 10, 19, C["black"])
    cv.rect(5, 28, 6, 2, C["black"])
    cv.ellipse(2, 2, 12, 10, OUT)
    cv.ellipse(3, 3, 10, 8, C["mustard"])
    cv.ellipse(5, 4, 5, 3, shade(C["mustard"], 1.2))
    return Sprite(cv, above=1, collide=[".", "#"], layer="Furniture")


def litter_box() -> Sprite:
    cv = Canvas(32, 16)
    shadow(cv, 1, 11, 30, 5)
    outlined_rect(cv, 2, 2, 28, 12, C["plastic"])
    cv.rect(4, 4, 24, 8, C["sand"])
    rng = _rng("sand")
    for _ in range(14):
        cv.px(rng.randrange(4, 28), rng.randrange(4, 12), C["sand_d"])
    cv.hline(3, 13, 26, C["plastic_d"])
    cv.rect(26, 0, 4, 6, C["steel_d"])  # scoop
    cv.rect(27, 1, 2, 3, C["steel"])
    return Sprite(cv, collide=["##"], layer="Furniture")


def cat_bowl() -> Sprite:
    cv = Canvas(16, 16)
    shadow(cv, 2, 11, 12, 4)
    cv.ellipse(2, 6, 12, 8, OUT)
    cv.ellipse(3, 7, 10, 6, C["red"])
    cv.ellipse(5, 8, 6, 3, shade(C["red"], 0.7))
    cv.px(4, 8, shade(C["red"], 1.3))
    return Sprite(cv, collide=["#"], layer="Furniture")


def round_table() -> Sprite:
    cv = Canvas(32, 32)
    shadow(cv, 2, 22, 28, 9)
    cv.ellipse(1, 1, 30, 27, OUT)
    cv.ellipse(2, 2, 28, 25, C["cherry"])
    cv.ellipse(4, 3, 24, 21, C["cherry_l"])
    cv.ellipse(9, 6, 6, 3, shade(C["cherry_l"], 1.15))
    # a little vase with flowers in the middle
    cv.rect(14, 12, 4, 4, C["teal"])
    cv.px(14, 10, C["rose"])
    cv.px(17, 10, C["mustard"])
    cv.px(15, 9, C["red"])
    cv.px(16, 11, C["leaf"])
    return Sprite(cv, collide=["##", "##"], layer="Furniture")


def chair(facing: str) -> Sprite:
    cv = Canvas(16, 16)
    shadow(cv, 2, 11, 12, 4)
    outlined_rect(cv, 3, 4, 10, 10, C["walnut_l"])
    cv.rect(4, 5, 8, 8, C["mustard"])
    back = {"right": (2, 2, 3, 13), "left": (11, 2, 3, 13), "down": (2, 1, 12, 4), "up": (2, 11, 12, 4)}[facing]
    outlined_rect(cv, *back, C["walnut"])
    return Sprite(cv, collide=["#"], layer="Furniture")


def rug(w: int, h: int, main: Color, border: Color, accent: Color, seed: str) -> Sprite:
    cv = Canvas(w * T, h * T)
    cv.rect(0, 0, cv.w, cv.h, border)
    cv.rect(2, 2, cv.w - 4, cv.h - 4, main)
    cv.frame(4, 4, cv.w - 8, cv.h - 8, accent)
    rng = _rng("rug", seed)
    for yy in range(8, cv.h - 8, 8):
        for xx in range(8, cv.w - 8, 8):
            if rng.random() < 0.8:
                cv.px(xx, yy, accent)
                cv.px(xx + 1, yy + 1, border)
    for xx in range(0, cv.w, 3):
        cv.px(xx, 0, C["cream"])
        cv.px(xx, cv.h - 1, C["cream"])
    return Sprite(cv, collide=["." * w] * h, layer="Rugs")


def wardrobe() -> Sprite:
    """Tall walnut wardrobe against the bedroom's left wall, doors facing right. 2x6."""
    cv = Canvas(32, 96)
    shadow(cv, 4, 88, 28, 8)
    outlined_rect(cv, 1, 1, 30, 94, C["walnut"])
    cv.rect(2, 2, 6, 92, C["walnut_d"])  # depth (top surface)
    cv.vline(8, 2, 92, OUT)
    for top in (4, 48):
        outlined_rect(cv, 10, top, 19, 42, C["walnut_l"])
        cv.frame(12, top + 3, 15, 36, C["walnut"])
        cv.rect(10, top + 20, 2, 5, C["gold"])
    cv.hline(9, 46, 21, C["walnut_d"])
    # the vampire tracksuit hanging peeks out
    cv.rect(27, 60, 3, 8, C["black"])
    cv.px(28, 62, C["white"])
    return Sprite(cv, collide=["##"] * 6, layer="Furniture")


def bed() -> Sprite:
    """Double bed, headboard against the top wall. 2x4 (head on row 0)."""
    cv = Canvas(32, 64)
    shadow(cv, 1, 56, 31, 8)
    outlined_rect(cv, 0, 0, 32, 62, C["walnut"])
    cv.rect(1, 1, 30, 5, C["walnut_l"])  # headboard
    cv.hline(1, 5, 30, C["walnut_d"])
    cv.rect(2, 6, 28, 54, C["sheet"])
    for px_ in (3, 17):
        outlined_rect(cv, px_, 7, 12, 8, C["white"])
        cv.hline(px_ + 1, 13, 10, C["wall_d"])
    # wine-red blanket with a cream stripe pattern
    cv.rect(2, 18, 28, 42, C["wine"])
    cv.hline(2, 18, 28, C["wine_l"])
    cv.hline(2, 19, 28, C["cream"])
    for yy in range(24, 58, 6):
        for xx in range(4, 30, 4):
            cv.px(xx, yy, C["wine_l"])
            cv.px(xx + 1, yy + 1, C["wine_d"])
    cv.rect(2, 52, 28, 8, C["cream"])  # folded throw at the foot
    cv.hline(2, 52, 28, shade(C["cream"], 0.9))
    for xx in range(3, 30, 3):
        cv.px(xx, 55, C["mustard"])
    cv.vline(30, 18, 42, C["wine_d"])
    return Sprite(cv, collide=["##"] * 4, layer="Furniture")


def nightstand() -> Sprite:
    cv = Canvas(16, 16)
    shadow(cv, 1, 12, 14, 4)
    outlined_rect(cv, 1, 2, 14, 12, C["walnut"], C["walnut_l"])
    cv.ellipse(3, 3, 7, 6, C["mustard"])  # lamp shade from above
    cv.px(6, 5, shade(C["mustard"], 1.25))
    cv.rect(10, 8, 4, 4, C["teal"])  # a book
    cv.hline(10, 8, 4, C["teal_d"])
    return Sprite(cv, collide=["#"], layer="Furniture")


def shower() -> Sprite:
    """Shower box on the far right: tiled floor, drain, glass panel. 2x4."""
    cv = Canvas(32, 64)
    cv.rect(0, 0, 32, 64, C["bath_acc"])
    for yy in range(0, 64, 6):
        cv.hline(0, yy, 32, C["bath_grout"])
    for xx in range(0, 32, 6):
        cv.vline(xx, 0, 64, C["bath_grout"])
    cv.ellipse(19, 40, 6, 6, C["steel_d"])  # drain
    cv.px(21, 42, C["black"])
    cv.rect(24, 2, 6, 4, C["steel"])  # shower head
    cv.rect(26, 6, 2, 3, C["steel_d"])
    cv.rect(28, 20, 3, 6, C["mustard"])  # shampoo
    cv.rect(28, 27, 3, 5, C["rose"])
    # glass panel on the left and bottom edges
    cv.rect(0, 0, 3, 64, (191, 227, 238, 200))
    cv.vline(0, 0, 64, C["steel_d"])
    cv.vline(2, 0, 64, C["steel_l"])
    cv.rect(0, 60, 24, 4, (191, 227, 238, 200))
    cv.hline(0, 63, 24, C["steel_d"])
    return Sprite(cv, collide=["##"] * 4, layer="Furniture")


def toilet() -> Sprite:
    """Toilet against the right wall, facing left."""
    cv = Canvas(16, 16)
    shadow(cv, 1, 11, 14, 4)
    outlined_rect(cv, 10, 1, 6, 14, C["white"])  # tank
    cv.rect(11, 6, 3, 2, C["steel_d"])  # flush button
    cv.ellipse(1, 2, 11, 12, OUT)
    cv.ellipse(2, 3, 9, 10, C["white"])
    cv.ellipse(4, 5, 5, 6, C["bath_acc"])
    return Sprite(cv, collide=["#"], layer="Furniture")


def vanity() -> Sprite:
    cv = Canvas(16, 16)
    outlined_rect(cv, 1, 1, 14, 14, C["white"])
    cv.ellipse(3, 3, 10, 8, C["steel"])
    cv.ellipse(5, 4, 6, 5, C["steel_l"])
    cv.rect(7, 1, 2, 3, C["steel_d"])
    cv.rect(11, 11, 2, 3, C["teal"])  # toothbrush cup
    cv.rect(3, 12, 3, 2, C["rose"])
    return Sprite(cv, collide=["#"], layer="Furniture")


def fridge() -> Sprite:
    """Fridge against the kitchen's top wall (its top overlaps the wall). 2x2."""
    cv = Canvas(32, 32)
    outlined_rect(cv, 1, 0, 30, 31, C["steel_l"])
    cv.rect(2, 1, 28, 6, C["steel"])  # top
    cv.hline(2, 7, 28, C["steel_d"])
    cv.hline(2, 17, 28, C["steel_d"])
    cv.rect(26, 10, 2, 5, C["steel_d"])  # handles
    cv.rect(26, 20, 2, 8, C["steel_d"])
    # magnets and a drawing stuck on the door
    cv.rect(5, 10, 6, 5, C["cream"])
    cv.px(7, 12, C["red"])
    cv.px(8, 12, C["red"])
    cv.px(13, 21, C["mustard"])
    cv.px(17, 23, C["teal"])
    cv.rect(6, 21, 4, 4, C["rose"])
    return Sprite(cv, collide=["##", "##"], layer="Furniture")


def counter(w: int, kind: str = "plain") -> Sprite:
    """Kitchen counter (top view): wooden top, cream doors underneath. kind: plain|sink|stove."""
    cv = Canvas(w * T, T)
    outlined_rect(cv, 0, 0, cv.w, T, C["cream"])
    cv.rect(1, 1, cv.w - 2, 9, C["wood_l"])
    cv.hline(1, 10, cv.w - 2, C["wood_d"])
    for dx in range(T // 2, cv.w, T):
        cv.rect(dx - 1, 12, 2, 2, C["walnut_d"])
    if kind == "sink":
        cv.rect(4, 2, cv.w - 8, 7, OUT)
        cv.rect(5, 3, cv.w - 10, 5, C["steel"])
        cv.rect(6, 4, cv.w - 12, 3, C["steel_l"])
        cv.rect(cv.w // 2 - 1, 0, 2, 3, C["steel_d"])  # faucet
        cv.rect(cv.w - 7, 4, 3, 3, C["rose"])  # sponge
    elif kind == "stove":
        cv.rect(1, 1, cv.w - 2, 10, C["black"])
        for bx, by in ((5, 2), (19, 2), (5, 6), (19, 6)):
            cv.ellipse(bx, by, 7, 4, C["steel_d"])
            cv.px(bx + 3, by + 1, C["black"])
        cv.rect(1, 11, cv.w - 2, 4, C["white"])
        for kx in range(4, cv.w - 2, 6):
            cv.px(kx, 13, C["black"])
    elif kind == "fruit":
        cv.ellipse(4, 2, 10, 6, C["walnut_l"])
        cv.px(6, 3, C["mustard"])
        cv.px(8, 4, C["red"])
        cv.px(10, 3, C["leaf_l"])
        cv.rect(cv.w - 9, 2, 6, 7, C["cream"])  # coffee pot
        cv.rect(cv.w - 8, 3, 4, 5, C["walnut_d"])
    return Sprite(cv, collide=["#" * w], layer="Furniture")


def washing_machine() -> Sprite:
    cv = Canvas(16, 16)
    outlined_rect(cv, 0, 0, 16, 16, C["white"])
    cv.rect(1, 1, 14, 3, C["steel_l"])
    cv.px(3, 2, C["teal"])
    cv.px(5, 2, C["red"])
    cv.ellipse(3, 5, 10, 10, OUT)
    cv.ellipse(4, 6, 8, 8, C["steel_d"])
    cv.ellipse(5, 7, 6, 6, rgb("6fa8c4"))
    cv.px(6, 8, C["glass"])
    return Sprite(cv, collide=["#"], layer="Furniture")


def laundry_basket() -> Sprite:
    cv = Canvas(16, 16)
    shadow(cv, 2, 11, 12, 4)
    outlined_rect(cv, 2, 4, 12, 10, C["sand_d"])
    for xx in range(3, 13, 2):
        cv.vline(xx, 5, 8, C["sand"])
    cv.rect(4, 3, 4, 3, C["black"])  # a sock, obviously
    cv.rect(8, 2, 5, 3, C["rose"])
    return Sprite(cv, collide=["#"], layer="Furniture")


def trash_can() -> Sprite:
    cv = Canvas(16, 16)
    shadow(cv, 3, 11, 10, 4)
    cv.ellipse(3, 3, 10, 11, OUT)
    cv.ellipse(4, 4, 8, 9, C["steel"])
    cv.ellipse(5, 5, 6, 4, C["steel_l"])
    return Sprite(cv, collide=["#"], layer="Furniture")


def shoe_rack() -> Sprite:
    cv = Canvas(32, 16)
    outlined_rect(cv, 1, 3, 30, 11, C["walnut"], C["walnut_l"])
    for i, col in enumerate((C["red"], C["black"], C["white"], C["mustard"])):
        cv.rect(3 + i * 7, 5, 5, 3, col)
        cv.rect(3 + i * 7, 9, 5, 3, col)
    return Sprite(cv, collide=["##"], layer="Furniture")


def cushion(color: Color) -> Sprite:
    cv = Canvas(16, 16)
    cv.ellipse(1, 2, 14, 12, OUT)
    cv.ellipse(2, 3, 12, 10, color)
    cv.ellipse(4, 5, 8, 6, shade(color, 1.15))
    return Sprite(cv, collide=["."], layer="Rugs")


def doormat() -> Sprite:
    cv = Canvas(32, 16)
    cv.rect(2, 3, 28, 10, C["sand_d"])
    cv.frame(2, 3, 28, 10, C["walnut_d"])
    for xx in range(5, 28, 4):
        cv.vline(xx, 5, 6, C["sand"])
    cv.px(15, 7, C["red"])
    cv.px(16, 7, C["red"])
    cv.px(15, 8, C["red"])
    cv.px(16, 8, C["red"])
    return Sprite(cv, collide=[".."], layer="Rugs")


# --- wall decorations (drawn over wall faces) ------------------------------------------
def round_mirror() -> Sprite:
    """The circular cherry-wood mirror on the left wall (only the round part). 1x2."""
    cv = Canvas(16, 32)
    cv.ellipse(1, 3, 14, 26, OUT)
    cv.ellipse(2, 4, 12, 24, C["cherry"])
    cv.ellipse(3, 5, 10, 22, C["cherry_l"])
    cv.ellipse(4, 7, 8, 18, C["glass"])
    cv.ellipse(5, 9, 3, 7, C["white"])
    cv.px(10, 20, C["steel_l"])
    cv.vline(3, 10, 12, C["cherry_d"])
    return Sprite(cv, collide=[".", "."], layer="Decorations")


def framed_picture(kind: str) -> Sprite:
    cv = Canvas(16, 16)
    frame = C["walnut_d"] if kind != "heart" else C["gold"]
    outlined_rect(cv, 2, 4, 12, 9, frame)
    cv.rect(4, 6, 8, 5, C["cream"])
    if kind == "heart":
        for x, y in ((6, 7), (9, 7), (5, 8), (6, 8), (7, 8), (8, 8), (9, 8), (10, 8), (6, 9), (7, 9), (8, 9), (9, 9), (7, 10), (8, 10)):
            cv.px(x, y, C["red"])
    elif kind == "paw":
        cv.rect(4, 6, 8, 5, C["teal"])
        cv.rect(7, 8, 3, 2, C["cream"])
        for x in (6, 8, 10):
            cv.px(x, 7, C["cream"])
    elif kind == "bat":  # night-sky poster with a bat silhouette and a moon
        cv.rect(4, 6, 8, 5, rgb("2b2d4a"))
        cv.px(10, 7, C["gold"])
        for x, y in ((5, 8), (6, 9), (7, 9), (8, 9), (9, 8), (7, 8)):
            cv.px(x, y, C["black"])
    elif kind == "map":  # treasure map with a sword
        cv.rect(4, 6, 8, 5, C["sand"])
        cv.px(6, 8, C["red"])
        cv.line(8, 10, 11, 7, C["steel_d"])
    return Sprite(cv, collide=["."], layer="Decorations")


def window_face(left: bool) -> Sprite:
    cv = Canvas(16, 16)
    cv.rect(0, 5, 16, 7, rgb("9fd0e6"))
    cv.hline(0, 5, 16, C["white"])
    cv.hline(0, 11, 16, C["white"])
    cv.vline(15 if left else 0, 5, 7, C["white"])
    cv.px(4, 7, C["white"])
    # curtains
    cx = 0 if left else 12
    cv.rect(cx, 4, 4, 9, C["rose"])
    cv.vline(cx + 1, 4, 9, shade(C["rose"], 0.85))
    return Sprite(cv, collide=["."], layer="Decorations")


def kitchen_wall(kind: str) -> Sprite:
    """Over the kitchen counters: upper cabinets, a range hood, or a spice shelf."""
    cv = Canvas(32 if kind != "shelf" else 16, 16)
    if kind == "cabinet":
        outlined_rect(cv, 0, 2, 32, 10, C["teal"], shade(C["teal"], 1.2))
        cv.vline(15, 3, 8, C["teal_d"])
        cv.px(13, 7, C["gold"])
        cv.px(18, 7, C["gold"])
    elif kind == "hood":
        cv.rect(4, 2, 24, 9, OUT)
        cv.rect(5, 3, 22, 7, C["steel"])
        cv.hline(5, 9, 22, C["steel_d"])
    elif kind == "tiles":  # backsplash over the sink with a spice shelf
        for xx in range(0, 32, 4):
            for yy in (5, 9):
                cv.rect(xx, yy, 3, 3, C["bath_acc"] if (xx // 4 + yy) % 2 else C["white"])
        cv.hline(2, 4, 28, C["walnut"])
        for i, col in enumerate((C["red"], C["mustard"], C["olive"], C["rose"])):
            cv.rect(6 + i * 6, 1, 3, 3, col)
    elif kind == "shelf":
        cv.hline(1, 9, 14, C["walnut"])
        cv.rect(3, 4, 4, 5, C["teal"])
        cv.rect(9, 5, 4, 4, C["white"])
    return Sprite(cv, collide=["." * (cv.w // 16)], layer="Decorations")


def string_lights() -> Sprite:
    cv = Canvas(16, 16)
    for x in range(16):
        y = 4 + (1 if 4 <= x % 16 < 12 else 0)
        cv.px(x, y, C["rail_l"])
    for x, col in ((3, C["gold"]), (8, C["rose"]), (13, C["gold"])):
        cv.px(x, 6, col)
        cv.px(x, 7, shade(col, 0.8))
    return Sprite(cv, collide=["."], layer="Decorations")


def towel() -> Sprite:
    cv = Canvas(16, 16)
    cv.hline(2, 5, 12, C["steel_d"])
    cv.rect(4, 5, 8, 8, C["teal"])
    cv.hline(4, 11, 8, C["cream"])
    return Sprite(cv, collide=["."], layer="Decorations")


# --- map ---------------------------------------------------------------------------
class Interior:
    """A room plan turned into tile layers. Subclasses (e.g. interior_babi.Interior) pass
    their own plan and override `floor_tile` / `wall_tile` for their materials."""

    floors: set[str] = FLOORS
    tile_layers: list[str] = TILE_LAYERS
    object_layers: list[str] = OBJECT_LAYERS

    def __init__(
        self,
        plan: list[str] | None = None,
        tileset: str = "interior-tiles",
        map_id: str = MAP_ID,
        title: str = "Be More Affection — Apartamento do Guerreiro Luís",
    ) -> None:
        self.plan = plan or PLAN
        self.w, self.h = len(self.plan[0]), len(self.plan)
        assert all(len(row) == self.w for row in self.plan), [len(r) for r in self.plan]
        self.map_id = map_id
        self.title = title
        self.ts = Tileset(tileset)
        self.collision_gid = self.ts.gid(_collision_tile(), collision=True)
        self.cells: dict[str, dict[tuple[int, int], int]] = {name: {} for name in self.tile_layers}
        self.solid: set[tuple[int, int]] = set()
        self.objects: dict[str, list[TiledObject]] = {name: [] for name in self.object_layers}

    def ch(self, x: int, y: int) -> str:
        return self.plan[y][x] if 0 <= x < self.w and 0 <= y < self.h else " "

    def floor_tile(self, ch: str, x: int, y: int) -> Canvas:
        return {
            ".": lambda: wood_floor(x, y),
            "d": lambda: wood_floor(x, y, threshold=True),
            "g": lambda: glass_door_track(x, y),
            "b": lambda: terracotta(x, y),
            "t": lambda: bath_tile(x, y),
            "k": lambda: hydraulic(x, y),
        }[ch]()

    def wall_tile(self, ch: str, x: int, y: int) -> Canvas:
        if ch == "R":
            kind = "corner" if (x, y) == (0, 0) else "left" if x == 0 else "top"
            return railing(kind)
        if ch == "E":
            half = 0 if self.ch(x - 1, y) != "E" else 1
            return front_door(half)
        if self.ch(x, y + 1) in self.floors:
            return wall_face(x, y)
        edges = "".join(
            side
            for side, (dx, dy) in (("l", (-1, 0)), ("r", (1, 0)), ("u", (0, -1)), ("d", (0, 1)))
            if self.ch(x + dx, y + dy) in self.floors
        )
        return wall_cap(edges)

    def build_shell(self) -> None:
        for y in range(self.h):
            for x in range(self.w):
                ch = self.ch(x, y)
                if ch == " ":
                    continue
                if ch in self.floors:
                    self.cells["Floor"][(x, y)] = self.ts.gid(self.floor_tile(ch, x, y))
                    continue
                self.solid.add((x, y))
                self.cells["Walls"][(x, y)] = self.ts.gid(self.wall_tile(ch, x, y))

    def place(self, sp: Sprite, x: int, y: int) -> None:
        grid = self.ts.sprite(sp.cv)
        for ty, row in enumerate(grid):
            for tx, gid in enumerate(row):
                c = (x + tx, y + ty)
                layer = "AbovePlayer" if ty < sp.above else sp.layer
                if gid:
                    if c in self.cells[layer]:
                        raise ValueError(f"{layer} already has a tile at {c}")
                    self.cells[layer][c] = gid
                if sp.solid(tx, ty):
                    self.solid.add(c)

    def zone(self, layer: str, name: str, type_: str, x: float, y: float, w: float, h: float, **props: object) -> None:
        self.objects[layer].append(TiledObject(name, type_, x * T, y * T, w * T, h * T, properties=dict(props)))

    def point(self, layer: str, name: str, type_: str, tx: float, ty: float, **props: object) -> None:
        """A point at the bottom-centre of tile (tx, ty): where a character's feet go."""
        self.objects[layer].append(
            TiledObject(name, type_, tx * T + T / 2, ty * T + T - 2, point=True, properties=dict(props))
        )

    def finalize(self) -> TileMap:
        tm = TileMap(self.w, self.h)
        tm.properties = {"title": self.title, "mapId": self.map_id, "defaultSpawn": "entrance"}
        for name in self.tile_layers:
            props: dict[str, object] = {}
            if name == "Collisions":
                props = {"collides": True}
            if name == "AbovePlayer":
                props = {"abovePlayer": True}
            layer = tm.tile_layer(name, visible=name != "Collisions", properties=props)
            src = {c: self.collision_gid for c in self.solid} if name == "Collisions" else self.cells[name]
            for (x, y), gid in src.items():
                assert layer.data is not None
                if 0 <= x < self.w and 0 <= y < self.h:
                    layer.data[y * self.w + x] = gid
        for name in self.object_layers:
            tm.object_layer(name, objects=self.objects[name])
        return tm


def _collision_tile() -> Canvas:
    cv = Canvas(T, T, (214, 69, 58, 150))
    cv.frame(0, 0, T, T, (120, 20, 20, 220))
    return cv


INTERACTIONS: list[tuple[str, str, tuple[float, float, float, float], str]] = [
    # id, displayName, (x, y, w, h) in tiles, fallback dialogue
    ("luis_wardrobe", "Guarda-roupa", (15, 1, 2, 6), "Roupas dobradas com carinho. Quase todas."),
    ("luis_mirror", "Espelho", (0, 10, 1, 3), "Um espelho redondo de madeira."),
    ("luis_television", "Televisão", (13, 5, 1, 4), "A televisão está desligada."),
    ("luis_sofa", "Sofá", (4, 5, 2, 4), "O sofá mais confortável de São Paulo."),
    ("luis_bed", "Cama", (24, 1, 2, 4), "A cama está arrumada. Mais ou menos."),
    ("luis_shower", "Chuveiro", (29, 5, 2, 4), "O chuveiro pinga de leve."),
    ("luis_fridge", "Geladeira", (15, 13, 2, 2), "A geladeira faz um zumbido simpático."),
    ("luis_stove", "Fogão", (23, 14, 2, 1), "Quatro bocas e muitas possibilidades."),
    ("luis_dining_table", "Mesa de jantar", (8, 13, 4, 4), "A mesa redonda da casa."),
    ("cat_food_bowl", "Pote de ração", (11, 11, 1, 1), "O pote de ração dos gatos."),
    ("cat_litter_box", "Caixa de areia", (1, 1, 2, 1), "A caixa de areia dos gatos."),
    ("luis_washing_machine", "Máquina de lavar", (28, 14, 1, 1), "A máquina de lavar descansa."),
    ("luis_sink", "Pia", (19, 14, 2, 1), "Alguns pratos esperam por um herói."),
    ("luis_toilet", "Vaso sanitário", (30, 11, 1, 1), "Tudo limpo por aqui."),
    ("luis_balcony", "Sacada", (3, 0, 11, 1), "A cidade lá fora."),
]

ROOMS = [
    ("sacada", "Sacada", (1, 1, 13, 2)),
    ("sala", "Sala", (1, 4, 13, 6)),
    ("jantar", "Sala de jantar", (1, 10, 13, 12)),
    ("quarto", "Quarto", (15, 1, 11, 8)),
    ("banheiro", "Banheiro", (27, 5, 4, 8)),
    ("cozinha", "Cozinha", (15, 14, 16, 8)),
]


def build_interior() -> tuple[Interior, TileMap]:
    it = Interior()
    it.build_shell()

    # Balcony: litter box in the upper-left corner, plants, string lights, a cat cushion.
    it.place(litter_box(), 1, 1)
    it.place(floor_plant(1, tall=False), 5, 1)
    it.place(floor_plant(2, tall=False), 13, 1)
    it.place(cushion(C["mustard"]), 9, 1)
    for x in range(3, 13):
        it.place(string_lights(), x, 0)

    # Living room: sofa on the left, TV on the opposite side, rug in between.
    it.place(floor_plant(3), 1, 3)
    it.place(bookshelf(), 1, 5)
    it.place(guitar(), 1, 8)
    it.place(floor_lamp(), 4, 3)
    it.place(sofa(), 4, 5)
    it.place(rug(4, 4, C["wine"], C["mustard"], C["cream"], "living"), 7, 5)
    it.place(tv_stand(), 13, 5)
    it.place(framed_picture("bat"), 2, 3)
    it.place(framed_picture("map"), 12, 3)

    # Dining area: round mirror on the left wall, round table with chairs, cat bowl.
    it.place(round_mirror(), 0, 10)
    it.place(cat_bowl(), 11, 11)
    it.place(rug(6, 5, C["teal"], C["cream"], C["mustard"], "dining"), 7, 13)
    it.place(round_table(), 9, 14)
    it.place(chair("right"), 8, 14)
    it.place(chair("left"), 11, 14)
    it.place(chair("down"), 9, 13)
    it.place(chair("up"), 10, 16)

    # Entrance (bottom-left).
    it.place(doormat(), 3, 21)
    it.place(shoe_rack(), 1, 21)
    it.place(floor_plant(4), 6, 20)

    # Bedroom: wardrobe on the left, bed on the right.
    it.place(wardrobe(), 15, 1)
    it.place(nightstand(), 23, 1)
    it.place(bed(), 24, 1)
    it.place(rug(3, 3, C["rose"], C["wine"], C["cream"], "bedroom"), 19, 4)
    it.place(floor_plant(5), 25, 7)
    it.place(window_face(True), 19, 0)
    it.place(window_face(False), 20, 0)
    it.place(framed_picture("heart"), 16, 9)
    it.place(framed_picture("paw"), 23, 9)

    # Bathroom: shower along the far right, toilet below, vanity.
    it.place(shower(), 29, 5)
    it.place(toilet(), 30, 11)
    it.place(vanity(), 27, 12)
    it.place(cushion(C["bath_acc"]), 28, 10)
    it.place(window_face(True), 28, 4)
    it.place(towel(), 30, 4)

    # Kitchen, left to right: fridge, sink, stove, washing machine.
    it.place(fridge(), 15, 13)
    it.place(counter(2, "fruit"), 17, 14)
    it.place(counter(2, "sink"), 19, 14)
    it.place(counter(2), 21, 14)
    it.place(counter(2, "stove"), 23, 14)
    it.place(counter(2), 25, 14)
    it.place(trash_can(), 27, 14)
    it.place(washing_machine(), 28, 14)
    it.place(laundry_basket(), 30, 14)
    it.place(kitchen_wall("cabinet"), 17, 13)
    it.place(kitchen_wall("tiles"), 19, 13)
    it.place(kitchen_wall("cabinet"), 21, 13)
    it.place(kitchen_wall("hood"), 23, 13)
    it.place(kitchen_wall("cabinet"), 25, 13)
    it.place(kitchen_wall("shelf"), 28, 13)
    it.place(floor_plant(6), 30, 20)

    # --- objects -------------------------------------------------------------------
    for room_id, name, (x, y, w, h) in ROOMS:
        it.zone("Rooms", name, "location", x, y, w, h, locationId=room_id, displayName=name, subtitle="")
    for iid, name, (x, y, w, h), dialogue in INTERACTIONS:
        it.zone("Interactive", iid, "interactable", x, y, w, h, interactionId=iid, locationId="luis_apartment", displayName=name, dialogue=dialogue)

    it.zone(
        "Entrances",
        "luis_apartment_exit",
        "entrance",
        3,
        22,
        2,
        1,
        locationId="luis_apartment",
        displayName="Porta de entrada",
        dialogue="De volta para o Residencial Up Club.",
        targetScene="overworld",
        targetSpawn="luis_apartment",
    )
    it.zone("Transitions", "to_overworld", "scene_transition", 3, 22, 2, 1, locationId="luis_apartment", targetScene="overworld", targetSpawn="luis_apartment", enabled=True)
    it.objects["Spawns"].append(
        TiledObject("entrance", "spawn", 4 * T, 20 * T + T / 2, point=True, properties={"locationId": "luis_apartment", "facing": "up", "default": True})
    )
    it.point("Spawns", "bedroom", "spawn", 20, 7, locationId="luis_apartment", facing="down", default=False)

    it.point("NPCs", "tocheco", "npc", 7, 11, characterId="tocheco", facing="right", behavior="cat", wanderRadius=72)
    it.point("NPCs", "virgilio", "npc", 20, 6, characterId="virgilio", facing="left", behavior="cat", wanderRadius=64)
    it.point("NPCs", "babi_visit", "npc", 6, 12, characterId="babi", facing="left", behavior="idle", wanderRadius=0, visitOnly=True)

    seats = [
        ("sofa_luis", 5, 6, "right", "sit", "luis", "luis_sofa"),
        ("sofa_babi", 5, 7, "right", "sit", "babi", "luis_sofa"),
        ("bed_luis", 24, 1, "down", "lie", "luis", "luis_bed"),
        ("bed_babi", 25, 1, "down", "lie", "babi", "luis_bed"),
        ("table_luis", 8, 14, "right", "sit", "luis", "luis_dining_table"),
        ("table_babi", 11, 14, "left", "sit", "babi", "luis_dining_table"),
        ("balcony_luis", 7, 1, "up", "stand", "luis", "luis_balcony"),
        ("balcony_babi", 8, 1, "up", "stand", "babi", "luis_balcony"),
    ]
    for seat_id, x, y, facing, pose, occupant, furniture in seats:
        it.point("Seats", seat_id, "seat", x, y, seatId=seat_id, facing=facing, pose=pose, occupant=occupant, interactionId=furniture)

    cat_spots = [
        ("sofa_cat", 5, 5, "rest", "sofa", True),
        ("bed_cat", 25, 4, "sleep", "bed", True),
        ("balcony_cushion", 9, 1, "sleep", "balcony", False),
        ("bowl_left", 10, 11, "eat", "bowl", False),
        ("bowl_right", 12, 11, "eat", "bowl", False),
        ("living_rug", 9, 7, "rest", "sofa", False),
        ("bedroom_rug", 20, 5, "rest", "bed", False),
        ("bath_mat", 28, 10, "rest", "bathroom", False),
    ]
    for spot_id, x, y, kind, near, on_furniture in cat_spots:
        it.point("CatSpots", spot_id, "cat_spot", x, y, spotId=spot_id, kind=kind, near=near, onFurniture=on_furniture)

    return it, it.finalize()
