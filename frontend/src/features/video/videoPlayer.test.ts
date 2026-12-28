import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { AudioFocus } from '../audio/focus';
import type { VideoItem } from '../../protocol/events';
import {
  DEFAULT_VOLUME,
  faceNeeded,
  nextPlayable,
  NOTICES,
  VideoController,
  videoButton,
  videoLine,
  VOLUME_KEY,
  type VideoQueue,
  type VideoView,
} from './videoPlayer';
import { VideoMode } from './VideoMode';
import { PLAYER_HOST, YT_STATE, type YtNamespace, type YtPlayerOptions } from './youtubeApi';

const ITEMS: VideoItem[] = [
  { id: 'aaaaaaaaaaa', title: 'Um', channel: 'C1' },
  { id: 'bbbbbbbbbbb', title: 'Dois', channel: 'C2' },
  { id: 'ccccccccccc', title: 'Três', channel: '' },
];

/** YouTube's player, faked: events come a moment after each call, like the real one. */
class FakeYT {
  static all: FakeYT[] = [];
  calls: string[] = [];
  current: string;
  destroyed = false;
  state: number = YT_STATE.UNSTARTED;
  /** Videos whose owner forbids embedding (error 150). */
  static blocked = new Set<string>();

  constructor(
    readonly element: unknown,
    readonly options: YtPlayerOptions,
  ) {
    FakeYT.all.push(this);
    this.current = options.videoId ?? '';
  }
  private later(fn: () => void) {
    void Promise.resolve().then(() => !this.destroyed && fn());
  }
  private emit(state: number) {
    this.later(() => {
      this.state = state;
      this.options.events?.onStateChange?.({ data: state, target: this });
    });
  }
  /** Like the real player (measured): switching away from a playing video first reports it
   * paused, then unstarted, before the new one buffers. */
  private leave() {
    if (this.state !== YT_STATE.PLAYING && this.state !== YT_STATE.BUFFERING) return;
    this.emit(YT_STATE.PAUSED);
    this.emit(YT_STATE.UNSTARTED);
  }
  ready() {
    this.options.events?.onReady?.({ target: this });
  }
  playVideo() {
    this.calls.push('play');
    if (FakeYT.blocked.has(this.current)) {
      this.later(() => this.options.events?.onError?.({ data: 150, target: this }));
    } else this.emit(YT_STATE.PLAYING);
  }
  pauseVideo() {
    this.calls.push('pause');
    this.emit(YT_STATE.PAUSED);
  }
  loadVideoById(id: string) {
    this.calls.push(`load ${id}`);
    this.current = id;
    this.leave();
    if (FakeYT.blocked.has(id)) {
      this.later(() => this.options.events?.onError?.({ data: 150, target: this }));
      return;
    }
    this.emit(YT_STATE.BUFFERING);
    this.emit(YT_STATE.PLAYING);
  }
  cueVideoById(id: string) {
    this.calls.push(`cue ${id}`);
    this.current = id;
    this.leave();
    this.emit(YT_STATE.CUED);
  }
  setVolume(v: number) {
    this.calls.push(`volume ${v}`);
  }
  unMute() {
    this.calls.push('unmute');
  }
  destroy() {
    this.destroyed = true;
  }
  /** The video ends by itself. */
  end() {
    this.emit(YT_STATE.ENDED);
  }
  /** Someone taps the video itself (the touchscreen): YouTube toggles it, not BMO. */
  tap(play: boolean) {
    this.emit(play ? YT_STATE.PLAYING : YT_STATE.PAUSED);
  }
}

const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function setup(
  opts: {
    queue?: Partial<VideoQueue>;
    storage?: Map<string, string>;
    loadApi?: () => Promise<YtNamespace>;
  } = {},
) {
  FakeYT.all = [];
  FakeYT.blocked = new Set();
  const focus = new AudioFocus();
  const reports: string[] = [];
  const views: VideoView[] = [];
  const store = opts.storage ?? new Map<string, string>();
  const timers: (() => void)[] = [];
  const host = {
    ownerDocument: { createElement: () => ({}) },
    replaceChildren: () => undefined,
  } as unknown as HTMLElement;
  const api = { loaded: 1, Player: FakeYT } as unknown as YtNamespace;
  const c = new VideoController(
    host,
    { seq: 1, items: ITEMS, index: 0, ...opts.queue },
    {
      loadApi: opts.loadApi ?? (() => Promise.resolve(api)),
      focus,
      report: (seq, index, status) => reports.push(`${seq}:${index}:${status}`),
      onView: (v) => views.push(v),
      storage: {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => void store.set(k, v),
      },
      origin: 'http://localhost:5173',
      setTimer: (fn) => timers.push(fn),
      clearTimer: () => undefined,
    },
  );
  const view = () => c.view();
  const yt = () => {
    const p = FakeYT.all.at(-1);
    if (!p) throw new Error('no player yet');
    return p;
  };
  return { c, focus, reports, views, store, timers, view, yt };
}

