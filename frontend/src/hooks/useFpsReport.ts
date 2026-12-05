import { useEffect } from 'react';
import type { ClientEvent } from '../protocol/events';

export const FPS_REPORT_MS = 5000;

/** Frames per second over a window of animation-frame timestamps (ms). */
export function framesPerSecond(frames: number, elapsedMs: number): number | null {
  if (elapsedMs <= 0 || frames <= 0) return null;
  return Math.round((frames * 10000) / elapsedMs) / 10;
}

/**
 * Measures the screen's frame rate while `active` (a game is open) and reports it every
 * few seconds (`screen_metrics`). The backend shows it in the dashboard and uses it to
 * keep local inference from competing with the RPG.
 */
export function useFpsReport(active: boolean, send: (event: ClientEvent) => boolean) {
  useEffect(() => {
    if (!active || typeof requestAnimationFrame === 'undefined') return;
    let frames = 0;
    let start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      frames += 1;
      const elapsed = now - start;
      if (elapsed >= FPS_REPORT_MS) {
        const fps = framesPerSecond(frames, elapsed);
        if (fps !== null) send({ type: 'screen_metrics', fps });
        frames = 0;
        start = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, send]);
}
