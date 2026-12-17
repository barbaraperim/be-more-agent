"""Original pixel art for the world map ("Mapa de Aventuras") and fast travel.

- landmark(id)      64x48 miniature illustration of a location (colour)
- outline(canvas)   the "ink sketch" version used while the landmark is being drawn
- ui_frames()       16x16 sheet: HUD map icon, badge, star, sparkle, smoke, bat, map markers
- compass()         32x32 decorative compass rose

Everything here is drawn from code (no external art).
"""

from __future__ import annotations

import math
import random

from pixel import Canvas, Color, mix, rgb, shade

LANDMARK_W, LANDMARK_H = 64, 48
LANDMARK_IDS = [
    "luis_apartment",
    "babi_apartment",
    "villa_borghese",
    "peruvian_restaurant",
    "bar_uba",
    "unesp",
    "theatre_vampires",
    "secret",
]
UI_FRAMES = [
    "map_icon", "map_icon_open", "badge", "star",
    "sparkle", "sparkle_small", "smoke0", "smoke1",
    "smoke2", "bat0", "bat1", "bat2",
    "marker_finn0", "marker_finn1", "marker_russian0", "marker_russian1",
    "fangs", "flash",
]  # fmt: skip

INK = rgb("3b2b22")
PARCH = rgb("f3e6c4")
PARCH_D = rgb("dcc9a0")
GRASS = rgb("7fb55a")
GRASS_D = rgb("5c9444")
GRASS_L = rgb("a5d36f")
PINE = rgb("2f6b3a")
PINE_L = rgb("4b8f4a")
TRUNK = rgb("7a5234")
WATER = rgb("5fb2d9")
WATER_L = rgb("a6dcf0")
WATER_D = rgb("3c86b3")
WHITE = rgb("fbfbf4")
STONE = rgb("d8d4c8")
STONE_D = rgb("a9a396")
GLASS = rgb("7cc3e6")
GLASS_D = rgb("4d8fb8")
PATH = rgb("e2cf9c")
PATH_D = rgb("c4ad74")
ROAD = rgb("8d8a86")
ROAD_D = rgb("6d6a66")
GOLD = rgb("f2c14e")
GOLD_D = rgb("c8902c")
RED = rgb("d6453a")
ROOF = rgb("c4553a")
ROOF_D = rgb("9a3d2a")


