"""Original songs for the rhythm minigame, and their beatmaps. All composed here, note by note.

    python game-design/generator/rhythm_music.py      (from frontend/)

Writes:
- public/assets/games/audio/rhythm/<track>.ogg        the song (via a temporary .wav + ffmpeg)
- public/assets/games/audio/rhythm/tick.wav, tick-accent.wav   metronome / countdown
- public/assets/games/rhythm/<track>/<difficulty>.json         beatmaps (see src/.../rhythm/beatmap.ts)
- public/assets/games/rhythm/manifest.json            durations and BPMs (checked by the tests)

The beatmaps are derived from the score itself (the melody's onsets, its contour and its long
notes), so every note falls on something you hear. Nothing here is sampled, recorded or
recognisable; no existing song is reproduced. Owner songs get their beatmaps from the dev
beatmap editor instead (docs/rhythm.md).
"""

from __future__ import annotations

import json
import random
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from worldmap_sounds import RATE, Track, bell, noise, note, pluck, square, thump  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
AUDIO_DIR = ROOT / "public/assets/games/audio/rhythm"
MAP_DIR = ROOT / "public/assets/games/rhythm"

LANES = ["left", "down", "up", "right"]
DIFFICULTIES = ["tranquilo", "animado", "insano"]


@dataclass
class Song:
    id: str
    bpm: float
    lead: str  # pluck | bell | square
    drums: str  # 16-step pattern: k kick, s snare, h hat, . rest
    sections: list[tuple[str, list[str], list[str]]]  # (name, melody bars, chord roots per bar)
    seed: str

    @property
    def step(self) -> float:
        return 60 / self.bpm / 4


def bars(text: str) -> list[str]:
    """'E5 . . . | G5 - ...' → one 16-token string per bar."""
    out = []
    for bar in text.split("|"):
        tokens = bar.split()
        assert len(tokens) == 16, (len(tokens), bar)
        out.append(" ".join(tokens))
    return out


SILENT_BAR = " ".join(["."] * 16)


# --- the songs ------------------------------------------------------------------------------

def passinho_de_sala() -> Song:
    a1 = bars("E5 . . . G5 . E5 . D5 . C5 . D5 - - - | E5 . . . C5 . A4 . C5 - - - . . . .")
    a2 = bars("F5 . . . A5 . F5 . E5 . D5 . C5 - - - | D5 . . . B4 . G4 . B4 - - - D5 . . .")
    a3 = bars("E5 . . . G5 . E5 . D5 . C5 . D5 - - - | E5 . G5 . A5 . G5 . E5 - - - . . . .")
    a4 = bars("F5 . E5 . D5 . C5 . D5 . . . G4 . . . | C5 - - - - - - - . . . . . . . .")
    b1 = bars("A4 . C5 . F5 . C5 . A4 . C5 . F5 . G5 . | G5 - - - F5 . E5 . D5 - - - . . . .")
    b2 = bars("G4 . B4 . E5 . B4 . G4 . B4 . E5 . F5 . | E5 - - - D5 . C5 . A4 - - - . . . .")
    b4 = bars("A4 . C5 . F5 . A5 . G5 . F5 . E5 . D5 . | E5 - - - - - - - D5 - - - . . . .")
    end = bars("C5 - - - - - - - - - - - . . . . | " + SILENT_BAR)
    A = a1 + a2 + a3 + a4
    B = b1 + b2 + b1 + b4
    ra = ["C3", "A2", "F2", "G2"] * 2
    rb = ["F2", "G2", "E2", "A2"] * 2
    return Song(
        "passinho_de_sala",
        100,
        "bell",
        "k.h.s.h.k.h.s.hh",
        [
            ("intro", [SILENT_BAR] * 2, ["C3", "G2"]),
            ("a", A, ra),
            ("b", B, rb),
            ("a", A, ra),
            ("outro", end, ["C3", "C3"]),
        ],
        "passinho",
    )


