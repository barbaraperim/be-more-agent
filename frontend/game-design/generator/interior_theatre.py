"""Théâtre des Vampires (`theatre_vampires`): tiles, furniture and the Tiled map.

The stage of the secret mission "Entrevista com Luís, o Vampiro" (docs/theatre.md). One map,
five connected places, an original 1940s Parisian theatre in pixel art (not a real building):

    north    the dressing room Claudia and Madeleine share (west), the props room of the
             backstage (centre) and Lestat's dressing room (east)
    middle   the backstage corridor behind the backdrop, with the wings on both sides and a
             locked emergency door in the east wall
    centre   the stage: dark boards, a red velvet backdrop and valance, footlights, the trial's
             set (Santiago's lectern, the witness stand, the bench of the accused)
    south    the stalls: red velvet seats, a centre aisle with a runner, the main doors

Plan characters, one per tile:

    #  wall          .  backstage boards       c  dressing-room carpet   l  Lestat's carpet
    s  stage boards  B  backdrop (velvet)      e  stage lip (footlights) S  stage steps
    a  stalls carpet r  aisle runner           d  doorway                E  emergency door
    M  main doors

Every sprite is original pixel art. Nothing here is taken from the books or the series.
"""

from __future__ import annotations

import random

from interior import Interior
from pixel import Canvas, Color, rgb, shade
from sprites import Sprite
from tiled_io import TILE, TiledObject, TileMap

MAP_ID = "theatre_vampires"
T = TILE

PLAN = [
    "##################################",  # 0
    "##################################",  # 1
    "#ccccccccc#............#lllllllll#",  # 2
    "#ccccccccc#............#lllllllll#",  # 3
    "#ccccccccc#............#lllllllll#",  # 4
    "#ccccccccc#............#lllllllll#",  # 5
    "#ccccccccc#............#lllllllll#",  # 6
    "#ccccccccc#............#lllllllll#",  # 7
    "#####dd######........######dd#####",  # 8
    "#................................E",  # 9
    "#................................E",  # 10
    "#...BBBBBBBBBBBBBBBBBBBBBBBBBB...#",  # 11
    "#...ssssssssssssssssssssssssss...#",  # 12
    "#...ssssssssssssssssssssssssss...#",  # 13
    "#...ssssssssssssssssssssssssss...#",  # 14
    "#...ssssssssssssssssssssssssss...#",  # 15
    "#...ssssssssssssssssssssssssss...#",  # 16
    "#...ssssssssssssssssssssssssss...#",  # 17
    "#...ssssssssssssssssssssssssss...#",  # 18
    "#...ssssssssssssssssssssssssss...#",  # 19
    "####eeeeeeeeeeeSSSSeeeeeeeeeee####",  # 20
    "#aaaaaaaaaaaaarrrrrraaaaaaaaaaaaa#",  # 21
    "#aaaaaaaaaaaaarrrrrraaaaaaaaaaaaa#",  # 22
    "#aaaaaaaaaaaaarrrrrraaaaaaaaaaaaa#",  # 23
    "#aaaaaaaaaaaaarrrrrraaaaaaaaaaaaa#",  # 24
    "#aaaaaaaaaaaaarrrrrraaaaaaaaaaaaa#",  # 25
    "#aaaaaaaaaaaaarrrrrraaaaaaaaaaaaa#",  # 26
    "#aaaaaaaaaaaaarrrrrraaaaaaaaaaaaa#",  # 27
    "#aaaaaaaaaaaaarrrrrraaaaaaaaaaaaa#",  # 28
    "#aaaaaaaaaaaaarrrrrraaaaaaaaaaaaa#",  # 29
    "#aaaaaaaaaaaaarrrrrraaaaaaaaaaaaa#",  # 30
    "#aaaaaaaaaaaaarrrrrraaaaaaaaaaaaa#",  # 31
    "###############MMMM###############",  # 32
]
W, H = len(PLAN[0]), len(PLAN)
assert all(len(row) == W for row in PLAN), [len(r) for r in PLAN]

FLOORS = set(".clsSard")
TILE_LAYERS = ["Floor", "Walls", "Furniture", "Decorations", "AbovePlayer", "Collisions"]
OBJECT_LAYERS = ["Areas", "Interactive", "Entrances", "Transitions", "Spawns", "NPCs", "Stage", "Audience", "Lighting"]

