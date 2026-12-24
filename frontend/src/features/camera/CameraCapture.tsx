import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  cameraActivity,
  cameraApi,
  cameraFailure,
  grabFrame,
  openCamera,
  startVideo,
  stopStream,
} from './camera';
import { setLastFrame } from './lastFrame';

export interface CaptureRequest {
  captureId: string;
  maxSize: number;
  countdownMs: number;
  /** `device`: the backend takes the photo with the Pi's camera module. */
  source?: 'screen' | 'device';
}

type Phase = 'opening' | 'countdown' | 'snap' | 'error';

/**
 * BMO asked for a photo (docs/assistant.md §4f). Shows the live camera so the person sees
 * exactly what BMO will look at, counts down, takes one frame, uploads it and closes the
 * camera. The backend's `camera_capture_ended` unmounts this, which also closes the camera.
 */
export function CameraCapture({ request }: { request: CaptureRequest }) {
  return request.source === 'device' ? (
    <DeviceCameraCountdown request={request} />
  ) : (
    <ScreenCameraCapture request={request} />
  );
}

/**
 * The Pi's camera module belongs to the backend: no preview here, only the countdown and the
 * "camera on" light while BMO looks. `camera_capture_ended` unmounts it.
 */
function DeviceCameraCountdown({ request }: { request: CaptureRequest }) {
  const [left, setLeft] = useState(Math.ceil(request.countdownMs / 1000));

  useEffect(() => {
    cameraActivity.acquire();
    const started = Date.now();
    const tick = setInterval(() => {
      const ms = request.countdownMs - (Date.now() - started);
      setLeft(Math.max(0, Math.ceil(ms / 1000)));
    }, 200);
    return () => {
      clearInterval(tick);
      cameraActivity.release();
    };
  }, [request.captureId, request.countdownMs]);

  return (
    <div
      className={`camera-capture camera-device camera-${left > 0 ? 'countdown' : 'snap'}`}
      role="dialog"
      aria-label="Câmera do BMO"
    >
      <div className="camera-caption">
        {left > 0 ? (
          <>
            Mostre para a câmera do BMO! <span className="camera-count">{left}</span>
          </>
        ) : (
          'Click!'
        )}
      </div>
    </div>
  );
}

function ScreenCameraCapture({ request }: { request: CaptureRequest }) {
  const video = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<Phase>('opening');
  const [left, setLeft] = useState(0);

  useEffect(() => {
    const el = video.current;
    let stream: MediaStream | null = null;
    let alive = true;
    let acquired = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const close = () => {
      stopStream(stream);
      stream = null;
      if (el) el.srcObject = null;
      if (acquired) cameraActivity.release();
      acquired = false;
    };
    const wait = (ms: number) => new Promise((r) => timers.push(setTimeout(r, ms)));

    void (async () => {
      try {
        if (!el) throw new Error('no video element');
        stream = await openCamera();
        if (!alive) return close();
        cameraActivity.acquire();
        acquired = true;
        await startVideo(el, stream);
        if (!alive) return close();
        setPhase('countdown');
        for (let ms = request.countdownMs; ms > 0 && alive; ms -= 1000) {
          setLeft(Math.ceil(ms / 1000));
          await wait(Math.min(1000, ms));
        }
        if (!alive) return close();
        const image = await grabFrame(el, request.maxSize);
        setPhase('snap');
        close(); // the camera goes off as soon as the frame exists
        setLastFrame(image, 'bmo');
        await cameraApi.sendFrame(request.captureId, image);
      } catch (err) {
        close();
        if (!alive) return;
        setPhase('error');
        await cameraApi.sendFailure(request.captureId, cameraFailure(err)).catch(() => undefined);
      }
    })();

    return () => {
      alive = false;
      timers.forEach(clearTimeout);
      close();
    };
  }, [request.captureId, request.maxSize, request.countdownMs]);

  return (
    <div className={`camera-capture camera-${phase}`} role="dialog" aria-label="Câmera do BMO">
      <video ref={video} className="camera-video" muted playsInline aria-hidden="true" />
      <div className="camera-caption">
        {phase === 'opening' && 'Abrindo a câmera…'}
        {phase === 'countdown' && (
          <>
            Mostre para o BMO! <span className="camera-count">{left}</span>
          </>
        )}
        {phase === 'snap' && 'Click!'}
        {phase === 'error' && 'BMO não conseguiu abrir a câmera.'}
      </div>
    </div>
  );
}

/** True while any part of the app has the camera open. */
export function useCameraActive(): boolean {
  return useSyncExternalStore(
    (cb) => cameraActivity.subscribe(cb),
    () => cameraActivity.active,
  );
}

/** Always visible while the camera is on (privacy: the person must see BMO looking). */
export function CameraIndicator() {
  const on = useCameraActive();
  if (!on) return null;
  return (
    <div className="cam-indicator" role="status" aria-live="polite">
      <span className="cam-dot" aria-hidden="true" />
      Câmera ligada
    </div>
  );
}
