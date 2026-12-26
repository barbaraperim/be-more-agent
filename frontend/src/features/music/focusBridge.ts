import { audioFocus, type AudioFocus, type FocusState } from '../audio/focus';
import { screenCall } from '../../services/screenApi';

/**
 * Spotify's seat in the screen's audio focus (docs/audio-focus.md). Spotify plays in the
 * backend's world (go-librespot on the Pi, or a phone), so this lease only forwards its
 * state: ducked while BMO or the person talks, suspended for a rhythm song,
 * active again afterwards. The backend touches only BMO's own receiver.
 *
 * Changes are coalesced: one request at a time, always the latest state, so quick
 * talk/stop/talk sequences never arrive out of order.
 */
export function startMusicFocusBridge(
  focus: AudioFocus = audioFocus,
  send: (state: FocusState) => Promise<unknown> = (state) =>
    screenCall('/api/music/focus', { state }),
  retry: { firstMs: number; maxMs: number } = { firstMs: 2000, maxMs: 30000 },
): () => void {
  let wanted: FocusState = 'active';
  let sent: FocusState = 'active';
  let inFlight = false;
  let stopped = false;
  let retryMs = retry.firstMs;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const pump = async () => {
    if (inFlight) return;
    inFlight = true;
    if (retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = null;
    try {
      while (!stopped && wanted !== sent) {
        const next = wanted;
        try {
          await send(next);
          sent = next;
          retryMs = retry.firstMs;
        } catch {
          // Backend away (restarting): try again a little later, so the music never stays
          // ducked or paused because one request was lost.
          if (!stopped) {
            retryTimer = setTimeout(() => void pump(), retryMs);
            retryMs = Math.min(retry.maxMs, retryMs * 2);
          }
          break;
        }
      }
    } finally {
      inFlight = false;
    }
  };

  const lease = focus.request('music', {
    onChange: (state) => {
      wanted = state;
      void pump();
    },
  });
  return () => {
    stopped = true;
    if (retryTimer !== null) clearTimeout(retryTimer);
    lease.release();
    if (sent !== 'active') void send('active').catch(() => undefined);
  };
}