# --- palette: velvet reds, dark woods, old gold, candlelight -------------------------------------
P = {
    "wood": rgb("4a2f24"),
    "wood_l": rgb("5c3b2c"),
    "wood_d": rgb("37221a"),
    "seam": rgb("2b1a14"),
    "stage": rgb("6b4630"),
    "stage_l": rgb("7d5438"),
    "stage_d": rgb("553623"),
    "velvet": rgb("8e1b26"),
    "velvet_l": rgb("b02a33"),
    "velvet_d": rgb("62101a"),
    "velvet_dd": rgb("460b13"),
    "gold": rgb("c99a3e"),
    "gold_l": rgb("e8c46a"),
    "gold_d": rgb("8f6a28"),
    "paper": rgb("efe4c8"),
    "paper_d": rgb("cdbf9c"),
    "ink": rgb("2a2230"),
    "wall": rgb("3a1c2c"),
    "wall_l": rgb("4c263a"),
    "wall_d": rgb("2a1220"),
    "cap": rgb("1d1219"),
    "cap_l": rgb("33202b"),
    "carpet": rgb("5a1d2a"),
    "carpet_l": rgb("6b2633"),
    "lcarpet": rgb("651320"),
    "lcarpet_l": rgb("7a1a28"),
    "stalls": rgb("3d151b"),
    "stalls_l": rgb("4a1a21"),
    "black": rgb("141016"),
    "iron": rgb("4a4a52"),
    "iron_l": rgb("6a6a74"),
    "iron_d": rgb("2e2e35"),
    "glass": rgb("b9c7d6"),
    "glass_l": rgb("e1e9f0"),
    "bulb": rgb("ffe7a3"),
    "flame": rgb("ffcf5a"),
    "flame_l": rgb("fff2c0"),
    "wax": rgb("efe3cf"),
    "green": rgb("3f7a4a"),
    "teal": rgb("2f5d66"),
    "purple": rgb("5b3a78"),
    "cream": rgb("eadbbd"),
    "skin": rgb("efd9c9"),
    "hair": rgb("2a1d1a"),
}
SHADOW: Color = (10, 4, 8, 90)


def _rng(*key: object) -> random.Random:
    return random.Random(":".join(map(str, key)))


# --- floors ------------------------------------------------------------------------------------
def planks(x: int, y: int, base: Color, light: Color, dark: Color, seam: Color, rows: int = 4) -> Canvas:
    """Horizontal boards `16 / rows` px tall with staggered end seams and a little grain."""
    cv = Canvas(T, T, base)
    rng = _rng("planks", base, x, y)
    h = T // rows
    for r in range(rows):
        yy = r * h
        cv.hline(0, yy + h - 1, T, seam)
        cv.hline(0, yy, T, light)
        end = (x * 7 + y * 3 + r * 5) % 16
        cv.vline(end, yy, h, seam)
        cv.speckle(rng, 0, yy + 1, T, h - 2, (dark, light), 4)
    return cv


def backstage_floor(x: int, y: int) -> Canvas:
    return planks(x, y, P["wood"], P["wood_l"], P["wood_d"], P["seam"])


def stage_floor(x: int, y: int) -> Canvas:
    cv = planks(x, y, P["stage"], P["stage_l"], P["stage_d"], shade(P["stage_d"], 0.8))
    # Spike marks: little gold crosses where the actors stand.
    if (x, y) in {(13, 17), (16, 17), (11, 17), (22, 16), (17, 14)}:
        cv.hline(5, 8, 6, P["gold_l"])
        cv.vline(8, 5, 6, P["gold_l"])
    return cv


def carpet(x: int, y: int, base: Color, light: Color, accent: Color) -> Canvas:
    cv = Canvas(T, T, base)
    rng = _rng("carpet", base, x, y)
    cv.speckle(rng, 0, 0, T, T, (light,), 14)
    # A small diamond lattice, offset every other tile.
    for k in range(T):
        if (k + x * 3) % 8 == 0:
            for d in range(-1, 2):
                cv.px(k + d, 8 + abs(d) - 1, accent)
    cv.px(4, 4, accent)
    cv.px(12, 12, accent)
    return cv


def stalls_floor(x: int, y: int) -> Canvas:
    cv = Canvas(T, T, P["stalls"])
    cv.speckle(_rng("stalls", x, y), 0, 0, T, T, (P["stalls_l"], shade(P["stalls"], 0.85)), 18)
    return cv


def runner(x: int, y: int) -> Canvas:
    """The centre aisle: a velvet runner with gold borders at its edges."""
    cv = Canvas(T, T, P["velvet_d"])
    cv.speckle(_rng("runner", x, y), 0, 0, T, T, (P["velvet"],), 16)
    if x == 14:
        cv.vline(2, 0, T, P["gold_d"])
        cv.vline(3, 0, T, P["gold"])
    if x == 19:
        cv.vline(12, 0, T, P["gold"])
        cv.vline(13, 0, T, P["gold_d"])
    if x == 13 or x == 20:
        cv = stalls_floor(x, y)
    return cv


def steps(x: int, y: int) -> Canvas:
    cv = Canvas(T, T, P["stage_d"])
    for k in range(0, T, 4):
        cv.hline(0, k, T, P["stage_l"])
        cv.hline(0, k + 3, T, shade(P["stage_d"], 0.7))
    return cv


def doorway(x: int, y: int) -> Canvas:
    cv = backstage_floor(x, y)
    cv.hline(0, 0, T, P["gold_d"])
    return cv


# --- walls -------------------------------------------------------------------------------------
def damask(cv: Canvas, x: int, y0: int, h: int, tx: int) -> None:
    """Dark wallpaper with a repeating fleur motif."""
    cv.rect(0, y0, T, h, P["wall"])
    for yy in range(y0, y0 + h):
        for xx in range(T):
            if (xx + tx * T) % 8 == 4 and (yy % 8) in (2, 3, 4):
                cv.px(xx, yy, P["wall_l"])
            if (xx + tx * T) % 8 == 0 and (yy % 8) in (6, 7):
                cv.px(xx, yy, P["wall_d"])


