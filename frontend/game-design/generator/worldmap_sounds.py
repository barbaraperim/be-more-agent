"""Original discovery jingles, synthesised from scratch (no samples, no existing melodies).

Each location gets a short (1-2.5 s) sound identity. Replace any .wav with a recording of your
own (same file name) and the game picks it up; see docs/worldmap.md.
"""

from __future__ import annotations

import math
import random
import struct
import wave
from pathlib import Path

RATE = 22050


def note(name: str) -> float:
    """'A4' -> 440.0 (sharps with #)."""
    names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
    n, octave = name[:-1], int(name[-1])
    return 440.0 * 2 ** ((names.index(n) + (octave - 4) * 12 - 9) / 12)


class Track:
    def __init__(self, seconds: float) -> None:
        self.buf = [0.0] * int(RATE * seconds)

    def add(self, start: float, samples: list[float], gain: float = 1.0) -> None:
        i0 = int(start * RATE)
        for i, v in enumerate(samples):
            j = i0 + i
            if 0 <= j < len(self.buf):
                self.buf[j] += v * gain

    def echo(self, delay: float, feedback: float, times: int = 3) -> None:
        d = int(delay * RATE)
        out = self.buf[:]
        for k in range(1, times + 1):
            g = feedback**k
            for i in range(len(out) - d * k):
                out[i + d * k] += self.buf[i] * g
        self.buf = out

    def write(self, path: Path, peak: float = 0.7) -> None:
        m = max(1e-6, max(abs(v) for v in self.buf))
        scale = peak / m
        n = len(self.buf)
        fade = int(0.03 * RATE)
        path.parent.mkdir(parents=True, exist_ok=True)
        with wave.open(str(path), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(RATE)
            frames = bytearray()
            for i, v in enumerate(self.buf):
                if i > n - fade:
                    v *= (n - i) / fade
                frames += struct.pack("<h", int(max(-1, min(1, v * scale)) * 32767))
            w.writeframes(bytes(frames))


def env(n: int, attack: float, decay: float) -> list[float]:
    a = max(1, int(attack * RATE))
    return [min(1.0, i / a) * math.exp(-i / (decay * RATE)) for i in range(n)]


def bell(freq: float, seconds: float, decay: float, partials=((1, 1.0), (2.0, 0.35), (3.0, 0.12))) -> list[float]:
    n = int(seconds * RATE)
    e = env(n, 0.004, decay)
    return [
        e[i] * sum(a * math.sin(2 * math.pi * freq * p * i / RATE) * math.exp(-i * (p - 1) / (decay * RATE * 2)) for p, a in partials)
        for i in range(n)
    ]


def square(freq: float, seconds: float, decay: float, duty: float = 0.5, bend: float = 0.0, vibrato: float = 0.0) -> list[float]:
    n = int(seconds * RATE)
    e = env(n, 0.005, decay)
    out, phase = [], 0.0
    for i in range(n):
        t = i / RATE
        f = freq * (1 + bend * t) * (1 + vibrato * math.sin(2 * math.pi * 6 * t))
        phase = (phase + f / RATE) % 1.0
        out.append(e[i] * (0.5 if phase < duty else -0.5))
    return out


def noise(seconds: float, decay: float, rng: random.Random, smooth: float = 0.0) -> list[float]:
    n = int(seconds * RATE)
    e = env(n, 0.002, decay)
    out, prev = [], 0.0
    for i in range(n):
        v = rng.uniform(-1, 1)
        prev = prev * smooth + v * (1 - smooth)
        out.append(prev * e[i])
    return out


def pluck(freq: float, seconds: float, rng: random.Random, damp: float = 0.996) -> list[float]:
    """Karplus-Strong string (a little charango)."""
    period = max(2, int(RATE / freq))
    buf = [rng.uniform(-1, 1) for _ in range(period)]
    out = []
    for i in range(int(seconds * RATE)):
        v = buf[i % period]
        nxt = buf[(i + 1) % period]
        buf[i % period] = damp * 0.5 * (v + nxt)
        out.append(v)
    return out


def thump(freq: float, seconds: float) -> list[float]:
    n = int(seconds * RATE)
    out, phase = [], 0.0
    for i in range(n):
        t = i / RATE
        f = freq * (1 + 1.5 * math.exp(-t * 40))
        phase += f / RATE
        out.append(math.sin(2 * math.pi * phase) * math.exp(-t * 18))
    return out


def chirp(f0: float, f1: float, seconds: float) -> list[float]:
    n = int(seconds * RATE)
    out, phase = [], 0.0
    for i in range(n):
        t = i / n
        f = f0 + (f1 - f0) * math.sin(t * math.pi)
        phase += f / RATE
        out.append(math.sin(2 * math.pi * phase) * math.sin(t * math.pi))
    return out


# --- the jingles -------------------------------------------------------------------------
def cozy_chime() -> Track:
    """Luís's apartment: warm, cozy chime (soft major arpeggio, slow decay)."""
    tr = Track(1.8)
    for k, (n, t) in enumerate((("C5", 0.0), ("E5", 0.14), ("G5", 0.28), ("C6", 0.46))):
        tr.add(t, bell(note(n), 1.3, 0.45, ((1, 1.0), (2, 0.25), (4, 0.05))), 0.8 - k * 0.1)
    tr.add(0.0, bell(note("C4"), 1.6, 0.6, ((1, 1.0), (2, 0.2))), 0.35)
    tr.echo(0.11, 0.25)
    return tr


def magic_bell() -> Track:
    """Babi's apartment: delicate, magical bell (inharmonic bell partials, rising sparkle)."""
    tr = Track(2.0)
    partials = ((1, 1.0), (2.76, 0.4), (5.4, 0.18), (8.9, 0.06))
    for k, n in enumerate(("E6", "G#6", "B6", "E7")):
        tr.add(k * 0.09, bell(note(n), 1.4, 0.35, partials), 0.55)
    tr.add(0.45, bell(note("B5"), 1.4, 0.5, partials), 0.6)
    tr.echo(0.16, 0.35, 4)
    return tr


def villa_garden() -> Track:
    """Villa Borghese: birds, fountain water and a soft melodic chime."""
    rng = random.Random(7)
    tr = Track(2.3)
    water = noise(2.3, 3.0, rng, smooth=0.92)
    tr.add(0.0, [v * (0.6 + 0.4 * math.sin(i / 900)) for i, v in enumerate(water)], 0.35)
    for t in (0.05, 0.16, 0.62, 0.7, 1.35):
        f0 = rng.uniform(2800, 3600)
        tr.add(t, chirp(f0, f0 * rng.uniform(1.2, 1.5), rng.uniform(0.05, 0.09)), 0.25)
    for n, t in (("G5", 0.3), ("D6", 0.55), ("B5", 0.8), ("G5", 1.1)):
        tr.add(t, bell(note(n), 1.1, 0.4), 0.6)
    tr.echo(0.13, 0.3)
    return tr


def festive_percussion() -> Track:
    """Peruvian restaurant: short festive acoustic percussion + a charango strum."""
    rng = random.Random(11)
    tr = Track(1.5)
    beat = 0.11
    pattern = "T.s.tTs.T.sts.T"
    for i, ch in enumerate(pattern):
        t = i * beat * 0.75
        if ch == "T":
            tr.add(t, thump(95, 0.25), 0.9)
            tr.add(t, noise(0.05, 0.02, rng), 0.25)
        elif ch == "t":
            tr.add(t, thump(180, 0.15), 0.5)
        elif ch == "s":
            tr.add(t, noise(0.06, 0.015, rng), 0.2)
    for k, n in enumerate(("G4", "B4", "D5", "G5")):
        tr.add(0.95 + k * 0.018, pluck(note(n), 0.55, rng), 0.35)
    return tr


def tavern_clink() -> Track:
    """UBA Taverna: two glasses clinking, then a short, playful tavern chime."""
    rng = random.Random(3)
    tr = Track(1.6)
    for t, f in ((0.0, 2637.0), (0.03, 3135.0)):  # the clink: bright, inharmonic glass partials
        tr.add(t, bell(f, 0.5, 0.12, ((1, 1.0), (2.76, 0.4), (5.4, 0.18))), 0.45)
    tr.add(0.0, noise(0.03, 0.01, rng), 0.1)
    for k, n in enumerate(("G5", "B5", "D6", "B5", "G6")):
        tr.add(0.32 + k * 0.11, pluck(note(n), 0.5, rng), 0.35)
        tr.add(0.32 + k * 0.11, bell(note(n), 0.35, 0.18), 0.15)
    tr.echo(0.13, 0.25, 2)
    return tr


def fanfare() -> Track:
    """UNESP: short adventurous discovery fanfare (brassy pulse waves)."""
    tr = Track(1.8)
    seq = (("G4", 0.0, 0.12), ("C5", 0.13, 0.12), ("E5", 0.26, 0.12), ("G5", 0.42, 0.9))
    for n, t, d in seq:
        tr.add(t, square(note(n), d + 0.2, d + 0.1, duty=0.33, vibrato=0.006 if d > 0.5 else 0), 0.4)
        tr.add(t, square(note(n) / 2, d + 0.2, d + 0.1, duty=0.5), 0.18)
    tr.add(0.42, square(note("E5"), 1.0, 0.9, duty=0.33, vibrato=0.006), 0.25)
    tr.echo(0.09, 0.2, 2)
    return tr


def mysterious() -> Track:
    """Secret locations: mysterious magical chime (whole-tone, tremolo, long echo)."""
    tr = Track(2.4)
    for k, n in enumerate(("C6", "A#5", "G#5", "F#5", "D6")):
        s = bell(note(n), 1.3, 0.5, ((1, 1.0), (2.4, 0.3), (3.9, 0.1)))
        s = [v * (0.75 + 0.25 * math.sin(2 * math.pi * 7 * i / RATE)) for i, v in enumerate(s)]
        tr.add(k * 0.16, s, 0.5)
    tr.echo(0.21, 0.45, 5)
    return tr


def shared_chime() -> Track:
    """Default discovery sound (used when a location has no sound of its own)."""
    tr = Track(1.3)
    for k, n in enumerate(("A5", "C#6", "E6")):
        tr.add(k * 0.1, bell(note(n), 1.0, 0.35), 0.6)
    tr.echo(0.12, 0.3)
    return tr


SOUNDS = {
    "luis_apartment": cozy_chime,
    "babi_apartment": magic_bell,
    "villa_borghese": villa_garden,
    "peruvian_restaurant": festive_percussion,
    "bar_uba": tavern_clink,
    "unesp": fanfare,
    "secret": mysterious,
    "default": shared_chime,
}


def build_sounds(out_dir: Path) -> list[Path]:
    paths = []
    for name, make in SOUNDS.items():
        p = out_dir / f"{name}.wav"
        make().write(p)
        paths.append(p)
    return paths
