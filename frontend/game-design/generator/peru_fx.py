"""Sprites, light texture and sounds for the Restaurante Peruano. All original, all generated.

Written by build_peru_restaurant.py into public/assets/games/sprites/peru/ and
public/assets/games/audio/peru/:

- fx.png          16x16 frames, see FX_FRAMES (steam, sizzle, plates, drinks, a recipe page,
                  golden sparkles, ingredients, the service bell...)
- dishes.png      32x32 pixel illustrations of the dishes, in DISHES order (the menu and
                  the recipe book draw unknown dishes as dark silhouettes of the same frame)
- landscapes.png  96x64 frames for the TV slideshow and the painting close-up: LANDSCAPES
- book.png        the chef's open recipe notebook (background of the book UI)
- menu.png        the menu card (background of the menu UI)
- rope.png        the cord across the kitchen door while it is closed
- light.png       a soft white radial glow, tinted and scaled per light kind in game
- murmur.wav      dining-room murmur (unintelligible voices, no words) - loops
- kitchen.wav     a quiet kitchen bed: simmering, a knife now and then - loops
- music-andina.wav an ORIGINAL Andean-inspired instrumental (charango-like plucks and a
                  breathy flute-like lead over a soft bombo); composed here, nothing sampled
- cutlery.wav, sizzle.wav, chop.wav, bell.wav, page.wav, serve.wav  one-shots

and, shared by the generic memory viewer (sprites/memories/, audio/memories/):

- frame-3x4.png             a delicate pixel frame around a 3:4 hole (the memory photos)
- date_with_luis_pov.wav    the memory's own original sound (rising bells, a soft flute)
"""

from __future__ import annotations

import math
import random
from pathlib import Path

from PIL import Image

from pixel import Canvas, Color, rgb, shade
from sprites import OUT
from uba_fx import _seamless, _voice
from uba_fx import light as _light
from worldmap_sounds import RATE, Track, bell, noise, note, pluck, square, thump

FX_FRAMES = [
    "steam0",
    "steam1",
    "sizzle",
    "plate",
    "chicha",
    "pisco",
    "page",
    "sparkle0",
    "sparkle1",
    "bell",
    "fish",
    "lime",
    "onion",
    "chili",
    "cilantro",
    "note",
]
#: Dish ids, in the order of dishes.png (must match peru/recipes.ts).
DISHES = [
    "ceviche",
    "lomo_saltado",
    "aji_de_gallina",
    "causa_limena",
    "papa_a_la_huancaina",
    "arroz_chaufa",
    "anticuchos",
    "chicha_morada",
    "pisco_sour",
    "carbonara",
]
LANDSCAPES = ["machu_picchu", "vinicunca", "cusco", "lima", "andes"]
MEMORY_HOLE = (117, 156)  # 3:4, like the photos (portrait)
MEMORY_BORDER = 12

