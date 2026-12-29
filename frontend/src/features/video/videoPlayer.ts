import { audioFocus, type AudioFocus, type FocusHandle, type FocusState } from '../audio/focus';
import type {
  AssistantStateName,
  ButtonName,
  VideoAction,
  VideoItem,
  VideoStatus,
} from '../../protocol/events';
import {
  loadYouTubeApi,
  PLAYER_HOST,
  YT_STATE,
  type YtNamespace,
  type YtPlayer,
} from './youtubeApi';

/**
 * The video mode's player (docs/video-mode.md): YouTube's embedded player over BMO's face,
 * playing the list the backend found. Holds the `video` seat in the audio focus: someone
 * talking (or BMO answering) pauses the video and hides it, so BMO's face is back; it goes
 * on afterwards. Nothing is ever drawn over the player, it never plays hidden, and the ads
 * are YouTube's.
 */

export type VideoEffect =
  | { kind: 'leave' }
  | { kind: 'talk' }
  | { kind: 'toggle' }
  | { kind: 'move'; step: 1 | -1 }
  | { kind: 'volume'; step: 1 | -1 }
  | { kind: 'none' };

/** The music mode's convention: A play/pause, ◀▶ previous/next, up/down volume, B back. The
 * triangle's hold (START) does nothing here: the backend ignores it while an overlay is open. */
export function videoButton(button: ButtonName): VideoEffect {
  switch (button) {
    case 'b':
      return { kind: 'leave' };
    case 'select':
      return { kind: 'talk' };
    case 'a':
      return { kind: 'toggle' };
    case 'left':
      return { kind: 'move', step: -1 };
    case 'right':
      return { kind: 'move', step: 1 };
    case 'up':
      return { kind: 'volume', step: 1 };
    case 'down':
      return { kind: 'volume', step: -1 };
    default:
      return { kind: 'none' };
  }
}

/** Assistant states with no conversation under way. */
const NO_CONVERSATION: ReadonlySet<AssistantStateName> = new Set<AssistantStateName>([
  'idle',
  'sleeping',
  'offline',
  'error',
]);

/** BMO's face is needed now, so the video pauses and hides: a conversation (from the first
 * word to the end of the answer, thinking included), BMO's voice, the camera, the Spotify QR
 * code. */
export function faceNeeded(screen: {
  assistant: AssistantStateName;
  talking: boolean;
  capture: boolean;
  pairing: boolean;
}): boolean {
  return (
    !NO_CONVERSATION.has(screen.assistant) || screen.talking || screen.capture || screen.pairing
  );
}

export const VOLUME_STEP = 10;
export const DEFAULT_VOLUME = 80;
export const VOLUME_KEY = 'bmo.video.volume';
export const NOTICE_MS = 4000;

export const NOTICES = {
  skipped: 'Esse vídeo não pode passar aqui. Indo para o próximo…',
  allFailed: 'Nenhum desses vídeos pode passar no BMO.',
  noApi: 'BMO não conseguiu abrir o YouTube. Tem internet? A tenta de novo.',
  autoplay: 'Aperte A para começar.',
} as const;

/** The next video that has not failed, from `from` going `dir`; null past the list's end. */
export function nextPlayable(
  count: number,
  failed: ReadonlySet<number>,
  from: number,
  dir: 1 | -1,
): number | null {
  for (let i = from + dir; i >= 0 && i < count; i += dir) if (!failed.has(i)) return i;
  return null;
}

export interface VideoQueue {
  seq: number;
  items: VideoItem[];
  index: number;
}

export interface VideoView {
  status: VideoStatus;
  index: number;
  count: number;
  item: VideoItem | null;
  volume: number;
  /** BMO's face shows instead: a conversation, the camera, the Spotify QR code. */
  hidden: boolean;
  notice: string | null;
}

export function stateIcon(status: VideoStatus): string {
  return { loading: '…', playing: '▶', paused: '❚❚', ended: '■', failed: '!' }[status];
}