def wall_upper(x: int, y: int) -> Canvas:
    cv = Canvas(T, T)
    damask(cv, x, 0, T, x)
    cv.hline(0, 0, T, P["gold_d"])
    cv.hline(0, 1, T, P["gold"])
    cv.hline(0, 2, T, P["wall_d"])
    return cv


def wall_lower(x: int, y: int) -> Canvas:
    cv = Canvas(T, T)
    damask(cv, x, 0, 8, x)
    cv.hline(0, 8, T, P["gold_d"])
    cv.rect(0, 9, T, 6, P["wood_d"])
    cv.vline((x * 5) % 12 + 2, 10, 4, P["wood"])
    cv.hline(0, 15, T, P["black"])
    return cv


def wall_cap(edges: str) -> Canvas:
    cv = Canvas(T, T, P["cap"])
    if "l" in edges:
        cv.vline(0, 0, T, P["cap_l"])
    if "r" in edges:
        cv.vline(T - 1, 0, T, P["cap_l"])
    if "u" in edges:
        cv.hline(0, 0, T, P["cap_l"])
    if "d" in edges:
        cv.hline(0, T - 1, T, P["cap_l"])
    return cv


def backdrop(x: int, y: int) -> Canvas:
    """The velvet backdrop: vertical folds with a gold fringe at the bottom."""
    cv = Canvas(T, T, P["velvet"])
    for xx in range(T):
        k = (xx + x * T) % 8
        c = P["velvet_l"] if k in (1, 2) else P["velvet_dd"] if k == 6 else P["velvet_d"] if k in (5, 7) else P["velvet"]
        cv.vline(xx, 0, T, c)
    cv.hline(0, 13, T, P["gold"])
    for xx in range(0, T, 2):
        cv.px(xx, 14, P["gold_l"])
        cv.px(xx + 1, 15, P["gold_d"])
    return cv


def stage_lip(x: int, y: int) -> Canvas:
    """The front of the stage seen from above: the boards' edge, a dark apron and footlights."""
    cv = Canvas(T, T, P["black"])
    cv.rect(0, 0, T, 4, P["stage"])
    cv.hline(0, 3, T, P["stage_d"])
    cv.rect(0, 4, T, 3, P["gold_d"])
    for xx in (4, 11):
        cv.rect(xx, 4, 2, 2, P["bulb"])
        cv.px(xx, 4, rgb("ffffff"))
    cv.rect(0, 7, T, 9, P["wood_d"])
    cv.hline(0, 15, T, P["black"])
    return cv


def emergency_door(half: int) -> Canvas:
    """An iron side door in the east wall (two tiles, top and bottom)."""
    cv = Canvas(T, T, P["cap"])
    cv.rect(3, 0, 10, T, P["iron"])
    cv.vline(3, 0, T, P["iron_l"])
    cv.vline(12, 0, T, P["iron_d"])
    for yy in (2, 13):
        cv.px(5, yy, P["iron_l"])
        cv.px(10, yy, P["iron_l"])
    if half == 0:
        cv.rect(4, 1, 8, 4, P["green"])
        cv.hline(5, 3, 6, rgb("bff0c4"))
    else:
        cv.rect(4, 5, 2, 3, P["gold"])  # the lock
        cv.px(4, 6, P["black"])
    return cv


def main_door(x: int) -> Canvas:
    """The double doors at the back of the stalls (south wall), seen from inside."""
    left = x in (15, 17)
    cv = Canvas(T, T, P["wood_d"])
    cv.rect(1 if left else 0, 0, 15, 14, P["wood_l"])
    cv.frame(2 if left else 1, 2, 12, 10, P["wood_d"])
    cv.rect(3 if left else 2, 3, 10, 8, P["wood"])
    if x in (16, 17):
        cv.rect(13 if x == 16 else 1, 6, 2, 3, P["gold_l"])
    cv.hline(0, 14, T, P["gold_d"])
    cv.hline(0, 15, T, P["black"])
    return cv


# --- furniture and props (original pixel art) -----------------------------------------------------
def candle(cv: Canvas, x: int, y: int) -> None:
    cv.rect(x, y, 2, 4, P["wax"])
    cv.px(x, y - 1, P["flame_l"])
    cv.px(x + 1, y - 1, P["flame"])
    cv.px(x, y - 2, P["flame"])


def candelabra() -> Sprite:
    cv = Canvas(T, 2 * T)
    cv.rect(7, 10, 2, 18, P["gold_d"])
    cv.hline(2, 12, 12, P["gold"])
    cv.vline(2, 10, 3, P["gold"])
    cv.vline(13, 10, 3, P["gold"])
    for x in (1, 7, 12):
        candle(cv, x, 6 if x == 7 else 7)
    cv.rect(4, 27, 8, 3, P["gold"])
    cv.hline(4, 29, 8, P["gold_d"])
    return Sprite(cv, above=1, collide=["", "#"])


