/**
 * "Calibrar ritmo" (pure). A metronome ticks; the player presses A on each beat. The offset
 * is the median of (press − beat): robust to a stray early or late press. Positive = the
 * player (screen, speakers, BMO's buttons) is late; the game subtracts it from input times.
 */

export const CALIBRATION_BPM = 100;
export const CALIBRATION_BEATS = 16;
/** Beats before the first counted one (to find the pulse). */
export const CALIBRATION_WARMUP = 4;
export const OFFSET_LIMIT_MS = 300;
/** Manual adjustment step ("Ajuste de sincronização"). */
export const OFFSET_STEP_MS = 10;
/** Samples further than this from the nearest beat are ignored (a mistaken press). */
const MAX_SAMPLE_ERROR_MS = 250;
/** Fewer counted presses than this: no result. */
export const MIN_SAMPLES = 6;

export function beatInterval(bpm = CALIBRATION_BPM): number {
  return 60000 / bpm;
}

export function clampOffset(ms: number): number {
  return Math.max(-OFFSET_LIMIT_MS, Math.min(OFFSET_LIMIT_MS, Math.round(ms)));
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] ?? 0) : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
}

/** Signed distance from a press to the nearest beat (beats at k·interval, k ≥ 0). */
export function nearestBeatError(pressMs: number, intervalMs: number): number {
  const k = Math.max(0, Math.round(pressMs / intervalMs));
  return pressMs - k * intervalMs;
}

/** Press times (song ms, beat 0 at 0) → the offset, or null when there are too few. */
export function calibrate(
  presses: readonly number[],
  intervalMs = beatInterval(),
  warmupBeats = CALIBRATION_WARMUP,
): number | null {
  const samples = presses
    .filter((p) => p >= (warmupBeats - 0.5) * intervalMs)
    .map((p) => nearestBeatError(p, intervalMs))
    .filter((e) => Math.abs(e) <= MAX_SAMPLE_ERROR_MS);
  if (samples.length < MIN_SAMPLES) return null;
  return clampOffset(median(samples));
}

export function formatOffset(ms: number): string {
  return `${ms > 0 ? '+' : ''}${Math.round(ms)} ms`;
}
