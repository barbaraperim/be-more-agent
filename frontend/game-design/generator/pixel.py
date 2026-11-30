"""Tiny pixel-art drawing helpers on top of Pillow (no antialiasing anywhere)."""

from __future__ import annotations

import random
from collections.abc import Iterable

from PIL import Image, ImageDraw

Color = tuple[int, int, int, int]
CLEAR: Color = (0, 0, 0, 0)


def rgb(value: str, alpha: int = 255) -> Color:
    value = value.lstrip("#")
    return (int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16), alpha)


def shade(c: Color, f: float) -> Color:
    """Multiply a colour (f < 1 darker, f > 1 lighter)."""
    return (
        max(0, min(255, round(c[0] * f))),
        max(0, min(255, round(c[1] * f))),
        max(0, min(255, round(c[2] * f))),
        c[3],
    )


def mix(a: Color, b: Color, t: float) -> Color:
    return (
        round(a[0] + (b[0] - a[0]) * t),
        round(a[1] + (b[1] - a[1]) * t),
        round(a[2] + (b[2] - a[2]) * t),
        round(a[3] + (b[3] - a[3]) * t),
    )


class Canvas:
    def __init__(self, w: int, h: int, fill: Color = CLEAR) -> None:
        self.w = w
        self.h = h
        self.im = Image.new("RGBA", (w, h), fill)
        self.d = ImageDraw.Draw(self.im)

    # --- primitives ------------------------------------------------------------------
    def px(self, x: int, y: int, c: Color | None) -> None:
        if c is not None and 0 <= x < self.w and 0 <= y < self.h:
            self.im.putpixel((x, y), c)

    def get(self, x: int, y: int) -> Color:
        if 0 <= x < self.w and 0 <= y < self.h:
            return self.im.getpixel((x, y))  # type: ignore[return-value]
        return CLEAR

    def rect(self, x: int, y: int, w: int, h: int, c: Color) -> None:
        if w <= 0 or h <= 0:
            return
        self.d.rectangle([x, y, x + w - 1, y + h - 1], fill=c)

    def clear_rect(self, x: int, y: int, w: int, h: int) -> None:
        for yy in range(y, y + h):
            for xx in range(x, x + w):
                if 0 <= xx < self.w and 0 <= yy < self.h:
                    self.im.putpixel((xx, yy), CLEAR)

    def frame(self, x: int, y: int, w: int, h: int, c: Color) -> None:
        self.hline(x, y, w, c)
        self.hline(x, y + h - 1, w, c)
        self.vline(x, y, h, c)
        self.vline(x + w - 1, y, h, c)

    def hline(self, x: int, y: int, w: int, c: Color) -> None:
        self.rect(x, y, w, 1, c)

    def vline(self, x: int, y: int, h: int, c: Color) -> None:
        self.rect(x, y, 1, h, c)

    def ellipse(self, x: int, y: int, w: int, h: int, c: Color) -> None:
        if w <= 0 or h <= 0:
            return
        self.d.ellipse([x, y, x + w - 1, y + h - 1], fill=c)

    def line(self, x0: int, y0: int, x1: int, y1: int, c: Color) -> None:
        self.d.line([x0, y0, x1, y1], fill=c, width=1)

    def speckle(
        self,
        rng: random.Random,
        x: int,
        y: int,
        w: int,
        h: int,
        colors: Iterable[Color],
        count: int,
        only_on: Color | None = None,
    ) -> None:
        cols = list(colors)
        for _ in range(count):
            xx = x + rng.randrange(w)
            yy = y + rng.randrange(h)
            if only_on is None or self.get(xx, yy) == only_on:
                self.px(xx, yy, rng.choice(cols))

    def paste(self, other: Canvas, x: int, y: int) -> None:
        self.im.alpha_composite(other.im, (x, y)) if _fits(self, other, x, y) else _paste_clip(
            self, other, x, y
        )

    def text(self, x: int, y: int, s: str, c: Color, font: dict | None = None) -> int:
        return draw_text(self, x, y, s, c, font or SIGN_FONT)

    def outline(self, c: Color) -> None:
        """Add a 1px outline around opaque pixels (in place, inside the canvas)."""
        src = self.im.copy()
        for y in range(self.h):
            for x in range(self.w):
                if src.getpixel((x, y))[3] != 0:
                    continue
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < self.w and 0 <= ny < self.h and src.getpixel((nx, ny))[3] > 0:
                        self.im.putpixel((x, y), c)
                        break

    def flipped(self) -> Canvas:
        out = Canvas(self.w, self.h)
        out.im = self.im.transpose(Image.FLIP_LEFT_RIGHT)
        out.d = ImageDraw.Draw(out.im)
        return out

    def crop(self, x: int, y: int, w: int, h: int) -> Canvas:
        out = Canvas(w, h)
        out.im = self.im.crop((x, y, x + w, y + h))
        out.d = ImageDraw.Draw(out.im)
        return out