def vanity() -> Sprite:
    """A dressing table: a bulb-framed mirror on the wall and the table under it (2×2)."""
    cv = Canvas(2 * T, 2 * T)
    cv.rect(3, 2, 26, 13, P["gold_d"])
    cv.rect(5, 4, 22, 9, P["glass"])
    cv.line(7, 11, 12, 6, P["glass_l"])
    for x in range(4, 29, 4):
        cv.rect(x, 1, 2, 2, P["bulb"])
        cv.rect(x, 14, 2, 1, P["bulb"])
    cv.rect(1, 17, 30, 9, P["wood_l"])
    cv.hline(1, 17, 30, P["stage_l"])
    cv.rect(2, 26, 3, 5, P["wood_d"])
    cv.rect(27, 26, 3, 5, P["wood_d"])
    # Powder, a lipstick, a comb.
    cv.rect(6, 19, 4, 3, P["paper"])
    cv.rect(13, 18, 1, 3, P["velvet_l"])
    cv.rect(18, 20, 6, 1, P["ink"])
    return Sprite(cv, above=0, collide=["##", "##"], layer="Furniture")


def cheval_mirror() -> Sprite:
    """The ornate standing mirror in the shared dressing room (1×2)."""
    cv = Canvas(T, 2 * T)
    cv.ellipse(2, 1, 12, 20, P["gold"])
    cv.ellipse(4, 3, 8, 16, P["glass"])
    cv.line(6, 14, 9, 6, P["glass_l"])
    cv.px(7, 0, P["gold_l"])
    cv.rect(7, 21, 2, 7, P["gold_d"])
    cv.hline(3, 28, 10, P["gold"])
    cv.hline(3, 29, 10, P["gold_d"])
    return Sprite(cv, above=1, collide=["", "#"])


