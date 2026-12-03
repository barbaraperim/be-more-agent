import type { CapturedImage } from '../../device/types';

/**
 * The last frame taken, for the development dashboard only: kept in this tab's memory as an
 * object URL, replaced by the next one, gone on reload. Never saved anywhere.
 */
export interface LastFrame {
  url: string;
  width: number;
  height: number;
  bytes: number;
  at: number;
  source: 'bmo' | 'test';
}

let last: LastFrame | null = null;
const listeners = new Set<() => void>();

export function setLastFrame(image: CapturedImage, source: LastFrame['source']): void {
  if (last) URL.revokeObjectURL(last.url);
  last = {
    url: URL.createObjectURL(image.data),
    width: image.width,
    height: image.height,
    bytes: image.data.size,
    at: Date.now(),
    source,
  };
  listeners.forEach((l) => l());
}

export function clearLastFrame(): void {
  if (last) URL.revokeObjectURL(last.url);
  last = null;
  listeners.forEach((l) => l());
}

export const lastFrameStore = {
  get: () => last,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
