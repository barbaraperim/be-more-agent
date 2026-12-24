import { describe, expect, it } from 'vitest';
import { AudioFocus, type FocusState } from '../audio/focus';
import { startMusicFocusBridge } from './focusBridge';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('music focus bridge', () => {
  it('forwards duck, suspend and restore to the backend, in order', async () => {
    const focus = new AudioFocus();
    const sent: FocusState[] = [];
    const stop = startMusicFocusBridge(focus, async (s) => sent.push(s));
    const speech = focus.request('speech');
    await flush();
    const rhythm = focus.request('rhythm'); // a rhythm song while BMO talks
    await flush();
    rhythm.release();
    await flush();
    speech.release();
    await flush();
    expect(sent).toEqual(['ducked', 'suspended', 'ducked', 'active']);
    stop();
  });

  it('coalesces quick changes: only the latest state is sent after a slow request', async () => {
    const focus = new AudioFocus();
    const sent: FocusState[] = [];
    let release: () => void = () => undefined;
    const stop = startMusicFocusBridge(focus, (s) => {
      sent.push(s);
      return new Promise<void>((r) => (release = r));
    });
    const a = focus.request('speech'); // ducked (in flight)
    a.release(); // active
    const b = focus.request('microphone'); // ducked
    b.release(); // active
    const c = focus.request('rhythm'); // suspended
    release();
    await flush();
    release();
    await flush();
    expect(sent).toEqual(['ducked', 'suspended']);
    c.release();
    release();
    await flush();
    release();
    await flush();
    expect(sent.at(-1)).toBe('active');
    stop();
  });

  it('gives the music back when the screen goes away', async () => {
    const focus = new AudioFocus();
    const sent: FocusState[] = [];
    const stop = startMusicFocusBridge(focus, async (s) => sent.push(s));
    focus.request('speech');
    await flush();
    stop();
    expect(sent).toEqual(['ducked', 'active']);
  });
});
