#!/usr/bin/env python3
"""The music and the sound effects of the Câmara do Vazio, the final encounter (docs/lich.md).

Original, synthesised from scratch with the same small tools as the other sounds
(worldmap_sounds.py): no samples, no existing melodies. Writes `public/assets/games/audio/lich/`:

- battle.wav     Phases I and IV: a tense loop in E minor (pulse bass, drums, a dark arpeggio)
- memories.wav   Phase II: a slow, melancholic music box over a soft pad (loops)
- network.wav    Phase III: warm, rising chords and bells as the network wakes up (loops)
- swing.wav      the sword cutting the air
- hit.wav        the sword landing on the Lich
- deflect.wav    the sword glancing off his green halo
- hurt.wav       Luís is hit
- dodge.wav      the dash
- window.wav     "Agora!": his guard is down
- restore.wav    a memory comes back
- strike.wav     the last strike: a big, bright chord that rings out
- anomaly.wav    the Anomalias Cartográficas' signature (docs/lich.md §7): a soft digital
                 skip, two tiny falling blips with a gap between them. Quiet on purpose: the
                 early chapters play it very low, the chamber plays it in full.

    python3 frontend/game-design/generator/lich_sounds.py

Replace any file with one of your own (same name) and the game picks it up.
"""

from __future__ import annotations

import math
import random
import struct
import sys
import wave
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from worldmap_sounds import RATE, Track, bell, chirp, noise, note, square, thump  # noqa: E402

OUT = HERE.parent.parent / "public" / "assets" / "games" / "audio" / "lich"


# --- small instruments ----------------------------------------------------------------------


def pad(freq: float, seconds: float, attack: float = 0.4, release: float = 0.6, detune: float = 0.004) -> list[float]:
    """A soft sustained chord voice: two detuned sines and a quiet octave, slow in and out."""
    n = int(seconds * RATE)
    a, r = max(1, int(attack * RATE)), max(1, int(release * RATE))
    out = []
    for i in range(n):
        t = i / RATE
        e = min(1.0, i / a) * min(1.0, (n - i) / r)
        v = (
            math.sin(2 * math.pi * freq * (1 - detune) * t)
            + math.sin(2 * math.pi * freq * (1 + detune) * t)
            + 0.25 * math.sin(2 * math.pi * freq * 2 * t)
        )
        out.append(e * v / 2.25)
    return out


def music_box(freq: float, seconds: float = 1.6) -> list[float]:
    """A tine: a bright bell with a slightly inharmonic overtone."""
    return bell(freq, seconds, 0.55, ((1, 1.0), (3.0, 0.18), (5.4, 0.05)))


def hat(rng: random.Random) -> list[float]:
    return noise(0.04, 0.012, rng, 0.0)


def snare(rng: random.Random) -> list[float]:
    s = noise(0.18, 0.06, rng, 0.2)
    body = thump(190, 0.12)
    return [a + 0.4 * (body[i] if i < len(body) else 0.0) for i, a in enumerate(s)]


def wrap(tr: Track, seconds: float) -> Track:
    """A seamless loop: what rings past the end comes back at the start."""
    n = int(seconds * RATE)
    out = Track(seconds)
    for i, v in enumerate(tr.buf):
        out.buf[i % n] += v
    return out


# --- the music --------------------------------------------------------------------------------


def battle() -> Track:
    """Phases I and IV: 8 bars at 132 bpm in E minor (i, VI, iv, V; then i, VI, III, V). A
    pulsing low bass in eighths, kick and snare, quiet hats, a dark sixteenth arpeggio and a
    slow, menacing line in half notes."""
    bpm = 132
    beat = 60 / bpm
    bars = 8
    length = bars * 4 * beat
    tr = Track(length + 2.0)
    rng = random.Random("lich_battle")
    chords = [
        ("E2", ["E4", "G4", "B4"]),
        ("C2", ["E4", "G4", "C5"]),
        ("A1", ["E4", "A4", "C5"]),
        ("B1", ["D#4", "F#4", "B4"]),
        ("E2", ["E4", "G4", "B4"]),
        ("C2", ["E4", "G4", "C5"]),
        ("G1", ["D4", "G4", "B4"]),
        ("B1", ["D#4", "F#4", "A4"]),
    ]
    line = ["B4 . G4 .", "C5 . B4 G4", "A4 . E4 .", "F#4 . D#4 .",
            "B4 . E5 .", "D5 C5 B4 .", "D5 . B4 G4", "F#4 . . ."]
    for bar, ((bass, chord), notes) in enumerate(zip(chords, line)):
        t0 = bar * 4 * beat
        for k in range(8):  # the pulse
            tr.add(t0 + k * beat / 2, square(note(bass), beat * 0.45, 0.12, 0.25), 0.16)
        for k in (0, 2):
            tr.add(t0 + k * beat, thump(55, 0.3), 0.55)
        for k in (1, 3):
            tr.add(t0 + k * beat, snare(rng), 0.22)
        for k in range(8):
            tr.add(t0 + k * beat / 2 + beat / 4, hat(rng), 0.06)
        arp = chord + [chord[1]]
        for k in range(16):  # the arpeggio
            f = note(arp[k % 4]) * (2 if k % 8 >= 4 else 1)
            tr.add(t0 + k * beat / 4, square(f, beat * 0.22, 0.05, 0.125), 0.035)
        for f in chord[:2]:  # a dark organ underneath
            tr.add(t0, pad(note(f) / 2, 4 * beat, 0.05, 0.1, 0.006), 0.05)
        for k, name in enumerate(notes.split()):
            if name != ".":
                tr.add(t0 + k * beat, square(note(name), beat * 1.8, 0.7, 0.5, vibrato=0.004), 0.06)
    return wrap(tr, length)


