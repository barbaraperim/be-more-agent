/**
 * WebSocket event protocol between backend and frontend.
 *
 * TypeScript half of the contract documented in `contracts/README.md`.
 * The Python half lives in `backend/app/protocol.py`. Both are tested against
 * `contracts/examples.json`. Keep the three in sync when adding an event.
 */
import { z } from 'zod';

export const PROTOCOL_VERSION = 1;

export const expressions = ['neutral', 'happy', 'sad', 'surprised', 'sleepy'] as const;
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
  z.strictObject({ type: z.literal('open_game'), gameId }),
  z.strictObject({ type: z.literal('close_game') }),
  z.strictObject({ type: z.literal('animation'), name: z.string().min(1).max(64) }),
  z.strictObject({ type: z.literal('show_message'), text: shortText }),
  /** A physical button changed state (GPIO, or the backend's mock adapter). */
  z.strictObject({ type: z.literal('button'), button: buttonName, action: buttonAction }),
  z.strictObject({ type: z.literal('error'), message: shortText }),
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
  z.strictObject({ type: z.literal('touch'), target: z.literal('face') }),
]);

export type ServerEvent = z.infer<typeof serverEventSchema>;
export type ClientEvent = z.infer<typeof clientEventSchema>;
export type Expression = z.infer<typeof expression>;
export type ButtonName = z.infer<typeof buttonName>;
export type ButtonAction = z.infer<typeof buttonAction>;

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