def noite_na_uba() -> Song:
    a1 = bars("A4 . C5 . E5 . . A5 . G5 . E5 . . D5 . | F5 . . D5 . . A4 . D5 - - - . . . .")
    a2 = bars("G4 . B4 . D5 . . G5 . F5 . D5 . . B4 . | C5 - - - E5 . . G5 . . E5 . C5 . . .")
    a4 = bars("F5 . E5 . D5 . . C5 . D5 . E5 . . G5 . | G#4 - - - B4 . . E5 - - - . . . . .")
    b1 = bars("A5 . . F5 . . C5 . A5 . G5 . F5 . . . | G5 . . D5 . . B4 . G5 - - - . . . .")
    b2 = bars("G#5 . . E5 . . B4 . G#5 . F5 . E5 . . . | A5 - - - - - - - E5 . C5 . A4 . . .")
    b4 = bars("F5 . E5 . D5 . C5 . B4 . C5 . D5 . . . | E5 - - - - - - - G#4 . B4 . . . . .")
    end = bars("A4 . C5 . E5 . . A5 - - - - - - - - | " + SILENT_BAR)
    A = a1 + a2 + a1 + a4
    B = b1 + b2 + b1 + b4
    ra = ["A2", "D3", "G2", "C3", "A2", "D3", "F2", "E2"]
    rb = ["F2", "G2", "E2", "A2", "F2", "G2", "D3", "E2"]
    return Song(
        "noite_na_uba",
        104,
        "pluck",
        "k.hsh.k.k.hsh.hs",
        [
            ("intro", [SILENT_BAR] * 2, ["A2", "E2"]),
            ("a", A, ra),
            ("b", B, rb),
            ("a", A, ra),
            ("outro", end, ["A2", "A2"]),
        ],
        "uba",
    )


def forro_do_patio() -> Song:
    a1 = bars("D5 E5 F#5 . A5 . F#5 E5 D5 . B4 . A4 . . . | B4 D5 E5 . F#5 . E5 D5 B4 . A4 . D5 - - -")
    a2 = bars("C#5 D5 E5 . A5 . G5 F#5 E5 . C#5 . A4 . . . | D5 . F#5 . A5 . F#5 . D5 - - - . . . .")
    a4 = bars("E5 F#5 G5 . A5 . B5 A5 G5 . F#5 . E5 . C#5 . | D5 - - - - - - - . . A4 . D5 . . .")
    b1 = bars("F#5 . . . D5 . B4 . F#5 . E5 . D5 . C#5 . | B4 - - - D5 . G5 . F#5 - - - E5 . . .")
    b2 = bars("E5 . . . C#5 . A4 . E5 . F#5 . G5 . A5 . | F#5 - - - - - - - A4 . D5 . F#5 . . .")
    b4 = bars("G5 . F#5 . E5 . D5 . C#5 . D5 . E5 . A4 . | D5 - - - - - - - - - - - . . . .")
    A = a1 + a2 + a1 + a4
    B = b1 + b2 + b1 + b4
    ra = ["D3", "G2", "A2", "D3"] * 2
    rb = ["B2", "G2", "A2", "D3"] * 2
    end = bars("D5 E5 F#5 . A5 . F#5 E5 D5 - - - - - - - | " + SILENT_BAR)
    return Song(
        "forro_do_patio",
        118,
        "square",
        "k.hhs.hhk.hhs.hk",
        [
            ("intro", [SILENT_BAR] * 2, ["D3", "A2"]),
            ("a", A, ra),
            ("b", B, rb),
            ("a", A, ra),
            ("b", B, rb),
            ("outro", end, ["D3", "D3"]),
        ],
        "forro",
    )


SONGS = [passinho_de_sala, noite_na_uba, forro_do_patio]


# --- score → events ---------------------------------------------------------------------------

@dataclass
class Onset:
    step: int  # absolute 16th-note step
    pitch: str
    length: int  # in steps, until the next onset or rest (ties included)
    section: str


def flatten(song: Song) -> tuple[list[str], list[str], list[str]]:
    """Per step: melody token, section name; per bar: chord root."""
    tokens: list[str] = []
    sections: list[str] = []
    roots: list[str] = []
    for name, melody, chord_roots in song.sections:
        for i, bar in enumerate(melody):
            tokens += bar.split()
            sections += [name] * 16
            roots.append(chord_roots[i % len(chord_roots)])
    return tokens, sections, roots


