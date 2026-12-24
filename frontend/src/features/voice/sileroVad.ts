import type { InferenceSession, Tensor } from 'onnxruntime-web';
import { TARGET_RATE } from './wav';

/**
 * A trained voice activity detector (Silero VAD v4, MIT, the copy shipped with openWakeWord)
 * on onnxruntime-web: it tells speech from noise much better than a volume threshold, so a
 * recording ends when the person stops talking, not when the room gets quiet, and a press
 * with nothing said is not sent to the speech-to-text service. It runs on the screen, in
 * WebAssembly; nothing leaves the device. Without the model file the recorder keeps the
 * energy detector (vad.ts), so this is an improvement, never a requirement.
 */

/** Silero v4 takes 512, 1024 or 1536 samples at 16 kHz; 512 = 32 ms. */
export const VAD_FRAME = 512;
export const VAD_MODEL_URL = 'models/wakeword/silero_vad.onnx';
/** Speech probability above which a frame counts as speech (Silero's recommended 0.5). */
export const SPEECH_PROB = 0.5;

/**
 * One recording's view of the model: its own recurrent state, frames in order. Silero is a
 * recurrent network, so a stream must never see another recording's frames, and a late
 * inference of an old recording can only touch its own (discarded) stream.
 */
export interface VadStream {
  /** Speech probability (0..1) of one 512-sample frame at 16 kHz. Frames must be in order. */
  prob(frame: Float32Array): Promise<number>;
}

export interface VadModel {
  /** A new stream with a fresh recurrent state (one per recording). */
  open(): VadStream;
  dispose(): Promise<void>;
}

type Ort = typeof import('onnxruntime-web');

export async function createSileroVad(
  bytes: ArrayBuffer | Uint8Array,
  ort?: Ort,
): Promise<VadModel> {
  let rt: Ort;
  if (ort) {
    rt = ort;
  } else {
    rt = await import('onnxruntime-web/wasm');
    rt.env.wasm.numThreads = 1; // tiny model; threads need cross-origin isolation
  }
  const session: InferenceSession = await rt.InferenceSession.create(
    bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes),
    { executionProviders: ['wasm'] },
  );
  const sr = new rt.Tensor('int64', BigInt64Array.from([BigInt(TARGET_RATE)]), []);
  const zeros = () => new rt.Tensor('float32', new Float32Array(2 * 64), [2, 1, 64]);
  // One inference at a time across all streams: a session must not run concurrently.
  let busy: Promise<unknown> = Promise.resolve();
  const serialized = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = busy.then(fn, fn);
    busy = next.catch(() => undefined);
    return next;
  };

  return {
    open() {
      let h: Tensor = zeros();
      let c: Tensor = zeros();
      return {
        prob: (frame) =>
          serialized(async () => {
            const out = await session.run({
              input: new rt.Tensor('float32', frame, [1, frame.length]),
              sr,
              h,
              c,
            });
            h = out.hn as Tensor;
            c = out.cn as Tensor;
            return ((out.output as Tensor).data as Float32Array)[0] ?? 0;
          }),
      };
    },
    dispose: () => session.release(),
  };
}

/**
 * Streams microphone audio (any rate ≥ 16 kHz, in whatever chunk sizes the audio thread
 * gives) into 512-sample frames at 16 kHz, averaging like `downsample`.
 */
export class VadFramer {
  private readonly ratio: number;
  private pos = 0; // position of the next output sample, in input samples
  private carry = new Float32Array(0);
  private frame = new Float32Array(VAD_FRAME);
  private filled = 0;

  constructor(inputRate: number) {
    if (inputRate < TARGET_RATE) throw new Error(`cannot upsample ${inputRate} → 16000`);
    this.ratio = inputRate / TARGET_RATE;
  }

  /** Feed a chunk; returns the frames completed by it (each a fresh array). */
  push(chunk: Float32Array): Float32Array[] {
    const input = new Float32Array(this.carry.length + chunk.length);
    input.set(this.carry);
    input.set(chunk, this.carry.length);
    const frames: Float32Array[] = [];
    let pos = this.pos;
    while (pos + this.ratio <= input.length) {
      const start = Math.floor(pos);
      const end = Math.max(start + 1, Math.floor(pos + this.ratio));
      let sum = 0;
      for (let j = start; j < end; j++) sum += input[j] ?? 0;
      this.frame[this.filled++] = sum / (end - start);
      if (this.filled === VAD_FRAME) {
        frames.push(this.frame);
        this.frame = new Float32Array(VAD_FRAME);
        this.filled = 0;
      }
      pos += this.ratio;
    }
    const keep = Math.floor(pos);
    this.carry = input.slice(keep);
    this.pos = pos - keep;
    return frames;
  }
}

/** After a failed load, wait this long before trying again (a missing file, a hiccup). */
export const VAD_RETRY_MS = 30_000;

let shared: Promise<VadModel | null> | null = null;
let failedAt = -Infinity;

/**
 * The VAD, loaded once and kept (a 1.8 MB model). Resolves to null when the model file or
 * WebAssembly is missing; the caller then keeps the energy detector. A failed load is not
 * remembered forever: after `VAD_RETRY_MS` the next recording tries again (once).
 */
export function loadSharedVad(
  fetcher: (url: string) => Promise<Response> = (url) => fetch(url),
  create: (bytes: ArrayBuffer) => Promise<VadModel> = createSileroVad,
  now: () => number = () => performance.now(),
): Promise<VadModel | null> {
  if (!shared && now() - failedAt < VAD_RETRY_MS) return Promise.resolve(null);
  shared ??= (async () => {
    try {
      const res = await fetcher(VAD_MODEL_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await create(await res.arrayBuffer());
    } catch {
      failedAt = now();
      shared = null; // retry later, not on every frame
      return null;
    }
  })();
  return shared;
}

/** Tests only. */
export function resetSharedVad(): void {
  shared = null;
  failedAt = -Infinity;
}
