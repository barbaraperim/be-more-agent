"""Sprites, light textures and sounds for the UBA Taverna. All original, all generated.

Written by build_uba_taverna.py into public/assets/games/sprites/uba/ and
public/assets/games/audio/uba/:

- fx.png         16x16 frames, see FX_FRAMES (speaker LEDs, drinks, a portion, notes, pool
                 balls, a firefly, the artist's sketchbook...)
- light.png      a soft white radial glow; the scene tints and scales it per light kind and
                 draws it additively over the night tint (static, no dynamic lighting)
- murmur.wav     crowd murmur: many soft, unintelligible voices (no words) - loops
- crickets.wav   insects in the trees - loops
- clink.wav, laugh.wav, pool.wav, serve.wav   one-shot effects
- music-*.wav    three short ORIGINAL loops for the portable speaker (see MUSIC). They are
                 composed here note by note; nothing is sampled or recognisable.
"""

from __future__ import annotations

import math
import random
from pathlib import Path

from PIL import Image

from pixel import Canvas, rgb, shade
from sprites import OUT
from worldmap_sounds import RATE, Track, bell, noise, note, pluck, square, thump

FX_FRAMES = [
    "led0",
    "led1",
    "led2",
    "led3",
    "beer",
    "soda",
    "portion",
    "note",
    "ball_white",
    "ball_red",
    "firefly",
    "sketchbook",
    "zzz",
    "cue",
    "glass_empty",
    "spark",
]
MUSIC = ["music-samba", "music-lofi", "music-forro"]
LIGHT_SIZE = 96


