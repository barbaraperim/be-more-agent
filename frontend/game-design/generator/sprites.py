"""Multi-tile sprites: trees, props, landmarks and buildings. All original pixel art.

Every sprite says which of its top rows are drawn above the player (`above`) and which
cells collide (`collide`, one string per tile row, '#' = solid).
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass

from font import G as UI_GLYPHS
from pixel import Canvas, Color, rgb, shade, text_width
from tiles import P, _stable

T = 16
OUT = rgb("2e2a33")
SHADOW = (20, 30, 20, 70)


@dataclass
class Sprite:
    cv: Canvas
    above: int = 0
    collide: list[str] | None = None  # None: every row below `above` is solid
    layer: str = "Decorations"

    @property
    def tw(self) -> int:
        return self.cv.w // T

    @property
    def th(self) -> int:
        return self.cv.h // T

    def solid(self, tx: int, ty: int) -> bool:
        if self.collide is None:
            return ty >= self.above
        row = self.collide[ty] if ty < len(self.collide) else ""
        return tx < len(row) and row[tx] == "#"


# --- shared drawing helpers -------------------------------------------------------------
def ground_shadow(cv: Canvas, cx: int, cy: int, rx: int, ry: int) -> None:
    sh = Canvas(rx * 2, ry * 2)
    sh.ellipse(0, 0, rx * 2, ry * 2, SHADOW)
    cv.paste(sh, cx - rx, cy - ry)


def canopy(
    cv: Canvas,
    x: int,
    y: int,
    w: int,
    h: int,
    base: Color,
    light: Color,
    dark: Color,
    rng: random.Random,
    blobs: int = 7,
) -> None:
    """Rounded, lumpy leaf mass with a dark outline, lit from the top-left."""
    cv.ellipse(x, y, w, h, OUT)
    cv.ellipse(x + 1, y + 1, w - 2, h - 2, dark)
    cx, cy = x + w / 2, y + h / 2
    for _ in range(blobs):
        a = rng.uniform(0, 2 * math.pi)
        r = rng.uniform(0, 0.35)
        bx = cx + math.cos(a) * w * r
        by = cy + math.sin(a) * h * r - 1
        bw = int(w * rng.uniform(0.38, 0.55))
        bh = int(h * rng.uniform(0.38, 0.55))
        cv.ellipse(int(bx - bw / 2), int(by - bh / 2) - 1, bw, bh, base)
        cv.ellipse(int(bx - bw / 2) + 1, int(by - bh / 2) - 1, max(2, bw // 2), max(2, bh // 3), light)
    # keep a darker underside so the canopy reads as a volume
    for xx in range(x + 2, x + w - 2):
        for yy in range(y + h - 4, y + h - 1):
            if cv.get(xx, yy) in (base, light) and rng.random() < 0.7:
                cv.px(xx, yy, dark)


def window(cv: Canvas, x: int, y: int, w: int, h: int, frame: Color, glass: Color) -> None:
    cv.rect(x, y, w, h, frame)
    cv.rect(x + 1, y + 1, w - 2, h - 2, glass)
    hi = shade(glass, 1.35)
    for i in range(min(w, h) - 3):
        cv.px(x + 2 + i, y + h - 3 - i, hi)
    cv.hline(x, y + h, w, shade(frame, 0.7))


def tiled_roof(cv: Canvas, x: int, y: int, w: int, h: int, base: Color) -> None:
    """Clay roof seen from above at an angle: courses + scallops + eave shadow."""
    dark, light = shade(base, 0.8), shade(base, 1.15)
    cv.rect(x, y, w, h, base)
    for yy in range(y + 2, y + h - 2, 4):
        cv.hline(x, yy, w, dark)
        for xx in range(x + ((yy // 4) % 2) * 3, x + w, 6):
            cv.px(xx, yy - 1, dark)
            cv.px(xx + 1, yy + 1, light)
    cv.hline(x, y, w, light)
    cv.hline(x, y + h - 2, w, shade(base, 0.6))
    cv.hline(x, y + h - 1, w, OUT)


def flat_roof(cv: Canvas, x: int, y: int, w: int, h: int, base: Color) -> None:
    cv.rect(x, y, w, h, shade(base, 0.85))
    cv.rect(x + 2, y + 2, w - 4, h - 4, base)
    cv.hline(x, y, w, shade(base, 1.1))
    cv.hline(x, y + h - 1, w, OUT)


def metal_roof(cv: Canvas, x: int, y: int, w: int, h: int, base: Color) -> None:
    dark = shade(base, 0.82)
    cv.rect(x, y, w, h, base)
    for xx in range(x, x + w, 3):
        cv.vline(xx, y, h, dark)
    cv.hline(x, y, w, shade(base, 1.15))
    cv.hline(x, y + h - 2, w, shade(base, 0.6))
    cv.hline(x, y + h - 1, w, OUT)


def ui_text(cv: Canvas, x: int, y: int, s: str, c: Color, scale: int = 1) -> int:
    """Draw with the UI pixel font (supports lowercase), optional integer scale."""
    cx = x
    for ch in s:
        g = UI_GLYPHS.get(ch)
        if not g:
            continue
        top, rows = g
        for gy, row in enumerate(rows):
            for gx, bit in enumerate(row):
                if bit == "#":
                    cv.rect(cx + gx * scale, y + (top + gy - 2) * scale, scale, scale, c)
        cx += (len(rows[0]) + 1) * scale
    return cx - x


def ui_text_width(s: str, scale: int = 1) -> int:
    total = 0
    for ch in s:
        g = UI_GLYPHS.get(ch)
        if g:
            total += (len(g[1][0]) + 1) * scale
    return total - scale


def collide_rows(tw: int, th: int, above: int) -> list[str]:
    return ["." * tw if r < above else "#" * tw for r in range(th)]


# --- vegetation --------------------------------------------------------------------------
TREE_COLORS = {
    "green": (rgb("4f9a4a"), rgb("74bd5c"), rgb("3a7a3e")),
    "deep": (rgb("3f8a4c"), rgb("5fa65a"), rgb("2e6a3c")),
    "ipe_yellow": (rgb("efbe2e"), rgb("fbe17a"), rgb("c48f22")),
    "ipe_pink": (rgb("e68ab4"), rgb("f6bdd6"), rgb("b9628c")),
    "jacaranda": (rgb("9a7fd6"), rgb("c4b2ee"), rgb("6f58a8")),
}


def round_tree(kind: str = "green", seed: int = 0) -> Sprite:
    cv = Canvas(32, 32)
    rng = _stable("tree", kind, seed)
    ground_shadow(cv, 16, 29, 11, 3)
    trunk, trunk_d = rgb("8a5a3a"), rgb("6a4229")
    cv.rect(13, 18, 6, 12, OUT)
    cv.rect(14, 18, 4, 11, trunk)
    cv.vline(17, 18, 11, trunk_d)
    cv.px(13, 29, trunk_d)
    cv.px(18, 29, trunk_d)
    base, light, dark = TREE_COLORS[kind]
    canopy(cv, 1, 0, 30, 24, base, light, dark, rng)
    if kind.startswith("ipe") or kind == "jacaranda":
        for _ in range(10):  # blossoms
            bx, by = rng.randrange(5, 27), rng.randrange(3, 19)
            if cv.get(bx, by) in (base, dark):
                cv.px(bx, by, light)
    return Sprite(cv, above=1, collide=["..", "##"], layer="Vegetation")


def umbrella_pine(seed: int = 0) -> Sprite:
    """Italian stone pine (Pinus pinea): tall bare trunk + flat parasol crown."""
    cv = Canvas(48, 64)
    rng = _stable("pine", seed)
    ground_shadow(cv, 24, 60, 14, 3)
    bark, bark_d, bark_l = rgb("8b5536"), rgb("673c25"), rgb("a8704a")
    lean = rng.choice((-1, 0, 1))
    for yy in range(18, 61):
        t = (yy - 18) / 42
        xx = 22 + round(lean * 3 * (1 - t))
        cv.rect(xx - 1, yy, 6, 1, OUT)
        cv.rect(xx, yy, 4, 1, bark)
        cv.px(xx + 3, yy, bark_d)
        if yy % 5 == 0:
            cv.px(xx + 1, yy, bark_l)
    # a forked branch under the crown
    cv.line(22, 22, 15, 15, bark_d)
    cv.line(26, 22, 33, 15, bark_d)
    base, light, dark = rgb("4c8a5c"), rgb("6aa874"), rgb("335f45")
    cv.ellipse(1, 2, 46, 20, OUT)
    cv.ellipse(2, 3, 44, 18, dark)
    for i in range(6):
        bx = 4 + i * 7 + rng.randrange(-1, 2)
        by = 3 + (i % 2) * 2
        cv.ellipse(bx, by, 12, 11, base)
        cv.ellipse(bx + 2, by, 6, 4, light)
    cv.ellipse(10, 1, 28, 9, base)
    cv.ellipse(14, 1, 14, 4, light)
    for xx in range(4, 44):  # flat underside
        cv.px(xx, 19 + (xx % 3 == 0), dark)
    return Sprite(cv, above=3, collide=["...", "...", "...", ".#."], layer="Vegetation")


def cypress(seed: int = 0) -> Sprite:
    cv = Canvas(16, 48)
    rng = _stable("cypress", seed)
    ground_shadow(cv, 8, 45, 5, 2)
    cv.rect(7, 38, 3, 8, rgb("6a4229"))
    base, light, dark = rgb("3d7a4a"), rgb("57985c"), rgb("2a5a38")
    pts = []
    for yy in range(1, 42):
        t = (yy - 1) / 41
        half = 1 + 6 * math.sin(min(1.0, t * 1.15) * math.pi * 0.62)
        pts.append((yy, half))
    for yy, half in pts:
        cv.rect(int(8 - half) - 1, yy, int(half * 2) + 2, 1, OUT)
    for yy, half in pts:
        cv.rect(int(8 - half), yy, int(half * 2), 1, base)
        cv.px(int(8 + half) - 1, yy, dark)
        if rng.random() < 0.35:
            cv.px(int(8 - half) + 1, yy, light)
    for yy in range(4, 40, 4):
        cv.px(6 + (yy // 4) % 3, yy, light)
    return Sprite(cv, above=2, collide=[".", ".", "#"], layer="Vegetation")


def palm(seed: int = 0) -> Sprite:
    cv = Canvas(32, 48)
    rng = _stable("palm", seed)
    ground_shadow(cv, 16, 45, 9, 2)
    trunk, ring = rgb("a07a50"), rgb("7c5a38")
    for yy in range(12, 46):
        xx = 14 + round(math.sin(yy / 9) * 1.5)
        cv.rect(xx - 1, yy, 6, 1, OUT)
        cv.rect(xx, yy, 4, 1, ring if yy % 3 == 0 else trunk)
    leaf, leaf_l, leaf_d = rgb("4f9a4a"), rgb("78c060"), rgb("356f38")
    for ang in (200, 235, 270, 305, 340, 20, 160, 120, 60):
        a = math.radians(ang + rng.randrange(-8, 9))
        for i in range(15):
            fx = 16 + math.cos(a) * i
            fy = 12 + math.sin(a) * i * 0.75 + (i * i) / 40
            cv.rect(int(fx) - 1, int(fy) - 1, 3, 3, OUT)
        for i in range(15):
            fx = 16 + math.cos(a) * i
            fy = 12 + math.sin(a) * i * 0.75 + (i * i) / 40
            cv.rect(int(fx), int(fy), 2, 1, leaf if i % 3 else leaf_d)
            cv.px(int(fx), int(fy) - 1, leaf_l)
    cv.ellipse(13, 9, 6, 6, rgb("7c5a38"))
    return Sprite(cv, above=2, collide=["..", "..", "##"], layer="Vegetation")


def bush(kind: str = "green", seed: int = 0) -> Sprite:
    cv = Canvas(16, 16)
    rng = _stable("bush", kind, seed)
    ground_shadow(cv, 8, 14, 7, 2)
    base, light, dark = TREE_COLORS["green"]
    canopy(cv, 1, 2, 14, 12, base, light, dark, rng, blobs=4)
    if kind != "green":
        col = {"red": rgb("e0443e"), "pink": rgb("f08cc0"), "white": rgb("f7f3e8"), "yellow": rgb("f6d44c")}[kind]
        for _ in range(6):
            bx, by = rng.randrange(3, 13), rng.randrange(4, 12)
            if cv.get(bx, by)[3]:
                cv.px(bx, by, col)
                cv.px(bx + 1, by, shade(col, 0.8))
    return Sprite(cv, collide=["#"], layer="Vegetation")


def tall_grass(seed: int = 0) -> Sprite:
    cv = Canvas(16, 16)
    rng = _stable("tallgrass", seed)
    for _ in range(9):
        x, y = rng.randrange(1, 14), rng.randrange(5, 15)
        cv.vline(x, y - 3, 3, P["grass_dd"])
        cv.px(x + 1, y - 4, P["grass_l"])
    return Sprite(cv, collide=["."], layer="Vegetation")


# --- small props ---------------------------------------------------------------------
def lamp(style: str = "classic") -> Sprite:
    cv = Canvas(16, 32)
    iron = rgb("2f3a3a") if style == "classic" else rgb("4a4f57")
    ground_shadow(cv, 8, 30, 4, 1)
    cv.rect(6, 28, 5, 3, OUT)
    cv.rect(7, 28, 3, 2, iron)
    cv.rect(7, 10, 2, 19, iron)
    cv.px(9, 12, shade(iron, 1.6))
    if style == "classic":
        cv.rect(4, 2, 8, 9, OUT)
        cv.rect(5, 3, 6, 7, rgb("fbe7a1"))
        cv.rect(6, 4, 2, 4, rgb("fffbe6"))
        cv.rect(3, 1, 10, 2, iron)
        cv.px(8, 0, iron)
    else:  # modern street light
        cv.rect(7, 4, 2, 8, iron)
        cv.rect(8, 3, 7, 3, OUT)
        cv.rect(9, 4, 5, 1, rgb("f4f1e4"))
    return Sprite(cv, above=1, collide=[".", "#"])


def bench(orient: str = "h", color: str = "wood") -> Sprite:
    wood = {"wood": rgb("b07a48"), "green": rgb("3f7a4f"), "white": rgb("e9e4d8")}[color]
    wood_d = shade(wood, 0.75)
    iron = rgb("2f3a3a")
    if orient == "h":
        cv = Canvas(32, 16)
        ground_shadow(cv, 16, 14, 13, 2)
        cv.rect(2, 3, 28, 10, OUT)
        cv.rect(3, 4, 26, 2, wood)  # back rest
        cv.rect(3, 7, 26, 1, wood_d)
        cv.rect(3, 8, 26, 2, wood)
        cv.rect(3, 10, 26, 1, wood_d)
        cv.rect(4, 11, 2, 3, iron)
        cv.rect(26, 11, 2, 3, iron)
        return Sprite(cv, collide=["##"])
    cv = Canvas(16, 32)
    ground_shadow(cv, 8, 28, 5, 3)
    cv.rect(4, 2, 9, 28, OUT)
    cv.rect(5, 3, 3, 26, wood)
    cv.rect(8, 3, 1, 26, wood_d)
    cv.rect(9, 3, 3, 26, wood)
    cv.rect(5, 28, 2, 2, iron)
    return Sprite(cv, collide=["#", "#"])


def trash_bin() -> Sprite:
    cv = Canvas(16, 16)
    ground_shadow(cv, 8, 14, 5, 1)
    cv.rect(4, 4, 8, 11, OUT)
    cv.rect(5, 5, 6, 9, rgb("3f7a4f"))
    cv.vline(7, 6, 7, rgb("57985c"))
    cv.rect(4, 3, 8, 2, rgb("2f3a3a"))
    return Sprite(cv, collide=["#"])


def flower_pot(color: str = "red", big: bool = False) -> Sprite:
    cv = Canvas(16, 16)
    ground_shadow(cv, 8, 14, 5, 1)
    pot = rgb("c46a3e")
    cv.rect(4, 9, 8, 6, OUT)
    cv.rect(5, 9, 6, 5, pot)
    cv.hline(4, 9, 8, shade(pot, 1.2))
    leaf = TREE_COLORS["green"]
    rng = _stable("pot", color, big)
    canopy(cv, 2, 1 if big else 3, 12, 9 if big else 7, leaf[0], leaf[1], leaf[2], rng, blobs=3)
    col = {"red": rgb("e0443e"), "pink": rgb("f08cc0"), "yellow": rgb("f6d44c"), "purple": rgb("9b6fd6"), "white": rgb("f7f3e8")}[color]
    for _ in range(5):
        bx, by = rng.randrange(4, 12), rng.randrange(3, 9)
        cv.px(bx, by, col)
    return Sprite(cv, collide=["#"])


def cactus_pot() -> Sprite:
    cv = Canvas(16, 16)
    ground_shadow(cv, 8, 14, 5, 1)
    cv.rect(4, 10, 8, 5, OUT)
    cv.rect(5, 10, 6, 4, rgb("d9853f"))
    g, gd = rgb("5a9a50"), rgb("3f7a3c")
    cv.rect(6, 2, 5, 9, OUT)
    cv.rect(7, 3, 3, 8, g)
    cv.vline(9, 3, 8, gd)
    cv.rect(3, 5, 4, 3, OUT)
    cv.rect(4, 6, 2, 2, g)
    cv.rect(11, 4, 3, 3, OUT)
    cv.rect(11, 5, 2, 2, g)
    cv.px(8, 2, rgb("f08cc0"))
    return Sprite(cv, collide=["#"])


def hydrant() -> Sprite:
    cv = Canvas(16, 16)
    ground_shadow(cv, 8, 14, 4, 1)
    red = rgb("d8443a")
    cv.rect(5, 4, 6, 11, OUT)
    cv.rect(6, 5, 4, 9, red)
    cv.rect(4, 8, 8, 2, OUT)
    cv.rect(6, 3, 4, 2, OUT)
    cv.vline(7, 5, 8, shade(red, 1.3))
    return Sprite(cv, collide=["#"])


def bollard() -> Sprite:
    cv = Canvas(16, 16)
    ground_shadow(cv, 8, 13, 3, 1)
    cv.rect(6, 6, 4, 8, OUT)
    cv.rect(7, 7, 2, 6, rgb("8e8a84"))
    return Sprite(cv, collide=["."])


def statue(kind: str = "bust") -> Sprite:
    """Small marble statue on a pedestal (1x2)."""
    cv = Canvas(16, 32)
    m, md, ml = P["marble"], P["marble_d"], P["stone_l"]
    ground_shadow(cv, 8, 30, 6, 2)
    cv.rect(3, 18, 10, 13, OUT)
    cv.rect(4, 19, 8, 11, md)
    cv.rect(4, 19, 8, 2, ml)
    cv.rect(5, 22, 6, 6, m)
    if kind == "bust":
        cv.rect(4, 7, 8, 11, OUT)
        cv.rect(5, 13, 6, 5, m)
        cv.ellipse(5, 6, 6, 8, OUT)
        cv.ellipse(6, 7, 4, 6, m)
        cv.px(6, 9, ml)
    elif kind == "figure":
        cv.rect(5, 2, 6, 17, OUT)
        cv.ellipse(5, 1, 6, 6, OUT)
        cv.ellipse(6, 2, 4, 4, m)
        cv.rect(6, 6, 4, 12, m)
        cv.vline(9, 7, 11, md)
        cv.rect(4, 8, 2, 6, OUT)
        cv.px(4, 9, m)
    else:  # urn
        cv.ellipse(4, 7, 8, 9, OUT)
        cv.ellipse(5, 8, 6, 7, m)
        cv.rect(6, 4, 4, 4, OUT)
        cv.rect(7, 5, 2, 3, m)
        cv.rect(5, 15, 6, 3, OUT)
    return Sprite(cv, above=1, collide=[".", "#"])


def signpost(color: Color, label: str = "") -> Sprite:
    cv = Canvas(16, 32)
    ground_shadow(cv, 8, 30, 3, 1)
    cv.rect(7, 12, 2, 18, rgb("5a4030"))
    cv.rect(1, 3, 14, 10, OUT)
    cv.rect(2, 4, 12, 8, color)
    if label:
        w = text_width(label)
        cv.text(8 - w // 2, 6, label, rgb("ffffff"))
    return Sprite(cv, above=1, collide=[".", "#"])


def swan() -> Sprite:
    cv = Canvas(16, 16)
    w, wd = rgb("fbfaf5"), rgb("d8d6cf")
    cv.ellipse(3, 8, 10, 6, OUT)
    cv.ellipse(4, 9, 8, 4, w)
    cv.hline(5, 12, 6, wd)
    cv.rect(10, 3, 3, 7, OUT)
    cv.rect(11, 4, 1, 6, w)
    cv.rect(11, 2, 3, 3, OUT)
    cv.px(12, 3, w)
    cv.px(14, 3, rgb("f08a24"))
    cv.hline(2, 14, 12, P["water_l"])
    return Sprite(cv, collide=["."])


def rowboat() -> Sprite:
    cv = Canvas(32, 16)
    wood, wood_d = rgb("a8683c"), rgb("7d4a28")
    cv.ellipse(1, 3, 30, 11, OUT)
    cv.ellipse(2, 4, 28, 9, wood)
    cv.ellipse(5, 6, 22, 5, wood_d)
    cv.rect(14, 5, 3, 7, wood)
    cv.line(4, 12, 0, 15, rgb("6a4229"))
    cv.line(27, 12, 31, 15, rgb("6a4229"))
    cv.hline(3, 14, 26, P["water_l"])
    return Sprite(cv, collide=[".."])


def picnic_table() -> Sprite:
    cv = Canvas(32, 32)
    ground_shadow(cv, 16, 27, 13, 3)
    wood, wood_d = rgb("b07a48"), rgb("8a5a34")
    cv.rect(3, 4, 26, 4, OUT)
    cv.rect(4, 5, 24, 2, wood)
    cv.rect(1, 10, 30, 12, OUT)
    cv.rect(2, 11, 28, 10, wood)
    for xx in range(2, 30, 7):
        cv.vline(xx, 11, 10, wood_d)
    cv.rect(3, 24, 26, 4, OUT)
    cv.rect(4, 25, 24, 2, wood)
    return Sprite(cv, collide=["##", "##"])


def cafe_table(umbrella: list[Color] | None = None, cloth: Color | None = None) -> Sprite:
    """Round table with two chairs; optional striped umbrella above the player."""
    cv = Canvas(32, 32)
    wood, wood_d = rgb("8a5a34"), rgb("6a4229")
    ground_shadow(cv, 16, 28, 12, 3)
    for cx in (3, 24):  # chairs
        cv.rect(cx, 18, 6, 9, OUT)
        cv.rect(cx + 1, 19, 4, 4, wood)
        cv.rect(cx + 1, 23, 4, 2, wood_d)
    cv.ellipse(8, 16, 16, 10, OUT)
    cv.ellipse(9, 17, 14, 8, cloth or wood)
    cv.hline(10, 23, 12, shade(cloth or wood, 0.8))
    cv.rect(15, 24, 2, 4, OUT)
    if umbrella:
        cv.rect(15, 6, 2, 12, rgb("5a4030"))
        dome = Canvas(32, 13)
        dome.ellipse(1, 0, 30, 13, OUT)
        inner = Canvas(32, 13)
        inner.ellipse(2, 1, 28, 11, OUT)
        for yy in range(13):
            for xx in range(32):
                if inner.get(xx, yy)[3]:
                    col = umbrella[(xx // 4) % len(umbrella)]
                    dome.px(xx, yy, shade(col, 0.85) if yy > 8 else col)
        cv.paste(dome, 0, 0)
        cv.px(16, 0, rgb("f7f3e8"))
        return Sprite(cv, above=1, collide=["..", "##"])
    return Sprite(cv, collide=["..", "##"])


def plastic_table(color: Color, seed: int = 0) -> Sprite:
    """Boteco-style plastic table + chairs, with bottles and glasses (3x2)."""
    cv = Canvas(48, 32)
    rng = _stable("plastic", seed)
    ground_shadow(cv, 24, 27, 18, 3)
    chair = shade(color, 0.95)
    for cx in (2, 38):
        cv.rect(cx, 10, 9, 15, OUT)
        cv.rect(cx + 1, 11, 7, 6, chair)
        cv.rect(cx + 1, 17, 7, 6, shade(chair, 0.8))
        cv.px(cx + 2, 12, shade(chair, 1.3))
    cv.rect(12, 8, 24, 16, OUT)
    cv.rect(13, 9, 22, 13, color)
    cv.hline(13, 9, 22, shade(color, 1.25))
    cv.rect(13, 22, 22, 2, shade(color, 0.7))
    cv.vline(14, 24, 4, OUT)
    cv.vline(33, 24, 4, OUT)
    amber, green = rgb("a0521e"), rgb("2e7a3c")
    for i in range(rng.randrange(2, 4)):
        bx = 16 + i * 6 + rng.randrange(0, 2)
        b = rng.choice((amber, amber, green))
        cv.rect(bx, 3, 3, 9, OUT)
        cv.rect(bx + 1, 4, 1, 7, b)
        cv.px(bx + 1, 2, OUT)
    cv.rect(29, 11, 3, 4, rgb("f6e7a0"))  # glass of beer
    cv.px(29, 11, rgb("ffffff"))
    return Sprite(cv, collide=["...", "###"])


def crates() -> Sprite:
    cv = Canvas(16, 32)
    ground_shadow(cv, 8, 29, 7, 2)
    for i, col in enumerate((rgb("d9443a"), rgb("e8b33a"), rgb("d9443a"))):
        y = 20 - i * 8
        cv.rect(1, y, 14, 9, OUT)
        cv.rect(2, y + 1, 12, 7, col)
        cv.hline(2, y + 3, 12, shade(col, 0.75))
        for bx in range(3, 13, 3):
            cv.px(bx, y + 1, rgb("a0521e"))
    return Sprite(cv, above=1, collide=[".", "#"])


def string_light_post() -> Sprite:
    cv = Canvas(16, 32)
    ground_shadow(cv, 8, 30, 3, 1)
    cv.rect(7, 2, 2, 28, rgb("5a4030"))
    for i, c in enumerate((rgb("f6d44c"), rgb("e8486b"), rgb("4fc3dc"))):
        cv.px(9 + i * 2, 3 + i, c)
        cv.px(5 - i * 2, 3 + i, c)
    return Sprite(cv, above=1, collide=[".", "#"])


def swing_sign(text: str, board: Color, ink: Color) -> Sprite:
    """A-frame sidewalk chalkboard (1x2). Up to 3 lines of 3 characters, split with '|'."""
    cv = Canvas(16, 32)
    ground_shadow(cv, 8, 30, 7, 1)
    cv.rect(1, 9, 14, 21, OUT)
    cv.rect(2, 10, 12, 19, board)
    for i, line in enumerate(text.split("|")[:3]):
        w = text_width(line)
        cv.text(8 - (w + 1) // 2, 11 + i * 6, line, ink)
    return Sprite(cv, above=0, collide=[".", "#"])


# --- landmarks ---------------------------------------------------------------------
def goethe_statue() -> Sprite:
    """The Goethe monument in Villa Borghese: tiered base, ornate pedestal, seated
    allegorical figures, and the standing poet on top (3x4)."""
    cv = Canvas(48, 64)
    m, md, ml, mdd = P["marble"], P["marble_d"], P["stone_l"], rgb("a9a091")
    ground_shadow(cv, 24, 61, 22, 3)
    # stepped plinth
    cv.rect(1, 52, 46, 11, OUT)
    cv.rect(2, 53, 44, 4, md)
    cv.rect(2, 57, 44, 5, mdd)
    cv.hline(2, 53, 44, ml)
    cv.rect(5, 44, 38, 9, OUT)
    cv.rect(6, 45, 36, 7, m)
    cv.hline(6, 45, 36, ml)
    # GOETHE plaque
    cv.text(24 - text_width("GOETHE") // 2, 46, "GOETHE", rgb("8a8070"))
    # ornate column pedestal
    cv.rect(15, 26, 18, 19, OUT)
    cv.rect(16, 27, 16, 17, m)
    cv.rect(16, 27, 16, 3, ml)
    cv.rect(18, 31, 12, 12, md)
    for yy in range(32, 42, 3):
        cv.px(20, yy, ml)
        cv.px(27, yy, ml)
        cv.hline(22, yy + 1, 4, mdd)
    cv.rect(14, 24, 20, 3, OUT)
    cv.hline(15, 25, 18, ml)
    # seated figures left & right of the base
    for sx, flip in ((3, False), (33, True)):
        cv.rect(sx, 33, 12, 13, OUT)
        cv.rect(sx + 1, 36, 10, 9, m)
        cv.ellipse(sx + (6 if flip else 2), 30, 5, 6, OUT)
        cv.ellipse(sx + (7 if flip else 3), 31, 3, 4, m)
        cv.vline(sx + (2 if flip else 9), 37, 7, md)
        cv.hline(sx + 1, 44, 10, md)
    # the standing poet with cloak
    cv.rect(18, 6, 12, 19, OUT)
    cv.rect(19, 9, 10, 15, m)
    cv.rect(26, 10, 3, 14, md)  # cloak drape
    cv.vline(23, 15, 9, md)
    cv.ellipse(20, 0, 8, 9, OUT)
    cv.ellipse(21, 1, 6, 7, m)
    cv.px(22, 3, ml)
    cv.rect(17, 11, 2, 7, OUT)
    cv.px(17, 12, m)
    return Sprite(cv, above=2, collide=["...", "...", "###", "###"], layer="Buildings")


def temple_aesculapius() -> Sprite:
    """Ionic tempietto on the lake island (4x5)."""
    cv = Canvas(64, 80)
    m, md, ml = rgb("efe6d2"), rgb("d3c7ad"), rgb("fbf6ea")
    # podium on the water
    cv.rect(2, 64, 60, 15, OUT)
    cv.rect(3, 65, 58, 13, rgb("b8b0a0"))
    for xx in range(3, 61, 6):
        cv.vline(xx, 65, 13, rgb("9e9686"))
    cv.rect(4, 60, 56, 5, OUT)
    cv.rect(5, 61, 54, 3, md)
    # dark cella behind the columns + a statue inside
    cv.rect(8, 28, 48, 33, rgb("4a4338"))
    cv.rect(10, 30, 44, 30, rgb("5d5547"))
    cv.rect(29, 38, 6, 18, rgb("cfc6b2"))
    cv.ellipse(29, 34, 6, 6, rgb("cfc6b2"))
    # four ionic columns
    for cx in (7, 21, 37, 51):
        cv.rect(cx - 1, 27, 8, 34, OUT)
        cv.rect(cx, 28, 6, 32, m)
        cv.vline(cx + 4, 28, 32, md)
        cv.vline(cx + 1, 28, 32, ml)
        cv.rect(cx - 2, 26, 10, 3, OUT)
        cv.hline(cx - 1, 27, 8, ml)
        cv.px(cx - 1, 28, OUT)
        cv.px(cx + 6, 28, OUT)
    # entablature with the dedication band
    cv.rect(2, 18, 60, 10, OUT)
    cv.rect(3, 19, 58, 8, m)
    cv.hline(3, 22, 58, md)
    for xx in range(8, 56, 4):
        cv.px(xx, 24, rgb("a69a80"))
    # pediment
    for i in range(14):
        cv.hline(32 - i * 2 - 2, 4 + i, i * 4 + 4, OUT)
    for i in range(13):
        cv.hline(32 - i * 2, 5 + i, i * 4, m)
    for i in range(9):
        cv.hline(32 - i * 2 + 1, 8 + i, max(0, i * 4 - 2), md)
    # acroterion statues
    for sx, sy in ((30, 0), (3, 13), (57, 13)):
        cv.rect(sx, sy, 4, 7, OUT)
        cv.rect(sx + 1, sy + 1, 2, 5, ml)
    return Sprite(cv, above=1, layer="Buildings")


def tempietto_diana() -> Sprite:
    """Small round temple (monopteros) inspired by the Tempietto di Diana (3x4)."""
    cv = Canvas(48, 64)
    m, md, ml = rgb("efe6d2"), rgb("d3c7ad"), rgb("fbf6ea")
    ground_shadow(cv, 24, 60, 21, 3)
    cv.ellipse(3, 48, 42, 14, OUT)
    cv.ellipse(4, 49, 40, 12, rgb("cfc6b2"))
    cv.ellipse(6, 47, 36, 10, md)
    for cx in (8, 18, 27, 36):
        cv.rect(cx - 1, 24, 6, 27, OUT)
        cv.rect(cx, 25, 4, 25, m)
        cv.vline(cx + 3, 25, 25, md)
    cv.ellipse(2, 16, 44, 12, OUT)
    cv.ellipse(3, 17, 42, 10, m)
    cv.ellipse(6, 2, 36, 22, OUT)
    cv.ellipse(7, 3, 34, 20, rgb("8fae9a"))
    cv.ellipse(11, 4, 14, 8, rgb("b5d0bd"))
    cv.rect(22, 0, 4, 4, OUT)
    cv.px(23, 1, ml)
    return Sprite(cv, above=2, collide=["...", "...", "###", "###"], layer="Buildings")


def fountain(big: bool = True) -> Sprite:
    """Round fountain with a central sculpted bowl (seahorse fountain when big)."""
    size = 64 if big else 32
    cv = Canvas(size, size)
    s = size
    ground_shadow(cv, s // 2, s - 4, s // 2 - 2, 3)
    rim_y = s // 4
    cv.ellipse(1, rim_y, s - 2, s - rim_y - 2, OUT)
    cv.ellipse(2, rim_y + 1, s - 4, s - rim_y - 4, P["stone"])
    cv.ellipse(2, rim_y + 1, s - 4, 4, P["stone_l"])
    inset = 5 if big else 4
    cv.ellipse(inset, rim_y + 4, s - inset * 2, s - rim_y - 11, rgb("3f86bb"))
    cv.ellipse(inset + 1, rim_y + 5, s - inset * 2 - 2, s - rim_y - 14, P["water"])
    rng = _stable("fountain", big)
    for _ in range(6 if big else 3):
        wx, wy = rng.randrange(inset + 4, s - inset - 8), rng.randrange(rim_y + 8, s - 12)
        cv.hline(wx, wy, 3, P["water_l"])
    cx = s // 2
    if big:
        # sculpted group with seahorses + upper bowl + jet
        cv.rect(cx - 6, 22, 12, 22, OUT)
        cv.rect(cx - 5, 23, 10, 20, P["marble"])
        cv.vline(cx + 3, 23, 20, P["marble_d"])
        for hx, fl in ((cx - 14, 1), (cx + 7, -1)):
            cv.ellipse(hx, 34, 8, 8, OUT)
            cv.ellipse(hx + 1, 35, 6, 6, P["marble"])
            cv.rect(hx + (5 if fl > 0 else 0), 30, 3, 6, OUT)
            cv.px(hx + (6 if fl > 0 else 1), 31, P["marble"])
        cv.ellipse(cx - 12, 14, 24, 9, OUT)
        cv.ellipse(cx - 11, 15, 22, 7, P["marble"])
        cv.ellipse(cx - 9, 16, 18, 3, P["water"])
        cv.rect(cx - 1, 2, 3, 14, P["water_l"])
        cv.rect(cx, 0, 1, 3, rgb("ffffff"))
        for dx in (-7, -4, 4, 7):
            cv.px(cx + dx, 10 + abs(dx), P["water_l"])
            cv.px(cx + dx, 13 + abs(dx), P["water_l"])
    else:
        cv.rect(cx - 2, 8, 4, 14, OUT)
        cv.rect(cx - 1, 9, 2, 12, P["marble"])
        cv.ellipse(cx - 6, 6, 12, 5, OUT)
        cv.ellipse(cx - 5, 7, 10, 3, P["water"])
        cv.rect(cx, 0, 1, 7, P["water_l"])
    above = 1
    th = s // T
    return Sprite(cv, above=above, collide=collide_rows(th, th, above), layer="Buildings")


def coreto() -> Sprite:
    """Brazilian town-square bandstand (4x4)."""
    cv = Canvas(64, 64)
    ground_shadow(cv, 32, 60, 30, 3)
    white, green, red = rgb("f4f1e8"), rgb("3f7a4f"), rgb("c4513b")
    cv.rect(3, 48, 58, 14, OUT)
    cv.rect(4, 49, 56, 12, rgb("c9c0ad"))
    cv.hline(4, 49, 56, rgb("e2dac8"))
    cv.rect(26, 56, 12, 6, rgb("b3a993"))
    for i in range(3):
        cv.hline(26, 56 + i * 2, 12, rgb("9e9686"))
    for cx in (6, 20, 36, 52):
        cv.rect(cx, 24, 5, 26, OUT)
        cv.rect(cx + 1, 24, 3, 25, white)
    cv.rect(5, 40, 54, 8, OUT)
    cv.rect(6, 41, 52, 6, green)
    for xx in range(8, 58, 3):
        cv.vline(xx, 41, 6, white)
    for i in range(16):
        w = 8 + i * 3
        cv.hline(32 - w // 2 - 1, 6 + i, w + 2, OUT)
        cv.hline(32 - w // 2, 6 + i, w, red if i % 3 else shade(red, 0.8))
    cv.rect(2, 22, 60, 4, OUT)
    cv.rect(3, 22, 58, 2, white)
    for xx in range(4, 60, 4):
        cv.px(xx, 25, white)
    cv.rect(30, 0, 4, 7, OUT)
    cv.rect(31, 1, 2, 5, rgb("f6d44c"))
    return Sprite(cv, above=2, collide=["....", "....", "####", "####"], layer="Buildings")


def banca() -> Sprite:
    """Banca de jornal: green newsstand kiosk (3x2)."""
    cv = Canvas(48, 32)
    ground_shadow(cv, 24, 30, 22, 2)
    green, green_d = rgb("2f7a52"), rgb("235c3e")
    cv.rect(2, 0, 44, 10, OUT)
    cv.rect(3, 1, 42, 8, green)
    cv.hline(3, 1, 42, shade(green, 1.25))
    cv.text(24 - text_width("BANCA") // 2, 3, "BANCA", rgb("f6d44c"))
    cv.rect(1, 9, 46, 3, OUT)
    for xx in range(2, 46, 4):
        cv.rect(xx, 10, 2, 2, rgb("f4f1e8"))
    cv.rect(4, 12, 40, 18, OUT)
    cv.rect(5, 12, 38, 17, green_d)
    rng = _stable("banca")
    for row in range(2):
        for i in range(6):
            col = rng.choice([rgb("e8486b"), rgb("4fa3d9"), rgb("f6d44c"), rgb("f4f1e8"), rgb("9b6fd6")])
            cv.rect(7 + i * 6, 14 + row * 7, 5, 6, col)
            cv.hline(7 + i * 6, 15 + row * 7, 5, shade(col, 0.7))
    return Sprite(cv, above=0, collide=["###", "###"], layer="Buildings")


def orelhao() -> Sprite:
    """Orelhão: the iconic Brazilian public phone hood (1x2)."""
    cv = Canvas(16, 32)
    ground_shadow(cv, 8, 30, 5, 1)
    orange, orange_d = rgb("f08a24"), rgb("c86a14")
    cv.rect(7, 18, 2, 12, rgb("5a5a5a"))
    cv.ellipse(1, 2, 14, 19, OUT)
    cv.ellipse(2, 3, 12, 17, orange)
    cv.ellipse(4, 7, 8, 12, orange_d)
    cv.ellipse(5, 9, 6, 9, rgb("3a3a3a"))
    cv.rect(6, 11, 4, 4, rgb("c8c8c8"))
    cv.px(4, 5, shade(orange, 1.25))
    cv.px(5, 4, shade(orange, 1.25))
    return Sprite(cv, above=1, collide=[".", "#"])


def bus_stop() -> Sprite:
    cv = Canvas(48, 32)
    ground_shadow(cv, 24, 30, 22, 2)
    blue = rgb("2c5aa0")
    cv.rect(2, 2, 44, 6, OUT)
    cv.rect(3, 3, 42, 4, blue)
    cv.hline(3, 3, 42, shade(blue, 1.3))
    cv.rect(4, 8, 2, 20, OUT)
    cv.rect(42, 8, 2, 20, OUT)
    cv.rect(6, 9, 36, 12, rgb("a9d6e6", 150))
    cv.rect(8, 20, 32, 4, OUT)
    cv.rect(9, 21, 30, 2, rgb("b07a48"))
    cv.rect(38, 0, 8, 8, OUT)
    cv.rect(39, 1, 6, 6, rgb("f4f1e8"))
    cv.rect(40, 3, 4, 2, blue)
    return Sprite(cv, above=1, collide=["...", "###"])


def ice_cream_cart() -> Sprite:
    cv = Canvas(32, 32)
    ground_shadow(cv, 16, 29, 13, 2)
    cv.rect(4, 2, 2, 14, rgb("6a6a6a"))
    for i, c in enumerate((rgb("f49ac2"), rgb("f7f3e8"), rgb("4fc3dc"), rgb("f7f3e8"), rgb("f49ac2"))):
        cv.rect(i * 6 + 1, 0, 6, 5, c)
    cv.hline(1, 5, 30, OUT)
    cv.rect(3, 14, 26, 12, OUT)
    cv.rect(4, 15, 24, 10, rgb("f4f1e8"))
    cv.text(16 - text_width("SORVETE") // 2, 17, "SORVETE", rgb("e8486b"))
    cv.ellipse(5, 24, 6, 6, OUT)
    cv.ellipse(21, 24, 6, 6, OUT)
    return Sprite(cv, above=0, collide=["..", "##"])


def soccer_goal(facing: str) -> Sprite:
    cv = Canvas(16, 48)
    white = rgb("f4f1e8")
    x = 2 if facing == "e" else 9
    cv.rect(x, 2, 5, 44, rgb("cfd6d0", 120))
    for yy in range(4, 44, 3):
        cv.hline(x, yy, 5, rgb("ffffff", 140))
    cv.rect(x + (4 if facing == "e" else 0), 2, 2, 44, white)
    cv.rect(x, 2, 6, 2, white)
    cv.rect(x, 44, 6, 2, white)
    return Sprite(cv, above=0, collide=["#", "#", "#"])


def soccer_field(tw: int, th: int) -> Sprite:
    w, h = tw * T, th * T
    cv = Canvas(w, h)
    for xx in range(w):
        col = P["lawn_a"] if (xx // 24) % 2 == 0 else P["lawn_b"]
        cv.vline(xx, 0, h, col)
    white = rgb("f4f1e8")
    cv.frame(8, 8, w - 16, h - 16, white)
    cv.vline(w // 2, 8, h - 16, white)
    r = 28
    circle = Canvas(r * 2, r * 2)
    circle.ellipse(0, 0, r * 2, r * 2, white)
    circle.ellipse(1, 1, r * 2 - 2, r * 2 - 2, (0, 0, 0, 0))
    cv.paste(circle, w // 2 - r, h // 2 - r)
    bh = h // 2
    cv.frame(8, h // 2 - bh // 2, 44, bh, white)
    cv.frame(w - 52, h // 2 - bh // 2, 44, bh, white)
    cv.rect(w // 2 - 1, h // 2 - 1, 3, 3, white)
    return Sprite(cv, collide=["." * tw] * th, layer="Terrain")


# --- fences & walls ----------------------------------------------------------------------
FENCES = {
    "wall": (rgb("e9dcc0"), rgb("c44f3a"), rgb("cdbd9c")),
    "golden_wall": (rgb("f1e2b8"), rgb("d39b2c"), rgb("d9c38f")),
    "iron": (rgb("2f3a3a"), rgb("2f3a3a"), rgb("47524f")),
    "chain": (rgb("8fae9a"), rgb("4f6f5a"), rgb("6f8f7a")),
}


def fence(kind: str, mask4: int) -> Canvas:
    """Wall/fence tile. mask4 bits: 1=N, 2=E, 4=S, 8=W neighbours that are also fence."""
    face, cap, dark = FENCES[kind]
    cv = Canvas(16, 16)
    horiz = bool(mask4 & 2 or mask4 & 8) or mask4 == 0
    vert = bool(mask4 & 1 or mask4 & 4)
    if kind in ("wall", "golden_wall"):
        if vert:
            x0 = 5
            y0 = 0 if mask4 & 1 else 4
            y1 = 16 if mask4 & 4 else 8
            cv.rect(x0 - 1, y0, 8, y1 - y0, OUT)
            cv.rect(x0, y0, 6, y1 - y0, cap)
            cv.vline(x0 + 1, y0, y1 - y0, shade(cap, 1.2))
        if horiz:
            xa = 0 if mask4 & 8 or mask4 == 0 else 4
            xb = 16 if mask4 & 2 or mask4 == 0 else 12
            cv.rect(xa, 3, xb - xa, 13, OUT)
            cv.rect(xa, 4, xb - xa, 3, cap)
            cv.hline(xa, 4, xb - xa, shade(cap, 1.2))
            cv.rect(xa, 7, xb - xa, 8, face)
            cv.rect(xa, 13, xb - xa, 2, dark)
            for xx in range(xa, xb, 8):
                cv.vline(xx + 3, 8, 5, dark)
        if vert and not mask4 & 4:
            cv.rect(4, 7, 8, 9, OUT)
            cv.rect(5, 7, 6, 8, face)
            cv.rect(5, 13, 6, 2, dark)
        return cv
    # railings
    if horiz:
        xa = 0 if mask4 & 8 or mask4 == 0 else 7
        xb = 16 if mask4 & 2 or mask4 == 0 else 9
        if kind == "chain":
            cv.rect(xa, 4, xb - xa, 10, rgb("cfe0d4", 120))
            for xx in range(xa, xb):
                for yy in range(4, 14):
                    if (xx + yy) % 4 == 0 or (xx - yy) % 4 == 0:
                        cv.px(xx, yy, face)
            cv.hline(xa, 3, xb - xa, cap)
        else:
            cv.hline(xa, 4, xb - xa, face)
            cv.hline(xa, 12, xb - xa, face)
            for xx in range(xa + 1, xb, 3):
                cv.vline(xx, 3, 11, face)
                cv.px(xx, 2, cap)
    if vert:
        y0 = 0 if mask4 & 1 else 6
        y1 = 16 if mask4 & 4 else 10
        cv.vline(7, y0, y1 - y0, face)
        cv.vline(8, y0, y1 - y0, dark)
    cv.rect(6, 1 if horiz else 4, 4, 13 if horiz else 10, OUT)
    cv.rect(7, 2 if horiz else 5, 2, 11 if horiz else 8, dark)
    return cv


def gate_post(kind: str) -> Sprite:
    face, cap, dark = FENCES[kind]
    cv = Canvas(16, 32)
    cv.rect(3, 6, 10, 26, OUT)
    cv.rect(4, 7, 8, 24, face)
    cv.rect(4, 7, 8, 3, cap)
    cv.rect(4, 27, 8, 3, dark)
    cv.ellipse(4, 1, 8, 7, OUT)
    cv.ellipse(5, 2, 6, 5, rgb("fbe7a1"))
    return Sprite(cv, above=1, collide=[".", "#"], layer="Buildings")


# --- buildings ----------------------------------------------------------------------
def peruvian_restaurant() -> Sprite:
    """The Restaurante Peruano (10x7), matching its interior: a terracotta tiled roof on
    exposed wooden beams, white plaster over orange brick, a red Andean textile banner,
    hanging plants and warm lanterns under the eave, and a black metal gate at the door."""
    w, h = 160, 112
    cv = Canvas(w, h)
    plaster, plaster_d = rgb("f1e9d8"), rgb("ddd2bb")
    brick, brick_d, brick_l, mortar = rgb("c8683c"), rgb("a2502c"), rgb("dc8350"), rgb("e2c7a4")
    wood, wood_d = rgb("6b4530"), rgb("4a2e20")
    red, orange, gold, cream = rgb("a8322c"), rgb("e0873a"), rgb("e8c15a"), rgb("f3e6cc")
    green, green_d, green_l = rgb("6f8a5a"), rgb("53704a"), rgb("8fa86f")
    iron, iron_l = rgb("2a2a2e"), rgb("4a4a52")
    terra = rgb("c4673f")
    tiled_roof(cv, 0, 0, w, 42, terra)
    cv.rect(0, 40, w, 4, OUT)
    cv.rect(1, 40, w - 2, 3, wood)  # the eave beam
    for bx in range(6, w - 4, 16):  # beam ends under the eave
        cv.rect(bx, 43, 4, 3, wood_d)
    cv.rect(0, 44, w, 68, OUT)
    cv.rect(1, 44, w - 2, 36, plaster)
    for _ in range(40):
        x, y = (_ * 37) % (w - 4) + 2, 46 + (_ * 13) % 30
        cv.px(x, y, plaster_d)
    # exposed orange brick on the ground floor
    cv.rect(1, 80, w - 2, 31, mortar)
    for row in range(8):
        y0 = 80 + row * 4
        off = 0 if row % 2 == 0 else 4
        for bx in range(-8 + off, w, 8):
            col = (brick, brick_d, brick, brick_l)[(bx // 8 + row) % 4]
            for xx in range(max(1, bx), min(w - 1, bx + 7)):
                for yy in range(y0, min(111, y0 + 3)):
                    cv.px(xx, yy, col)
    # red-and-white ribbons along the eave
    for k in range(0, w - 2, 4):
        col = red if (k // 4) % 2 == 0 else cream
        cv.hline(k + 1, 47, 3, col)
        cv.px(k + 2, 48, col)
    # windows with wooden frames and a warm glow inside
    for wx in (14, 118):
        cv.rect(wx - 1, 52, 30, 22, OUT)
        cv.rect(wx, 53, 28, 20, wood)
        cv.rect(wx + 2, 55, 24, 16, rgb("f6c76a"))
        cv.vline(wx + 14, 55, 16, wood)
        cv.hline(wx + 2, 62, 24, wood)
        cv.rect(wx + 4, 66, 4, 4, rgb("d99a3e"))
        cv.rect(wx + 18, 66, 4, 4, rgb("d99a3e"))
        cv.rect(wx - 2, 74, 32, 3, wood_d)  # sill with a few flowers
        for k in range(5):
            cv.px(wx + 2 + k * 6, 73, (red, gold, orange)[k % 3])
    # the red Andean textile banner with the sign
    bx, bw = 50, 60
    cv.rect(bx - 1, 49, bw + 2, 26, OUT)
    cv.rect(bx, 50, bw, 24, red)
    for y0 in (51, 69):
        cv.hline(bx, y0, bw, orange)
        cv.hline(bx, y0 + 3, bw, orange)
        for k in range(bx + 2, bx + bw - 3, 5):
            cv.px(k + 1, y0 + 1, cream)
            cv.hline(k, y0 + 2, 3, gold)
    label = "PERUANO"
    cv.text(80 - text_width(label) // 2, 59, label, cream)
    for k in range(bx + 1, bx + bw, 3):  # fringe
        cv.px(k, 75, gold)
    # hanging plants and lanterns under the eave
    for hx in (8, 44, 112, 148):
        cv.vline(hx + 2, 44, 3, rgb("8a7a6a"))
        cv.rect(hx, 47, 6, 4, terra)
        for k in range(6):
            cv.px(hx - 1 + k, 51 + (k % 3), green if k % 2 else green_d)
        cv.vline(hx, 51, 5, green_l)
        cv.vline(hx + 5, 51, 4, green)
    for lx in (40, 116):
        cv.rect(lx, 82, 4, 6, iron)
        cv.rect(lx + 1, 83, 2, 4, rgb("ffe3a5"))
    # the door: wooden, open, behind a black metal gate folded to the sides
    cv.rect(62, 84, 36, 28, OUT)
    cv.rect(63, 85, 34, 27, rgb("4a3020"))
    cv.rect(66, 88, 28, 24, rgb("f6c76a"))  # warm light from inside
    cv.rect(70, 98, 6, 8, red)  # a glimpse of a dressed table
    cv.rect(84, 98, 6, 8, orange)
    cv.rect(64, 82, 32, 3, terra)  # a small terracotta canopy over the door
    cv.hline(64, 82, 32, rgb("d98457"))
    for gx in (58, 98):  # gate leaves
        cv.rect(gx, 86, 4, 25, OUT)
        for k in range(4):
            cv.vline(gx + (k % 2) * 2, 87, 24, iron if k % 2 else iron_l)
        cv.hline(gx - 1, 88, 6, iron)
        cv.hline(gx - 1, 100, 6, iron)
    cv.rect(1, 108, w - 2, 3, rgb("9a958a"))  # stone step
    cv.hline(1, 108, w - 2, rgb("b8b2a4"))
    return Sprite(cv, above=1, layer="Buildings")


def tower(tw: int, floors: int, palette: str) -> Sprite:
    """Contemporary residential tower with balconies. palette: 'upclub' | 'golden'."""
    w = tw * T
    roof_h = 24
    h = roof_h + floors * 16 + 16
    h = ((h + T - 1) // T) * T
    cv = Canvas(w, h)
    if palette == "upclub":
        wall, wall_d, accent, glass = rgb("eef0f2"), rgb("c9ced3"), rgb("3a8fb7"), rgb("34465a")
        roof = rgb("b9bec4")
    else:
        wall, wall_d, accent, glass = rgb("f5e6c6"), rgb("dcc79c"), rgb("d9a443"), rgb("4a4a5a")
        roof = rgb("c46a3e")
    if palette == "golden":
        tiled_roof(cv, 0, 0, w, roof_h, roof)
    else:
        flat_roof(cv, 0, 0, w, roof_h, roof)
        # caixa d'água (rooftop water tank) and a machine room
        cv.rect(w // 2 - 14, 2, 28, 14, OUT)
        cv.rect(w // 2 - 13, 3, 26, 12, rgb("dfe3e6"))
        cv.hline(w // 2 - 13, 3, 26, rgb("f4f6f7"))
        cv.rect(8, 6, 10, 8, OUT)
        cv.rect(9, 7, 8, 6, rgb("9aa1a8"))
    top = roof_h
    cv.rect(0, top, w, h - top, OUT)
    cv.rect(1, top, w - 2, h - top - 1, wall)
    cv.rect(1, top, w - 2, 2, shade(wall, 0.75))
    for f in range(floors):
        y = top + 3 + f * 16
        cv.hline(1, y + 13, w - 2, wall_d)
        # bays of windows / balconies
        bay = 24 if palette == "upclub" else 32
        for bx in range(6, w - bay + 2, bay):
            bw = bay - 6
            window(cv, bx, y + 1, bw, 10, wall_d, glass)
            if palette == "upclub":
                cv.rect(bx - 1, y + 7, bw + 2, 5, rgb("a6d4e6", 170))  # glass railing
                cv.hline(bx - 1, y + 7, bw + 2, rgb("d9eef6"))
                cv.hline(bx - 1, y + 12, bw + 2, wall)
            else:
                # rounded balcony with golden railing
                cv.ellipse(bx - 2, y + 6, bw + 4, 9, OUT)
                cv.ellipse(bx - 1, y + 7, bw + 2, 7, wall)
                cv.hline(bx, y + 8, bw, accent)
                for xx in range(bx, bx + bw, 3):
                    cv.vline(xx, y + 8, 3, accent)
        if palette == "upclub":  # vertical accent panel
            cv.rect(w // 2 - 2, y, 4, 16, accent)
    if palette == "golden":
        cv.rect(1, top, 6, h - top - 1, accent)
        cv.rect(w - 7, top, 6, h - top - 1, accent)
    base_y = top + floors * 16 + 3
    cv.rect(1, base_y, w - 2, h - base_y - 1, shade(wall_d, 0.9))
    cv.hline(1, base_y, w - 2, OUT)
    for bx in range(6, w - 12, 14):
        window(cv, bx, base_y + 3, 10, h - base_y - 7, shade(wall_d, 0.8), glass)
    return Sprite(cv, above=1, layer="Buildings")


def upclub_lobby() -> Sprite:
    w, h = 96, 64
    cv = Canvas(w, h)
    flat_roof(cv, 0, 0, w, 18, rgb("b9bec4"))
    cv.rect(0, 18, w, 46, OUT)
    cv.rect(1, 18, w - 2, 45, rgb("eef0f2"))
    cv.rect(1, 18, w - 2, 12, rgb("3a8fb7"))
    cv.hline(1, 18, w - 2, rgb("5aaed3"))
    ui_text(cv, w // 2 - ui_text_width("UP CLUB") // 2, 19, "UP CLUB", rgb("ffffff"))
    cv.rect(1, 30, w - 2, 2, shade(rgb("eef0f2"), 0.75))
    for wx in (6, 70):
        window(cv, wx, 36, 20, 22, rgb("8a939c"), rgb("3f5a70"))
    cv.rect(34, 34, 28, 29, OUT)
    cv.rect(35, 35, 12, 28, rgb("6fa8c4"))
    cv.rect(49, 35, 12, 28, rgb("6fa8c4"))
    cv.vline(39, 37, 20, rgb("cfe9f4"))
    cv.vline(53, 37, 20, rgb("cfe9f4"))
    cv.rect(45, 46, 2, 6, rgb("2f3a3a"))
    cv.rect(49, 46, 2, 6, rgb("2f3a3a"))
    cv.rect(1, 61, w - 2, 2, rgb("9aa1a8"))
    return Sprite(cv, above=1, layer="Buildings")


def guardhouse(color: str = "upclub") -> Sprite:
    """Guarita: the gatehouse every Brazilian condo has (2x2)."""
    cv = Canvas(32, 32)
    accent = rgb("3a8fb7") if color == "upclub" else rgb("d9a443")
    flat_roof(cv, 0, 0, 32, 10, rgb("b9bec4"))
    cv.rect(1, 2, 30, 3, accent)
    cv.rect(1, 10, 30, 22, OUT)
    cv.rect(2, 10, 28, 21, rgb("eef0f2"))
    window(cv, 4, 13, 24, 9, rgb("8a939c"), rgb("3f5a70"))
    cv.rect(2, 25, 28, 6, rgb("c9ced3"))
    return Sprite(cv, above=0, layer="Buildings")


def golden_entrance() -> Sprite:
    """Golden Park lobby with a golden canopy and sign (8x4)."""
    w, h = 128, 64
    cv = Canvas(w, h)
    wall, gold, gold_d = rgb("f5e6c6"), rgb("d9a443"), rgb("a8792a")
    tiled_roof(cv, 0, 0, w, 16, rgb("c46a3e"))
    cv.rect(0, 16, w, 48, OUT)
    cv.rect(1, 16, w - 2, 47, wall)
    cv.rect(1, 16, w - 2, 2, shade(wall, 0.75))
    cv.rect(24, 19, 80, 13, OUT)
    cv.rect(25, 20, 78, 11, rgb("3b2f2a"))
    label = "GOLDEN PARK"
    ui_text(cv, w // 2 - ui_text_width(label) // 2, 21, label, gold)
    for wx in (6, 104):
        window(cv, wx, 36, 18, 20, gold_d, rgb("4a4a5a"))
    # canopy
    cv.rect(36, 34, 56, 6, OUT)
    cv.rect(37, 35, 54, 4, gold)
    cv.hline(37, 35, 54, rgb("f1cb6b"))
    cv.rect(40, 40, 2, 23, gold_d)
    cv.rect(86, 40, 2, 23, gold_d)
    cv.rect(48, 40, 32, 23, OUT)
    cv.rect(49, 41, 14, 22, rgb("8fb4c4"))
    cv.rect(65, 41, 14, 22, rgb("8fb4c4"))
    cv.vline(52, 43, 16, rgb("d8ecf2"))
    cv.vline(68, 43, 16, rgb("d8ecf2"))
    cv.rect(1, 60, w - 2, 3, rgb("c9b48a"))
    return Sprite(cv, above=1, layer="Buildings")


UBA = {
    "roof": rgb("a54b35"),
    "roof_d": rgb("843a2a"),
    "beam": rgb("b8332b"),
    "beam_d": rgb("8c2620"),
    "beam_l": rgb("d4483c"),
    "wall": rgb("f1ece0"),
    "wall_d": rgb("d9d2c2"),
    "red": rgb("c23a2e"),
    "red_d": rgb("962c23"),
    "shade": rgb("4a3a36"),
    "amber": rgb("f6c065"),
    "amber_l": rgb("ffe3a5"),
    "felt": rgb("267e60"),
    "purple": rgb("6a3f9a"),
    "floor": rgb("c9c4b6"),
    "floor_d": rgb("88847b"),
    "yellow": rgb("e8b33a"),
    "chair_red": rgb("c9473a"),
    "black": rgb("34383a"),
    "table": rgb("c2b8a0"),
    "table_d": rgb("8f8672"),
    "wood": rgb("6a4632"),
}


def uba_taverna() -> Sprite:
    """UBA Taverna: a wide, single-storey Brazilian university bar. Low reddish-brown clay roof,
    open covered veranda on red columns, white walls with red skirting, two service windows
    with half-open red shutters, a pool table on the left and plastic tables everywhere (18x6)."""
    w, h = 288, 96
    cv = Canvas(w, h)
    rng = _stable("uba_taverna")
    # low hip roof (clay tiles) with hips at both ends and a few darker, mossy tiles
    tiled_roof(cv, 0, 2, w, 44, UBA["roof"])
    for i in range(14):  # hips: the ends slope away
        cv.line(i, 2 + i * 3, i, 44, shade(UBA["roof"], 0.9))
        cv.line(w - 1 - i, 2 + i * 3, w - 1 - i, 44, shade(UBA["roof"], 0.9))
    cv.hline(14, 3, w - 28, shade(UBA["roof"], 1.25))  # ridge
    cv.hline(14, 4, w - 28, UBA["roof_d"])
    for _ in range(40):
        x, y = rng.randrange(6, w - 6), rng.randrange(8, 40)
        cv.rect(x, y, rng.randrange(2, 5), 2, rng.choice([UBA["roof_d"], rgb("7d6a3a"), shade(UBA["roof"], 1.12)]))
    # red front beam with warm bulbs hanging under it
    cv.rect(0, 44, w, 8, OUT)
    cv.rect(1, 45, w - 2, 6, UBA["beam"])
    cv.hline(1, 45, w - 2, UBA["beam_l"])
    cv.hline(1, 50, w - 2, UBA["beam_d"])
    # the veranda: deep shade under the roof, white back wall with red skirting
    cv.rect(0, 52, w, 36, OUT)
    cv.rect(1, 52, w - 2, 35, UBA["shade"])
    cv.rect(6, 55, w - 12, 26, UBA["wall"])
    cv.rect(6, 55, w - 12, 2, UBA["wall_d"])
    cv.rect(6, 73, w - 12, 8, UBA["red"])
    cv.hline(6, 73, w - 12, UBA["red_d"])
    # pool corner: purple lettering on the wall and the green table
    ui_text(cv, 12, 60, "UBAIANO", UBA["purple"])
    cv.rect(16, 74, 40, 10, OUT)
    cv.rect(17, 75, 38, 7, UBA["felt"])
    cv.rect(17, 82, 38, 2, UBA["black"])
    for bx, col in ((24, rgb("ffffff")), (40, rgb("d7b83e")), (46, rgb("b34239"))):
        cv.px(bx, 78, col)
    cv.line(20, 81, 34, 76, rgb("c8a473"))
    # two service windows with half-open red metal shutters and a warm glow behind the counter
    for x0, ww in ((76, 64), (156, 64)):
        cv.rect(x0, 57, ww, 18, OUT)
        cv.rect(x0 + 1, 58, ww - 2, 16, UBA["amber"])
        for yy in range(58, 65):  # corrugated shutter, rolled down a little
            cv.hline(x0 + 1, yy, ww - 2, UBA["red"] if yy % 2 else UBA["red_d"])
        for k in range(ww // 4):  # bottles and snacks on the shelf
            col = rng.choice([rgb("2e7a3c"), rgb("a0521e"), rgb("e8b33a"), rgb("d9443a"), rgb("4fa3d9")])
            cv.rect(x0 + 3 + k * 4, 67, 2, 4, col)
        cv.rect(x0, 74, ww, 5, rgb("b5562c"))  # counter
        cv.hline(x0, 74, ww, rgb("d17a45"))
    # warm hanging bulbs along the beam
    for x in range(10, w - 6, 18):
        cv.vline(x, 52, 3, OUT)
        cv.rect(x - 1, 55, 3, 3, UBA["amber_l"])
        cv.px(x, 56, rgb("ffffff"))
    # patterned grey and white floor at the front
    cv.rect(1, 84, w - 2, 10, UBA["floor_d"])
    for x in range(1, w - 1):
        yy = 88 + round(2 * math.sin(x / 7 * math.pi))
        cv.px(x, yy, UBA["floor"])
        cv.px(x, yy + 1, UBA["floor"])
    cv.hline(0, h - 2, w, OUT)
    # red columns holding the roof
    for cx in (2, 66, 144, 222, w - 8):
        cv.rect(cx, 44, 6, 50, OUT)
        cv.rect(cx + 1, 45, 4, 48, UBA["beam"])
        cv.vline(cx + 4, 45, 48, UBA["beam_d"])
    # plastic chairs and round tables on the veranda, a few people chatting
    for tx in (96, 186, 244):
        cv.ellipse(tx - 6, 80, 13, 7, UBA["table_d"])
        cv.ellipse(tx - 5, 80, 11, 5, UBA["table"])
        for dx, col in ((-9, UBA["yellow"]), (8, UBA["black"]), (-2, UBA["chair_red"])):
            cv.rect(tx + dx, 82, 3, 4, col)
    people = [rgb("6a3a52"), rgb("3a4f6a"), rgb("7a5a2a"), rgb("2f5a4a"), rgb("8a3a3a")]
    for k, px_ in enumerate((90, 103, 180, 194, 238, 252)):
        col = people[k % len(people)]
        cv.rect(px_, 72, 4, 8, col)
        cv.rect(px_, 68, 4, 4, rgb("3a2a22"))
    # the sign on the front beam: "UBA Taverna"
    label = "UBA Taverna"
    lw = ui_text_width(label)
    sx = w // 2 - lw // 2 - 6
    cv.rect(sx, 36, lw + 12, 15, OUT)
    cv.rect(sx + 1, 37, lw + 10, 13, rgb("3a2a22"))
    cv.hline(sx + 1, 37, lw + 10, rgb("5a4030"))
    ui_text(cv, sx + 7, 42, label, rgb("8a4a1a"))
    ui_text(cv, sx + 6, 41, label, rgb("f2c14e"))
    return Sprite(cv, above=3, layer="Buildings")


def uba_round_table(seed: int = 0) -> Sprite:
    """Round grey bar table with plastic chairs around it (yellow, red, black), as in the
    photos of the Ubaiano. 2x2."""
    cv = Canvas(32, 32)
    rng = _stable("uba_table", seed)
    ground_shadow(cv, 16, 26, 12, 3)
    chairs = [UBA["yellow"], UBA["chair_red"], UBA["yellow"], UBA["black"]]
    rng.shuffle(chairs)
    for (x, y, ww, hh), col in zip(((12, 2, 8, 6), (12, 24, 8, 6), (1, 12, 6, 8), (25, 12, 6, 8)), chairs):
        cv.rect(x, y, ww, hh, OUT)
        cv.rect(x + 1, y + 1, ww - 2, hh - 2, col)
        cv.px(x + 1, y + 1, shade(col, 1.3))
    cv.ellipse(6, 7, 20, 18, OUT)
    cv.ellipse(7, 8, 18, 16, UBA["table_d"])
    cv.ellipse(7, 8, 18, 14, UBA["table"])
    amber, green = rgb("a0521e"), rgb("2e7a3c")
    for i in range(rng.randrange(1, 4)):
        bx = 11 + i * 4
        cv.rect(bx, 10, 3, 6, OUT)
        cv.rect(bx + 1, 11, 1, 4, rng.choice((amber, amber, green)))
    cv.rect(19, 15, 3, 3, rgb("f6e7a0"))
    return Sprite(cv, above=0, collide=["..", "##"])


def big_shade_tree(seed: int = 0) -> Sprite:
    """A large old shade tree (mango / fícus) like the ones around the Ubaiano yard. 3x4,
    only the trunk collides; the wide canopy is drawn above the player."""
    cv = Canvas(48, 64)
    rng = _stable("big_tree", seed)
    ground_shadow(cv, 24, 60, 18, 4)
    trunk, trunk_d = rgb("7a5032"), rgb("5a3a24")
    cv.rect(19, 36, 10, 26, OUT)
    cv.rect(20, 36, 8, 25, trunk)
    cv.vline(26, 36, 25, trunk_d)
    cv.px(19, 61, trunk_d)
    cv.px(28, 61, trunk_d)
    for rx in (16, 29):  # roots
        cv.rect(rx, 58, 3, 3, trunk_d)
    base, light, dark = TREE_COLORS["deep"]
    canopy(cv, 0, 0, 48, 44, base, light, dark, rng, blobs=11)
    return Sprite(cv, above=3, collide=["...", "...", "...", ".#."], layer="Vegetation")


def plastic_chair(color: Color, facing: str = "down") -> Sprite:
    """A lone stackable plastic chair, left wherever someone got up. 1x1."""
    cv = Canvas(16, 16)
    ground_shadow(cv, 8, 13, 5, 2)
    cv.rect(3, 5, 10, 9, OUT)
    cv.rect(4, 6, 8, 7, color)
    back = {"down": (4, 5, 8, 2), "up": (4, 11, 8, 2), "left": (10, 6, 2, 7), "right": (4, 6, 2, 7)}[facing]
    cv.rect(*back, shade(color, 0.75))
    cv.px(5, 7, shade(color, 1.3))
    return Sprite(cv, collide=["#"])


SECTOR_COLORS = {
    "A": rgb("a07ab4"),
    "B": rgb("e3c66e"),
    "C": rgb("c2a486"),
    "D": rgb("d9805f"),
    "E": rgb("6fa07a"),
}


def unesp_block(tw: int, sector: str, seed: int = 0, door: bool = True) -> Sprite:
    """Long single-storey classroom block: white walls, blue pillars, covered corridor."""
    w, h = tw * T, 64
    cv = Canvas(w, h)
    rng = _stable("unesp", tw, sector, seed)
    metal_roof(cv, 0, 0, w, 24, rgb("b9bec4"))
    band = SECTOR_COLORS[sector]
    cv.rect(0, 22, w, 7, OUT)
    cv.rect(1, 23, w - 2, 5, band)
    cv.hline(1, 23, w - 2, shade(band, 1.2))
    cv.rect(0, 29, w, 35, OUT)
    cv.rect(1, 29, w - 2, 34, rgb("f1f1ee"))
    cv.rect(1, 29, w - 2, 4, rgb("b9c0c8"))  # corridor ceiling shadow
    blue, blue_d = rgb("2c5aa0"), rgb("203f73")
    murals = [rgb("e8486b"), rgb("f6d44c"), rgb("4fc3dc"), rgb("9b6fd6"), rgb("5aa556"), rgb("f08a24")]
    door_x = (w // 2 - 8) if door else -100
    for bx in range(10, w - 20, 28):
        if abs(bx - door_x) < 22:
            continue
        window(cv, bx, 37, 18, 12, blue_d, rgb("3f5a78"))
        if rng.random() < 0.6:  # painted murals between windows
            mx = bx + 20
            for _ in range(5):
                cv.rect(mx + rng.randrange(0, 5), 40 + rng.randrange(0, 14), 2, 2, rng.choice(murals))
    if door:
        cv.rect(door_x, 36, 16, 26, OUT)
        cv.rect(door_x + 1, 37, 14, 25, blue)
        cv.vline(door_x + 8, 37, 25, blue_d)
        cv.px(door_x + 6, 49, rgb("f6d44c"))
        cv.px(door_x + 10, 49, rgb("f6d44c"))
    for px_ in range(4, w - 2, 28):  # pillars holding the corridor roof
        cv.rect(px_, 29, 3, 33, blue)
        cv.vline(px_ + 2, 29, 33, blue_d)
    cv.rect(1, 59, w - 2, 4, rgb("cfcac0"))
    cv.hline(1, 59, w - 2, rgb("e2ddd2"))
    return Sprite(cv, above=1, layer="Buildings")


# The "As 40s" classroom block: where the mural is (wall pixels, see unesp_block).
MURAL_X, MURAL_Y, MURAL_W, MURAL_H = 6, 31, 26, 28


def skull_mural(cv: Canvas, x: int, y: int) -> None:
    """A graffiti painted on the concrete wall: an original horned skull-sorcerer (hood, one
    broken horn, hollow eyes with a faint green glow) on a dark spray splash, with a tiny
    signature scrawl underneath. Its own design: a homage to Luís's drawing, not a copy of
    any existing character. 26x28 px."""
    ink, ink2 = rgb("15161a"), rgb("23302a")
    green, green_d, glow = rgb("3f6b48"), rgb("2b4a34"), rgb("8de08a")
    bone, bone_d = rgb("d9d6c4"), rgb("a9a691")
    rng = random.Random("skull-mural")
    # spray splash: a rough dark blob with drips
    for yy in range(2, 22):
        half = int(11 * math.sin(math.pi * (yy - 1) / 22)) + rng.randrange(0, 2)
        cv.hline(x + 13 - half, y + yy, half * 2, ink if yy % 5 else ink2)
    for dx in (5, 9, 17, 21):
        cv.vline(x + dx, y + 20, rng.randrange(2, 5), ink)
    # hood
    cv.ellipse(x + 5, y + 4, 16, 16, green_d)
    cv.ellipse(x + 6, y + 5, 14, 14, green)
    # horns: the left one curls up, the right one is snapped short
    for i, (hx, hy) in enumerate(((5, 6), (4, 5), (3, 3), (3, 2), (4, 1))):
        cv.px(x + hx, y + hy, bone if i % 2 else bone_d)
        cv.px(x + hx + 1, y + hy, bone_d)
    cv.px(x + 20, y + 6, bone)
    cv.px(x + 21, y + 5, bone_d)
    cv.px(x + 22, y + 5, ink)  # the break
    # skull
    cv.ellipse(x + 8, y + 7, 10, 9, bone)
    cv.rect(x + 10, y + 14, 6, 3, bone)
    cv.hline(x + 9, y + 8, 8, rgb("efeddd"))
    cv.px(x + 12, y + 9, bone_d)  # crack
    cv.px(x + 13, y + 10, bone_d)
    # hollow eyes with a faint green glow, nose, teeth
    for ex in (10, 14):
        cv.rect(x + ex, y + 11, 3, 2, ink)
        cv.px(x + ex + 1, y + 11, glow)
    cv.px(x + 13, y + 13, ink)
    for tx in range(10, 16, 2):
        cv.px(x + tx, y + 16, ink)
    # robe collar with a rune
    cv.rect(x + 7, y + 18, 12, 3, green_d)
    cv.px(x + 13, y + 19, glow)
    # the signature: a small white scrawl under the splash (readable when examined)
    sig = rgb("f4f2ea")
    cv.px(x + 8, y + 25, sig)
    cv.hline(x + 10, y + 25, 3, sig)
    cv.px(x + 14, y + 24, sig)
    cv.hline(x + 15, y + 25, 4, sig)
    cv.px(x + 19, y + 24, sig)


def unesp_block_40s(tw: int = 12, sector: str = "D") -> Sprite:
    """The classroom block known as "As 40s": the plain UNESP block plus a "40s" sign on the
    roof edge, room numbers over the doors, small academic posters and the mural on the west
    end of the wall (where the first window would be)."""
    sp = unesp_block(tw, sector, 40)
    cv = sp.cv
    w = cv.w
    wall = rgb("f1f1ee")
    # the mural replaces the first window: repaint that bit of concrete, then the graffiti
    cv.rect(MURAL_X, MURAL_Y, MURAL_W, MURAL_H, wall)
    for k in range(0, MURAL_W, 5):  # concrete panel joints
        cv.vline(MURAL_X + k, MURAL_Y, MURAL_H, rgb("e2e2dc"))
    skull_mural(cv, MURAL_X, MURAL_Y)
    # institutional sign "40s" on the roof edge
    sx = w // 2 - 22
    cv.rect(sx, 12, 20, 12, OUT)
    cv.rect(sx + 1, 13, 18, 10, rgb("fbfbf7"))
    cv.hline(sx + 1, 13, 18, rgb("2f6b4f"))
    ui_text(cv, sx + 4, 15, "40s", rgb("2f6b4f"))
    # small academic posters by the door (seminar, workshop, lost cat)
    for k, (px_, col) in enumerate(((107, rgb("f6d44c")), (111, rgb("4fc3dc")), (143, rgb("e8486b")))):
        cv.rect(px_, 40 + (k % 2) * 2, 4, 5, col)
        cv.hline(px_ + 1, 41 + (k % 2) * 2, 2, OUT)
        cv.hline(px_ + 1, 43 + (k % 2) * 2, 2, shade(col, 0.6))
    # room numbers over the classroom doors and windows
    for k, bx in enumerate(range(38, w - 20, 28)):
        cv.rect(bx + 6, 33, 7, 3, rgb("2f6b4f"))
        cv.hline(bx + 7, 34, 5, rgb("cfe3d6"))
    return sp


def unesp_hall(tw: int, th: int, sector: str, label: str) -> Sprite:
    """Bigger campus building with a sign (library, amphitheatre)."""
    w, h = tw * T, th * T
    cv = Canvas(w, h)
    roof_h = h - 44
    metal_roof(cv, 0, 0, w, roof_h, rgb("aeb4bb"))
    band = SECTOR_COLORS[sector]
    cv.rect(0, roof_h, w, 44, OUT)
    cv.rect(1, roof_h, w - 2, 43, rgb("f1f1ee"))
    cv.rect(1, roof_h, w - 2, 10, band)
    cv.hline(1, roof_h, w - 2, shade(band, 1.2))
    lw = text_width(label)
    cv.text(w // 2 - lw // 2, roof_h + 3, label, rgb("ffffff"))
    blue_d = rgb("203f73")
    for bx in range(6, w - 20, 22):
        if abs(bx + 8 - w // 2) < 18:
            continue
        window(cv, bx, roof_h + 15, 16, 18, blue_d, rgb("3f5a78"))
    cv.rect(w // 2 - 12, roof_h + 14, 24, 29, OUT)
    cv.rect(w // 2 - 11, roof_h + 15, 22, 28, rgb("6fa8c4"))
    cv.vline(w // 2, roof_h + 15, 28, blue_d)
    cv.rect(1, h - 4, w - 2, 3, rgb("cfcac0"))
    return Sprite(cv, above=1, layer="Buildings")


def unesp_gate() -> Sprite:
    """Portaria 1: the white canopy over the campus entrance road (12x4).

    Rows 0-1 (canopy) are drawn above the player so you walk under it; only the two blue
    columns collide.
    """
    w, h = 192, 64
    cv = Canvas(w, h)
    white, rib, blue = rgb("eeeeea"), rgb("d3d3cf"), rgb("2c5aa0")
    for cx in (6, w - 14):  # columns
        cv.rect(cx - 1, 26, 10, 38, OUT)
        cv.rect(cx, 26, 8, 37, blue)
        cv.vline(cx + 6, 26, 37, rgb("203f73"))
    cv.rect(0, 2, w, 26, OUT)
    cv.rect(1, 3, w - 2, 23, white)
    for xx in range(2, w - 2, 3):
        cv.vline(xx, 3, 23, rib)
    cv.rect(1, 25, w - 2, 3, rgb("b9bec4"))
    # wordmark panel
    cv.rect(52, 0, 80, 28, OUT)
    cv.rect(53, 1, 78, 26, white)
    ui_text(cv, 60, 2, "unesp", rgb("2b2b2b"), 2)
    ui_text(cv, 60, 18, "CÂMPUS BAURU", rgb("2b2b2b"))
    hexc = rgb("3e7fc1")
    for i in range(6):  # small faceted logo
        cv.rect(118 + (i % 3) * 3, 3 + (i // 3) * 3, 3, 3, hexc if i % 2 == 0 else rgb("7fb2e0"))
    cv.rect(14, 10, 26, 7, OUT)
    cv.rect(15, 11, 24, 5, rgb("c9b48a"))
    cv.text(16, 11, "PORT 1", rgb("3b2f2a"))
    for i, col in enumerate((rgb("4fa3d9"), rgb("2e8b57"), rgb("d6332b"), rgb("3e7fc1"))):
        cv.rect(140 + i * 12, 9, 10, 12, OUT)
        cv.rect(141 + i * 12, 10, 8, 10, rgb("ffffff"))
        cv.rect(143 + i * 12, 12, 4, 6, col)
    collide = ["." * 12, "." * 12, "#" + "." * 10 + "#", "#" + "." * 10 + "#"]
    return Sprite(cv, above=2, collide=collide, layer="Buildings")


def guard_booth() -> Sprite:
    cv = Canvas(32, 32)
    cv.rect(0, 0, 32, 8, OUT)
    cv.rect(1, 1, 30, 6, rgb("2c5aa0"))
    cv.hline(1, 1, 30, rgb("5a86c8"))
    cv.rect(2, 8, 28, 24, OUT)
    cv.rect(3, 8, 26, 23, rgb("c9b48a"))
    for yy in range(20, 31, 3):
        cv.hline(3, yy, 26, rgb("b39e74"))
    window(cv, 5, 10, 22, 9, rgb("6a5a40"), rgb("3f5a70"))
    return Sprite(cv, above=0, layer="Buildings")


def galleria_borghese() -> Sprite:
    """Casino Nobile / Galleria Borghese: baroque villa with towers and a double stair (12x8)."""
    w, h = 192, 128
    cv = Canvas(w, h)
    wall, wall_d, trim = rgb("f1e3c6"), rgb("dbc9a4"), rgb("fbf6ea")
    roof = rgb("c46a3e")
    tiled_roof(cv, 0, 0, 44, 30, roof)
    tiled_roof(cv, w - 44, 0, 44, 30, roof)
    tiled_roof(cv, 44, 10, w - 88, 24, roof)
    # rooftop balustrade with statues
    cv.rect(44, 30, w - 88, 6, OUT)
    cv.rect(45, 31, w - 90, 4, trim)
    for xx in range(48, w - 48, 4):
        cv.px(xx, 33, wall_d)
    for sx in range(52, w - 52, 22):
        cv.rect(sx, 22, 5, 10, OUT)
        cv.rect(sx + 1, 23, 3, 8, trim)
    cv.rect(0, 30, w, h - 30, OUT)
    cv.rect(1, 30, w - 2, h - 32, wall)
    cv.rect(1, 30, 42, 2, shade(wall, 0.75))
    cv.rect(w - 43, 30, 42, 2, shade(wall, 0.75))
    cv.rect(44, 36, w - 88, 2, shade(wall, 0.75))
    # towers framed by pilasters
    for tx in (0, w - 44):
        cv.vline(tx + 1, 30, h - 32, wall_d)
        cv.vline(tx + 43, 30, h - 32, wall_d)
        for wy in (40, 72):
            window(cv, tx + 14, wy, 16, 20, trim, rgb("4a5a6a"))
            cv.ellipse(tx + 14, wy - 5, 16, 10, trim)
            cv.ellipse(tx + 16, wy - 3, 12, 7, rgb("4a5a6a"))
    # piano nobile windows & niches with busts
    for i, wx in enumerate(range(52, w - 56, 18)):
        if i % 2 == 0:
            window(cv, wx, 46, 12, 20, trim, rgb("4a5a6a"))
        else:
            cv.ellipse(wx, 46, 12, 20, wall_d)
            cv.ellipse(wx + 3, 50, 6, 8, trim)
    cv.rect(1, 70, w - 2, 4, trim)
    cv.hline(1, 74, w - 2, wall_d)
    # ground floor portico arches
    for ax in range(58, w - 58, 16):
        cv.rect(ax, 84, 12, 20, rgb("4a4338"))
        cv.ellipse(ax, 78, 12, 12, rgb("4a4338"))
        cv.vline(ax - 2, 78, 26, trim)
    # double staircase (marble)
    m, md = P["marble"], P["marble_d"]
    for i in range(10):
        y = 104 + i * 2
        cv.rect(48 - i * 3, y, 40, 2, m if i % 2 == 0 else md)
        cv.rect(w - 88 + i * 3, y, 40, 2, m if i % 2 == 0 else md)
    cv.rect(84, 104, 24, 22, rgb("e2d8c2"))
    cv.rect(88, 96, 16, 30, rgb("3a332a"))
    cv.ellipse(88, 90, 16, 12, rgb("3a332a"))
    cv.hline(1, h - 2, w - 2, wall_d)
    return Sprite(cv, above=1, layer="Buildings")


def house(color: str, seed: int = 0) -> Sprite:
    """Small Brazilian house with a clay roof and a window grille (6x5)."""
    w, h = 96, 80
    cv = Canvas(w, h)
    rng = _stable("house", color, seed)
    walls = {"pink": rgb("f2b5b0"), "blue": rgb("a9cfe0"), "green": rgb("b7dcb0"), "yellow": rgb("f5dc8c"), "white": rgb("f1ece0")}
    wall = walls[color]
    tiled_roof(cv, 0, 0, w, 34, rgb(rng.choice(["c0623d", "b5573a", "c9784f"])))
    cv.rect(0, 34, w, 46, OUT)
    cv.rect(1, 34, w - 2, 45, wall)
    cv.rect(1, 34, w - 2, 3, shade(wall, 0.78))
    door_left = rng.random() < 0.5
    dx = 14 if door_left else 66
    wx = 52 if door_left else 12
    cv.rect(dx, 46, 16, 33, OUT)
    cv.rect(dx + 1, 47, 14, 32, rgb(rng.choice(["7a4a2a", "2f7f6f", "2c5aa0"])))
    cv.px(dx + 12, 62, rgb("f6d44c"))
    window(cv, wx, 46, 30, 18, rgb("f4f1e8"), rgb("3f5a70"))
    for gx in range(wx + 3, wx + 30, 4):  # grade (window grille)
        cv.vline(gx, 47, 17, rgb("2f3a3a"))
    cv.rect(1, 74, w - 2, 5, shade(wall, 0.8))
    return Sprite(cv, above=1, layer="Buildings")


ALL_TREES = ("green", "deep", "ipe_yellow", "ipe_pink", "jacaranda")
