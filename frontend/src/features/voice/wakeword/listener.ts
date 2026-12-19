import { MicError, TAP_WORKLET, micConstraints, micErrorFrom } from '../recorder';
import { createWakeModels } from './onnx';
import { CHUNK, Resampler, WAKE_RATE, WakeWordPipeline, type WakeModels } from './pipeline';

/**
 * Listens for "Hey BMO" on the screen (milestone 5). The microphone audio goes only to the
 * wake word models running here, in WebAssembly: nothing is recorded, stored or sent. When
 * the score passes the threshold the listener reports it once and the caller closes it and
 * opens the normal (hands-free) recording.
 */

/** Where the models are served from (frontend/public/models/wakeword, not in git). */
export const WAKE_MODEL_DIR = 'models/wakeword/';
/** The real wake word first; "Hey Jarvis" (openWakeWord's pretrained model) as a stand-in. */
export const WAKE_MODELS = [
  { file: 'hey_bimo.onnx', label: 'Hey BMO' },
  { file: 'hey_jarvis_v0.1.onnx', label: 'Hey Jarvis (provisório)' },
] as const;
export const DEFAULT_WAKE_THRESHOLD = 0.5;
/** More audio than this waiting for the models (a slow device): drop the oldest. */
const MAX_BACKLOG = WAKE_RATE * 2;

export class WakeModelMissing extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WakeModelMissing';
  }
}

export interface LoadedWakeModels {
  models: WakeModels;
  label: string;
}

/** Download the models once per page (a few MB, cached by the browser). */
let loaded: Promise<LoadedWakeModels> | null = null;

export function loadWakeModels(fetcher: typeof fetch = fetch): Promise<LoadedWakeModels> {
  loaded ??= (async () => {
    const get = async (file: string): Promise<ArrayBuffer | null> => {
      const res = await fetcher(WAKE_MODEL_DIR + file).catch(() => null);
      // The dev server answers missing files with index.html: that is not a model.
      if (!res?.ok || (res.headers.get('content-type') ?? '').includes('text/html')) return null;
      return res.arrayBuffer();
    };
    let wakeword: ArrayBuffer | null = null;
    let label = '';
    for (const m of WAKE_MODELS) {
      wakeword = await get(m.file);
      if (wakeword) {
        label = m.label;
        break;
      }
    }
    const [melspectrogram, embedding] = await Promise.all([
      get('melspectrogram.onnx'),
      get('embedding_model.onnx'),
    ]);
    if (!wakeword || !melspectrogram || !embedding) {
      throw new WakeModelMissing('wake word models not found (scripts/fetch-wakeword-models.sh)');
    }
    return { models: await createWakeModels({ melspectrogram, embedding, wakeword }), label };
  })();
  // A failed load can be retried later (the files may be added meanwhile).
  loaded.catch(() => {
    loaded = null;
  });
  return loaded;
}

export interface WakeListenerOptions {
  deviceId?: string | null;
  /** Read on every chunk, so the dashboard slider applies at once. */
  threshold: () => number;
  onWake: (score: number) => void;
  /** Every 80 ms (dashboard meter). */
  onScore?: (score: number) => void;
  /** The audio could not be processed (a model error): the listener is closed. */
  onError?: (err: unknown) => void;
}

export class WakeWordListener {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private queue: Float32Array[] = [];
  private queued = 0;
  private busy = false;
  private woke = false;

  constructor(private readonly pipeline: WakeWordPipeline) {}

  get active(): boolean {
    return this.stream !== null;
  }

  async start(options: WakeListenerOptions): Promise<void> {
    if (this.active) return;
    if (!window.isSecureContext) throw new MicError('insecure', 'not a secure context');
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === 'undefined') {
      throw new MicError('unsupported', 'getUserMedia/AudioWorklet unavailable');
    }
    this.pipeline.reset();
    this.woke = false;
    try {
      await this.pipeline.init();
      this.stream = await navigator.mediaDevices.getUserMedia(micConstraints(options.deviceId));
      this.ctx = new AudioContext();
      const url = URL.createObjectURL(new Blob([TAP_WORKLET], { type: 'text/javascript' }));
      try {
        await this.ctx.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      const resampler = new Resampler(this.ctx.sampleRate);
      const source = this.ctx.createMediaStreamSource(this.stream);
      this.node = new AudioWorkletNode(this.ctx, 'bmo-tap');
      this.node.port.onmessage = (e: MessageEvent<Float32Array>) => {
        const pcm = resampler.push(e.data).map((v) => Math.max(-1, Math.min(1, v)) * 32767);
        this.enqueue(pcm, options);
      };
      source.connect(this.node); // not to the speakers
    } catch (err) {
      this.stop();
      throw micErrorFrom(err);
    }
  }

  stop(): void {
    this.node?.port.close();
    this.node?.disconnect();
    this.node = null;
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.queue = [];
    this.queued = 0;
  }

  private enqueue(pcm: Float32Array, options: WakeListenerOptions): void {
    if (!this.active || this.woke) return;
    this.queue.push(pcm);
    this.queued += pcm.length;
    while (this.queued > MAX_BACKLOG && this.queue.length > 1) {
      this.queued -= this.queue.shift()?.length ?? 0;
    }
    if (!this.busy && this.queued >= CHUNK) void this.drain(options);
  }

  /** Feed the waiting audio to the models, one batch at a time. */
  private async drain(options: WakeListenerOptions): Promise<void> {
    this.busy = true;
    try {
      while (this.active && !this.woke && this.queued >= CHUNK) {
        const batch = this.queue;
        this.queue = [];
        this.queued = 0;
        for (const pcm of batch) {
          for (const score of await this.pipeline.push(pcm)) {
            options.onScore?.(score);
            if (score >= options.threshold() && this.active && !this.woke) {
              this.woke = true;
              options.onWake(score);
              return;
            }
          }
        }
      }
    } catch (err) {
      this.stop();
      options.onError?.(err);
    } finally {
      this.busy = false;
    }
  }
}