def memories() -> Track:
    """Phase II: 8 bars at 66 bpm in A minor (i, VI, III, VII; i, VI, iv, V). A music box plays
    slow broken chords over a soft pad, with a few long notes on top."""
    bpm = 66
    beat = 60 / bpm
    bars = 8
    length = bars * 4 * beat
    tr = Track(length + 3.0)
    chords = [
        ["A3", "C4", "E4"], ["F3", "A3", "C4"], ["C4", "E4", "G4"], ["G3", "B3", "D4"],
        ["A3", "C4", "E4"], ["F3", "A3", "C4"], ["D4", "F4", "A4"], ["E3", "G#3", "B3"],
    ]
    top = ["E5 . . .", "C5 . A4 .", "G5 . E5 .", "D5 . . .",
           "E5 . C5 .", "A5 . . .", "F5 . D5 .", "G#4 . B4 ."]
    for bar, (chord, line) in enumerate(zip(chords, top)):
        t0 = bar * 4 * beat
        for f in chord:
            tr.add(t0, pad(note(f), 4 * beat, 0.8, 1.2), 0.05)
        pattern = [chord[0], chord[1], chord[2], chord[1]]
        for k in range(8):  # broken chord, an octave up
            tr.add(t0 + k * beat / 2, music_box(note(pattern[k % 4]) * 2, 1.6), 0.12)
        for k, name in enumerate(line.split()):
            if name != ".":
                tr.add(t0 + k * beat, music_box(note(name) * 2, 2.4), 0.16)
    tr.echo(beat * 0.75, 0.25, 2)
    return wrap(tr, length)


def network() -> Track:
    """Phase III: 8 bars at 84 bpm in D major (I, V, vi, IV; I, V, IV, V). Warm pads, a plucked
    arpeggio that climbs through each bar and bells answering it: things reconnecting."""
    bpm = 84
    beat = 60 / bpm
    bars = 8
    length = bars * 4 * beat
    tr = Track(length + 3.0)
    rng = random.Random("lich_network")
    chords = [
        ("D3", ["D4", "F#4", "A4"]), ("A2", ["C#4", "E4", "A4"]),
        ("B2", ["D4", "F#4", "B4"]), ("G2", ["D4", "G4", "B4"]),
        ("D3", ["D4", "F#4", "A4"]), ("A2", ["C#4", "E4", "A4"]),
        ("G2", ["D4", "G4", "B4"]), ("A2", ["C#4", "E4", "A4"]),
    ]
    for bar, (bass, chord) in enumerate(chords):
        t0 = bar * 4 * beat
        tr.add(t0, pad(note(bass), 4 * beat, 0.3, 0.8), 0.12)
        for f in chord:
            tr.add(t0, pad(note(f), 4 * beat, 0.6, 1.0), 0.045)
        climb = chord + [n[:-1] + str(int(n[-1]) + 1) for n in chord]
        for k in range(6):  # the climbing arpeggio
            tr.add(t0 + k * beat * 2 / 3, bell(note(climb[k]), 1.2, 0.35, ((1, 1.0), (2, 0.2))), 0.09)
        answer = chord[2][:-1] + str(int(chord[2][-1]) + 1)
        tr.add(t0 + 3 * beat, music_box(note(answer) * 2, 2.0), 0.08)
        if bar % 2 == 1:
            tr.add(t0, noise(0.5, 0.3, rng, 0.97), 0.03)  # a soft swell of air
    tr.echo(beat / 2, 0.2, 2)
    return wrap(tr, length)


# --- the effects ----------------------------------------------------------------------------


def swing() -> Track:
    """A short whoosh: filtered noise that rises and falls, a faint falling tone in it."""
    tr = Track(0.25)
    rng = random.Random("swing")
    w = noise(0.22, 1.0, rng, 0.75)
    for i in range(len(w)):
        w[i] *= math.sin(math.pi * i / len(w)) ** 2
    tr.add(0.0, w, 0.9)
    tr.add(0.0, chirp(900, 500, 0.18), 0.08)
    return tr


def hit() -> Track:
    """The blade lands: a dull impact and a bright, magical crack."""
    tr = Track(0.6)
    rng = random.Random("hit")
    tr.add(0.0, thump(120, 0.3), 0.8)
    tr.add(0.0, noise(0.12, 0.04, rng, 0.3), 0.45)
    tr.add(0.01, bell(note("E6"), 0.45, 0.12, ((1, 1.0), (2.76, 0.4), (5.4, 0.15))), 0.3)
    return tr