C = {
    "terra": rgb("c4673f"),
    "terra_d": rgb("9a4a2c"),
    "red": rgb("a8322c"),
    "red_l": rgb("c94a3c"),
    "cream": rgb("f3e6cc"),
    "cream_d": rgb("dccaa6"),
    "paper": rgb("f6ecd6"),
    "paper_d": rgb("e3d2b0"),
    "ink": rgb("4a2e20"),
    "wood": rgb("6b4530"),
    "wood_d": rgb("4a2e20"),
    "green": rgb("6f8a5a"),
    "green_d": rgb("53704a"),
    "green_l": rgb("8fa86f"),
    "gold": rgb("e8c15a"),
    "gold_l": rgb("fff0b0"),
    "orange": rgb("e0873a"),
    "beige": rgb("d8b98a"),
    "white": rgb("fbf7ee"),
    "plate": rgb("f4f1ea"),
    "plate_d": rgb("cfc8b8"),
    "purple": rgb("5a1f52"),
    "purple_l": rgb("8a3a7a"),
    "lime": rgb("7ab04a"),
    "lime_d": rgb("5a8a32"),
    "onion": rgb("9a3a7a"),
    "chili": rgb("e0a020"),
    "fish": rgb("eadfd0"),
    "beef": rgb("7a3a22"),
    "beef_l": rgb("9a5032"),
    "potato": rgb("e8c25a"),
    "rice": rgb("f2ecdc"),
    "sky": rgb("9cc3d8"),
    "sky_l": rgb("c6e0ea"),
    "snow": rgb("f4f6f8"),
    "rock": rgb("8c8a7c"),
    "rock_d": rgb("6a685c"),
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
def steam(k: int) -> Canvas:
    cv = Canvas(16, 16)
    col = (255, 255, 255, 170)
    for i in range(3):
        x = 4 + i * 4
        for y in range(2, 13):
            dx = round(math.sin((y + k * 3 + i * 2) * 0.7))
            if (y + i) % 4 != 0:
                cv.px(x + dx, y, col)
    return cv


def sizzle() -> Canvas:
    cv = Canvas(16, 16)
    for x, y in ((3, 8), (6, 5), (9, 9), (12, 6), (8, 12), (4, 12), (12, 11)):
        cv.px(x, y, C["gold_l"])
        cv.px(x, y + 1, C["orange"])
    return cv


def plate() -> Canvas:
    cv = Canvas(16, 16)
    cv.ellipse(1, 5, 14, 9, OUT)
    cv.ellipse(2, 6, 12, 7, C["plate"])
    cv.ellipse(4, 7, 8, 4, C["fish"])
    cv.px(6, 8, C["onion"])
    cv.px(9, 8, C["green"])
    cv.px(8, 9, C["chili"])
    return cv


def chicha() -> Canvas:
    cv = Canvas(16, 16)
    cv.rect(5, 4, 6, 10, OUT)
    cv.rect(6, 5, 4, 8, C["purple_l"])
    cv.rect(6, 7, 4, 6, C["purple"])
    cv.px(6, 5, C["white"])
    return cv


def pisco() -> Canvas:
    cv = Canvas(16, 16)
    cv.rect(5, 3, 6, 8, OUT)
    cv.rect(6, 4, 4, 6, rgb("f0e6b0"))
    cv.rect(6, 4, 4, 2, C["white"])  # the foam
    cv.px(8, 5, rgb("6a3a22"))  # a drop of bitters
    cv.vline(7, 11, 3, OUT)
    cv.hline(5, 14, 6, OUT)
    return cv


def page() -> Canvas:
    cv = Canvas(16, 16)
    cv.rect(3, 1, 10, 14, OUT)
    cv.rect(4, 2, 8, 12, C["paper"])
    for k in range(4):
        cv.hline(5, 4 + k * 2, 6 - (k % 2) * 2, C["paper_d"])
    cv.px(11, 2, C["paper_d"])
    cv.px(10, 13, C["terra"])
    return cv


def sparkle(k: int) -> Canvas:
    cv = Canvas(16, 16)
    r = 3 if k == 0 else 5
    cv.vline(8, 8 - r, r * 2 + 1, C["gold"])
    cv.hline(8 - r, 8, r * 2 + 1, C["gold"])
    cv.px(8, 8, C["gold_l"])
    if k == 1:
        for dx, dy in ((-2, -2), (2, -2), (-2, 2), (2, 2)):
            cv.px(8 + dx, 8 + dy, C["gold_l"])
    return cv


def service_bell() -> Canvas:
    cv = Canvas(16, 16)
    cv.ellipse(3, 5, 10, 8, OUT)
    cv.ellipse(4, 6, 8, 6, C["gold"])
    cv.px(6, 7, C["gold_l"])
    cv.rect(2, 11, 12, 2, OUT)
    cv.rect(7, 3, 2, 2, OUT)
    return cv


def ingredient(kind: str) -> Canvas:
    cv = Canvas(16, 16)
    if kind == "fish":
        cv.ellipse(2, 5, 10, 6, OUT)
        cv.ellipse(3, 6, 8, 4, rgb("b8c8d0"))
        cv.rect(11, 5, 3, 6, OUT)
        cv.px(12, 7, rgb("b8c8d0"))
        cv.px(5, 7, OUT)
    elif kind == "lime":
        cv.ellipse(3, 3, 10, 10, OUT)
        cv.ellipse(4, 4, 8, 8, C["lime"])
        cv.px(6, 6, rgb("b8e07a"))
        cv.px(8, 2, C["green_d"])
    elif kind == "onion":
        cv.ellipse(3, 4, 10, 10, OUT)
        cv.ellipse(4, 5, 8, 8, C["onion"])
        cv.vline(8, 2, 3, C["green"])
        cv.px(6, 7, rgb("c86aa8"))
    elif kind == "chili":
        cv.line(4, 12, 11, 4, OUT)
        cv.line(5, 12, 12, 4, C["chili"])
        cv.line(5, 11, 11, 5, C["chili"])
        cv.px(12, 3, C["green"])
    else:  # cilantro
        cv.vline(8, 7, 7, C["green_d"])
        for x, y in ((5, 4), (8, 2), (11, 4), (6, 7), (10, 7)):
            cv.ellipse(x - 1, y - 1, 3, 3, C["green"])
    return cv


def music_note() -> Canvas:
    cv = Canvas(16, 16)
    cv.ellipse(3, 10, 5, 4, C["gold"])
    cv.vline(7, 3, 9, C["gold"])
    cv.hline(7, 3, 5, C["gold"])
    cv.px(11, 4, C["gold"])
    return cv


def fx_frames() -> list[Canvas]:
    return [
        steam(0),
        steam(1),
        sizzle(),
        plate(),
        chicha(),
        pisco(),
        page(),
        sparkle(0),
        sparkle(1),
        service_bell(),
        ingredient("fish"),
        ingredient("lime"),
        ingredient("onion"),
        ingredient("chili"),
        ingredient("cilantro"),
        music_note(),
    ]


# --- 32x32 dish illustrations -------------------------------------------------------------
def _dish_plate(cv: Canvas, color: Color = C["plate"], deep: bool = False) -> None:
    cv.ellipse(1, 9, 30, 21, OUT)
    cv.ellipse(2, 10, 28, 19, shade(color, 0.9))
    cv.ellipse(3, 10, 26, 17, color)
    if deep:
        cv.ellipse(6, 12, 20, 13, shade(color, 0.86))


def dish(kind: str) -> Canvas:
    cv = Canvas(32, 32)
    rng = _rng("dish", kind)
    if kind == "ceviche":
        _dish_plate(cv, deep=True)
        for _ in range(9):  # cubes of fish
            x, y = rng.randrange(8, 22), rng.randrange(13, 21)
            cv.rect(x, y, 3, 3, C["fish"])
            cv.px(x, y, C["white"])
        for k in range(5):  # red onion slivers
            cv.hline(9 + k * 3, 12 + k % 3, 3, C["onion"])
        cv.ellipse(20, 18, 7, 6, C["potato"])  # sweet potato
        cv.ellipse(5, 17, 5, 5, C["lime"])  # lime half
        cv.ellipse(6, 18, 3, 3, rgb("c8e090"))
        for x, y in ((14, 16), (11, 19), (17, 14)):
            cv.px(x, y, C["green"])
            cv.px(x + 1, y, C["chili"])
        cv.rect(23, 11, 4, 3, rgb("e8d080"))  # choclo
    elif kind == "lomo_saltado":
        _dish_plate(cv)
        cv.ellipse(5, 16, 11, 9, C["rice"])  # rice
        for k in range(6):  # fries
            cv.rect(16 + k * 2, 13 + (k % 3), 2, 7, C["potato"])
        for _ in range(7):  # beef strips, tomato, onion
            x, y = rng.randrange(9, 22), rng.randrange(12, 22)
            cv.rect(x, y, 4, 2, C["beef"])
            cv.px(x, y, C["beef_l"])
        cv.rect(12, 18, 3, 2, C["red_l"])
        cv.rect(18, 20, 3, 2, C["red_l"])
        cv.hline(10, 15, 4, C["onion"])
        cv.px(14, 13, C["green"])
    elif kind == "aji_de_gallina":
        _dish_plate(cv)
        cv.ellipse(5, 14, 22, 12, rgb("e8b83a"))  # the creamy yellow sauce
        cv.ellipse(8, 15, 14, 7, rgb("f2cc5a"))
        cv.ellipse(18, 13, 9, 7, C["rice"])
        cv.ellipse(7, 20, 6, 5, C["white"])  # egg
        cv.ellipse(8, 21, 3, 3, C["gold"])
        cv.ellipse(14, 15, 3, 3, rgb("2a1a2a"))  # an olive
        cv.ellipse(23, 21, 4, 4, C["potato"])
    elif kind == "causa_limena":
        _dish_plate(cv)
        outlined = [(rgb("f2cc5a"), 20), (rgb("eadfd0"), 16), (rgb("f2cc5a"), 12)]
        for col, y in outlined:  # layered potato terrine
            cv.rect(9, y, 14, 4, OUT)
            cv.rect(10, y + 1, 12, 3, col)
        cv.rect(10, 17, 12, 2, rgb("7ab04a"))  # avocado layer
        cv.ellipse(13, 9, 6, 4, C["white"])  # egg slice on top
        cv.px(15, 10, C["gold"])
        cv.px(19, 11, rgb("2a1a2a"))
    elif kind == "papa_a_la_huancaina":
        _dish_plate(cv)
        for x, y in ((6, 13), (14, 12), (20, 15), (9, 19), (17, 20)):
            cv.ellipse(x, y, 7, 6, rgb("f0e0b0"))
        cv.ellipse(5, 13, 22, 11, (232, 184, 58, 220))  # huancaína sauce over the potatoes
        cv.ellipse(9, 15, 12, 6, rgb("f2cc5a"))
        cv.ellipse(10, 20, 5, 4, C["white"])
        cv.ellipse(11, 21, 3, 2, C["gold"])
        cv.ellipse(21, 13, 3, 3, rgb("2a1a2a"))
        cv.rect(3, 15, 4, 6, C["green_l"])  # lettuce
    elif kind == "arroz_chaufa":
        _dish_plate(cv)
        cv.ellipse(6, 11, 20, 15, rgb("c89a5a"))  # fried rice (soy-tinted)
        cv.ellipse(8, 12, 15, 10, rgb("d8ae6a"))
        for _ in range(14):
            x, y = rng.randrange(8, 24), rng.randrange(12, 24)
            cv.px(x, y, rng.choice([C["green"], rgb("f2cc5a"), C["beef_l"], C["white"]]))
        cv.rect(13, 10, 6, 2, C["green_l"])  # spring onion on top
    elif kind == "anticuchos":
        _dish_plate(cv)
        for k in range(2):  # two skewers
            y = 13 + k * 6
            cv.hline(3, y + 1, 26, C["wood"])
            for j in range(4):
                cv.rect(6 + j * 5, y - 1, 4, 4, C["beef"])
                cv.px(6 + j * 5, y - 1, C["beef_l"])
                cv.px(8 + j * 5, y + 1, rgb("3a1a12"))
        cv.ellipse(18, 22, 7, 5, C["potato"])
        cv.ellipse(7, 22, 6, 4, rgb("e8d080"))  # choclo
    elif kind == "chicha_morada":
        cv.rect(9, 6, 14, 22, OUT)  # a tall glass
        cv.rect(10, 7, 12, 20, rgb("dbe8ec"))
        cv.rect(10, 11, 12, 16, C["purple_l"])
        cv.rect(10, 15, 12, 12, C["purple"])
        cv.vline(11, 11, 15, rgb("b05aa0"))
        cv.rect(13, 12, 3, 2, rgb("e0c070"))  # a bit of pineapple
        cv.rect(17, 3, 2, 10, C["red_l"])  # straw
        cv.ellipse(20, 3, 6, 6, C["lime"])  # lime slice on the rim
    elif kind == "carbonara":
        _dish_plate(cv)
        cv.ellipse(6, 11, 20, 13, rgb("e8c870"))  # a nest of creamy spaghetti
        for k in range(6):  # swirled strands
            cv.ellipse(8 + k % 2, 12 + k, 16 - k * 2, 10 - k, rgb("f4dc8a") if k % 2 else rgb("d8b050"))
        cv.ellipse(12, 15, 8, 5, rgb("f4dc8a"))
        for _ in range(7):  # crispy guanciale
            x, y = rng.randrange(8, 23), rng.randrange(12, 22)
            cv.rect(x, y, 2, 2, rgb("b0603a"))
            cv.px(x, y, rgb("f0c8a8"))
        for _ in range(14):  # black pepper
            cv.px(rng.randrange(8, 25), rng.randrange(11, 23), rgb("2a2a2a"))
        for x, y in ((11, 13), (17, 12), (20, 18)):  # pecorino flakes
            cv.px(x, y, C["white"])
    else:  # pisco_sour
        cv.ellipse(7, 4, 18, 8, OUT)  # a coupe glass
        cv.ellipse(8, 5, 16, 6, C["white"])  # the foam
        cv.rect(8, 9, 16, 8, OUT)
        cv.rect(9, 9, 14, 7, rgb("efe2a0"))
        for x in (12, 16, 20):
            cv.px(x, 6, rgb("6a3a22"))  # drops of bitters on the foam
        cv.vline(15, 17, 9, OUT)
        cv.vline(16, 17, 9, OUT)
        cv.ellipse(9, 25, 14, 4, OUT)
        cv.ellipse(10, 25, 12, 3, rgb("dbe8ec"))
    return cv


# --- 96x64 landscapes (TV slideshow, painting close-up) -------------------------------------
def landscape(kind: str) -> Canvas:
    w, h = 96, 64
    cv = Canvas(w, h, C["sky"])
    rng = _rng("land", kind)
    cv.rect(0, 0, w, 14, C["sky_l"])
    if kind == "machu_picchu":
        # Huayna Picchu, a steep green peak, behind the citadel's stone terraces
        for x in range(w):
            peak = max(0, 50 - abs(x - 66) * 2.1)
            ridge = max(0, 30 - abs(x - 20) * 0.6)
            top = h - max(peak, ridge, 14)
            for y in range(int(top), h):
                cv.px(x, y, C["green_d"] if y < top + 3 or x % 9 else C["green"])
        for x in range(w):  # a lighter ridge in front
            top = h - 20 - 4 * math.sin(x * 0.08)
            for y in range(int(top), h):
                cv.px(x, y, C["green"])
        for row in range(5):  # terraces
            y = h - 18 + row * 3
            cv.hline(6 + row * 3, y, 62 - row * 6, C["green_l"])
            cv.hline(6 + row * 3, y + 1, 62 - row * 6, C["green_d"])
        for k in range(9):  # stone ruins
            x = 14 + k * 6
            bh = rng.choice((4, 5, 6))
            cv.rect(x, h - 26 - bh // 2, 5, bh, C["rock"])
            cv.hline(x, h - 26 - bh // 2, 5, rgb("b3b0a0"))
            cv.px(x + 2, h - 25, C["rock_d"])
        for cx, cy in ((12, 6), (78, 9)):  # mist / clouds
            cv.ellipse(cx, cy, 16, 5, C["white"])
    elif kind == "vinicunca":
        bands = [rgb("b24a3a"), rgb("d9894a"), rgb("e8c15a"), rgb("5aa59a"), rgb("a88abc"), rgb("c9603c"), rgb("e8d8b0")]
        for x in range(w):
            top = h - max(12, 46 - abs(x - 48) * 0.95)
            for y in range(int(top), h):
                j = y - int(top)
                cv.px(x, y, bands[(j + (x // 6) % 2 + int(3 * math.sin(x * 0.12))) // 4 % len(bands)])
        for x in range(w):  # brown foothills
            top = h - 10 - 3 * math.sin(x * 0.15)
            for y in range(int(top), h):
                cv.px(x, y, rgb("8a6a4a"))
        cv.ellipse(70, 4, 20, 6, C["white"])
        cv.ellipse(8, 2, 12, 4, C["white"])
    elif kind == "cusco":
        # red clay roofs, white walls and the cathedral on the Plaza de Armas, hills behind
        for x in range(w):
            top = h - 44 - 6 * math.sin(x * 0.06)
            for y in range(int(top), h):
                cv.px(x, y, C["green_d"])
        x = 0
        while x < w:
            bw = rng.choice((8, 10, 12))
            bh = rng.choice((10, 12, 14))
            y0 = h - 16 - bh
            cv.rect(x, y0, bw, bh, C["cream"])
            cv.rect(x, y0 - 3, bw, 4, C["terra"])
            cv.hline(x, y0 - 3, bw, rgb("d98457"))
            cv.rect(x + 3, y0 + 4, 2, 3, C["wood_d"])
            x += bw + 1
        cv.rect(30, h - 46, 36, 30, rgb("b9a88a"))  # cathedral
        cv.rect(30, h - 54, 8, 10, rgb("a8977a"))
        cv.rect(58, h - 54, 8, 10, rgb("a8977a"))
        cv.rect(45, h - 30, 6, 14, C["wood_d"])
        cv.rect(0, h - 16, w, 16, rgb("b0a890"))  # the plaza
        for k in range(6):
            cv.ellipse(6 + k * 16, h - 12, 6, 5, C["green"])
    elif kind == "lima":
        # cliffs over the Pacific at dusk, a promenade with balconies
        cv.rect(0, 0, w, 30, rgb("f0b27a"))
        cv.rect(0, 0, w, 10, rgb("e58b6a"))
        cv.ellipse(60, 22, 14, 14, rgb("ffd88a"))
        cv.rect(0, 30, w, h - 30, rgb("4a7a9a"))
        for k in range(6):
            cv.hline(rng.randrange(0, 60), 34 + k * 4, rng.randrange(10, 30), rgb("7aa6c0"))
        for x in range(0, 40):  # the cliffs (Costa Verde)
            top = 22 + x * 0.3
            for y in range(int(top), h):
                cv.px(x, y, rgb("a08060") if y > top + 2 else C["green"])
        for k in range(4):
            bx = 2 + k * 9
            cv.rect(bx, 12 + k, 8, 11, [C["cream"], C["gold"], rgb("d98a6a"), rgb("9ac0c8")][k])
            cv.rect(bx + 1, 16 + k, 6, 2, C["wood_d"])  # wooden balcony
    else:  # andes: snowy peaks, a lake, llamas grazing
        for x in range(w):
            peak = max(0, 44 - abs(x - 28) * 1.3, 38 - abs(x - 70) * 1.1)
            top = h - max(peak, 18)
            for y in range(int(top), h):
                snow = y < top + 6 and peak > 24
                cv.px(x, y, C["snow"] if snow else C["rock"] if y < h - 18 else C["green"])
        cv.rect(0, h - 18, w, 18, C["green"])
        cv.ellipse(30, h - 14, 40, 8, rgb("5a96b8"))
        cv.ellipse(36, h - 13, 20, 4, rgb("8ab8d0"))
        for lx in (12, 78):
            cv.rect(lx, h - 9, 6, 3, C["white"])
            cv.rect(lx + 5, h - 13, 2, 5, C["white"])
            cv.px(lx + 6, h - 14, C["white"])
            for k in (0, 2, 4):
                cv.px(lx + k, h - 6, C["ink"])
    cv.frame(0, 0, w, h, OUT)
    return cv


# --- UI backgrounds ---------------------------------------------------------------------
def memory_frame() -> Canvas:
    """A delicate pixel frame around a 3:4 hole: thin gold, little woven corners."""
    hw, hh = MEMORY_HOLE
    b = MEMORY_BORDER
    cv = Canvas(hw + b * 2, hh + b * 2)
    w, h = cv.w, cv.h
    cv.rect(0, 0, w, h, OUT)
    cv.rect(1, 1, w - 2, h - 2, C["wood"])
    cv.rect(3, 3, w - 6, h - 6, C["gold"])
    cv.rect(4, 4, w - 8, h - 8, C["cream"])
    for k in range(6, w - 6, 6):  # a fine woven pattern along the edges
        for y in (6, h - 8):
            cv.px(k, y, C["red"])
            cv.px(k + 2, y + 1, C["orange"])
    for k in range(6, h - 6, 6):
        for x in (6, w - 8):
            cv.px(x, k, C["red"])
            cv.px(x + 1, k + 2, C["orange"])
    cv.rect(b - 1, b - 1, hw + 2, hh + 2, C["gold"])
    cv.clear_rect(b, b, hw, hh)
    for cx, cy in ((2, 2), (w - 9, 2), (2, h - 9), (w - 9, h - 9)):  # corner flowers
        cv.ellipse(cx, cy, 7, 7, C["red_l"])
        cv.px(cx + 3, cy + 3, C["gold_l"])
    return cv


def _andean_border(cv: Canvas, x: int, y: int, w: int) -> None:
    cv.rect(x, y, w, 6, C["red"])
    cv.hline(x, y, w, C["orange"])
    cv.hline(x, y + 5, w, C["orange"])
    for k in range(x + 2, x + w - 3, 5):
        cv.px(k + 1, y + 1, C["cream"])
        cv.hline(k, y + 2, 3, C["cream"])
        cv.hline(k, y + 3, 3, C["gold"])
        cv.px(k + 1, y + 4, C["gold"])


def book() -> Canvas:
    """The chef's notebook, open: two cream pages, a red cloth cover, a ribbon."""
    w, h = 352, 208
    cv = Canvas(w, h)
    cv.rect(0, 2, w, h - 2, OUT)
    cv.rect(1, 3, w - 2, h - 4, C["red"])
    cv.rect(2, 4, w - 4, 3, shade(C["red"], 1.2))
    for side in (0, 1):
        x0 = 8 + side * (w // 2 - 4)
        cv.rect(x0, 8, w // 2 - 12, h - 16, C["paper_d"])
        cv.rect(x0 + (0 if side else 1), 8, w // 2 - 13, h - 18, C["paper"])
        rng = _rng("paper", side)
        cv.speckle(rng, x0 + 2, 10, w // 2 - 16, h - 22, [C["paper_d"]], 60)
    cv.rect(w // 2 - 2, 6, 4, h - 12, shade(C["paper_d"], 0.85))
    cv.vline(w // 2, 6, h - 12, OUT)
    cv.rect(w // 2 + 40, 0, 4, 14, C["gold"])  # ribbon bookmark
    cv.px(w // 2 + 41, 14, C["gold"])
    return cv


def menu_card() -> Canvas:
    w, h = 352, 208
    cv = Canvas(w, h)
    cv.rect(0, 0, w, h, OUT)
    cv.rect(1, 1, w - 2, h - 2, C["wood"])
    cv.rect(4, 4, w - 8, h - 8, C["cream"])
    cv.speckle(_rng("menu"), 6, 12, w - 12, h - 24, [C["cream_d"]], 70)
    _andean_border(cv, 4, 4, w - 8)
    _andean_border(cv, 4, h - 10, w - 8)
    return cv


def rope() -> Canvas:
    """A red-and-cream cord with a little wooden sign, across the kitchen doorway (2x1)."""
    cv = Canvas(32, 16)
    for x in range(32):
        y = 5 + round(2 * math.sin(x / 31 * math.pi))
        cv.px(x, y, C["red"] if (x // 2) % 2 else C["cream"])
        cv.px(x, y + 1, shade(C["red"], 0.7))
    cv.rect(0, 2, 2, 12, C["wood_d"])
    cv.rect(30, 2, 2, 12, C["wood_d"])
    cv.rect(11, 7, 10, 6, OUT)
    cv.rect(12, 8, 8, 4, C["beige"])
    cv.hline(13, 10, 6, C["wood_d"])
    return cv


# --- sounds --------------------------------------------------------------------------------
def murmur() -> Track:
    seconds = 8.0
    tr = Track(seconds + 0.4)
    rng = random.Random("peru-murmur")
    for _ in range(18):  # a calmer room than the tavern
        length = rng.uniform(0.7, 1.9)
        tr.add(rng.uniform(0, seconds + 0.4 - length), _voice(rng, length), rng.uniform(0.2, 0.45))
    for _ in range(5):  # cutlery on plates now and then
        t = rng.uniform(0.2, seconds - 0.3)
        tr.add(t, bell(rng.uniform(2600, 3600), 0.18, 0.04, ((1, 1.0), (2.7, 0.3))), 0.18)
    lp = 0.0
    for i in range(len(tr.buf)):
        lp += (rng.uniform(-1, 1) - lp) * 0.03
        tr.buf[i] += lp * 0.2
    return _seamless(tr, 0.4)


def kitchen() -> Track:
    seconds = 6.0
    tr = Track(seconds + 0.3)
    rng = random.Random("peru-kitchen")
    simmer = noise(seconds + 0.3, 10.0, rng, 0.9)
    for i in range(len(simmer)):
        simmer[i] *= 0.5 + 0.5 * abs(math.sin(i / RATE * 7.0))
    tr.add(0.0, simmer, 0.18)
    for k in range(4):  # a few knife taps on the board
        t = 0.8 + k * 1.3 + rng.uniform(0, 0.2)
        for j in range(3):
            tr.add(t + j * 0.16, thump(900, 0.04), 0.15)
            tr.add(t + j * 0.16, noise(0.012, 0.004, rng), 0.12)
    return _seamless(tr)


def cutlery() -> Track:
    tr = Track(0.6)
    rng = random.Random("cutlery")
    for t in (0.0, 0.09, 0.22):
        tr.add(t, bell(rng.uniform(2800, 3800), 0.25, 0.05, ((1, 1.0), (2.76, 0.35), (5.1, 0.15))), 0.4)
    return tr


def sizzle_sound() -> Track:
    tr = Track(1.4)
    rng = random.Random("sizzle")
    s = noise(1.3, 0.9, rng, 0.2)
    for i in range(len(s)):
        s[i] *= 0.6 + 0.4 * (rng.random() < 0.08)
    tr.add(0.0, s, 0.5)
    return tr


def chop() -> Track:
    tr = Track(0.8)
    rng = random.Random("chop")
    for k in range(4):
        tr.add(k * 0.17, thump(780, 0.05), 0.45)
        tr.add(k * 0.17, noise(0.015, 0.005, rng), 0.3)
    return tr


def service_bell_sound() -> Track:
    tr = Track(1.4)
    tr.add(0.0, bell(2093.0, 1.3, 0.5, ((1, 1.0), (2.4, 0.4), (4.1, 0.15))), 0.6)
    return tr


def page_rustle() -> Track:
    tr = Track(0.7)
    rng = random.Random("page")
    r = noise(0.6, 0.3, rng, 0.6)
    for i in range(len(r)):
        r[i] *= math.sin(math.pi * i / len(r)) * (0.6 + 0.4 * math.sin(i / RATE * 40))
    tr.add(0.0, r, 0.6)
    return tr


def serve() -> Track:
    tr = Track(0.8)
    tr.add(0.0, thump(240, 0.12), 0.4)
    tr.add(0.02, bell(1800, 0.3, 0.06), 0.2)
    tr.add(0.25, bell(2600, 0.3, 0.06), 0.15)
    return tr


def _flute(f: float, seconds: float, rng: random.Random) -> list[float]:
    """A breathy, flute-like tone: a sine with a slow attack, gentle vibrato and air."""
    n = int(seconds * RATE)
    out, phase, lp = [], 0.0, 0.0
    for i in range(n):
        t = i / RATE
        vib = 1 + 0.008 * math.sin(t * 5.5 * math.tau) * min(1.0, t * 3)
        phase = (phase + f * vib / RATE) % 1.0
        tone = math.sin(phase * math.tau) + 0.18 * math.sin(phase * 2 * math.tau)
        lp += (rng.uniform(-1, 1) - lp) * 0.2
        amp = min(1.0, t / 0.06) * min(1.0, (seconds - t) / 0.12)
        out.append((tone * 0.85 + lp * 0.25) * amp)
    return out


def music_andina() -> Track:
    """An original, gentle Andean-inspired loop: a pentatonic flute melody, charango-like
    strummed chords and a soft bombo. Composed here, note by note."""
    rng = random.Random("andina")
    bpm = 92
    step = 60 / bpm / 4
    bars = 8
    steps = bars * 16
    tr = Track(steps * step + 0.8)
    # minor pentatonic (A C D E G): a calm, walking melody, two phrases of four bars
    melody = (
        "A4 . . C5 D5 . E5 . . . D5 . C5 . A4 . "
        "G4 . . A4 C5 . D5 . . . . . . . . . "
        "E5 . . D5 E5 . G5 . E5 . D5 . C5 . . . "
        "D5 . C5 . A4 . . . . . . . . . . . "
        "A4 . . C5 D5 . E5 . . . G5 . E5 . D5 . "
        "C5 . . D5 E5 . . . D5 . C5 . A4 . . . "
        "G4 . A4 . C5 . . . A4 . G4 . E4 . . . "
        "A4 . . . . . . . . . . . . . . . "
    ).split()
    chords = ["A3 C4 E4", "G3 C4 E4", "C4 E4 G4", "D4 G4 A4"] * 2
    for s in range(steps):
        t = s * step
        m = melody[s % len(melody)]
        if m != ".":
            length = 1
            while length < 6 and melody[(s + length) % len(melody)] == ".":
                length += 1
            tr.add(t, _flute(note(m), step * length + 0.05, rng), 0.24)
        bar, pos = divmod(s, 16)
        if pos in (0, 6, 8, 12, 14):  # charango-like strum: a fast roll of plucks
            for j, n in enumerate(chords[bar % len(chords)].split()):
                tr.add(t + j * 0.012, pluck(note(n) * 2, step * 3, rng, 0.992), 0.1 if pos else 0.13)
        if pos in (0, 10):  # a soft bombo
            tr.add(t, thump(62, 0.3), 0.35)
        if pos == 8:
            tr.add(t, noise(0.05, 0.02, rng), 0.05)
    tr.buf = tr.buf[: int(steps * step * RATE)]
    return tr


def memory_chime() -> Track:
    """The memory's own sound: a soft, rising arpeggio of bells and a warm low note."""
    tr = Track(3.2)
    rng = random.Random("memory")
    for k, n in enumerate(("A4", "C5", "E5", "A5", "C6")):
        tr.add(k * 0.16, bell(note(n), 2.2, 0.9, ((1, 1.0), (2.0, 0.25), (3.01, 0.08))), 0.32 - k * 0.03)
    tr.add(0.0, square(note("A2"), 2.6, 1.4, 0.5), 0.06)
    tr.add(0.9, _flute(note("E5"), 1.6, rng), 0.12)
    return tr


def build_fx(sprite_dir: Path, audio_dir: Path) -> list[Path]:
    sprite_dir.mkdir(parents=True, exist_ok=True)
    audio_dir.mkdir(parents=True, exist_ok=True)
    written = []
    images = [
        ("fx.png", _sheet(fx_frames(), 8)),
        ("dishes.png", _sheet([dish(d) for d in DISHES], len(DISHES))),
        ("landscapes.png", _sheet([landscape(k) for k in LANDSCAPES], 5)),
        ("book.png", book().im),
        ("menu.png", menu_card().im),
        ("rope.png", rope().im),
        ("light.png", _light()),
    ]
    for name, img in images:
        path = sprite_dir / name
        img.save(path, optimize=True)
        written.append(path)
    sounds = [
        ("murmur.wav", murmur, 0.45),
        ("kitchen.wav", kitchen, 0.35),
        ("cutlery.wav", cutlery, 0.5),
        ("sizzle.wav", sizzle_sound, 0.5),
        ("chop.wav", chop, 0.6),
        ("bell.wav", service_bell_sound, 0.5),
        ("page.wav", page_rustle, 0.5),
        ("serve.wav", serve, 0.5),
        ("music-andina.wav", music_andina, 0.5),
    ]
    for name, make, peak in sounds:
        path = audio_dir / name
        make().write(path, peak=peak)
        written.append(path)
    # Shared by every photo memory (the generic MemoryViewer), not unloaded with the restaurant.
    frame = sprite_dir.parent / "memories" / "frame-3x4.png"
    frame.parent.mkdir(parents=True, exist_ok=True)
    memory_frame().im.save(frame, optimize=True)
    chime = audio_dir.parent / "memories" / "date_with_luis_pov.wav"
    chime.parent.mkdir(parents=True, exist_ok=True)
    memory_chime().write(chime, peak=0.6)
    return [*written, frame, chime]
