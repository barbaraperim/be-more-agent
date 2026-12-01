/**
 * Personal media (the mirror photo, the shower recording) loaded straight from local files.
 * Nothing is uploaded or processed anywhere: the browser just reads `public/personal/`.
 * A missing or broken file resolves to null so the game can show a placeholder instead.
 */

/** Loads an image; null if it is missing or not an image. */
export function loadImage(url: string, timeoutMs = 4000): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    const timer = setTimeout(() => resolve(null), timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img.naturalWidth > 0 ? img : null);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

export type PlaybackResult = 'playing' | 'missing' | 'blocked';

/** Owner audio files found here (they may be missing, e.g. on the public site): url → ok. */
const audioFiles = new Map<string, boolean>();

/**
 * Whether an owner audio file exists here (HEAD + an audio content type: a dev server or a
 * static host may answer a missing file with an HTML page). Cached per page load.
 */
export async function probeAudio(url: string): Promise<boolean> {
  const known = audioFiles.get(url);
  if (known !== undefined) return known;
  let ok = false;
  try {
    const r = await fetch(url, { method: 'HEAD' });
    ok = r.ok && /^audio\//.test(r.headers.get('content-type') ?? '');
  } catch {
    ok = false;
  }
  audioFiles.set(url, ok);
  return ok;
}

/** The cached result of `probeAudio` (false when not probed yet). */
export function knownAudio(url: string): boolean {
  return audioFiles.get(url) === true;
}

/**
 * One local recording at a time. `stop()` is safe to call at any point (map change, game
 * closed, player pressed A) and always silences the audio.
 */
export class LocalAudio {
  private audio: HTMLAudioElement | null = null;
  private endedListeners: (() => void)[] = [];

  async play(url: string, volume = 1, loop = false): Promise<PlaybackResult> {
    this.stop();
    if (typeof Audio === 'undefined') return 'missing';
    const audio = new Audio();
    audio.preload = 'auto';
    audio.volume = volume;
    audio.loop = loop;
    this.audio = audio;
    const ready = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 5000);
      audio.oncanplay = () => {
        clearTimeout(timer);
        resolve(true);
      };
      audio.onerror = () => {
        clearTimeout(timer);
        resolve(false);
      };
      audio.src = url;
      audio.load();
    });
    if (this.audio !== audio) return 'missing'; // stopped while loading
    if (!ready) {
      this.stop();
      return 'missing';
    }
    audio.onended = () => {
      const listeners = this.endedListeners;
      this.endedListeners = [];
      listeners.forEach((l) => l());
    };
    try {
      await audio.play();
      return 'playing';
    } catch {
      this.stop();
      return 'blocked';
    }
  }

  pause(): void {
    this.audio?.pause();
  }

  /** Fades the current recording out over `ms`, then stops it. */
  fadeOut(ms: number): void {
    const audio = this.audio;
    if (!audio) return;
    const from = audio.volume;
    const start = performance.now();
    const step = () => {
      if (this.audio !== audio) return; // stopped or replaced meanwhile
      const k = Math.min(1, (performance.now() - start) / ms);
      audio.volume = from * (1 - k);
      if (k < 1) requestAnimationFrame(step);
      else this.stop();
    };
    requestAnimationFrame(step);
  }

  /** Whether a recording is loaded and not paused. */
  get playing(): boolean {
    return Boolean(this.audio && !this.audio.paused);
  }

  resume(): void {
    void this.audio?.play().catch(() => undefined);
  }

  /** Resolves when the current recording ends (or immediately if nothing plays). */
  ended(): Promise<void> {
    if (!this.audio || this.audio.paused) return Promise.resolve();
    return new Promise((resolve) => this.endedListeners.push(resolve));
  }

  stop(): void {
    const audio = this.audio;
    this.audio = null;
    if (audio) {
      audio.onended = null;
      audio.oncanplay = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    const listeners = this.endedListeners;
    this.endedListeners = [];
    listeners.forEach((l) => l());
  }
}