/** The one line under the video: a notice, else what plays (and the hint when it waits). */
export function videoLine(v: VideoView | null): string {
  if (!v) return 'Abrindo o YouTube…';
  if (v.notice) return v.notice;
  const what = v.item ? [v.item.title, v.item.channel].filter(Boolean).join(' — ') : '';
  if (v.status === 'ended') return 'Acabou a lista · A vê de novo · B volta';
  if (v.status === 'paused') return `Pausado · A continua · ${what}`;
  if (v.status === 'loading') return `Carregando… ${what}`;
  return what;
}

export interface VideoDeps {
  loadApi: () => Promise<YtNamespace>;
  focus: AudioFocus;
  /** What the player does now, for the backend (`video_state`); sent when it changes. */
  report: (seq: number, index: number, status: VideoStatus) => void;
  onView: (view: VideoView) => void;
  storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  origin: string;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
}

export class VideoController {
  private readonly deps: VideoDeps;
  private player: YtPlayer | null = null;
  private ready = false;
  private destroyed = false;
  private apiFailed = false;
  private lease: FocusHandle | null = null;
  private focus: FocusState = 'active';
  private blocked = false;
  /** The person wants it playing (A, voice, a tap on the video). */
  private want = true;
  private seq: number;
  private items: VideoItem[];
  private index: number;
  /** Which video the player holds now (null: none yet). */
  private loaded: { seq: number; index: number } | null = null;
  private failed = new Set<number>();
  private dir: 1 | -1 = 1;
  private status: VideoStatus = 'loading';
  private started = false;
  private reported = '';
  private volume: number;
  private notice: string | null = null;
  private noticeTimer: unknown = null;
  // Our own play/pause calls, so their events are not taken for a tap on the video.
  private expectPause = false;
  private expectPlay = false;

  constructor(
    private readonly host: HTMLElement,
    queue: VideoQueue,
    deps: Partial<VideoDeps> = {},
  ) {
    this.deps = {
      loadApi: () => loadYouTubeApi(),
      focus: audioFocus,
      report: () => undefined,
      onView: () => undefined,
      storage: typeof localStorage === 'undefined' ? null : localStorage,
      origin: typeof window === 'undefined' ? '' : window.location.origin,
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      ...deps,
    };
    this.seq = queue.seq;
    this.items = queue.items;
    this.index = Math.min(queue.index, queue.items.length - 1);
    const raw = this.deps.storage?.getItem(VOLUME_KEY) ?? null;
    const saved = raw === null ? NaN : Number(raw);
    this.volume = Number.isInteger(saved) && saved >= 0 && saved <= 100 ? saved : DEFAULT_VOLUME;
  }

  start(): void {
    this.lease = this.deps.focus.request('video', {
      onChange: (state) => {
        this.focus = state;
        this.apply();
      },
      // Removed for good by something stronger (never expected here): stay hidden.
      onLoss: (kind) => {
        if (kind !== 'stop') return;
        this.lease = null;
        this.focus = 'suspended';
        this.apply();
      },
    });
    this.setStatus('loading');
    void this.boot();
  }

  destroy(): void {
    this.destroyed = true;
    this.lease?.release();
    this.lease = null;
    if (this.noticeTimer !== null) this.deps.clearTimer(this.noticeTimer);
    try {
      this.player?.destroy();
    } catch {
      // the iframe is gone with the page anyway
    }
    this.player = null;
    this.host.replaceChildren();
  }

  /** A new list from the backend (a new `seq`): from its first video, playing. */
  setQueue(queue: VideoQueue): void {
    if (queue.seq === this.seq) return;
    this.seq = queue.seq;
    this.items = queue.items;
    this.failed.clear();
    this.want = true;
    this.go(Math.min(queue.index, queue.items.length - 1), 1);
  }

  /** Something else needs the screen (the camera, a QR code, a conversation). */
  setBlocked(blocked: boolean): void {
    if (blocked === this.blocked) return;
    this.blocked = blocked;
    this.apply();
  }

