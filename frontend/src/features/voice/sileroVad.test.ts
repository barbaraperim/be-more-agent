import { afterEach, describe, expect, it } from 'vitest';
import { loadSharedVad, resetSharedVad, VAD_FRAME, VAD_RETRY_MS, VadFramer } from './sileroVad';
import { DEFAULT_VAD, EndOfSpeechDetector } from './vad';

describe('VadFramer', () => {
  it('turns 48 kHz chunks of any size into 512-sample frames at 16 kHz', () => {
    const framer = new VadFramer(48_000);
    const frames: Float32Array[] = [];
    // One second of a constant signal, in awkward 128-sample chunks.
    for (let i = 0; i < 48_000; i += 128)
      frames.push(...framer.push(new Float32Array(128).fill(0.25)));
    expect(frames).toHaveLength(Math.floor(16_000 / VAD_FRAME)); // 31 full frames
    expect(frames.every((f) => f.length === VAD_FRAME)).toBe(true);
    expect(frames[3]?.[100]).toBeCloseTo(0.25);
  });

  it('handles rates that are not a multiple of 16 kHz (44.1 kHz)', () => {
    const framer = new VadFramer(44_100);
    let count = 0;
    for (let i = 0; i < 44_100 * 2; i += 441) count += framer.push(new Float32Array(441)).length;
    expect(count).toBe(Math.floor(32_000 / VAD_FRAME)); // 2 s → 62 frames
  });
});

describe('EndOfSpeechDetector with the trained VAD', () => {
  it('ignores loud noise once the trained VAD decides', () => {
    const d = new EndOfSpeechDetector(DEFAULT_VAD);
    for (let t = 0; t < 300; t += 10) d.push(0.001, t); // calibrate on a quiet room
    d.push(0.5, 400); // a door slam: the level detector would call it speech
    expect(d.heardSpeech).toBe(true);
    d.pushSpeech(false, 420); // the trained VAD says: not speech
    expect(d.heardSpeech).toBe(false);
    expect(d.usingTrainedVad).toBe(true);
    expect(d.push(0.6, 500)).toBe('continue'); // loud again, still not speech
    expect(d.heardSpeech).toBe(false);
  });

  it('ends after the silence that follows speech', () => {
    const d = new EndOfSpeechDetector({ ...DEFAULT_VAD, silenceMs: 1000 });
    expect(d.pushSpeech(true, 500)).toBe('continue');
    expect(d.pushSpeech(false, 1400)).toBe('continue');
    expect(d.pushSpeech(false, 1500)).toBe('end');
  });

  it('keeps speech the trained VAD heard when it falls back to the level', () => {
    const d = new EndOfSpeechDetector(DEFAULT_VAD);
    for (let t = 0; t < 300; t += 10) d.push(0.001, t); // quiet room, quiet speaker
    d.pushSpeech(true, 600); // Silero heard soft speech the level never crossed
    d.fallBackToLevel(); // ...then Silero broke
    expect(d.heardSpeech).toBe(true);
    expect(d.usingTrainedVad).toBe(false);
    expect(d.push(0.001, 1000)).toBe('continue');
    expect(d.push(0.001, 1900)).toBe('end'); // silence after it still ends the recording
  });

  it('falls back to the level verdict if the VAD could not catch up', () => {
    const d = new EndOfSpeechDetector(DEFAULT_VAD);
    for (let t = 0; t < 300; t += 10) d.push(0.001, t);
    d.push(0.3, 800); // the person spoke (level)
    d.pushSpeech(false, 32); // the VAD has only judged the first frame so far
    expect(d.heardSpeech).toBe(false);
    d.fallBackToLevel();
    expect(d.heardSpeech).toBe(true); // never drop speech because a model was slow
  });
});

describe('loadSharedVad', () => {
  afterEach(() => resetSharedVad());

  it('is null when the model file is missing (the level detector stays)', async () => {
    const vad = await loadSharedVad(async () => new Response('nope', { status: 404 }));
    expect(vad).toBeNull();
  });

  it('loads once and shares the model', async () => {
    let created = 0;
    const fake = { open: () => ({ prob: async () => 0 }), dispose: async () => undefined };
    const fetcher = async () => new Response(new Uint8Array([1, 2, 3]));
    const create = async () => {
      created += 1;
      return fake;
    };
    expect(await loadSharedVad(fetcher, create)).toBe(fake);
    expect(await loadSharedVad(fetcher, create)).toBe(fake);
    expect(created).toBe(1);
  });

  it('is null when the model cannot be opened', async () => {
    const vad = await loadSharedVad(
      async () => new Response(new Uint8Array([1])),
      async () => {
        throw new Error('bad onnx');
      },
    );
    expect(vad).toBeNull();
  });

  it('retries a failed load once the cooldown has passed (not on every recording)', async () => {
    let now = 0;
    let fetches = 0;
    let fail = true;
    const fetcher = async () => {
      fetches += 1;
      if (fail) throw new TypeError('network');
      return new Response(new Uint8Array([1]));
    };
    const model = { open: () => ({ prob: async () => 0 }), dispose: async () => undefined };
    const create = async () => model;
    expect(await loadSharedVad(fetcher, create, () => now)).toBeNull();
    now = VAD_RETRY_MS - 1;
    expect(await loadSharedVad(fetcher, create, () => now)).toBeNull();
    expect(fetches).toBe(1); // still cooling down
    fail = false;
    now = VAD_RETRY_MS + 1;
    expect(await loadSharedVad(fetcher, create, () => now)).toBe(model);
    expect(fetches).toBe(2);
  });
});
