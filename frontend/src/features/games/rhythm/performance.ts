import { checkBeatmap, noteEnd } from './beatmap';
import type { ClockState } from './clock';
import { beatAt, isComboMilestone, type DanceHook } from './dance';
import { RhythmJudge, classFor, type JudgeEvent } from './judge';
import { newRhythmSessionId } from './progress';
import type {
  RhythmBeatmap,
  RhythmDifficulty,
  RhythmLane,
  RhythmResult,
  RhythmSession,
  RhythmTrackDefinition,
  RhythmVenueId,
} from './types';

/**
 * One performance of one song (pure: the clock is injected). It owns the judge and the
 * session's state machine; the scene only draws it and forwards the buttons.
 *
 *   ready → countdown → playing ⇄ paused → finished      (cancel() from anywhere: cancelled)
 *
 * Input times are the clock's song time minus the player's calibration. Nothing here is saved:
 * the scene commits `result()` once, after `finished`.
 */

export interface PerformanceClock {
  readonly state: ClockState;
  readonly durationMs: number;
  start(leadInMs?: number): void;
  pause(): void;
  resume(leadInMs?: number): void;
  stop(): void;
  now(): number;
}

export type PerformanceState =
  'ready' | 'countdown' | 'playing' | 'paused' | 'finished' | 'cancelled';

export const COUNTDOWN_MS = 2400;
export const RESUME_LEAD_MS = 1500;
/** After the last note, the song may go on: the performance ends this long after it. */
export const TAIL_MS = 1500;

export interface PerformanceOptions {
  track: RhythmTrackDefinition;
  beatmap: RhythmBeatmap;
  difficulty: RhythmDifficulty;
  venueId: RhythmVenueId;
  clock: PerformanceClock;
  /** Player calibration (settings), ms. */
  inputOffsetMs: number;
  withBabi: boolean;
  challengeId: string | null;
  sessionId?: string;
  now?: () => number;
}

export class RhythmPerformance {
  private judge: RhythmJudge;
  private stateValue: PerformanceState = 'ready';
  private session: RhythmSession;
  private lastBeat = -1;
  private hooks: DanceHook[] = [];
  private judgeEvents: JudgeEvent[] = [];
  private readonly endAt: number;

  constructor(private readonly o: PerformanceOptions) {
    this.judge = new RhythmJudge(o.beatmap, o.difficulty);
    this.session = this.newSession(o.sessionId);
    const last = o.beatmap.notes.reduce((m, n) => Math.max(m, noteEnd(n)), 0) + o.beatmap.offsetMs;
    this.endAt = Math.min(o.clock.durationMs || Infinity, last + TAIL_MS);
  }

  get state(): PerformanceState {
    return this.stateValue;
  }

  get id(): string {
    return this.session.id;
  }

  get info(): Readonly<RhythmSession> {
    return this.session;
  }

  get notes() {
    return this.judge.notes;
  }

  get totals() {
    return this.judge.totals;
  }

  /** Song time (ms) for drawing. */
  get songTime(): number {
    return this.o.clock.now();
  }

  /** Song time the judge uses (calibrated). */
  get judgeTime(): number {
    return this.o.clock.now() - this.o.inputOffsetMs;
  }

  get endTime(): number {
    return this.endAt;
  }

  /** 0..1 through the song. */
  get progress(): number {
    return Math.max(0, Math.min(1, this.songTime / this.endAt));
  }

  judgmentOf(index: number) {
    return this.judge.judgmentOf(index);
  }

  isHolding(index: number): boolean {
    return this.judge.isHolding(index);
  }

  start(): void {
    if (this.stateValue !== 'ready') return;
    this.o.clock.start(COUNTDOWN_MS);
    this.stateValue = 'countdown';
    this.hooks.push({ type: 'start' });
  }

  pause(): void {
    if (this.stateValue !== 'playing' && this.stateValue !== 'countdown') return;
    this.o.clock.pause();
    this.stateValue = 'paused';
  }

  resume(): void {
    if (this.stateValue !== 'paused') return;
    this.o.clock.resume(RESUME_LEAD_MS);
    this.stateValue = this.o.clock.now() < 0 ? 'countdown' : 'playing';
  }

  /** Starts over: a fresh judge and a NEW session id (the old one is never committed). */
  restart(): void {
    this.o.clock.stop();
    this.judge = new RhythmJudge(this.o.beatmap, this.o.difficulty);
    this.session = this.newSession();
    this.lastBeat = -1;
    this.hooks = [];
    this.judgeEvents = [];
    this.stateValue = 'ready';
    this.start();
  }

  cancel(): void {
    if (this.stateValue === 'finished') return;
    this.o.clock.stop();
    this.stateValue = 'cancelled';
  }

