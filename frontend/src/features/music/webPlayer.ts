import {
  audioFocus,
  type AudioFocus,
  type AudioOwner,
  type FocusHandle,
  type FocusState,
} from '../audio/focus';
import { spotifyApi } from '../assistant/api';
import { screenCall } from '../../services/screenApi';
import { loadSpotifySdk, type SdkPlayer, type SdkState, type SpotifySdk } from './spotifySdk';

/**
 * BMO's own Spotify speaker: Spotify's Web Playback SDK in this page, a Connect device called
 * "BMO" (docs/spotify.md §2). The music comes out of the screen, like BMO's voice. The old
 * go-librespot receiver is gone: Spotify refuses it the audio keys.
 *
 * - Starts once BMO's login can play here (`canStream`): asks again every minute until then.
 * - Gets the access token from the backend (screen only; never the refresh token).
 * - Reports to the backend (`POST /api/music/receiver`) when it is ready or gone, on every
 *   playback change, and every 15 s: the backend shows that in the music mode and plays the
 *   voice requests on this device.
 * - Holds Spotify's seat in the audio focus (docs/audio-focus.md) and applies it here, next
 *   to the sound: ducked while BMO or the person talks, paused for a rhythm song. What focus
 *   did is undone afterwards only if the person did not act meanwhile (the backend counts
 *   their requests, by voice or buttons; the player's own state shows the rest).
 * - Chromium needs Widevine for this (the kiosk downloads it by itself once online): without
 *   it the SDK fails to start, and it tries again later.
 */

export interface UserActions {
  playback: number;
  volume: number;
}

export interface PlaybackReport {
  playing: boolean;
  loading: boolean;
  volume: number | null;
  item: {
    name: string | null;
    by: string | null;
    album: string | null;
    image: string | null;
    durationMs: number;
    progressMs: number;
    uri: string | null;
  } | null;
}

export interface FocusReport {
  state: FocusState;
  pausedByFocus: boolean;
  ducked: boolean;
}

export interface ReceiverReport {
  deviceId: string | null;
  playback: PlaybackReport | null;
  focus: FocusReport | null;
}

export interface WebPlayerApi {
  status: () => Promise<{ connected: boolean; canStream?: boolean; deviceName: string }>;
  token: () => Promise<{ token: string; expiresAt: number }>;
  report: (body: ReceiverReport) => Promise<{ userActions: UserActions }>;
}

export interface WebPlayerDeps {
  api: WebPlayerApi;
  loadSdk: () => Promise<SpotifySdk>;
  focus: AudioFocus;
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  log: (message: string) => void;
}

export const DUCK_RATIO = 0.3;
export const HEARTBEAT_MS = 15_000;
export const CHECK_MS = 60_000;
const RETRY_MAX_MS = 10 * 60_000;
const INITIAL_VOLUME = 0.6;
/** A token is fetched again this long before it expires. */
const TOKEN_MARGIN_MS = 60_000;

const defaultApi: WebPlayerApi = {
  status: () => spotifyApi.status(),
  token: () => screenCall('/api/spotify/player-token'),
  report: (body) => screenCall('/api/music/receiver', body),
};

/** The SDK's state as the music mode shows it (same shape as the backend's playback view). */
export function playbackView(state: SdkState | null, volume: number | null): PlaybackReport | null {
  const track = state?.track_window.current_track;
  if (!state || !track) return null;
  // The smallest cover that is still sharp on an 800 × 480 screen (~300 px).
  const images = [...track.album.images].sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  const image = images.find((i) => (i.width ?? 0) >= 250) ?? images[images.length - 1];
  return {
    playing: !state.paused && !state.loading,
    loading: Boolean(state.loading),
    volume: volume === null ? null : Math.round(volume * 100),
    item: {
      name: track.name || null,
      by:
        track.artists
          .slice(0, 2)
          .map((a) => a.name)
          .join(', ') || null,
      album: track.album.name || null,
      image: image?.url ?? null,
      durationMs: state.duration || track.duration_ms,
      progressMs: state.position,
      uri: track.uri || null,
    },
  };
}

