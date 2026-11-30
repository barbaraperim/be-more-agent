import { noteEnd, sortNotes } from './beatmap';
import {
  JUDGMENTS,
  LANES,
  type RhythmBeatmap,
  type RhythmClass,
  type RhythmDifficulty,
  type RhythmJudgment,
  type RhythmLane,
  type RhythmNote,
} from './types';

/**
 * Judgment and score (pure). Times are song milliseconds from the audio clock, already
 * corrected by the player's calibration (see clock.ts). Rules:
 *
 * - each note is judged once; one press judges at most one note (the earliest in its lane
 *   inside the window); a press with no note near is simply ignored (no penalty);
 * - a lane that is already down does not press again (holding a direction never repeats);
 * - a note nobody pressed is judged "Errou" when its window has passed (`update`);
 * - holds: the head is judged like a tap; keeping it down to the end completes the hold
 *   (a bonus); letting go early only loses the bonus. There is no health, no failing.
 */

export interface JudgmentWindows {
  perfeito: number;
  otimo: number;
  bom: number;
}

/** ± ms around the note. "Tranquilo" is more generous. */
export const WINDOWS: Readonly<Record<RhythmDifficulty, JudgmentWindows>> = {
  tranquilo: { perfeito: 70, otimo: 130, bom: 200 },
  animado: { perfeito: 50, otimo: 100, bom: 160 },
  insano: { perfeito: 50, otimo: 100, bom: 160 },
};

export const POINTS: Readonly<Record<RhythmJudgment, number>> = {
  perfeito: 1000,
  otimo: 700,
  bom: 400,
  errou: 0,
};
/** Accuracy weight of each judgment. */
const WEIGHT: Readonly<Record<RhythmJudgment, number>> = {
  perfeito: 1,
  otimo: 0.7,
  bom: 0.4,
  errou: 0,
};
/** Kept to the end of a hold. */
export const HOLD_BONUS = 300;
/** Letting go this close to the end still completes the hold. */
export const HOLD_RELEASE_GRACE_MS = 120;

export const JUDGMENT_LABELS: Readonly<Record<RhythmJudgment, string>> = {
  perfeito: 'Perfeito!',
  otimo: 'Ótimo!',
  bom: 'Bom',
  errou: 'Errou',
};

export const CLASSES: readonly { id: RhythmClass; min: number; label: string }[] = [
  { id: 'estrela', min: 0.95, label: 'Estrela da pista!' },
  { id: 'que_ritmo', min: 0.85, label: 'Que ritmo!' },
  { id: 'mandou_bem', min: 0.65, label: 'Mandou bem!' },
  { id: 'dancar', min: 0, label: 'O importante é dançar!' },
];
export const CLASS_ORDER: readonly RhythmClass[] = ['dancar', 'mandou_bem', 'que_ritmo', 'estrela'];

export function classFor(accuracy: number): RhythmClass {
  return CLASSES.find((c) => accuracy >= c.min)?.id ?? 'dancar';
}

export function classLabel(id: RhythmClass): string {
  return CLASSES.find((c) => c.id === id)?.label ?? '';
}

export function judgmentFor(deltaMs: number, w: JudgmentWindows): RhythmJudgment | null {
  const d = Math.abs(deltaMs);
  if (d <= w.perfeito) return 'perfeito';
  if (d <= w.otimo) return 'otimo';
  if (d <= w.bom) return 'bom';
  return null;
}

export type JudgeEvent =
  | {
      type: 'judgment';
      note: number;
      lane: RhythmLane;
      judgment: RhythmJudgment;
      deltaMs: number;
      combo: number;
    }
  | { type: 'hold_complete'; note: number; lane: RhythmLane }
  | { type: 'hold_broken'; note: number; lane: RhythmLane };

/** A note as the judge sees it: song time with the chart offset applied. */
export interface TimedNote extends RhythmNote {
  index: number;
  /** timeMs + the chart's offsetMs. */
  at: number;
  /** End (holds), with the offset. */
  end: number;
}

export function timedNotes(b: Pick<RhythmBeatmap, 'notes' | 'offsetMs'>): TimedNote[] {
  return sortNotes(b.notes).map((n, index) => ({
    ...n,
    index,
    at: n.timeMs + b.offsetMs,
    end: noteEnd(n) + b.offsetMs,
  }));
}

export interface JudgeTotals {
  score: number;
  accuracy: number;
  combo: number;
  maxCombo: number;
  counts: Record<RhythmJudgment, number>;
  holds: { completed: number; total: number };
  judged: number;
  total: number;
}

export class RhythmJudge {
  readonly notes: readonly TimedNote[];
  readonly windows: JudgmentWindows;
  private readonly judged: (RhythmJudgment | null)[];
  /** Per lane: note indices in time order, and the first one not judged yet. */
  private readonly byLane = new Map<RhythmLane, number[]>();
  private readonly laneCursor = new Map<RhythmLane, number>();
  private readonly down = new Set<RhythmLane>();
  /** Hold being kept down, by lane → note index. */
  private readonly holding = new Map<RhythmLane, number>();
  private missCursor = 0;
  private events: JudgeEvent[] = [];
  private score = 0;
  private combo = 0;
  private maxCombo = 0;
  private weight = 0;
  private holdsDone = 0;
  private readonly counts: Record<RhythmJudgment, number> = {
    perfeito: 0,
    otimo: 0,
    bom: 0,
    errou: 0,
  };

