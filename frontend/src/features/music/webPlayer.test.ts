import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioFocus } from '../audio/focus';
import {
  loadSpotifySdk,
  SDK_URL,
  type SdkPlayerOptions,
  type SdkState,
  type SpotifySdk,
} from './spotifySdk';
import {
  CHECK_MS,
  HEARTBEAT_MS,
  playbackView,
  SpotifyWebPlayer,
  type ReceiverReport,
  type UserActions,
  type WebPlayerApi,
} from './webPlayer';

/** Spotify's SDK player, faked: a Connect device that plays one song. */
class FakePlayer {
  static all: FakePlayer[] = [];
  listeners = new Map<string, (arg: unknown) => void>();
  volume = 0.6;
  state: SdkState | null = null;
  calls: string[] = [];
  disconnected = false;
  connectOk = true;

  constructor(readonly options: SdkPlayerOptions) {
    FakePlayer.all.push(this);
  }
  connect() {
    return Promise.resolve(this.connectOk);
  }
  disconnect() {
    this.disconnected = true;
  }
  addListener(event: string, cb: (arg: never) => void) {
    this.listeners.set(event, cb as (arg: unknown) => void);
    return true;
  }
  emit(event: string, arg?: unknown) {
    this.listeners.get(event)?.(arg);
  }
  getCurrentState() {
    return Promise.resolve(this.state && { ...this.state });
  }
  getVolume() {
    return Promise.resolve(this.volume);
  }
  setVolume(v: number) {
    this.calls.push(`volume ${v.toFixed(2)}`);
    this.volume = v;
    return Promise.resolve();
  }
  pause() {
    this.calls.push('pause');
    return this.change(true);
  }
  resume() {
    this.calls.push('resume');
    return this.change(false);
  }
  /** Like the SDK: the state event comes a moment after the call resolves. */
  private change(paused: boolean) {
    if (this.state) {
      this.state = { ...this.state, paused };
      const state = this.state;
      setTimeout(() => this.emit('player_state_changed', state), 50);
    }
    return Promise.resolve();
  }
  /** Playing "Baby" (or paused). */
  play(paused = false) {
    this.state = {
      paused,
      position: 30_000,
      duration: 180_000,
      track_window: {
        current_track: {
          uri: 'spotify:track:1',
          name: 'Baby',
          duration_ms: 180_000,
          artists: [{ name: 'Os Mutantes' }, { name: 'Gal' }, { name: 'Caetano' }],
          album: {
            name: 'Tropicália',
            images: [
              { url: 'big', width: 640 },
              { url: 'mid', width: 300 },
              { url: 'small', width: 64 },
            ],
          },
        },
      },
    };
    this.emit('player_state_changed', this.state);
  }
}

const sdk = { Player: FakePlayer } as unknown as SpotifySdk;

/** `list.at(i)`, failing the test if it is not there. */
function nth<T>(list: T[], i: number): T {
  const item = list.at(i);
  if (item === undefined) throw new Error(`nothing at ${i}`);
  return item;
}

function fakeApi() {
  const reports: ReceiverReport[] = [];
  const actions: UserActions = { playback: 0, volume: 0 };
  const status = { connected: true, canStream: true, deviceName: 'BMO' };
  let tokens = 0;
  const api: WebPlayerApi = {
    status: vi.fn(() => Promise.resolve({ ...status })),
    token: vi.fn(() => {
      tokens += 1;
      return Promise.resolve({ token: `at-${tokens}`, expiresAt: Date.now() + 3_600_000 });
    }),
    report: vi.fn((body: ReceiverReport) => {
      reports.push(body);
      return Promise.resolve({ userActions: { ...actions } });
    }),
  };
  return { api, reports, actions, status };
}

async function started() {
  const focus = new AudioFocus();
  const server = fakeApi();
  const logs: string[] = [];
  const player = new SpotifyWebPlayer({
    api: server.api,
    focus,
    loadSdk: () => Promise.resolve(sdk),
    log: (m) => logs.push(m),
  });
  player.start();
  await vi.advanceTimersByTimeAsync(0);
  const sdkPlayer = nth(FakePlayer.all, -1);
  return { focus, player, sdkPlayer, logs, ...server };
}

