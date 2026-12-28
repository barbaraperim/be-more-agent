/**
 * WebSocket event protocol between backend and frontend.
 *
 * TypeScript half of the contract documented in `contracts/README.md`.
 * The Python half lives in `backend/app/protocol.py`. Both are tested against
 * `contracts/examples.json`. Keep the three in sync when adding an event.
 */
import { z } from 'zod';

export const PROTOCOL_VERSION = 1;

/** BMO's faces (docs/faces.md); mirrors `Expression` in backend/app/protocol.py. */
export const expressions = [
  'neutral',
  'happy',
  'sad',
  'surprised',
  'sleepy',
  'confused',
  'laughing',
  'shy',
  'worried',
  'skeptical',
  'teary',
  'crying',
  'amazed',
  'hungry',
  'calm',
  'shocked',
  'mischievous',
  'loving',
  'starry',
  'hearts',
  'gloom',
  'sparkly',
  'dizzy',
  'angry',
  'grumpy',
  // only on waking up from rest (backend device/rest.py WAKE_FACES)
  'morning',
  'groggy',
  'twinkly',
  'excited',
  'stretching',
  'blushing',
] as const;
export const assistantStates = [
  'idle',
  'sleeping',
  'listening',
  'transcribing',
  'thinking',
  'executing_tool',
  'speaking',
  'interrupted',
  'offline',
  'error',
] as const;
export const assistantErrorKinds = [
  'offline',
  'timeout',
  'rate_limit',
  'auth',
  'not_found',
  'unavailable',
  'invalid_request',
  'not_configured',
  'budget',
  'tool_limit',
  'no_speech',
  'invalid_audio',
  'local_unavailable',
  'unknown',
] as const;
export const appModes = [
  'companion',
  'game',
  'sleep',
  'photos',
  'music',
  'video',
  'settings',
  'shutdown',
] as const;
export const buttonNames = ['up', 'down', 'left', 'right', 'a', 'b', 'start', 'select'] as const;

const expression = z.enum(expressions);
const buttonName = z.enum(buttonNames);
const buttonAction = z.enum(['press', 'release']);
const gameId = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9_-]+$/);
const shortText = z.string().min(1).max(500);
const requestId = z
  .string()
  .min(1)
  .max(40)
  .regex(/^[a-z0-9-]+$/);
const assistantState = z.enum(assistantStates);
const callId = z.string().min(1).max(64);
const captureId = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[0-9a-f]+$/);
const providerName = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[a-z_]+$/);
const toolName = z.string().min(1).max(64);
/** A video of the video mode: YouTube's 11-character id, never a URL. */
export const videoItem = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  title: z.string().min(1).max(200),
  channel: z.string().max(100),
});
const jsonObject = z.record(z.string(), z.json());

// --- Server -> client ------------------------------------------------------------------

