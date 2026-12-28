import type { InferenceSession, Tensor } from 'onnxruntime-web';
import { EMBEDDING, MEL_BINS, MEL_WINDOW, type WakeModels } from './pipeline';

/**
 * The openWakeWord models on onnxruntime-web (WebAssembly, on the screen: nothing leaves
 * the device). onnxruntime is imported lazily, so it is downloaded only when the wake word
 * is turned on.
 */

export interface WakeModelFiles {
  /** Shared feature models (openWakeWord's melspectrogram.onnx and embedding_model.onnx). */
  melspectrogram: ArrayBuffer | Uint8Array;
  embedding: ArrayBuffer | Uint8Array;
  /** The wake word itself (hey_bimo.onnx, or hey_jarvis_v0.1.onnx as the fallback). */
  wakeword: ArrayBuffer | Uint8Array;
}

type Ort = typeof import('onnxruntime-web');

let ortModule: Promise<Ort> | null = null;

function loadOrt(): Promise<Ort> {
  ortModule ??= import('onnxruntime-web/wasm').then((ort) => {
    // One thread: multi-threaded WebAssembly needs cross-origin isolation, and these
    // models are tiny (a few ms per 80 ms of audio).
    ort.env.wasm.numThreads = 1;
    return ort;
  });
  return ortModule;
}

export async function createWakeModels(
  files: WakeModelFiles,
  ort?: Ort,
): Promise<WakeModels & { dispose(): Promise<void> }> {
  const rt = ort ?? (await loadOrt());
  const open = (bytes: ArrayBuffer | Uint8Array) =>
    rt.InferenceSession.create(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), {
      executionProviders: ['wasm'],
    });
  const [mel, embed, wake] = await Promise.all([
    open(files.melspectrogram),
    open(files.embedding),
    open(files.wakeword),
  ]);
  const featureFrames = wakeFrames(wake);

  const run = async (s: InferenceSession, input: Tensor): Promise<Float32Array> => {
    const out = await s.run({ [s.inputNames[0] as string]: input });
    const tensor = out[s.outputNames[0] as string];
    if (!tensor) throw new Error('wake word model returned nothing');
    return tensor.data as Float32Array;
  };

  return {
    featureFrames,
    mel: (samples) => run(mel, new rt.Tensor('float32', samples, [1, samples.length])),
    embed: (windows, count) =>
      run(embed, new rt.Tensor('float32', windows, [count, MEL_WINDOW, MEL_BINS, 1])),
    classify: async (features) => {
      const out = await run(
        wake,
        new rt.Tensor('float32', features, [1, features.length / EMBEDDING, EMBEDDING]),
      );
      return out[0] ?? 0;
    },
    dispose: async () => {
      await Promise.all([mel.release(), embed.release(), wake.release()]);
    },
  };
}

/** The wake word model's input is [1, frames, 96]; the pretrained ones use 16 frames. */
function wakeFrames(session: InferenceSession): number {
  const meta = session.inputMetadata[0];
  const dim = meta && 'shape' in meta ? meta.shape[1] : undefined;
  return typeof dim === 'number' && dim > 0 ? dim : 16;
}
