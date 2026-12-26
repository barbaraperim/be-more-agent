import { describe, expect, it } from 'vitest';
import {
  danceFor,
  formatTime,
  musicButton,
  pollDelayMs,
  SyncGate,
  progressAt,
  QuipLimiter,
  quipKind,
  type MusicState,
} from './model';

function state(over: Partial<MusicState> = {}): MusicState {
  return {
    status: 'playing',
    playing: true,
    volume: 50,
    device: { name: 'BMO', isBmo: true },
    local: false,
    pollS: 5,
    error: null,
    item: {
      name: 'Baby',
      by: 'Os Mutantes',
      album: 'Os Mutantes',
      image: null,
      durationMs: 180_000,
      progressMs: 60_000,
      uri: 'spotify:track:1',
    },
    ...over,
  };
}

describe('music mode buttons', () => {
  it('follow the project convention: A play/pause, B back, D-pad tracks and volume', () => {
    expect(musicButton('a', 'playing')).toEqual({ kind: 'control', action: 'play_pause' });
    expect(musicButton('b', 'playing')).toEqual({ kind: 'leave' });
    expect(musicButton('left', 'playing')).toEqual({ kind: 'control', action: 'previous' });
    expect(musicButton('right', 'paused')).toEqual({ kind: 'control', action: 'next' });
    expect(musicButton('up', 'playing')).toEqual({ kind: 'control', action: 'volume_up' });
    expect(musicButton('down', 'playing')).toEqual({ kind: 'control', action: 'volume_down' });
    expect(musicButton('select', 'playing')).toEqual({ kind: 'talk' });
    // START (triangle held) is not taken: it stays "sleep" everywhere.
    expect(musicButton('start', 'playing')).toEqual({ kind: 'none' });
  });

  it('A offers what makes sense when there is no song', () => {
    expect(musicButton('a', 'offline')).toEqual({ kind: 'retry' });
    expect(musicButton('a', 'no_device')).toEqual({ kind: 'retry' });
    expect(musicButton('a', 'not_connected')).toEqual({ kind: 'connect' });
    expect(musicButton('right', 'idle')).toEqual({ kind: 'none' });
    expect(musicButton('b', null)).toEqual({ kind: 'leave' }); // always a way out
  });
});

describe('music sync', () => {
  it('estimates progress locally between syncs and stops at the end', () => {
    const s = state();
    expect(progressAt(s, 1000, 4000)).toBe(63_000);
    expect(progressAt(s, 0, 10_000_000)).toBe(180_000);
    expect(progressAt(state({ status: 'paused' }), 0, 50_000)).toBe(60_000);
  });

  it('asks often for the local receiver, moderately for the Web API, slowly after errors', () => {
    expect(pollDelayMs(state({ local: true }), 0, 0)).toBe(2000);
    expect(pollDelayMs(state(), 0, 0)).toBe(5000);
    expect(pollDelayMs(state({ status: 'offline', item: null }), 0, 0)).toBe(15_000);
    expect(pollDelayMs(state({ stale: true }), 0, 0)).toBe(15_000);
    expect(pollDelayMs(state({ status: 'not_connected', item: null }), 0, 0)).toBe(30_000);
    // A song ending in 1 s: asked right after it ends, not 5 s later.
    expect(pollDelayMs(state(), 0, 119_000)).toBe(1500);
  });

  it('uses the moment the state refers to, not the moment of the call', () => {
    // 2 s into the last second of the song: ask right after it ends, not a full period later.
    const s = state({ item: { ...state().item!, progressMs: 177_000 } });
    expect(pollDelayMs(s, 1000, 3000)).toBe(1500);
    expect(pollDelayMs(s, 3000, 3000)).toBe(3500); // what the old call computed
    expect(pollDelayMs(state({ status: 'paused' }), 0, 1e9)).toBe(5000); // paused: no clock
  });

  it('backs off when the backend cannot be reached', () => {
    expect([1, 2, 3, 4, 9].map((f) => pollDelayMs(null, 0, 0, f))).toEqual([
      4000, 8000, 16_000, 30_000, 30_000,
    ]);
    expect(pollDelayMs(state({ local: true }), 0, 0, 0)).toBe(2000); // back to normal
  });

  it('an old answer never overwrites a newer one; progress is taken mid-request', () => {
    const gate = new SyncGate();
    const poll = gate.begin(0);
    const button = gate.begin(100);
    expect(gate.accept(button, 300)).toBe(200); // halfway through the button's request
    expect(gate.accept(poll, 400)).toBeNull(); // the slow poll arrives late: dropped
    const next = gate.begin(500);
    expect(gate.accept(next, 500)).toBe(500);
  });

  it('formats times', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(185_000)).toBe('3:05');
  });
});

describe('BMO in the music mode', () => {
  it('dances only while playing, varying the moves', () => {
    const moves = new Set([0, 1, 2, 3, 4].map((i) => danceFor('playing', i).move));
    expect(moves.size).toBeGreaterThan(2);
    expect(danceFor('paused', 3).move).toBe('still');
    expect(danceFor('loading', 0).expression).toBe('surprised');
    expect(danceFor('offline', 0).expression).toBe('worried');
    expect(danceFor('no_device', 0).expression).toBe('worried');
    // Mostly happy while dancing, with starry eyes now and then.
    const faces = [0, 1, 2, 3, 4, 5].map((i) => danceFor('playing', i).expression);
    expect(faces).toContain('starry');
    expect(faces.filter((f) => f === 'starry')).toHaveLength(1);
  });

  it('comments rarely: a new song, a pause, a resume, and problems', () => {
    const idle = state({ status: 'idle', item: null, playing: false });
    expect(quipKind(idle, state())).toBe('start');
    expect(quipKind(state(), state({ status: 'paused', playing: false }))).toBe('pause');
    expect(quipKind(state({ status: 'paused' }), state())).toBe('resume');
    expect(quipKind(state(), state())).toBeNull(); // nothing changed: nothing to say
    expect(quipKind(null, state({ status: 'no_device', item: null }))).toBe('no_device');

    const q = new QuipLimiter(60_000);
    expect(q.pick('start', 0)).toBe('BMO está pronto para dançar!');
    expect(q.pick('pause', 10_000)).toBeNull(); // too soon
    expect(q.pick('offline', 20_000)).toBe('A música ficou presa do outro lado da internet.');
    const later = q.pick('start', 200_000);
    expect(later).not.toBeNull();
    expect(later).not.toBe('BMO está pronto para dançar!'); // not the same line every time
  });
});
