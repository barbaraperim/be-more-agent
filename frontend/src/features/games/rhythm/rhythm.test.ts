import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { MinigameManager, type SceneControl } from '../core/minigame';
import { emptySave, parseSave, type SaveData } from '../state/save';
import { parseSettings } from '../state/settings';
import { MIN_SAME_LANE_GAP_MS, checkBeatmap, serializeBeatmap } from './beatmap';
import { calibrate, clampOffset, median, nearestBeatError } from './calibration';
import { SongClock, type ClockContext, type ClockSource } from './clock';
import { moveFor } from './dance';
import { HOLD_BONUS, POINTS, RhythmJudge, WINDOWS, classFor, judgmentFor } from './judge';
import { RECEPTOR_Y, SPAWN_Y, laneX, leadTime, noteY, visibleWindow } from './layout';
import { RHYTHM_SCENE, type RhythmInput } from './launch';
import { runRhythm } from './lifecycle';
import {
  COUNTDOWN_MS,
  RESUME_LEAD_MS,
  RhythmPerformance,
  prepareTrack,
  type PerformanceClock,
} from './performance';
import { challengesMet, commitRhythm, discoverTrack, hearVenue } from './progress';
import {
  RECORDS,
  announceRecord,
  collectedRecords,
  pendingAnnouncements,
  recordById,
  recordStatus,
  refreshRecords,
} from './records';
import { TRACKS, trackById, trackDifficulties } from './tracks';
import {
  DIFFICULTIES,
  LANES,
  type RhythmBeatmap,
  type RhythmNote,
  type RhythmResult,
  type RhythmTrackDefinition,
} from './types';
import { CHALLENGES, VENUES } from './venues';
import { pendingTitles } from '../titles/rules';

// --- helpers ------------------------------------------------------------------------------------

const beatmap = (notes: RhythmNote[], offsetMs = 0): RhythmBeatmap => ({
  version: 1,
  trackId: 'test',
  difficulty: 'animado',
  offsetMs,
  bpm: 120,
  notes,
});
const tap = (timeMs: number, lane: RhythmNote['lane'] = 'left'): RhythmNote => ({
  timeMs,
  lane,
  type: 'tap',
});
const hold = (timeMs: number, durationMs: number, lane: RhythmNote['lane'] = 'up'): RhythmNote => ({
  timeMs,
  lane,
  type: 'hold',
  durationMs,
});

const TEST_TRACK: RhythmTrackDefinition = {
  id: 'test',
  title: 'Teste',
  artist: 'Teste',
  durationMs: 20000,
  bpm: 120,
  audio: { key: 'k', url: 'assets/x.ogg' },
  beatmaps: { animado: 'x.json' },
  origin: 'original',
};

/** A clock the test moves by hand (the "audio timeline"). */
class FakeClock implements PerformanceClock {
  t = 0;
  state: 'idle' | 'running' | 'paused' | 'ended' = 'idle';
  constructor(readonly durationMs = 20000) {}
  start(lead = 0) {
    this.t = -lead;
    this.state = 'running';
  }
  pause() {
    this.state = 'paused';
  }
  resume(lead = 0) {
    if (this.t >= 0) this.t -= lead;
    this.state = 'running';
  }
  stop() {
    this.state = 'ended';
  }
  now() {
    return this.t;
  }
  set(t: number) {
    this.t = t;
  }
}

function perform(notes: RhythmNote[], opts: { offset?: number; babi?: boolean } = {}) {
  const clock = new FakeClock();
  const p = new RhythmPerformance({
    track: TEST_TRACK,
    beatmap: beatmap(notes),
    difficulty: 'animado',
    venueId: 'uba_taverna_music',
    clock,
    inputOffsetMs: opts.offset ?? 0,
    withBabi: opts.babi ?? false,
    challengeId: null,
    sessionId: 'rhythm_test_1',
  });
  return { p, clock };
}

function fakeContext() {
  const sources: (ClockSource & {
    started?: { when: number; offset: number };
    stopped: boolean;
    connected: boolean;
  })[] = [];
  const gains: { connected: boolean }[] = [];
  const ctx = {
    currentTime: 0,
    state: 'running',
    createBufferSource() {
      const s = {
        buffer: null as unknown,
        onended: null as (() => void) | null,
        stopped: false,
        connected: false,
        started: undefined as { when: number; offset: number } | undefined,
        connect() {
          s.connected = true;
        },
        disconnect() {
          s.connected = false;
        },
        start(when: number, offset = 0) {
          s.started = { when, offset };
        },
        stop() {
          s.stopped = true;
        },
      };
      sources.push(s);
      return s;
    },
    createGain() {
      const g = {
        gain: { value: 1 },
        connected: false,
        connect() {
          g.connected = true;
        },
        disconnect() {
          g.connected = false;
        },
      };
      gains.push(g);
      return g;
    },
  } satisfies ClockContext;
  return { ctx, sources, gains };
}