def onsets(tokens: list[str], sections: list[str]) -> list[Onset]:
    out: list[Onset] = []
    for i, t in enumerate(tokens):
        if t in (".", "-"):
            continue
        n = 1
        while i + n < len(tokens) and tokens[i + n] == "-":
            n += 1
        out.append(Onset(i, t, n, sections[i]))
    return out


def semitone(name: str) -> int:
    names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
    return names.index(name[:-1]) + 12 * int(name[-1])


# --- audio -------------------------------------------------------------------------------------

def _drum(rng: random.Random, kind: str) -> list[float]:
    if kind == "k":
        return thump(70, 0.25)
    if kind == "s":
        return noise(0.12, 0.05, rng, 0.2)
    return noise(0.04, 0.012, rng)


def render(song: Song) -> Track:
    rng = random.Random(song.seed)
    tokens, sections, roots = flatten(song)
    step = song.step
    total = len(tokens)
    tr = Track(total * step + 0.8)
    for s in range(total):
        t = s * step
        section = sections[s]
        d = song.drums[s % 16]
        # Intro: kick and hats only; the outro's last bar: silence after the downbeat.
        if section == "intro" and d == "s":
            d = "."
        if section == "outro" and s % 32 >= 16 and s % 16 != 0:
            d = "."
        if d != ".":
            tr.add(t, _drum(rng, d), {"k": 0.6, "s": 0.25, "h": 0.12}[d])
        if s % 16 == 0:  # bass and a soft chord pad on each bar
            root = roots[s // 16]
            if not (section == "outro" and s % 32 >= 16):
                for k, off in enumerate((0, 6, 8, 12)):
                    tr.add(t + off * step, square(note(root), step * 2, 0.1, 0.5), 0.2 if k != 1 else 0.12)
                f = note(root) * 4
                for ratio in (1, 1.26, 1.5):
                    tr.add(t, bell(f * ratio, step * 14, 0.6, ((1, 1.0), (2.0, 0.2))), 0.035)
    for o in onsets(tokens, sections):
        t = o.step * step
        f = note(o.pitch)
        dur = step * max(2, o.length + 1)
        if song.lead == "pluck":
            tr.add(t, pluck(f, dur, rng, 0.994 if o.length < 4 else 0.998), 0.32)
        elif song.lead == "bell":
            tr.add(t, bell(f, dur + step * 2, 0.22 + 0.06 * o.length), 0.3)
        else:
            tr.add(t, square(f, dur, 0.1 + 0.05 * o.length, 0.25, vibrato=0.01), 0.16)
    tr.buf = tr.buf[: int((total * step + 0.6) * RATE)]
    return tr


def tick(freq: float) -> Track:
    tr = Track(0.12)
    tr.add(0, bell(freq, 0.1, 0.03, ((1, 1.0), (2.0, 0.3))), 1.0)
    return tr


# --- beatmaps ----------------------------------------------------------------------------------

HOLD_MIN = {"tranquilo": 8, "animado": 6, "insano": 4}


def choose_lanes(selected: list[Onset]) -> list[str]:
    """Lanes from the melody's contour: big leap up ↑, step up →, step down ←, big leap down ↓."""
    lanes: list[str] = []
    prev: Onset | None = None
    for o in selected:
        if prev is None:
            lane = "down"
        else:
            d = semitone(o.pitch) - semitone(prev.pitch)
            if d > 2:
                lane = "up"
            elif d > 0:
                lane = "right"
            elif d == 0:
                lane = lanes[-1]
            elif d >= -2:
                lane = "left"
            else:
                lane = "down"
        # Never three times in a row in the same lane: move to the neighbour.
        if len(lanes) >= 2 and lanes[-1] == lane and lanes[-2] == lane:
            i = LANES.index(lane)
            lane = LANES[i + 1] if i < 3 else LANES[i - 1]
        lanes.append(lane)
        prev = o
    return lanes


def beatmap(song: Song, difficulty: str) -> dict:
    tokens, sections, _ = flatten(song)
    step_ms = song.step * 1000
    all_onsets = onsets(tokens, sections)
    if difficulty == "tranquilo":
        picked: list[Onset] = []
        for o in all_onsets:
            if o.step % 4 != 0:
                continue
            if picked and o.step - picked[-1].step < 8 and o.length < HOLD_MIN["tranquilo"]:
                continue
            picked.append(o)
    elif difficulty == "animado":
        picked = [o for o in all_onsets if o.step % 2 == 0]
    else:
        picked = list(all_onsets)
    lanes = choose_lanes(picked)
    notes = []
    busy_until = -1  # last step covered by a hold
    for o, lane in zip(picked, lanes):
        # Length until the next PICKED note (a hold must end before it).
        nxt = next((p.step for p in picked if p.step > o.step), len(tokens))
        n = {"timeMs": round(o.step * step_ms), "lane": lane, "type": "tap"}
        if o.length >= HOLD_MIN[difficulty]:
            steps = min(o.length, nxt - o.step) - 1
            n = {**n, "type": "hold", "durationMs": round(steps * step_ms)}
            busy_until = o.step + steps
        notes.append(n)
    if difficulty == "insano":
        # Snare fills where the melody rests (never inside a hold).
        covered = set()
        for o in all_onsets:
            covered.update(range(o.step, o.step + o.length))
        fill_lane = 0
        for s, section in enumerate(sections):
            drum = song.drums[s % 16]
            if section in ("intro",) or s in covered or not (drum == "s" or (drum == "h" and s % 2 == 0)):
                continue
            if s - 1 in covered and s + 1 in covered:
                continue
            if any(abs(round(s * step_ms) - x["timeMs"]) < step_ms * 0.9 for x in notes):
                continue
            if any(x["type"] == "hold" and x["timeMs"] <= s * step_ms <= x["timeMs"] + x["durationMs"] + step_ms for x in notes):
                continue
            notes.append({"timeMs": round(s * step_ms), "lane": ["left", "right"][fill_lane % 2], "type": "tap"})
            fill_lane += 1
        notes.sort(key=lambda x: x["timeMs"])
    del busy_until
    return {"version": 1, "trackId": song.id, "difficulty": difficulty, "offsetMs": 0, "bpm": song.bpm, "notes": notes}


def write_beatmap(path: Path, b: dict) -> None:
    head = {k: b[k] for k in ("version", "trackId", "difficulty", "offsetMs", "bpm")}
    lines = ",\n".join("  " + json.dumps(n, ensure_ascii=False, separators=(",", ":")) for n in b["notes"])
    top = json.dumps(head, ensure_ascii=False, separators=(",", ":"))[:-1]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f'{top},"notes":[\n{lines}\n]}}\n', encoding="utf-8")