def _sheet(frames: list[Canvas], cols: int) -> Image.Image:
    fw, fh = frames[0].w, frames[0].h
    rows = (len(frames) + cols - 1) // cols
    img = Image.new("RGBA", (cols * fw, rows * fh), (0, 0, 0, 0))
    for i, cv in enumerate(frames):
        img.alpha_composite(cv.im, ((i % cols) * fw, (i // cols) * fh))
    return img


# --- frames -------------------------------------------------------------------------------
LED_COLORS = [rgb("a76ee1"), rgb("4db8d4"), rgb("e86aa0"), rgb("b8e04a")]


def led(frame: int) -> Canvas:
    """Overlay drawn on top of the speaker sprite: the ring and the strip change colour."""
    cv = Canvas(16, 16)
    c1 = LED_COLORS[frame % 4]
    c2 = LED_COLORS[(frame + 1) % 4]
    for a in range(12):
        ang = a / 12 * math.tau
        x, y = 8 + round(math.cos(ang) * 4), 7 + round(math.sin(ang) * 4)
        cv.px(x, y, c1 if (a + frame) % 3 else shade(c1, 1.3))
    cv.hline(5, 13, 6, c2)
    cv.px(5 + frame % 6, 13, rgb("ffffff"))
    return cv


def beer() -> Canvas:
    cv = Canvas(16, 16)
    cv.rect(5, 2, 4, 11, OUT)  # bottle
    cv.rect(6, 4, 2, 8, rgb("a0521e"))
    cv.rect(6, 1, 2, 2, OUT)
    cv.rect(10, 7, 4, 6, OUT)  # copo americano
    cv.rect(11, 8, 2, 4, rgb("f2c14e"))
    cv.hline(11, 8, 2, rgb("ffffff"))
    return cv


def soda() -> Canvas:
    cv = Canvas(16, 16)
    cv.rect(5, 4, 6, 9, OUT)
    cv.rect(6, 5, 4, 7, rgb("d9443a"))
    cv.hline(6, 8, 4, rgb("f2efe6"))
    cv.hline(6, 4, 4, rgb("c9d0d6"))
    return cv


def portion() -> Canvas:
    """A plate of fries (porção) with a toothpick flag."""
    cv = Canvas(16, 16)
    cv.ellipse(1, 7, 14, 7, OUT)
    cv.ellipse(2, 8, 12, 5, rgb("f2efe6"))
    rng = random.Random("fries")
    for _ in range(14):
        x, y = rng.randrange(4, 12), rng.randrange(7, 11)
        cv.rect(x, y, 1, 2, rgb("f2c14e"))
        cv.px(x, y, rgb("e0a050"))
    cv.vline(11, 3, 5, rgb("c8a473"))
    cv.rect(12, 3, 2, 2, rgb("d9443a"))
    return cv


def music_note() -> Canvas:
    cv = Canvas(16, 16)
    cv.vline(9, 3, 8, rgb("f6eedb"))
    cv.hline(9, 3, 3, rgb("f6eedb"))
    cv.px(11, 4, rgb("f6eedb"))
    cv.ellipse(5, 9, 5, 4, rgb("f6eedb"))
    return cv


def ball(color) -> Canvas:
    cv = Canvas(16, 16)
    cv.ellipse(6, 6, 4, 4, OUT)
    cv.rect(7, 7, 2, 2, color)
    cv.px(7, 7, shade(color, 1.3))
    return cv


def firefly() -> Canvas:
    cv = Canvas(16, 16)
    cv.rect(7, 7, 2, 2, rgb("e8ff9a"))
    cv.px(6, 7, (232, 255, 154, 110))
    cv.px(9, 8, (232, 255, 154, 110))
    cv.px(7, 6, (232, 255, 154, 110))
    cv.px(8, 9, (232, 255, 154, 110))
    return cv


def sketchbook() -> Canvas:
    cv = Canvas(16, 16)
    cv.rect(2, 4, 12, 9, OUT)
    cv.rect(3, 5, 10, 7, rgb("f6eedb"))
    cv.vline(8, 5, 7, rgb("cbc3b0"))
    cv.line(4, 10, 7, 7, rgb("3a4f6a"))  # a quick doodle of a roof
    cv.line(9, 9, 12, 6, rgb("c23a2e"))
    return cv


def zzz() -> Canvas:
    cv = Canvas(16, 16)
    z = rgb("cfd6df")
    for x0, y0, s in ((3, 9, 4), (9, 3, 3)):
        cv.hline(x0, y0, s, z)
        cv.line(x0 + s - 1, y0, x0, y0 + s - 1, z)
        cv.hline(x0, y0 + s - 1, s, z)
    return cv


def cue() -> Canvas:
    cv = Canvas(16, 16)
    cv.line(1, 14, 14, 1, rgb("c8a473"))
    cv.line(1, 13, 5, 9, rgb("6a4632"))
    cv.px(14, 1, rgb("2a5a8a"))
    return cv


def glass_empty() -> Canvas:
    cv = Canvas(16, 16)
    cv.rect(6, 7, 4, 6, OUT)
    cv.rect(7, 8, 2, 4, rgb("dff2f6"))
    cv.px(7, 11, rgb("f2c14e"))
    return cv


def spark() -> Canvas:
    cv = Canvas(16, 16)
    c = rgb("ffe3a5")
    cv.vline(8, 4, 8, c)
    cv.hline(4, 8, 8, c)
    cv.px(8, 8, rgb("ffffff"))
    return cv


def fx_frames() -> list[Canvas]:
    return [
        led(0),
        led(1),
        led(2),
        led(3),
        beer(),
        soda(),
        portion(),
        music_note(),
        ball(rgb("f6f6f0")),
        ball(rgb("b34239")),
        firefly(),
        sketchbook(),
        zzz(),
        cue(),
        glass_empty(),
        spark(),
    ]


def light() -> Image.Image:
    """White radial glow, quadratic falloff. Tinted and scaled in game."""
    n = LIGHT_SIZE
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    px = img.load()
    c = (n - 1) / 2
    for y in range(n):
        for x in range(n):
            d = math.hypot(x - c, y - c) / c
            if d < 1:
                a = (1 - d) ** 2
                px[x, y] = (255, 255, 255, int(255 * a))
    return img


# --- sounds --------------------------------------------------------------------------------
def _seamless(tr: Track, seconds: float = 0.3) -> Track:
    n = len(tr.buf)
    fade = int(seconds * RATE)
    for k in range(fade):
        t = k / fade
        tr.buf[k] = tr.buf[k] * t + tr.buf[n - fade + k] * (1 - t)
    tr.buf = tr.buf[: n - fade]
    return tr


def _voice(rng: random.Random, seconds: float) -> list[float]:
    """One unintelligible voice: a buzzy glottal tone through a wobbling vowel-ish filter.
    Deliberately blurred so no word can be heard."""
    n = int(seconds * RATE)
    f0 = rng.uniform(95, 230)
    out = []
    phase, lp, lp2 = 0.0, 0.0, 0.0
    syl = rng.uniform(3.5, 6.0)
    for i in range(n):
        t = i / RATE
        f = f0 * (1 + 0.06 * math.sin(t * 2.1 + rng.random() * 0.01))
        phase = (phase + f / RATE) % 1.0
        src = 1 - 2 * phase  # saw
        cut = 0.05 + 0.04 * math.sin(t * syl * math.tau)
        lp += (src - lp) * cut
        lp2 += (lp - lp2) * 0.12
        amp = max(0.0, math.sin(t * syl * math.pi)) ** 2 * min(1.0, t * 4, (seconds - t) * 4)
        out.append(lp2 * amp)
    return out


def murmur() -> Track:
    seconds = 8.0
    tr = Track(seconds + 0.4)
    rng = random.Random("murmur")
    for _ in range(26):
        length = rng.uniform(0.6, 1.8)
        tr.add(rng.uniform(0, seconds + 0.4 - length), _voice(rng, length), rng.uniform(0.25, 0.6))
    lp = 0.0
    for i in range(len(tr.buf)):  # room tone under the voices
        lp += (rng.uniform(-1, 1) - lp) * 0.03
        tr.buf[i] += lp * 0.25
    return _seamless(tr, 0.4)


def crickets() -> Track:
    seconds = 6.0
    tr = Track(seconds + 0.3)
    rng = random.Random("crickets")
    for voice in range(4):
        f = rng.uniform(3900, 4700)
        rate = rng.uniform(0.35, 0.6)
        t = rng.uniform(0, 0.5)
        while t < seconds:
            for k in range(3):  # a chirp is three quick pulses
                n = int(0.018 * RATE)
                tr.add(t + k * 0.03, [math.sin(math.tau * f * i / RATE) * math.sin(math.pi * i / n) for i in range(n)], 0.25)
            t += rate + rng.uniform(-0.05, 0.1)
        _ = voice
    return _seamless(tr)


def clink() -> Track:
    tr = Track(0.6)
    for t, f in ((0.0, 2637.0), (0.035, 3322.0)):
        tr.add(t, bell(f, 0.5, 0.1, ((1, 1.0), (2.76, 0.4), (5.4, 0.2))), 0.5)
    return tr


def laugh() -> Track:
    """A short, soft group 'ha-ha' made of breathy vowel bursts (no real recording)."""
    tr = Track(1.2)
    rng = random.Random("laugh")
    for who in range(3):
        f0 = rng.uniform(150, 300)
        start = rng.uniform(0, 0.2)
        for k in range(rng.randrange(3, 5)):
            n = int(0.11 * RATE)
            seg, phase, lp = [], 0.0, 0.0
            for i in range(n):
                f = f0 * (1 - 0.15 * i / n)
                phase = (phase + f / RATE) % 1.0
                src = (1 - 2 * phase) * 0.6 + rng.uniform(-1, 1) * 0.4
                lp += (src - lp) * 0.15
                seg.append(lp * math.sin(math.pi * i / n))
            tr.add(start + k * 0.16, seg, 0.5 - k * 0.07)
        _ = who
    return tr


def pool() -> Track:
    """Cue tip on the ball, then two balls colliding."""
    tr = Track(0.7)
    rng = random.Random("pool")
    tr.add(0.0, noise(0.02, 0.006, rng), 0.5)
    tr.add(0.0, thump(420, 0.08), 0.3)
    for t, f in ((0.32, 1800.0), (0.34, 2400.0)):
        tr.add(t, bell(f, 0.12, 0.02, ((1, 1.0), (2.3, 0.5))), 0.6)
    tr.add(0.32, noise(0.015, 0.004, rng), 0.4)
    return tr


def serve() -> Track:
    """A bottle opened, a pour, a glass set on the counter."""
    tr = Track(1.1)
    rng = random.Random("serve")
    tr.add(0.0, noise(0.06, 0.02, rng, 0.3), 0.5)  # psst
    pour = noise(0.55, 0.4, rng, 0.85)
    for i in range(len(pour)):
        pour[i] *= 0.6 + 0.4 * math.sin(i / RATE * 50)
    tr.add(0.12, pour, 0.6)
    tr.add(0.8, thump(260, 0.1), 0.4)
    tr.add(0.8, bell(2200, 0.25, 0.06), 0.2)
    return tr


# --- the speaker's songs: three tiny original compositions -----------------------------------
def _drum(rng: random.Random, kind: str) -> list[float]:
    if kind == "k":
        return thump(70, 0.25)
    if kind == "s":
        return noise(0.12, 0.05, rng, 0.2)
    return noise(0.04, 0.012, rng)  # hat / shaker


def _song(bpm: float, bars: int, melody: list[str], bass: list[str], drums: str, lead: str, seed: str) -> Track:
    """Step sequencer: 16th-note grid. '.' = rest. Melody/bass notes are names like 'E4'."""
    rng = random.Random(seed)
    step = 60 / bpm / 4
    steps = bars * 16
    tr = Track(steps * step + 0.6)
    for s in range(steps):
        t = s * step
        d = drums[s % len(drums)]
        if d != ".":
            tr.add(t, _drum(rng, d), {"k": 0.6, "s": 0.25, "h": 0.12}[d])
        m = melody[s % len(melody)]
        if m != ".":
            f = note(m)
            if lead == "pluck":
                tr.add(t, pluck(f, step * 3, rng, 0.993), 0.32)
            elif lead == "bell":
                tr.add(t, bell(f, step * 4, 0.25), 0.28)
            else:
                tr.add(t, square(f, step * 2, 0.12, 0.25, vibrato=0.01), 0.16)
        b = bass[s % len(bass)]
        if b != ".":
            tr.add(t, square(note(b), step * 2, 0.1, 0.5), 0.2)
    tr.buf = tr.buf[: int(steps * step * RATE)]  # exactly N bars, so it loops on the beat
    return tr


def music_samba() -> Track:
    # a bright, syncopated pattern (original): plucked cavaquinho-ish lead over a surdo-ish kick
    melody = "E5 . G5 . A5 . G5 E5 . D5 . E5 . . C5 . " "D5 . E5 . G5 . E5 D5 . C5 . A4 . . . . "
    bass = "C3 . . C3 . . G2 . C3 . . C3 . . G2 . " "F2 . . F2 . . C3 . G2 . . G2 . . D3 . "
    return _song(104, 4, melody.split(), bass.split(), "k.hsh.k.k.hsh.hs", "pluck", "samba")


def music_lofi() -> Track:
    melody = "A4 . . . C5 . . E5 . . D5 . . . . . " "G4 . . . B4 . . D5 . . C5 . . . . . "
    bass = "F2 . . . . . . . F2 . . . . . . . " "C2 . . . . . . . C2 . . . . . . . "
    return _song(78, 4, melody.split(), bass.split(), "k...s..hk.k.s...", "bell", "lofi")


def music_forro() -> Track:
    melody = "D5 E5 F#5 . A5 . F#5 E5 D5 . B4 . A4 . . . " "B4 D5 E5 . F#5 . E5 D5 B4 . A4 . D5 . . . "
    bass = "D3 . . A2 . . D3 . D3 . . A2 . . D3 . " "G2 . . D3 . . G2 . A2 . . E3 . . A2 . "
    return _song(118, 4, melody.split(), bass.split(), "k.hhs.hhk.hhs.hk", "square", "forro")


def build_fx(sprite_dir: Path, audio_dir: Path) -> list[Path]:
    sprite_dir.mkdir(parents=True, exist_ok=True)
    written = []
    for name, img in (("fx.png", _sheet(fx_frames(), 8)), ("light.png", light())):
        path = sprite_dir / name
        img.save(path, optimize=True)
        written.append(path)
    sounds = [
        ("murmur.wav", murmur, 0.5),
        ("crickets.wav", crickets, 0.4),
        ("clink.wav", clink, 0.6),
        ("laugh.wav", laugh, 0.5),
        ("pool.wav", pool, 0.7),
        ("serve.wav", serve, 0.6),
        ("music-samba.wav", music_samba, 0.6),
        ("music-lofi.wav", music_lofi, 0.6),
        ("music-forro.wav", music_forro, 0.6),
    ]
    for name, make, peak in sounds:
        path = audio_dir / name
        make().write(path, peak=peak)
        written.append(path)
    return written