  constructor(beatmap: Pick<RhythmBeatmap, 'notes' | 'offsetMs'>, difficulty: RhythmDifficulty) {
    this.notes = timedNotes(beatmap);
    this.windows = WINDOWS[difficulty];
    this.judged = this.notes.map(() => null);
    for (const lane of LANES) {
      this.byLane.set(
        lane,
        this.notes.filter((n) => n.lane === lane).map((n) => n.index),
      );
      this.laneCursor.set(lane, 0);
    }
  }

  /** A lane button went down at song time `t`. Returns the judgment, or null if ignored. */
  press(lane: RhythmLane, t: number): RhythmJudgment | null {
    if (this.down.has(lane)) return null; // already down: no repeated taps
    this.down.add(lane);
    const list = this.byLane.get(lane) ?? [];
    let cursor = this.laneCursor.get(lane) ?? 0;
    // Skip notes already judged (e.g. missed by update()).
    while (cursor < list.length && this.judged[list[cursor] ?? -1] !== null) cursor++;
    this.laneCursor.set(lane, cursor);
    // A note whose window has passed (update() will call it a miss) never takes this press:
    // the next one in the lane may be inside its window.
    let pick = cursor;
    while (pick < list.length) {
      const n = this.notes[list[pick] ?? -1];
      if (!n || this.judged[n.index] !== null || t - n.at > this.windows.bom) pick++;
      else break;
    }
    const index = list[pick];
    if (index === undefined) return null;
    const note = this.notes[index];
    if (!note) return null;
    const delta = t - note.at;
    const judgment = judgmentFor(delta, this.windows);
    // Too early (or too late, which update() turns into a miss): the press does nothing.
    if (!judgment) return null;
    this.judge(note, judgment, delta);
    if (note.type === 'hold') this.holding.set(lane, index);
    return judgment;
  }

  /** A lane button went up. Letting go of a hold early loses its bonus. */
  release(lane: RhythmLane, t: number): void {
    this.down.delete(lane);
    const index = this.holding.get(lane);
    if (index === undefined) return;
    this.holding.delete(lane);
    const note = this.notes[index];
    if (!note) return;
    if (t >= note.end - HOLD_RELEASE_GRACE_MS) this.completeHold(note);
    else this.events.push({ type: 'hold_broken', note: index, lane });
  }

  /** Judges what expired by song time `t` (misses) and completes held holds. */
  update(t: number): void {
    while (this.missCursor < this.notes.length) {
      const note = this.notes[this.missCursor];
      if (!note) break;
      if (this.judged[note.index] !== null) {
        this.missCursor++;
        continue;
      }
      if (t - note.at <= this.windows.bom) break;
      this.judge(note, 'errou', t - note.at);
      this.missCursor++;
    }
    for (const [lane, index] of [...this.holding]) {
      const note = this.notes[index];
      if (note && t >= note.end) {
        this.holding.delete(lane);
        this.completeHold(note);
      }
    }
  }

  /** Every note was judged and no hold is still running. */
  get finished(): boolean {
    return this.judged.every((j) => j !== null) && this.holding.size === 0;
  }

  isHolding(index: number): boolean {
    return [...this.holding.values()].includes(index);
  }

  judgmentOf(index: number): RhythmJudgment | null {
    return this.judged[index] ?? null;
  }

  /** Events since the last call (judgments for the HUD, the dancers and the sounds). */
  drain(): JudgeEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  get totals(): JudgeTotals {
    const judged = this.judged.filter((j) => j !== null).length;
    return {
      score: this.score,
      // Over the notes judged so far (all of them once the song is over).
      accuracy: judged ? this.weight / judged : 1,
      combo: this.combo,
      maxCombo: this.maxCombo,
      counts: { ...this.counts },
      holds: {
        completed: this.holdsDone,
        total: this.notes.filter((n) => n.type === 'hold').length,
      },
      judged,
      total: this.notes.length,
    };
  }

  private judge(note: TimedNote, judgment: RhythmJudgment, deltaMs: number): void {
    this.judged[note.index] = judgment;
    this.counts[judgment] += 1;
    this.score += POINTS[judgment];
    this.weight += WEIGHT[judgment];
    if (judgment === 'errou') this.combo = 0;
    else {
      this.combo += 1;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
    }
    this.events.push({
      type: 'judgment',
      note: note.index,
      lane: note.lane,
      judgment,
      deltaMs,
      combo: this.combo,
    });
  }

  private completeHold(note: TimedNote): void {
    this.holdsDone += 1;
    this.score += HOLD_BONUS;
    this.events.push({ type: 'hold_complete', note: note.index, lane: note.lane });
  }
}

/** All judgments, in display order. */
export { JUDGMENTS };
