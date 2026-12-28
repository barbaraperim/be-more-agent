/**
 * Spotify's Web Playback SDK (https://developer.spotify.com/documentation/web-playback-sdk):
 * the script that makes this page a Spotify Connect device. Only the part BMO uses is typed
 * here (no extra dependency). The script comes from Spotify's CDN, so it needs internet, like
 * Spotify itself; it is loaded only once BMO's Spotify login can play (webPlayer.ts).
 */

export interface SdkImage {
  url: string;
  width?: number | null;
}

export interface SdkTrack {
  uri: string;
  name: string;
  duration_ms: number;
  artists: { name: string }[];
  album: { name: string; images: SdkImage[] };
}

export interface SdkState {
  paused: boolean;
  loading?: boolean;
  /** Position in ms when this state was taken. */
  position: number;
  duration: number;
  track_window: { current_track: SdkTrack | null };
}

export interface SdkPlayerOptions {
  name: string;
  getOAuthToken: (done: (token: string) => void) => void;
  /** 0 to 1. */
  volume?: number;
}

export interface SdkPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  addListener(event: 'ready' | 'not_ready', cb: (e: { device_id: string }) => void): boolean;
  addListener(event: 'player_state_changed', cb: (state: SdkState | null) => void): boolean;
  addListener(
    event: 'initialization_error' | 'authentication_error' | 'account_error' | 'playback_error',
    cb: (e: { message: string }) => void,
  ): boolean;
  addListener(event: 'autoplay_failed', cb: () => void): boolean;
  /** Null when this device is not the one playing. */
  getCurrentState(): Promise<SdkState | null>;
  /** 0 to 1. */
  getVolume(): Promise<number>;
  setVolume(volume: number): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
}

export interface SpotifySdk {
  Player: new (options: SdkPlayerOptions) => SdkPlayer;
}

declare global {
  interface Window {
    Spotify?: SpotifySdk;
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

export const SDK_URL = 'https://sdk.scdn.co/spotify-player.js';

let loading: Promise<SpotifySdk> | null = null;

/** Loads the SDK once. A failure (offline) is forgotten, so the next call tries again. */
export function loadSpotifySdk(
  doc: Document = document,
  win: Window = window,
): Promise<SpotifySdk> {
  if (win.Spotify) return Promise.resolve(win.Spotify);
  loading ??= new Promise<SpotifySdk>((resolve, reject) => {
    const script = doc.createElement('script');
    win.onSpotifyWebPlaybackSDKReady = () => {
      if (win.Spotify) resolve(win.Spotify);
      else reject(new Error('Spotify SDK loaded without Spotify'));
    };
    script.src = SDK_URL;
    script.async = true;
    script.onerror = () => {
      script.remove();
      reject(new Error('Spotify SDK did not load'));
    };
    doc.head.appendChild(script);
  }).catch((err: unknown) => {
    loading = null;
    throw err;
  });
  return loading;
}