def _fits(dst: Canvas, src: Canvas, x: int, y: int) -> bool:
    return x >= 0 and y >= 0 and x + src.w <= dst.w and y + src.h <= dst.h


def _paste_clip(dst: Canvas, src: Canvas, x: int, y: int) -> None:
    sx0, sy0 = max(0, -x), max(0, -y)
    sx1, sy1 = min(src.w, dst.w - x), min(src.h, dst.h - y)
    if sx1 <= sx0 or sy1 <= sy0:
        return
    part = src.im.crop((sx0, sy0, sx1, sy1))
    dst.im.alpha_composite(part, (x + sx0, y + sy0))


# --- fonts ---------------------------------------------------------------------------
#
# SIGN_FONT: 3x5 capitals for text painted on buildings.
# UI_FONT:   variable-width 5x7 font (with lowercase and Portuguese accents) exported as a
#            BMFont for dialogue and banners.

_SIGN_GLYPHS = {
    "A": ["###", "#.#", "###", "#.#", "#.#"],
    "B": ["##.", "#.#", "##.", "#.#", "##."],
    "C": ["###", "#..", "#..", "#..", "###"],
    "D": ["##.", "#.#", "#.#", "#.#", "##."],
    "E": ["###", "#..", "##.", "#..", "###"],
    "F": ["###", "#..", "##.", "#..", "#.."],
    "G": ["###", "#..", "#.#", "#.#", "###"],
    "H": ["#.#", "#.#", "###", "#.#", "#.#"],
    "I": ["###", ".#.", ".#.", ".#.", "###"],
    "J": ["..#", "..#", "..#", "#.#", "###"],
    "K": ["#.#", "#.#", "##.", "#.#", "#.#"],
    "L": ["#..", "#..", "#..", "#..", "###"],
    "M": ["#.#", "###", "###", "#.#", "#.#"],
    "N": ["##.", "#.#", "#.#", "#.#", "#.#"],
    "O": ["###", "#.#", "#.#", "#.#", "###"],
    "P": ["###", "#.#", "###", "#..", "#.."],
    "Q": ["###", "#.#", "#.#", "###", "..#"],
    "R": ["##.", "#.#", "##.", "#.#", "#.#"],
    "S": ["###", "#..", "###", "..#", "###"],
    "T": ["###", ".#.", ".#.", ".#.", ".#."],
    "U": ["#.#", "#.#", "#.#", "#.#", "###"],
    "V": ["#.#", "#.#", "#.#", "#.#", ".#."],
    "W": ["#.#", "#.#", "###", "###", "#.#"],
    "X": ["#.#", "#.#", ".#.", "#.#", "#.#"],
    "Y": ["#.#", "#.#", ".#.", ".#.", ".#."],
    "Z": ["###", "..#", ".#.", "#..", "###"],
    "0": ["###", "#.#", "#.#", "#.#", "###"],
    "1": [".#", "##", ".#", ".#", ".#"],
    "2": ["###", "..#", "###", "#..", "###"],
    "3": ["###", "..#", ".##", "..#", "###"],
    "4": ["#.#", "#.#", "###", "..#", "..#"],
    "5": ["###", "#..", "###", "..#", "###"],
    "6": ["###", "#..", "###", "#.#", "###"],
    "7": ["###", "..#", "..#", "..#", "..#"],
    "8": ["###", "#.#", "###", "#.#", "###"],
    "9": ["###", "#.#", "###", "..#", "###"],
    "-": ["...", "...", "###", "...", "..."],
    ".": [".", ".", ".", ".", "#"],
    " ": ["..", "..", "..", "..", ".."],
    "♥": [".#.#.", "#####", "#####", ".###.", "..#.."],
}
SIGN_FONT = {"glyphs": _SIGN_GLYPHS, "spacing": 1}


def text_width(s: str, font: dict | None = None) -> int:
    font = font or SIGN_FONT
    total = 0
    for ch in s:
        g = font["glyphs"].get(ch) or font["glyphs"].get(ch.upper())
        if g:
            total += len(g[0]) + font["spacing"]
    return max(0, total - font["spacing"])


def draw_text(cv: Canvas, x: int, y: int, s: str, c: Color, font: dict) -> int:
    start = x
    for ch in s:
        g = font["glyphs"].get(ch) or font["glyphs"].get(ch.upper())
        if not g:
            continue
        for gy, row in enumerate(g):
            for gx, bit in enumerate(row):
                if bit == "#":
                    cv.px(x + gx, y + gy, c)
        x += len(g[0]) + font["spacing"]
    return x - start