/** Ready and playing, like after "BMO, toca Baby". */
async function playing(paused = false) {
  const t = await started();
  t.sdkPlayer.emit('ready', { device_id: 'web-1' });
  t.sdkPlayer.play(paused);
  await vi.advanceTimersByTimeAsync(0);
  return t;
}

const settle = () => vi.advanceTimersByTimeAsync(100);

beforeEach(() => {
  vi.useFakeTimers();
  FakePlayer.all = [];
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the web player', () => {
  it('becomes the BMO device and reports what it plays', async () => {
    const t = await started();
    expect(t.sdkPlayer.options.name).toBe('BMO');
    const token = await new Promise<string>((done) => t.sdkPlayer.options.getOAuthToken(done));
    expect(token).toBe('at-1');
    t.sdkPlayer.emit('ready', { device_id: 'web-1' });
    t.sdkPlayer.play();
    await settle();
    const last = nth(t.reports, -1);
    expect(last.deviceId).toBe('web-1');
    expect(last.playback).toEqual({
      playing: true,
      loading: false,
      volume: 60,
      item: {
        name: 'Baby',
        by: 'Os Mutantes, Gal',
        album: 'Tropicália',
        image: 'mid',
        durationMs: 180_000,
        progressMs: 30_000,
        uri: 'spotify:track:1',
      },
    });
    expect(last.focus).toEqual({ state: 'active', pausedByFocus: false, ducked: false });
  });

  it('reports every 15 s with a fresh position, and says goodbye when it stops', async () => {
    const t = await playing();
    const before = t.reports.length;
    if (t.sdkPlayer.state) t.sdkPlayer.state = { ...t.sdkPlayer.state, position: 45_000 };
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(t.reports.length).toBe(before + 1);
    expect(nth(t.reports, -1).playback?.item?.progressMs).toBe(45_000);
    t.player.stop();
    await settle();
    expect(t.sdkPlayer.disconnected).toBe(true);
    expect(nth(t.reports, -1)).toEqual({ deviceId: null, playback: null, focus: null });
  });

  it('reuses the token until it is about to expire', async () => {
    const t = await started();
    const get = () => new Promise<string>((done) => t.sdkPlayer.options.getOAuthToken(done));
    expect(await get()).toBe('at-1');
    expect(await get()).toBe('at-1');
    vi.setSystemTime(Date.now() + 3_600_000 - 30_000); // less than a minute left
    expect(await get()).toBe('at-2');
  });

  it('waits for a login that can play here, and starts at once after the QR code', async () => {
    const focus = new AudioFocus();
    const server = fakeApi();
    server.status.canStream = false; // a login from before the web player
    const loadSdk = vi.fn(() => Promise.resolve(sdk));
    const player = new SpotifyWebPlayer({ api: server.api, focus, loadSdk, log: () => {} });
    player.start();
    await settle();
    expect(loadSdk).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(CHECK_MS);
    expect(server.api.status).toHaveBeenCalledTimes(2); // asked again a minute later
    server.status.canStream = true; // connected again by QR code
    player.refresh();
    await settle();
    expect(loadSdk).toHaveBeenCalledTimes(1);
    expect(FakePlayer.all).toHaveLength(1);
    player.stop();
  });

  it('replaces the player of the login from before after a QR code (maybe another account)', async () => {
    const t = await playing();
    const token = (p: FakePlayer) => new Promise<string>((done) => p.options.getOAuthToken(done));
    expect(await token(t.sdkPlayer)).toBe('at-1');
    t.player.refresh(); // the QR code connected a login (App.tsx)
    await settle();
    expect(t.sdkPlayer.disconnected).toBe(true); // never plays on for the old login
    expect(t.reports).toContainEqual({ deviceId: null, playback: null, focus: null });
    expect(FakePlayer.all).toHaveLength(2);
    const next = nth(FakePlayer.all, 1);
    expect(await token(next)).toBe('at-2'); // the new login's token, not the one kept
    next.emit('ready', { device_id: 'web-2' });
    await settle();
    t.sdkPlayer.emit('not_ready', { device_id: 'web-1' }); // late news from the old player
    await settle();
    expect(nth(t.reports, -1).deviceId).toBe('web-2');
    t.player.stop();
  });

  it('lets the player go when Spotify is disconnected, until a new login', async () => {
    const t = await playing();
    t.status.connected = false; // "Desconectar" on the dashboard
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(t.sdkPlayer.disconnected).toBe(true); // the old login stops playing here
    expect(nth(t.reports, -1)).toEqual({ deviceId: null, playback: null, focus: null });
    await vi.advanceTimersByTimeAsync(CHECK_MS);
    expect(FakePlayer.all).toHaveLength(1); // no login, no player: asks again every minute
    t.status.connected = true; // a new login by QR code
    t.player.refresh();
    await settle();
    expect(FakePlayer.all).toHaveLength(2);
    t.player.stop();
  });

  it('lets the player go when the backend has no token for it anymore', async () => {
    const t = await playing();
    vi.mocked(t.api.token).mockRejectedValueOnce(new Error('409 not_connected'));
    const done = vi.fn();
    t.sdkPlayer.options.getOAuthToken(done); // the SDK asks for a new token
    await settle();
    expect(done).not.toHaveBeenCalled();
    expect(t.sdkPlayer.disconnected).toBe(true);
    expect(t.logs).toContain('token: 409 not_connected');
    expect(nth(t.reports, -1).deviceId).toBeNull();
    await vi.advanceTimersByTimeAsync(CHECK_MS); // tries again later, like any failure
    expect(FakePlayer.all).toHaveLength(2);
    t.player.stop();
  });

  it('starts over later when Chromium has no Widevine yet', async () => {
    const t = await started();
    t.sdkPlayer.emit('initialization_error', { message: 'Failed to initialize player' });
    await settle();
    expect(t.sdkPlayer.disconnected).toBe(true);
    expect(nth(t.reports, -1).deviceId).toBeNull();
    expect(t.logs.some((l) => l.startsWith('init:'))).toBe(true);
    await vi.advanceTimersByTimeAsync(CHECK_MS);
    expect(FakePlayer.all).toHaveLength(2); // a new try a minute later
    nth(FakePlayer.all, 1).emit('initialization_error', { message: 'again' });
    await vi.advanceTimersByTimeAsync(CHECK_MS);
    expect(FakePlayer.all).toHaveLength(2); // then waits longer (backoff)
    await vi.advanceTimersByTimeAsync(CHECK_MS);
    expect(FakePlayer.all).toHaveLength(3);
    t.player.stop();
  });

  it('tries again when the SDK cannot be downloaded (offline)', async () => {
    let fail = true;
    const server = fakeApi();
    const player = new SpotifyWebPlayer({
      api: server.api,
      focus: new AudioFocus(),
      loadSdk: () => (fail ? Promise.reject(new Error('offline')) : Promise.resolve(sdk)),
      log: () => {},
    });
    player.start();
    await settle();
    expect(FakePlayer.all).toHaveLength(0);
    fail = false;
    await vi.advanceTimersByTimeAsync(CHECK_MS);
    expect(FakePlayer.all).toHaveLength(1);
    player.stop();
  });
});