export class SpotifyWebPlayer {
  private readonly deps: WebPlayerDeps;
  private player: SdkPlayer | null = null;
  private deviceId: string | null = null;
  private state: SdkState | null = null;
  private token: { token: string; expiresAt: number } | null = null;
  private stopped = false;
  private retryMs = CHECK_MS;
  private timer: unknown = null;
  private heartbeat: unknown = null;
  private lease: FocusHandle | null = null;
  // Audio focus: what focus wants, what is applied, and what it changed (to undo it).
  private focusTarget: FocusState = 'active';
  private focusBy: AudioOwner | null = null;
  private focusApplied: FocusState = 'active';
  private restoreVolume: number | null = null;
  private duckedTo: number | null = null;
  private pausedByFocus = false;
  /** The person's requests counted by the backend: now, and when focus ducked / paused. */
  private actions: UserActions = { playback: 0, volume: 0 };
  private volumeMark = 0;
  private playbackMark = 0;
  private applying: Promise<void> = Promise.resolve();

  constructor(deps: Partial<WebPlayerDeps> = {}) {
    this.deps = {
      api: defaultApi,
      loadSdk: () => loadSpotifySdk(),
      focus: audioFocus,
      now: () => Date.now(),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      log: (m) => console.info(`[spotify] ${m}`),
      ...deps,
    };
  }

  start(): void {
    this.lease = this.deps.focus.request('music', {
      onChange: (state, by) => this.setFocus(state, by),
    });
    void this.boot();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
    this.lease?.release();
    this.lease = null;
    if (this.player) {
      this.player.disconnect();
      this.player = null;
      void this.report(null);
    }
  }

  /**
   * The person just connected Spotify (QR code): try now instead of at the next minute. A
   * player already here belongs to the login from before, maybe another account: it goes, so
   * it never keeps playing for an old login, and the new one gets the new login's token.
   */
  refresh(): void {
    if (this.stopped) return;
    this.drop();
    this.token = null;
    this.pausedByFocus = false; // nothing is owed to a login that is gone
    if (this.timer !== null) this.deps.clearTimer(this.timer);
    this.timer = null;
    this.retryMs = CHECK_MS;
    void this.boot();
  }

  /** What focus is doing now (for tests and the diagnostics). */
  focusView(): FocusReport {
    return {
      state: this.focusApplied,
      pausedByFocus: this.pausedByFocus,
      ducked: this.restoreVolume !== null,
    };
  }

  // --- starting ------------------------------------------------------------------------------

