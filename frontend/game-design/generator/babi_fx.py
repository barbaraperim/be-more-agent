"""Sprites and sounds for the interactions in Princess Babi's apartment. All original.

Written by build_babi_interior.py into public/assets/games/sprites/babi/ and
public/assets/games/audio/babi/:

- fx.png            16x16 frames, see FX_FRAMES (spinning record, tonearm, record, cup...)
- fridge-items.png  16x16 icons, see FRIDGE_ITEMS
- fan-frame.png     close-up frame (gold, spirals) around the fan photo; FAN_HOLE inside
- fan-closeup.png   pixel-art fan shown inside the frame when the photo is missing
- cover-frame.png   close-up frame (dark wood, brass) around the record-cover photo
- cover-closeup.png generic record sleeve shown when the cover photo is missing (it is NOT
                    the real cover: no title, no artwork)
- vinyl-crackle.wav a soft, original vinyl hiss with pops (loops while a record plays; it is
                    not music: no soundtrack is generated or downloaded)
- needle-drop.wav   the needle touching the record
"""

from __future__ import annotations

import math
import random
from pathlib import Path

from PIL import Image

from interior_babi import P
from pixel import Canvas, Color, mix, rgb
from sprites import OUT
from worldmap_sounds import RATE, Track

FX_FRAMES = ["vinyl0", "vinyl1", "vinyl2", "vinyl3", "arm_up", "arm_down", "record", "cup"]
FRIDGE_ITEMS = ["coffee", "coke_zero", "leftovers", "ceviche", "sweet_potato", "cat_food"]
FAN_FRAME = (192, 144)
FAN_HOLE = (168, 120)
COVER_FRAME = (204, 136)
COVER_HOLE = (184, 116)


