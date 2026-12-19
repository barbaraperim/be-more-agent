import { DEFAULT_VAD, EndOfSpeechDetector, type VadDecision, type VadOptions } from './vad';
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
}

export class MicRecorder {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private chunks: Float32Array[] = [];
  private detector: EndOfSpeechDetector | null = null;
  private autoStopped = false;

  get active(): boolean {
    return this.stream !== null;
  }

  get heardSpeech(): boolean {
    return this.detector?.heardSpeech ?? false;
  }

  async start(options: RecorderOptions = {}): Promise<void> {
    if (this.active) return;
    if (!window.isSecureContext) throw new MicError('insecure', 'not a secure context');
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === 'undefined') {
      throw new MicError('unsupported', 'getUserMedia/AudioWorklet unavailable');
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia(micConstraints(options.deviceId));
      this.ctx = new AudioContext();
      const url = URL.createObjectURL(new Blob([TAP_WORKLET], { type: 'text/javascript' }));
      try {
        await this.ctx.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      const source = this.ctx.createMediaStreamSource(this.stream);
      this.node = new AudioWorkletNode(this.ctx, 'bmo-tap');
      this.chunks = [];
      this.autoStopped = false;
      this.detector = new EndOfSpeechDetector({ ...DEFAULT_VAD, ...options.vad });
      const started = performance.now();
      this.node.port.onmessage = (e: MessageEvent<Float32Array>) => {
        this.chunks.push(e.data);
        const level = rms(e.data);
        options.onLevel?.(level);
        const decision = this.detector?.push(level, performance.now() - started) ?? 'continue';
        if (decision !== 'continue' && !this.autoStopped) {
          this.autoStopped = true;
          options.onAutoStop?.(decision);
        }
      };
      source.connect(this.node);
      // Not connected to the speakers: BMO must not hear itself.
    } catch (err) {
      this.release();
      throw micErrorFrom(err);
    }
  }

  /** Stop and return the recording as 16 kHz mono WAV. */
  async stop(): Promise<Blob> {
    const rate = this.ctx?.sampleRate ?? TARGET_RATE;
    const samples = downsample(concat(this.chunks), rate, TARGET_RATE);
    this.release();
    return new Blob([encodeWav(samples, TARGET_RATE)], { type: 'audio/wav' });
  }

  abort(): void {
    this.release();
  }

  private release(): void {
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
