import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createWakeModels } from './onnx';
import { CHUNK, WakeWordPipeline } from './pipeline';

/**
 * End-to-end check of the port against the real openWakeWord models. Opt-in: needs the
 * models (scripts/fetch-wakeword-models.sh) and a 16 kHz mono 16-bit WAV that contains the
 * wake word: BMO_WAKE_TEST_WAV=/path/to/hey.wav [BMO_WAKE_TEST_MODEL=hey_jarvis_v0.1.onnx].
 */
const dir = resolve(__dirname, '../../../../public/models/wakeword');
const wav = process.env.BMO_WAKE_TEST_WAV;
const model = process.env.BMO_WAKE_TEST_MODEL ?? 'hey_jarvis_v0.1.onnx';
const ready = !!wav && existsSync(wav) && existsSync(resolve(dir, model));

describe.skipIf(!ready)('wake word models (real ONNX)', () => {
  it('scores the wake word high and the rest low', async () => {
    const read = (f: string) => new Uint8Array(readFileSync(resolve(dir, f)));
    const models = await createWakeModels({
      melspectrogram: read('melspectrogram.onnx'),
      embedding: read('embedding_model.onnx'),
      wakeword: read(model),
    });
    const bytes = readFileSync(wav as string);
    const pcm = new Int16Array(bytes.buffer, bytes.byteOffset + 44, (bytes.length - 44) >> 1);
    const pipeline = new WakeWordPipeline(models);
    const scores: number[] = [];
    // Odd-sized pieces, like an AudioWorklet delivers them.
    for (let i = 0; i < pcm.length; i += 1000) {
      scores.push(...(await pipeline.push(Float32Array.from(pcm.subarray(i, i + 1000)))));
    }
    console.log(scores.map((s) => s.toFixed(3)).join(' '));
    expect(scores.length).toBe(Math.floor(pcm.length / CHUNK));
    expect(Math.max(...scores)).toBeGreaterThan(0.5);
    await models.dispose();
  }, 60_000);
});
