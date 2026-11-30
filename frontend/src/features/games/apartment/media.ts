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

/**
 * One local recording at a time. `stop()` is safe to call at any point (map change, game
 * closed, player pressed A) and always silences the audio.
 */
export class LocalAudio {
  private audio: HTMLAudioElement | null = null;
  private endedListeners: (() => void)[] = [];

  async play(url: string, volume = 1): Promise<PlaybackResult> {
    this.stop();
    if (typeof Audio === 'undefined') return 'missing';
    const audio = new Audio();
    audio.preload = 'auto';
    audio.volume = volume;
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
