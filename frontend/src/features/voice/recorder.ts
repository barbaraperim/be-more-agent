import { DEFAULT_VAD, EndOfSpeechDetector, type VadDecision, type VadOptions } from './vad';
import {
  SPEECH_PROB,
  VAD_FRAME,
  VadFramer,
  loadSharedVad,
  type VadModel,
  type VadStream,
} from './sileroVad';
import { TARGET_RATE, concat, downsample, encodeWav, rms } from './wav';

/**
 * Push-to-talk recording with the browser microphone (getUserMedia + AudioWorklet).
 * The microphone is opened only between `start()` and `stop()`/`abort()` and released
 * right after: nothing listens in the background, and nothing is stored.
 */

export type MicErrorReason = 'insecure' | 'unsupported' | 'denied' | 'missing' | 'busy' | 'failed';

export class MicError extends Error {
  constructor(
    readonly reason: MicErrorReason,
    message: string,
  ) {
    super(message);
    this.name = 'MicError';
  }
}

/** BMO's words for each microphone problem (pt-BR, shown on the screen). */
export const MIC_ERROR_LINES: Record<MicErrorReason, string> = {
  insecure: 'BMO só consegue ouvir em uma página segura (localhost ou HTTPS).',
  unsupported: 'Este navegador não deixa o BMO usar o microfone.',
  denied:
    'BMO não tem permissão para usar o microfone. Dá para liberar nas configurações do navegador.',
  missing: 'BMO não encontrou nenhum microfone. Ele está conectado?',
  busy: 'O microfone está sendo usado por outro programa.',
  failed: 'BMO não conseguiu ligar o microfone. Vamos tentar de novo?',
};

export function micErrorFrom(err: unknown): MicError {
  if (err instanceof MicError) return err;
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return new MicError('denied', 'permission denied');
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return new MicError('missing', 'no microphone');
  }
  if (name === 'NotReadableError' || name === 'AbortError') return new MicError('busy', 'in use');
  return new MicError('failed', err instanceof Error ? err.message : String(err));
}

// Copies microphone frames to the main thread. Inline, so no extra file must be served.
export const TAP_WORKLET = `
class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor('bmo-tap', Tap);
`;

/** The microphone as BMO opens it (mono; the browser's echo cancellation and cleanup). */
export function micConstraints(deviceId?: string | null): MediaStreamConstraints {
  return {
    audio: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  };
}

export interface RecorderOptions {
  deviceId?: string | null;
  vad?: Partial<VadOptions>;
  onLevel?: (level: number) => void;
  /** End of speech, silence or the time limit was reached (the caller then stops). */
  onAutoStop?: (why: Exclude<VadDecision, 'continue'>) => void;
  /** The trained VAD (Silero), or null to keep the level detector. Default: shared copy. */
  loadVad?: () => Promise<VadModel | null>;
  /** The trained VAD gave up for this recording (failed or fell behind): diagnostics. */
  onVadFallback?: (why: 'failed' | 'behind') => void;
}

/**
 * Frames waiting for the trained VAD before it is declared too slow for this recording
 * (~1 s of audio). Silero is recurrent, so frames cannot be skipped: past this point the
 * level detector takes over, and the audio itself is kept in full either way.
 */
export const MAX_VAD_BACKLOG = 32;

/** Thrown by `start()` when `abort()`/`stop()` came while the microphone was opening. */
export class MicCancelled extends Error {
  constructor() {
    super('cancelled while opening');
    this.name = 'MicCancelled';
  }
}

export class MicRecorder {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private chunks: Float32Array[] = [];
  private detector: EndOfSpeechDetector | null = null;
  private autoStopped = false;
  private generation = 0;
  private opening = false;
  /** Resolves when the trained VAD has judged every frame so far. */
  private vadDrained: () => Promise<void> = () => Promise.resolve();

  get active(): boolean {
    return this.stream !== null;
  }

  /** The microphone is being opened (permission prompt, device start). */
  get starting(): boolean {
    return this.opening;
  }

  get heardSpeech(): boolean {
    return this.detector?.heardSpeech ?? false;
  }

  /** True once the trained VAD (Silero) decides when speech ends. */
  get usingTrainedVad(): boolean {
    return this.detector?.usingTrainedVad ?? false;
  }