async function playing(opts: Parameters<typeof setup>[0] = {}) {
  const t = setup(opts);
  t.c.start();
  await settle();
  t.yt().ready();
  await settle();
  return t;
}

describe('the video player', () => {
  it("opens YouTube's privacy-enhanced player and plays once ready, with sound", async () => {
    const t = await playing({ storage: new Map([[VOLUME_KEY, '60']]) });
    const o = t.yt().options;
    expect(o.host).toBe(PLAYER_HOST);
    expect(o.videoId).toBe('aaaaaaaaaaa'); // never without a video: it would never be ready
    expect(o.playerVars).toMatchObject({
      autoplay: 0,
      controls: 0,
      rel: 0,
      fs: 0,
      origin: 'http://localhost:5173',
    });
    expect(t.yt().calls).toEqual(['volume 60', 'unmute', 'play']);
    expect(t.view()).toMatchObject({ status: 'playing', hidden: false, volume: 60 });
    expect(t.reports).toEqual(['1:0:loading', '1:0:playing']);
  });

  it('a conversation pauses it and shows the face; it goes on afterwards', async () => {
    const t = await playing();
    const mic = t.focus.request('microphone'); // "Hey BMO" or the triangle
    await settle();
    expect(t.view()).toMatchObject({ status: 'paused', hidden: true });
    mic.release(); // the person finished: BMO answers
    const speech = t.focus.request('speech');
    await settle();
    expect(t.view()).toMatchObject({ status: 'paused', hidden: true });
    expect(t.yt().calls.at(-1)).toBe('pause'); // never playing behind BMO's face
    speech.release();
    await settle();
    expect(t.view()).toMatchObject({ status: 'playing', hidden: false });
    expect(t.yt().calls.at(-1)).toBe('play');
  });

  it('stays paused through the thinking between the question and the answer', async () => {
    const t = await playing();
    t.c.setBlocked(true); // the assistant is listening / thinking / speaking
    await settle();
    expect(t.view()).toMatchObject({ status: 'paused', hidden: true });
    t.c.setBlocked(false);
    await settle();
    expect(t.view()).toMatchObject({ status: 'playing', hidden: false });
  });

  it('a video the person paused stays paused after a conversation', async () => {
    const t = await playing();
    t.c.press({ kind: 'toggle' });
    await settle();
    expect(t.view().status).toBe('paused');
    t.c.setBlocked(true);
    await settle();
    t.c.setBlocked(false);
    await settle();
    expect(t.view().status).toBe('paused');
    t.c.press({ kind: 'toggle' });
    await settle();
    expect(t.view().status).toBe('playing');
  });

  it('a short conversation does not take its own pause for a tap on the video', async () => {
    const t = await playing();
    t.c.setBlocked(true);
    t.c.setBlocked(false); // over before YouTube even said "paused"
    await settle();
    expect(t.view().status).toBe('playing');
  });

  it("never plays behind BMO's face, even when YouTube starts by itself", async () => {
    const t = await playing();
    t.c.setBlocked(true);
    await settle();
    const calls = t.yt().calls.length;
    t.yt().tap(true); // e.g. after an ad, while the face is showing
    await settle();
    expect(t.yt().calls.slice(calls)).toEqual(['pause']);
    expect(t.view()).toMatchObject({ status: 'paused', hidden: true });
  });

  it('a tap on the video itself counts as the person', async () => {
    const t = await playing();
    t.yt().tap(false);
    await settle();
    t.c.setBlocked(true);
    await settle();
    t.c.setBlocked(false);
    await settle();
    expect(t.view().status).toBe('paused');
    t.yt().tap(true);
    await settle();
    expect(t.view().status).toBe('playing');
  });

  it('voice requests made during the conversation take effect at its end', async () => {
    const t = await playing();
    t.c.setBlocked(true);
    await settle();
    t.c.control('next'); // "próximo vídeo"
    await settle();
    expect(t.yt().calls.at(-1)).toBe('cue bbbbbbbbbbb'); // ready, not playing yet
    expect(t.view()).toMatchObject({ index: 1, hidden: true });
    t.c.setBlocked(false);
    await settle();
    expect(t.view()).toMatchObject({ index: 1, status: 'playing', hidden: false });

    t.c.setBlocked(true);
    t.c.control('pause'); // "pausa o vídeo"
    t.c.setBlocked(false);
    await settle();
    expect(t.view().status).toBe('paused');
    t.c.control('resume'); // "continua o vídeo"
    await settle();
    expect(t.view().status).toBe('playing');
  });

  it('plays the list in order, and the end waits for A', async () => {
    const t = await playing();
    t.yt().end();
    await settle();
    expect(t.yt().calls.at(-1)).toBe('load bbbbbbbbbbb');
    t.yt().end();
    await settle();
    t.yt().end();
    await settle();
    expect(t.view()).toMatchObject({ index: 2, status: 'ended' });
    expect(videoLine(t.view())).toContain('Acabou a lista');
    t.c.press({ kind: 'toggle' });
    await settle();
    expect(t.view().status).toBe('playing');
  });

  it('skips a video that cannot play here, and says so for a moment', async () => {
    const t = setup();
    FakeYT.blocked.add('bbbbbbbbbbb');
    t.c.start();
    await settle();
    t.yt().ready();
    await settle();
    t.c.press({ kind: 'move', step: 1 });
    await settle();
    expect(t.view()).toMatchObject({ index: 2, status: 'playing', notice: NOTICES.skipped });
    t.timers.forEach((fn) => fn());
    expect(t.view().notice).toBeNull();
    t.c.press({ kind: 'move', step: -1 }); // ◀ jumps over the one that failed
    await settle();
    expect(t.view().index).toBe(0);
  });

  it('◀ ▶ while a video plays: the next one plays too', async () => {
    const t = await playing();
    expect(t.yt().state).toBe(YT_STATE.PLAYING);
    t.c.press({ kind: 'move', step: 1 }); // YouTube reports the old one paused first
    await settle();
    expect(t.view()).toMatchObject({ index: 1, status: 'playing' });
    expect(t.yt().calls.at(-1)).toBe('load bbbbbbbbbbb');
    t.c.press({ kind: 'move', step: -1 });
    await settle();
    expect(t.view()).toMatchObject({ index: 0, status: 'playing' });
    t.yt().tap(false); // a real tap still pauses it
    await settle();
    expect(t.view().status).toBe('paused');
  });

  it('when no video of the list can play, it says so and waits', async () => {
    const t = setup({ queue: { items: ITEMS.slice(0, 2) } });
    FakeYT.blocked = new Set(['aaaaaaaaaaa', 'bbbbbbbbbbb']);
    t.c.start();
    await settle();
    t.yt().ready();
    await settle();
    expect(t.view()).toMatchObject({ status: 'failed', notice: NOTICES.allFailed });
    expect(t.reports.at(-1)).toBe('1:1:failed');
    t.c.press({ kind: 'toggle' });
    await settle();
    expect(t.view().status).toBe('failed');
  });

  it('◀ ▶ stop at the ends; up/down change and remember the volume', async () => {
    const t = await playing();
    t.c.press({ kind: 'move', step: -1 });
    expect(t.view().index).toBe(0);
    for (let i = 0; i < 4; i++) t.c.press({ kind: 'volume', step: 1 });
    expect(t.view().volume).toBe(100);
    t.c.press({ kind: 'volume', step: -1 });
    expect(t.view().volume).toBe(90);
    expect(t.store.get(VOLUME_KEY)).toBe('90');
    expect(t.yt().calls.at(-1)).toBe('volume 90');
    expect(setup({ storage: new Map([[VOLUME_KEY, 'loud']]) }).view().volume).toBe(DEFAULT_VOLUME);
  });

  it('a new list starts over; the same one again does nothing', async () => {
    const t = await playing();
    t.c.setQueue({ seq: 1, items: ITEMS, index: 0 });
    t.c.setQueue({ seq: 2, items: [ITEMS[2]!], index: 0 });
    await settle();
    expect(t.yt().calls.filter((c) => c.startsWith('load'))).toEqual(['load ccccccccccc']);
    expect(t.view()).toMatchObject({ count: 1, status: 'playing' });
    expect(t.reports.at(-1)).toBe('2:0:playing');
  });

  it('a list that arrives while YouTube loads is the one that plays', async () => {
    const t = setup();
    t.c.start();
    await settle();
    t.c.setQueue({ seq: 2, items: [ITEMS[1]!], index: 0 });
    t.yt().ready();
    await settle();
    expect(t.yt().calls).toContain('load bbbbbbbbbbb');
    expect(t.view()).toMatchObject({ status: 'playing', item: ITEMS[1] });
  });

  it('waits while BMO is still talking when the mode opens', async () => {
    const t = setup();
    t.c.setBlocked(true);
    t.c.start();
    await settle();
    t.yt().ready();
    await settle();
    expect(t.yt().calls).not.toContain('play');
    t.c.setBlocked(false);
    await settle();
    expect(t.view().status).toBe('playing');
  });

  it('without YouTube (offline) it says so, and A tries again', async () => {
    let fail = true;
    const api = { loaded: 1, Player: FakeYT } as unknown as YtNamespace;
    const t = setup({
      loadApi: () => (fail ? Promise.reject(new Error('offline')) : Promise.resolve(api)),
    });
    t.c.start();
    await settle();
    expect(t.view()).toMatchObject({ status: 'failed', notice: NOTICES.noApi });
    fail = false;
    t.c.press({ kind: 'toggle' });
    await settle();
    t.yt().ready();
    await settle();
    expect(t.view()).toMatchObject({ status: 'playing', notice: null });
  });

  it('closing stops it for good: the focus is released, the player destroyed', async () => {
    const t = await playing();
    const music = t.focus.request('music');
    expect(music.state()).toBe('suspended'); // Spotify waits under a video
    t.c.destroy();
    expect(t.yt().destroyed).toBe(true);
    expect(music.state()).toBe('active');
    const before = t.reports.length;
    t.yt().end();
    await settle();
    expect(t.reports.length).toBe(before);
  });
});