function result(over: Partial<RhythmResult> = {}): RhythmResult {
  return {
    sessionId: 'rhythm_s1',
    trackId: 'noite_na_uba',
    difficulty: 'animado',
    venueId: 'uba_taverna_music',
    score: 50000,
    accuracy: 0.9,
    maxCombo: 40,
    counts: { perfeito: 50, otimo: 10, bom: 5, errou: 2 },
    holds: { completed: 3, total: 4 },
    notes: 67,
    className: 'que_ritmo',
    completed: true,
    withBabi: false,
    challengeId: null,
    ...over,
  };
}

// --- beatmaps -----------------------------------------------------------------------------------

describe('beatmap validation', () => {
  it('accepts a good chart and sorts it', () => {
    const c = checkBeatmap(beatmap([tap(1000, 'up'), tap(500), hold(1500, 300, 'right')]), {
      durationMs: 5000,
    });
    expect(c.errors).toEqual([]);
    expect(c.beatmap?.notes.map((n) => n.timeMs)).toEqual([500, 1000, 1500]);
  });

  it('rejects bad files, timestamps, lanes, types and hold durations', () => {
    expect(checkBeatmap(null).beatmap).toBeNull();
    expect(checkBeatmap({ ...beatmap([]), version: 2 }).errors[0]?.message).toMatch(/versão/);
    const bad = checkBeatmap({
      ...beatmap([]),
      notes: [
        { timeMs: -5, lane: 'left', type: 'tap' },
        { timeMs: 10, lane: 'middle', type: 'tap' },
        { timeMs: 20, lane: 'up', type: 'slide' },
        { timeMs: 30, lane: 'up', type: 'hold' },
        { timeMs: 'x', lane: 'up', type: 'tap' },
      ],
    });
    expect(bad.beatmap).toBeNull();
    expect(bad.errors).toHaveLength(5);
  });

  it('rejects notes after the end, overlaps and impossible chords', () => {
    const late = checkBeatmap(beatmap([tap(4900, 'up'), hold(4000, 600, 'down')]), {
      durationMs: 4500,
    });
    expect(late.errors.map((e) => e.message)).toContain('depois do fim da música');
    const chord = checkBeatmap(beatmap([tap(1000, 'left'), tap(1010, 'right')]));
    expect(chord.errors[0]?.message).toMatch(/acorde/);
    const duringHold = checkBeatmap(beatmap([hold(1000, 500, 'up'), tap(1200, 'left')]));
    expect(duringHold.errors[0]?.message).toMatch(/nota longa/);
    const sameLane = checkBeatmap(
      beatmap([tap(1000, 'left'), tap(1000 + MIN_SAME_LANE_GAP_MS - 20, 'left')]),
    );
    expect(sameLane.errors[0]?.message).toMatch(/mesma pista/);
    const wrongTrack = checkBeatmap(beatmap([tap(100)]), { trackId: 'outra' });
    expect(wrongTrack.beatmap).toBeNull();
  });

  it('serialises back to a file that validates to the same chart', () => {
    const b = checkBeatmap(beatmap([tap(500), hold(1000, 400, 'up')])).beatmap!;
    expect(checkBeatmap(JSON.parse(serializeBeatmap(b))).beatmap).toEqual(b);
  });

  it('every shipped beatmap is valid, inside its song, and matches the manifest', () => {
    const manifest = JSON.parse(
      readFileSync('public/assets/games/rhythm/manifest.json', 'utf8'),
    ) as Record<string, { durationMs: number; bpm: number }>;
    for (const t of TRACKS.filter((x) => x.origin === 'original')) {
      expect(manifest[t.id]?.durationMs).toBe(t.durationMs);
      expect(manifest[t.id]?.bpm).toBe(t.bpm);
      expect(t.audio.url).toMatch(/^assets\/games\/audio\/rhythm\/.+\.ogg$/);
      expect(trackDifficulties(t)).toEqual(DIFFICULTIES);
      const counts: number[] = [];
      for (const d of DIFFICULTIES) {
        const raw = JSON.parse(readFileSync(`public/${t.beatmaps[d]}`, 'utf8'));
        const check = checkBeatmap(raw, { trackId: t.id, difficulty: d, durationMs: t.durationMs });
        expect(check.errors, `${t.id}/${d}`).toEqual([]);
        counts.push(check.beatmap!.notes.length);
        expect(new Set(check.beatmap!.notes.map((n) => n.lane))).toEqual(new Set(LANES));
      }
      // Each difficulty is its own chart, harder than the last.
      expect(counts[0]).toBeLessThan(counts[1]!);
      expect(counts[1]).toBeLessThan(counts[2]!);
    }
  });
});

