/**
 * Energy-based end-of-speech detection for push-to-talk (a simple voice activity detector).
 * It only decides when a recording the user started should stop: nothing listens unless a
 * button was pressed. A trained VAD (e.g. Silero) can replace it in milestone 5.
 */

export interface VadOptions {
  /** Silence after speech that ends the recording. */
  silenceMs: number;
  /** No speech at all within this time: give up. */
  noSpeechMs: number;
  /** Hard limit (mirrors BMO_STT_MAX_SECONDS). */
  maxMs: number;
  /** Minimum level counted as speech, whatever the noise floor. */
  minThreshold: number;
  /**
   * Maximum threshold: people often start talking as they press the button, so the
   * "noise" calibration may be their voice; the threshold must not climb above speech.
   */
  maxThreshold: number;
}

export const DEFAULT_VAD: VadOptions = {
  silenceMs: 1200,
  noSpeechMs: 6000,
  maxMs: 15_000,
  minThreshold: 0.02,
  maxThreshold: 0.1,
};

export type VadDecision = 'continue' | 'end' | 'no_speech' | 'max';

export class EndOfSpeechDetector {
  private start: number | null = null;
  private lastVoice: number | null = null;
  private floor = 0;
  private frames = 0;

  constructor(private readonly options: VadOptions = DEFAULT_VAD) {}

  get heardSpeech(): boolean {
    return this.lastVoice !== null;
  }

  /** Feed one frame's level (RMS, 0..1) at time `t` (ms). */
  push(level: number, t: number): VadDecision {
    const o = this.options;
    this.start ??= t;
    const elapsed = t - this.start;
    // The first ~300 ms calibrate the background noise.
    if (elapsed < 300) {
      this.floor = (this.floor * this.frames + level) / (this.frames + 1);
      this.frames += 1;
    }
    const threshold = Math.min(o.maxThreshold, Math.max(o.minThreshold, this.floor * 3));
    if (level >= threshold) this.lastVoice = t;

    if (elapsed >= o.maxMs) return 'max';
    if (this.lastVoice === null) return elapsed >= o.noSpeechMs ? 'no_speech' : 'continue';
    return t - this.lastVoice >= o.silenceMs ? 'end' : 'continue';
  }
}
