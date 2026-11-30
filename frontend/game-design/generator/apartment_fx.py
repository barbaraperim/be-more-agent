"""Small animated/overlay sprites for the apartment interactions. All original pixel art.

Sheets (written by build_interior.py into public/assets/games/sprites/apartment/):

- fx.png           16x16 frames, see FX_FRAMES for the order
- tv.png           48x32 frames: the TV programmes (two frames each), static, off
- fridge-items.png 16x16 icons, see FRIDGE_ITEMS
- mirror-frame.png the close-up round mirror frame (cherry wood), hole in the middle
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image

from interior import C
from pixel import Canvas, Color, rgb, shade
from sprites import OUT

FX_FRAMES = [
    "washer0", "washer1", "washer2", "washer3",
    "kibble", "heart", "note1", "note2",
    "z", "bubble", "sparkle", "drop",
    "steam", "plate", "wine_glass", "water_glass",
    "pan", "sun", "moon", "star",
]  # fmt: skip
TV_FRAMES = ["vampire0", "vampire1", "adventure0", "adventure1", "music0", "music1", "static", "off"]
FRIDGE_ITEMS = ["water", "leftovers", "wine", "cat_food", "ice_cream_beans", "lemon", "soda", "brigadeiro"]
MIRROR_SIZE = 144
MIRROR_HOLE = 112


def _sheet(frames: list[Canvas], cols: int) -> Image.Image:
    fw, fh = frames[0].w, frames[0].h
    rows = (len(frames) + cols - 1) // cols
    img = Image.new("RGBA", (cols * fw, rows * fh), (0, 0, 0, 0))
    for i, cv in enumerate(frames):
        img.alpha_composite(cv.im, ((i % cols) * fw, (i // cols) * fh))
    return img


def _pixels(cv: Canvas, rows: list[str], x: int, y: int, palette: dict[str, Color]) -> None:
    for dy, row in enumerate(rows):
        for dx, ch in enumerate(row):
            if ch in palette:
                cv.px(x + dx, y + dy, palette[ch])


# --- fx ----------------------------------------------------------------------------
def washer(frame: int) -> Canvas:
    """Just the round door of the washing machine, with laundry tumbling inside."""
    cv = Canvas(16, 16)
    cv.ellipse(4, 6, 8, 8, C["steel_d"])
    cv.ellipse(5, 7, 6, 6, rgb("6fa8c4"))
    angle = frame * math.pi / 2
    for i, col in enumerate((C["rose"], C["mustard"], C["white"])):
        a = angle + i * 2.1
        cv.px(round(8 + math.cos(a) * 1.6), round(10 + math.sin(a) * 1.6), col)
    cv.px(6, 8, C["glass"])
    return cv


def kibble() -> Canvas:
    cv = Canvas(16, 16)
    for x, y, col in ((5, 8, "k"), (7, 8, "l"), (9, 8, "k"), (6, 9, "l"), (8, 9, "k"), (10, 9, "l"), (7, 10, "k"), (6, 7, "k"), (8, 7, "l")):
        cv.px(x, y, C["kibble"] if col == "k" else shade(C["kibble"], 1.3))
    return cv


def icon(rows: list[str], palette: dict[str, Color]) -> Canvas:
    cv = Canvas(16, 16)
    h = len(rows)
    w = max(len(r) for r in rows)
    _pixels(cv, rows, (16 - w) // 2, (16 - h) // 2, palette)
    return cv


HEART = [".##.##.", "#######", "#######", ".#####.", "..###..", "...#..."]
NOTE1 = ["...##", "...#.", "...#.", "...#.", ".###.", "####.", ".##.."]
NOTE2 = [".####", ".#..#", ".#..#", ".#..#", "##.##", "##.##"]
ZZ = ["#####", "...#.", "..#..", ".#...", "#####"]
SPARKLE = ["..#..", "..#..", "##.##", "..#..", "..#.."]
STAR = ["...#...", "..###..", "#######", ".#####.", ".##.##.", "#.....#"]


def fx_frames() -> list[Canvas]:
    red, ink, white = C["red"], OUT, C["white"]
    frames: dict[str, Canvas] = {}
    for i in range(4):
        frames[f"washer{i}"] = washer(i)
    frames["kibble"] = kibble()
    frames["heart"] = icon(HEART, {"#": red})
    frames["note1"] = icon(NOTE1, {"#": ink})
    frames["note2"] = icon(NOTE2, {"#": ink})
    frames["z"] = icon(ZZ, {"#": rgb("4a5a8a")})
    bubble = Canvas(16, 16)
    bubble.ellipse(4, 4, 8, 8, rgb("cfeaf2"))
    bubble.ellipse(5, 5, 6, 6, (0, 0, 0, 0))
    bubble.px(6, 6, white)
    frames["bubble"] = bubble
    frames["sparkle"] = icon(SPARKLE, {"#": C["gold"]})
    frames["drop"] = icon([".#.", "###", "###", ".#."], {"#": rgb("6fb7e0")})
    steam = Canvas(16, 16)
    for x, y in ((6, 12), (7, 11), (7, 10), (6, 9), (6, 8), (7, 7), (9, 11), (10, 10), (10, 9), (9, 8)):
        steam.px(x, y, (240, 240, 240, 200))
    frames["steam"] = steam
    plate = Canvas(16, 16)
    plate.ellipse(2, 5, 12, 8, OUT)
    plate.ellipse(3, 6, 10, 6, white)
    plate.ellipse(5, 7, 6, 4, C["mustard"])  # arroz e feijão, obviously
    plate.px(6, 8, C["kibble"])
    plate.px(8, 9, C["kibble"])
    plate.px(9, 8, C["leaf_l"])
    frames["plate"] = plate
    frames["wine_glass"] = icon([".###.", ".###.", ".###.", "..#..", "..#..", ".###."], {"#": C["wine"]})
    frames["water_glass"] = icon(["#...#", "#~~~#", "#~~~#", "#~~~#", "#####"], {"#": C["steel"], "~": rgb("9fd0e6")})
    pan = Canvas(16, 16)
    pan.ellipse(2, 5, 10, 8, C["black"])
    pan.ellipse(4, 7, 5, 4, white)
    pan.px(6, 8, C["mustard"])
    pan.rect(11, 8, 4, 2, C["walnut"])
    frames["pan"] = pan
    sun = Canvas(16, 16)
    sun.ellipse(4, 4, 8, 8, C["gold"])
    for x, y in ((8, 1), (8, 14), (1, 8), (14, 8)):
        sun.px(x, y, C["gold"])
    frames["sun"] = sun
    moon = Canvas(16, 16)
    moon.ellipse(4, 3, 9, 9, rgb("f3edc8"))
    moon.ellipse(7, 2, 8, 8, (0, 0, 0, 0))
    frames["moon"] = moon
    frames["star"] = icon(STAR, {"#": rgb("f3edc8")})
    return [frames[name] for name in FX_FRAMES]


# --- tv ----------------------------------------------------------------------------
def tv_frame(name: str) -> Canvas:
    cv = Canvas(48, 32, C["black"])
    if name.startswith("vampire"):
        f = int(name[-1])
        cv.rect(0, 0, 48, 32, rgb("2b2d4a"))
        cv.ellipse(34, 3, 9, 9, rgb("f3edc8"))
        # castle silhouette
        cv.rect(4, 18, 22, 14, rgb("15141f"))
        for tx in (4, 12, 20):
            cv.rect(tx, 12, 6, 8, rgb("15141f"))
            cv.px(tx + 2, 15, C["gold"] if (tx + f) % 3 else rgb("15141f"))
        cv.rect(14, 24, 3, 8, C["gold"])
        # a bat flapping
        bx, by = 30 + f * 2, 14 - f
        wings = [("#.....#", "##.#.##", ".#####.", "...#..."), ("..#.#..", ".#####.", "##.#.##", "#.....#")][f]
        _pixels(cv, list(wings), bx, by, {"#": rgb("0c0b12")})
        cv.rect(0, 30, 48, 2, rgb("1e1d33"))
    elif name.startswith("adventure"):
        f = int(name[-1])
        cv.rect(0, 0, 48, 32, rgb("8fd3f0"))
        cv.ellipse(-6, 18, 34, 22, rgb("6db04b"))
        cv.ellipse(18, 20, 40, 20, rgb("5a9a40"))
        cv.ellipse(6 + f, 4, 10, 4, C["white"])
        cv.ellipse(28 - f, 7, 12, 4, C["white"])
        # a big tree with a little house on it (original)
        cv.rect(33, 12, 4, 12, C["walnut"])
        cv.ellipse(27, 4, 16, 11, C["leaf"])
        cv.rect(30, 10, 8, 5, C["wood_l"])
        cv.px(33, 12, C["black"])
        # a tiny hero raising a sword
        cv.rect(14, 19, 3, 5, rgb("3a8fd0"))
        cv.rect(14, 16, 3, 3, C["white"])
        cv.vline(18, 12 + f, 6, C["steel_l"])
        cv.px(18, 11 + f, C["gold"] if f else C["white"])
    elif name.startswith("music"):
        f = int(name[-1])
        cv.rect(0, 0, 48, 32, rgb("3a1f4a"))
        for i, col in enumerate((C["rose"], C["gold"], C["teal"], C["red"])):
            cv.ellipse(4 + i * 11, 2 + ((i + f) % 2) * 2, 6, 6, (*col[:3], 120))
        heights = [(5, 12, 8, 14, 6, 10, 13, 7), (11, 6, 13, 8, 12, 5, 9, 14)][f]
        for i, hgt in enumerate(heights):
            cv.rect(4 + i * 5, 30 - hgt, 4, hgt, [C["rose"], C["gold"], C["teal"]][i % 3])
        _pixels(cv, NOTE1, 20 + f * 4, 3, {"#": C["white"]})
    elif name == "static":
        import random

        rng = random.Random(4)
        for y in range(32):
            for x in range(48):
                v = rng.randrange(60, 230)
                cv.px(x, y, (v, v, v, 255))
    return cv


# --- fridge items ---------------------------------------------------------------------
def fridge_item(name: str) -> Canvas:
    cv = Canvas(16, 16)
    if name == "water":
        cv.rect(6, 1, 4, 2, C["teal"])
        cv.rect(5, 3, 6, 11, rgb("9fd0e6"))
        cv.rect(5, 6, 6, 3, C["white"])
        cv.vline(6, 4, 9, rgb("cfeaf2"))
        cv.frame(5, 3, 6, 11, C["steel_d"])
    elif name == "leftovers":
        cv.rect(2, 6, 12, 7, C["steel_l"])
        cv.frame(2, 6, 12, 7, C["steel_d"])
        cv.rect(3, 7, 5, 5, C["white"])
        cv.rect(8, 7, 5, 5, C["kibble"])
        cv.rect(1, 4, 14, 2, C["teal"])
    elif name == "wine":
        cv.rect(7, 0, 2, 4, C["wine_d"])
        cv.rect(5, 4, 6, 11, C["wine_d"])
        cv.rect(5, 8, 6, 4, C["cream"])
        cv.px(7, 9, C["wine"])
        cv.vline(6, 5, 9, C["wine"])
    elif name == "cat_food":
        cv.rect(3, 3, 10, 10, C["mustard"])
        cv.frame(3, 3, 10, 10, shade(C["mustard"], 0.7))
        _pixels(cv, ["#.#", "###", ".#."], 6, 6, {"#": C["black"]})
    elif name == "ice_cream_beans":
        cv.rect(2, 5, 12, 9, C["white"])
        cv.frame(2, 5, 12, 9, C["steel_d"])
        cv.rect(1, 3, 14, 2, C["rose"])
        cv.rect(4, 8, 8, 3, C["rose"])  # "Napolitano" label
        cv.px(6, 9, C["kibble"])
        cv.px(9, 9, C["white"])
    elif name == "lemon":
        cv.ellipse(3, 4, 10, 9, C["leaf_l"])
        cv.ellipse(4, 5, 8, 7, rgb("e9f5a0"))
        for a in range(0, 6):
            ang = a * math.pi / 3
            cv.px(round(8 + math.cos(ang) * 2.5), round(8.5 + math.sin(ang) * 2.5), C["leaf"])
    elif name == "soda":
        cv.rect(5, 2, 6, 12, rgb("2f8a3a"))
        cv.rect(5, 6, 6, 4, C["red"])
        cv.hline(5, 2, 6, C["steel_l"])
        cv.vline(6, 3, 10, rgb("4fb45a"))
    elif name == "brigadeiro":
        cv.ellipse(2, 7, 12, 7, C["steel_d"])
        cv.ellipse(3, 5, 10, 7, rgb("4a2c1f"))
        for x, y in ((5, 6), (8, 7), (10, 6), (7, 9), (11, 9)):
            cv.px(x, y, C["mustard"])
        cv.rect(13, 3, 1, 6, C["walnut_l"])  # the spoon stays in the pan
    return cv


# --- mirror close-up --------------------------------------------------------------------
def mirror_frame() -> Canvas:
    size, hole = MIRROR_SIZE, MIRROR_HOLE
    cv = Canvas(size, size)
    c = (size - 1) / 2
    r_out, r_in = size / 2 - 1, hole / 2
    for y in range(size):
        for x in range(size):
            d = math.hypot(x - c, y - c)
            if d > r_out:
                continue
            if d <= r_in - 0.5:
                continue  # transparent: the photo shows through
            t = (d - r_in) / (r_out - r_in)
            if d > r_out - 1.2 or d < r_in + 0.8:
                col = OUT
            elif t < 0.25:
                col = C["cherry_d"]
            elif t < 0.6:
                col = C["cherry"]
            else:
                col = C["cherry_l"]
            # light from the top-left, a seam like the real frame's joints
            ang = math.atan2(y - c, x - c)
            if col not in (OUT,) and -2.6 < ang < -1.2 and 0.3 < t < 0.8:
                col = shade(col, 1.18)
            if col not in (OUT,) and abs(ang - 0.25) < 0.012 * (size / (d + 1)):
                col = C["cherry_d"]
            cv.px(x, y, col)
    return cv


def build_fx(out_dir: Path) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    files = {
        "fx.png": _sheet(fx_frames(), 8),
        "tv.png": _sheet([tv_frame(n) for n in TV_FRAMES], 4),
        "fridge-items.png": _sheet([fridge_item(n) for n in FRIDGE_ITEMS], 8),
        "mirror-frame.png": mirror_frame().im,
    }
    written = []
    for name, img in files.items():
        path = out_dir / name
        img.save(path, optimize=True)
        written.append(path)
    return written
