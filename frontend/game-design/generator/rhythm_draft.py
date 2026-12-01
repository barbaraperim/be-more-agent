"""Automatic DRAFT beatmaps for the owner's own songs (public/personal/music/).

    python game-design/generator/rhythm_draft.py                  (from frontend/)
    python game-design/generator/rhythm_draft.py maybe_this_time  (one song)

Reads the owner's local audio file (never downloads anything) and writes
public/personal/rhythm/<track>/<difficulty>.json — git-ignored, like the songs themselves.

How: the audio is decoded with ffmpeg, an onset curve is computed (spectral flux), the tempo is
estimated from its autocorrelation and the beats are tracked (dynamic programming). Note
candidates are the onsets and the beats; each difficulty keeps the strongest ones at its own
density and minimum spacing. Lanes follow the melody's rough contour (spectral centroid going up
or down). Long, sustained stretches without new onsets become holds.

It is a DRAFT: good enough to play, meant to be refined in the dev beatmap editor
(rhythm-editor.html, docs/rhythm.md). Every file is checked against the same rules as
src/features/games/rhythm/beatmap.ts before it is written.

Only songs listed in DRAFTS are charted. Personal recordings (All Gummed Up Inside) are
never charted.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
PERSONAL = ROOT / "public/personal"

# track id → audio file (relative to public/personal). Must match src/.../rhythm/tracks.ts.
DRAFTS = {
    "maybe_this_time": "music/maybe-this-time.mp3",
    "lover_you_shouldve_come_over": "music/lover-you-shouldve-come-over.mp3",
    "youll_be_back": "music/youll-be-back.mp3",
    "lithium": "music/lithium.mp3",
    "science_fiction_double_feature": "music/science-fiction-double-feature.mp3",
    "ela_e_profissional": "music/ela-e-profissional.mp3",
    "bolhas_makiavelicas": "music/bolhas-makiavelicas.mp3",
    "medo_do_escuro": "music/medo-do-escuro.mp3",
}
NEVER = {"all_gummed_up_inside"}

LANES = ["left", "down", "up", "right"]
# Same rules as beatmap.ts.
MIN_HOLD_MS = 120
MIN_NOTE_GAP_MS = 60
MIN_SAME_LANE_GAP_MS = 110

SR = 22050
HOP = 256
NFFT = 2048
FPS = SR / HOP


@dataclass
class Level:
    id: str
    density: float  # notes per second of music (before holds)
    min_gap_ms: int  # between consecutive notes
    grid: int  # subdivisions of the beat a candidate may sit on (1 beat, 2 eighths, 4 sixteenths)
    hold_beats: float  # silence after a note (in beats) that turns it into a hold
    max_holds: float  # fraction of the notes


LEVELS = [
    Level("tranquilo", 0.55, 520, 1, 1.75, 0.30),
    Level("animado", 1.15, 240, 2, 1.5, 0.22),
    Level("insano", 2.1, 150, 4, 1.25, 0.15),
]


def decode(path: Path) -> np.ndarray:
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg não encontrado")
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
        check=True,
        capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def analyse(y: np.ndarray):
    frames = 1 + (len(y) - NFFT) // HOP
    idx = np.arange(NFFT)[None, :] + HOP * np.arange(frames)[:, None]
    win = np.hanning(NFFT).astype(np.float32)
    spec = np.empty((frames, NFFT // 2 + 1), dtype=np.float32)
    for s in range(0, frames, 2048):  # in chunks: memory
        spec[s : s + 2048] = np.abs(np.fft.rfft(y[idx[s : s + 2048]] * win, axis=1))
    freqs = np.fft.rfftfreq(NFFT, 1 / SR)
    # Log-spaced bands (a rough mel), log magnitude.
    edges = np.geomspace(40, 8000, 49)
    bands = np.stack(
        [spec[:, (freqs >= lo) & (freqs < hi)].sum(axis=1) for lo, hi in zip(edges[:-1], edges[1:])],
        axis=1,
    )
    logb = np.log1p(bands * 10)
    flux = np.maximum(np.diff(logb, axis=0, prepend=logb[:1]), 0).sum(axis=1)
    # Remove the slow trend; keep the attacks.
    trend = np.convolve(flux, np.ones(int(FPS * 0.5)) / int(FPS * 0.5), mode="same")
    onset = np.maximum(flux - trend, 0)
    onset /= onset.max() or 1
    rms = np.sqrt((spec**2).mean(axis=1))
    rms /= rms.max() or 1
    # Melody contour proxy: centroid (in octaves) of the 150–2500 Hz range.
    m = (freqs >= 150) & (freqs <= 2500)
    w = spec[:, m] + 1e-9
    centroid = (w * np.log2(freqs[m])[None, :]).sum(axis=1) / w.sum(axis=1)
    return onset, rms, centroid


def tempo(onset: np.ndarray) -> float:
    """BPM from the onset autocorrelation, biased towards ~90 BPM (log-gaussian)."""
    o = onset - onset.mean()
    ac = np.correlate(o, o, mode="full")[len(o) - 1 :]
    lags = np.arange(len(ac))
    bpm = np.where(lags > 0, 60 * FPS / np.maximum(lags, 1), 0)
    ok = (bpm >= 50) & (bpm <= 180)
    weight = np.exp(-0.5 * (np.log2(np.maximum(bpm, 1) / 90) / 0.9) ** 2)
    score = np.where(ok, ac * weight, -np.inf)
    lag = int(np.argmax(score))
    return 60 * FPS / lag


def track_beats(onset: np.ndarray, bpm: float, tightness: float = 100) -> np.ndarray:
    """Dynamic-programming beat tracker (Ellis 2007). Returns beat frames."""
    period = 60 * FPS / bpm
    n = len(onset)
    score = onset.astype(np.float64).copy()
    back = np.full(n, -1)
    lo, hi = int(round(period / 2)), int(round(period * 2))
    for t in range(hi, n):
        prev = np.arange(t - hi, t - lo + 1)
        cost = -tightness * np.log((t - prev) / period) ** 2
        cand = score[prev] + cost
        k = int(np.argmax(cand))
        score[t] = onset[t] + cand[k]
        back[t] = prev[k]
    # Start from the best end within the last period.
    t = int(np.argmax(score[n - hi :])) + n - hi
    beats = []
    while t >= 0:
        beats.append(t)
        t = back[t]
    return np.array(beats[::-1])


def peaks(onset: np.ndarray, rms: np.ndarray) -> list[int]:
    """Local maxima above an adaptive threshold, in audible stretches."""
    w = int(FPS * 0.05)
    long = int(FPS * 1.0)
    mean = np.convolve(onset, np.ones(long) / long, mode="same")
    sq = np.convolve(onset**2, np.ones(long) / long, mode="same")
    std = np.sqrt(np.maximum(sq - mean**2, 0))
    out = []
    for i in range(w, len(onset) - w):
        v = onset[i]
        if v < 0.04 or rms[i] < 0.03:
            continue
        if v == onset[i - w : i + w + 1].max() and v > mean[i] + 0.8 * std[i]:
            out.append(i)
    return out


def candidates(onset, rms, beats, grid: int):
    """(frame, strength) on the beat grid, snapped to a nearby onset when there is one."""
    pk = np.array(peaks(onset, rms))
    snap = int(FPS * 0.07)
    out = {}
    for b0, b1 in zip(beats[:-1], beats[1:]):
        for k in range(grid):
            f = int(round(b0 + (b1 - b0) * k / grid))
            if rms[f] < 0.03:
                continue
            near = pk[(pk >= f - snap) & (pk <= f + snap)] if len(pk) else []
            if len(near):
                f = int(near[np.argmax(onset[near])])
            s = float(onset[max(0, f - 2) : f + 3].max())
            # Strong positions of the grid weigh more: beats > eighths > sixteenths.
            s *= 1.0 if k == 0 else (0.8 if k * 2 == grid else 0.6)
            s += 0.15 * float(rms[f])
            out[f] = max(out.get(f, 0), s)
    return sorted(out.items())


WINDOW_S = 10


def pick(cands, level: Level, rms: np.ndarray) -> list[int]:
    """Strongest candidates, window by window (so quiet intros get notes too), denser where
    the music is fuller."""
    gap = level.min_gap_ms * FPS / 1000
    win = int(WINDOW_S * FPS)
    loud = float(np.percentile(rms, 90)) or 1
    chosen: list[int] = []
    for start in range(0, len(rms), win):
        seg = rms[start : start + win]
        active = float((seg > 0.03).sum() / FPS)
        energy = min(1.0, float(seg.mean()) / loud)
        target = int(round(level.density * active * (0.6 + 0.5 * energy)))
        local = [c for c in cands if start <= c[0] < start + win]
        taken = 0
        for f, _ in sorted(local, key=lambda c: -c[1]):
            if taken >= target:
                break
            if all(abs(f - c) >= gap for c in chosen):
                chosen.append(f)
                taken += 1
    return sorted(chosen)


def lanes_for(frames: list[int], centroid: np.ndarray) -> list[str]:
    """Contour: going up moves right, going down moves left; level pitch alternates."""
    out: list[str] = []
    lane = 1
    prev_c = None
    step = 1
    for f in frames:
        c = float(np.median(centroid[f : f + int(FPS * 0.15) + 1]))
        if prev_c is not None:
            d = c - prev_c
            if d > 0.08:
                step = 1
            elif d < -0.08:
                step = -1
            else:
                step = -step  # level: rock between neighbours
            if abs(d) > 0.4:
                step *= 2
            lane = lane + step
            if lane > 3:
                lane = 3 - (lane - 3)
            if lane < 0:
                lane = -lane
            lane = min(3, max(0, lane))
        out.append(LANES[lane])
        prev_c = c
    return out


def build(track_id: str, level: Level, onset, rms, centroid, beats, bpm, duration_ms):
    cands = candidates(onset, rms, beats, level.grid)
    frames = pick(cands, level, rms)
    lanes = lanes_for(frames, centroid)
    beat_ms = 60000 / bpm
    notes = []
    holds = 0
    for i, (f, lane) in enumerate(zip(frames, lanes)):
        t = int(round(f / FPS * 1000))
        note = {"timeMs": t, "lane": lane, "type": "tap"}
        nxt = frames[i + 1] / FPS * 1000 if i + 1 < len(frames) else duration_ms - 1500
        room = nxt - t
        if room >= level.hold_beats * beat_ms and holds < level.max_holds * len(frames):
            seg = slice(f, int(nxt / 1000 * FPS))
            sustain = float(rms[seg].mean()) if seg.stop > seg.start else 0
            busy = float(onset[seg].mean()) if seg.stop > seg.start else 1
            if sustain > 0.5 * float(rms[f]) and busy < 0.12:
                dur = int(min(room - max(beat_ms / 2, 200), 4000))
                if dur >= 300:
                    note = {"timeMs": t, "lane": lane, "type": "hold", "durationMs": dur}
                    holds += 1
        notes.append(note)
    notes = fix(notes, duration_ms)
    return {
        "version": 1,
        "trackId": track_id,
        "difficulty": level.id,
        "offsetMs": 0,
        "bpm": round(bpm, 1),
        "notes": notes,
    }


def end(n) -> int:
    return n["timeMs"] + (n.get("durationMs", 0) if n["type"] == "hold" else 0)


def fix(notes, duration_ms):
    """Drops whatever breaks a rule (rare after picking): chords, notes inside holds,
    same-lane repeats too close, anything past the end."""
    out = []
    busy = -10**9
    last_lane: dict[str, int] = {}
    for n in notes:
        if end(n) > duration_ms - 500:
            continue
        if out and n["timeMs"] - out[-1]["timeMs"] < MIN_NOTE_GAP_MS:
            continue
        if n["timeMs"] < busy + MIN_NOTE_GAP_MS:
            continue
        prev = last_lane.get(n["lane"])
        if prev is not None and n["timeMs"] - prev < MIN_SAME_LANE_GAP_MS:
            # Move it to a free neighbour instead of losing it.
            for alt in LANES:
                p = last_lane.get(alt)
                if alt != n["lane"] and (p is None or n["timeMs"] - p >= MIN_SAME_LANE_GAP_MS):
                    n = {**n, "lane": alt}
                    break
            else:
                continue
        out.append(n)
        last_lane[n["lane"]] = end(n)
        if n["type"] == "hold":
            busy = end(n)
    return out


def check(b, duration_ms) -> list[str]:
    """Port of timingIssues (beatmap.ts)."""
    errs = []
    notes = b["notes"]
    busy = -10**9
    last: dict[str, int] = {}
    for i, n in enumerate(notes):
        if i and n["timeMs"] - notes[i - 1]["timeMs"] < MIN_NOTE_GAP_MS:
            errs.append(f"{i}: acorde")
        elif n["timeMs"] < busy + MIN_NOTE_GAP_MS:
            errs.append(f"{i}: dentro de nota longa")
        p = last.get(n["lane"])
        if p is not None and n["timeMs"] - p < MIN_SAME_LANE_GAP_MS:
            errs.append(f"{i}: mesma pista")
        if n["type"] == "hold" and n["durationMs"] < MIN_HOLD_MS:
            errs.append(f"{i}: nota longa curta")
        last[n["lane"]] = end(n)
        if n["type"] == "hold":
            busy = max(busy, end(n))
        if end(n) > duration_ms:
            errs.append(f"{i}: depois do fim")
    return errs


def serialize(b) -> str:
    head = {k: b[k] for k in ("version", "trackId", "difficulty", "offsetMs", "bpm")}
    lines = [json.dumps(n, separators=(",", ":"), ensure_ascii=False) for n in b["notes"]]
    top = json.dumps(head, separators=(",", ":"))[:-1]
    return top + ',"notes":[\n' + ",\n".join("  " + l for l in lines) + "\n]}\n"


def main(ids: list[str]) -> None:
    for track_id in ids or list(DRAFTS):
        if track_id in NEVER or track_id not in DRAFTS:
            sys.exit(f"{track_id}: não é uma música para rascunho automático")
        src = PERSONAL / DRAFTS[track_id]
        if not src.exists():
            print(f"{track_id}: {src} não existe, pulando")
            continue
        y = decode(src)
        duration_ms = int(len(y) / SR * 1000)
        onset, rms, centroid = analyse(y)
        bpm = tempo(onset)
        beats = track_beats(onset, bpm)
        out_dir = PERSONAL / "rhythm" / track_id
        out_dir.mkdir(parents=True, exist_ok=True)
        print(f"{track_id}: {duration_ms / 1000:.1f}s, ~{bpm:.1f} BPM, {len(beats)} batidas")
        for level in LEVELS:
            b = build(track_id, level, onset, rms, centroid, beats, bpm, duration_ms)
            errs = check(b, duration_ms)
            if errs:
                sys.exit(f"{track_id}/{level.id}: {errs[:5]}")
            (out_dir / f"{level.id}.json").write_text(serialize(b))
            holds = sum(1 for n in b["notes"] if n["type"] == "hold")
            print(f"  {level.id}: {len(b['notes'])} notas ({holds} longas)")


if __name__ == "__main__":
    main(sys.argv[1:])