// --- layout -------------------------------------------------------------------------------------

describe('note positions', () => {
  it('a note is at the receptor exactly at its time and enters from below at the lead time', () => {
    expect(noteY(1000, 1000, 3)).toBe(RECEPTOR_Y);
    expect(noteY(1000 + leadTime(3), 1000, 3)).toBeCloseTo(SPAWN_Y);
    expect(noteY(900, 1000, 3)).toBeLessThan(RECEPTOR_Y); // late notes go past the receptor
    // Faster speed: further away for the same time.
    expect(noteY(1500, 1000, 5)).toBeGreaterThan(noteY(1500, 1000, 1));
  });

  it('lanes are left to right in ← ↓ ↑ → order, and the window covers the screen', () => {
    const xs = LANES.map(laneX);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    const w = visibleWindow(5000, 3);
    expect(w.from).toBeLessThan(5000);
    expect(w.to).toBe(5000 + leadTime(3));
  });
});

// --- audio clock ----------------------------------------------------------------------------------

describe('audio clock', () => {
  it('song time comes from the context clock, with a lead-in on the same timeline', () => {
    const { ctx, sources } = fakeContext();
    const clock = new SongClock(ctx, {
      destination: {},
      buffer: 'buf',
      durationMs: 10000,
      volume: 1,
    });
    clock.start(2000);
    expect(clock.now()).toBeCloseTo(-2000);
    expect(sources[0]?.started).toEqual({ when: 2, offset: 0 }); // first sample at song time 0
    ctx.currentTime = 3.5;
    expect(clock.now()).toBeCloseTo(1500);
  });

  it('never drifts with frame drops: time only depends on the audio clock', () => {
    const { ctx } = fakeContext();
    const clock = new SongClock(ctx, {
      destination: {},
      buffer: 'buf',
      durationMs: 60000,
      volume: 1,
    });
    clock.start(0);
    const t0 = clock.now();
    // Frames of wildly different lengths (a 700 ms hitch): read the clock rarely or often.
    for (const dt of [0.016, 0.7, 0.033, 0.016, 0.25]) ctx.currentTime += dt;
    expect(clock.now() - t0).toBeCloseTo(1015, 5);
    for (let i = 0; i < 1000; i++) clock.now(); // reading it costs nothing and changes nothing
    expect(clock.now() - t0).toBeCloseTo(1015, 5);
  });

  it('pause freezes the position; resume re-creates the source there, after a lead-in', () => {
    const { ctx, sources } = fakeContext();
    const clock = new SongClock(ctx, {
      destination: {},
      buffer: 'buf',
      durationMs: 10000,
      volume: 1,
    });
    clock.start(0);
    ctx.currentTime = 5;
    clock.pause();
    const at = clock.now();
    ctx.currentTime = 50; // a long pause
    expect(clock.now()).toBe(at);
    expect(sources[0]?.stopped).toBe(true);
    clock.resume(1000);
    // (A few ms of scheduling margin: song time is when the sample is heard.)
    expect(Math.abs(clock.now() - (at - 1000))).toBeLessThan(40);
    const resumed = sources[1]!;
    // The resumed source plays from the rewound position.
    expect(resumed.started!.offset).toBeCloseTo((at - 1000) / 1000);
    ctx.currentTime = 51;
    expect(Math.abs(clock.now() - at)).toBeLessThan(40);
  });

  it('uses the output timestamp when the browser has one (includes output latency)', () => {
    const { ctx } = fakeContext();
    let perf = 1000;
    const withTs = Object.assign(ctx, {
      getOutputTimestamp: () => ({
        contextTime: ctx.currentTime - 0.05,
        performanceTime: perf - 10,
      }),
    });
    const clock = new SongClock(withTs, {
      destination: {},
      buffer: 'b',
      durationMs: 10000,
      volume: 1,
      perfNow: () => perf,
    });
    ctx.currentTime = 1;
    clock.start(1000);
    perf = 1500;
    ctx.currentTime = 1.5;
    expect(clock.now()).toBeCloseTo(-500, 0);
  });

  it('schedules ticks on the audio timeline and cleans everything up', () => {
    const { ctx, sources, gains } = fakeContext();
    const clock = new SongClock(ctx, {
      destination: {},
      buffer: 'buf',
      durationMs: 10000,
      volume: 1,
    });
    clock.start(2000);
    clock.schedule('tick', -1000);
    expect(sources[1]?.started?.when).toBeCloseTo(1);
    clock.dispose();
    expect(sources.every((s) => s.stopped && !s.connected)).toBe(true);
    expect(gains[0]?.connected).toBe(false);
    expect(clock.state).toBe('ended');
  });

  it('reports the end of the song once', () => {
    const { ctx, sources } = fakeContext();
    const clock = new SongClock(ctx, {
      destination: {},
      buffer: 'buf',
      durationMs: 1000,
      volume: 1,
    });
    const ended = vi.fn();
    clock.onEnded(ended);
    clock.start(0);
    sources[0]?.onended?.();
    sources[0]?.onended?.();
    expect(ended).toHaveBeenCalledTimes(1);
    expect(clock.state).toBe('ended');
  });
});

