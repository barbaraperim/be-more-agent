/**
 * openWakeWord's streaming feature pipeline, ported from its Python `AudioFeatures` and
 * `Model.predict` (github.com/dscripka/openWakeWord, Apache-2.0):
 *
 *   16 kHz audio ── 80 ms chunks ──▶ melspectrogram.onnx ──▶ 32-bin mel frames (8 per chunk)
 *   last 76 mel frames ──▶ embedding_model.onnx ──▶ one 96-dim embedding per chunk
 *   last N embeddings ──▶ the wake word model (e.g. hey_jarvis, hey_bimo) ──▶ score 0..1
 *
 * Pure logic: the three models are injected, so this runs (and is tested) without ONNX.
 */

/** Audio the pipeline expects: 16 kHz mono, in 16-bit integer scale (-32768..32767). */
export const WAKE_RATE = 16_000;
/** openWakeWord processes 80 ms at a time. */
export const CHUNK = 1280;
export const MEL_BINS = 32;
/** Mel frames the embedding model looks at (~775 ms). */
export const MEL_WINDOW = 76;
export const EMBEDDING = 96;
/** Extra samples before each chunk so its mel frames line up with the previous ones. */
const MEL_CONTEXT = 160 * 3;
const MEL_MAX = 10 * 97;
const FEATURES_MAX = 120;
/** openWakeWord ignores the first predictions while its buffers fill. */
const WARMUP_PREDICTIONS = 5;

export interface WakeModels {
  /** Raw audio (int16 scale) → mel frames, flattened `frames × 32` (the model's raw output). */
  mel(samples: Float32Array): Promise<Float32Array>;
  /** `windows` mel windows (each 76 × 32, flattened back to back) → `windows × 96`. */
  embed(windows: Float32Array, count: number): Promise<Float32Array>;
  /** The last `featureFrames` embeddings (flattened) → wake word score (0..1). */
  classify(features: Float32Array): Promise<number>;
  /** How many embeddings the wake word model takes (16 for the pretrained ones). */
  featureFrames: number;
}

export class WakeWordPipeline {
  /** Samples not yet making a full chunk. */
  private pending = new Float32Array(0);
  /** The last chunk plus its mel context. */
  private raw = new Float32Array(0);
  private mel: Float32Array[] = [];
  private features: Float32Array[] = [];
  private predictions = 0;
  private ready: Promise<void> | null = null;

  constructor(
    private readonly models: WakeModels,
    /** Replaceable in tests (the initial noise). */
    private readonly random: () => number = Math.random,
  ) {}

  /** Fill the buffers like openWakeWord does: ones for mel, 4 s of quiet noise for features. */
  init(): Promise<void> {
    this.ready ??= (async () => {
      this.mel = Array.from({ length: MEL_WINDOW }, () => new Float32Array(MEL_BINS).fill(1));
      const noise = new Float32Array(WAKE_RATE * 4);
      for (let i = 0; i < noise.length; i++) noise[i] = Math.floor(this.random() * 2000) - 1000;
      const frames = toRows(scaleMel(await this.models.mel(noise)), MEL_BINS);
      const windows: Float32Array[] = [];
      for (let i = 0; i + MEL_WINDOW <= frames.length; i += 8) {
        windows.push(flatten(frames.slice(i, i + MEL_WINDOW)));
      }
      const embedded = await this.models.embed(flatten(windows), windows.length);
      this.features = toRows(embedded, EMBEDDING).slice(-FEATURES_MAX);
    })();
    return this.ready;
  }

  /** Start over (the microphone was closed): forget the audio, keep the models. */
  reset(): void {
    this.pending = new Float32Array(0);
    this.raw = new Float32Array(0);
    this.predictions = 0;
    this.ready = null;
  }

  /**
   * Feed 16 kHz audio (int16 scale, any length). Returns one score per completed 80 ms
   * chunk (possibly none).
   */
  async push(samples: Float32Array): Promise<number[]> {
    await this.init();
    const all = joined(this.pending, samples);
    const scores: number[] = [];
    let offset = 0;
    for (; offset + CHUNK <= all.length; offset += CHUNK) {
      scores.push(await this.chunk(all.subarray(offset, offset + CHUNK)));
    }
    this.pending = all.slice(offset);
    return scores;
  }

  private async chunk(chunk: Float32Array): Promise<number> {
    this.raw = joined(this.raw, chunk).slice(-(CHUNK + MEL_CONTEXT));
    const frames = toRows(scaleMel(await this.models.mel(this.raw)), MEL_BINS);
    this.mel.push(...frames);
    if (this.mel.length > MEL_MAX) this.mel = this.mel.slice(-MEL_MAX);

    const window = flatten(this.mel.slice(-MEL_WINDOW));
    this.features.push((await this.models.embed(window, 1)).slice(0, EMBEDDING));
    if (this.features.length > FEATURES_MAX) this.features = this.features.slice(-FEATURES_MAX);

    const score = await this.models.classify(
      flatten(this.features.slice(-this.models.featureFrames)),
    );
    this.predictions += 1;
    return this.predictions <= WARMUP_PREDICTIONS ? 0 : score;
  }
}

/** openWakeWord's fixed transform of the mel model's output (matches its training data). */
function scaleMel(raw: Float32Array): Float32Array {
  return raw.map((v) => v / 10 + 2);
}

function toRows(flat: Float32Array, width: number): Float32Array[] {
  const rows: Float32Array[] = [];
  for (let i = 0; i + width <= flat.length; i += width) rows.push(flat.slice(i, i + width));
  return rows;
}

function flatten(rows: Float32Array[]): Float32Array {
  const out = new Float32Array(rows.reduce((n, r) => n + r.length, 0));
  let o = 0;
  for (const r of rows) {
    out.set(r, o);
    o += r.length;
  }
  return out;
}

function joined(a: Float32Array, b: Float32Array): Float32Array {
  if (a.length === 0) return b;
  const out = new Float32Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

/**
 * Streaming resampler to 16 kHz (linear interpolation over a short average, enough for the
 * wake word's 8 kHz band). Keeps its position between calls so chunk edges are seamless.
 */
export class Resampler {
  private readonly ratio: number;
  /** Position of the next output sample in the input stream (relative to `prev`). */
  private pos = 0;
  private prev: Float32Array = new Float32Array(0);

  constructor(fromRate: number) {
    if (fromRate < WAKE_RATE) throw new Error(`cannot upsample ${fromRate} → ${WAKE_RATE}`);
    this.ratio = fromRate / WAKE_RATE;
  }

  push(input: Float32Array): Float32Array {
    if (this.ratio === 1) return input;
    const data = joined(this.prev, input);
    const out: number[] = [];
    const span = Math.max(1, Math.floor(this.ratio));
    while (this.pos + span < data.length) {
      const start = Math.floor(this.pos);
      let sum = 0;
      for (let j = 0; j < span; j++) sum += data[start + j] ?? 0;
      out.push(sum / span);
      this.pos += this.ratio;
    }
    const keep = Math.floor(this.pos);
    this.prev = data.slice(keep);
    this.pos -= keep;
    return Float32Array.from(out);
  }
}