def to_ogg(wav: Path, ogg: Path) -> None:
    ogg.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-c:a", "libvorbis", "-q:a", "4", str(ogg)],
        check=True,
    )


def main() -> None:
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg is needed to write the .ogg files")
    manifest = {}
    with tempfile.TemporaryDirectory() as tmp:
        for make in SONGS:
            song = make()
            tr = render(song)
            wav = Path(tmp) / f"{song.id}.wav"
            tr.write(wav, peak=0.7)
            to_ogg(wav, AUDIO_DIR / f"{song.id}.ogg")
            duration = round(len(tr.buf) / RATE * 1000)
            tokens, sections, _ = flatten(song)
            b_start = sections.index("b") if "b" in sections else 0
            manifest[song.id] = {
                "durationMs": duration,
                "bpm": song.bpm,
                "previewStartMs": round(b_start * song.step * 1000),
            }
            for difficulty in DIFFICULTIES:
                b = beatmap(song, difficulty)
                write_beatmap(MAP_DIR / song.id / f"{difficulty}.json", b)
                print(f"{song.id} {difficulty}: {len(b['notes'])} notes")
            print(f"{song.id}: {duration} ms")
    tick(1400).write(AUDIO_DIR / "tick.wav", peak=0.5)
    tick(2100).write(AUDIO_DIR / "tick-accent.wav", peak=0.6)
    (MAP_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