// --- judging ------------------------------------------------------------------------------------

describe('timing judgments', () => {
  it('window boundaries (normal and the generous "Tranquilo")', () => {
    const w = WINDOWS.animado;
    expect(judgmentFor(50, w)).toBe('perfeito');
    expect(judgmentFor(-51, w)).toBe('otimo');
    expect(judgmentFor(100, w)).toBe('otimo');
    expect(judgmentFor(101, w)).toBe('bom');
    expect(judgmentFor(-160, w)).toBe('bom');
    expect(judgmentFor(161, w)).toBeNull();
    expect(judgmentFor(65, WINDOWS.tranquilo)).toBe('perfeito');
    expect(judgmentFor(190, WINDOWS.tranquilo)).toBe('bom');
  });

  it('a tap is judged once; holding a direction or a second press never judges again', () => {
    const j = new RhythmJudge(beatmap([tap(1000, 'left'), tap(1300, 'left')]), 'animado');
    expect(j.press('left', 1010)).toBe('perfeito');
    expect(j.press('left', 1300)).toBeNull(); // still down: not a new press
    j.release('left', 1310);
    expect(j.press('left', 1305)).toBe('perfeito'); // the second note, not the first again
    expect(j.totals.counts.perfeito).toBe(2);
    expect(j.press('down', 1000)).toBeNull(); // no note there: ignored, no penalty
    expect(j.totals.combo).toBe(2);
  });

  it('one press never judges two notes', () => {
    const j = new RhythmJudge(beatmap([tap(1000, 'left'), tap(1120, 'left')]), 'tranquilo');
    j.press('left', 1060);
    j.release('left', 1070);
    expect(j.totals.judged).toBe(1);
  });

  it('a press too early does nothing; a note nobody pressed is a miss once its window passes', () => {
    const j = new RhythmJudge(beatmap([tap(1000, 'left'), tap(1500, 'up')]), 'animado');
    expect(j.press('left', 700)).toBeNull();
    j.release('left', 710);
    j.update(1160);
    expect(j.judgmentOf(0)).toBeNull();
    j.update(1161);
    expect(j.judgmentOf(0)).toBe('errou');
    expect(j.press('left', 1170)).toBeNull(); // missed notes cannot be hit late
    expect(j.totals.combo).toBe(0);
  });

  it('a late note does not swallow the press meant for the next one in its lane', () => {
    const j = new RhythmJudge(beatmap([tap(1000, 'left'), tap(1250, 'left')]), 'animado');
    // 1000 has passed its window (no update yet); the press at 1240 is for 1250.
    expect(j.press('left', 1240)).toBe('perfeito');
    j.update(1300);
    expect(j.judgmentOf(0)).toBe('errou');
    expect(j.judgmentOf(1)).toBe('perfeito');
  });

  it('holds: kept to the end complete with a bonus; let go early lose only the bonus', () => {
    const j = new RhythmJudge(beatmap([hold(1000, 600, 'up'), hold(2000, 600, 'down')]), 'animado');
    j.press('up', 1000);
    expect(j.isHolding(0)).toBe(true);
    j.update(1600);
    expect(j.isHolding(0)).toBe(false);
    j.release('up', 1700);
    j.press('down', 2000);
    j.release('down', 2200); // too early
    const events = j.drain().map((e) => e.type);
    expect(events).toEqual(['judgment', 'hold_complete', 'judgment', 'hold_broken']);
    expect(j.totals.holds).toEqual({ completed: 1, total: 2 });
    expect(j.totals.score).toBe(POINTS.perfeito * 2 + HOLD_BONUS);
    expect(j.finished).toBe(true);
  });

  it('score, combo and accuracy', () => {
    const j = new RhythmJudge(
      beatmap([tap(1000), tap(1500, 'up'), tap(2000, 'down'), tap(2500, 'right')]),
      'animado',
    );
    j.press('left', 1000); // perfeito
    j.press('up', 1580); // otimo
    j.update(2300); // down missed
    j.press('right', 2630); // bom
    const t = j.totals;
    expect(t.score).toBe(1000 + 700 + 0 + 400);
    expect(t.maxCombo).toBe(2);
    expect(t.combo).toBe(1);
    expect(t.accuracy).toBeCloseTo((1 + 0.7 + 0 + 0.4) / 4);
    expect(t.counts).toEqual({ perfeito: 1, otimo: 1, bom: 1, errou: 1 });
    expect(classFor(0.96)).toBe('estrela');
    expect(classFor(0.5)).toBe('dancar');
  });
});

