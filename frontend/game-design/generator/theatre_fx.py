"""Sprites and sounds for the Théâtre des Vampires (docs/theatre.md). All original, all generated.

Written by build_theatre.py:

sprites/theatre/
- icons.png      16×16 icons: the eight pieces of evidence (content.ts EVIDENCE[].icon), then
                 the ticket (8), the Carta da Desconfiança (9) and the library dungeon's items
                 (10–16: three books, three keys, the leaf sword) for BMO's "Itens"
- portrait.png   Louis's portrait, shown big when Luís examines it (64×80)
- curtain.png    one half of the main curtain (the scene mirrors it for the other half)
- light.png      a soft radial glow, tinted and scaled per light kind (as at the UBA)
- facade.png     the theatre seen from the town (144×112), drawn by the overworld scene in the
                 bosque (place_theatre.py puts its site on the map)
audio/theatre/
- music.wav      a slow, original minor waltz for harpsichord and strings (loops)
- murmur.wav     the audience talking low (unintelligible, loops)
- applause.wav, boo.wav, laugh.wav, clap.wav, curtain.wav, sting.wav   one-shot effects
"""

from __future__ import annotations

import math
import random
from pathlib import Path

from PIL import Image

from interior_theatre import P
from pixel import Canvas, rgb, shade
from uba_fx import light, murmur
from worldmap_sounds import RATE, Track, bell, noise, note, pluck, square, thump

ICONS = [
    "roteiro",
    "lista_producao",
    "carta_madeleine",
    "instrucoes_plateia",
    "retrato_louis",
    "pagina_rasgada",
    "chave_emergencia",
    "bilhete_lestat",
    "ingresso_theatre",
    "carta_desconfianca",
    # the library dungeon's items (unesp/escape.ts, unesp/leafSword.ts), for BMO's "Itens"
    "livro_verde",
    "livro_vermelho",
    "livro_azul",
    "chave_bronze",
    "chave_arquivo",
    "chave_camara",
    "espadinha_folha",
    # O Significado Perdido (unesp/meaning.ts): the old librarian's record
    "registro_bibliotecario",
]

_BOOKS = {
    "livro_verde": ("3f8a4a", 1),
    "livro_vermelho": ("a23b3b", 2),
    "livro_azul": ("3b5aa2", 3),
}

# The leaf sword, as drawn in the game (unesp/leafSword.ts LEAF_SWORD_PIXELS), 7 × 14.
_LEAF_SWORD = [
    "...G...",
    "..GgG..",
    "..GgG..",
    "..GgG..",
    "..GgG..",
    "..GgG..",
    "..GgG..",
    "..GgG..",
    ".LGgGL.",
    "LLLGLLL",
    "...b...",
    "...b...",
    "..LbL..",
    ".L...L.",
]


def _key(cv: Canvas, metal: tuple, light: tuple, dark: tuple, teeth: int) -> None:
    """A key lying diagonal-ish: ring on the left, shaft to the right, teeth under it."""
    cv.ellipse(1, 4, 7, 7, dark)
    cv.ellipse(2, 5, 5, 5, metal)
    cv.ellipse(3, 6, 3, 3, (0, 0, 0, 0))
    cv.rect(7, 7, 8, 2, metal)
    cv.hline(7, 7, 8, light)
    for i in range(teeth):
        cv.rect(14 - 2 * i, 9, 1, 2 + (i % 2), metal)