def deflect() -> Track:
    """Glancing off the halo: a glassy, inharmonic clang that wobbles away."""
    tr = Track(0.7)
    rng = random.Random("deflect")
    tr.add(0.0, bell(1180, 0.6, 0.18, ((1, 1.0), (2.76, 0.55), (5.4, 0.3), (8.9, 0.1))), 0.5)
    tr.add(0.0, bell(1240, 0.6, 0.16, ((1, 0.6), (2.76, 0.3))), 0.3)
    tr.add(0.0, noise(0.05, 0.015, rng, 0.1), 0.3)
    return tr


def hurt() -> Track:
    """Luís is hit: a soft thud and a short falling tone."""
    tr = Track(0.45)
    tr.add(0.0, thump(80, 0.25), 0.7)
    tr.add(0.02, square(note("E4"), 0.3, 0.15, 0.25, bend=-1.6), 0.18)
    return tr


def dodge() -> Track:
    """The dash: a quick airy swoosh upwards."""
    tr = Track(0.3)
    rng = random.Random("dodge")
    w = noise(0.2, 1.0, rng, 0.5)
    for i in range(len(w)):
        x = i / len(w)
        w[i] *= x * (1 - x) * 4
    tr.add(0.0, w, 0.6)
    tr.add(0.0, chirp(500, 1100, 0.2), 0.1)
    return tr


def window() -> Track:
    """"Agora!": two bright notes going up, clear over the battle."""
    tr = Track(0.9)
    tr.add(0.0, bell(note("B5"), 0.5, 0.18), 0.5)
    tr.add(0.12, bell(note("E6"), 0.7, 0.28), 0.6)
    return tr


def restore() -> Track:
    """A memory comes back: a quick sparkling arpeggio and a soft chord under it."""
    tr = Track(1.6)
    for k, name in enumerate(("A5", "C#6", "E6", "A6")):
        tr.add(k * 0.07, music_box(note(name), 1.2), 0.35 - k * 0.04)
    for name in ("A3", "E4", "C#5"):
        tr.add(0.0, pad(note(name), 1.4, 0.05, 0.8), 0.12)
    return tr


def strike() -> Track:
    """The last strike: an impact, then a big E major chord (the battle's E minor, resolved)
    that swells and rings out with bells."""
    tr = Track(3.6)
    rng = random.Random("strike")
    tr.add(0.0, thump(60, 0.5), 1.0)
    tr.add(0.0, noise(0.9, 0.3, rng, 0.4), 0.4)
    for name in ("E3", "B3", "E4", "G#4", "B4"):
        tr.add(0.05, pad(note(name), 3.2, 0.25, 2.2), 0.14)
    for k, name in enumerate(("E5", "G#5", "B5", "E6")):
        tr.add(0.3 + k * 0.12, bell(note(name), 2.4, 0.9), 0.22)
    return tr


def anomaly() -> Track:
    """Something between two things is missing for an instant: a blip, a hole of silence, a
    lower blip, and a breath of static. Short and soft, never a scare."""
    tr = Track(0.45)
    rng = random.Random("anomaly")
    tr.add(0.0, square(note("E6"), 0.05, 0.03, 0.25), 0.22)
    tr.add(0.13, square(note("B5"), 0.06, 0.04, 0.25, bend=-0.4), 0.2)
    tr.add(0.13, noise(0.12, 0.05, rng, 0.6), 0.08)
    tr.add(0.24, bell(note("E5"), 0.2, 0.1, ((1, 1.0), (2.76, 0.3))), 0.08)
    return tr


SOUNDS = {
    "battle.wav": (battle, 0.6),
    "memories.wav": (memories, 0.55),
    "network.wav": (network, 0.55),
    "swing.wav": (swing, 0.6),
    "hit.wav": (hit, 0.75),
    "deflect.wav": (deflect, 0.6),
    "hurt.wav": (hurt, 0.7),
    "dodge.wav": (dodge, 0.55),
    "window.wav": (window, 0.65),
    "restore.wav": (restore, 0.6),
    "strike.wav": (strike, 0.8),
    "anomaly.wav": (anomaly, 0.5),
}


LOOPS = {"battle.wav", "memories.wav", "network.wav"}


def write_loop(tr: Track, path: Path, peak: float) -> None:
    """Like Track.write, without the fade at the end (it would click at every loop)."""
    scale = peak / max(1e-6, max(abs(v) for v in tr.buf))
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, v * scale)) * 32767)) for v in tr.buf))


def build(out: Path = OUT) -> list[Path]:
    written = []
    for name, (make, peak) in SOUNDS.items():
        path = out / name
        if name in LOOPS:
            write_loop(make(), path, peak)
        else:
            make().write(path, peak=peak)
        written.append(path)
    return written


if __name__ == "__main__":
    for p in build():
        print(p.relative_to(HERE.parent.parent), f"{p.stat().st_size // 1024} KB")