  press(lane: RhythmLane): void {
    if (this.stateValue !== 'playing' && this.stateValue !== 'countdown') return;
    this.judge.press(lane, this.judgeTime);
    this.collect();
  }

  release(lane: RhythmLane): void {
    // Always forwarded (a hold may end while paused-then-resumed); harmless otherwise.
    if (this.stateValue === 'cancelled' || this.stateValue === 'finished') return;
    this.judge.release(lane, this.judgeTime);
    this.collect();
  }

  /** Once per frame. Judges what expired, emits beat hooks, detects the end. */
  tick(): void {
    if (this.stateValue !== 'playing' && this.stateValue !== 'countdown') return;
    const t = this.songTime;
    if (this.stateValue === 'countdown' && t >= 0) this.stateValue = 'playing';
    this.judge.update(this.judgeTime);
    this.collect();
    const bpm = this.o.track.bpm ?? this.o.beatmap.bpm;
    if (bpm && t >= 0) {
      const beat = beatAt(t, bpm, this.o.beatmap.offsetMs);
      // One hook per beat crossed (a long frame may cross several: only the last counts).
      if (beat > this.lastBeat) {
        this.lastBeat = beat;
        this.hooks.push({ type: 'beat', beat });
        if (beat % 4 === 0) this.hooks.push({ type: 'phrase', phrase: beat / 4 });
      }
    }
    if (t >= this.endAt || this.o.clock.state === 'ended') {
      this.judge.update(Infinity);
      this.collect();
      this.o.clock.stop();
      this.stateValue = 'finished';
      this.hooks.push({ type: 'complete' });
    }
  }

  /** Judge events since the last call (HUD, sounds). */
  drainJudgments(): JudgeEvent[] {
    const out = this.judgeEvents;
    this.judgeEvents = [];
    return out;
  }

  /** Dance hooks since the last call. */
  drainHooks(): DanceHook[] {
    const out = this.hooks;
    this.hooks = [];
    return out;
  }

  result(): RhythmResult {
    const t = this.judge.totals;
    return {
      sessionId: this.session.id,
      trackId: this.o.track.id,
      difficulty: this.o.difficulty,
      venueId: this.o.venueId,
      score: t.score,
      accuracy: t.accuracy,
      maxCombo: t.maxCombo,
      counts: t.counts,
      holds: t.holds,
      notes: t.total,
      className: classFor(t.accuracy),
      completed: this.stateValue === 'finished',
      withBabi: this.o.withBabi,
      challengeId: this.o.challengeId,
    };
  }

  private collect(): void {
    for (const e of this.judge.drain()) {
      this.judgeEvents.push(e);
      if (e.type !== 'judgment') continue;
      if (e.judgment === 'errou') this.hooks.push({ type: 'miss' });
      else {
        this.hooks.push({ type: 'hit', lane: e.lane, judgment: e.judgment });
        if (isComboMilestone(e.combo)) this.hooks.push({ type: 'combo', combo: e.combo });
      }
    }
  }

  private newSession(id?: string): RhythmSession {
    return {
      id: id ?? newRhythmSessionId(),
      trackId: this.o.track.id,
      difficulty: this.o.difficulty,
      venueId: this.o.venueId,
      withBabi: this.o.withBabi,
      challengeId: this.o.challengeId,
      startedAt: (this.o.now ?? Date.now)(),
    };
  }
}

// --- loading ---------------------------------------------------------------------------------

export type PreparedTrack =
  | { ok: true; beatmap: RhythmBeatmap; durationMs: number }
  | { ok: false; reason: 'audio' | 'beatmap'; details: string[] };

/**
 * Checks what was loaded for a track before playing: the decoded audio's duration (0 or
 * missing = no audio) and the beatmap JSON. Never throws; the scene shows a message instead.
 */
export function prepareTrack(
  track: RhythmTrackDefinition,
  difficulty: RhythmDifficulty,
  loaded: { audioDurationMs: number | null; beatmapJson: unknown },
): PreparedTrack {
  const durationMs = loaded.audioDurationMs ?? 0;
  if (!(durationMs > 0))
    return { ok: false, reason: 'audio', details: ['áudio ausente ou inválido'] };
  if (loaded.beatmapJson === undefined || loaded.beatmapJson === null)
    return { ok: false, reason: 'beatmap', details: ['mapa de notas ausente'] };
  const check = checkBeatmap(loaded.beatmapJson, { trackId: track.id, difficulty, durationMs });
  if (!check.beatmap)
    return {
      ok: false,
      reason: 'beatmap',
      details: check.errors.map((e) => (e.note >= 0 ? `nota ${e.note}: ` : '') + e.message),
    };
  if (check.beatmap.notes.length === 0)
    return { ok: false, reason: 'beatmap', details: ['sem notas'] };
  return { ok: true, beatmap: check.beatmap, durationMs };
}