export const serverEventSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('state'),
    protocolVersion: z.number().int(),
    expression,
    gameId: gameId.nullable(),
  }),
  z.strictObject({ type: z.literal('expression'), value: expression }),
  z.strictObject({ type: z.literal('speaking'), active: z.boolean() }),
  /** `resume`: skip the title screen and continue the saved adventure. */
  z.strictObject({ type: z.literal('open_game'), gameId, resume: z.boolean().optional() }),
  z.strictObject({ type: z.literal('close_game') }),
  z.strictObject({ type: z.literal('animation'), name: z.string().min(1).max(64) }),
  z.strictObject({ type: z.literal('show_message'), text: shortText }),
  /** A physical button changed state (GPIO, or the backend's mock adapter). */
  z.strictObject({ type: z.literal('button'), button: buttonName, action: buttonAction }),
  z.strictObject({ type: z.literal('error'), message: shortText }),

  // --- Assistant (docs/assistant.md) ---
  /** The assistant state machine moved (also sent once on connect). */
  z.strictObject({
    type: z.literal('assistant_state'),
    state: assistantState,
    requestId: requestId.nullable(),
  }),
  z.strictObject({
    type: z.literal('assistant_user_message'),
    requestId,
    text: z.string().min(1).max(2000),
    source: z.enum(['text', 'voice']),
  }),
  z.strictObject({ type: z.literal('assistant_response_started'), requestId }),
  z.strictObject({
    type: z.literal('assistant_response_chunk'),
    requestId,
    text: z.string().min(1).max(2000),
  }),
  /** `fallback`: an in-character line written by the app (error, budget), not the model. */
  z.strictObject({
    type: z.literal('assistant_response_completed'),
    requestId,
    text: z.string().max(4000),
    fallback: z.boolean(),
  }),
  z.strictObject({ type: z.literal('assistant_response_cancelled'), requestId }),
  z.strictObject({
    type: z.literal('assistant_tool_requested'),
    requestId,
    callId,
    name: toolName,
    arguments: jsonObject,
  }),
  z.strictObject({
    type: z.literal('assistant_tool_completed'),
    requestId,
    callId,
    name: toolName,
    arguments: jsonObject,
    durationMs: z.number().int().min(0),
    result: jsonObject,
  }),
  z.strictObject({
    type: z.literal('assistant_tool_failed'),
    requestId,
    callId,
    name: toolName,
    arguments: jsonObject,
    durationMs: z.number().int().min(0),
    status: z.enum(['invalid_arguments', 'unavailable', 'failed', 'timeout']),
    result: jsonObject,
  }),
  /** `message` is BMO's line; `detail` is technical, for the dev dashboard only. */
  z.strictObject({
    type: z.literal('assistant_error'),
    requestId: requestId.nullable(),
    kind: z.enum(assistantErrorKinds),
    message: shortText,
    detail: z.string().max(500).nullable(),
  }),

  // --- Modes, memory (assistant milestone 3) ---
  /** What the device is doing. */
  z.strictObject({ type: z.literal('app_mode'), mode: z.enum(appModes) }),
  /** The assistant memory changed; the content is fetched over REST when needed. */
  z.strictObject({
    type: z.literal('memory_changed'),
    action: z.enum(['created', 'updated', 'deleted', 'cleared']),
    memoryId: z.string().min(1).max(20).nullable(),
  }),

  // --- Camera (assistant milestone 4) ---
  /**
   * BMO needs one photo: open the camera with a visible preview, count down, upload one
   * resized frame to `/api/camera/frames/{captureId}`, close the camera.
   */
  z.strictObject({
    type: z.literal('camera_capture'),
    captureId,
    maxSize: z.number().int().min(64).max(4096),
    countdownMs: z.number().int().min(0).max(10000).optional(),
    /** look: BMO looks at it now (never stored). keep: a photo for the album. */
    purpose: z.enum(['look', 'keep']).optional(),
    /** keep only: upload a JPEG this size to `/api/camera/frames/{captureId}/thumb` first. */
    thumbSize: z.number().int().min(32).max(512).nullable().optional(),
    /** "device": the backend reads the Pi's camera module; the screen only counts down. */
    source: z.enum(['screen', 'device']).optional(),
  }),
  /** The photo album changed (a photo taken or deleted): the gallery reloads its list. */
  z.strictObject({
    type: z.literal('photos_changed'),
    action: z.enum(['added', 'deleted']),
    photoId: z.string().regex(/^\d{8}-\d{6}-[0-9a-f]{4}$/),
    count: z.number().int().min(0),
  }),
  /** The capture is over, whatever happened: close the camera now. */
  z.strictObject({
    type: z.literal('camera_capture_ended'),
    captureId,
    reason: z.enum(['done', 'timeout', 'cancelled', 'failed']),
  }),

  // --- Power ---
  /** Voice asked to turn BMO off: the settings show the confirmation (a button confirms). */
  z.strictObject({ type: z.literal('power_confirm'), action: z.enum(['poweroff', 'reboot']) }),

  // --- Music ---
  /**
   * Connecting Spotify from a phone: while `waiting`, the screen shows `url` as a QR code
   * (expires in `expiresInS`). Any other status hides it.
   */
  z.strictObject({
    type: z.literal('spotify_pairing'),
    status: z.enum(['waiting', 'connected', 'expired', 'failed', 'cancelled']),
    url: z.string().min(1).max(2048).nullable().optional(),
    expiresInS: z.number().int().min(0).max(3600).nullable().optional(),
  }),

  // --- Video mode (docs/video-mode.md) ---
  /**
   * The videos found for a request, played in YouTube's embedded player from `index`. A new
   * `seq` is a new list (even with the same videos): the screen starts it over.
   */
  z.strictObject({
    type: z.literal('video_queue'),
    seq: z.number().int().min(1),
    items: z.array(videoItem).min(1).max(50),
    index: z.number().int().min(0).max(49),
  }),
  /** Asked by voice ("pausa o vídeo", "próximo vídeo"): the screen does it. */
  z.strictObject({
    type: z.literal('video_control'),
    action: z.enum(['pause', 'resume', 'next', 'previous']),
  }),

  // --- AI routing ---
  /**
   * A model (or transcription) call starts: who answers, why, and whether data leaves the
   * device (`cloud`; `sends`: text, image, audio). The screen shows a cloud badge.
   */
  z.strictObject({
    type: z.literal('assistant_route'),
    requestId: requestId.nullable().optional(),
    provider: providerName,
    model: z.string().max(100).nullable().optional(),
    reason: z.string().max(200),
    cloud: z.boolean(),
    sends: z.array(z.enum(['text', 'image', 'audio'])),
    fallbackFrom: providerName.nullable().optional(),
  }),
  /** A model call ended (dashboard metrics). */
  z.strictObject({
    type: z.literal('assistant_model_call'),
    requestId: requestId.nullable().optional(),
    provider: providerName,
    model: z.string().max(100).nullable().optional(),
    ok: z.boolean(),
    error: z.enum(assistantErrorKinds).nullable().optional(),
    ttftMs: z.number().int().min(0).nullable().optional(),
    totalMs: z.number().int().min(0),
    inputTokens: z.number().int().min(0).nullable().optional(),
    outputTokens: z.number().int().min(0).nullable().optional(),
    tokensPerSecond: z.number().min(0).nullable().optional(),
  }),
]);

