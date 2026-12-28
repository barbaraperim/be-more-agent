import {
  assistantReducer,
  initialAssistant,
  isAssistantEvent,
  type AssistantView,
} from './features/assistant/assistantState';
import type { AppMode, Expression, ServerEvent, VideoAction, VideoItem } from './protocol/events';

export interface BmoState {
  expression: Expression;
  speaking: boolean;
  gameId: string | null;
  /** The game was opened to continue the saved adventure (skips the title screen). */
  resumeGame: boolean;
  mode: AppMode;
  /** Increments when the assistant memory changes (the dashboard refetches). */
  memoryRev: number;
  /** Bumped on every `photos_changed`: the gallery reloads its list. */
  photosRev: number;
  /** BMO asked for one photo (the camera is open while this is set). */
  capture: {
    captureId: string;
    maxSize: number;
    countdownMs: number;
    /** look: BMO looks at it now (never stored). keep: a photo for the album. */
    purpose: 'look' | 'keep';
    thumbSize: number | null;
    source: 'screen' | 'device';
  } | null;
  /** Spotify login from a phone: the QR code on screen, then a short "connected!". */
  pairing: { status: 'waiting' | 'connected' | 'failed'; url: string; expiresAt: number } | null;
  /** `id` changes on every new message/animation so the UI can re-trigger effects. */
  message: { text: string; id: number } | null;
  /** Voice asked to turn BMO off: the settings open the confirmation (a button decides). */
  powerConfirm: { action: 'poweroff' | 'reboot'; id: number } | null;
  /** The video mode's list (docs/video-mode.md); dropped when the mode closes. */
  video: { seq: number; items: VideoItem[]; index: number } | null;
  /** The last voice request for the video ("pausa o vídeo"); `id` changes on each one. */
  videoControl: { action: VideoAction; id: number } | null;
  animation: { name: string; id: number } | null;
  assistant: AssistantView;
}

export type BmoAction =
  | ServerEvent
  | { type: 'message_expired'; id: number }
  /** The "connected!" / "failed" card closed itself. */
  | { type: 'pairing_dismissed' }
  /** The screen closed a game on its own (B button, game finished, or offline). */
  | { type: 'game_closed_locally' }
  /** B on the video player: its list is gone, the mode's menu shows (docs/video-mode.md). */
  | { type: 'video_menu' };

export const initialState: BmoState = {
  expression: 'neutral',
  speaking: false,
  gameId: null,
  resumeGame: false,
  mode: 'companion',
  memoryRev: 0,
  photosRev: 0,
  capture: null,
  pairing: null,
  message: null,
  powerConfirm: null,
  video: null,
  videoControl: null,
  animation: null,
  assistant: initialAssistant,
};

let seq = 0;

export function bmoReducer(state: BmoState, action: BmoAction): BmoState {
  if (isAssistantEvent(action)) {
    return { ...state, assistant: assistantReducer(state.assistant, action) };
  }
  switch (action.type) {
    case 'state':
      // Sent only when the screen (re)connects. A QR code from before a backend restart would
      // stay up for good (the new backend never says "cancelled"): drop it. One still up comes
      // right back in the same connect sequence (spotify_pairing "waiting", api/ws.py).
      return {
        ...state,
        expression: action.expression,
        gameId: action.gameId,
        pairing: state.pairing?.status === 'waiting' ? null : state.pairing,
      };
    case 'expression':
      return { ...state, expression: action.value };
    case 'speaking':
      return { ...state, speaking: action.active };
    case 'open_game':
      return { ...state, gameId: action.gameId, resumeGame: action.resume ?? false };
    case 'close_game':
    case 'game_closed_locally':
      return { ...state, gameId: null, resumeGame: false };
    case 'app_mode': {
      // A voice request to turn off belongs to the settings it opened: leaving drops it. The
      // same for the video's list: a video never plays outside its mode.
      const video = action.mode === 'video';
      return {
        ...state,
        mode: action.mode,
        powerConfirm: action.mode === 'settings' ? state.powerConfirm : null,
        video: video ? state.video : null,
        videoControl: video ? state.videoControl : null,
      };
    }
    case 'video_queue':
      return {
        ...state,
        video: { seq: action.seq, items: action.items, index: action.index },
        videoControl: null,
      };
    case 'video_menu':
      return { ...state, video: null, videoControl: null };
    case 'video_control':
      return { ...state, videoControl: { action: action.action, id: ++seq } };
    case 'memory_changed':
      return { ...state, memoryRev: state.memoryRev + 1 };
    case 'photos_changed':
      return { ...state, photosRev: state.photosRev + 1 };
    case 'camera_capture':
      return {
        ...state,
        capture: {
          captureId: action.captureId,
          maxSize: action.maxSize,
          countdownMs: action.countdownMs ?? 0,
          purpose: action.purpose ?? 'look',
          thumbSize: action.thumbSize ?? null,
          source: action.source ?? 'screen',
        },
      };
    case 'camera_capture_ended':
      return state.capture?.captureId === action.captureId ? { ...state, capture: null } : state;
    case 'spotify_pairing':
      if (action.status === 'waiting' && action.url) {
        const ms = (action.expiresInS ?? 600) * 1000;
        return {
          ...state,
          pairing: { status: 'waiting', url: action.url, expiresAt: Date.now() + ms },
        };
      }
      if (action.status === 'connected' || action.status === 'failed') {
        return state.pairing
          ? { ...state, pairing: { ...state.pairing, status: action.status } }
          : state;
      }
      return { ...state, pairing: null };
    case 'pairing_dismissed':
      return { ...state, pairing: null };
    case 'show_message':
      return { ...state, message: { text: action.text, id: ++seq } };
    case 'message_expired':
      return state.message?.id === action.id ? { ...state, message: null } : state;
    case 'animation':
      return { ...state, animation: { name: action.name, id: ++seq } };
    case 'power_confirm':
      return { ...state, powerConfirm: { action: action.action, id: ++seq } };
    case 'button': // routed to the input service, not UI state
    case 'error':
      return state;
  }
}
