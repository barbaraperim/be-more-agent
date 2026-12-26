"""Biblioteca da UNESP and its hidden dungeon: effect frames, the mural close-up, fictional
book covers, the light texture and original sounds.

    sprites/unesp/
        fx.png        16x16 frames (FX_FRAMES order): page, zzz, monitor, stamp, dust,
                      flame0..2 (green), book0..1 (floating), spark, key, scroll, rune, cobweb
        mural.png     the "As 40s" wall drawing, close up (MURAL_SIZE)
        covers.png    the fictional book covers (COVERS order, 32x44 each)
        tome.png      the mysterious book (the Enchiridion), close up (64x80); its green
                      stone is dark (the game lights it once the drawing is restored)
        tome_sheet_erased.png  the sheet pinned inside its back cover: a drawing whose face
                      was erased, only the silhouette and broken strokes left (64x80)
        tome_sheet.png         the same sheet restored: the 40s mural's figure (64x80)
        light.png     white radial glow (tinted in game)
    audio/unesp/
        library.wav   quiet room tone: the hum of fluorescent tubes, a far page now and then
        dungeon.wav   a low, slow drone with distant whispers of wind (no words)
        flame.wav     soft crackle of a green flame
        page.wav      a page turning
        keys.wav      typing on an old keyboard
        stamp.wav     the return counter's date stamp
        rumble.wav    something heavy moves behind a shelf
        mystery.wav   the mysterious book's chime
        shutter.wav   BMO taking a picture (the mural, "Registrar na Cartografia")

The mural close-up is an original horned skull-sorcerer (a hood, one curled horn and one
broken, hollow eyes with a faint green glow) painted on concrete, with the artist's
signature "@aragaios" underneath. It is a homage to Luís's drawing, drawn from scratch: it
does not copy any existing character. Every sound is synthesised here.
"""

from __future__ import annotations

import math
import random
from pathlib import Path

from PIL import Image

from pixel import Canvas, rgb, shade
from sprites import OUT, ui_text, ui_text_width
from uba_fx import _seamless
from uba_fx import light as _light
from worldmap_sounds import RATE, Track, bell, noise, note, square, thump

FX_FRAMES = [
    "page",
    "zzz",
    "monitor",
    "stamp",
    "dust",
    "flame0",
    "flame1",
    "flame2",
    "book0",
    "book1",
    "spark",
    "key",
    "scroll",
    "rune",
    "cobweb",
]
COVERS = [
    "tcc",
    "vampiros",
    # Freud's "A Interpretação dos Sonhos", on the Psicologia shelf: a night-blue cover, a moon.
    "sonhos",
    "guerreiros",
    "gatos",
    "imortalidade",
    "catalogo",
    # Discoveries (docs/discoveries.md): the Goethe book, on the Artes shelf.
    "goethe",
]
MURAL_SIZE = (128, 112)
SIGNATURE = "@aragaios"

C = {
    "concrete": rgb("d9d8d2"),
    "concrete_d": rgb("c4c3bc"),
    "concrete_l": rgb("e8e7e2"),
    "ink": rgb("15161a"),
    "ink2": rgb("23302a"),
    "green": rgb("3f6b48"),
    "green_d": rgb("2b4a34"),
    "green_l": rgb("5f8f62"),
    "glow": rgb("8de08a"),
    "glow_l": rgb("d4ffc8"),
    "bone": rgb("d9d6c4"),
    "bone_d": rgb("a9a691"),
    "bone_l": rgb("f2f0e2"),
    "purple": rgb("4a3a66"),
    "purple_d": rgb("2e2442"),
    "gold": rgb("c9a84e"),
    "paper": rgb("efe6cf"),
    "paper_d": rgb("d8caa6"),
    "white": rgb("f4f2ea"),
}


def _rng(*key: object) -> random.Random:
    return random.Random("/".join(map(str, key)))