def costume_rack(seed: int) -> Sprite:
    """A rail of costumes: capes, a gown, a coat (2×2)."""
    cv = Canvas(2 * T, 2 * T)
    cv.hline(1, 3, 30, P["iron_l"])
    cv.vline(1, 3, 26, P["iron"])
    cv.vline(30, 3, 26, P["iron"])
    colors = [P["velvet"], P["purple"], P["teal"], P["black"], P["cream"], P["velvet_d"]]
    rng = random.Random(seed)
    x = 3
    while x < 28:
        c = rng.choice(colors)
        w = rng.randint(3, 5)
        cv.rect(x, 4, w, rng.randint(16, 22), c)
        cv.vline(x, 4, 18, shade(c, 1.25))
        cv.px(x + w // 2, 3, P["gold"])
        x += w
    cv.hline(0, 29, 32, P["iron_d"])
    return Sprite(cv, above=1, collide=["", "##"])


def folding_screen() -> Sprite:
    cv = Canvas(2 * T, 2 * T)
    for k, x in enumerate((1, 11, 21)):
        cv.rect(x, 2, 10, 26, P["wood_l"] if k % 2 == 0 else P["wood"])
        cv.rect(x + 2, 5, 6, 18, P["cream"] if k != 1 else P["paper_d"])
        cv.vline(x, 2, 26, P["wood_d"])
    # Painted roses.
    for x, y in ((5, 10), (25, 14), (15, 8)):
        cv.rect(x, y, 2, 2, P["velvet_l"])
    return Sprite(cv, above=1, collide=["", "##"])


def trunk() -> Sprite:
    cv = Canvas(2 * T, T)
    cv.rect(1, 3, 30, 12, P["wood_l"])
    cv.rect(1, 3, 30, 4, P["wood"])
    cv.hline(1, 7, 30, P["gold_d"])
    for x in (4, 26):
        cv.vline(x, 3, 12, P["gold_d"])
    cv.rect(15, 8, 2, 3, P["gold_l"])
    # A mask peeking out.
    cv.rect(20, 1, 6, 3, P["paper"])
    cv.px(21, 2, P["ink"])
    cv.px(24, 2, P["ink"])
    return Sprite(cv, collide=["##"])


def wall_mirror_gold() -> Sprite:
    """Lestat's enormous gilded mirror on the wall and his table under it (2×2)."""
    cv = Canvas(2 * T, 2 * T)
    cv.rect(2, 0, 28, 16, P["gold"])
    cv.rect(1, 2, 30, 12, P["gold_d"])
    cv.rect(4, 2, 24, 12, P["glass"])
    cv.line(6, 12, 13, 4, P["glass_l"])
    cv.line(9, 13, 16, 5, P["glass_l"])
    for x in (2, 15, 29):
        cv.px(x, 0, P["gold_l"])
    cv.rect(0, 17, 32, 8, P["gold_d"])
    cv.rect(1, 18, 30, 6, P["velvet_d"])
    cv.rect(2, 25, 2, 6, P["gold_d"])
    cv.rect(28, 25, 2, 6, P["gold_d"])
    # A hairbrush and a vial of cologne.
    cv.rect(7, 19, 6, 2, P["gold_l"])
    cv.rect(22, 18, 2, 4, P["glass_l"])
    return Sprite(cv, above=0, collide=["##", "##"], layer="Furniture")


def portrait() -> Sprite:
    """A framed portrait on the wall (2×2): a dark-haired man in a dark coat."""
    cv = Canvas(2 * T, 2 * T)
    cv.rect(4, 1, 24, 28, P["gold"])
    cv.frame(4, 1, 24, 28, P["gold_d"])
    cv.rect(7, 4, 18, 22, rgb("2b2b3a"))
    cv.ellipse(12, 8, 8, 9, P["skin"])
    cv.rect(11, 6, 10, 4, P["hair"])
    cv.px(11, 10, P["hair"])
    cv.px(20, 10, P["hair"])
    cv.px(14, 12, P["green"])
    cv.px(17, 12, P["green"])
    cv.rect(9, 18, 14, 8, rgb("3b2a22"))
    cv.rect(14, 18, 4, 4, P["cream"])
    return Sprite(cv, above=0, collide=[], layer="Decorations")


def chaise() -> Sprite:
    cv = Canvas(3 * T, 2 * T)
    cv.rect(2, 12, 44, 12, P["velvet"])
    cv.rect(2, 12, 44, 3, P["velvet_l"])
    cv.rect(2, 4, 10, 20, P["velvet_d"])
    cv.ellipse(1, 2, 12, 8, P["velvet"])
    for x in (4, 42):
        cv.rect(x, 24, 2, 5, P["gold_d"])
    cv.hline(2, 23, 44, P["gold"])
    # A dropped glove.
    cv.rect(30, 14, 4, 2, P["cream"])
    return Sprite(cv, above=0, collide=["###", "###"])


def small_table(item: str) -> Sprite:
    cv = Canvas(T, T)
    cv.rect(2, 4, 12, 6, P["wood_l"])
    cv.hline(2, 4, 12, P["stage_l"])
    cv.rect(3, 10, 2, 5, P["wood_d"])
    cv.rect(11, 10, 2, 5, P["wood_d"])
    if item == "note":
        cv.rect(5, 5, 6, 4, P["paper"])
        cv.hline(6, 6, 4, P["ink"])
        cv.px(10, 5, P["velvet"])
    return Sprite(cv, collide=["#"])


def mask_shelf() -> Sprite:
    """Shelves of theatre masks on the wall, crates under them (2×2)."""
    cv = Canvas(2 * T, 2 * T)
    for y in (6, 14):
        cv.hline(1, y, 30, P["wood_l"])
        cv.hline(1, y + 1, 30, P["wood_d"])
    faces = [(3, 0, P["paper"]), (11, 0, P["gold"]), (20, 0, P["velvet_l"]), (6, 8, P["cream"]), (16, 8, P["paper"]), (24, 8, P["purple"])]
    for x, y, c in faces:
        cv.ellipse(x, y, 6, 6, c)
        cv.px(x + 1, y + 2, P["ink"])
        cv.px(x + 4, y + 2, P["ink"])
        cv.hline(x + 2, y + 4, 2, P["ink"])
    cv.rect(2, 18, 13, 12, P["wood"])
    cv.frame(2, 18, 13, 12, P["wood_d"])
    cv.rect(17, 20, 13, 10, P["wood_l"])
    cv.frame(17, 20, 13, 10, P["wood_d"])
    return Sprite(cv, above=0, collide=["##", "##"], layer="Furniture")


def script_table() -> Sprite:
    """The props room's work table, with a bound script and loose pages (3×1)."""
    cv = Canvas(3 * T, T)
    cv.rect(1, 2, 46, 8, P["wood_l"])
    cv.hline(1, 2, 46, P["stage_l"])
    cv.rect(2, 10, 2, 6, P["wood_d"])
    cv.rect(44, 10, 2, 6, P["wood_d"])
    cv.rect(8, 3, 9, 6, P["velvet_d"])  # the bound script
    cv.rect(9, 4, 7, 4, P["paper"])
    cv.hline(10, 5, 5, P["ink"])
    for x in (24, 30, 36):
        cv.rect(x, 3 + (x % 3), 5, 4, P["paper"])
    cv.rect(41, 4, 1, 4, P["ink"])  # a quill
    return Sprite(cv, collide=["###"])


def poster(kind: int) -> Sprite:
    """A show poster on the wall (1×2)."""
    cv = Canvas(T, 2 * T)
    bg = [P["velvet"], P["teal"], P["purple"]][kind % 3]
    cv.rect(1, 3, 14, 24, P["paper"])
    cv.rect(2, 4, 12, 22, bg)
    cv.rect(4, 7, 8, 1, P["gold_l"])
    cv.ellipse(5, 10, 6, 7, P["paper"])
    cv.px(6, 12, P["ink"])
    cv.px(9, 12, P["ink"])
    if kind % 3 == 0:  # fangs
        cv.px(7, 15, rgb("ffffff"))
        cv.px(8, 15, rgb("ffffff"))
    cv.rect(4, 20, 8, 1, P["gold"])
    cv.rect(5, 22, 6, 1, P["paper_d"])
    return Sprite(cv, collide=[], layer="Decorations")


def rigging() -> Sprite:
    cv = Canvas(T, 2 * T)
    for x in (4, 8, 11):
        cv.vline(x, 0, 30, P["paper_d"])
    cv.rect(3, 24, 10, 4, P["wood_l"])
    cv.ellipse(5, 14, 6, 6, P["paper_d"])
    return Sprite(cv, collide=[], layer="Decorations")


def clipboard_stand() -> Sprite:
    cv = Canvas(T, 2 * T)
    cv.rect(7, 14, 2, 14, P["iron"])
    cv.hline(4, 28, 8, P["iron_d"])
    cv.rect(3, 4, 10, 12, P["wood_l"])
    cv.rect(4, 6, 8, 9, P["paper"])
    cv.rect(6, 3, 4, 2, P["iron_l"])
    for y in (8, 10, 12):
        cv.hline(5, y, 6, P["ink"])
    return Sprite(cv, above=1, collide=["", "#"])


def wing_curtain() -> Sprite:
    """A hanging velvet curtain in the east wing (1×2): something hangs behind it."""
    cv = Canvas(T, 2 * T)
    for xx in range(T):
        c = P["velvet_l"] if xx % 5 == 1 else P["velvet_d"] if xx % 5 == 4 else P["velvet"]
        cv.vline(xx, 0, 30, c)
    cv.hline(0, 0, T, P["gold"])
    cv.ellipse(2, 26, 12, 4, P["velvet_d"])
    return Sprite(cv, above=2, collide=[])


def lectern() -> Sprite:
    """Santiago's lectern, centre stage (2×2)."""
    cv = Canvas(2 * T, 2 * T)
    cv.rect(4, 6, 24, 6, P["wood_l"])
    cv.hline(4, 6, 24, P["gold"])
    cv.rect(8, 12, 16, 18, P["wood"])
    cv.rect(10, 14, 12, 14, P["velvet_d"])
    cv.rect(14, 18, 4, 4, P["gold"])
    cv.rect(13, 3, 6, 3, P["paper"])  # his own copy of the script
    return Sprite(cv, above=1, collide=["", "##"])


def witness_stand() -> Sprite:
    cv = Canvas(2 * T, 2 * T)
    cv.rect(2, 10, 28, 4, P["wood_l"])
    cv.hline(2, 10, 28, P["gold"])
    cv.rect(4, 14, 24, 15, P["wood"])
    cv.frame(4, 14, 24, 15, P["wood_d"])
    cv.rect(14, 18, 4, 6, P["gold_d"])
    return Sprite(cv, above=1, collide=["", "##"])


def bench() -> Sprite:
    """The bench of the accused (velvet, of course) (3×1)."""
    cv = Canvas(3 * T, T)
    cv.rect(1, 2, 46, 6, P["velvet"])
    cv.hline(1, 2, 46, P["velvet_l"])
    cv.rect(1, 8, 46, 3, P["wood"])
    for x in (2, 23, 44):
        cv.rect(x, 11, 2, 5, P["wood_d"])
    return Sprite(cv, collide=["###"])


def seat(card: bool = False) -> Sprite:
    """A velvet seat in the stalls, seen from behind-above (1×1)."""
    cv = Canvas(T, T)
    cv.rect(2, 1, 12, 7, P["velvet"])
    cv.hline(2, 1, 12, P["velvet_l"])
    cv.rect(1, 8, 14, 5, P["velvet_d"])
    cv.rect(1, 13, 2, 3, P["gold_d"])
    cv.rect(13, 13, 2, 3, P["gold_d"])
    if card:
        cv.rect(5, 9, 6, 3, P["paper"])
        cv.px(6, 10, P["ink"])
        cv.px(9, 10, P["velvet_l"])
    return Sprite(cv, collide=["#"], layer="Furniture")


def sconce() -> Sprite:
    cv = Canvas(T, T)
    cv.rect(6, 8, 4, 6, P["gold_d"])
    candle(cv, 7, 5)
    return Sprite(cv, collide=[], layer="Decorations")


def valance(x: int) -> Canvas:
    """The velvet valance hung across the top of the stage, over the actors."""
    cv = Canvas(T, T)
    cv.rect(0, 0, T, 5, P["velvet"])
    cv.hline(0, 0, T, P["velvet_d"])
    for xx in range(T):
        if (xx + x * T) % 8 < 4:
            cv.px(xx, 5, P["velvet"])
    cv.hline(0, 4, T, P["gold"])
    for xx in range(0, T, 2):
        cv.px(xx, 6 if (xx + x * T) % 8 < 4 else 5, P["gold_l"])
    return cv


# --- the map -----------------------------------------------------------------------------------
class TheatreMap(Interior):
    floors = FLOORS
    tile_layers = TILE_LAYERS
    object_layers = OBJECT_LAYERS

    def floor_tile(self, ch: str, x: int, y: int) -> Canvas:
        return {
            ".": lambda: backstage_floor(x, y),
            "d": lambda: doorway(x, y),
            "c": lambda: carpet(x, y, P["carpet"], P["carpet_l"], rgb("7a3442")),
            "l": lambda: carpet(x, y, P["lcarpet"], P["lcarpet_l"], P["gold_d"]),
            "s": lambda: stage_floor(x, y),
            "S": lambda: steps(x, y),
            "a": lambda: stalls_floor(x, y),
            "r": lambda: runner(x, y),
        }[ch]()

    def wall_tile(self, ch: str, x: int, y: int) -> Canvas:
        if ch == "B":
            return backdrop(x, y)
        if ch == "e":
            return stage_lip(x, y)
        if ch == "E":
            return emergency_door(0 if self.ch(x, y - 1) != "E" else 1)
        if ch == "M":
            return main_door(x)
        below = self.ch(x, y + 1)
        if below in self.floors:
            return wall_lower(x, y)
        if below == "#" and self.ch(x, y + 2) in self.floors and y + 1 < self.h:
            return wall_upper(x, y)
        edges = "".join(
            side
            for side, (dx, dy) in (("l", (-1, 0)), ("r", (1, 0)), ("u", (0, -1)), ("d", (0, 1)))
            if self.ch(x + dx, y + dy) in self.floors
        )
        return wall_cap(edges)


# Interactive zones: (id, variant, name, (x, y, w, h) in tiles, fallback line).
INTERACTIONS: list[tuple[str, str | None, str, tuple[float, float, float, float], str]] = [
    # The shared dressing room.
    ("theatre_mirror", None, "Espelho", (3, 5, 1, 2), "Um espelho de moldura dourada."),
    ("theatre_evidence", "pagina_rasgada", "Atrás dos figurinos", (1, 7, 2, 1), "Figurinos pendurados."),
    ("theatre_prop", "costumes", "Figurinos", (1, 5, 2, 2), "Figurinos."),
    ("theatre_prop", "vanity", "Penteadeira", (2, 1, 2, 2), "Uma penteadeira."),
    ("theatre_prop", "vanity", "Penteadeira", (7, 1, 2, 2), "Uma penteadeira."),
    # The props room (backstage).
    ("theatre_evidence", "roteiro", "Mesa de trabalho", (13, 4, 3, 1), "Uma mesa com papéis."),
    ("theatre_prop", "masks", "Máscaras", (11, 1, 2, 2), "Máscaras."),
    ("theatre_prop", "posters", "Cartazes", (16, 0, 4, 2), "Cartazes."),
    # The wings and the corridor.
    ("theatre_evidence", "lista_producao", "Prancheta", (2, 11, 1, 2), "Uma prancheta."),
    ("theatre_evidence", "chave_emergencia", "Cortina", (31, 11, 1, 2), "Uma cortina pesada."),
    ("theatre_emergency", None, "Porta de emergência", (33, 9, 1, 2), "Uma porta de ferro."),
    # Lestat's dressing room.
    ("theatre_evidence", "retrato_louis", "Retrato", (25, 0, 2, 3), "Um retrato."),
    ("theatre_evidence", "bilhete_lestat", "Mesinha", (31, 2, 1, 1), "Uma mesinha."),
    ("theatre_prop", "lestat_mirror", "Espelho de Lestat", (29, 1, 2, 2), "Um espelho enorme."),
    ("theatre_prop", "chaise", "Divã", (24, 5, 3, 2), "Um divã."),
    # The stage and the stalls.
    ("theatre_stage", None, "Palco", (13, 15, 8, 3), "O palco."),
    ("theatre_prop", "stage_props", "Banco dos réus", (10, 15, 3, 1), "Um banco."),
    ("theatre_evidence", "instrucoes_plateia", "Poltrona", (13, 23, 1, 1), "Uma poltrona."),
    ("theatre_prop", "seats", "Poltronas", (20, 25, 1, 1), "Poltronas."),
    ("theatre_prop", "candelabra", "Candelabro", (9, 2, 1, 2), "Um candelabro."),
    ("theatre_main_doors", None, "Portas principais", (15, 31, 4, 2), "As portas do teatro."),
]

AREAS = [
    ("camarim", "Camarim", (1, 2, 9, 6)),
    ("camarim_lestat", "Camarim de Lestat", (24, 2, 9, 6)),
    ("bastidores", "Bastidores", (11, 2, 12, 9)),
    ("bastidores_corredor", "Bastidores", (1, 9, 32, 2)),
    ("coxia_oeste", "Bastidores", (1, 11, 3, 9)),
    ("coxia_leste", "Bastidores", (30, 11, 3, 9)),
    ("palco", "Palco", (4, 11, 26, 9)),
    ("plateia", "Plateia", (1, 20, 32, 12)),
]

# Act I: where everyone waits (tile, facing).
NPCS = [
    ("claudia", "theatre_claudia", (3, 4), "down"),
    ("madeleine", "theatre_madeleine", (6, 4), "down"),
    ("santiago", "theatre_santiago", (18, 5), "left"),
    ("armand", "theatre_armand", (2, 22), "up"),
    ("lestat", "uba_lestat", (28, 4), "down"),
]

# Named points for the staging (trial marks, the escape, the walk out).
STAGE_POINTS = [
    ("trial_luis", (16, 17), "down"),
    ("trial_claudia", (13, 17), "down"),
    ("trial_madeleine", (11, 17), "down"),
    ("trial_santiago", (17, 14), "down"),
    ("trial_lestat", (22, 16), "left"),
    ("trial_armand", (31, 16), "left"),
    ("lestat_close", (18, 17), "left"),
    ("curtain_centre", (16, 15), "down"),
    ("escape_door", (32, 10), "right"),
    ("escape_claudia", (31, 9), "right"),
    ("escape_madeleine", (30, 10), "right"),
    ("escape_lestat", (29, 9), "right"),
    ("exit_doors", (16, 31), "down"),
    ("exit_lestat", (18, 30), "left"),
    ("tragedy_lestat", (18, 17), "left"),
]

# Audience seats: two blocks of four rows, either side of the aisle.
SEAT_ROWS = (23, 25, 27, 29)
SEAT_COLS = list(range(3, 13)) + list(range(21, 31))
CARD_SEAT = (13, 23)

LIGHTS: list[tuple[str, float, float]] = [
    ("candle", 9.5, 2.4),
    ("bulbs", 3, 1.6),
    ("bulbs", 8, 1.6),
    ("candle", 23.5 + 4, 2.4),
    ("gold", 30, 1.4),
    ("lamp", 16.5, 3.5),
    ("lamp", 6, 9.6),
    ("lamp", 27, 9.6),
    ("lamp", 2, 14),
    ("lamp", 32, 14),
    ("stage", 10, 15),
    ("stage", 17, 15),
    ("stage", 24, 15),
] + [("foot", float(x), 20.3) for x in range(5, 30, 3)] + [
    ("sconce", 1.5, 23.5),
    ("sconce", 1.5, 28.5),
    ("sconce", 32.5, 23.5),
    ("sconce", 32.5, 28.5),
    ("exit", 33.5, 9.3),
]


def build_interior() -> tuple[TheatreMap, TileMap]:
    it = TheatreMap(PLAN, tileset="theatre-tiles", map_id=MAP_ID, title="Be More Affection — Théâtre des Vampires")
    it.build_shell()

    # --- the shared dressing room (Claudia and Madeleine)
    it.place(vanity(), 2, 1)
    it.place(vanity(), 7, 1)
    it.place(costume_rack(3), 1, 5)
    it.place(cheval_mirror(), 3, 5)
    it.place(folding_screen(), 7, 5)
    it.place(candelabra(), 9, 2)

    # --- the props room
    it.place(mask_shelf(), 11, 1)
    for k, x in enumerate((16, 17, 19)):
        it.place(poster(k), x, 0)
    it.place(rigging(), 22, 0)
    it.place(script_table(), 13, 4)
    it.place(trunk(), 19, 6)
    it.place(candelabra(), 21, 3)

    # --- Lestat's dressing room
    it.place(portrait(), 25, 0)
    it.place(wall_mirror_gold(), 29, 1)
    it.place(small_table("note"), 31, 2)
    it.place(chaise(), 24, 5)
    it.place(costume_rack(11), 30, 6)
    it.place(candelabra(), 27, 2)

    # --- wings
    it.place(clipboard_stand(), 2, 11)
    it.place(wing_curtain(), 31, 11)
    it.place(rigging(), 1, 9)

    # --- the stage: the trial's set and the valance above it
    it.place(lectern(), 16, 12)
    it.place(witness_stand(), 22, 13)
    it.place(bench(), 10, 15)
    for x in range(4, 30):
        it.cells["AbovePlayer"].setdefault((x, 12), it.ts.gid(valance(x)))

    # --- the stalls
    for y in SEAT_ROWS:
        for x in SEAT_COLS:
            it.place(seat(), x, y)
    it.place(seat(card=True), *CARD_SEAT)
    for x, y in ((1, 23), (1, 28), (32, 23), (32, 28)):
        it.place(sconce(), x, y)

    # --- objects
    for area_id, name, (x, y, w, h) in AREAS:
        it.zone("Areas", name, "location", x, y, w, h, locationId=MAP_ID, areaId=area_id, displayName=name, subtitle="Théâtre des Vampires")
    for iid, variant, name, (x, y, w, h), line in INTERACTIONS:
        props: dict[str, object] = {"interactionId": iid, "locationId": MAP_ID, "displayName": name, "dialogue": line}
        if variant:
            props["variant"] = variant
        it.zone("Interactive", f"{iid}_{variant}_{x}_{y}" if variant else iid, "interactable", x, y, w, h, **props)

    it.point("Spawns", "entrance", "spawn", 5, 6, locationId=MAP_ID, facing="down", default=True)
    it.point("Spawns", "stage", "spawn", 16, 17, locationId=MAP_ID, facing="down")
    for npc_id, character, (x, y), facing in NPCS:
        it.point("NPCs", npc_id, "npc", x, y, characterId=character, facing=facing, behavior="idle", wanderRadius=0)
    for name, (x, y), facing in STAGE_POINTS:
        it.point("Stage", name, "stage_point", x, y, facing=facing)
    for y in SEAT_ROWS:
        for x in SEAT_COLS:
            it.point("Audience", f"plateia_{x}_{y}", "audience_seat", x, y)
    for k, (kind, x, y) in enumerate(LIGHTS):
        it.objects["Lighting"].append(TiledObject(f"{kind}_{k}", "light", x * T, y * T, point=True, properties={"kind": kind}))
    return it, it.finalize()


__all__ = ["MAP_ID", "OBJECT_LAYERS", "TILE_LAYERS", "build_interior"]
