/**
 * When the screen may listen (docs/assistant.md "Buttons", docs/rest-mode.md). Pure, so the
 * rules are tested without a microphone.
 */
import type { AppMode, AssistantStateName } from '../../protocol/events';

/** Screens over the face that own the buttons (A is not push-to-talk there). */
export const OVERLAY_MODES: ReadonlySet<AppMode> = new Set<AppMode>([
  'photos',
  'music',
  'video',
  'settings',
  'shutdown',
]);

/** A is push-to-talk only on BMO's face: not in a game, a screen over the face, or resting
 * (there the first button only wakes BMO; the backend does it). */
export function pushToTalkAllowed(gameId: string | null, mode: AppMode): boolean {
  return gameId === null && !OVERLAY_MODES.has(mode) && mode !== 'sleep';
}

/** May "Hey BMO" listen now? `enabled`: the voice works on this screen. The person's own
 * wake-word setting is checked on top of this by the voice controller, and resting never
 * changes it. Not in a game, not during a conversation (BMO's own voice must not wake it); on
 * the face, in the music and video modes, and while BMO rests (it wakes him). */
export function wakeWordAllowed(
  enabled: boolean,
  gameId: string | null,
  mode: AppMode,
  assistant: AssistantStateName,
): boolean {
  return (
    enabled &&
    gameId === null &&
    (!OVERLAY_MODES.has(mode) || mode === 'music' || mode === 'video') &&
    (assistant === 'idle' || assistant === 'offline' || assistant === 'sleeping')
  );
}