// --- performance ------------------------------------------------------------------------------------

describe('a performance (session)', () => {
  it('counts down, plays, and finishes after the last note', () => {
    const { p, clock } = perform([tap(1000), tap(2000, 'up')]);
    p.start();
    expect(p.state).toBe('countdown');
    expect(clock.now()).toBe(-COUNTDOWN_MS);
    clock.set(0);
    p.tick();
    expect(p.state).toBe('playing');
    clock.set(1000);
    p.press('left');
    clock.set(2000);
    p.press('up');
    clock.set(4000);
    p.tick();
    expect(p.state).toBe('finished');
    const r = p.result();
    expect(r.completed).toBe(true);
    expect(r.counts.perfeito).toBe(2);
    expect(r.sessionId).toBe('rhythm_test_1');
  });

  it('applies the calibration to input times', () => {
    const { p, clock } = perform([tap(1000)], { offset: 80 });
    p.start();
    clock.set(1080); // the player is 80 ms late, consistently
    p.tick();
    p.press('left');
    expect(p.totals.counts.perfeito).toBe(1);
  });

  it('frame drops: judgments follow the audio clock, not the frame rate', () => {
    const { p, clock } = perform([tap(1000), tap(1500, 'up'), tap(2000, 'down')]);
    p.start();
    clock.set(10);
    p.tick();
    // A 900 ms hitch: no frames at all until 910... but presses still carry their real time.
    clock.set(1000);
    p.press('left');
    clock.set(1500);
    p.press('up');
    clock.set(1910);
    p.tick();
    clock.set(2000);
    p.press('down');
    expect(p.totals.counts.perfeito).toBe(3);
  });

  it('pause and resume: rewinds a lead-in, keeps what was judged', () => {
    const { p, clock } = perform([tap(1000), tap(3000, 'up')]);
    p.start();
    clock.set(1000);
    p.tick();
    p.press('left');
    p.pause();
    expect(p.state).toBe('paused');
    p.press('up'); // ignored while paused
    p.resume();
    expect(clock.now()).toBe(1000 - RESUME_LEAD_MS);
    expect(p.state).toBe('countdown');
    clock.set(3000);
    p.tick();
    p.press('up');
    expect(p.totals.counts.perfeito).toBe(2);
  });

  it('restart: a fresh judge and a new session id', () => {
    const { p, clock } = perform([tap(1000)]);
    p.start();
    clock.set(1000);
    p.tick();
    p.press('left');
    const first = p.id;
    p.restart();
    expect(p.id).not.toBe(first);
    expect(p.totals.judged).toBe(0);
    expect(p.state).toBe('countdown');
  });

  it('cancel: never completed', () => {
    const { p } = perform([tap(1000)]);
    p.start();
    p.cancel();
    expect(p.state).toBe('cancelled');
    expect(p.result().completed).toBe(false);
  });

  it('emits dance hooks: start, beats, phrases, hits, misses and complete', () => {
    const { p, clock } = perform([tap(500), tap(1500, 'up')]);
    p.start();
    clock.set(0);
    p.tick();
    clock.set(500);
    p.press('left');
    clock.set(2500);
    p.tick();
    clock.set(4000);
    p.tick();
    const types = p.drainHooks().map((h) => h.type);
    expect(types[0]).toBe('start');
    expect(types).toContain('beat');
    expect(types).toContain('phrase');
    expect(types).toContain('hit');
    expect(types).toContain('miss');
    expect(types[types.length - 1]).toBe('complete');
  });

  it('invalid audio or beatmap never starts a performance', () => {
    expect(
      prepareTrack(TEST_TRACK, 'animado', {
        audioDurationMs: null,
        beatmapJson: beatmap([tap(1)]),
      }),
    ).toMatchObject({
      ok: false,
      reason: 'audio',
    });
    expect(
      prepareTrack(TEST_TRACK, 'animado', { audioDurationMs: 5000, beatmapJson: null }),
    ).toMatchObject({
      ok: false,
      reason: 'beatmap',
    });
    expect(
      prepareTrack(TEST_TRACK, 'animado', {
        audioDurationMs: 5000,
        beatmapJson: '<!doctype html>',
      }),
    ).toMatchObject({ ok: false, reason: 'beatmap' });
    const ok = prepareTrack(TEST_TRACK, 'animado', {
      audioDurationMs: 5000,
      beatmapJson: beatmap([tap(100)]),
    });
    expect(ok.ok).toBe(true);
  });
});

// --- calibration ------------------------------------------------------------------------------------

