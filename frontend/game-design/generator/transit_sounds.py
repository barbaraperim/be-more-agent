#!/usr/bin/env python3
"""The sounds of BMO Transit (docs/transit.md).

Original, synthesised from scratch with the same small tools as the other sounds
(worldmap_sounds.py): no samples, no existing melodies. Writes
`public/assets/games/audio/transit/`:

- horn_piui.wav   the classic train: a steam whistle, two notes in a chord, a little breath
- horn_metro.wav  the metro: a two-tone electronic signal
- horn_bmo.wav    BMO's own horn: a happy 8-bit arpeggio
- horn_miau.wav   the cats' carriage: a "miau" with a pitch bend
- chime.wav       a station: the classic two-bell ding-dong
- rails.wav       inside the carriage: the tec-tec of the rails over a soft rumble (loops)
- depart.wav      doors closing and the train pulling away
- brake.wav       arriving: a soft hiss of the brakes

    python3 frontend/game-design/generator/transit_sounds.py

Replace any file with one of your own (same name) and the game picks it up.
"""

from __future__ import annotations

import math
import random
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from worldmap_sounds import RATE, Track, bell, chirp, noise, note, square, thump  # noqa: E402

OUT = HERE.parent.parent / "public" / "assets" / "games" / "audio" / "transit"


def sine(freq: float, seconds: float, attack: float, release: float, vibrato: float = 0.0) -> list[float]:
    n = int(seconds * RATE)
    out, phase = [], 0.0
    for i in range(n):
        t = i / RATE
        a = min(1.0, t / attack) * min(1.0, (seconds - t) / release)
        f = freq * (1 + vibrato * math.sin(2 * math.pi * 5.5 * t))
        phase += f / RATE
        out.append(a * math.sin(2 * math.pi * phase))
    return out


def horn_piui() -> Track:
    rng = random.Random(11)
    t = Track(1.4)
    for start, length in ((0.0, 0.35), (0.42, 0.85)):
        for f, g in ((note("A4"), 1.0), (note("C#5"), 0.8), (note("E5"), 0.6)):
            t.add(start, sine(f, length, 0.04, 0.12, vibrato=0.004), g)
        t.add(start, noise(length, 0.5, rng, smooth=0.6), 0.12)
    return t


def horn_metro() -> Track:
    t = Track(0.9)
    t.add(0.0, sine(note("E5"), 0.32, 0.01, 0.06), 0.8)
    t.add(0.36, sine(note("C5"), 0.45, 0.01, 0.15), 0.8)
    return t


def horn_bmo() -> Track:
    t = Track(0.9)
    for i, n in enumerate(("C5", "E5", "G5", "C6")):
        t.add(i * 0.09, square(note(n), 0.22, 0.12, duty=0.25), 0.5)
    t.add(0.4, square(note("C6"), 0.4, 0.25, duty=0.25, vibrato=0.01), 0.45)
    return t


def horn_miau() -> Track:
    t = Track(0.8)
    t.add(0.0, chirp(note("E5"), note("B5"), 0.55), 0.7)
    t.add(0.0, chirp(note("E6"), note("B6"), 0.55), 0.15)
    return t


def chime() -> Track:
    t = Track(1.6)
    t.add(0.0, bell(note("E5"), 0.9, 0.5), 0.8)
    t.add(0.42, bell(note("C5"), 1.1, 0.6), 0.8)
    return t


def rails() -> Track:
    """Two seconds that loop: a rumble and two pairs of clacks (the wheels over a joint)."""
    rng = random.Random(5)
    seconds = 2.0
    t = Track(seconds)
    t.add(0.0, noise(seconds, 99.0, rng, smooth=0.97), 0.25)
    for start in (0.12, 1.12):
        for k, dt in enumerate((0.0, 0.16)):
            t.add(start + dt, thump(90 + k * 10, 0.12), 0.6)
            t.add(start + dt, noise(0.03, 0.01, rng), 0.25)
    return t


def depart() -> Track:
    rng = random.Random(9)
    t = Track(1.6)
    t.add(0.0, sine(note("G5"), 0.18, 0.005, 0.05), 0.4)
    t.add(0.22, sine(note("D5"), 0.24, 0.005, 0.08), 0.4)
    t.add(0.5, noise(0.4, 0.15, rng, smooth=0.4), 0.3)
    for i in range(5):
        t.add(0.7 + i * (0.22 - i * 0.03), thump(85, 0.1), 0.5)
    return t


def brake() -> Track:
    rng = random.Random(3)
    t = Track(1.2)
    t.add(0.0, noise(1.1, 0.45, rng, smooth=0.2), 0.5)
    t.add(0.0, sine(note("A6"), 0.6, 0.05, 0.3), 0.06)
    return t


def build_sounds(out_dir: Path = OUT) -> list[Path]:
    made = []
    for name, make in (
        ("horn_piui", horn_piui),
        ("horn_metro", horn_metro),
        ("horn_bmo", horn_bmo),
        ("horn_miau", horn_miau),
        ("chime", chime),
        ("rails", rails),
        ("depart", depart),
        ("brake", brake),
    ):
        path = out_dir / f"{name}.wav"
        make().write(path, peak=0.6)
        made.append(path)
    return made


if __name__ == "__main__":
    for p in build_sounds():
        print(p.relative_to(HERE.parent.parent.parent))
