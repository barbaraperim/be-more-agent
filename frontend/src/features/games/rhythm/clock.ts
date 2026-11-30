/**
 * The song clock. The audio timeline is the only authority: song time is always derived from
 * the AudioContext's own clock (`getOutputTimestamp`, else `currentTime`), never accumulated
 * from frame deltas, so a slow frame on the Pi never drifts the notes.
 *
 * - `start(leadInMs)`: the song is scheduled to begin `leadInMs` from now; until then song time
 *   is negative (the countdown runs on the same clock).
 * - `pause()` / `resume()`: the source is stopped and re-created at the paused position.
 * - `now()`: current song time in ms (output latency included where the browser reports it).
 *
 * The AudioContext and the buffer are injected (a fake in tests). Player calibration is NOT
 * applied here: the scene subtracts it from input times (see calibration.ts).
 */

export interface ClockContext {
  readonly currentTime: number;
  readonly state: string;
  getOutputTimestamp?: () => { contextTime?: number; performanceTime?: number };
  createBufferSource(): ClockSource;
  createGain(): { gain: { value: number }; connect(node: unknown): void; disconnect(): void };
  resume?: () => Promise<void>;
}

export interface ClockSource {
  buffer: unknown;
  connect(node: unknown): void;
  disconnect(): void;
  start(when: number, offset?: number): void;
  stop(when?: number): void;
  onended: (() => void) | null;
}

export type ClockState = 'idle' | 'running' | 'paused' | 'ended';

export interface SongClockOptions {
  /** Where the sound goes (Phaser's sound manager destination, so mute/volume apply). */
  destination: unknown;
  /** The song's buffer (decoded by Phaser's loader). */
  buffer: unknown;
  durationMs: number;
  volume: number;
  /** performance.now (injected in tests). */
  perfNow?: () => number;
}

export class SongClock {
  private source: ClockSource | null = null;
  private readonly scheduled = new Set<ClockSource>();
  private readonly gain: ReturnType<ClockContext['createGain']>;
  /** Context time (s) at which song time 0 happens. */
  private zero = 0;
  private pausedAt = 0;
  private stateValue: ClockState = 'idle';
  private onEnd: (() => void) | null = null;
  private readonly perfNow: () => number;

  constructor(
    private readonly ctx: ClockContext,
    private readonly options: SongClockOptions,
  ) {
    this.perfNow = options.perfNow ?? (() => performance.now());
    this.gain = ctx.createGain();
    this.gain.gain.value = options.volume;
    this.gain.connect(options.destination);
  }

  get state(): ClockState {
    return this.stateValue;
  }

  get durationMs(): number {
    return this.options.durationMs;
  }

  /** Calls `fn` once when the song plays to its end (not on pause/stop). */
  onEnded(fn: () => void): void {
    this.onEnd = fn;
  }

  setVolume(volume: number): void {
    this.gain.gain.value = volume;
  }

  /** Plays from `fromMs` straight away (a preview from the middle of a song). */
  startFrom(fromMs: number): void {
    this.seek(Math.max(0, fromMs));
  }

  /** Starts the song after a `leadInMs` countdown (song time runs from -leadInMs). */
  start(leadInMs = 0): void {
    this.seek(-leadInMs);
  }

  /** Current song time (ms). Negative during the lead-in. */
  now(): number {
    if (this.stateValue === 'paused' || this.stateValue === 'ended') return this.pausedAt;
    if (this.stateValue === 'idle') return 0;
    return (this.contextNow() - this.zero) * 1000;
  }

  pause(): void {
    if (this.stateValue !== 'running') return;
    this.pausedAt = this.now();
    this.stopSource();
    this.stateValue = 'paused';
  }

  /**
   * Resumes `leadInMs` before the paused position (never before the song's countdown), so the
   * notes scroll back in; notes already judged stay judged.
   */
  resume(leadInMs = 0): void {
    if (this.stateValue !== 'paused') return;
    this.seek(this.pausedAt < 0 ? this.pausedAt : this.pausedAt - leadInMs);
  }

  /** Runs from song time `t0` (ms; negative = still counting down). */
  private seek(t0: number): void {
    this.stopSource();
    this.stateValue = 'running';
    if (t0 >= this.options.durationMs) {
      this.finish();
      return;
    }
    const margin = 0.03;
    const outNow = this.contextNow();
    let zero = outNow - t0 / 1000;
    let when: number;
    let offset: number;
    if (t0 < 0 && zero >= this.ctx.currentTime + margin) {
      // The song begins in the future: schedule its first sample at song time 0.
      when = zero;
      offset = 0;
    } else {
      // Play from t0 as soon as possible; song time t0 is when that sample is heard.
      const from = Math.max(0, t0);
      when = this.ctx.currentTime + margin;
      offset = from / 1000;
      zero = when - offset;
    }
    this.zero = zero;
    const source = this.ctx.createBufferSource();
    source.buffer = this.options.buffer;
    source.connect(this.gain);
    source.onended = () => {
      if (this.source === source && this.stateValue === 'running') this.finish();
    };
    source.start(when, offset);
    this.source = source;
  }

  /**
   * Schedules a one-shot sound (a metronome tick, a countdown beep) exactly at song time
   * `atMs` on the audio timeline. Ignored when that moment has passed or the clock is not
   * running. Returns a cancel function.
   */
  schedule(buffer: unknown, atMs: number, volume = 1): () => void {
    if (this.stateValue !== 'running') return () => undefined;
    const when = this.zero + atMs / 1000;
    if (when < this.ctx.currentTime) return () => undefined;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    gain.connect(this.options.destination);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);
    const cleanup = () => {
      try {
        source.disconnect();
        gain.disconnect();
      } catch {
        // already disconnected
      }
    };
    source.onended = cleanup;
    source.start(when, 0);
    this.scheduled.add(source);
    return () => {
      this.scheduled.delete(source);
      try {
        source.stop();
      } catch {
        // never started
      }
      cleanup();
    };
  }

  /** Cancels every scheduled one-shot (pause, stop). */
  private cancelScheduled(): void {
    for (const s of this.scheduled) {
      s.onended = null;
      try {
        s.stop();
        s.disconnect();
      } catch {
        // already stopped
      }
    }
    this.scheduled.clear();
  }

  stop(): void {
    if (this.stateValue === 'running') this.pausedAt = this.now();
    this.stopSource();
    this.stateValue = 'ended';
  }

  dispose(): void {
    this.stop();
    this.onEnd = null;
    try {
      this.gain.disconnect();
    } catch {
      // already disconnected
    }
  }

  /** The context's clock (s), smoothed by the output timestamp when the browser has one. */
  private contextNow(): number {
    const ts = this.ctx.getOutputTimestamp?.();
    if (
      ts &&
      typeof ts.contextTime === 'number' &&
      typeof ts.performanceTime === 'number' &&
      ts.performanceTime > 0
    ) {
      const t = ts.contextTime + (this.perfNow() - ts.performanceTime) / 1000;
      // Guard against a stale timestamp (e.g. a suspended context).
      if (Math.abs(t - this.ctx.currentTime) < 0.25) return t;
    }
    return this.ctx.currentTime;
  }

  private finish(): void {
    this.pausedAt = this.options.durationMs;
    this.stopSource();
    this.stateValue = 'ended';
    const fn = this.onEnd;
    this.onEnd = null;
    fn?.();
  }

  private stopSource(): void {
    this.cancelScheduled();
    const s = this.source;
    this.source = null;
    if (!s) return;
    s.onended = null;
    try {
      s.stop();
    } catch {
      // never started
    }
    try {
      s.disconnect();
    } catch {
      // already disconnected
    }
  }
}
