/**
 * End-of-speech detection for push-to-talk. It only decides when a recording the user
 * started should stop: nothing listens unless a button was pressed (or the wake word fired).
 *
 * Two sources of "is this speech?": the trained Silero VAD (sileroVad.ts) when its model is
 * there, and otherwise the microphone level against a calibrated noise floor. Once the
 * trained VAD reports, the level no longer counts as speech (a door slam is loud, not voice).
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
  private trained = false;
  private energyVoice: number | null = null;

  constructor(private readonly options: VadOptions = DEFAULT_VAD) {}

  get heardSpeech(): boolean {
    return this.lastVoice !== null;
  }

  /** True once the trained VAD decides (the level is then only a meter). */
  get usingTrainedVad(): boolean {
    return this.trained;
  }

  /**
   * The trained VAD failed, fell behind, or could not catch up before the recording ended:
   * the level detector decides from now on. Speech either detector already heard is kept
   * (never drop speech because a model was slow or broken).
   */
  fallBackToLevel(): void {
    if (!this.trained) return;
    this.trained = false;
    const heard = [this.lastVoice, this.energyVoice].filter((t): t is number => t !== null);
    this.lastVoice = heard.length ? Math.max(...heard) : null;
  }

  /** The trained VAD's verdict for the audio up to time `t` (ms). */
  pushSpeech(speech: boolean, t: number): VadDecision {
    this.start ??= t;
    if (!this.trained) {
      // Speech the level detector thought it heard (noise, a click) is forgotten.
      this.trained = true;
      this.lastVoice = null;
    }
    if (speech) this.lastVoice = t;
    return this.decide(t);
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
    if (level >= threshold) {
      this.energyVoice = t;
      if (!this.trained) this.lastVoice = t;
    }
    return this.decide(t);
  }

  private decide(t: number): VadDecision {
    const o = this.options;
    const elapsed = t - (this.start ?? t);
    if (elapsed >= o.maxMs) return 'max';
    if (this.lastVoice === null) return elapsed >= o.noSpeechMs ? 'no_speech' : 'continue';
    return t - this.lastVoice >= o.silenceMs ? 'end' : 'continue';
  }
}
