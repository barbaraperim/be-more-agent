import {
  DIFFICULTIES,
  LANES,
  type RhythmBeatmap,
  type RhythmDifficulty,
  type RhythmLane,
  type RhythmNote,
} from './types';

/**
 * Beatmap files: parsing and validation (pure). The game, the tests and the dev editor share
 * these rules, so a chart that validates here plays fairly:
 *
 * - every note has a finite time >= 0, a known lane and type; holds have a duration;
 * - no note (or hold end) after the end of the song;
 * - one note at a time: no chords, and nothing starts while a hold is being held;
 * - notes in the same lane are far enough apart to be told apart (MIN_SAME_LANE_GAP_MS).
 */

export const BEATMAP_VERSION = 1;
/** Shortest hold worth holding. */
export const MIN_HOLD_MS = 120;
/** Two notes closer than this would be one press (an impossible chord). */
export const MIN_NOTE_GAP_MS = 60;
/** Same lane: release and press again. */
export const MIN_SAME_LANE_GAP_MS = 110;

export interface BeatmapIssue {
  /** Index in the (sorted) note list, or -1 for the file itself. */
  note: number;
  message: string;
}

export interface BeatmapCheck {
  beatmap: RhythmBeatmap | null;
  errors: BeatmapIssue[];
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** End of a note (holds: their release time). */
export function noteEnd(n: RhythmNote): number {
  return n.timeMs + (n.type === 'hold' ? (n.durationMs ?? 0) : 0);
}

/** Sorted copy (by time, then lane order) — the order the judge expects. */
export function sortNotes(notes: readonly RhythmNote[]): RhythmNote[] {
  return [...notes].sort(
    (a, b) => a.timeMs - b.timeMs || LANES.indexOf(a.lane) - LANES.indexOf(b.lane),
  );
}

/**
 * Parses and validates a beatmap. `durationMs`: the song's length (notes after it are errors).
 * Returns the normalised beatmap (sorted, rounded times) only when there is no error.
 */
export function checkBeatmap(
  raw: unknown,
  expected: { trackId?: string; difficulty?: RhythmDifficulty; durationMs?: number } = {},
): BeatmapCheck {
  const errors: BeatmapIssue[] = [];
  const fail = (message: string): BeatmapCheck => ({
    beatmap: null,
    errors: [{ note: -1, message }],
  });
  if (!isObj(raw)) return fail('o arquivo não é um objeto JSON');
  if (raw.version !== BEATMAP_VERSION) return fail(`versão ${String(raw.version)} desconhecida`);
  const trackId = typeof raw.trackId === 'string' ? raw.trackId : '';
  if (!/^[a-z0-9_]{1,64}$/.test(trackId)) errors.push({ note: -1, message: 'trackId inválido' });
  if (expected.trackId && trackId !== expected.trackId)
    errors.push({ note: -1, message: `trackId "${trackId}" ≠ "${expected.trackId}"` });
  const difficulty = raw.difficulty as RhythmDifficulty;
  if (!DIFFICULTIES.includes(difficulty))
    errors.push({ note: -1, message: 'dificuldade inválida' });
  if (expected.difficulty && difficulty !== expected.difficulty)
    errors.push({ note: -1, message: `dificuldade "${difficulty}" ≠ "${expected.difficulty}"` });
  const offsetMs = raw.offsetMs === undefined ? 0 : raw.offsetMs;
  if (!finite(offsetMs)) errors.push({ note: -1, message: 'offsetMs inválido' });
  if (raw.bpm !== undefined && (!finite(raw.bpm) || raw.bpm <= 0))
    errors.push({ note: -1, message: 'bpm inválido' });
  if (!Array.isArray(raw.notes))
    return { beatmap: null, errors: [...errors, { note: -1, message: 'sem lista de notas' }] };

  const notes: RhythmNote[] = [];
  raw.notes.forEach((n: unknown, i) => {
    if (!isObj(n)) {
      errors.push({ note: i, message: 'nota não é um objeto' });
      return;
    }
    if (!finite(n.timeMs) || n.timeMs < 0) {
      errors.push({ note: i, message: 'timeMs inválido' });
      return;
    }
    if (!LANES.includes(n.lane as RhythmLane)) {
      errors.push({ note: i, message: `pista "${String(n.lane)}" inválida` });
      return;
    }
    if (n.type !== 'tap' && n.type !== 'hold') {
      errors.push({ note: i, message: `tipo "${String(n.type)}" inválido` });
      return;
    }
    if (n.type === 'hold') {
      if (!finite(n.durationMs) || n.durationMs < MIN_HOLD_MS) {
        errors.push({ note: i, message: `nota longa precisa de durationMs ≥ ${MIN_HOLD_MS}` });
        return;
      }
      notes.push({
        timeMs: Math.round(n.timeMs),
        lane: n.lane as RhythmLane,
        type: 'hold',
        durationMs: Math.round(n.durationMs),
      });
    } else {
      notes.push({ timeMs: Math.round(n.timeMs), lane: n.lane as RhythmLane, type: 'tap' });
    }
  });
  const offset = finite(offsetMs) ? Math.round(offsetMs) : 0;
  const sorted = sortNotes(notes);
  errors.push(...timingIssues(sorted, offset, expected.durationMs));
  if (errors.length > 0) return { beatmap: null, errors };
  return {
    beatmap: {
      version: 1,
      trackId,
      difficulty,
      offsetMs: offset,
      ...(finite(raw.bpm) ? { bpm: raw.bpm } : {}),
      notes: sorted,
    },
    errors,
  };
}

/** Overlaps, chords, notes past the end (the notes must be sorted). */
export function timingIssues(
  notes: readonly RhythmNote[],
  offsetMs = 0,
  durationMs?: number,
): BeatmapIssue[] {
  const issues: BeatmapIssue[] = [];
  let busyUntil = -Infinity; // end of the hold being held
  const lastInLane = new Map<RhythmLane, number>();
  notes.forEach((n, i) => {
    const prev = notes[i - 1];
    if (prev && n.timeMs - prev.timeMs < MIN_NOTE_GAP_MS)
      issues.push({
        note: i,
        message: `acorde impossível com a nota ${i - 1} (${n.timeMs - prev.timeMs} ms)`,
      });
    else if (n.timeMs < busyUntil + MIN_NOTE_GAP_MS)
      issues.push({ note: i, message: 'começa enquanto uma nota longa ainda está pressionada' });
    const sameLane = lastInLane.get(n.lane);
    if (
      sameLane !== undefined &&
      n.timeMs - sameLane < MIN_SAME_LANE_GAP_MS &&
      !(prev && n.timeMs - prev.timeMs < MIN_NOTE_GAP_MS)
    )
      issues.push({ note: i, message: `muito perto da nota anterior na mesma pista` });
    lastInLane.set(n.lane, noteEnd(n));
    busyUntil = Math.max(busyUntil, n.type === 'hold' ? noteEnd(n) : -Infinity);
    if (durationMs !== undefined && noteEnd(n) + offsetMs > durationMs)
      issues.push({ note: i, message: 'depois do fim da música' });
  });
  return issues;
}

/** Serialises a beatmap the way the files are written (stable key order, one note per line). */
export function serializeBeatmap(b: RhythmBeatmap): string {
  const head = {
    version: b.version,
    trackId: b.trackId,
    difficulty: b.difficulty,
    offsetMs: b.offsetMs,
    ...(b.bpm !== undefined ? { bpm: b.bpm } : {}),
  };
  const lines = sortNotes(b.notes).map((n) =>
    JSON.stringify(
      n.type === 'hold'
        ? { timeMs: n.timeMs, lane: n.lane, type: n.type, durationMs: n.durationMs }
        : { timeMs: n.timeMs, lane: n.lane, type: n.type },
    ),
  );
  const top = JSON.stringify(head).slice(0, -1);
  return `${top},"notes":[\n${lines.map((l) => `  ${l}`).join(',\n')}\n]}\n`;
}