describe('buttons and helpers', () => {
  it('follows the music mode convention', () => {
    expect(videoButton('a')).toEqual({ kind: 'toggle' });
    expect(videoButton('b')).toEqual({ kind: 'leave' });
    expect(videoButton('select')).toEqual({ kind: 'talk' });
    expect(videoButton('right')).toEqual({ kind: 'move', step: 1 });
    expect(videoButton('down')).toEqual({ kind: 'volume', step: -1 });
    expect(videoButton('start')).toEqual({ kind: 'none' }); // sleep: the backend
  });

  it("knows when BMO's face is needed instead of the video", () => {
    const idle = { assistant: 'idle', talking: false, capture: false, pairing: false } as const;
    expect(faceNeeded(idle)).toBe(false);
    for (const assistant of ['listening', 'transcribing', 'thinking', 'speaking'] as const) {
      expect(faceNeeded({ ...idle, assistant }), assistant).toBe(true);
    }
    expect(faceNeeded({ ...idle, assistant: 'offline' })).toBe(false);
    expect(faceNeeded({ ...idle, talking: true })).toBe(true);
    expect(faceNeeded({ ...idle, capture: true })).toBe(true); // the camera preview
    expect(faceNeeded({ ...idle, pairing: true })).toBe(true); // the Spotify QR code
  });

  it('finds the next playable video, never past the ends', () => {
    expect(nextPlayable(5, new Set([1, 2]), 0, 1)).toBe(3);
    expect(nextPlayable(5, new Set([3]), 4, -1)).toBe(2);
    expect(nextPlayable(3, new Set(), 2, 1)).toBeNull();
    expect(nextPlayable(3, new Set(), 0, -1)).toBeNull();
  });
});

