import { describe, expect, it } from 'vitest';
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
});