  private async boot(): Promise<void> {
    if (this.stopped || this.player) return;
    let status;
    try {
      status = await this.deps.api.status();
    } catch {
      this.later(CHECK_MS); // backend restarting
      return;
    }
    if (!status.connected || !status.canStream) {
      this.later(CHECK_MS); // not connected yet, or a login from before the web player
      return;
    }
    let sdk: SpotifySdk;
    try {
      sdk = await this.deps.loadSdk();
    } catch {
      this.deps.log('SDK did not load (offline?)');
      this.retry();
      return;
    }
    if (this.stopped || this.player) return;
    const player = new sdk.Player({
      name: status.deviceName,
      getOAuthToken: (done) => {
        // No token anymore (disconnected, or the backend away): this player cannot go on.
        // It goes, and boot() tries again later (and waits for a login).
        this.freshToken().then(done, (err: unknown) => {
          if (this.player !== player) return;
          this.failed('token', err instanceof Error ? err.message : String(err));
        });
      },
      volume: INITIAL_VOLUME,
    });
    this.player = player;
    // A player that was replaced (another login) or dropped: its news no longer counts.
    player.addListener('ready', ({ device_id }) => {
      if (this.player !== player) return;
      this.deviceId = device_id;
      this.retryMs = CHECK_MS;
      this.deps.log('ready');
      void this.report();
      this.beat();
    });
    player.addListener('not_ready', () => {
      if (this.player !== player) return;
      this.deviceId = null;
      void this.report();
    });
    player.addListener('player_state_changed', (state) => {
      if (this.player !== player) return;
      const wasPaused = this.state?.paused ?? true;
      this.state = state;
      // From paused to playing while focus thinks it paused it: someone resumed it (the
      // phone, a voice request). Focus must not resume it a second time.
      if (state && wasPaused && !state.paused) this.pausedByFocus = false;
      void this.report();
    });
    // Widevine missing (Chromium has not downloaded it yet), a login that cannot play, an
    // account without Premium: start over later.
    player.addListener('initialization_error', ({ message }) => {
      if (this.player === player) this.failed('init', message);
    });
    player.addListener('authentication_error', ({ message }) => {
      if (this.player !== player) return;
      this.token = null;
      this.failed('auth', message);
    });
    player.addListener('account_error', ({ message }) => {
      if (this.player === player) this.failed('account', message);
    });
    player.addListener('playback_error', ({ message }) => this.deps.log(`playback: ${message}`));
    player.addListener('autoplay_failed', () => this.deps.log('autoplay blocked'));
    if (!(await player.connect()) && this.player === player) this.failed('connect', 'refused');
  }

  private failed(kind: string, message: string): void {
    this.deps.log(`${kind}: ${message}`);
    if (this.drop()) this.retry();
  }

  /** The device "BMO" goes away: the SDK player disconnects and the backend is told. Returns
   * whether there was a player. */
  private drop(): boolean {
    const player = this.player;
    if (!player) return false;
    this.player = null;
    this.deviceId = null;
    this.state = null;
    if (this.heartbeat !== null) this.deps.clearTimer(this.heartbeat);
    this.heartbeat = null;
    player.disconnect();
    void this.report(null);
    return true;
  }

  private retry(): void {
    this.later(this.retryMs);
    this.retryMs = Math.min(RETRY_MAX_MS, this.retryMs * 2);
  }

  private later(ms: number): void {
    if (this.stopped) return;
    if (this.timer !== null) this.deps.clearTimer(this.timer);
    this.timer = this.deps.setTimer(() => {
      this.timer = null;
      void this.boot();
    }, ms);
  }

  private beat(): void {
    if (this.heartbeat !== null) this.deps.clearTimer(this.heartbeat);
    this.heartbeat = this.deps.setTimer(() => {
      this.heartbeat = null;
      void this.tick();
    }, HEARTBEAT_MS);
  }

  /** Every 15 s: a fresh position for the backend, and anything focus still owes. */
  private async tick(): Promise<void> {
    const player = this.player;
    if (this.stopped || !player) return;
    // Disconnected (the dashboard) or a login that cannot play here anymore: this player is
    // the old login's, so it goes (refresh() then waits for a login). A backend that does not
    // answer changes nothing.
    const status = await this.deps.api.status().catch(() => null);
    if (this.player !== player) return;
    if (status && (!status.connected || !status.canStream)) {
      this.refresh();
      return;
    }
    this.state = await player.getCurrentState().catch(() => this.state);
    await this.report();
    if (this.focusTarget !== this.focusApplied) this.setFocus(this.focusTarget);
    this.beat();
  }

  private clearTimers(): void {
    if (this.timer !== null) this.deps.clearTimer(this.timer);
    if (this.heartbeat !== null) this.deps.clearTimer(this.heartbeat);
    this.timer = this.heartbeat = null;
  }

  private async freshToken(): Promise<string> {
    if (this.token && this.token.expiresAt - this.deps.now() > TOKEN_MARGIN_MS) {
      return this.token.token;
    }
    this.token = await this.deps.api.token();
    return this.token.token;
  }

  // --- reporting -----------------------------------------------------------------------------

