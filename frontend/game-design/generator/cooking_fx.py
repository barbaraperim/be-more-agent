#!/usr/bin/env python3
"""Pixel art and sounds for the cooking minigame. All original, all generated.

Usage (from the repo root):

    python3 frontend/game-design/generator/cooking_fx.py

Writes public/assets/games/sprites/cooking/ and public/assets/games/audio/cooking/:

- counter-<theme>.png  400x240 close-up of a kitchen counter (restaurant / home / babi)
- board.png            the wooden cutting board (with its shadow)
- stove.png, grill.png the stove top (two burners) and the charcoal grill
- props.png            64x64 utensils and effects, in PROP_FRAMES order (knife, bowl, pan...)
- board-items.png      128x64 ingredients on the board, whole and cut (BOARD_FRAMES)
- ingredients.png      32x32 icons of every ingredient and prepared variant
- ingredients.json     frame index by name for ingredients.png and board-items.png (the game
                       reads it, so new art never needs code changes; unknown names fall back
                       to the "unknown" frame)
- *.wav                short one-shots (cut, pick, squeeze, stir...) and two loops

The art is a first, clearly temporary pass ("placeholder-grade" pixel art made by code): any
frame can be redrawn by hand later as long as the sheet layout and names stay the same.
"""

from __future__ import annotations

import json
import math
import random
import sys
from collections.abc import Callable
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from pixel import Canvas, Color, mix, rgb, shade  # noqa: E402
from worldmap_sounds import RATE, Track, bell, noise, note, pluck, thump  # noqa: E402

FRONTEND = HERE.parent.parent
PUBLIC = FRONTEND / "public" / "assets" / "games"
SPRITES = PUBLIC / "sprites" / "cooking"
AUDIO = PUBLIC / "audio" / "cooking"

OUT = rgb("2e2a33")
P = {
    "wood": rgb("9c8062"),
    "wood_line": rgb("80674f"),
    "board": rgb("c3975e"),
    "board_d": rgb("795234"),
    "board_line": rgb("ad7d49"),
    "board_shadow": rgb("68462e"),
    "steel": rgb("dce0df"),
    "steel_d": rgb("6c7777"),
    "steel_l": rgb("ffffff"),
    "handle": rgb("4c3429"),
    "handle_d": rgb("2d211a"),
    "rivet": rgb("b5b5ae"),
    "fish": rgb("eac5b5"),
    "fish_d": rgb("b67f70"),
    "fish_l": rgb("f8dfd2"),
    "ceramic": rgb("f4f1ea"),
    "ceramic_d": rgb("cfc8b8"),
    "terra": rgb("c4673f"),
    "terra_d": rgb("9a4a2c"),
    "red": rgb("a8322c"),
    "cream": rgb("f3e6cc"),
    "gold": rgb("e8c15a"),
    "gold_l": rgb("fff0b0"),
    "iron": rgb("3a3a40"),
    "iron_l": rgb("5a5a64"),
    "flame": rgb("f2a33a"),
    "flame_l": rgb("ffe08a"),
    "blue_flame": rgb("6aa8e8"),
    "coal": rgb("4a3028"),
    "ember": rgb("e8653a"),
}

Drawer = Callable[[Canvas], None]


def _rng(*key: object) -> random.Random:
    return random.Random("/".join(map(str, key)))