def _sheet(frames: list[Canvas], cols: int) -> Image.Image:
    fw, fh = frames[0].w, frames[0].h
    rows = (len(frames) + cols - 1) // cols
    img = Image.new("RGBA", (cols * fw, rows * fh), (0, 0, 0, 0))
    for i, cv in enumerate(frames):
        img.alpha_composite(cv.im, ((i % cols) * fw, (i // cols) * fh))
    return img


# --- small fx ---------------------------------------------------------------------------
def vinyl(frame: int) -> Canvas:
    """A record on the platter seen from above; the label's mark turns 90° per frame."""
    cv = Canvas(16, 16)
    cv.ellipse(3, 4, 10, 9, P["vinyl"])
    cv.ellipse(4, 5, 8, 7, rgb("2b272e"))
    cv.ellipse(5, 6, 6, 5, P["vinyl"])
    cv.ellipse(6, 7, 4, 3, P["orange"])
    mark = [(8, 7), (9, 8), (8, 9), (7, 8)][frame % 4]
    cv.px(*mark, P["cream"])
    shine = [(5, 6), (10, 6), (10, 11), (5, 11)][frame % 4]
    cv.px(*shine, rgb("5a5560"))
    return cv


def arm(down: bool) -> Canvas:
    cv = Canvas(16, 16)
    if down:
        cv.line(12, 3, 9, 9, P["gray_l"])
        cv.px(9, 10, P["gold"])
    else:
        cv.vline(12, 3, 7, P["gray_l"])
        cv.px(12, 10, P["gold"])
    cv.rect(11, 2, 3, 2, P["gray_d"])
    return cv


def record_icon() -> Canvas:
    cv = Canvas(16, 16)
    cv.ellipse(5, 3, 10, 10, P["vinyl"])
    cv.ellipse(8, 6, 4, 4, P["orange"])
    cv.rect(1, 2, 9, 12, P["black"])
    cv.frame(1, 2, 9, 12, OUT)
    cv.line(3, 11, 7, 5, P["pink"])
    cv.px(8, 4, P["gold_l"])
    return cv


def cup() -> Canvas:
    cv = Canvas(16, 16)
    cv.ellipse(3, 10, 10, 4, P["cream_d"])  # saucer
    cv.rect(5, 6, 6, 6, P["cream"])
    cv.frame(5, 6, 6, 6, OUT)
    cv.rect(6, 7, 4, 1, P["ebony"])  # coffee
    cv.rect(11, 8, 2, 2, OUT)
    cv.px(11, 8, P["cream"])
    return cv


def fx_frames() -> list[Canvas]:
    frames = {f"vinyl{i}": vinyl(i) for i in range(4)}
    frames.update(arm_up=arm(False), arm_down=arm(True), record=record_icon(), cup=cup())
    return [frames[n] for n in FX_FRAMES]


def fridge_item(name: str) -> Canvas:
    cv = Canvas(16, 16)
    if name == "coffee":  # a bag of ground coffee
        cv.rect(4, 3, 8, 11, P["ebony"])
        cv.frame(4, 3, 8, 11, OUT)
        cv.hline(4, 3, 8, P["ebony_l"])
        cv.rect(5, 7, 6, 4, P["cream"])
        cv.ellipse(6, 8, 4, 2, P["ebony_d"])
    elif name == "coke_zero":  # a black soda can with a red band
        cv.rect(5, 2, 6, 12, P["black"])
        cv.rect(5, 6, 6, 3, rgb("c8332e"))
        cv.hline(5, 2, 6, rgb("c9d0d6"))
        cv.vline(6, 3, 10, rgb("4a4550"))
        cv.px(8, 10, C_WHITE)
    elif name == "leftovers":  # a glass container
        cv.rect(2, 6, 12, 7, rgb("dfe9ec"))
        cv.frame(2, 6, 12, 7, rgb("98a2ab"))
        cv.rect(3, 8, 5, 4, C_WHITE)
        cv.rect(8, 8, 5, 4, P["orange"])
        cv.rect(1, 4, 14, 2, P["sage"])
    elif name == "ceviche":  # fish, lime and red onion on a little plate
        cv.ellipse(1, 6, 14, 8, C_WHITE)
        cv.rect(3, 8, 5, 3, rgb("f2e6dc"))
        cv.ellipse(8, 7, 4, 4, rgb("8fc35a"))
        cv.ellipse(10, 9, 3, 3, rgb("9b4a8a"))
        cv.px(6, 7, rgb("5aa83a"))
    elif name == "sweet_potato":
        cv.ellipse(2, 5, 12, 7, rgb("9a4b5c"))
        cv.ellipse(3, 6, 10, 5, rgb("b65e6f"))
        cv.px(5, 7, rgb("d98a96"))
        cv.px(13, 8, rgb("6b3a3a"))
    elif name == "cat_food":  # Sirius's pouch, with a star
        cv.rect(3, 3, 10, 10, P["navy"])
        cv.frame(3, 3, 10, 10, OUT)
        for x, y in ((8, 6), (7, 7), (8, 7), (9, 7), (8, 8)):
            cv.px(x, y, P["gold_l"])
    return cv


C_WHITE = rgb("f7f5ef")


# --- close-ups ------------------------------------------------------------------------------
def _frame_ring(w: int, h: int, hole: tuple[int, int], outer: Color, mid: Color, inner: Color) -> Canvas:
    cv = Canvas(w, h)
    hw, hh = hole
    hx, hy = (w - hw) // 2, (h - hh) // 2
    cv.rect(0, 0, w, h, OUT)
    cv.rect(1, 1, w - 2, h - 2, outer)
    cv.rect(4, 4, w - 8, h - 8, mid)
    cv.rect(hx - 3, hy - 3, hw + 6, hh + 6, inner)
    cv.rect(hx - 1, hy - 1, hw + 2, hh + 2, OUT)
    cv.clear_rect(hx, hy, hw, hh)
    return cv


def fan_frame() -> Canvas:
    """Gold-leaf frame with spirals and little mosaic squares (in the spirit of the painting)."""
    w, h = FAN_FRAME
    cv = _frame_ring(w, h, FAN_HOLE, P["gold_d"], P["gold"], P["gold_l"])
    rng = random.Random("fan-frame")
    hx, hy = (w - FAN_HOLE[0]) // 2, (h - FAN_HOLE[1]) // 2
    # spirals along the border
    for cx in range(14, w - 8, 22):
        for cy in (7, h - 8):
            for t in range(18):
                a = t * 0.7
                r = 0.5 + t * 0.2
                cv.px(cx + round(math.cos(a) * r), cy + round(math.sin(a) * r), P["gold_d"])
    for cy in range(22, h - 16, 22):
        for cx in (7, w - 8):
            for t in range(18):
                a = t * 0.7
                r = 0.5 + t * 0.2
                cv.px(cx + round(math.cos(a) * r), cy + round(math.sin(a) * r), P["gold_d"])
    for _ in range(60):  # tiny mosaic squares and gold flecks
        x, y = rng.randrange(3, w - 4), rng.randrange(3, h - 4)
        if hx - 4 <= x <= hx + FAN_HOLE[0] + 3 and hy - 4 <= y <= hy + FAN_HOLE[1] + 3:
            continue
        col = rng.choice([P["black"], C_WHITE, P["gold_l"], P["sage"], P["pink"]])
        cv.rect(x, y, 2, 2, col)
    cv.hline(1, 1, w - 2, P["gold_l"])
    cv.vline(1, 1, h - 2, P["gold_l"])
    return cv


def fan_closeup() -> Canvas:
    """A large pixel-art version of the fan, for when the photo is missing."""
    w, h = FAN_HOLE
    cv = Canvas(w, h, P["plum_wall_d"])
    for y in range(0, h, 6):  # damask dots on the wall
        for x in range((y // 6 % 2) * 6, w, 12):
            cv.px(x, y, P["plum_wall"])
    cx, cy, r = w // 2, h - 14, 74
    for y in range(cy - r, cy + 1):
        for x in range(cx - r, cx + r + 1):
            d = math.hypot(x - cx, y - cy)
            if d > r or d < 20 or y > cy or not (0 <= x < w and 0 <= y < h):
                continue
            ang = math.atan2(cy - y, x - cx)
            rib = int(ang / math.pi * 22)
            col = P["gold"] if rib % 2 else mix(P["gold"], P["gold_d"], 0.3)
            if d > r - 2:
                col = P["gold_d"]
            cv.px(x, y, col)
    rng = random.Random("fan-closeup")
    # the embracing couple: his robe of black and white rectangles, hers of round flowers
    for _ in range(40):
        x, y = rng.randrange(cx - 30, cx - 4), rng.randrange(cy - 58, cy - 22)
        cv.rect(x, y, rng.choice((2, 3)), rng.choice((3, 5)), rng.choice([P["black"], C_WHITE, P["gold_l"]]))
    for _ in range(26):
        x, y = rng.randrange(cx, cx + 26), rng.randrange(cy - 52, cy - 22)
        cv.ellipse(x, y, 3, 3, rng.choice([P["navy"], P["pink"], P["sage_l"], P["orange_l"]]))
    cv.ellipse(cx - 10, cy - 70, 12, 12, P["ink"])  # his hair, leaning in
    cv.ellipse(cx - 1, cy - 60, 9, 11, rgb("f0d6c0"))  # her face, eyes closed
    cv.hline(cx + 1, cy - 55, 3, rgb("b5876a"))
    cv.ellipse(cx + 4, cy - 64, 8, 10, P["orange"])  # her hair, with tiny flowers
    cv.px(cx + 6, cy - 62, P["navy"])
    cv.px(cx + 9, cy - 58, P["pink"])
    # cream ribs and the handle
    for i in range(13):
        a = math.pi * (i + 0.5) / 13
        cv.line(cx, cy, cx + round(math.cos(a) * 24), cy - round(math.sin(a) * 24), P["cream"])
    cv.ellipse(cx - 6, cy - 4, 12, 10, P["cream_d"])
    cv.px(cx, cy, P["gold_d"])
    cv.line(cx, cy, cx + 30, cy + 10, P["cream"])
    return cv


def cover_frame() -> Canvas:
    w, h = COVER_FRAME
    cv = _frame_ring(w, h, COVER_HOLE, P["ebony"], P["ebony_l"], P["ebony_d"])
    for x, y in ((3, 3), (w - 9, 3), (3, h - 9), (w - 9, h - 9)):  # brass corners
        cv.rect(x, y, 6, 6, P["gold_d"])
        cv.rect(x + 1, y + 1, 4, 4, P["gold"])
        cv.px(x + 2, y + 2, P["gold_l"])
    cv.hline(1, 1, w - 2, P["ebony_l"])
    return cv


def cover_closeup() -> Canvas:
    """A generic black record sleeve under a spotlight, with the record peeking out."""
    w, h = COVER_HOLE
    cv = Canvas(w, h, rgb("e9dfcb"))
    cv.ellipse(w - 104, 8, 100, 100, P["vinyl"])
    for r in range(8, 46, 4):
        cv.ellipse(w - 54 - r, 58 - r, r * 2, r * 2, rgb("231f25"))
        cv.ellipse(w - 53 - r, 59 - r, r * 2 - 2, r * 2 - 2, P["vinyl"])
    cv.ellipse(w - 70, 42, 32, 32, rgb("8fc3e6"))
    cv.px(w - 54, 58, P["gray_d"])
    cv.rect(10, 6, 104, 104, P["black"])
    cv.frame(10, 6, 104, 104, OUT)
    for y in range(10, 104):  # spotlight cone
        half = (y - 10) // 3
        for x in range(62 - half, 62 + half):
            if (x + y) % 3 == 0:
                cv.px(x, y, rgb("3a3340"))
    for x, y in ((24, 20), (96, 30), (30, 84), (88, 92), (60, 16)):
        cv.px(x, y, P["gold_l"])
    cv.ellipse(52, 86, 20, 8, rgb("3a3340"))
    cv.hline(10, 110, 104, P["ebony_l"])
    cv.rect(4, 108, w - 8, 6, P["honey_l"])  # the little wooden stand
    return cv


# --- sounds -----------------------------------------------------------------------------------
def crackle() -> Track:
    """Soft vinyl surface noise: filtered hiss with random pops. Loops seamlessly (no music)."""
    seconds = 6.0
    tr = Track(seconds)
    rng = random.Random("vinyl")
    n = len(tr.buf)
    lp = 0.0
    hum_phase = 0.0
    for i in range(n):
        lp += (rng.uniform(-1, 1) - lp) * 0.08
        hum_phase += 2 * math.pi * 55 / RATE
        tr.buf[i] = lp * 0.18 + math.sin(hum_phase) * 0.012
    for _ in range(90):
        at = rng.randrange(0, n - 40)
        amp = rng.uniform(0.15, 0.6) * (1 if rng.random() < 0.5 else -1)
        for k in range(rng.randrange(6, 24)):
            tr.buf[at + k] += amp * math.exp(-k / 4)
    fade = int(0.25 * RATE)  # crossfade the end into the start so the loop is seamless
    for k in range(fade):
        t = k / fade
        tr.buf[k] = tr.buf[k] * t + tr.buf[n - fade + k] * (1 - t)
    tr.buf = tr.buf[: n - fade]
    return tr


def needle_drop() -> Track:
    tr = Track(0.45)
    rng = random.Random("needle")
    for i in range(len(tr.buf)):
        t = i / RATE
        tr.buf[i] = math.sin(2 * math.pi * 70 * t) * math.exp(-t * 18) * 0.8 + rng.uniform(-1, 1) * math.exp(-t * 40) * 0.4
    return tr


def build_fx(sprite_dir: Path, audio_dir: Path) -> list[Path]:
    sprite_dir.mkdir(parents=True, exist_ok=True)
    files = {
        "fx.png": _sheet(fx_frames(), 8),
        "fridge-items.png": _sheet([fridge_item(n) for n in FRIDGE_ITEMS], 6),
        "fan-frame.png": fan_frame().im,
        "fan-closeup.png": fan_closeup().im,
        "cover-frame.png": cover_frame().im,
        "cover-closeup.png": cover_closeup().im,
    }
    written = []
    for name, img in files.items():
        path = sprite_dir / name
        img.save(path, optimize=True)
        written.append(path)
    for name, make, peak in (("vinyl-crackle.wav", crackle, 0.35), ("needle-drop.wav", needle_drop, 0.6)):
        path = audio_dir / name
        make().write(path, peak=peak)
        written.append(path)
    return written