  async start(options: RecorderOptions = {}): Promise<void> {
    if (this.active || this.opening) return;
    if (!window.isSecureContext) throw new MicError('insecure', 'not a secure context');
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === 'undefined') {
      throw new MicError('unsupported', 'getUserMedia/AudioWorklet unavailable');
    }
    // abort()/stop() bump the generation: anything opened after that is closed right away.
    const generation = ++this.generation;
    const cancelled = () => this.generation !== generation;
    this.opening = true;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia(micConstraints(options.deviceId));
      if (cancelled()) throw new MicCancelled();
      ctx = new AudioContext();
      const url = URL.createObjectURL(new Blob([TAP_WORKLET], { type: 'text/javascript' }));
      try {
        await ctx.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      if (cancelled()) throw new MicCancelled();
      this.stream = stream;
      this.ctx = ctx;
      const source = ctx.createMediaStreamSource(stream);
      this.node = new AudioWorkletNode(ctx, 'bmo-tap');
      this.chunks = [];
      this.autoStopped = false;
      const detector = new EndOfSpeechDetector({ ...DEFAULT_VAD, ...options.vad });
      this.detector = detector;
      const live = () => this.generation === generation && this.detector === detector;
      const decide = (decision: VadDecision) => {
        if (decision !== 'continue' && !this.autoStopped && live()) {
          this.autoStopped = true;
          options.onAutoStop?.(decision);
        }
      };

      // The trained VAD, once loaded, judges the audio in 32 ms frames, from the start of
      // the recording (the chunks kept so far are replayed), in order, one at a time, with
      // a recurrent state of its own. If it fails or falls behind, the level detector takes
      // over for the rest of this recording (and keeps what was heard so far).
      let stream_: VadStream | null = null;
      let framer: VadFramer | null = null;
      let vadFrames = 0;
      let backlog = 0;
      let queue: Promise<void> = Promise.resolve();
      const giveUp = (why: 'failed' | 'behind') => {
        if (!stream_) return;
        stream_ = null;
        framer = null;
        if (!live()) return;
        detector.fallBackToLevel();
        options.onVadFallback?.(why);
      };
      const feedVad = (chunk: Float32Array) => {
        if (!stream_ || !framer) return;
        const vad = stream_;
        for (const frame of framer.push(chunk)) {
          if (backlog >= MAX_VAD_BACKLOG) {
            giveUp('behind');
            return;
          }
          backlog += 1;
          queue = queue.then(async () => {
            try {
              if (!live() || stream_ !== vad) return;
              const p = await vad.prob(frame);
              if (!live() || stream_ !== vad) return;
              vadFrames += 1;
              decide(
                detector.pushSpeech(p >= SPEECH_PROB, (vadFrames * VAD_FRAME * 1000) / TARGET_RATE),
              );
            } catch {
              if (stream_ === vad) giveUp('failed');
            } finally {
              backlog -= 1;
            }
          });
        }
      };
      this.vadDrained = () => queue;
      const rate = ctx.sampleRate;
      void (options.loadVad ?? (() => loadSharedVad()))()
        .then((model) => {
          if (!model || !live()) return;
          stream_ = model.open();
          framer = new VadFramer(rate);
          for (const chunk of this.chunks) feedVad(chunk);
        })
        .catch(() => undefined); // no model: the level detector it is

      const started = performance.now();
      this.node.port.onmessage = (e: MessageEvent<Float32Array>) => {
        if (!live()) return;
        this.chunks.push(e.data);
        const level = rms(e.data);
        options.onLevel?.(level);
        decide(detector.push(level, performance.now() - started));
        feedVad(e.data);
      };
      source.connect(this.node);
      // Not connected to the speakers: BMO must not hear itself.
    } catch (err) {
      // Close what this attempt opened, even if it was never handed to the recorder.
      for (const track of stream?.getTracks() ?? []) track.stop();
      if (ctx && ctx !== this.ctx) void ctx.close().catch(() => undefined);
      if (!cancelled()) this.release();
      if (err instanceof MicCancelled) throw err;
      throw micErrorFrom(err);
    } finally {
      this.opening = false;
    }
  }

  /** Stop and return the recording as 16 kHz mono WAV. */
  async stop(): Promise<Blob> {
    const rate = this.ctx?.sampleRate ?? TARGET_RATE;
    if (this.detector?.usingTrainedVad) {
      // Let the VAD judge the last frames (a few ms); if it is still behind, the level
      // detector decides whether anything was said.
      const caughtUp = await Promise.race([
        this.vadDrained().then(() => true),
        new Promise<boolean>((r) => setTimeout(() => r(false), 400)),
      ]);
      if (!caughtUp) this.detector.fallBackToLevel();
    }
    const samples = downsample(concat(this.chunks), rate, TARGET_RATE);
    this.release();
    return new Blob([encodeWav(samples, TARGET_RATE)], { type: 'audio/wav' });
  }

  /** Discard the recording; also cancels a `start()` still opening the microphone. */
  abort(): void {
    this.release();
  }

  private release(): void {
    this.generation += 1; // pending VAD frames of this recording are dropped
    this.node?.port.close();
    this.node?.disconnect();
    this.node = null;
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.chunks = [];
  }
}

/** Microphones the user can choose from (labels appear after the first permission). */
export async function listMicrophones(): Promise<{ id: string; label: string }[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === 'audioinput')
    .map((d, i) => ({ id: d.deviceId, label: d.label || `Microfone ${i + 1}` }));
}