describe('nothing over the player (YouTube requires it)', () => {
  it('draws the line under the video, never inside its frame', () => {
    const html = renderToStaticMarkup(
      createElement(VideoMode, {
        queue: { seq: 1, items: ITEMS, index: 0 },
        control: null,
        blocked: false,
        wakeListening: true,
        onLeave: () => undefined,
        onTalk: () => undefined,
        report: () => undefined,
      }),
    );
    expect(html).toContain('<div class="video-frame"></div>'); // only YouTube's iframe goes in
    expect(html).toMatch(/<div class="video-strip">.*Hey BMO/); // privacy: still visible
  });

  it("stacks above every other layer of BMO's screen", () => {
    const root = join(__dirname, '..', '..');
    const css = cssFiles(root).map((f) => [f, readFileSync(f, 'utf8')] as const);
    const videoCss = css.find(([f]) => f.endsWith('video.css'))![1];
    const video = Number(/\.video \{[^}]*z-index: (\d+)/.exec(videoCss)?.[1]);
    expect(video).toBeGreaterThan(0);
    for (const [file, text] of css) {
      if (file.endsWith('video.css')) continue;
      for (const m of text.matchAll(/([^{}]+)\{[^}]*z-index: (\d+)/g)) {
        const selector = m[1]!.trim();
        if (selector === '.shutdown') continue; // turning off wins over everything
        expect(Number(m[2]), `${file}: ${selector}`).toBeLessThan(video);
      }
    }
  });
});

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return cssFiles(path);
    return name.endsWith('.css') ? [path] : [];
  });
}
