/**
 * YouTube's IFrame Player API (https://developers.google.com/youtube/iframe_api_reference):
 * the official embedded player, loaded from YouTube like the video itself. Only the part BMO
 * uses is typed here (no extra dependency). Loaded only when the video mode opens.
 */

/** `YT.PlayerState`. */
export const YT_STATE = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

export interface YtPlayer {
  playVideo(): void;
  pauseVideo(): void;
  loadVideoById(videoId: string): void;
  cueVideoById(videoId: string): void;
  /** 0 to 100. */
  setVolume(volume: number): void;
  unMute(): void;
  destroy(): void;
}

export interface YtPlayerOptions {
  host?: string;
  width?: number | string;
  height?: number | string;
  videoId?: string;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: (e: { target: YtPlayer }) => void;
    onStateChange?: (e: { data: number; target: YtPlayer }) => void;
    onError?: (e: { data: number; target: YtPlayer }) => void;
    onAutoplayBlocked?: (e: { target: YtPlayer }) => void;
  };
}

export interface YtNamespace {
  loaded?: number;
  Player: new (element: HTMLElement, options: YtPlayerOptions) => YtPlayer;
}

declare global {
  interface Window {
    YT?: YtNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export const API_URL = 'https://www.youtube.com/iframe_api';
/** YouTube's privacy-enhanced mode: no cookies until a video plays. */
export const PLAYER_HOST = 'https://www.youtube-nocookie.com';

let loading: Promise<YtNamespace> | null = null;

/** Loads the API once. A failure (offline) is forgotten, so the next call tries again. */
export function loadYouTubeApi(
  doc: Document = document,
  win: Window = window,
): Promise<YtNamespace> {
  if (win.YT?.loaded === 1 && win.YT.Player) return Promise.resolve(win.YT);
  loading ??= new Promise<YtNamespace>((resolve, reject) => {
    const script = doc.createElement('script');
    win.onYouTubeIframeAPIReady = () => {
      if (win.YT?.Player) resolve(win.YT);
      else reject(new Error('YouTube API loaded without YT.Player'));
    };
    script.src = API_URL;
    script.async = true;
    script.onerror = () => {
      script.remove();
      reject(new Error('YouTube API did not load'));
    };
    doc.head.appendChild(script);
  }).catch((err: unknown) => {
    loading = null;
    throw err;
  });
  return loading;
}