def _sheet(frames: list[Canvas], cols: int) -> Image.Image:
    fw, fh = frames[0].w, frames[0].h
    rows = (len(frames) + cols - 1) // cols
    img = Image.new("RGBA", (cols * fw, rows * fh), (0, 0, 0, 0))
    for i, cv in enumerate(frames):
        img.alpha_composite(cv.im, ((i % cols) * fw, (i // cols) * fh))
    return img


def _poly(cv: Canvas, pts: list[tuple[int, int]], fill: Color, outline: Color | None = None) -> None:
    cv.d.polygon(pts, fill=fill, outline=outline)


# --- backgrounds --------------------------------------------------------------------------
THEMES = {
    # back-wall tiles (two colours) and a trim
    "restaurant": (rgb("c4673f"), rgb("b05a36"), rgb("e8c15a")),
    "home": (rgb("cfe0e6"), rgb("b8ced6"), rgb("6f8a9a")),
    "babi": (rgb("e6d4ec"), rgb("d6c0e0"), rgb("9a7aa8")),
}


def counter(theme: str) -> Canvas:
    """The counter close-up: a tiled back wall (where the HUD sits) and wooden planks."""
    w, h = 400, 240
    a, b, trim = THEMES[theme]
    cv = Canvas(w, h, P["wood"])
    wall = 30
    for ty in range(0, wall, 10):
        for tx in range(0, w, 10):
            cv.rect(tx, ty, 10, 10, a if (tx // 10 + ty // 10) % 2 == 0 else b)
            cv.hline(tx, ty + 9, 10, shade(a, 0.85))
            cv.vline(tx + 9, ty, 10, shade(a, 0.85))
    cv.rect(0, wall, w, 3, trim)
    cv.rect(0, wall + 3, w, 2, shade(trim, 0.7))
    rng = _rng("counter", theme)
    for y in range(wall + 5, h, 30):
        cv.hline(0, y, w, P["wood_line"])
        cv.hline(0, y + 1, w, P["wood_line"])
        cv.speckle(rng, 0, y + 3, w, 26, [shade(P["wood"], 0.93), shade(P["wood"], 1.05)], 220)
        # plank joints, staggered
        off = rng.randrange(60, 140)
        for x in range(off, w, 170):
            cv.vline(x, y + 2, 28, P["wood_line"])
    return cv


def board() -> Canvas:
    """The cutting board of the prototype: light wood, grain lines, a dark shadow below."""
    w, h = 240, 128
    cv = Canvas(w, h)
    cv.rect(2, 9, w - 4, h - 9, P["board_shadow"])
    cv.rect(0, 0, w, h - 8, P["board_d"])
    cv.rect(2, 2, w - 4, h - 12, P["board"])
    for y in range(14, h - 14, 16):
        cv.hline(10, y, w - 20, P["board_line"])
    rng = _rng("board")
    cv.speckle(rng, 4, 4, w - 8, h - 16, [P["board_line"], shade(P["board"], 1.06)], 160)
    # rounded corners
    for x, y in ((0, 0), (w - 1, 0), (0, h - 9), (w - 1, h - 9)):
        cv.px(x, y, (0, 0, 0, 0))
    cv.ellipse(w - 22, 8, 10, 10, P["board_d"])  # hanging hole
    cv.ellipse(w - 20, 10, 6, 6, P["board_shadow"])
    return cv


def stove() -> Canvas:
    w, h = 208, 88
    cv = Canvas(w, h)
    cv.rect(0, 0, w, h, OUT)
    cv.rect(1, 1, w - 2, h - 2, P["iron"])
    cv.rect(1, 1, w - 2, 3, P["iron_l"])
    for cx in (56, 152):
        cv.ellipse(cx - 34, 12, 68, 52, rgb("26262c"))
        cv.ellipse(cx - 26, 18, 52, 40, P["iron_l"])
        cv.ellipse(cx - 20, 23, 40, 30, rgb("26262c"))
        for k in range(4):  # grate
            ang = k * math.pi / 4
            cv.line(cx, 38, round(cx + math.cos(ang) * 32), round(38 + math.sin(ang) * 24), rgb("1a1a1e"))
            cv.line(cx, 38, round(cx - math.cos(ang) * 32), round(38 - math.sin(ang) * 24), rgb("1a1a1e"))
    for k, x in enumerate((24, 64, 144, 184)):  # knobs
        cv.ellipse(x - 6, h - 18, 12, 12, OUT)
        cv.ellipse(x - 5, h - 17, 10, 10, P["steel"] if k % 2 == 0 else P["steel_d"])
        cv.vline(x, h - 16, 4, OUT)
    return cv


def grill() -> Canvas:
    w, h = 208, 80
    cv = Canvas(w, h)
    cv.rect(0, 8, w, h - 8, OUT)
    cv.rect(2, 10, w - 4, h - 12, rgb("2a1e1a"))
    rng = _rng("coals")
    for _ in range(90):
        x, y = rng.randrange(6, w - 10), rng.randrange(30, h - 8)
        cv.ellipse(x, y, 6, 4, P["coal"])
        if rng.random() < 0.35:
            cv.px(x + 2, y + 1, P["ember"])
    for x in range(8, w - 6, 10):
        cv.rect(x, 12, 3, h - 22, P["steel_d"])
        cv.vline(x, 12, h - 22, P["steel"])
    cv.rect(0, 0, w, 10, P["iron"])
    cv.hline(0, 0, w, P["iron_l"])
    return cv


# --- props: 64x64 ---------------------------------------------------------------------
def knife(cv: Canvas) -> None:
    """Vertical, handle up, edge down - as in the prototype."""
    x = 28
    cv.rect(x - 1, 0, 10, 22, P["handle_d"])
    cv.rect(x, 1, 8, 20, P["handle"])
    cv.ellipse(x + 3, 6, 3, 3, P["rivet"])
    cv.ellipse(x + 3, 14, 3, 3, P["rivet"])
    _poly(cv, [(x - 1, 22), (x + 13, 22), (x + 13, 52), (x + 6, 63), (x - 1, 63)], P["steel"], P["steel_d"])
    cv.vline(x + 1, 24, 36, P["steel_l"])


def _bowl_shape(cv: Canvas, color: Color, inner: Color) -> None:
    cv.ellipse(2, 14, 60, 46, OUT)
    cv.ellipse(3, 15, 58, 44, shade(color, 0.85))
    cv.ellipse(3, 14, 58, 40, color)
    cv.ellipse(7, 16, 50, 26, inner)


def bowl(cv: Canvas) -> None:
    _bowl_shape(cv, P["terra"], shade(P["cream"], 0.92))
    for x in range(10, 56, 6):  # andean band
        cv.rect(x, 46, 3, 2, P["cream"])


def bowl_rim(cv: Canvas) -> None:
    """The front lip, drawn over the bowl's contents."""
    full = Canvas(64, 64)
    bowl(full)
    for y in range(64):
        for x in range(64):
            if y >= 34:
                cv.px(x, y, full.get(x, y))


def plate(cv: Canvas) -> None:
    cv.ellipse(0, 10, 64, 48, OUT)
    cv.ellipse(1, 11, 62, 46, P["ceramic_d"])
    cv.ellipse(2, 11, 60, 42, P["ceramic"])
    cv.ellipse(10, 17, 44, 30, shade(P["ceramic"], 0.95))
    for k in range(0, 360, 30):
        a = math.radians(k)
        cv.px(round(32 + math.cos(a) * 26), round(32 + math.sin(a) * 18), P["terra"])


def pan(cv: Canvas) -> None:
    cv.rect(44, 28, 20, 5, P["handle_d"])
    cv.rect(45, 29, 18, 3, P["handle"])
    cv.ellipse(0, 18, 50, 34, OUT)
    cv.ellipse(1, 19, 48, 32, P["iron"])
    cv.ellipse(4, 21, 42, 26, rgb("26262c"))
    cv.hline(10, 22, 20, P["iron_l"])


def pot(cv: Canvas) -> None:
    cv.rect(0, 26, 6, 4, OUT)
    cv.rect(58, 26, 6, 4, OUT)
    cv.rect(6, 22, 52, 38, OUT)
    cv.rect(7, 23, 50, 36, P["steel_d"])
    cv.rect(9, 23, 8, 36, P["steel"])
    cv.ellipse(6, 14, 52, 18, OUT)
    cv.ellipse(7, 15, 50, 16, P["steel"])
    cv.ellipse(10, 17, 44, 12, rgb("3a3640"))


def juicer(cv: Canvas) -> None:
    cv.ellipse(6, 34, 52, 24, OUT)
    cv.ellipse(7, 35, 50, 22, P["ceramic"])
    _poly(cv, [(22, 38), (42, 38), (32, 16)], P["ceramic"], P["ceramic_d"])
    for x in (27, 32, 37):
        cv.line(x, 36, 32, 20, P["ceramic_d"])


def wooden_spoon(cv: Canvas) -> None:
    cv.ellipse(24, 2, 16, 22, OUT)
    cv.ellipse(25, 3, 14, 20, rgb("c89a60"))
    cv.ellipse(28, 6, 8, 12, rgb("b08450"))
    cv.rect(30, 22, 5, 40, OUT)
    cv.rect(31, 22, 3, 40, rgb("c89a60"))


def spatula(cv: Canvas) -> None:
    cv.rect(22, 2, 20, 18, OUT)
    cv.rect(23, 3, 18, 16, P["steel"])
    for x in (27, 32, 37):
        cv.vline(x, 5, 12, P["steel_d"])
    cv.rect(30, 20, 5, 42, OUT)
    cv.rect(31, 20, 3, 42, P["handle"])


def masher(cv: Canvas) -> None:
    cv.rect(18, 50, 28, 6, OUT)
    for x in range(20, 45, 5):
        cv.rect(x, 51, 3, 4, P["steel"])
    cv.rect(22, 40, 3, 12, P["steel_d"])
    cv.rect(39, 40, 3, 12, P["steel_d"])
    cv.rect(22, 38, 20, 3, P["steel_d"])
    cv.rect(30, 6, 5, 34, OUT)
    cv.rect(31, 6, 3, 34, P["handle"])


def shaker(color: Color, label: Color) -> Drawer:
    def draw(cv: Canvas) -> None:
        cv.rect(20, 14, 24, 44, OUT)
        cv.rect(21, 15, 22, 42, color)
        cv.rect(21, 15, 4, 42, shade(color, 1.15))
        cv.rect(20, 6, 24, 10, OUT)
        cv.rect(21, 7, 22, 8, P["steel"])
        for x in (26, 32, 38):
            cv.px(x, 9, OUT)
        cv.rect(24, 30, 16, 12, label)

    return draw


def bottle(color: Color, cap: Color) -> Drawer:
    def draw(cv: Canvas) -> None:
        cv.rect(26, 4, 12, 8, OUT)
        cv.rect(27, 5, 10, 6, cap)
        cv.rect(28, 12, 8, 10, OUT)
        cv.rect(18, 22, 28, 38, OUT)
        cv.rect(19, 23, 26, 36, color)
        cv.rect(20, 24, 4, 34, shade(color, 1.3))
        cv.rect(22, 34, 20, 12, P["cream"])

    return draw


def jug(cv: Canvas) -> None:
    cv.rect(44, 22, 10, 22, OUT)
    cv.rect(46, 24, 6, 18, (0, 0, 0, 0))
    cv.rect(12, 12, 36, 48, OUT)
    cv.rect(13, 13, 34, 46, P["ceramic"])
    cv.rect(13, 13, 34, 6, P["terra"])
    _poly(cv, [(8, 12), (14, 12), (14, 20)], P["ceramic"], OUT)


def glass(cv: Canvas) -> None:
    cv.rect(18, 8, 28, 52, OUT)
    cv.rect(19, 9, 26, 50, rgb("dbeaf0"))
    cv.rect(20, 10, 3, 46, (255, 255, 255, 255))


def skewer(cv: Canvas) -> None:
    cv.line(2, 50, 62, 14, rgb("c8a070"))
    cv.line(2, 51, 62, 15, rgb("a88050"))


def ring_mold(cv: Canvas) -> None:
    cv.ellipse(8, 10, 48, 16, OUT)
    cv.ellipse(9, 11, 46, 14, P["steel"])
    cv.ellipse(12, 13, 40, 10, (0, 0, 0, 0))
    cv.rect(8, 18, 2, 30, P["steel_d"])
    cv.rect(54, 18, 2, 30, P["steel_d"])
    cv.ellipse(8, 40, 48, 16, P["steel_d"])
    cv.ellipse(10, 41, 44, 12, (0, 0, 0, 0))


def flame(level: int) -> Drawer:
    def draw(cv: Canvas) -> None:
        n = 4 + level * 2
        for k in range(n):
            x = 8 + k * (48 // n)
            hh = 8 + level * 5 + (k % 2) * 3
            _poly(cv, [(x, 60), (x + 6, 60), (x + 3, 60 - hh)], P["blue_flame"] if level == 0 else P["flame"])
            cv.vline(x + 3, 60 - hh // 2, hh // 2, P["flame_l"])

    return draw


def puff(color: Color, k: int) -> Drawer:
    def draw(cv: Canvas) -> None:
        for i in range(3):
            x = 16 + i * 14
            for y in range(10, 54):
                dx = round(math.sin((y + k * 5 + i * 7) * 0.22) * 3)
                if (y + i * 3) % 7 < 5:
                    cv.rect(x + dx, y, 3, 1, color)

    return draw


def bubbles(k: int) -> Drawer:
    def draw(cv: Canvas) -> None:
        rng = _rng("bubbles", k)
        for _ in range(7):
            x, y, r = rng.randrange(8, 52), rng.randrange(20, 50), rng.choice((4, 6, 8))
            cv.ellipse(x, y, r, r, (255, 255, 255, 200))
            cv.ellipse(x + 1, y + 1, r - 2, r - 2, (0, 0, 0, 0))

    return draw


def sparkle(cv: Canvas) -> None:
    for cx, cy, s in ((32, 32, 14), (14, 16, 6), (50, 48, 6)):
        cv.rect(cx - s, cy, 2 * s + 1, 1, P["gold_l"])
        cv.rect(cx, cy - s, 1, 2 * s + 1, P["gold_l"])
        cv.rect(cx - 1, cy - 1, 3, 3, P["gold"])


def check(cv: Canvas) -> None:
    green = rgb("4a8a3a")
    for i in range(8):
        cv.rect(14 + i, 30 + i, 5, 5, green)
    for i in range(16):
        cv.rect(22 + i, 38 - i * 3 // 2, 5, 5, green)
    cv.outline(OUT)


def hmm(cv: Canvas) -> None:
    """A gentle 'not this one' mark: a small wavy line in a circle (no harsh red X)."""
    cv.ellipse(16, 16, 32, 32, rgb("c9b48e"))
    cv.ellipse(19, 19, 26, 26, P["cream"])
    for x in range(22, 42):
        cv.rect(x, 31 + round(math.sin(x * 0.6) * 2), 2, 2, rgb("8a6a52"))


def arrow(direction: str) -> Drawer:
    def draw(cv: Canvas) -> None:
        a = Canvas(64, 64)
        _poly(a, [(32, 10), (52, 32), (40, 32), (40, 54), (24, 54), (24, 32), (12, 32)], P["cream"], OUT)
        im = a.im
        rot = {"up": 0, "left": 90, "down": 180, "right": 270}[direction]
        cv.im.alpha_composite(im.rotate(rot))

    return draw


def cursor(cv: Canvas) -> None:
    for i in range(10):
        cv.rect(32 - i, 4 + i, 2 * i + 1, 1, P["gold"])
    cv.rect(28, 14, 9, 6, P["gold"])
    cv.outline(OUT)


PROPS: list[tuple[str, Drawer]] = [
    ("knife", knife),
    ("bowl", bowl),
    ("bowl_rim", bowl_rim),
    ("plate", plate),
    ("pan", pan),
    ("pot", pot),
    ("juicer", juicer),
    ("spoon", wooden_spoon),
    ("spatula", spatula),
    ("masher", masher),
    ("shaker_salt", shaker(rgb("f4f4f0"), rgb("6aa8e8"))),
    ("shaker_pepper", shaker(rgb("e0873a"), rgb("a8322c"))),
    ("shaker_yellow", shaker(rgb("f2c14e"), rgb("e0873a"))),
    ("bottle_soy", bottle(rgb("3a2418"), rgb("a8322c"))),
    ("bottle_oil", bottle(rgb("e8c15a"), rgb("6f8a5a"))),
    ("jug", jug),
    ("glass", glass),
    ("skewer", skewer),
    ("ring", ring_mold),
    ("flame0", flame(0)),
    ("flame1", flame(1)),
    ("flame2", flame(2)),
    ("steam0", puff((255, 255, 255, 170), 0)),
    ("steam1", puff((255, 255, 255, 170), 1)),
    ("smoke0", puff((90, 90, 96, 190), 0)),
    ("smoke1", puff((90, 90, 96, 190), 1)),
    ("bubble0", bubbles(0)),
    ("bubble1", bubbles(1)),
    ("sparkle", sparkle),
    ("check", check),
    ("hmm", hmm),
    ("arrow_up", arrow("up")),
    ("arrow_right", arrow("right")),
    ("arrow_down", arrow("down")),
    ("arrow_left", arrow("left")),
    ("cursor", cursor),
]


# --- ingredients: one palette per ingredient, shapes shared ------------------------------------
# kind: round / chili / leaves / slab / long / bottle / bag / carton / cheese / egg / loaf /
#       bulb / stick / corn / dots / fillet / pineapple / root / jar
ING: dict[str, tuple[str, tuple[str, ...]]] = {
    "fish": ("fillet", ("eac5b5", "b67f70", "f8dfd2")),
    "lime": ("round", ("7ab04a", "5a8a32", "b8e07a")),
    "red_onion": ("round", ("9a3a7a", "6a2454", "c86aa8")),
    "aji_limo": ("chili", ("d8402c", "9a2a1c", "f07050")),
    "cilantro": ("leaves", ("6f8a5a", "53704a", "8fa86f")),
    "salt": ("jar", ("f4f4f0", "c8c8c0", "ffffff")),
    "sweet_potato": ("long", ("d0703a", "9a4a2c", "e8a060")),
    "choclo": ("corn", ("efe0a0", "c8b070", "fff4c8")),
    "beef": ("slab", ("a83a2c", "7a2418", "d06a5a")),
    "tomato": ("round", ("d8402c", "9a2a1c", "f07a60")),
    "aji_amarillo": ("chili", ("f0a020", "c07010", "ffd060")),
    "soy_sauce": ("bottle", ("3a2418", "1e120c", "6a4a38")),
    "vinegar": ("bottle", ("e8e0c0", "b8b090", "ffffff")),
    "potato": ("round", ("c8a070", "8a6a40", "e0c090")),
    "yellow_potato": ("round", ("e8c25a", "b89030", "f8e08a")),
    "rice": ("bag", ("f2ecdc", "c8c0b0", "ffffff")),
    "chicken": ("slab", ("f0d0a8", "c09a70", "fff0d8")),
    "bread": ("loaf", ("d89a50", "a06a30", "f0c080")),
    "evaporated_milk": ("carton", ("f4f4f0", "6aa8e8", "ffffff")),
    "walnuts": ("dots", ("a87a4a", "7a5230", "c89a6a")),
    "queso_fresco": ("cheese", ("f8f2dc", "d8ccaa", "ffffff")),
    "eggs": ("egg", ("f4ead8", "c8b898", "ffffff")),
    "olives": ("dots", ("3a2a3a", "1e141e", "6a4a6a")),
    "avocado": ("round", ("4a6a2a", "2e4a1a", "a8c060")),
    "crackers": ("dots", ("e8c890", "b89a60", "f8e0b0")),
    "lettuce": ("leaves", ("8fc060", "5a8a32", "c0e090")),
    "spring_onion": ("long", ("6f9a4a", "4a7030", "e8f0d0")),
    "ginger": ("root", ("d8b078", "a07a48", "f0d0a0")),
    "beef_heart": ("slab", ("8a2a2a", "5a1a1a", "b04a4a")),
    "aji_panca": ("chili", ("8a2418", "5a160c", "b04030")),
    "garlic": ("bulb", ("f4ecdc", "c8b8a0", "ffffff")),
    "cumin": ("jar", ("a8783a", "7a5228", "c89a5a")),
    "purple_corn": ("corn", ("5a1f52", "3a1236", "8a3a7a")),
    "pineapple": ("pineapple", ("e8c040", "b08a20", "6f8a5a")),
    "cinnamon": ("stick", ("a0603a", "703e20", "c08050")),
    "cloves": ("dots", ("6a3a20", "4a2410", "8a5a30")),
    "sugar": ("bag", ("fbf7ee", "d8d0c0", "ffffff")),
    "pisco": ("bottle", ("e8e4d8", "b8b0a0", "ffffff")),
    "egg_white": ("egg", ("fbf7ee", "d8d0c0", "ffffff")),
    "bitters": ("bottle", ("7a2a1c", "4a160c", "a84a30")),
    "oil": ("bottle", ("e8c15a", "b0902a", "fff0a0")),
    "mayonnaise": ("jar", ("f8f0c8", "d0c090", "ffffff")),
    "onion": ("round", ("e8d8b8", "b8a078", "f8f0e0")),
    "spaghetti": ("bag", ("f0d890", "c8a860", "fff0c0")),
    "guanciale": ("slab", ("eab8a8", "b07868", "fff0e8")),
    "pecorino": ("cheese", ("f0e2b8", "c8b080", "fff8e0")),
    "black_pepper": ("jar", ("4a4a4a", "1e1e1e", "7a7a7a")),
}

#: Prepared variants: (name, base ingredient, look)
PREPARED: list[tuple[str, str, str]] = [
    ("fish_cubes", "fish", "cubes"),
    ("red_onion_sliced", "red_onion", "slivers"),
    ("lime_juice", "lime", "liquid"),
    ("lime_half", "lime", "half"),
    ("lime_squeezed", "lime", "squeezed"),
    ("cilantro_chopped", "cilantro", "flecks"),
    ("aji_limo_chopped", "aji_limo", "flecks"),
    ("beef_strips", "beef", "strips"),
    ("beef_cooked", "beef", "cooked_strips"),
    ("tomato_wedges", "tomato", "cubes"),
    ("potato_fries", "potato", "fries"),
    ("rice_cooked", "rice", "mound"),
    ("chicken_shredded", "chicken", "strands"),
    ("avocado_sliced", "avocado", "slivers"),
    ("potato_mash", "yellow_potato", "mound"),
    ("yellow_sauce", "aji_amarillo", "liquid"),
    ("beef_heart_cubes", "beef_heart", "cubes"),
    ("skewer_raw", "beef_heart", "skewer"),
    ("skewer_cooked", "beef_heart", "skewer_cooked"),
    ("chaufa", "rice", "fried_rice"),
    ("egg_scrambled", "eggs", "flecks"),
    ("spring_onion_chopped", "spring_onion", "flecks"),
    ("chicha", "purple_corn", "liquid"),
    ("bread_soaked", "bread", "mound"),
    ("onion_chopped", "onion", "flecks"),
    ("ginger_chopped", "ginger", "flecks"),
    ("garlic_chopped", "garlic", "flecks"),
    ("pineapple_pieces", "pineapple", "cubes"),
    ("sweet_potato_slices", "sweet_potato", "slivers"),
    ("choclo_kernels", "choclo", "flecks"),
    ("spaghetti_cooked", "spaghetti", "strands"),
    ("guanciale_crispy", "guanciale", "cooked_strips"),
    ("carbonara_cream", "pecorino", "liquid"),
    ("carbonara", "spaghetti", "fried_rice"),
    ("pecorino_grated", "pecorino", "flecks"),
]


def _cols(name: str) -> tuple[Color, Color, Color]:
    a, b, c = ING[name][1]
    return rgb(a), rgb(b), rgb(c)


def icon(name: str) -> Canvas:
    kind = ING[name][0]
    base, dark, light = _cols(name)
    cv = Canvas(32, 32)
    rng = _rng("icon", name)
    if kind == "round":
        cv.ellipse(5, 7, 22, 21, base)
        cv.ellipse(5, 18, 22, 10, dark)
        cv.ellipse(6, 7, 20, 17, base)
        cv.ellipse(10, 10, 5, 4, light)
        cv.rect(15, 3, 2, 5, rgb("53704a"))
    elif kind == "chili":
        for i in range(16):
            cv.rect(7 + i, 22 - i, 4 - i // 8, 4 - i // 8, base)
        cv.line(8, 24, 22, 10, dark)
        cv.px(11, 19, light)
        cv.rect(22, 6, 3, 4, rgb("53704a"))
    elif kind == "leaves":
        cv.vline(16, 14, 16, rgb("53704a"))
        cv.vline(12, 16, 14, rgb("53704a"))
        cv.vline(20, 16, 14, rgb("53704a"))
        for x, y in ((8, 8), (14, 4), (20, 7), (24, 12), (10, 13), (17, 11)):
            cv.ellipse(x - 3, y - 3, 8, 7, base)
            cv.px(x, y, light)
            cv.px(x + 1, y + 2, dark)
    elif kind in ("slab", "fillet"):
        cv.ellipse(3, 8, 26, 18, dark)
        cv.ellipse(3, 7, 26, 16, base)
        for k in range(3):
            cv.line(8 + k * 6, 10, 11 + k * 6, 20, light)
    elif kind == "long":
        for i in range(20):
            cv.rect(6 + i, 20 - i // 2, 5, 6, base)
        cv.line(7, 25, 26, 15, dark)
        cv.rect(23, 9, 6, 3, light if name == "spring_onion" else dark)
    elif kind == "bottle":
        cv.rect(13, 3, 6, 6, OUT)
        cv.rect(10, 9, 12, 20, OUT)
        cv.rect(11, 10, 10, 18, base)
        cv.rect(12, 11, 2, 15, light)
        cv.rect(12, 16, 8, 6, rgb("f3e6cc"))
    elif kind == "jar":
        cv.rect(9, 6, 14, 4, OUT)
        cv.rect(10, 7, 12, 2, rgb("a8322c"))
        cv.rect(8, 10, 16, 18, OUT)
        cv.rect(9, 11, 14, 16, base)
        cv.speckle(rng, 10, 13, 12, 12, [dark, light], 14)
    elif kind == "bag":
        _poly(cv, [(7, 10), (25, 10), (27, 28), (5, 28)], base, dark)
        cv.rect(8, 6, 16, 5, dark)
        cv.speckle(rng, 9, 14, 14, 12, [dark], 10)
    elif kind == "carton":
        cv.rect(9, 8, 14, 20, OUT)
        cv.rect(10, 9, 12, 18, base)
        cv.rect(10, 15, 12, 6, dark)
        _poly(cv, [(9, 8), (16, 3), (23, 8)], light, OUT)
    elif kind == "cheese":
        _poly(cv, [(4, 24), (28, 24), (28, 14), (8, 12)], base, dark)
        for x, y in ((12, 18), (20, 20), (24, 16)):
            cv.ellipse(x, y, 3, 3, dark)
    elif kind == "egg":
        for x in (6, 16):
            cv.ellipse(x, 9, 11, 15, dark)
            cv.ellipse(x, 9, 10, 13, base)
            cv.px(x + 3, 12, light)
    elif kind == "loaf":
        cv.ellipse(3, 10, 26, 16, dark)
        cv.ellipse(3, 9, 26, 14, base)
        for x in (9, 15, 21):
            cv.line(x, 12, x + 3, 16, light)
    elif kind == "bulb":
        cv.ellipse(7, 9, 18, 18, dark)
        cv.ellipse(7, 8, 18, 17, base)
        cv.vline(16, 9, 16, dark)
        cv.rect(15, 4, 2, 5, base)
    elif kind == "stick":
        for k in range(3):
            cv.rect(6 + k * 2, 10 + k * 5, 22, 4, base)
            cv.hline(6 + k * 2, 13 + k * 5, 22, dark)
    elif kind == "corn":
        cv.ellipse(9, 4, 14, 26, dark)
        cv.ellipse(10, 5, 12, 24, base)
        for y in range(7, 27, 3):
            for x in range(12, 21, 3):
                cv.px(x, y, light)
        _poly(cv, [(9, 28), (4, 14), (12, 24)], rgb("8fa86f"))
    elif kind == "dots":
        cv.ellipse(4, 16, 24, 12, rgb("e3d2b0"))
        for _ in range(9):
            x, y = rng.randrange(7, 22), rng.randrange(12, 22)
            cv.ellipse(x, y, 5, 5, base)
            cv.px(x + 1, y + 1, light)
    elif kind == "pineapple":
        cv.ellipse(8, 11, 16, 19, base)
        for y in range(13, 28, 4):
            cv.hline(10, y, 12, dark)
        for i, x in enumerate((10, 14, 18, 22)):
            _poly(cv, [(x - 2, 12), (x + 2, 12), (x + (i - 1.5) * 2, 2)], light)
    elif kind == "root":
        for x, y, w in ((5, 14, 12), (13, 10, 10), (17, 16, 11)):
            cv.ellipse(x, y, w, 8, base)
            cv.px(x + 3, y + 2, dark)
    return cv


def prepared(look: str, base_name: str) -> Canvas:
    base, dark, light = _cols(base_name)
    cv = Canvas(32, 32)
    rng = _rng("prep", look, base_name)
    if look == "cubes":
        for _ in range(9):
            x, y = rng.randrange(5, 22), rng.randrange(9, 22)
            cv.rect(x, y, 5, 5, dark)
            cv.rect(x, y, 4, 4, base)
            cv.px(x, y, light)
    elif look in ("slivers", "strips", "cooked_strips"):
        col = shade(base, 0.62) if look == "cooked_strips" else base
        for k in range(7):
            x, y = rng.randrange(4, 18), rng.randrange(8, 24)
            cv.rect(x, y, 10, 2, col)
            cv.hline(x + 1, y + 1, 8, dark)
            cv.px(x, y, light)
    elif look in ("flecks",):
        for _ in range(40):
            x, y = rng.randrange(5, 27), rng.randrange(10, 26)
            cv.rect(x, y, 2, 2, rng.choice((base, dark, light)))
    elif look == "liquid":
        cv.ellipse(4, 12, 24, 14, dark)
        cv.ellipse(5, 12, 22, 11, base)
        cv.ellipse(9, 14, 8, 3, light)
    elif look == "half":
        cv.ellipse(6, 8, 20, 20, dark)
        cv.ellipse(7, 9, 18, 18, light)
        for a in range(0, 360, 45):
            r = math.radians(a)
            cv.line(16, 18, round(16 + math.cos(r) * 7), round(18 + math.sin(r) * 7), base)
    elif look == "squeezed":
        _poly(cv, [(6, 22), (26, 22), (22, 14), (10, 14)], dark)
        cv.hline(8, 18, 16, light)
    elif look == "fries":
        for k in range(8):
            x, y = 6 + k * 3, 10 + (k % 3) * 2
            cv.rect(x, y, 3, 14, rgb("b89030"))
            cv.rect(x, y, 2, 13, rgb("f0c860"))
    elif look == "mound":
        cv.ellipse(5, 12, 22, 14, dark)
        cv.ellipse(5, 11, 22, 12, base)
        cv.speckle(rng, 8, 13, 16, 8, [light], 12)
    elif look == "strands":
        for k in range(10):
            x, y = rng.randrange(5, 20), rng.randrange(10, 24)
            cv.line(x, y, x + 8, y + rng.randrange(-3, 4), base)
            cv.px(x, y, dark)
    elif look in ("skewer", "skewer_cooked"):
        col = shade(base, 0.7) if look == "skewer_cooked" else base
        cv.line(2, 26, 30, 6, rgb("c8a070"))
        for k in range(4):
            x, y = 6 + k * 6, 20 - k * 4
            cv.rect(x, y - 2, 6, 6, dark)
            cv.rect(x, y - 2, 5, 5, col)
            if look == "skewer_cooked":
                cv.hline(x, y, 5, rgb("2a1a14"))
    elif look == "fried_rice":
        cv.ellipse(5, 11, 22, 14, rgb("b89050"))
        cv.ellipse(5, 10, 22, 12, rgb("d8b070"))
        cv.speckle(rng, 7, 12, 18, 8, [rgb("f8e080"), rgb("6f9a4a"), rgb("a83a2c")], 24)
    return cv


def unknown() -> Canvas:
    cv = Canvas(32, 32)
    cv.ellipse(6, 8, 20, 20, rgb("c9b48e"))
    cv.ellipse(8, 10, 16, 16, rgb("e3d2b0"))
    cv.rect(14, 12, 4, 2, rgb("8a6a52"))
    cv.rect(18, 14, 2, 4, rgb("8a6a52"))
    cv.rect(15, 18, 3, 2, rgb("8a6a52"))
    cv.rect(15, 22, 3, 2, rgb("8a6a52"))
    return cv


# --- board items: 128x64, whole and cut --------------------------------------------------
def _fillet(cv: Canvas) -> None:
    """The prototype's fish fillet, scaled to 128x64."""
    pts = [(4, 34), (16, 18), (40, 12), (96, 13), (118, 26), (124, 42), (112, 54), (80, 58), (34, 55), (12, 46)]
    _poly(cv, pts, P["fish"], P["fish_d"])
    for k in range(8):
        x = 30 + k * 11
        cv.line(x, 22, x - 6, 34, P["fish_l"])
        cv.line(x - 6, 34, x, 46, P["fish_l"])


def board_whole(name: str) -> Canvas:
    cv = Canvas(128, 64)
    if name == "fish":
        _fillet(cv)
        return cv
    big = icon(name)
    # Two (or three) big pixel-doubled copies side by side: readable on the 5" screen.
    big2 = Canvas(64, 64)
    big2.im = big.im.resize((64, 64), Image.NEAREST)
    count = 1 if ING[name][0] in ("slab", "long", "loaf", "pineapple") else 2
    if count == 1:
        wide = Canvas(128, 64)
        wide.im = big.im.resize((128, 64), Image.NEAREST)
        return wide
    cv.paste(big2, 0, 0)
    cv.paste(big2, 64, 0)
    return cv


def board_cut(name: str, pattern: str) -> Canvas:
    """Cut versions made from the whole one: gaps between strips (and rows for cubes)."""
    whole = board_whole(name)
    cv = Canvas(128, 64)
    rng = _rng("cut", name, pattern)
    if pattern in ("strips", "cubes"):
        cols = 8
        rows = 3 if pattern == "cubes" else 1
        for c in range(cols):
            for r in range(rows):
                x0, w = c * 16, 16
                y0, h = (r * 64 // rows), 64 // rows
                piece = whole.crop(x0, y0, w - 2, h - (2 if rows > 1 else 0))
                cv.paste(piece, x0 + (c - cols // 2) // 2, y0 + (r - 1) * 2 + rng.randrange(-1, 2))
    else:  # pieces / fine: a heap of small bits in the whole's colours
        colors = [whole.get(x, y) for x in range(0, 128, 3) for y in range(0, 64, 3)]
        colors = [c for c in colors if c[3] > 0] or [P["fish"]]
        size = 4 if pattern == "pieces" else 2
        for _ in range(260 if pattern == "fine" else 120):
            x, y = rng.randrange(14, 112), rng.randrange(14, 52)
            if (x - 64) ** 2 / 50**2 + (y - 33) ** 2 / 20**2 <= 1:
                cv.rect(x, y, size, size, rng.choice(colors))
    return cv


#: name -> (ingredient, pattern or None for whole)
BOARD: list[tuple[str, str, str | None]] = []
for _ing, _pats in {
    "fish": ("strips", "cubes"),
    "red_onion": ("strips",),
    "lime": ("strips",),
    "cilantro": ("fine",),
    "aji_limo": ("fine",),
    "beef": ("strips",),
    "tomato": ("pieces",),
    "potato": ("strips",),
    "yellow_potato": ("pieces",),
    "avocado": ("strips",),
    "chicken": ("fine",),
    "beef_heart": ("cubes",),
    "onion": ("fine",),
    "spring_onion": ("fine",),
    "aji_amarillo": ("fine",),
    "bread": ("pieces",),
    "garlic": ("fine",),
    "pineapple": ("pieces",),
    "ginger": ("fine",),
    "sweet_potato": ("strips",),
    "guanciale": ("pieces",),
}.items():
    BOARD.append((_ing, _ing, None))
    for _p in _pats:
        BOARD.append((f"{_ing}_{_p}", _ing, _p))


# --- sounds --------------------------------------------------------------------------------
def s_cut() -> Track:
    tr = Track(0.25)
    rng = random.Random("cut")
    tr.add(0.0, thump(820, 0.06), 0.5)
    tr.add(0.0, noise(0.03, 0.008, rng), 0.35)
    return tr


def s_pick() -> Track:
    tr = Track(0.3)
    tr.add(0.0, bell(note("A5"), 0.25, 0.08), 0.4)
    tr.add(0.06, bell(note("E6"), 0.2, 0.06), 0.3)
    return tr


def s_soft() -> Track:
    tr = Track(0.35)
    tr.add(0.0, bell(note("E4"), 0.3, 0.1, ((1, 1.0), (2, 0.1))), 0.45)
    tr.add(0.12, bell(note("C4"), 0.2, 0.08, ((1, 1.0),)), 0.35)
    return tr


def s_squeeze() -> Track:
    tr = Track(0.45)
    rng = random.Random("squeeze")
    s = noise(0.4, 0.16, rng, smooth=0.75)
    for i in range(len(s)):
        s[i] *= 0.5 + 0.5 * math.sin(i / RATE * 60)
    tr.add(0.0, s, 0.6)
    return tr


def s_stir() -> Track:
    tr = Track(0.5)
    rng = random.Random("stir")
    s = noise(0.45, 0.3, rng, smooth=0.9)
    for i in range(len(s)):
        s[i] *= math.sin(math.pi * i / len(s))
    tr.add(0.0, s, 0.7)
    return tr


def s_shake() -> Track:
    tr = Track(0.4)
    rng = random.Random("shake")
    for k in range(3):
        tr.add(k * 0.11, noise(0.05, 0.02, rng), 0.5)
    return tr


def s_sizzle() -> Track:
    tr = Track(2.4)
    rng = random.Random("sizzle-loop")
    s = noise(2.4, 99, rng, 0.15)
    for i in range(len(s)):
        s[i] *= 0.35 + 0.65 * (rng.random() < 0.05)
    tr.add(0.0, s, 0.5)
    return tr


def s_boil() -> Track:
    tr = Track(2.4)
    rng = random.Random("boil")
    for _ in range(26):
        t = rng.uniform(0, 2.3)
        tr.add(t, thump(rng.uniform(180, 320), 0.08), 0.25)
    tr.add(0.0, noise(2.4, 99, rng, 0.96), 0.2)
    return tr


def s_ding() -> Track:
    tr = Track(0.6)
    tr.add(0.0, bell(note("E6"), 0.5, 0.2), 0.5)
    return tr


def s_step() -> Track:
    tr = Track(0.9)
    for k, n in enumerate(("C5", "E5", "G5")):
        tr.add(k * 0.08, bell(note(n), 0.6, 0.25), 0.45)
    return tr


def s_fanfare() -> Track:
    """A short original flourish: charango-like plucks and a bell (no existing melody)."""
    tr = Track(2.2)
    rng = random.Random("fanfare")
    for k, (n, t) in enumerate((("G4", 0.0), ("C5", 0.14), ("E5", 0.28), ("G5", 0.42), ("E5", 0.7), ("G5", 0.84))):
        tr.add(t, pluck(note(n), 0.9, rng), 0.5)
    tr.add(0.84, bell(note("C6"), 1.3, 0.5, ((1, 1.0), (2, 0.3), (3, 0.1))), 0.45)
    tr.echo(0.12, 0.25)
    return tr


def s_flip() -> Track:
    tr = Track(0.4)
    rng = random.Random("flip")
    tr.add(0.0, noise(0.08, 0.03, rng, 0.4), 0.4)
    tr.add(0.05, thump(300, 0.1), 0.4)
    return tr


def s_mash() -> Track:
    tr = Track(0.3)
    rng = random.Random("mash")
    tr.add(0.0, thump(160, 0.12), 0.6)
    tr.add(0.0, noise(0.1, 0.05, rng, 0.85), 0.35)
    return tr


def s_pour() -> Track:
    tr = Track(0.8)
    rng = random.Random("pour")
    s = noise(0.75, 99, rng, 0.93)
    for i in range(len(s)):
        s[i] *= math.sin(math.pi * i / len(s)) * (0.7 + 0.3 * math.sin(i / RATE * 90))
    tr.add(0.0, s, 0.7)
    return tr


SOUNDS: list[tuple[str, Callable[[], Track], float]] = [
    ("cut", s_cut, 0.6),
    ("pick", s_pick, 0.5),
    ("soft", s_soft, 0.45),
    ("squeeze", s_squeeze, 0.5),
    ("stir", s_stir, 0.45),
    ("shake", s_shake, 0.5),
    ("sizzle", s_sizzle, 0.4),
    ("boil", s_boil, 0.4),
    ("ding", s_ding, 0.5),
    ("step", s_step, 0.5),
    ("fanfare", s_fanfare, 0.6),
    ("flip", s_flip, 0.5),
    ("mash", s_mash, 0.55),
    ("pour", s_pour, 0.5),
]


def build() -> list[Path]:
    SPRITES.mkdir(parents=True, exist_ok=True)
    AUDIO.mkdir(parents=True, exist_ok=True)
    written: list[Path] = []

    def save(name: str, img: Image.Image) -> None:
        path = SPRITES / name
        img.save(path, optimize=True)
        written.append(path)

    for theme in THEMES:
        save(f"counter-{theme}.png", counter(theme).im)
    save("board.png", board().im)
    save("stove.png", stove().im)
    save("grill.png", grill().im)

    props = []
    for _, draw in PROPS:
        cv = Canvas(64, 64)
        draw(cv)
        props.append(cv)
    save("props.png", _sheet(props, 8))

    icons = [unknown()] + [icon(n) for n in ING] + [prepared(look, base) for _, base, look in PREPARED]
    icon_names = ["unknown", *ING.keys(), *(n for n, _, _ in PREPARED)]
    save("ingredients.png", _sheet(icons, 16))

    board_frames = [board_whole(i) if p is None else board_cut(i, p) for _, i, p in BOARD]
    save("board-items.png", _sheet(board_frames, 8))

    manifest = {
        "props": {name: i for i, (name, _) in enumerate(PROPS)},
        "icons": {name: i for i, name in enumerate(icon_names)},
        "board": {name: i for i, (name, _, _) in enumerate(BOARD)},
    }
    path = SPRITES / "ingredients.json"
    path.write_text(json.dumps(manifest, indent=2, sort_keys=False) + "\n")
    written.append(path)

    for name, make, peak in SOUNDS:
        path = AUDIO / f"{name}.wav"
        tr = make()
        if name in ("sizzle", "boil"):
            from uba_fx import _seamless

            tr = _seamless(tr)
        tr.write(path, peak=peak)
        written.append(path)
    return written


if __name__ == "__main__":
    for p in build():
        print(p.relative_to(FRONTEND))
