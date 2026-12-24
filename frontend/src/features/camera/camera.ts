/**
 * The browser webcam, one frame at a time (docs/assistant.md §4f). The camera is opened only
 * for a capture the person asked for (or a dashboard test), shown live while open, and closed
 * right after the frame is taken. Frames are resized and JPEG-encoded here; nothing is stored
 * on the screen. A `keep` capture ("tira uma foto", docs/photos.md) goes to BMO's album on the
 * backend, with a small thumbnail made here too.
 */

import type { CapturedImage } from '../../device/types';

/** Why the camera could not give a frame (sent to the backend; BMO explains it). */
export type CameraFailure = 'denied' | 'missing' | 'busy' | 'insecure' | 'unsupported' | 'failed';

export class CameraError extends Error {
  constructor(
    readonly reason: CameraFailure,
    detail = '',
  ) {
    super(`camera: ${reason}${detail ? ` (${detail})` : ''}`);
    this.name = 'CameraError';
  }
}

/** Shown on the dashboard; BMO itself says its own line. */
export const CAMERA_FAILURE_LINES: Record<CameraFailure, string> = {
  denied: 'Permissão da câmera negada no navegador.',
  missing: 'Nenhuma câmera encontrada.',
  busy: 'A câmera está sendo usada por outro programa.',
  insecure: 'O navegador só libera a câmera em localhost ou HTTPS.',
  unsupported: 'Este navegador não tem acesso à câmera.',
  failed: 'A câmera falhou.',
};

export const JPEG_QUALITY = 0.8;
/** Album photos are kept, so a little more quality than a frame BMO only looks at. */
export const KEEP_JPEG_QUALITY = 0.85;

export interface MediaEnv {
  isSecureContext: boolean;
  mediaDevices?: { getUserMedia?: (c: MediaStreamConstraints) => Promise<MediaStream> };
}

function currentEnv(): MediaEnv {
  return { isSecureContext: window.isSecureContext, mediaDevices: navigator.mediaDevices };
}

export function cameraFailure(err: unknown): CameraFailure {
  if (err instanceof CameraError) return err.reason;
  const name = (err as { name?: string } | null)?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'missing';
  if (name === 'NotReadableError' || name === 'AbortError') return 'busy';
  return 'failed';
}

/** Video only (never audio), a modest resolution: we only ever need one small frame. */
export async function openCamera(env: MediaEnv = currentEnv()): Promise<MediaStream> {
  const getUserMedia = env.mediaDevices?.getUserMedia?.bind(env.mediaDevices);
  if (!getUserMedia) {
    throw new CameraError(env.isSecureContext ? 'unsupported' : 'insecure');
  }
  let stream: MediaStream | undefined;
  try {
    stream = await getUserMedia({
      audio: false,
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'environment' },
    });
  } catch (err) {
    throw new CameraError(cameraFailure(err), String((err as Error)?.message ?? err));
  }
  if (!stream) throw new CameraError('failed', 'no stream');
  return stream;
}

export function stopStream(stream: MediaStream | null | undefined): void {
  stream?.getTracks().forEach((t) => t.stop());
}

/** Fit `width`×`height` inside a `max`×`max` box, keeping the aspect ratio (never upscale). */
export function fitWithin(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** The current video frame, resized to fit `maxSize`, as a JPEG. */
export async function grabFrame(
  video: HTMLVideoElement,
  maxSize: number,
  quality = JPEG_QUALITY,
): Promise<CapturedImage> {
  if (!video.videoWidth || !video.videoHeight) throw new CameraError('failed', 'no video yet');
  const { width, height } = fitWithin(video.videoWidth, video.videoHeight, maxSize);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new CameraError('failed', 'no 2d canvas');
  ctx.drawImage(video, 0, 0, width, height);
  const data = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', quality),
  );
  if (!data) throw new CameraError('failed', 'encoding failed');
  return { mimeType: 'image/jpeg', width, height, data };
}

/** Wait until a <video> playing `stream` has real frames. */
export async function startVideo(video: HTMLVideoElement, stream: MediaStream): Promise<void> {
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play();
  if (video.videoWidth) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new CameraError('failed', 'no video frames')), 5000);
    video.addEventListener(
      'loadeddata',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

/** One frame without any UI (the device adapter): open, grab, close. */
export async function captureOnce(maxSize: number, env?: MediaEnv): Promise<CapturedImage> {
  const stream = await openCamera(env);
  cameraActivity.acquire();
  const video = document.createElement('video');
  try {
    await startVideo(video, stream);
    return await grabFrame(video, maxSize);
  } finally {
    video.srcObject = null;
    stopStream(stream);
    cameraActivity.release();
  }
}

// --- Is the camera on? (for the indicators) ---------------------------------------------

type Listener = (on: boolean) => void;

function createActivity() {
  let users = 0;
  const listeners = new Set<Listener>();
  const notify = () => listeners.forEach((l) => l(users > 0));
  return {
    acquire() {
      users += 1;
      notify();
    },
    release() {
      users = Math.max(0, users - 1);
      notify();
    },
    get active() {
      return users > 0;
    },
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const cameraActivity = createActivity();

// --- Upload to the backend ----------------------------------------------------------------

export const cameraApi = {
  async sendFrame(captureId: string, image: CapturedImage): Promise<void> {
    const q = `width=${image.width}&height=${image.height}`;
    const res = await fetch(`/api/camera/frames/${captureId}?${q}`, {
      method: 'POST',
      headers: { 'Content-Type': image.mimeType },
      body: image.data,
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  },
  /** The gallery thumbnail of a `keep` capture: sent before the frame. */
  async sendThumb(captureId: string, image: CapturedImage): Promise<void> {
    const res = await fetch(`/api/camera/frames/${captureId}/thumb`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg' },
      body: image.data,
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  },
  async sendFailure(captureId: string, reason: CameraFailure): Promise<void> {
    await fetch(`/api/camera/frames/${captureId}/error`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
  },
};

// --- Shutter sound (keep captures) ------------------------------------------------------------

/** A short mechanical "click" (Web Audio noise burst, no file to load). Silent if no audio. */
export function playShutter(): void {
  if (typeof AudioContext === 'undefined') return;
  try {
    const ctx = new AudioContext();
    const length = Math.floor(ctx.sampleRate * 0.09);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      // Two quick clicks: the shutter opening and closing.
      const t = i / length;
      const env = Math.exp(-t * 30) + (t > 0.55 ? 0.6 * Math.exp(-(t - 0.55) * 40) : 0);
      samples[i] = (Math.random() * 2 - 1) * env;
    }
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = 0.35;
    source.buffer = buffer;
    source.connect(gain).connect(ctx.destination);
    source.onended = () => void ctx.close().catch(() => undefined);
    void ctx.resume().catch(() => undefined);
    source.start();
  } catch {
    // No audio here: "Click!" is still on the screen.
  }
}
