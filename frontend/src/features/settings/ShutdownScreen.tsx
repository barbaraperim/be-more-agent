import { useEffect, useState } from 'react';
import { Face } from '../face/Face';
import { powerApi, shutdownLine, type PowerStatus } from './power';
import './settings.css';

/** What the screen shows while BMO turns off or restarts (app mode `shutdown`). */
export function ShutdownScreen() {
  const [status, setStatus] = useState<PowerStatus | null>(null);
  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      try {
        const next = await powerApi.status();
        if (!stopped) setStatus(next);
      } catch {
        // The backend is already going down: keep the last line.
      }
    };
    void tick();
    const t = setInterval(() => void tick(), 1000);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, []);
  return (
    <div className="shutdown" role="status" aria-live="polite">
      <div className="shutdown-face">
        <Face expression="sleepy" speaking={false} animation={null} onTouch={() => {}} />
      </div>
      <p className="shutdown-line">
        {shutdownLine(status?.action ?? null, status?.phase ?? 'running')}
      </p>
      {status?.simulated && (
        <p className="shutdown-note">Simulado: este computador continua ligado.</p>
      )}
    </div>
  );
}