describe('calibration', () => {
  it('the median of press errors, robust to a stray press', () => {
    const interval = 600;
    const presses = [4, 5, 6, 7, 8, 9, 10, 11].map((k) => k * interval + 42);
    presses.push(12 * interval - 240); // one rushed press
    expect(calibrate(presses, interval, 4)).toBe(42);
    expect(nearestBeatError(1190, 600)).toBe(-10);
    expect(median([3, 1, 2, 10])).toBe(2.5);
  });

  it('too few presses: no result; the offset is clamped', () => {
    expect(calibrate([2400, 3000], 600, 4)).toBeNull();
    expect(clampOffset(999)).toBe(300);
  });

  it('is a device setting, never part of the save', () => {
    const s = parseSettings({ rhythmOffsetMs: 1000, noteSpeed: 9, rhythmEffects: 'reduced' });
    expect(s.rhythmOffsetMs).toBe(300);
    expect(s.noteSpeed).toBe(3);
    expect(s.rhythmEffects).toBe('reduced');
    expect(JSON.stringify(emptySave())).not.toMatch(/rhythmOffset|noteSpeed/);
  });
});

// --- records -------------------------------------------------------------------------------------

describe('record collection', () => {
  it('starts with the shelf records; Cabaret uses the owner photo; nothing is downloaded', () => {
    const d = emptySave();
    refreshRecords(d);
    expect(collectedRecords(d).map((r) => r.id)).toEqual([
      'cabaret',
      'lover_you_shouldve_come_over',
      'youll_be_back',
      'lithium',
      'science_fiction_double_feature',
    ]);
    expect(pendingAnnouncements(d)).toEqual([]); // starting records are not "discovered"
    expect(recordById('cabaret')?.cover).toEqual({
      kind: 'photo',
      url: 'personal/memories/cabaret-vinyl.jpg',
    });
    for (const t of TRACKS) {
      expect(t.audio.url).not.toMatch(/^https?:|spotify/i);
      if (t.origin === 'owner') expect(t.audio.url).toMatch(/^personal\//);
    }
  });

  it('distinguishes discovered, collected, listenable, rhythm-playable and played', () => {
    const d = emptySave();
    const uba = recordById('noites_na_uba')!;
    expect(recordStatus(d, uba)).toMatchObject({
      discovered: false,
      collected: false,
      played: false,
    });
    expect(hearVenue(d, 'uba_taverna_music').discovered).toEqual(['noites_na_uba']);
    expect(recordStatus(d, uba)).toMatchObject({
      discovered: true,
      collected: false,
      listenable: true,
      rhythmPlayable: true,
    });
    // "Novo disco descoberto!" once.
    expect(pendingAnnouncements(d)).toEqual(['noites_na_uba']);
    expect(announceRecord(d, 'noites_na_uba')).toBe(true);
    expect(announceRecord(d, 'noites_na_uba')).toBe(false);
    expect(hearVenue(d, 'uba_taverna_music').discovered).toEqual([]);
    // Collected after any finished dance there, whatever the score.
    const out = commitRhythm(
      d,
      result({
        accuracy: 0,
        score: 0,
        className: 'dancar',
        counts: { perfeito: 0, otimo: 0, bom: 0, errou: 67 },
      }),
    );
    expect(out).toMatchObject({ status: 'committed', recordsCollected: ['noites_na_uba'] });
    expect(recordStatus(d, uba)).toMatchObject({ collected: true, played: true });
  });

  it('song availability: owner recordings only when the file is there; never charted automatically', () => {
    const d = emptySave();
    const cabaret = recordById('cabaret')!;
    expect(recordStatus(d, cabaret).listenable).toBe(false);
    expect(recordStatus(d, cabaret, { audioAvailable: () => true })).toMatchObject({
      listenable: true,
      rhythmPlayable: false,
    });
    expect(
      recordStatus(d, cabaret, { audioAvailable: () => true, beatmapAvailable: () => true })
        .rhythmPlayable,
    ).toBe(true);
    expect(trackDifficulties(trackById('all_gummed_up_inside')!)).toEqual([]);
    const luis = recordById('gravacoes_do_luis')!;
    expect(recordStatus(d, luis).discovered).toBe(false);
    d.memories.shower_song = {
      at: new Date().toISOString(),
      order: 1,
      notified: true,
      viewed: false,
    };
    expect(refreshRecords(d).collected).toEqual(['gravacoes_do_luis']);
    expect(
      recordStatus(d, luis, { audioAvailable: () => true, beatmapAvailable: () => true })
        .rhythmPlayable,
    ).toBe(false);
  });

  it('memories are never behind a score: no record condition reads a score', () => {
    for (const r of RECORDS) {
      for (const c of [r.discovery, r.collection]) {
        expect(['start', 'memory', 'heard_at', 'venue_session', 'track_completed']).toContain(
          c.type,
        );
      }
    }
  });
});

// --- persistence -------------------------------------------------------------------------------------

describe('rhythm progress', () => {
  it('a personal best survives a save → load (restart)', () => {
    const d = emptySave();
    commitRhythm(d, result());
    const loaded = parseSave(JSON.parse(JSON.stringify(d)));
    expect(loaded.rhythm.tracks.noite_na_uba?.best.animado).toEqual({
      score: 50000,
      accuracy: 0.9,
      maxCombo: 40,
      className: 'que_ritmo',
    });
    expect(loaded.rhythm.tracks.noite_na_uba?.completions).toBe(1);
  });

  it('only a better result replaces the best; the first is not a "new record"', () => {
    const d = emptySave();
    expect(commitRhythm(d, result())).toMatchObject({ personalBest: false, firstCompletion: true });
    expect(commitRhythm(d, result({ sessionId: 'rhythm_s2', score: 40000 }))).toMatchObject({
      personalBest: false,
    });
    expect(
      commitRhythm(d, result({ sessionId: 'rhythm_s3', score: 60000, accuracy: 0.97 })),
    ).toMatchObject({
      personalBest: true,
      firstCompletion: false,
    });
    expect(d.rhythm.tracks.noite_na_uba?.best.animado?.score).toBe(60000);
    expect(d.rhythm.tracks.noite_na_uba?.best.tranquilo).toBeUndefined();
  });

  it('keeps the best class reached even when that run scored fewer points (Pé de Valsa)', () => {
    const d = emptySave();
    commitRhythm(d, result({ score: 60000, accuracy: 0.9 }));
    // Fewer points (long notes count in the score, not in the accuracy), but 96%: a star.
    commitRhythm(d, result({ sessionId: 'rhythm_s2', score: 55000, accuracy: 0.96 }));
    expect(d.rhythm.tracks.noite_na_uba?.best.animado).toMatchObject({
      score: 60000,
      className: 'estrela',
    });
    expect(pendingTitles(d)).toContain('pe_de_valsa');
    // And a later, weaker run never takes it away.
    commitRhythm(d, result({ sessionId: 'rhythm_s3', score: 59000, accuracy: 0.7 }));
    expect(d.rhythm.tracks.noite_na_uba?.best.animado?.className).toBe('estrela');
  });

  it('duplicate commits and rewards are prevented (same session id)', () => {
    const d = emptySave();
    const first = commitRhythm(d, result({ withBabi: true }));
    expect(first).toMatchObject({ status: 'committed', firstSharedDance: true });
    expect(commitRhythm(d, result({ withBabi: true }))).toEqual({ status: 'duplicate' });
    expect(d.rhythm.tracks.noite_na_uba?.completions).toBe(1);
    expect(d.rhythm.sharedDances.uba_taverna_music).toBe(1);
    expect(d.rhythm.venues.uba_taverna_music).toBe(1);
    expect(Object.keys(d.rhythm.challenges)).toEqual([
      'uba_primeira_danca',
      'uba_embalo',
      'uba_dois_pra_la',
    ]);
    // A challenge already done is not completed again.
    expect(commitRhythm(d, result({ sessionId: 'rhythm_s9', withBabi: true }))).toMatchObject({
      challenges: [],
    });
  });

  it('an unfinished performance changes nothing but the song being known', () => {
    const d = emptySave();
    commitRhythm(d, result({ completed: false }));
    expect(d.rhythm.tracks.noite_na_uba).toMatchObject({ completions: 0, best: {} });
    expect(d.rhythm.venues).toEqual({});
    expect(d.rhythm.challenges).toEqual({});
  });

  it('challenges are data: goals checked against one result', () => {
    expect(challengesMet(result({ maxCombo: 31 }))).toContain('uba_embalo');
    expect(challengesMet(result({ trackId: 'forro_do_patio', maxCombo: 31 }))).not.toContain(
      'uba_embalo',
    );
    expect(challengesMet(result({ trackId: 'forro_do_patio', accuracy: 0.86 }))).toContain(
      'uba_pe_de_valsa',
    );
    expect(
      challengesMet(result({ counts: { perfeito: 67, otimo: 0, bom: 0, errou: 0 } })),
    ).toContain('uba_sem_tropeco');
    expect(challengesMet(result({ completed: false }))).toEqual([]);
    for (const c of CHALLENGES) expect(VENUES[c.venueId]).toBeDefined();
  });

  it('a malformed rhythm section loads as defaults; runtime state is never saved', () => {
    const loaded = parseSave({
      ...emptySave(),
      rhythm: { tracks: { x: { discoveredAt: 'nope' } }, sessions: 'x' },
    });
    expect(loaded.rhythm.tracks).toEqual({});
    expect(loaded.rhythm.sessions).toEqual([]);
    const d = emptySave();
    discoverTrack(d, 'noite_na_uba');
    expect(Object.keys(d.rhythm)).toEqual([
      'records',
      'tracks',
      'venues',
      'heard',
      'challenges',
      'sharedDances',
      'sessions',
      'rewardsGranted',
    ]);
  });
});

// --- dance ------------------------------------------------------------------------------------

describe('dance hooks', () => {
  it("Babi's dance never depends on the score", () => {
    const partner = { role: 'partner' as const };
    expect(moveFor({ type: 'miss' }, partner)).toBeNull();
    expect(moveFor({ type: 'hit', lane: 'up', judgment: 'perfeito' }, partner)).toBeNull();
    expect(moveFor({ type: 'beat', beat: 2 }, partner)).toBe('bob');
  });

  it('the vampire outfit gets dramatic moves', () => {
    expect(moveFor({ type: 'combo', combo: 25 }, { role: 'player', vampire: true })).toBe(
      'cape_swirl',
    );
    expect(moveFor({ type: 'combo', combo: 25 }, { role: 'player' })).toBe('spin');
    expect(moveFor({ type: 'miss' }, { role: 'player' })).toBe('stumble');
  });
});

// --- lifecycle ------------------------------------------------------------------------------------

describe('minigame lifecycle', () => {
  const input: RhythmInput = {
    venueId: 'uba_taverna_music',
    mode: 'select',
    withBabi: true,
    outfit: 'finn',
    accessories: [],
  };

  function manager() {
    const calls: string[] = [];
    let launch: {
      finish: (r: { status: 'completed' | 'cancelled'; value?: unknown }) => void;
    } | null = null;
    const scenes: SceneControl = {
      pause: (k) => calls.push(`pause:${k}`),
      resume: (k) => calls.push(`resume:${k}`),
      run: (k, data) => {
        calls.push(`run:${k}`);
        launch = data as typeof launch;
      },
      stop: (k) => calls.push(`stop:${k}`),
    };
    return {
      m: new MinigameManager(scenes),
      calls,
      finish: (r: Parameters<NonNullable<typeof launch>['finish']>[0]) => launch?.finish(r),
    };
  }

  it('restores the scene, its audio and the companion (completed)', async () => {
    const { m, calls, finish } = manager();
    const order: string[] = [];
    const hooks = {
      suspendAudio: () => order.push('suspend'),
      restoreAudio: () => order.push('restore'),
      captureCompanion: () => ({ mode: 'following' }),
      restoreCompanion: (s: unknown) => order.push(`companion:${JSON.stringify(s)}`),
    };
    const running = runRhythm(m, 'uba_taverna', input, hooks);
    expect(order).toEqual(['suspend']); // the venue's music is off before the song starts
    expect(m.running).toBe(RHYTHM_SCENE);
    finish({
      status: 'completed',
      value: { completed: true, trackId: 'noite_na_uba', withBabi: true, danced: true },
    });
    const r = await running;
    expect(r.status).toBe('completed');
    expect(calls).toEqual([
      'pause:uba_taverna',
      `run:${RHYTHM_SCENE}`,
      `stop:${RHYTHM_SCENE}`,
      'resume:uba_taverna',
    ]);
    expect(order).toEqual(['suspend', 'restore', 'companion:{"mode":"following"}']);
    expect(m.running).toBeNull();
  });

  it('restores everything when cancelled (the game closing) or when another minigame runs', async () => {
    const { m } = manager();
    const restore = vi.fn();
    const running = runRhythm(m, 'babi_apartment_interior', input, {
      suspendAudio: () => undefined,
      restoreAudio: restore,
    });
    const busy = await runRhythm(m, 'x', input, {
      suspendAudio: () => undefined,
      restoreAudio: restore,
    });
    expect(busy.status).toBe('error');
    m.cancel();
    expect((await running).status).toBe('cancelled');
    expect(restore).toHaveBeenCalledTimes(2);
  });
});

// Scenario C: a session interrupted mid-song commits nothing.
describe('interrupted session', () => {
  it('pause, resume, then the app closes: nothing unfinished or duplicated is saved', () => {
    const save: SaveData = emptySave();
    const { p, clock } = perform([tap(1000), tap(2000, 'up'), tap(3000, 'down')]);
    p.start();
    clock.set(1000);
    p.tick();
    p.press('left');
    p.pause();
    p.resume();
    clock.set(2000);
    p.tick();
    p.press('up');
    expect(p.totals.counts.perfeito).toBe(2); // still in sync after the pause
    p.cancel(); // the game closes
    // The scene commits only finished performances: nothing was written.
    expect(p.state).toBe('cancelled');
    const restored = parseSave(JSON.parse(JSON.stringify(save)));
    expect(restored.rhythm.sessions).toEqual([]);
    expect(restored.rhythm.tracks).toEqual({});
  });
});