describe('audio focus on the web player', () => {
  it('ducks under speech and restores', async () => {
    const t = await playing();
    const speech = t.focus.request('speech');
    await settle();
    expect(t.sdkPlayer.volume).toBeCloseTo(0.18); // 30 % of 60 %
    expect(t.player.focusView().ducked).toBe(true);
    speech.release();
    await settle();
    expect(t.sdkPlayer.volume).toBeCloseTo(0.6);
    expect(t.sdkPlayer.calls).not.toContain('pause');
  });

  it('speech, then a rhythm song, then both end', async () => {
    const t = await playing();
    const speech = t.focus.request('speech'); // BMO talks
    await settle();
    const rhythm = t.focus.request('rhythm'); // a rhythm song starts
    await settle();
    expect(t.sdkPlayer.state?.paused).toBe(true);
    expect(t.sdkPlayer.volume).toBeCloseTo(0.18);
    rhythm.release(); // the song ends, BMO still talks
    await settle();
    expect(t.sdkPlayer.state?.paused).toBe(false);
    expect(t.sdkPlayer.volume).toBeCloseTo(0.18);
    speech.release(); // BMO is done
    await settle();
    expect(t.sdkPlayer.volume).toBeCloseTo(0.6);
    expect(t.sdkPlayer.calls.filter((c) => c === 'resume')).toHaveLength(1);
  });

  it('pauses for a video and stays paused after it (docs/video-mode.md)', async () => {
    const t = await playing();
    const video = t.focus.request('video'); // a YouTube video starts
    await settle();
    expect(t.sdkPlayer.state?.paused).toBe(true);
    expect(t.player.focusView().pausedByFocus).toBe(false); // nothing owed afterwards
    const mic = t.focus.request('microphone'); // someone talks during the video
    await settle();
    mic.release();
    await settle();
    video.release(); // the video mode closes
    await settle();
    expect(t.sdkPlayer.calls).not.toContain('resume');
    expect(t.sdkPlayer.state?.paused).toBe(true);
    expect(t.sdkPlayer.volume).toBeCloseTo(0.6); // the volume is back for the next play
    expect(t.player.focusView()).toEqual({ state: 'active', pausedByFocus: false, ducked: false });
  });

  it('a rhythm song after a video still resumes what it paused', async () => {
    const t = await playing();
    const video = t.focus.request('video');
    await settle();
    video.release();
    await settle();
    t.sdkPlayer.calls.length = 0;
    await t.sdkPlayer.resume(); // played again from the phone
    await settle();
    const rhythm = t.focus.request('rhythm');
    await settle();
    rhythm.release();
    await settle();
    expect(t.sdkPlayer.calls.filter((c) => c === 'resume')).toHaveLength(2);
    expect(t.sdkPlayer.state?.paused).toBe(false);
  });

  it('keeps a song the person paused during an interruption paused', async () => {
    const t = await playing();
    const rhythm = t.focus.request('rhythm');
    await settle();
    t.actions.playback += 2; // "continua a música"... "pausa a música" (counted by the backend)
    rhythm.release();
    await settle();
    expect(t.sdkPlayer.calls).not.toContain('resume');
    expect(t.player.focusView()).toEqual({ state: 'active', pausedByFocus: false, ducked: false });
  });

  it('keeps a volume the person chose', async () => {
    const t = await playing();
    const speech = t.focus.request('speech');
    await settle();
    t.sdkPlayer.volume = 0.28; // "mais alto" while BMO talks (Web API → this device)
    t.actions.volume += 1;
    speech.release();
    await settle();
    expect(t.sdkPlayer.volume).toBeCloseTo(0.28);
  });

  it('keeps a volume changed in the Spotify app (BMO never heard about it)', async () => {
    const t = await playing();
    const speech = t.focus.request('speech');
    await settle();
    t.sdkPlayer.volume = 0.4; // the phone's volume slider: no request counted by the backend
    speech.release();
    await settle();
    expect(t.sdkPlayer.volume).toBeCloseTo(0.4);
  });

  it('keeps a volume asked by voice even when it equals the ducked one', async () => {
    const t = await playing();
    const speech = t.focus.request('speech');
    await settle();
    t.actions.volume += 1; // "volume 18" while BMO talks: same number, but the person's choice
    speech.release();
    await settle();
    expect(t.sdkPlayer.volume).toBeCloseTo(0.18);
  });

  it('does not resume twice what someone resumed on the phone during a rhythm song', async () => {
    const t = await playing();
    const rhythm = t.focus.request('rhythm');
    await settle();
    t.sdkPlayer.play(); // resumed from the Spotify app: nothing counted by the backend
    await settle();
    rhythm.release();
    await settle();
    expect(t.sdkPlayer.calls.filter((c) => c === 'resume')).toHaveLength(0);
  });

  it('sees a phone resume that comes before the SDK confirms the pause', async () => {
    const t = await playing();
    const rhythm = t.focus.request('rhythm');
    await vi.advanceTimersByTimeAsync(0); // paused by focus; the SDK's event is not here yet
    expect(t.sdkPlayer.calls).toContain('pause');
    t.sdkPlayer.play(); // resumed from the Spotify app right away
    await settle();
    rhythm.release();
    await settle();
    expect(t.sdkPlayer.calls.filter((c) => c === 'resume')).toHaveLength(0);
  });

  it('a track change during an interruption', async () => {
    const t = await playing();
    let speech = t.focus.request('speech');
    await settle();
    t.actions.playback += 1; // "próxima" while BMO talks: the volume still comes back
    speech.release();
    await settle();
    expect(t.sdkPlayer.volume).toBeCloseTo(0.6);
    const rhythm = t.focus.request('rhythm');
    await settle();
    // The person skips during the rhythm song: Spotify plays the next one at once.
    t.actions.playback += 1;
    t.sdkPlayer.play();
    await settle();
    rhythm.release();
    await settle();
    expect(t.sdkPlayer.calls.filter((c) => c === 'resume')).toHaveLength(0); // not twice
    speech = t.focus.request('speech');
    speech.release();
  });

  it('does not resume what was not playing before the rhythm song', async () => {
    const t = await playing(true);
    const rhythm = t.focus.request('rhythm');
    await settle();
    rhythm.release();
    await settle();
    expect(t.sdkPlayer.calls).not.toContain('resume');
    expect(t.sdkPlayer.state?.paused).toBe(true);
  });

  it('never touches Spotify playing on another device', async () => {
    const t = await started();
    t.sdkPlayer.emit('ready', { device_id: 'web-1' }); // ready, but the phone is playing
    const speech = t.focus.request('speech');
    const rhythm = t.focus.request('rhythm');
    await settle();
    rhythm.release();
    speech.release();
    await settle();
    expect(t.sdkPlayer.calls).toEqual([]);
  });

  it('a player hiccup never leaves the music quiet', async () => {
    const t = await playing();
    const rhythm = t.focus.request('rhythm');
    await settle();
    expect(t.sdkPlayer.state?.paused).toBe(true);
    t.sdkPlayer.emit('not_ready', { device_id: 'web-1' }); // the connection dropped
    rhythm.release(); // nothing can be restored right now: still owed
    await settle();
    expect(t.player.focusView()).toMatchObject({ pausedByFocus: true, ducked: true });
    t.sdkPlayer.emit('ready', { device_id: 'web-1' }); // back
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS); // the next tick pays what is owed
    expect(t.sdkPlayer.state?.paused).toBe(false);
    expect(t.sdkPlayer.volume).toBeCloseTo(0.6);
    expect(t.player.focusView()).toEqual({ state: 'active', pausedByFocus: false, ducked: false });
  });
});

