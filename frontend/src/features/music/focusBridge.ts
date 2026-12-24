import { audioFocus, type AudioFocus, type FocusState } from '../audio/focus';
import { screenCall } from '../../services/screenApi';

/**
 * Spotify's seat in the screen's audio focus (docs/audio-focus.md). Spotify plays in the
 * backend's world (go-librespot on the Pi, or a phone), so this lease only forwards its
 * state: ducked while BMO or the person talks, suspended for an alarm or a rhythm song,
 * active again afterwards. The backend touches only BMO's own receiver.
 *
 * Changes are coalesced: one request at a time, always the latest state, so quick
 * talk/stop/talk sequences never arrive out of order.
 */
export function startMusicFocusBridge(
  focus: AudioFocus = audioFocus,
  send: (state: FocusState) => Promise<unknown> = (state) =>
    screenCall('/api/music/focus', { state }),
): () => void {
  let wanted: FocusState = 'active';
  let sent: FocusState = 'active';
  let inFlight = false;
  let stopped = false;

  const pump = async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      while (!stopped && wanted !== sent) {
        const next = wanted;
        try {
          await send(next);
          sent = next;
        } catch {
          // Backend away: try again on the next change (the backend restores on its own
          // when the screen comes back and says "active").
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
    lease.release();
    if (sent !== 'active') void send('active').catch(() => undefined);
  };
}