def _ground(cv: Canvas, x: int, y: int, w: int, h: int, c: Color = GRASS) -> None:
    """A soft grass island the landmark stands on (reads well on the parchment)."""
    cv.ellipse(x, y, w, h, shade(c, 0.8))
    cv.ellipse(x + 1, y, w - 2, h - 1, c)
    rng = random.Random(w * 31 + h)
    cv.speckle(rng, x + 2, y + 1, w - 4, h - 2, [GRASS_L, GRASS_D], (w * h) // 18, only_on=c)


def _windows(cv: Canvas, x: int, y: int, cols: int, rows: int, dx: int, dy: int, c: Color = GLASS, lit: float = 0.0, seed: int = 0) -> None:
    rng = random.Random(seed)
    for r in range(rows):
        for k in range(cols):
            col = GOLD if rng.random() < lit else c
            cv.rect(x + k * dx, y + r * dy, 2, 2, col)
            cv.px(x + k * dx, y + r * dy, shade(col, 1.25))


def _bush(cv: Canvas, x: int, y: int, c: Color = GRASS_D, r: int = 3) -> None:
    cv.ellipse(x, y, r * 2, r * 2 - 1, shade(c, 0.8))
    cv.ellipse(x, y, r * 2 - 1, r * 2 - 2, c)
    cv.px(x + 1, y + 1, shade(c, 1.3))


def _flowers(cv: Canvas, x: int, y: int, w: int, seed: int) -> None:
    rng = random.Random(seed)
    for i in range(w // 2):
        cv.px(x + rng.randrange(w), y + rng.randrange(2), rng.choice([RED, GOLD, rgb("e48ac0"), WHITE]))


def _palm(cv: Canvas, x: int, y: int) -> None:
    cv.vline(x, y, 9, TRUNK)
    cv.vline(x + 1, y + 2, 7, shade(TRUNK, 0.8))
    for dx, dy in ((-4, 1), (-3, 0), (-2, -1), (2, -1), (3, 0), (4, 1), (-1, -1), (1, -1), (0, -2)):
        cv.px(x + dx, y + dy, GRASS_D)
    for dx in (-5, 5):
        cv.px(x + dx, y + 2, GRASS_D)
    cv.px(x, y - 1, GRASS_L)


def _umbrella_pine(cv: Canvas, x: int, y: int, w: int = 13) -> None:
    """Italian stone pine: thin crooked trunk, flat wide canopy."""
    cv.line(x, y + 11, x + 1, y + 4, TRUNK)
    cv.line(x + 1, y + 11, x + 2, y + 4, shade(TRUNK, 0.8))
    cv.ellipse(x - w // 2 + 1, y, w, 5, shade(PINE, 0.8))
    cv.ellipse(x - w // 2 + 2, y - 1, w - 2, 4, PINE)
    cv.hline(x - w // 2 + 4, y - 1, w - 6, PINE_L)
    cv.px(x - 1, y, PINE_L)


# --- landmarks ------------------------------------------------------------------------------
def up_club() -> Canvas:
    cv = Canvas(LANDMARK_W, LANDMARK_H)
    _ground(cv, 2, 30, 60, 17)
    # one tall residential tower, white with blue glass
    tx, tw, th = 22, 20, 38
    top = 40 - th
    cv.rect(tx, top, tw, th, STONE_D)
    cv.rect(tx, top, tw - 1, th, WHITE)
    cv.rect(tx + 1, top - 2, tw - 2, 2, STONE_D)  # roof cap
    cv.hline(tx + 4, top - 3, 5, ROAD)  # roof machinery
    cv.hline(tx + 12, top - 3, 3, ROAD)
    _windows(cv, tx + 2, top + 3, 4, (th - 7) // 4, 4, 4, seed=tx)
    cv.vline(tx + tw - 1, top, th, STONE)
    # landscaped entrance: canopy, path, bushes
    cv.rect(tx + 3, 37, 14, 2, ROOF)
    cv.rect(tx + 7, 39, 6, 3, GLASS_D)
    cv.rect(tx + 8, 42, 4, 5, PATH)
    _bush(cv, 16, 41)
    _bush(cv, 46, 41)
    _flowers(cv, 4, 44, 14, 3)
    _flowers(cv, 46, 44, 14, 7)
    _palm(cv, 8, 30)
    _palm(cv, 55, 28)
    return cv


def golden_park() -> Canvas:
    cv = Canvas(LANDMARK_W, LANDMARK_H)
    _ground(cv, 1, 31, 62, 16)
    wall = rgb("f0d58c")
    wall_d = rgb("d4b162")
    # wide golden building, stepped top, balconies with plants
    cv.rect(12, 10, 40, 30, wall_d)
    cv.rect(12, 10, 39, 30, wall)
    cv.rect(18, 5, 28, 5, wall_d)
    cv.rect(18, 5, 27, 5, wall)
    cv.rect(16, 3, 32, 2, GOLD_D)
    cv.rect(10, 8, 44, 2, GOLD_D)
    for r in range(5):
        y = 13 + r * 5
        _windows(cv, 15, y, 6, 1, 6, 1, seed=r)
        cv.hline(13, y + 3, 38, WHITE)  # balcony rail
        for k in range(6):
            cv.px(16 + k * 6, y + 2, GRASS_D if (k + r) % 2 else RED)  # balcony plants
    # entrance with golden portico
    cv.rect(27, 33, 10, 7, GOLD_D)
    cv.rect(29, 35, 6, 5, GLASS_D)
    cv.rect(30, 40, 4, 7, PATH)
    # gardens
    _bush(cv, 5, 36, GRASS_D, 4)
    _flowers(cv, 14, 42, 14, 5)
    cv.ellipse(4, 41, 8, 4, rgb("e48ac0"))
    # pool + deck in the front garden, right of the entrance
    cv.rect(38, 40, 22, 7, PATH)
    cv.rect(40, 41, 18, 5, WATER)
    cv.hline(42, 42, 7, WATER_L)
    cv.hline(51, 44, 4, WATER_L)
    cv.hline(40, 45, 18, WATER_D)
    cv.vline(57, 41, 3, WHITE)  # ladder
    cv.vline(58, 41, 3, WHITE)
    _bush(cv, 56, 37, GRASS_D, 3)
    return cv


def villa_borghese() -> Canvas:
    cv = Canvas(LANDMARK_W, LANDMARK_H)
    _ground(cv, 0, 8, 64, 40)
    # winding garden paths
    for x0, y0, x1, y1 in ((32, 47, 32, 34), (32, 34, 24, 28), (24, 28, 30, 18), (32, 34, 44, 30), (44, 30, 50, 22)):
        cv.line(x0, y0, x1, y1, PATH)
        cv.line(x0 + 1, y0, x1 + 1, y1, PATH)
    # small lake with the temple of Aesculapius on its island
    cv.ellipse(3, 29, 24, 13, WATER_D)
    cv.ellipse(4, 29, 22, 12, WATER)
    cv.hline(7, 39, 6, WATER_L)
    cv.hline(16, 31, 5, WATER_L)
    cv.ellipse(10, 31, 10, 6, GRASS)
    # temple: pediment, columns, steps
    cv.rect(10, 34, 10, 2, STONE_D)
    for k in range(5):
        cv.vline(11 + k * 2, 28, 6, WHITE)
    cv.hline(10, 27, 10, STONE)
    cv.line(10, 26, 15, 22, STONE)
    cv.line(19, 26, 15, 22, STONE)
    cv.rect(12, 24, 6, 2, WHITE)
    cv.px(15, 23, WHITE)
    # fountain
    cv.ellipse(25, 38, 14, 7, STONE_D)
    cv.ellipse(26, 38, 12, 6, WATER)
    cv.rect(31, 35, 2, 4, STONE)
    cv.px(31, 34, WATER_L)
    cv.px(32, 33, WATER_L)
    cv.px(30, 35, WATER_L)
    cv.px(33, 35, WATER_L)
    # classical marble statue on a pedestal
    cv.rect(46, 34, 6, 3, STONE_D)
    cv.rect(47, 31, 4, 3, STONE)
    cv.rect(48, 26, 2, 5, WHITE)
    cv.px(48, 25, WHITE)
    cv.px(49, 25, WHITE)
    cv.px(47, 27, WHITE)
    cv.px(50, 28, STONE)
    # Italian umbrella pines
    for px_, py_, w in ((6, 10, 13), (36, 9, 15), (52, 12, 13), (22, 13, 11), (56, 27, 11)):
        _umbrella_pine(cv, px_, py_, w)
    _bush(cv, 40, 40)
    _flowers(cv, 41, 44, 14, 9)
    return cv


def peruvian_restaurant() -> Canvas:
    """Terracotta-roofed restaurant with a red Andean textile and hanging plants."""
    cv = Canvas(LANDMARK_W, LANDMARK_H)
    _ground(cv, 2, 32, 60, 15)
    plaster, brick = rgb("f1e9d8"), rgb("c8683c")
    terra, terra_d = rgb("c4673f"), rgb("9a4a2c")
    green, green_d = rgb("6f8a5a"), rgb("53704a")
    cv.rect(13, 14, 38, 22, rgb("2e2a33"))
    cv.rect(14, 14, 36, 13, plaster)
    cv.rect(14, 27, 36, 9, brick)
    for k in range(4):
        cv.hline(14, 28 + k * 2, 36, rgb("a2502c") if k % 2 else rgb("dc8350"))
    # terracotta roof on a wooden eave
    cv.rect(9, 7, 46, 8, terra_d)
    cv.rect(10, 6, 44, 7, terra)
    for k in range(8):
        cv.vline(12 + k * 6, 6, 7, terra_d)
    cv.hline(9, 14, 46, rgb("4a2e20"))
    # the red Andean textile with its woven bands
    cv.rect(24, 16, 16, 10, rgb("a8322c"))
    cv.hline(24, 17, 16, rgb("e0873a"))
    cv.hline(24, 24, 16, rgb("e0873a"))
    for k in range(25, 39, 3):
        cv.px(k, 20, GOLD)
        cv.px(k + 1, 21, WHITE)
    # hanging plants under the eave
    for hx in (15, 46):
        cv.rect(hx, 15, 3, 2, terra)
        cv.vline(hx, 17, 3, green)
        cv.vline(hx + 2, 17, 2, green_d)
    # door with the black gate, two warm windows
    cv.rect(28, 28, 8, 8, rgb("f6c76a"))
    cv.vline(27, 28, 8, rgb("2a2a2e"))
    cv.vline(36, 28, 8, rgb("2a2a2e"))
    cv.rect(17, 18, 5, 5, rgb("f6c76a"))
    cv.rect(42, 18, 5, 5, rgb("f6c76a"))
    # outdoor tables and potted plants
    for tx, col in ((6, rgb("a8322c")), (50, rgb("e0873a"))):
        cv.rect(tx - 1, 32, 9, 2, col)
        cv.vline(tx + 3, 34, 5, ROAD_D)
        cv.rect(tx + 1, 39, 5, 2, rgb("b07a4a"))
    for px_ in (13, 47):
        cv.rect(px_, 41, 3, 3, terra_d)
        _bush(cv, px_ - 1, 37, GRASS_D, 2)
    _flowers(cv, 20, 44, 24, 11)
    return cv


def bar_uba() -> Canvas:
    """UBA Taverna: low red clay roof over an open veranda on red columns, plastic tables and
    big trees in the courtyard, warm bulbs."""
    cv = Canvas(LANDMARK_W, LANDMARK_H)
    _ground(cv, 1, 30, 62, 17, rgb("8fae5c"))
    cv.ellipse(8, 33, 48, 13, rgb("b4ae9f"))  # concrete courtyard
    cv.ellipse(10, 34, 44, 10, rgb("c3bdae"))
    # the low building: roof, red beam, veranda with white wall and two glowing windows
    cv.rect(6, 10, 52, 9, ROOF)
    for x in range(6, 58, 3):
        cv.vline(x, 11, 7, ROOF_D)
    cv.hline(6, 10, 52, shade(ROOF, 1.2))
    cv.rect(5, 18, 54, 2, rgb("b8332b"))
    cv.rect(7, 20, 50, 10, rgb("4a3a36"))
    cv.rect(9, 21, 46, 7, rgb("f1ece0"))
    cv.rect(9, 26, 46, 2, rgb("c23a2e"))
    for x0 in (20, 36):
        cv.rect(x0, 22, 11, 4, rgb("f6c065"))
        cv.hline(x0, 22, 11, rgb("c23a2e"))
    cv.rect(11, 24, 6, 2, rgb("267e60"))  # pool table
    for cx in (6, 19, 33, 46, 57):
        cv.rect(cx, 18, 2, 12, rgb("b8332b"))
    for x in range(9, 56, 5):
        cv.px(x, 20, GOLD)
    # sign
    cv.rect(24, 6, 16, 6, rgb("3a2a22"))
    cv.hline(26, 8, 12, GOLD)
    cv.hline(26, 10, 8, GOLD)
    # tables, yellow / red / black chairs and two big trees
    for tx, col in ((16, GOLD), (28, RED), (40, GOLD), (48, rgb("34383a"))):
        cv.ellipse(tx, 36, 5, 4, STONE)
        cv.px(tx - 1, 37, col)
        cv.px(tx + 5, 37, col)
        cv.px(tx + 2, 35, rgb("f5a65b"))
    for bx in (2, 55):
        cv.rect(bx + 3, 34, 2, 6, TRUNK)
        cv.ellipse(bx - 1, 22, 11, 14, PINE)
        cv.ellipse(bx, 23, 7, 8, PINE_L)
    return cv

def unesp() -> Canvas:
    cv = Canvas(LANDMARK_W, LANDMARK_H)
    _ground(cv, 0, 6, 64, 42)
    # campus roads with a roundabout
    cv.rect(0, 30, 64, 4, ROAD)
    cv.hline(0, 31, 64, ROAD_D)
    cv.rect(40, 0, 4, 48, ROAD)
    cv.ellipse(35, 25, 14, 14, ROAD)
    cv.ellipse(38, 28, 8, 8, GRASS)
    cv.px(41, 30, rgb("e48ac0"))
    # academic buildings: white blocks with blue pillars
    for bx, by, bw, bh in ((3, 12, 20, 12), (24, 8, 13, 10), (47, 10, 15, 14), (48, 37, 14, 9)):
        cv.rect(bx, by, bw, bh, STONE_D)
        cv.rect(bx, by, bw - 1, bh - 1, WHITE)
        cv.hline(bx, by, bw, STONE_D)
        for k in range(1, bw // 3):
            cv.vline(bx + k * 3, by + 2, bh - 3, rgb("3f6fb6"))
        cv.hline(bx + 1, by + bh - 2, bw - 2, STONE)
    # green courtyard with trees
    cv.rect(4, 36, 30, 10, GRASS_L)
    for tx in (8, 18, 28):
        cv.ellipse(tx - 3, 36, 7, 6, rgb("e48ac0") if tx == 18 else GRASS_D)
        cv.px(tx, 42, TRUNK)
    # main entrance gate (portaria) with "UNESP" bar
    cv.rect(2, 26, 3, 9, STONE_D)
    cv.rect(14, 26, 3, 9, STONE_D)
    cv.rect(1, 24, 17, 3, rgb("3f6fb6"))
    cv.hline(3, 25, 13, WHITE)
    cv.rect(6, 28, 6, 4, rgb("f2d16b"))  # guard booth
    return cv


def theatre_vampires() -> Canvas:
    """Théâtre des Vampires, in the bosque: a dark stone theatre with two pointed turrets, a
    rose window, the lit marquee and a red door, among the trees (theatre_fx.facade)."""
    cv = Canvas(LANDMARK_W, LANDMARK_H)
    stone, stone_d, slate = rgb("4b4157"), rgb("372f42"), rgb("2d2638")
    _ground(cv, 1, 30, 62, 17, rgb("6f9a52"))
    cv.ellipse(22, 38, 20, 8, rgb("d9d2c2"))  # the little square
    for bx in (1, 53):
        cv.rect(bx + 4, 30, 2, 7, TRUNK)
        cv.ellipse(bx, 17, 11, 15, PINE)
        cv.ellipse(bx + 2, 19, 7, 8, PINE_L)
    cv.rect(13, 12, 38, 6, slate)  # roof
    cv.hline(13, 12, 38, shade(slate, 1.4))
    cv.rect(13, 18, 38, 20, stone)
    for y in range(20, 38, 4):
        cv.hline(13, y, 38, stone_d)
    for i in range(7):  # gable
        cv.hline(32 - i, 5 + i, 2 * i, stone)
    cv.ellipse(28, 9, 8, 8, RED)
    cv.px(31, 12, GOLD)
    cv.px(32, 12, GOLD)
    for tx in (10, 49):  # turrets
        cv.rect(tx, 10, 6, 28, stone_d)
        for i in range(7):
            cv.hline(tx + 3 - i // 2, 3 + i, max(1, i), slate)
        cv.rect(tx + 1, 16, 4, 9, RED)
    cv.rect(20, 20, 24, 7, rgb("141016"))  # marquee
    for x in range(21, 44, 2):
        cv.px(x, 20, GOLD)
        cv.px(x, 26, GOLD)
    cv.hline(24, 23, 16, GOLD)
    cv.rect(29, 29, 6, 9, rgb("62101a"))  # door
    cv.hline(30, 28, 4, rgb("62101a"))
    cv.vline(32, 29, 9, rgb("1a1420"))
    for wx in (17, 45):
        cv.rect(wx, 29, 2, 5, rgb("e0a64a"))
    return cv


def secret_place() -> Canvas:
    """Fallback illustration for future secret locations (a glowing mysterious door)."""
    cv = Canvas(LANDMARK_W, LANDMARK_H)
    purple = rgb("6b3fa0")
    _ground(cv, 8, 32, 48, 14, rgb("4f6e5a"))
    cv.ellipse(20, 8, 24, 34, shade(purple, 0.7))
    cv.ellipse(22, 10, 20, 31, purple)
    cv.rect(26, 18, 12, 22, rgb("2a1840"))
    cv.ellipse(26, 13, 12, 10, rgb("2a1840"))
    cv.px(35, 29, GOLD)
    rng = random.Random(4)
    for _ in range(14):
        cv.px(rng.randrange(10, 54), rng.randrange(4, 40), rng.choice([GOLD, rgb("c9a7ff"), WHITE]))
    return cv


LANDMARK_ART = {
    "luis_apartment": up_club,
    "babi_apartment": golden_park,
    "villa_borghese": villa_borghese,
    "peruvian_restaurant": peruvian_restaurant,
    "bar_uba": bar_uba,
    "unesp": unesp,
    "theatre_vampires": theatre_vampires,
    "secret": secret_place,
}


def landmark(id_: str) -> Canvas:
    return LANDMARK_ART[id_]()


def _lum(c: Color) -> float:
    return 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]


def outline(src: Canvas) -> Canvas:
    """Ink-sketch version: edges of the silhouette and between contrasting colours."""
    out = Canvas(src.w, src.h)
    ink = rgb("6a4a32")
    faint = rgb("6a4a32", 120)
    for y in range(src.h):
        for x in range(src.w):
            c = src.get(x, y)
            if c[3] == 0:
                continue
            edge = False
            soft = False
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                n = src.get(x + dx, y + dy)
                if n[3] == 0:
                    edge = True
                elif abs(_lum(n) - _lum(c)) > 38:
                    soft = True
            if edge:
                out.px(x, y, ink)
            elif soft and (x + y) % 2 == 0:
                out.px(x, y, faint)
    return out


# --- 16x16 UI / fx frames ----------------------------------------------------------------
def _draw(rows: list[str], palette: dict[str, Color], w: int = 16, h: int = 16) -> Canvas:
    cv = Canvas(w, h)
    rh = len(rows)
    rw = max(len(r) for r in rows)
    ox, oy = (w - rw) // 2, (h - rh) // 2
    for dy, row in enumerate(rows):
        for dx, ch in enumerate(row):
            if ch in palette:
                cv.px(ox + dx, oy + dy, palette[ch])
    return cv


MAP_ICON = [
    "..oooo.oooo.....",
    ".oaaaobbbbo.oo..",
    ".oaaaobbrbobbo..",
    ".oaraobbbbobbo..",
    ".oaaroobrbobro..",
    ".oaaaobbbbobbo..",
    ".oaraobrbbobbo..",
    ".oaaaobbbbobxo..",
    ".oaaaobbbbxbxo..",
    ".oaaaobbbbobxo..",
    ".oooo.obbbobbo..",
    "......oooo.oo...",
]
MAP_ICON_OPEN = [
    ".oooooooooooooo.",
    ".oaaaabbbbaaaao.",
    ".oaraabbrbaaxao.",
    ".oaarabbbbaxaxo.",
    ".oaaarbbrbaaxao.",
    ".oaaaabrbbaaaao.",
    ".oaraabbbbraaao.",
    ".oaaaabbbbaaaao.",
    ".oooooooooooooo.",
]
BADGE = [".gggg.", "gggggg", "ggwggg", "ggwggg", "gggggg", "ggwggg", ".gggg."]
STAR = ["...#...", "..###..", "#######", ".#####.", ".##.##.", "#.....#"]
SPARKLE = ["...#...", "...#...", "..###..", "#######", "..###..", "...#...", "...#..."]
SPARKLE_SMALL = [".#.", "###", ".#."]
SMOKE = [
    ["....##....", "..######..", ".########.", "##########", ".########.", "..######.."],
    [".##..###..", "#####.####", "##########", ".########.", "####..####", ".##....##."],
    ["#...#..#..", "..#....#.#", ".#..#.....", "....#..#..", "#.......#.", "..#..#...."],
]
BAT = [
    # wings up
    [
        "w..........w",
        "ww........ww",
        "wwwk.kk.kwww",
        ".wwkkkkkkww.",
        ".wsk.ekek.w.",
        "..kkkkkkkk..",
        "...kkffkk...",
        "....k..k....",
    ],
    # wings level
    [
        "............",
        "....k..k....",
        "wwwkkkkkkwww",
        "wswkekkekwsw",
        "wwwkkkkkkwww",
        ".w.kkffkk.w.",
        "....k..k....",
        "............",
    ],
    # wings down
    [
        "............",
        "....k..k....",
        "...kkkkkk...",
        "..wkekkekw..",
        ".wwkkkkkkww.",
        "wwskkffkkww.",
        "ww........ww",
        "w..........w",
    ],
]
MARKER_FINN = [
    "..h....h..",
    ".hhhhhhhh.",
    ".hssssssh.",
    ".hsessesh.",
    ".hssssssh.",
    "..bbbbbb..",
    ".sbbbbbbs.",
    "..bbbbbb..",
    "..gg..gg..",
]
MARKER_RUSSIAN = [
    "..kkkkkk..",
    ".kkkkkkkk.",
    ".kssssssk.",
    ".ksessesk.",
    "..ssssss..",
    "..tttttt..",
    ".stwttwts.",
    "..tttttt..",
    "..tt..tt..",
]
FANGS = ["w.w", "w.w"]


def ui_frames() -> list[Canvas]:
    o = INK
    frames: dict[str, Canvas] = {}
    frames["map_icon"] = _draw(MAP_ICON, {"o": o, "a": PARCH, "b": PARCH_D, "r": RED, "x": RED})
    frames["map_icon_open"] = _draw(MAP_ICON_OPEN, {"o": o, "a": PARCH, "b": PARCH_D, "r": RED, "x": RED})
    frames["badge"] = _draw(BADGE, {"g": GOLD_D, "w": WHITE})
    # gold badge with an inner highlight
    b = frames["badge"]
    for y in range(16):
        for x in range(16):
            if b.get(x, y) == GOLD_D and b.get(x, y - 1) in (CLEARC, GOLD_D) and b.get(x - 1, y) == GOLD_D:
                b.px(x, y, GOLD)
    frames["star"] = _draw(STAR, {"#": GOLD})
    st = frames["star"]
    st.outline(GOLD_D)
    frames["sparkle"] = _draw(SPARKLE, {"#": WHITE})
    frames["sparkle_small"] = _draw(SPARKLE_SMALL, {"#": WHITE})
    for i, rows in enumerate(SMOKE):
        frames[f"smoke{i}"] = _draw(rows, {"#": WHITE})
    bat_pal = {"k": rgb("1d1626"), "w": rgb("3b2a52"), "e": WHITE, "f": WHITE, "s": WHITE}
    for i, rows in enumerate(BAT):
        frames[f"bat{i}"] = _draw(rows, bat_pal)
    finn_pal = {"h": WHITE, "s": rgb("f2c49b"), "e": INK, "b": rgb("4aa3df"), "g": rgb("2f6fb0")}
    rus_pal = {"k": rgb("201a22"), "s": rgb("f2c49b"), "e": INK, "t": rgb("1c1c24"), "w": WHITE}
    for i in range(2):
        for name, rows, pal in (("finn", MARKER_FINN, finn_pal), ("russian", MARKER_RUSSIAN, rus_pal)):
            cv = Canvas(16, 16)
            m = _draw(rows, pal)
            m.outline(INK)
            cv.paste(m, 0, -1 - i)
            frames[f"marker_{name}{i}"] = cv
    frames["fangs"] = _draw(FANGS, {"w": WHITE})
    flash = Canvas(16, 16)
    flash.ellipse(1, 1, 14, 14, rgb("ffffff", 120))
    flash.ellipse(4, 4, 8, 8, WHITE)
    frames["flash"] = flash
    return [frames[name] for name in UI_FRAMES]


CLEARC = (0, 0, 0, 0)


def compass() -> Canvas:
    cv = Canvas(32, 32)
    cv.ellipse(1, 1, 30, 30, INK)
    cv.ellipse(2, 2, 28, 28, PARCH)
    cv.ellipse(5, 5, 22, 22, PARCH_D)
    cv.ellipse(6, 6, 20, 20, PARCH)
    c = 16
    # rose: long N/S/E/W points, short diagonals
    for (dx, dy), col in (((0, -1), RED), ((0, 1), INK), ((1, 0), INK), ((-1, 0), INK)):
        for t in range(1, 11):
            w = max(0, 2 - t // 4)
            for k in range(-w, w + 1):
                cv.px(c + dx * t + dy * k, c + dy * t + dx * k, col)
    for dx, dy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        for t in range(1, 6):
            cv.px(c + dx * t, c + dy * t, GOLD_D)
    cv.rect(15, 15, 2, 2, GOLD)
    # tiny "N"
    for dy in range(4):
        cv.px(14, 1 + dy, INK)
        cv.px(17, 1 + dy, INK)
    cv.px(15, 2, INK)
    cv.px(16, 3, INK)
    return cv


def tint_sepia(c: Color, t: float) -> Color:
    """Pull a colour towards the parchment (old map look)."""
    return mix(c, PARCH, t)