  /** Tells the backend about this player; `null` says it is gone. Learns the person's
   * requests counted meanwhile. A backend that is away is simply told next time. */
  private async report(deviceId: string | null = this.deviceId): Promise<void> {
    const player = this.player;
    const volume = player && deviceId ? await player.getVolume().catch(() => null) : null;
    try {
      const answer = await this.deps.api.report({
        deviceId,
        playback: deviceId ? playbackView(this.state, volume) : null,
        focus: deviceId ? this.focusView() : null,
      });
      this.actions = answer.userActions;
    } catch {
      // backend away: the next report (15 s at most) brings it up to date
    }
  }

  // --- audio focus ---------------------------------------------------------------------------

  /** Coalesced: quick changes (talk, stop, talk) end in the last state, applied in order. */
  private setFocus(state: FocusState, by: AudioOwner | null = this.focusBy): void {
    this.focusTarget = state;
    this.focusBy = by;
    this.applying = this.applying.then(() => this.applyFocus()).catch(() => undefined);
  }

  private async applyFocus(): Promise<void> {
    const target = this.focusTarget;
    if (target === this.focusApplied) return;
    const player = this.player;
    if (!player || !this.deviceId) {
      // Spotify plays elsewhere or nowhere: never touch another device. A volume or a
      // pause still owed here waits for the player to come back.
      if (!this.owes(target)) this.focusApplied = target;
      return;
    }
    const state = await player.getCurrentState().catch(() => null);
    if (!state?.track_window.current_track) {
      this.focusApplied = target; // nothing playing here: nothing to do
      return;
    }
    try {
      const volume = await player.getVolume();
      if (target !== 'active' && this.restoreVolume === null) {
        this.restoreVolume = volume;
        this.duckedTo = volume > 0 ? Math.max(0.01, volume * DUCK_RATIO) : 0;
        this.volumeMark = this.actions.volume;
        await player.setVolume(this.duckedTo);
      }
      if (target === 'suspended') {
        if (!state.paused) {
          await player.pause();
          // Under a video Spotify stays paused afterwards (the person's choice,
          // docs/video-mode.md): a pause like any other, nothing owed when focus comes back.
          this.pausedByFocus = this.focusBy !== 'video';
          this.playbackMark = this.actions.playback;
          // Known paused now, without waiting for the SDK's event: a resume from the phone
          // right after is then seen as one.
          this.state = { ...state, paused: true };
        }
      } else if (this.pausedByFocus || (target === 'active' && this.restoreVolume !== null)) {
        await this.report(); // what did the person ask for meanwhile?
        if (this.pausedByFocus) {
          if (this.actions.playback === this.playbackMark) await player.resume();
          this.pausedByFocus = false; // only once it really resumed (or the person chose)
        }
      }
      if (target === 'active' && this.restoreVolume !== null) {
        const now = await player.getVolume();
        const untouched =
          this.duckedTo !== null &&
          Math.abs(now - this.duckedTo) < 0.015 &&
          this.actions.volume === this.volumeMark;
        if (untouched) await player.setVolume(this.restoreVolume);
        // Forgotten only once restored: a failed call keeps it for the next try.
        this.restoreVolume = this.duckedTo = null;
      }
      this.focusApplied = target;
    } catch (err) {
      // The player went away mid-way: what is owed is tried again on the next change or tick.
      this.deps.log(`focus ${target}: ${err instanceof Error ? err.message : String(err)}`);
    }
    void this.report();
  }

  /** Back to `active` with the music still ducked or paused by focus. */
  private owes(target: FocusState): boolean {
    return target === 'active' && (this.restoreVolume !== null || this.pausedByFocus);
  }
}

/** Started once by the app (never restarted on a reconnect: that would cut the music). */
export function startSpotifyWebPlayer(deps: Partial<WebPlayerDeps> = {}): SpotifyWebPlayer {
  const player = new SpotifyWebPlayer(deps);
  player.start();
  return player;
}
