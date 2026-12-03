import type { AssistantStateName, Expression } from '../../protocol/events';

/**
 * What BMO's face shows, derived only from the current expression and the assistant state
 * (docs/assistant.md §4). The LLM never draws the face: it can only change `expression`
 * through the validated `set_expression` tool.
 */

export type Eyes = 'open' | 'wide' | 'closed' | 'happy' | 'attentive' | 'up' | 'confused';
export type Mouth =
  'flat' | 'smile' | 'frown' | 'open' | 'sleepy' | 'talk' | 'small' | 'side' | 'wavy';

export interface FaceLook {
  eyes: Eyes;
  mouth: Mouth;
  /** Sad eyebrows. */
  brows: boolean;
  /** Relaxed blinking (idle only). */
  blink: boolean;
  /** Small connectivity indicator in a corner. */
  offline: boolean;
  /** For screen readers (pt-BR). */
  label: string;
}

const BY_EXPRESSION: Record<Expression, Omit<FaceLook, 'blink' | 'offline'>> = {
  neutral: { eyes: 'open', mouth: 'flat', brows: false, label: 'tranquilo' },
  happy: { eyes: 'happy', mouth: 'smile', brows: false, label: 'feliz' },
  sad: { eyes: 'open', mouth: 'frown', brows: true, label: 'triste' },
  surprised: { eyes: 'wide', mouth: 'open', brows: false, label: 'surpreso' },
  sleepy: { eyes: 'closed', mouth: 'sleepy', brows: false, label: 'com sono' },
  confused: { eyes: 'confused', mouth: 'wavy', brows: false, label: 'confuso' },
};

export function faceLook(
  expression: Expression,
  assistant: AssistantStateName = 'idle',
  speaking = false,
): FaceLook {
  const base = { ...BY_EXPRESSION[expression], blink: false, offline: false };
  switch (assistant) {
    case 'listening':
    case 'transcribing':
      return { ...base, eyes: 'attentive', mouth: 'small', brows: false, label: 'escutando' };
    case 'thinking':
    case 'executing_tool':
      return { ...base, eyes: 'up', mouth: 'side', brows: false, label: 'pensando' };
    case 'speaking':
      return { ...base, mouth: 'talk', label: `falando, ${base.label}` };
    case 'error':
      return { ...base, eyes: 'confused', mouth: 'wavy', brows: false, label: 'intrigado' };
    case 'sleeping':
      return { ...base, eyes: 'closed', mouth: 'sleepy', brows: false, label: 'dormindo' };
    case 'offline':
      return {
        ...base,
        mouth: speaking ? 'talk' : base.mouth,
        blink: !speaking && base.eyes === 'open',
        offline: true,
        label: `${base.label}, sem internet`,
      };
    case 'idle':
    case 'interrupted':
      return {
        ...base,
        mouth: speaking ? 'talk' : base.mouth,
        blink: base.eyes === 'open',
      };
  }
}

/**
 * The assistant state the face shows, with BMO's real voice taken into account (milestone 2):
 * when the answer is spoken aloud, the mouth follows actual playback (it talks while sound
 * plays, also while the rest of the answer is still streaming, and rests between
 * sentences). With text-only output, the backend's `speaking` state drives it as before.
 */
export function faceState(
  state: AssistantStateName,
  talking: boolean,
  audible: boolean,
): AssistantStateName {
  if (!audible) return state;
  if (talking && (state === 'thinking' || state === 'executing_tool')) return 'speaking';
  if (!talking && state === 'speaking') return 'idle';
  return state;
}
