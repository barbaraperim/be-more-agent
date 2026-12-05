import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { assistantApi, type AssistantStatus } from '../features/assistant/api';
import {
  CAMERA_FAILURE_LINES,
  cameraActivity,
  cameraFailure,
  captureOnce,
  grabFrame,
  openCamera,
  startVideo,
  stopStream,
} from '../features/camera/camera';
import { clearLastFrame, lastFrameStore, setLastFrame } from '../features/camera/lastFrame';

/**
 * Milestone 4 dashboard section: live preview (only while toggled on), a local capture test
 * (nothing leaves the browser), the last frame (memory only), and a real multimodal question.
 */

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="dash-section" open>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

const QUESTION = 'BMO, o que você está vendo?';

export function CameraPanel({
  camera,
  capturing,
}: {
  camera: AssistantStatus['camera'] | undefined;
  capturing: boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [preview, setPreview] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [resolution, setResolution] = useState<string | null>(null);
  const last = useSyncExternalStore(lastFrameStore.subscribe, lastFrameStore.get);
  const maxSize = camera?.maxSize ?? 768;

  useEffect(() => {
    if (!preview) return;
    let alive = true;
    const el = video.current;
    void (async () => {
      try {
        if (!el) throw new Error('no video element');
        const s = await openCamera();
        if (!alive) return stopStream(s);
        stream.current = s;
        cameraActivity.acquire();
        await startVideo(el, s);
        setResolution(`${el.videoWidth}×${el.videoHeight}`);
        setProblem(null);
      } catch (err) {
        if (alive) {
          setProblem(CAMERA_FAILURE_LINES[cameraFailure(err)]);
          setPreview(false);
        }
      }
    })();
    return () => {
      alive = false;
      if (stream.current) {
        stopStream(stream.current);
        stream.current = null;
        cameraActivity.release();
      }
      if (el) el.srcObject = null;
      setResolution(null);
    };
  }, [preview]);

  // BMO needs the camera for its own photo: the preview gives way.
  useEffect(() => {
    if (capturing) setPreview(false);
  }, [capturing]);

  const testCapture = async () => {
    try {
      const image =
        preview && video.current
          ? await grabFrame(video.current, maxSize)
          : await captureOnce(maxSize);
      setLastFrame(image, 'test');
      setProblem(null);
    } catch (err) {
      setProblem(CAMERA_FAILURE_LINES[cameraFailure(err)]);
    }
  };

  return (
    <Section title="Câmera">
      <div className="muted">
        {camera === undefined
          ? '…'
          : !camera.enabled
            ? 'Desligada (BMO_CAMERA_ENABLED=false).'
            : `Uma foto por pedido, até ${camera.maxSize}px, contagem de ${camera.countdownMs / 1000}s. Nada é salvo.`}
      </div>
      <div className="row">
        <button onClick={() => setPreview((p) => !p)} disabled={capturing}>
          {preview ? 'Desligar prévia' : 'Ligar prévia'}
        </button>
        <button onClick={() => void testCapture()} disabled={capturing}>
          Testar captura
        </button>
        <button
          onClick={() => void assistantApi.send(QUESTION).catch((e) => setProblem(String(e)))}
          disabled={capturing || !camera?.available}
          title={QUESTION}
        >
          Perguntar ao BMO
        </button>
      </div>
      {problem && <div className="bad">{problem}</div>}
      {preview && (
        <div className="cam-preview">
          <video ref={video} muted playsInline aria-label="Prévia da câmera" />
          {resolution && <span className="muted">Câmera: {resolution}</span>}
        </div>
      )}
      {last ? (
        <figure className="cam-last">
          <img src={last.url} alt="Última foto" />
          <figcaption className="muted">
            {last.source === 'bmo' ? 'Enviada ao BMO' : 'Teste local (não enviada)'} · {last.width}×
            {last.height} · {Math.round(last.bytes / 1024)} KB ·{' '}
            {new Date(last.at).toLocaleTimeString('pt-BR')}{' '}
            <button onClick={clearLastFrame}>Esquecer</button>
          </figcaption>
        </figure>
      ) : (
        <div className="muted">Nenhuma foto nesta aba.</div>
      )}
    </Section>
  );
}