// --- Client -> server ------------------------------------------------------------------

export const clientEventSchema = z.discriminatedUnion('type', [
  /** A button pressed on the screen side (keyboard simulation in development). */
  z.strictObject({ type: z.literal('button'), button: buttonName, action: buttonAction }),
  z.strictObject({ type: z.literal('game_started'), gameId }),
  z.strictObject({
    type: z.literal('game_ended'),
    gameId,
    reason: z.enum(['completed', 'exited']),
    score: z.number().int().min(0).nullish(),
  }),
  /** The person left the photo gallery: BMO's face is back. */
  z.strictObject({ type: z.literal('photos_closed') }),
  z.strictObject({
    type: z.literal('overlay_closed'),
    overlay: z.enum(['music', 'video', 'settings']),
  }),
  z.strictObject({ type: z.literal('touch'), target: z.literal('face') }),
  /** The screen presented BMO's answer: text shown (M1) or audio played (M2+). */
  z.strictObject({
    type: z.literal('speech'),
    requestId,
    status: z.enum(['started', 'completed', 'cancelled', 'failed']),
  }),
  /** The user is composing input (typing now; push-to-talk held in M2). */
  z.strictObject({ type: z.literal('assistant_listening'), active: z.boolean() }),
  /**
   * Push-to-talk: `start` interrupts BMO and opens the microphone, `end` closes it (the
   * transcript or the recording follows over HTTP), `cancel` discards it.
   */
  z.strictObject({ type: z.literal('push_to_talk'), action: z.enum(['start', 'end', 'cancel']) }),
  /** The screen's frame rate while a game runs (local inference must not slow the RPG). */
  z.strictObject({ type: z.literal('screen_metrics'), fps: z.number().min(0).max(500) }),
  /**
   * What the video mode's player is doing, sent when it changes (`seq` and `index`: which list
   * and which video). `failed`: no video of the list can play here.
   */
  z.strictObject({
    type: z.literal('video_state'),
    seq: z.number().int().min(1),
    index: z.number().int().min(0).max(49),
    status: z.enum(['loading', 'playing', 'paused', 'ended', 'failed']),
  }),
]);

export type ServerEvent = z.infer<typeof serverEventSchema>;
export type ClientEvent = z.infer<typeof clientEventSchema>;
export type Expression = z.infer<typeof expression>;
export type ButtonName = z.infer<typeof buttonName>;
export type ButtonAction = z.infer<typeof buttonAction>;
export type AssistantStateName = z.infer<typeof assistantState>;
export type AppMode = (typeof appModes)[number];
export type VideoItem = z.infer<typeof videoItem>;
export type VideoStatus = Extract<ClientEvent, { type: 'video_state' }>['status'];
export type VideoAction = Extract<ServerEvent, { type: 'video_control' }>['action'];
export type AssistantErrorKind = (typeof assistantErrorKinds)[number];

/** Parse and validate a raw WebSocket message. Returns `null` for anything invalid. */
export function parseServerEvent(raw: string): ServerEvent | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = serverEventSchema.safeParse(data);
  return result.success ? result.data : null;
}