# --- icons -------------------------------------------------------------------------------------
def _icon(kind: str) -> Canvas:
    cv = Canvas(16, 16)
    o = rgb("1d1820")
    if kind == "roteiro":
        cv.rect(2, 1, 12, 14, o)
        cv.rect(3, 2, 10, 12, P["velvet"])
        cv.rect(5, 4, 6, 3, P["paper"])
        cv.hline(6, 5, 4, P["ink"])
        cv.vline(3, 2, 12, P["velvet_d"])
        cv.rect(6, 10, 4, 2, P["gold"])
    elif kind == "lista_producao":
        cv.rect(2, 2, 12, 13, o)
        cv.rect(3, 3, 10, 11, P["wood_l"])
        cv.rect(4, 5, 8, 8, P["paper"])
        cv.rect(6, 1, 4, 3, P["iron_l"])
        for y in (6, 8, 10):
            cv.hline(5, y, 6, P["ink"])
        cv.line(7, 12, 10, 11, P["velvet"])
    elif kind == "carta_madeleine":
        cv.rect(1, 4, 14, 10, o)
        cv.rect(2, 5, 12, 8, P["paper"])
        cv.line(2, 5, 7, 9, P["paper_d"])
        cv.line(13, 5, 8, 9, P["paper_d"])
        cv.ellipse(6, 8, 4, 4, P["velvet_l"])
        cv.px(7, 9, P["velvet_d"])
    elif kind == "instrucoes_plateia":
        cv.rect(1, 3, 14, 10, o)
        cv.rect(2, 4, 12, 8, P["paper"])
        cv.ellipse(3, 5, 5, 5, P["gold"])
        cv.ellipse(8, 5, 5, 5, P["purple"])
        cv.px(4, 7, o)
        cv.px(6, 7, o)
        cv.px(9, 7, o)
        cv.px(11, 7, o)
        cv.hline(4, 9, 3, o)
        cv.hline(9, 8, 3, o)
    elif kind == "retrato_louis":
        cv.rect(2, 1, 12, 14, P["gold"])
        cv.frame(2, 1, 12, 14, P["gold_d"])
        cv.rect(4, 3, 8, 10, rgb("2b2b3a"))
        cv.ellipse(6, 4, 4, 5, P["skin"])
        cv.rect(6, 3, 4, 2, P["hair"])
        cv.rect(5, 9, 6, 4, rgb("5a3e2e"))
        cv.px(8, 9, P["cream"])
    elif kind == "pagina_rasgada":
        cv.rect(3, 1, 10, 14, P["paper"])
        for y in range(1, 15, 2):
            cv.px(12 + (y // 2) % 2, y, (0, 0, 0, 0))
            cv.px(12, y + 1, P["paper_d"])
        for y in (4, 6, 8, 10):
            cv.hline(4, y, 6, P["ink"])
        cv.frame(3, 1, 10, 14, P["paper_d"])
    elif kind == "chave_emergencia":
        cv.ellipse(1, 4, 7, 7, P["iron_d"])
        cv.ellipse(3, 6, 3, 3, (0, 0, 0, 0))
        cv.rect(7, 7, 7, 2, P["iron"])
        cv.hline(7, 7, 7, P["iron_l"])
        cv.rect(11, 9, 1, 3, P["iron"])
        cv.rect(13, 9, 1, 2, P["iron"])
    elif kind == "bilhete_lestat":
        cv.rect(2, 3, 12, 10, o)
        cv.rect(3, 4, 10, 8, P["cream"])
        cv.line(3, 4, 12, 11, P["paper_d"])
        cv.vline(6, 6, 4, P["velvet"])
        cv.hline(6, 9, 3, P["velvet"])
    elif kind == "ingresso_theatre":
        cv.rect(0, 3, 16, 10, P["gold"])
        cv.rect(1, 4, 14, 8, P["velvet_d"])
        cv.frame(2, 5, 12, 6, P["gold_l"])
        cv.px(0, 7, (0, 0, 0, 0))
        cv.px(15, 7, (0, 0, 0, 0))
        cv.px(0, 8, (0, 0, 0, 0))
        cv.px(15, 8, (0, 0, 0, 0))
        cv.vline(11, 5, 6, P["gold_d"])
        cv.rect(4, 7, 5, 2, P["gold_l"])
        cv.px(12, 7, P["gold_l"])
        cv.px(13, 8, P["gold_l"])
    elif kind == "carta_desconfianca":
        cv.rect(3, 1, 10, 14, o)
        cv.rect(4, 2, 8, 12, rgb("f4efe6"))
        cv.ellipse(5, 5, 6, 5, P["velvet_l"])
        cv.ellipse(7, 6, 2, 3, o)
        cv.px(5, 3, P["velvet"])
        cv.px(10, 12, P["velvet"])
    elif kind in _BOOKS:
        colour, numeral = _BOOKS[kind]
        c = rgb(colour)
        cv.rect(2, 1, 12, 14, o)
        cv.rect(3, 2, 10, 12, c)
        cv.rect(12, 3, 1, 10, P["paper"])  # the pages' edge
        cv.vline(4, 2, 12, shade(c, 0.6))  # the spine
        for i in range(numeral):  # the spine's numeral: I, II, III
            cv.vline(7 + 2 * i, 5, 6, P["gold_l"])
        cv.hline(6, 4, 6, P["gold"])
        cv.hline(6, 11, 6, P["gold"])
    elif kind == "chave_bronze":
        _key(cv, rgb("b07a3a"), rgb("e0b070"), rgb("6e4a22"), 2)
    elif kind == "chave_arquivo":
        _key(cv, P["iron_l"], rgb("d8dce4"), P["iron"], 3)
    elif kind == "chave_camara":
        bone, bone_d = rgb("e8e0cc"), rgb("8a8070")
        _key(cv, P["iron"], P["iron_l"], P["iron_d"], 2)
        cv.ellipse(2, 5, 5, 5, bone)  # a little horned skull in the ring
        cv.px(3, 7, o)
        cv.px(5, 7, o)
        cv.px(4, 9, bone_d)
        cv.px(1, 4, bone_d)
        cv.px(7, 4, bone_d)
    elif kind == "registro_bibliotecario":
        # A loose page, a corner folded, a few lines of ink and three green runes joined.
        cv.rect(3, 1, 10, 14, o)
        cv.rect(4, 2, 8, 12, P["paper"])
        cv.px(11, 2, o)
        cv.px(10, 2, P["paper_d"])
        cv.px(11, 3, P["paper_d"])
        for y in (4, 6, 8):
            cv.hline(5, y, 5, P["paper_d"])
        g = rgb("3f8a4a")
        cv.line(6, 12, 8, 10, g)
        cv.line(8, 10, 10, 12, g)
        cv.hline(6, 12, 5, g)
    elif kind == "espadinha_folha":
        colours = {"G": rgb("3f7a2a"), "g": rgb("9bd34a"), "L": rgb("5f9a2c"), "b": rgb("7a5a2a")}
        for y, row in enumerate(_LEAF_SWORD):
            for x, ch in enumerate(row):
                if ch in colours:
                    cv.px(4 + x, 1 + y, colours[ch])
    return cv


def icons() -> Image.Image:
    sheet = Image.new("RGBA", (16 * len(ICONS), 16), (0, 0, 0, 0))
    for i, kind in enumerate(ICONS):
        sheet.alpha_composite(_icon(kind).im, (i * 16, 0))
    return sheet


# --- Louis's portrait (64×80) ---------------------------------------------------------------------
def portrait_big() -> Image.Image:
    cv = Canvas(64, 80)
    gold, gold_l, gold_d = P["gold"], P["gold_l"], P["gold_d"]
    cv.rect(0, 0, 64, 80, gold_d)
    cv.rect(1, 1, 62, 78, gold)
    cv.frame(4, 4, 56, 72, gold_d)
    for k in range(0, 64, 6):
        cv.px(k, 2, gold_l)
        cv.px(k + 3, 77, gold_l)
    bg = rgb("26222f")
    cv.rect(6, 6, 52, 68, bg)
    cv.speckle(random.Random("portrait"), 6, 6, 52, 68, (rgb("2e2938"), rgb("221e2a")), 120)
    skin_, skin_d = P["skin"], rgb("d6bcac")
    hair, hair_l = rgb("2a1b17"), rgb("4a3226")
    coat, coat_d = rgb("5a3e2e"), rgb("40291f")
    # Shoulders and coat.
    cv.ellipse(10, 52, 44, 34, coat_d)
    cv.ellipse(12, 54, 40, 30, coat)
    cv.rect(26, 52, 12, 22, rgb("f2ede2"))
    cv.rect(29, 54, 6, 10, rgb("6b6b74"))
    cv.line(26, 52, 31, 66, coat_d)
    cv.line(37, 52, 32, 66, coat_d)
    # Neck and face.
    cv.rect(27, 44, 10, 10, skin_d)
    cv.ellipse(21, 20, 22, 28, skin_)
    # Dark, short, wavy hair.
    cv.ellipse(19, 13, 26, 16, hair)
    cv.rect(19, 20, 5, 12, hair)
    cv.rect(40, 20, 5, 10, hair)
    for x, y in ((24, 15), (30, 14), (36, 16)):
        cv.hline(x, y, 4, hair_l)
    # Brows, green eyes, nose, a melancholic mouth.
    cv.hline(25, 31, 5, hair)
    cv.hline(34, 31, 5, hair)
    for x in (26, 35):
        cv.rect(x, 33, 3, 2, rgb("f4f0ea"))
        cv.rect(x + 1, 33, 2, 2, rgb("3f6b4a"))
        cv.px(x + 1, 33, rgb("1d1820"))
    cv.vline(32, 35, 5, skin_d)
    cv.hline(29, 42, 6, rgb("8a4a44"))
    # A brass plate under the canvas.
    cv.rect(22, 70, 20, 4, gold_l)
    cv.hline(25, 71, 14, gold_d)
    return cv.im


# --- the curtain (one half) ----------------------------------------------------------------------
CURTAIN_W, CURTAIN_H = 13 * 16 + 8, 10 * 16


def curtain() -> Image.Image:
    cv = Canvas(CURTAIN_W, CURTAIN_H)
    for x in range(CURTAIN_W):
        k = x % 12
        c = P["velvet_l"] if k in (2, 3) else P["velvet_dd"] if k in (9, 10) else P["velvet_d"] if k in (8, 11) else P["velvet"]
        cv.vline(x, 0, CURTAIN_H - 6, c)
        # The hem sways a little.
        cv.vline(x, CURTAIN_H - 6, 2 + (x // 6) % 2, shade(c, 0.9))
    cv.rect(0, 0, CURTAIN_W, 4, P["velvet_dd"])
    cv.hline(0, CURTAIN_H - 7, CURTAIN_W, P["gold"])
    for x in range(0, CURTAIN_W, 3):
        cv.vline(x, CURTAIN_H - 6, 3, P["gold_l"])
        cv.px(x + 1, CURTAIN_H - 4, P["gold_d"])
    return cv.im


# --- sounds --------------------------------------------------------------------------------------
def applause() -> Track:
    """Many hands: short noise bursts at random, swelling then fading."""
    seconds = 3.2
    tr = Track(seconds)
    rng = random.Random("applause")
    for _ in range(420):
        t = rng.uniform(0, seconds - 0.05)
        env = math.sin(math.pi * t / seconds) ** 0.6
        tr.add(t, noise(0.03, 0.008, rng, 0.2), 0.35 * env * rng.uniform(0.4, 1))
    return tr


def clap() -> Track:
    """One lonely spectator, out of time."""
    tr = Track(1.6)
    rng = random.Random("clap")
    for k, t in enumerate((0.0, 0.42, 0.95)):
        tr.add(t, noise(0.04, 0.01, rng, 0.1), 0.8 - k * 0.15)
    return tr


def boo() -> Track:
    """A crowd's 'buuu': low voices sliding down, no words."""
    seconds = 2.0
    tr = Track(seconds)
    rng = random.Random("boo")
    for _ in range(9):
        f0 = rng.uniform(85, 160)
        n = int(rng.uniform(1.1, 1.8) * RATE)
        out, phase, lp = [], 0.0, 0.0
        for i in range(n):
            t = i / RATE
            f = f0 * (1 - 0.18 * i / n)
            phase = (phase + f / RATE) % 1.0
            src = 1 - 2 * phase
            lp += (src - lp) * 0.04
            amp = min(1.0, t * 6) * (1 - i / n) ** 0.7
            out.append(lp * amp)
        tr.add(rng.uniform(0, 0.25), out, rng.uniform(0.35, 0.6))
    return tr


def laugh_crowd() -> Track:
    """The audience laughing: many short breathy 'ha's, no words."""
    tr = Track(1.8)
    rng = random.Random("theatre-laugh")
    for _ in range(7):
        f0 = rng.uniform(140, 320)
        start = rng.uniform(0, 0.35)
        for k in range(rng.randrange(3, 6)):
            n = int(0.1 * RATE)
            seg, phase, lp = [], 0.0, 0.0
            for i in range(n):
                f = f0 * (1 - 0.15 * i / n)
                phase = (phase + f / RATE) % 1.0
                src = (1 - 2 * phase) * 0.6 + rng.uniform(-1, 1) * 0.4
                lp += (src - lp) * 0.15
                seg.append(lp * math.sin(math.pi * i / n))
            tr.add(start + k * 0.15, seg, 0.34 - k * 0.04)
    return tr


def curtain_sound() -> Track:
    """Heavy velvet sliding along its rail: a long filtered swish and rings on the rod."""
    tr = Track(1.6)
    rng = random.Random("curtain")
    swish = noise(1.3, 1.0, rng, 0.92)
    for i in range(len(swish)):
        t = i / RATE
        swish[i] *= math.sin(math.pi * min(1.0, t / 1.3)) * (0.7 + 0.3 * math.sin(t * 23))
    tr.add(0.0, swish, 0.9)
    for k in range(6):
        tr.add(0.1 + k * 0.2, bell(1900 + 90 * k, 0.12, 0.03, ((1, 1.0), (2.4, 0.3))), 0.12)
    tr.add(1.25, thump(90, 0.25), 0.5)
    return tr


def sting() -> Track:
    """The contradiction: a sharp chord and a cymbal-ish splash."""
    tr = Track(1.2)
    rng = random.Random("sting")
    for f in ("D4", "F4", "A4", "D5"):
        tr.add(0.0, square(note(f), 0.5, 0.25, 0.3), 0.14)
    tr.add(0.0, noise(0.6, 0.35, rng, 0.1), 0.25)
    tr.add(0.0, thump(70, 0.3), 0.6)
    return tr


def music() -> Track:
    """An original slow waltz in D minor: a harpsichord-ish pluck over long string chords."""
    bpm = 96
    beat = 60 / bpm
    bars = 8
    tr = Track(bars * 3 * beat + 1.0)
    rng = random.Random("waltz")
    chords = [
        ("D3", ["F4", "A4", "D5"]),
        ("A2", ["E4", "A4", "C#5"]),
        ("D3", ["F4", "A4", "D5"]),
        ("A#2", ["F4", "A#4", "D5"]),
        ("G2", ["G4", "A#4", "D5"]),
        ("A2", ["E4", "G4", "C#5"]),
        ("D3", ["F4", "A4", "D5"]),
        ("A2", ["E4", "A4", "C#5"]),
    ]
    melody = [
        "A5 . F5", "E5 . A4", "D5 E5 F5", "D5 . .",
        "D5 . A#4", "C#5 . E5", "F5 E5 D5", "C#5 . .",
    ]
    for bar, ((bass, chord), line) in enumerate(zip(chords, melody)):
        t0 = bar * 3 * beat
        tr.add(t0, square(note(bass), beat * 2.6, 0.9, 0.5), 0.12)
        for k in (1, 2):  # oom-pah-pah
            for f in chord:
                tr.add(t0 + k * beat, pluck(note(f), beat * 0.9, rng, 0.99), 0.07)
        # Long, soft "strings": a slow square through the bar.
        for f in chord[:2]:
            pad = square(note(f), beat * 3, 2.5, 0.5, vibrato=0.006)
            for i in range(len(pad)):
                pad[i] *= min(1.0, i / (0.4 * RATE))
            tr.add(t0, pad, 0.035)
        for k, name in enumerate(line.split()):
            if name != ".":
                tr.add(t0 + k * beat, pluck(note(name), beat * 1.6, rng, 0.996), 0.2)
    tr.buf = tr.buf[: int(bars * 3 * beat * RATE)]
    return tr


def audience_murmur() -> Track:
    return murmur()



# --- the façade, in the bosque of the overworld (place_theatre.py) ----------------------------

FACADE_SIZE = (144, 112)  # 9 × 7 tiles: content.ts THEATRE_SITE


def _pointed_arch(cv: Canvas, x: int, y: int, w: int, h: int, c: tuple) -> None:
    """A gothic opening: a rectangle with a pointed top (the point at the centre)."""
    half = w // 2
    for i in range(half + 1):
        top = y + max(0, half - i) * 2 // 2
        cv.vline(x + i, top, h - (top - y), c)
        cv.vline(x + w - 1 - i, top, h - (top - y), c)


def facade() -> Image.Image:
    """The Théâtre des Vampires, seen like the other buildings of the town: a slate roof from
    above, then a dark stone façade with a rose window, two turrets with red banners, the
    lit marquee "Théâtre / des Vampires", gothic windows, posters, two lanterns and the
    pointed double door at the centre of its front (DOOR_X in place_theatre.py)."""
    from sprites import ui_text, ui_text_width

    W, H = FACADE_SIZE
    cv = Canvas(W, H)
    out = rgb("1a1420")
    stone, stone_l, stone_d, mortar = rgb("4b4157"), rgb("5d526b"), rgb("372f42"), rgb("2f2838")
    slate, slate_l, slate_d = rgb("2d2638"), rgb("3f3552"), rgb("1f1a28")
    glow, glow_d = rgb("e0a64a"), rgb("8e3b2a")
    rng = random.Random("theatre_facade")
    # Shadow on the grass.
    for i in range(6):
        cv.rect(6 + i, H - 5 + i // 2, W - 12 - 2 * i, 1, (10, 4, 8, 70 - i * 8))

    def stones(x: int, y: int, w: int, h: int) -> None:
        cv.rect(x, y, w, h, stone)
        for r, yy in enumerate(range(y, y + h, 6)):
            cv.hline(x, yy, w, mortar)
            cv.hline(x, yy + 1, w, stone_l)
            for xx in range(x + (r % 2) * 5, x + w, 10):
                cv.vline(xx, yy, min(6, y + h - yy), mortar)
        cv.speckle(rng, x, y, w, h, [stone_d, stone_l], w * h // 40, only_on=stone)

    # The body and its roof, seen from above.
    stones(4, 44, W - 8, 60)
    cv.rect(4, 100, W - 8, 6, stone_d)
    cv.hline(4, 100, W - 8, mortar)
    cv.rect(2, 14, W - 4, 30, slate)
    for yy in range(14, 44, 4):
        cv.hline(2, yy, W - 4, slate_d)
        cv.hline(2, yy + 1, W - 4, slate_l)
        for xx in range(2 + (yy // 4 % 2) * 4, W - 2, 8):
            cv.vline(xx, yy, 4, slate_d)
    cv.rect(2, 42, W - 4, 2, slate_d)
    cv.hline(2, 14, W - 4, out)
    # The central gable with the rose window.
    gx, gw = 52, 40
    for i in range(17):
        cv.hline(gx + 20 - i - (i * 3) // 16, i, 2 * (i + (i * 3) // 16), stone_l if i < 2 else stone)
    stones(gx, 16, gw, 28)
    for i in range(17):
        cv.px(gx + 19 - i - (i * 3) // 16, i, out)
        cv.px(gx + 20 + i + (i * 3) // 16, i, out)
    cx, cy = 72, 27
    cv.ellipse(cx - 10, cy - 10, 21, 21, out)
    cv.ellipse(cx - 9, cy - 9, 19, 19, P["gold_d"])
    cv.ellipse(cx - 8, cy - 8, 17, 17, P["velvet_d"])
    for k in range(8):
        a = k * math.pi / 4
        col = P["velvet_l"] if k % 2 else P["purple"]
        for r in range(3, 8):
            cv.px(cx + round(math.cos(a + 0.35) * r), cy + round(math.sin(a + 0.35) * r), col)
        for r in range(1, 9):
            cv.px(cx + round(math.cos(a) * r), cy + round(math.sin(a) * r), P["gold_d"])
    cv.ellipse(cx - 2, cy - 2, 5, 5, P["gold_l"])
    cv.vline(gx, 16, 28, out)
    cv.vline(gx + gw - 1, 16, 28, out)
    # Two turrets with pointed roofs and red banners.
    for tx in (4, W - 18):
        stones(tx, 18, 14, 86)
        cv.vline(tx, 18, 86, out)
        cv.vline(tx + 13, 18, 86, out)
        for i in range(16):
            half = 1 + i * 7 // 15
            cv.hline(tx + 7 - half, 3 + i, 2 * half, slate_l if i % 3 == 0 else slate)
            cv.px(tx + 7 - half - 1, 3 + i, out)
            cv.px(tx + 7 + half, 3 + i, out)
        cv.vline(tx + 6, 0, 4, P["gold"])
        cv.rect(tx + 3, 30, 8, 26, P["velvet"])
        cv.vline(tx + 3, 30, 26, P["velvet_l"])
        cv.vline(tx + 10, 30, 26, P["velvet_d"])
        cv.hline(tx + 2, 29, 10, P["gold"])
        for i in range(4):
            cv.hline(tx + 3 + i, 56 + i, 8 - 2 * i, P["velvet_d"])
        cv.rect(tx + 6, 38, 2, 2, P["gold_l"])
    # Gothic windows, dimly lit.
    for wx in (21, W - 29):
        _pointed_arch(cv, wx - 1, 49, 10, 25, out)
        _pointed_arch(cv, wx, 50, 8, 23, glow_d)
        _pointed_arch(cv, wx + 1, 52, 6, 20, glow)
        cv.vline(wx + 3, 52, 21, out)
        cv.hline(wx + 1, 62, 6, out)
    # The marquee: "Théâtre / des Vampires" with bulbs around it.
    l1, l2 = "Théâtre", "des Vampires"
    sw = max(ui_text_width(l1), ui_text_width(l2)) + 14
    sx, sy, sh = W // 2 - sw // 2, 47, 25
    cv.rect(sx - 1, sy - 1, sw + 2, sh + 2, out)
    cv.rect(sx, sy, sw, sh, P["gold_d"])
    cv.rect(sx + 2, sy + 2, sw - 4, sh - 4, P["black"])
    for bx in range(sx + 3, sx + sw - 2, 4):
        cv.px(bx, sy, P["bulb"])
        cv.px(bx, sy + sh - 1, P["bulb"])
    for line, ty in ((l1, sy + 8), (l2, sy + 17)):
        lx = W // 2 - ui_text_width(line) // 2
        ui_text(cv, lx + 1, ty + 1, line, P["velvet_d"])
        ui_text(cv, lx, ty, line, P["gold_l"])
    # Posters on each side of the door: a bat on red.
    for px_ in (38, W - 50):
        cv.rect(px_ - 1, 79, 14, 19, out)
        cv.rect(px_, 80, 12, 17, P["paper"])
        cv.rect(px_ + 1, 81, 10, 12, P["velvet"])
        bat = ["#.....#", "##.#.##", "#######", ".#####.", "..#.#.."]
        for by, row in enumerate(bat):
            for bx, ch in enumerate(row):
                if ch == "#":
                    cv.px(px_ + 3 + bx, 84 + by, P["black"])
        cv.hline(px_ + 2, 94, 8, P["ink"])
    # The lanterns.
    for lx in (56, W - 58):
        cv.rect(lx, 78, 2, 1, P["iron_d"])
        cv.rect(lx - 1, 79, 4, 6, P["iron"])
        cv.rect(lx, 80, 2, 4, P["flame"])
        cv.px(lx, 80, P["flame_l"])
        cv.hline(lx - 1, 85, 4, P["iron_d"])
    # The pointed double door, and two steps in front of it.
    dx, dy, dw, dh = 62, 76, 20, 28
    _pointed_arch(cv, dx - 2, dy - 2, dw + 4, dh + 2, out)
    _pointed_arch(cv, dx - 1, dy - 1, dw + 2, dh + 1, P["gold_d"])
    _pointed_arch(cv, dx, dy, dw, dh, P["velvet_d"])
    for xx in range(dx + 2, dx + dw - 1, 4):
        cv.vline(xx, dy + 8, dh - 9, P["velvet_dd"])
    cv.vline(dx + dw // 2, dy + 1, dh - 1, out)
    for yy in (dy + 12, dy + 22):
        cv.px(dx + 3, yy, P["gold"])
        cv.px(dx + dw - 4, yy, P["gold"])
    cv.px(dx + dw // 2 - 2, dy + 16, P["gold_l"])
    cv.px(dx + dw // 2 + 1, dy + 16, P["gold_l"])
    for i, (sx_, sw_) in enumerate(((dx - 4, dw + 8), (dx - 6, dw + 12))):
        cv.rect(sx_, 104 + i * 3, sw_, 3, stone_l if i == 0 else stone)
        cv.hline(sx_, 104 + i * 3, sw_, rgb("8a8098"))
        cv.hline(sx_, 106 + i * 3, sw_, out)
    # Outline of the whole building.
    cv.vline(3, 14, 92, out)
    cv.vline(W - 4, 14, 92, out)
    cv.hline(4, 106, dx - 10, out)
    cv.hline(dx + dw + 6, 106, W - 8 - (dx + dw + 2), out)
    return cv.im


def build_fx(sprite_dir: Path, audio_dir: Path, audio: bool = True) -> list[Path]:
    sprite_dir.mkdir(parents=True, exist_ok=True)
    audio_dir.mkdir(parents=True, exist_ok=True)
    written = []
    for name, img in (
        ("icons.png", icons()),
        ("portrait.png", portrait_big()),
        ("curtain.png", curtain()),
        ("light.png", light()),
        ("facade.png", facade()),
    ):
        path = sprite_dir / name
        img.save(path, optimize=True)
        written.append(path)
    sounds = [
        ("music.wav", music, 0.55),
        ("murmur.wav", audience_murmur, 0.45),
        ("applause.wav", applause, 0.6),
        ("boo.wav", boo, 0.55),
        ("laugh.wav", laugh_crowd, 0.5),
        ("clap.wav", clap, 0.6),
        ("curtain.wav", curtain_sound, 0.6),
        ("sting.wav", sting, 0.7),
    ]
    for name, make, peak in sounds if audio else []:
        path = audio_dir / name
        make().write(path, peak=peak)
        written.append(path)
    return written