def _sheet(frames: list[Canvas], cols: int) -> Image.Image:
    fw, fh = frames[0].w, frames[0].h
    rows = (len(frames) + cols - 1) // cols
    img = Image.new("RGBA", (cols * fw, rows * fh), (0, 0, 0, 0))
    for i, cv in enumerate(frames):
        img.alpha_composite(cv.im, ((i % cols) * fw, (i // cols) * fh))
    return img


# --- 16x16 effect frames -------------------------------------------------------------------
def page() -> Canvas:
    cv = Canvas(16, 16)
    cv.rect(3, 4, 10, 8, OUT)
    cv.rect(4, 5, 4, 6, C["paper"])
    cv.rect(8, 5, 4, 6, C["paper_d"])
    for y in (6, 8):
        cv.hline(5, y, 2, rgb("8a7a5a"))
        cv.hline(9, y, 2, rgb("8a7a5a"))
    return cv


def zzz() -> Canvas:
    cv = Canvas(16, 16)
    col = rgb("e8e6f2")
    for x0, y0, s in ((2, 9, 4), (8, 4, 3)):
        cv.hline(x0, y0, s, col)
        cv.line(x0 + s - 1, y0, x0, y0 + s - 1, col)
        cv.hline(x0, y0 + s - 1, s, col)
    return cv


def monitor() -> Canvas:
    cv = Canvas(16, 16)
    cv.rect(2, 2, 12, 9, OUT)
    cv.rect(3, 3, 10, 7, rgb("2f6b8a"))
    cv.hline(4, 4, 6, rgb("bfe4f2"))
    cv.hline(4, 6, 4, rgb("bfe4f2"))
    cv.hline(4, 8, 7, rgb("7fc0d8"))
    cv.rect(7, 11, 2, 2, OUT)
    cv.rect(5, 13, 6, 1, OUT)
    return cv


def stamp() -> Canvas:
    cv = Canvas(16, 16)
    cv.rect(6, 2, 4, 5, rgb("6a4632"))
    cv.rect(4, 7, 8, 3, OUT)
    cv.rect(5, 8, 6, 1, rgb("a8322c"))
    cv.rect(3, 12, 10, 2, rgb("a8322c"))
    return cv


def dust() -> Canvas:
    cv = Canvas(16, 16)
    rng = _rng("dust")
    for _ in range(7):
        cv.px(rng.randrange(2, 14), rng.randrange(2, 14), (230, 222, 200, 170))
    return cv


def flame(k: int) -> Canvas:
    """A small green supernatural flame (three frames)."""
    cv = Canvas(16, 16)
    sway = (0, 1, -1)[k]
    for y in range(3, 14):
        half = max(0, int(4 * math.sin(math.pi * (y - 2) / 12)))
        dx = round(sway * (13 - y) / 10)
        cv.hline(8 - half + dx, y, half * 2, C["green_l"])
        if half > 1:
            cv.hline(8 - half + 1 + dx, y, half * 2 - 2, C["glow"])
        if half > 2 and y > 8:
            cv.hline(8 - 1 + dx, y, 2, C["glow_l"])
    cv.px(8 + sway, 2, C["glow"])
    return cv


def floating_book(k: int) -> Canvas:
    """A book flapping its covers like wings (two frames)."""
    cv = Canvas(16, 16)
    open_ = k == 0
    cv.rect(7, 6, 2, 6, C["purple_d"])  # spine
    if open_:
        cv.rect(2, 5, 5, 6, C["purple"])
        cv.rect(9, 5, 5, 6, C["purple"])
        cv.rect(3, 6, 4, 4, C["paper"])
        cv.rect(9, 6, 4, 4, C["paper_d"])
    else:
        cv.rect(4, 3, 3, 8, C["purple"])
        cv.rect(9, 3, 3, 8, C["purple"])
        cv.vline(5, 4, 6, C["paper"])
        cv.vline(10, 4, 6, C["paper_d"])
    cv.px(8, 8, C["glow"])
    return cv


def spark() -> Canvas:
    cv = Canvas(16, 16)
    for x, y in ((8, 4), (8, 12), (4, 8), (12, 8)):
        cv.px(x, y, C["glow"])
    cv.rect(7, 7, 3, 3, C["glow_l"])
    return cv


def key() -> Canvas:
    cv = Canvas(16, 16)
    gold = C["gold"]
    cv.ellipse(2, 5, 6, 6, OUT)
    cv.ellipse(3, 6, 4, 4, gold)
    cv.px(5, 8, OUT)
    cv.rect(7, 7, 7, 2, OUT)
    cv.hline(7, 7, 6, gold)
    cv.rect(11, 9, 1, 2, gold)
    cv.rect(13, 9, 1, 2, gold)
    return cv


def scroll() -> Canvas:
    cv = Canvas(16, 16)
    cv.rect(3, 4, 10, 8, OUT)
    cv.rect(4, 5, 8, 6, C["paper"])
    cv.rect(2, 3, 2, 10, C["paper_d"])
    cv.rect(12, 3, 2, 10, C["paper_d"])
    cv.hline(5, 7, 6, rgb("6a5a3a"))
    cv.hline(5, 9, 4, rgb("6a5a3a"))
    return cv


def rune() -> Canvas:
    """The strange green symbol (the mysterious book, the inscriptions)."""
    cv = Canvas(16, 16)
    g = C["glow"]
    cv.ellipse(3, 3, 10, 10, C["green_d"])
    cv.ellipse(4, 4, 8, 8, (0, 0, 0, 0))
    cv.vline(8, 2, 12, g)
    cv.line(4, 10, 8, 5, g)
    cv.line(12, 10, 8, 5, g)
    cv.hline(6, 11, 5, g)
    return cv


def cobweb() -> Canvas:
    cv = Canvas(16, 16)
    web = (220, 220, 230, 150)
    cv.line(0, 0, 15, 15, web)
    cv.hline(0, 0, 16, web)
    cv.vline(0, 0, 16, web)
    for r in (4, 8, 12):
        cv.line(r, 0, 0, r, web)
    return cv


def fx_frames() -> list[Canvas]:
    frames = {
        "page": page(),
        "zzz": zzz(),
        "monitor": monitor(),
        "stamp": stamp(),
        "dust": dust(),
        "flame0": flame(0),
        "flame1": flame(1),
        "flame2": flame(2),
        "book0": floating_book(0),
        "book1": floating_book(1),
        "spark": spark(),
        "key": key(),
        "scroll": scroll(),
        "rune": rune(),
        "cobweb": cobweb(),
    }
    assert list(frames) == FX_FRAMES
    return list(frames.values())


# --- the mural, close up ------------------------------------------------------------------
def mural() -> Canvas:
    """The wall drawing as seen up close: spray paint on a concrete panel, the signature
    "@aragaios" in white underneath. An original skull-sorcerer (see the module docstring)."""
    w, h = MURAL_SIZE
    cv = Canvas(w, h, C["concrete"])
    rng = _rng("mural")
    for _ in range(420):  # concrete grain
        cv.px(rng.randrange(w), rng.randrange(h), rng.choice([C["concrete_d"], C["concrete_l"]]))
    for x in (0, 42, 85):  # panel joints
        cv.vline(x, 0, h, C["concrete_d"])
    cv.hline(0, h - 1, w, C["concrete_d"])

    cx = w // 2
    # the spray splash: a rough dark cloud, overspray dots and drips
    for y in range(6, 86):
        t = (y - 5) / 81
        half = int(46 * math.sin(math.pi * t) ** 0.8) + rng.randrange(-2, 3)
        cv.hline(cx - half, y, half * 2, C["ink"] if (y // 3) % 4 else C["ink2"])
    for _ in range(140):
        a = rng.uniform(0, math.tau)
        r = rng.uniform(40, 52)
        cv.px(int(cx + math.cos(a) * r), int(46 + math.sin(a) * r * 0.85), C["ink"])
    for dx in (-30, -18, -6, 14, 27, 35):
        length = rng.randrange(5, 14)
        cv.vline(cx + dx, 80, length, C["ink"])
        cv.px(cx + dx, 80 + length, C["ink2"])

    # the hood: a tall rounded shape with a darker rim
    cv.ellipse(cx - 30, 12, 60, 64, C["green_d"])
    cv.ellipse(cx - 27, 15, 54, 58, C["green"])
    for y in range(18, 60, 3):  # folds
        cv.px(cx - 24 + (y % 5), y, C["green_l"])
        cv.px(cx + 22 - (y % 4), y + 1, C["green_d"])

    # horns: the left curls up and out of the hood; the right is snapped off, jagged
    for i in range(18):
        t = i / 17
        hx = int(cx - 25 - 12 * math.sin(t * math.pi * 0.8))
        hy = int(30 - 26 * t)
        size = 6 - int(t * 4)
        cv.rect(hx - size // 2, hy, size, 3, C["bone_d"])
        cv.rect(hx - size // 2 + 1, hy, max(1, size - 2), 2, C["bone"])
    for i in range(7):
        cv.rect(cx + 21 + i, 26 - i * 2, 6 - i // 2, 3, C["bone"] if i % 2 else C["bone_d"])
    for dx, dy in ((27, 12), (29, 14), (30, 11)):  # the break
        cv.px(cx + dx, dy, C["ink"])

    # the skull
    cv.ellipse(cx - 17, 26, 34, 32, C["bone"])
    cv.ellipse(cx - 15, 27, 26, 12, C["bone_l"])
    cv.rect(cx - 10, 52, 20, 10, C["bone"])
    cv.rect(cx - 10, 60, 20, 2, C["bone_d"])
    for k in range(6):  # a crack down the forehead
        cv.px(cx + 3 + (k % 2), 28 + k * 2, C["bone_d"])
    # hollow eyes, the faint green glow deep inside
    for ex in (cx - 13, cx + 3):
        cv.ellipse(ex, 38, 11, 9, C["ink"])
        cv.rect(ex + 4, 41, 3, 3, C["green"])
        cv.px(ex + 5, 42, C["glow"])
    # nose and teeth
    cv.rect(cx - 2, 48, 4, 3, C["ink"])
    cv.px(cx - 1, 51, C["ink"])
    for tx in range(cx - 9, cx + 10, 4):
        cv.vline(tx, 55, 5, C["ink"])
    cv.hline(cx - 10, 54, 20, C["bone_d"])

    # robe collar with a rune
    cv.rect(cx - 24, 64, 48, 10, C["green_d"])
    cv.hline(cx - 24, 64, 48, C["green_l"])
    cv.rect(cx - 3, 66, 6, 6, C["ink"])
    cv.vline(cx, 66, 6, C["glow"])
    cv.hline(cx - 2, 69, 5, C["glow"])

    # a little overspray of green glow around the eyes, like a second can
    for _ in range(26):
        cv.px(cx + rng.randrange(-22, 22), 36 + rng.randrange(-4, 14), C["glow"] if rng.random() < 0.3 else C["green_l"])

    # the signature, in white paint, under the drawing
    sw = ui_text_width(SIGNATURE)
    sx, sy = w - sw - 10, h - 15
    ui_text(cv, sx + 1, sy + 1, SIGNATURE, C["ink"])
    ui_text(cv, sx, sy, SIGNATURE, C["white"])
    cv.line(sx, sy + 10, sx + sw, sy + 9, C["white"])  # the underline flourish
    return cv


# --- fictional book covers -----------------------------------------------------------------
COVER_STYLE = {
    "tcc": (rgb("2f5a8a"), rgb("e8e2d0"), "TCC"),
    "vampiros": (rgb("5a1f2c"), rgb("e8c15a"), "VAMP"),
    "sonhos": (rgb("2e3566"), rgb("e8d6a8"), ""),
    "guerreiros": (rgb("3f6b48"), rgb("f2c14e"), "G&P"),
    "gatos": (rgb("e0873a"), rgb("2e2a33"), "1/97"),
    "imortalidade": (rgb("2e2a33"), rgb("c9c3e6"), "∞") ,
    "catalogo": (rgb("8a8478"), rgb("f4f2ea"), "?"),
    "goethe": (rgb("6b4a2e"), rgb("e8d6a8"), "G"),
}


def cover(kind: str) -> Canvas:
    base, ink, mark = COVER_STYLE[kind]
    cv = Canvas(32, 44)
    cv.rect(0, 0, 32, 44, OUT)
    cv.rect(1, 1, 30, 42, base)
    cv.rect(1, 1, 4, 42, shade(base, 0.75))  # spine
    cv.hline(7, 6, 21, ink)
    cv.hline(7, 37, 21, ink)
    if kind == "sonhos":
        # a crescent moon and three little stars (dreams), instead of letters
        cv.ellipse(11, 12, 13, 13, ink)
        cv.ellipse(15, 10, 12, 12, base)
        for sx, sy in ((23, 12), (26, 21), (20, 27)):
            cv.px(sx, sy, ink)
        return cv
    label = mark if all(ch in "TCVAMPZG&1/97?" for ch in mark) else "*"
    lw = ui_text_width(label)
    ui_text(cv, 18 - lw // 2, 17, label, ink)
    return cv


def tome() -> Canvas:
    """The mysterious book, close up: an old leather tome in the style of a legendary hero's
    handbook. Metal corners and clasps, a peach panel with the title, a ring of six gems around
    a sword between grapes, a dove and a skull, two little shields below. One green gem (on
    the right) is the "strange green glow" the chapter talks about (TomeView pulses over it).
    """
    W, H = 64, 80
    cv = Canvas(W, H)
    ink = rgb("2b1d1a")
    leather, leather_d, leather_l = rgb("b07c52"), rgb("8e5f3c"), rgb("c08c60")
    metal, metal_l, metal_d = rgb("6e6878"), rgb("8f89a0"), rgb("4a4552")
    peach, peach_l = rgb("f0b487"), rgb("f7c9a0")
    ring, ring_d = rgb("d49b6a"), rgb("b27b4e")
    pal = {
        "k": ink,
        "m": metal,
        "M": metal_l,
        "n": metal_d,
        "g": rgb("b35872"),
        "G": rgb("d6809a"),
        "f": rgb("5aa35a"),
        "F": rgb("3d7b41"),
        "d": rgb("9c80b6"),
        "D": rgb("7a6194"),
        "s": rgb("f4e4b2"),
        "S": rgb("d9c48e"),
        "b": rgb("cdc3d8"),
        "B": rgb("e8e2ef"),
        "h": rgb("8a8197"),
        "H": rgb("c8bfd2"),
        "p": peach_l,
    }

    def art(x: int, y: int, rows: list[str]) -> None:
        for dy, row in enumerate(rows):
            for dx, ch in enumerate(row):
                if ch in pal:
                    cv.px(x + dx, y + dy, pal[ch])

    def mirrored(rows: list[str]) -> list[str]:
        return [r[::-1] for r in rows]

    # --- the leather -------------------------------------------------------------------
    cv.rect(0, 0, W, H, ink)
    cv.rect(1, 1, W - 2, H - 2, leather)
    rng = random.Random("enchiridion")
    for _ in range(26):  # scratches
        x, y = rng.randrange(3, W - 8), rng.randrange(3, H - 4)
        cv.hline(x, y, rng.randrange(2, 5), leather_d)
    cv.speckle(rng, 2, 2, W - 4, H - 4, [leather_l, leather_d], 60, only_on=leather)
    # a worn, torn corner at the bottom right
    for i in range(7):
        cv.hline(W - 2 - i, H - 9 + i, i + 1, rgb("e8d9b8"))
    cv.line(W - 9, H - 2, W - 2, H - 9, leather_d)

    # metal corners (top left drawn, the others mirrored) and the side clasps
    corner = [
        "kkkkkkkkkk",
        "kMMMMMMMmk",
        "kMmmmmmmnk",
        "kMmnmmmnk.",
        "kMmmnmnk..",
        "kMmmmnk...",
        "kMmnmk....",
        "kMmmk.....",
        "kmnk......",
        "kkk.......",
    ]
    art(1, 1, corner)
    art(W - 11, 1, mirrored(corner))
    art(1, H - 11, corner[::-1])
    art(W - 11, H - 11, mirrored(corner[::-1]))
    clasp = ["kk..", "kMk.", "kmmk", "kmnk", "kmmk", "kMk.", "kk.."]
    for y in (24, 48):
        art(1, y, clasp)
        art(W - 5, y, mirrored(clasp))

    # --- the panel ---------------------------------------------------------------------
    px0, py0, pw, ph = 9, 5, 46, 71
    cv.rect(px0, py0, pw, ph, ink)
    cv.rect(px0 + 1, py0 + 1, pw - 2, ph - 2, peach)
    for x in (px0, px0 + pw - 1):  # rounded corners
        for y in (py0, py0 + ph - 1):
            cv.px(x, y, leather)

    # the title, in little 3x6 letters with a flourish under the first and last
    glyphs = {
        "E": ["###", "#..", "##.", "#..", "#..", "###"],
        "N": ["#..#", "##.#", "##.#", "#.##", "#.##", "#..#"],
        "C": [".##", "#..", "#..", "#..", "#..", ".##"],
        "H": ["#.#", "#.#", "###", "#.#", "#.#", "#.#"],
        "I": ["#", "#", "#", "#", "#", "#"],
        "R": ["##.", "#.#", "##.", "##.", "#.#", "#.#"],
        "D": ["##.", "#.#", "#.#", "#.#", "#.#", "##."],
        "O": [".#.", "#.#", "#.#", "#.#", "#.#", ".#."],
    }
    word = "ENCHIRIDION"
    width = sum(len(glyphs[ch][0]) + 1 for ch in word) - 1
    tx = 32 - width // 2
    for ch in word:
        for gy, row in enumerate(glyphs[ch]):
            for gx, bit in enumerate(row):
                if bit == "#":
                    cv.px(tx + gx, 9 + gy, ink)
        tx += len(glyphs[ch][0]) + 1
    # a little swash under the word, curling up at both ends
    left, right = 32 - width // 2, 32 - width // 2 + width - 1
    cv.hline(left + 2, 16, width - 4, ink)
    cv.px(left + 1, 15, ink)
    cv.px(right - 1, 15, ink)

    # --- the ring of gems --------------------------------------------------------------
    cx, cy = 32, 40
    cv.ellipse(cx - 19, cy - 19, 39, 39, ink)
    cv.ellipse(cx - 18, cy - 18, 37, 37, ring)
    cv.ellipse(cx - 13, cy - 13, 27, 27, ink)
    cv.ellipse(cx - 12, cy - 12, 25, 25, peach_l)
    for a in range(0, 360, 40):  # cracks between the stones
        t = math.radians(a + 20)
        cv.line(
            round(cx + 13 * math.sin(t)),
            round(cy - 13 * math.cos(t)),
            round(cx + 17 * math.sin(t)),
            round(cy - 17 * math.cos(t)),
            ring_d,
        )
    # --- grapes and their leaf (left), a dove and a skull (right) ----------------------
    art(16, 30, [
        "...kkk....",
        "..kfffk.k.",
        ".kfFfffkFk",
        "kffFffffkk",
        ".kfffFffk.",
        "..kkfffk..",
        "....kkk...",
    ])
    art(17, 38, [
        "...kkk.kkk.....",
        "..kGgkkGggk....",
        ".kkgggkgggkkk..",
        "kGgkkkkkkkGggk.",
        "kgggkGgkGgggkk.",
        ".kkkkgggkgkkGgk",
        "..kGgkkkkkGgggk",
        "..kgggkGgkkgkk.",
        "...kkkkgggkk...",
        "....kGgkkgk....",
        "....kgggkk.....",
        ".....kkk.......",
    ])
    art(34, 30, [
        "......kkk..",
        ".....kdddk.",
        ".....kdkdkSS",
        "kk...kdddk..",
        "kdk.kddddk..",
        "kddkdDDDdk..",
        ".kddDDDDDdk.",
        "..kkDDDDddk.",
        "....kkkkkk..",
    ])
    art(35, 40, [
        "..kkkkk..",
        ".ksssssk.",
        "ksssssssk",
        "kskksskkk",
        "kskksskkk",
        "ksssksssk",
        ".kssssSk.",
        ".kskskSk.",
        "..kkkkk..",
    ])

    gems = [
        (-35, rgb("f2d34a")),
        (25, rgb("7fd8e6")),
        (-80, rgb("e05aa8")),
        (80, None),  # the green one: dark until the drawing is restored (TomeView lights it)
        (-125, rgb("4fbf5e")),
        (125, rgb("8a4fc0")),
    ]
    for deg, c in gems:
        t = math.radians(deg)
        gx = round(cx + 15.5 * math.sin(t))
        gy = round(cy - 15.5 * math.cos(t))
        cv.rect(gx - 2, gy - 2, 5, 5, ink)
        if c is None:  # an empty, dull stone
            cv.rect(gx - 1, gy - 1, 3, 3, rgb("34433a"))
            cv.px(gx - 1, gy - 1, rgb("52645a"))
            continue
        cv.rect(gx - 1, gy - 1, 3, 3, c)
        cv.px(gx - 1, gy - 1, rgb("ffffff"))
        cv.px(gx + 1, gy + 1, shade(c, 0.7))

    # --- the sword ---------------------------------------------------------------------
    art(29, 20, [
        "..kk..",
        ".kBbk.",
        "kBBbbk",
    ])
    for y in range(23, 57):
        cv.px(29, y, ink)
        cv.px(30, y, pal["B"])
        cv.px(31, y, pal["B"])
        cv.px(32, y, pal["b"])
        cv.px(33, y, pal["h"])
        cv.px(34, y, ink)
    art(22, 56, [
        "kk................kk",
        "knkkkkkkkkkkkkkkkknk",
        "knnnnnnnmmmmnnnnnnnk",
        ".kkkkkkkkkkkkkkkkkk.",
    ])
    art(29, 60, [
        ".kkkk.",
        ".knnk.",
        ".knmk.",
        ".knnk.",
        ".knmk.",
        "kkkkkk",
        "kbbbbk",
        "kbkbbk",
        "kbbbBk",
        ".kkkk.",
    ])

    # --- two little shields -------------------------------------------------------------
    shield = [
        "kkkkkkkkk",
        "khhhkHHHk",
        "khkhkHHHk",
        "khhhkHHHk",
        "kkkkkkkkk",
        "kHHHkhhhk",
        "kHHHkhkhk",
        ".kHHkhhk.",
        "..kkkkk..",
    ]
    art(12, 62, shield)
    art(43, 62, mirrored(shield))
    return cv


def tome_sheet(erased: bool) -> Canvas:
    """The sheet pinned inside the Enchiridion's back cover: the 40s mural's figure as an ink
    sketch on paper (traced from `mural()`, so the two clearly match). Erased: the face rubbed
    out, the strokes broken, the green gone; only the silhouette and the horns survive."""
    W, H = 64, 80
    cv = Canvas(W, H)
    paper, paper_d, paper_l = rgb("efe0bd"), rgb("d8c39a"), rgb("f7ecd2")
    sepia, sepia_l, ink = rgb("7a5a3c"), rgb("b39470"), rgb("3b2a20")
    bone, green = rgb("fbf3de"), rgb("4fd16a")
    cv.rect(0, 0, W, H, sepia)
    cv.rect(1, 1, W - 2, H - 2, paper)
    rng = _rng("sheet")
    cv.speckle(rng, 2, 2, W - 4, H - 4, [paper_d, paper_l], 90, only_on=paper)
    # trace the mural: dark paint -> ink, mid tones -> sepia, bone -> paper with a pen outline
    src = mural().im.crop((12, 2, 116, 98)).convert("RGB")
    fw, fh, ox, oy = 56, 52, 4, 8
    small = src.resize((fw, fh), Image.LANCZOS)
    marks: dict[tuple[int, int], str] = {}
    for y in range(fh):
        for x in range(fw):
            r, g, b = small.getpixel((x, y))  # type: ignore[misc]
            lum = 0.3 * r + 0.59 * g + 0.11 * b
            if lum < 70:
                k = "ink"
            elif lum < 120:
                k = "sepia"
            elif r - b > 14 and lum > 140:
                k = "bone"
            elif lum < 165:
                k = "sepia_l"
            else:
                continue
            marks[(ox + x, oy + y)] = k
    if erased:
        frag = _rng("sheet-erased")

        def on_face(p: tuple[int, int]) -> bool:
            return ((p[0] - 32) / 11.5) ** 2 + ((p[1] - 30) / 12.5) ** 2 <= 1

        def survives(k: str) -> bool:
            if k == "sepia_l":
                return frag.random() < 0.3
            return k == "bone" or frag.random() >= 0.3

        marks = {p: k for p, k in marks.items() if not on_face(p) and survives(k)}
    colors = {"ink": ink, "sepia": sepia, "sepia_l": sepia_l, "bone": bone}
    for (x, y), k in marks.items():
        cv.px(x, y, colors[k])
    for (x, y), k in marks.items():  # the pen outline around the horns and the skull
        if k == "bone":
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                if (x + dx, y + dy) not in marks:
                    cv.px(x + dx, y + dy, ink)
    if erased:
        for i in range(9):  # eraser rubs over the face
            y0 = 20 + i * 2
            cv.line(22 + frag.randrange(3), y0 + 4, 42 - frag.randrange(3), y0, paper_l)
        cv.speckle(frag, 20, 17, 25, 26, [paper_d, sepia_l], 30, only_on=paper)
        cv.speckle(frag, 20, 17, 25, 26, [paper_d], 20, only_on=paper_l)
    else:
        for x in (28, 37):  # the green deep in the eyes
            cv.px(x, 29, green)
    return cv


# --- sounds --------------------------------------------------------------------------------
def library_room() -> Track:
    """Quiet room tone: 100/120 Hz tube hum, air, and a far page turning now and then."""
    seconds = 8.0
    tr = Track(seconds + 0.4)
    rng = _rng("library-room")
    n = len(tr.buf)
    lp = 0.0
    for i in range(n):
        t = i / RATE
        hum = 0.05 * math.sin(math.tau * 120 * t) + 0.02 * math.sin(math.tau * 240 * t)
        lp += (rng.uniform(-1, 1) - lp) * 0.02
        tr.buf[i] = hum + lp * 0.25
    for _ in range(3):
        t = rng.uniform(0.5, seconds - 1)
        tr.add(t, page_rustle_samples(rng), 0.25)
    return _seamless(tr, 0.4)


def page_rustle_samples(rng: random.Random) -> list[float]:
    r = noise(0.55, 0.3, rng, 0.6)
    return [v * math.sin(math.pi * i / len(r)) * (0.6 + 0.4 * math.sin(i / RATE * 40)) for i, v in enumerate(r)]


def page_turn() -> Track:
    tr = Track(0.7)
    tr.add(0.0, page_rustle_samples(_rng("page")), 0.7)
    return tr


def keys() -> Track:
    tr = Track(1.2)
    rng = _rng("keys")
    t = 0.0
    while t < 1.0:
        tr.add(t, thump(rng.uniform(900, 1400), 0.03), 0.25)
        tr.add(t, noise(0.02, 0.01, rng), 0.2)
        t += rng.uniform(0.07, 0.16)
    return tr


def stamp_sound() -> Track:
    tr = Track(0.5)
    tr.add(0.0, thump(160, 0.2), 0.7)
    tr.add(0.0, noise(0.05, 0.02, _rng("stamp")), 0.3)
    return tr


def dungeon_drone() -> Track:
    """A slow, low drone with soft wind: mysterious, never scary."""
    seconds = 10.0
    tr = Track(seconds + 0.5)
    rng = _rng("dungeon")
    n = len(tr.buf)
    lp = 0.0
    f1, f2 = note("A1"), note("E2")
    for i in range(n):
        t = i / RATE
        swell = 0.6 + 0.4 * math.sin(math.tau * t / seconds)
        v = 0.12 * math.sin(math.tau * f1 * t) + 0.07 * math.sin(math.tau * f2 * t * 1.003)
        lp += (rng.uniform(-1, 1) - lp) * (0.01 + 0.008 * math.sin(t * 0.7))
        tr.buf[i] = v * swell + lp * 0.5
    for k, n_ in enumerate(("E4", "G4", "D4")):  # a far, glassy bell now and then
        tr.add(1.5 + k * 3.1, bell(note(n_), 2.5, 1.2, ((1, 1.0), (2.76, 0.3))), 0.08)
    return _seamless(tr, 0.5)


def flame_crackle() -> Track:
    seconds = 3.0
    tr = Track(seconds + 0.2)
    rng = _rng("flame")
    lp = 0.0
    for i in range(len(tr.buf)):
        lp += (rng.uniform(-1, 1) - lp) * 0.05
        tr.buf[i] = lp * 0.4
    for _ in range(16):
        tr.add(rng.uniform(0, seconds), noise(0.015, 0.006, rng), rng.uniform(0.2, 0.5))
    return _seamless(tr, 0.2)


def rumble() -> Track:
    tr = Track(1.6)
    rng = _rng("rumble")
    r = noise(1.5, 0.9, rng, 0.97)
    tr.add(0.0, r, 1.0)
    tr.add(0.0, square(55, 1.4, 0.8, 0.5), 0.15)
    return tr


def mystery() -> Track:
    tr = Track(2.4)
    for k, n_ in enumerate(("E4", "A#4", "D5", "A#5")):
        tr.add(k * 0.22, bell(note(n_), 1.8, 0.9, ((1, 1.0), (2.76, 0.4), (5.4, 0.1))), 0.3 - k * 0.04)
    tr.add(0.0, square(note("E2"), 2.0, 1.2, 0.3), 0.05)
    return tr


def shutter() -> Track:
    """BMO's camera: a soft mechanical click, a short air burst, a tiny confirming beep."""
    tr = Track(0.45)
    rng = _rng("shutter")
    tr.add(0.0, thump(1800, 0.02), 0.5)
    tr.add(0.0, noise(0.06, 0.02, rng), 0.35)
    tr.add(0.07, thump(1200, 0.02), 0.4)
    tr.add(0.12, square(note("E6"), 0.08, 0.06), 0.12)
    return tr


def build_fx(sprite_dir: Path, audio_dir: Path) -> list[Path]:
    sprite_dir.mkdir(parents=True, exist_ok=True)
    audio_dir.mkdir(parents=True, exist_ok=True)
    written = []
    images = [
        ("fx.png", _sheet(fx_frames(), 8)),
        ("mural.png", mural().im),
        ("covers.png", _sheet([cover(k) for k in COVERS], len(COVERS))),
        ("tome.png", tome().im),
        ("tome_sheet_erased.png", tome_sheet(True).im),
        ("tome_sheet.png", tome_sheet(False).im),
        ("light.png", _light()),
    ]
    for name, img in images:
        path = sprite_dir / name
        img.save(path, optimize=True)
        written.append(path)
    sounds = [
        ("library.wav", library_room, 0.35),
        ("dungeon.wav", dungeon_drone, 0.45),
        ("flame.wav", flame_crackle, 0.4),
        ("page.wav", page_turn, 0.5),
        ("keys.wav", keys, 0.45),
        ("stamp.wav", stamp_sound, 0.6),
        ("rumble.wav", rumble, 0.6),
        ("mystery.wav", mystery, 0.55),
        ("shutter.wav", shutter, 0.5),
    ]
    for name, make, peak in sounds:
        path = audio_dir / name
        make().write(path, peak=peak)
        written.append(path)
    return written