  /** Asked by voice. During the conversation that asked it, it takes effect at its end. */
  control(action: VideoAction): void {
    if (action === 'pause' || action === 'resume') {
      this.want = action === 'resume';
      this.apply();
    } else {
      this.move(action === 'next' ? 1 : -1);
    }
  }

  /** A button (VideoMode ignores them while BMO's face is showing). */
  press(effect: VideoEffect): void {
    switch (effect.kind) {
      case 'toggle':
        if (this.apiFailed) {
          this.setStatus('loading');
          void this.boot();
          return;
        }
        if (this.status === 'failed') return;
        this.want = !this.want || this.status === 'ended';
        this.apply();
        return;
      case 'move':
        this.move(effect.step);
        return;
      case 'volume':
        this.volume = Math.max(0, Math.min(100, this.volume + effect.step * VOLUME_STEP));
        this.player?.setVolume(this.volume);
        this.deps.storage?.setItem(VOLUME_KEY, String(this.volume));
        this.emit();
        return;
      default:
        return;
    }
  }

  view(): VideoView {
    return {
      status: this.status,
      index: this.index,
      count: this.items.length,
      item: this.items[this.index] ?? null,
      volume: this.volume,
      hidden: this.suspended(),
      notice: this.notice,
    };
  }

  // --- inside ---------------------------------------------------------------------------------

  private suspended(): boolean {
    return this.focus === 'suspended' || this.blocked;
  }

  private shouldPlay(): boolean {
    return this.want && !this.suspended() && !this.destroyed;
  }

  private async boot(): Promise<void> {
    this.apiFailed = false;
    let YT: YtNamespace;
    try {
      YT = await this.deps.loadApi();
    } catch {
      if (this.destroyed) return;
      this.apiFailed = true;
      this.fail(NOTICES.noApi);
      return;
    }
    if (this.destroyed || this.player) return;
    const element = this.host.ownerDocument.createElement('div');
    this.host.replaceChildren(element);
    const item = this.items[this.index];
    if (!item) return;
    this.loaded = { seq: this.seq, index: this.index };
    // Always with a video: without one the player never becomes ready. It starts only when
    // BMO's face is not needed (no `autoplay`: playVideo once ready).
    this.player = new YT.Player(element, {
      host: PLAYER_HOST,
      width: '100%',
      height: '100%',
      videoId: item.id,
      playerVars: {
        autoplay: 0,
        controls: 0,
        playsinline: 1,
        rel: 0,
        fs: 0,
        disablekb: 1,
        iv_load_policy: 3,
        origin: this.deps.origin,
      },
      events: {
        onReady: () => this.onReady(),
        onStateChange: (e) => this.onState(e.data),
        onError: () => this.onError(),
        onAutoplayBlocked: () => {
          this.want = false;
          this.say(NOTICES.autoplay);
          this.setStatus('paused');
        },
      },
    });
  }

  private onReady(): void {
    if (this.destroyed || !this.player) return;
    this.ready = true;
    this.player.setVolume(this.volume);
    this.player.unMute();
    if (this.loaded?.seq !== this.seq || this.loaded.index !== this.index) {
      this.go(this.index, this.dir); // the list changed while the player was loading
      return;
    }
    this.apply();
  }

