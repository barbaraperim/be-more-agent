import { describe, expect, it, vi } from 'vitest';
import { AudioFocus, type FocusState } from './focus';

function music(focus: AudioFocus) {
  const states: (FocusState | 'stop')[] = [];
  const h = focus.request('music', {
    onChange: (s) => states.push(s),
    onLoss: (k) => k === 'stop' && states.push('stop'),
  });
  return { h, states };
}

describe('audio focus leases', () => {
  it('Spotify ducks under BMO and comes back when BMO stops', () => {
    const focus = new AudioFocus();
    const m = music(focus);
    const speech = focus.request('speech');
    expect(m.h.state()).toBe('ducked');
    speech.release();
    expect(m.h.state()).toBe('active');
    expect(m.states).toEqual(['ducked', 'active']);
  });

  it('speech → rhythm song → speech ends → song ends: restored only at the very end', () => {
    const focus = new AudioFocus();
    const m = music(focus);
    const speech = focus.request('speech');
    const rhythm = focus.request('rhythm');
    // Music is paused under the song; BMO's voice outranks the song and keeps going.
    expect(focus.owners()).toEqual(['music', 'speech', 'rhythm']);
    expect(m.h.state()).toBe('suspended');
    speech.release();
    expect(m.h.state()).toBe('suspended');
    rhythm.release();
    expect(m.h.state()).toBe('active');
    expect(m.states).toEqual(['ducked', 'suspended', 'active']);
  });

  it('two overlapping voices: music stays ducked until the last one ends', () => {
    const focus = new AudioFocus();
    const m = music(focus);
    const a = focus.request('speech');
    const b = focus.request('microphone');
    a.release();
    expect(m.h.state()).toBe('ducked');
    b.release();
    expect(m.h.state()).toBe('active');
  });

  it('the rhythm minigame pauses Spotify and gives it back when it ends', () => {
    const focus = new AudioFocus();
    const m = music(focus);
    const rhythm = focus.request('rhythm');
    expect(m.h.state()).toBe('suspended');
    const speech = focus.request('speech'); // BMO says something mid-song
    expect(rhythm.state()).toBe('ducked');
    expect(m.h.state()).toBe('suspended'); // the highest one decides
    speech.release();
    rhythm.release();
    expect(m.h.state()).toBe('active');
  });

  it("the microphone stops BMO's voice (the recording would hear it)", () => {
    const focus = new AudioFocus();
    const lost: string[] = [];
    focus.request('speech', (k, by) => lost.push(`${k}:${by}`));
    focus.request('microphone');
    expect(lost).toEqual(['stop:microphone']);
  });

  it('release is idempotent and ids are unique', () => {
    const focus = new AudioFocus();
    const a = focus.request('speech');
    const b = focus.request('speech');
    expect(a.id).not.toBe(b.id);
    a.release();
    a.release();
    expect(focus.snapshot()).toEqual([{ id: b.id, owner: 'speech', state: 'active' }]);
    expect(a.state()).toBeNull();
  });

  it('Spotify → the person talks → the recording ends', () => {
    const focus = new AudioFocus();
    const m = music(focus);
    const mic = focus.request('microphone');
    expect(m.h.state()).toBe('ducked');
    mic.release();
    expect(m.states).toEqual(['ducked', 'active']);
  });

  it('the rhythm song ends while BMO is still talking: music stays ducked, not resumed', () => {
    const focus = new AudioFocus();
    const m = music(focus);
    const rhythm = focus.request('rhythm');
    const speech = focus.request('speech');
    rhythm.release();
    expect(m.h.state()).toBe('ducked'); // no premature full volume, no resume yet
    speech.release();
    expect(m.states).toEqual(['suspended', 'ducked', 'active']);
  });

  it('releases in any order end in the same state, with no duplicate notices', () => {
    const orders = [
      [0, 1, 2],
      [2, 1, 0],
      [1, 2, 0],
      [0, 2, 1],
    ];
    for (const order of orders) {
      const focus = new AudioFocus();
      const m = music(focus);
      const held = [focus.request('speech'), focus.request('rhythm'), focus.request('microphone')];
      for (const i of order) held[i]!.release();
      expect(m.h.state()).toBe('active');
      expect(m.states.at(-1)).toBe('active');
      for (let i = 1; i < m.states.length; i++) expect(m.states[i]).not.toBe(m.states[i - 1]);
    }
  });

  it('a lease is judged only by leases that survive above it', () => {
    // game is stopped by rhythm; music must not end up reacting to the stopped game.
    const focus = new AudioFocus();
    const seen: string[] = [];
    focus.request('music', { onChange: (s, by) => seen.push(`${s}:${by}`) });
    const game = focus.request('game', { onLoss: (k) => seen.push(`game:${k}`) });
    expect(seen).toEqual(['ducked:game']);
    focus.request('rhythm');
    expect(game.state()).toBeNull();
    expect(seen).toEqual(['ducked:game', 'game:stop', 'suspended:rhythm']);
  });

  it('a callback that releases another lease: one consistent outcome', () => {
    const focus = new AudioFocus();
    const m = music(focus);
    const speech = focus.request('speech');
    // When the music is suspended, something also lets BMO's voice go.
    focus.request('music', {
      onChange: (s) => s === 'suspended' && speech.release(),
    });
    const rhythm = focus.request('rhythm');
    expect(focus.owners()).not.toContain('speech');
    expect(m.h.state()).toBe('suspended');
    rhythm.release();
    expect(m.h.state()).toBe('active');
    expect(m.states).toEqual(['ducked', 'suspended', 'active']);
  });

  it('a callback that requests a new lease: no stale notice is delivered afterwards', () => {
    const focus = new AudioFocus();
    const seen: FocusState[] = [];
    let once = false;
    focus.request('music', {
      onChange: (s) => {
        seen.push(s);
        // Ducked by BMO's voice → the mic opens right away (push-to-talk).
        if (s === 'ducked' && !once) {
          once = true;
          focus.request('rhythm');
        }
      },
    });
    focus.request('speech');
    expect(seen).toEqual(['ducked', 'suspended']);
    expect(focus.snapshot().find((l) => l.owner === 'music')?.state).toBe('suspended');
  });

  it('a notice for a lease released by an earlier callback is dropped', () => {
    const focus = new AudioFocus();
    const seen: string[] = [];
    let second: ReturnType<AudioFocus['request']> | null = null;
    focus.request('music', {
      onChange: (s) => {
        seen.push(`first:${s}`);
        second?.release();
      },
    });
    second = focus.request('music', { onChange: (s) => seen.push(`second:${s}`) });
    focus.request('speech'); // both would duck; the first one's callback releases the second
    expect(seen).toEqual(['first:ducked']);
    expect(focus.owners()).toEqual(['music', 'speech']);
  });

  it('callbacks that keep changing the focus are cut off, not looped forever', () => {
    const focus = new AudioFocus();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let voice = focus.request('speech');
    // Ping-pong: ducked → let the voice go; active → ask for it again.
    focus.request('music', {
      onChange: (s) => {
        if (s === 'ducked') voice.release();
        else voice = focus.request('speech');
      },
    });
    expect(error).toHaveBeenCalledWith(expect.stringContaining('keep changing'));
    error.mockRestore();
  });

  it('a throwing callback does not stop the others nor the subscribers', () => {
    const focus = new AudioFocus();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    focus.request('music', {
      onChange: () => {
        throw new Error('boom');
      },
    });
    const g: FocusState[] = [];
    focus.request('game', { onChange: (s) => g.push(s) });
    const owners: string[][] = [];
    focus.subscribe((o) => owners.push(o));
    focus.request('speech');
    expect(g).toEqual(['ducked']);
    expect(owners.at(-1)).toEqual(['music', 'game', 'speech']);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
