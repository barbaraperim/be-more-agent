/**
 * MicRecorder with a fake microphone, AudioContext and worklet: the trained VAD's fallback,
 * backpressure, recurrent state per recording, and cancelling while the mic opens.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_VAD_BACKLOG, MicCancelled, MicRecorder } from './recorder';
import type { VadModel } from './sileroVad';

const RATE = 16_000;

class FakeTrack {
  stopped = false;
  stop() {
    this.stopped = true;
  }
}

let tracks: FakeTrack[] = [];
let contexts: FakeContext[] = [];
let nodes: FakeNode[] = [];
let micGate: Promise<void> = Promise.resolve();

class FakeContext {
  sampleRate = RATE;
  closed = false;
  audioWorklet = { addModule: async () => undefined };
  constructor() {
    contexts.push(this);
  }
  createMediaStreamSource() {
    return { connect: () => undefined };
  }
  async close() {
    this.closed = true;
  }
}

class FakeNode {
  port = { onmessage: null as ((e: { data: Float32Array }) => void) | null, close: () => {} };
  constructor() {
    nodes.push(this);
  }
  disconnect() {}
}

/** Audio time: the clock advances with the audio fed (as it does with a real microphone). */
let clock = 0;

/** Push `ms` of audio at a constant level into the newest recording. */
function feed(ms: number, level: number) {
  const node = nodes[nodes.length - 1]!;
  const samples = (RATE * ms) / 1000;
  for (let i = 0; i < samples; i += 512) {
    clock += (512 * 1000) / RATE;
    node.port.onmessage?.({ data: new Float32Array(512).fill(level) });
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  clock = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  tracks = [];
  contexts = [];
  nodes = [];
  micGate = Promise.resolve();
  vi.stubGlobal('window', { isSecureContext: true });
  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia: async () => {
        await micGate;
        const t = new FakeTrack();
        tracks.push(t);
        return { getTracks: () => [t] };
      },
    },
  });
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('AudioWorkletNode', FakeNode);
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A model whose streams record which frames they saw; `answer` decides each frame. */
function fakeModel(answer: (n: number, streamId: number) => Promise<number> | number): VadModel & {
  opened: number;
} {
  const m = {
    opened: 0,
    open() {
      const id = ++m.opened;
      let n = 0;
      return { prob: async () => answer(n++, id) };
    },
    dispose: async () => undefined,
  };
  return m;
}

describe('MicRecorder', () => {
  it('falls back to the level detector when Silero fails mid-recording', async () => {
    const fallbacks: string[] = [];
    let autoStop: string | null = null;
    const model = fakeModel((n) => {
      if (n >= 5) throw new Error('wasm crashed');
      return 0.9; // speech
    });
    const rec = new MicRecorder();
    await rec.start({
      loadVad: async () => model,
      onVadFallback: (why) => fallbacks.push(why),
      onAutoStop: (why) => (autoStop = why),
      vad: { silenceMs: 500 },
    });
    await flush();
    feed(320, 0.001); // quiet room: only Silero hears the (soft) speech
    await flush();
    await flush();
    expect(fallbacks).toEqual(['failed']);
    expect(rec.usingTrainedVad).toBe(false);
    expect(rec.heardSpeech).toBe(true); // what Silero heard before failing is kept
    feed(800, 0.001); // silence after the speech still ends the recording
    expect(autoStop).toBe('end');
    const wav = await rec.stop();
    expect(wav.size).toBeGreaterThan(44); // the audio itself is intact
  });

  it('gives up on Silero when it falls too far behind (backpressure), keeping the audio', async () => {
    const fallbacks: string[] = [];
    let release: () => void = () => undefined;
    const stuck = new Promise<number>((r) => (release = () => r(0)));
    const model = fakeModel(() => stuck); // never answers in time
    const rec = new MicRecorder();
    await rec.start({ loadVad: async () => model, onVadFallback: (w) => fallbacks.push(w) });
    await flush();
    feed(((MAX_VAD_BACKLOG + 8) * 512 * 1000) / RATE, 0.3);
    expect(fallbacks).toEqual(['behind']);
    expect(rec.usingTrainedVad).toBe(false);
    expect(rec.heardSpeech).toBe(true); // the level detector heard the loud audio
    release();
    const wav = await rec.stop();
    // 44-byte header + 16-bit samples for everything that was fed.
    expect(wav.size).toBe(44 + (MAX_VAD_BACKLOG + 8) * 512 * 2);
  });

  it('gives every recording a fresh stream: a late inference cannot leak into the next', async () => {
    let lateAnswer: (p: number) => void = () => undefined;
    const seenBy: number[] = [];
    const model = fakeModel((_n, id) => {
      seenBy.push(id);
      if (id === 1) return new Promise<number>((r) => (lateAnswer = r));
      return 0.1;
    });
    const rec = new MicRecorder();
    await rec.start({ loadVad: async () => model });
    await flush();
    feed(32, 0.001);
    rec.abort(); // first recording ends with an inference in flight
    await rec.start({ loadVad: async () => model });
    await flush();
    lateAnswer(0.99); // the old answer arrives now
    feed(64, 0.001);
    await flush();
    await flush();
    expect(model.opened).toBe(2);
    expect(rec.heardSpeech).toBe(false); // the stale "speech" never reached the new one
    expect(seenBy.filter((id) => id === 2).length).toBeGreaterThan(0);
    rec.abort();
  });

  it('closes the microphone if aborted while it was opening', async () => {
    let open: () => void = () => undefined;
    micGate = new Promise((r) => (open = r));
    const rec = new MicRecorder();
    const starting = rec.start({ loadVad: async () => null });
    expect(rec.starting).toBe(true);
    rec.abort();
    open();
    await expect(starting).rejects.toBeInstanceOf(MicCancelled);
    expect(tracks).toHaveLength(1);
    expect(tracks[0]!.stopped).toBe(true); // nothing left listening
    expect(rec.active).toBe(false);
    expect(rec.starting).toBe(false);
  });

  it('ignores a second start while the first is still opening', async () => {
    let open: () => void = () => undefined;
    micGate = new Promise((r) => (open = r));
    const rec = new MicRecorder();
    const first = rec.start({ loadVad: async () => null });
    await rec.start({ loadVad: async () => null }); // returns at once
    open();
    await first;
    expect(tracks).toHaveLength(1);
    rec.abort();
    expect(tracks[0]!.stopped).toBe(true);
  });

  it('consecutive recordings each start clean', async () => {
    const rec = new MicRecorder();
    for (let i = 0; i < 3; i++) {
      await rec.start({ loadVad: async () => null });
      feed(400, i === 1 ? 0.3 : 0.001);
      const heard = (await rec.stop(), rec.heardSpeech);
      expect(heard).toBe(i === 1);
      expect(rec.active).toBe(false);
    }
    expect(contexts.every((c) => c.closed)).toBe(true);
    expect(tracks.every((t) => t.stopped)).toBe(true);
  });

  it('stop() while opening sends nothing and releases the microphone', async () => {
    let open: () => void = () => undefined;
    micGate = new Promise((r) => (open = r));
    const rec = new MicRecorder();
    const starting = rec.start({ loadVad: async () => null });
    const wav = await rec.stop();
    expect(rec.heardSpeech).toBe(false);
    expect(wav.size).toBe(44); // an empty WAV: the controller will not upload it
    open();
    await expect(starting).rejects.toBeInstanceOf(MicCancelled);
    expect(tracks[0]!.stopped).toBe(true);
  });
});