  private onState(state: number): void {
    if (this.destroyed) return;
    switch (state) {
      case YT_STATE.PLAYING: {
        this.started = true;
        const ours = this.expectPlay;
        this.expectPlay = false;
        if (this.suspended()) {
          this.pause(); // started just as BMO's face was needed: wait
          return;
        }
        if (!this.want && !ours) this.want = true; // a tap on the video
        if (!this.want) {
          this.pause();
          return;
        }
        this.setStatus('playing');
        return;
      }
      case YT_STATE.PAUSED: {
        const ours = this.expectPause;
        this.expectPause = false;
        // A tap on the video. Not before this video started: switching away from a playing
        // one, YouTube first reports the old one paused (measured), and nobody tapped.
        if (!ours && this.started && !this.suspended()) this.want = false;
        this.setStatus(this.started ? 'paused' : this.status);
        return;
      }
      case YT_STATE.BUFFERING:
        if (!this.started) this.setStatus('loading');
        return;
      case YT_STATE.CUED:
        this.setStatus(this.want ? 'loading' : 'paused');
        if (this.shouldPlay()) this.play();
        return;
      case YT_STATE.ENDED: {
        this.started = false;
        const next = nextPlayable(this.items.length, this.failed, this.index, 1);
        if (next !== null) {
          this.go(next, 1);
          return;
        }
        this.want = false; // the end of the list: A plays the last one again
        this.setStatus('ended');
        return;
      }
      default:
        return;
    }
  }

  /** YouTube's errors (2 bad id, 5 player, 100 gone, 101/150 the owner forbids embedding,
   * 153 no referrer): this video cannot play here; on to the next one that might. */
  private onError(): void {
    if (this.destroyed) return;
    this.failed.add(this.index);
    const next =
      nextPlayable(this.items.length, this.failed, this.index, this.dir) ??
      nextPlayable(this.items.length, this.failed, this.index, this.dir === 1 ? -1 : 1);
    if (next === null) {
      this.want = false;
      this.fail(NOTICES.allFailed);
      return;
    }
    this.say(NOTICES.skipped);
    this.go(next, next > this.index ? 1 : -1);
  }

  private move(step: 1 | -1): void {
    const next = nextPlayable(this.items.length, this.failed, this.index, step);
    if (next === null) return;
    this.want = true;
    this.go(next, step);
  }

  /** Show video `index`: loaded and playing if it may play now, else only cued. */
  private go(index: number, dir: 1 | -1): void {
    this.index = index;
    this.dir = dir;
    this.started = false;
    this.expectPlay = this.expectPause = false;
    this.setStatus('loading');
    const item = this.items[index];
    if (!this.ready || !this.player || !item) return; // onReady loads it
    this.loaded = { seq: this.seq, index };
    if (this.shouldPlay()) {
      this.expectPlay = true;
      this.player.loadVideoById(item.id);
    } else {
      this.player.cueVideoById(item.id);
    }
  }

  /** Make the player match what is wanted now. */
  private apply(): void {
    this.emit();
    if (!this.ready || !this.player || this.status === 'failed') return;
    // A play or pause still on its way counts as what the player will be doing.
    if (this.shouldPlay()) {
      if (this.status !== 'playing' || this.expectPause) this.play();
    } else if (this.status === 'playing' || this.status === 'loading' || this.expectPlay) {
      this.pause();
    }
  }

  private play(): void {
    this.expectPlay = true;
    this.player?.playVideo();
  }

  private pause(): void {
    this.expectPause = true;
    this.player?.pauseVideo();
  }

  private fail(notice: string): void {
    this.notice = notice; // stays: nothing else will happen until A or B
    if (this.noticeTimer !== null) this.deps.clearTimer(this.noticeTimer);
    this.noticeTimer = null;
    this.setStatus('failed');
  }

  private say(notice: string): void {
    this.notice = notice;
    if (this.noticeTimer !== null) this.deps.clearTimer(this.noticeTimer);
    this.noticeTimer = this.deps.setTimer(() => {
      this.noticeTimer = null;
      this.notice = null;
      this.emit();
    }, NOTICE_MS);
    this.emit();
  }

  private setStatus(status: VideoStatus): void {
    if (this.status === 'failed' && status !== 'failed') this.notice = null;
    this.status = status;
    const key = `${this.seq}:${this.index}:${status}`;
    if (key !== this.reported) {
      this.reported = key;
      this.deps.report(this.seq, this.index, status);
    }
    this.emit();
  }

  private emit(): void {
    if (!this.destroyed) this.deps.onView(this.view());
  }
}