describe('the SDK', () => {
  it('maps a state without a track to nothing', () => {
    expect(playbackView(null, 0.5)).toBeNull();
    expect(
      playbackView(
        { paused: true, position: 0, duration: 0, track_window: { current_track: null } },
        1,
      ),
    ).toBeNull();
  });

  it('is downloaded once, and again after a failure', async () => {
    const win = {} as Window;
    const added: HTMLScriptElement[] = [];
    const doc = {
      createElement: () => {
        const el = { remove: vi.fn() } as unknown as HTMLScriptElement;
        return el;
      },
      head: { appendChild: (el: HTMLScriptElement) => added.push(el) },
    } as unknown as Document;
    const first = loadSpotifySdk(doc, win);
    expect(added).toHaveLength(1);
    expect(nth(added, 0).src).toBe(SDK_URL);
    nth(added, 0).onerror?.(new Event('error'));
    await expect(first).rejects.toThrow('did not load');
    const second = loadSpotifySdk(doc, win);
    expect(added).toHaveLength(2); // tried again
    win.Spotify = sdk;
    win.onSpotifyWebPlaybackSDKReady?.();
    await expect(second).resolves.toBe(sdk);
    await expect(loadSpotifySdk(doc, win)).resolves.toBe(sdk); // no third script
    expect(added).toHaveLength(2);
  });
});
