import type { AssistantStateName, Expression } from '../../protocol/events';

/**
 * What BMO's face shows, derived only from the current expression and the assistant state
 * (docs/faces.md, docs/assistant.md §4). The LLM never draws the face: it can only change
 * `expression` through the validated `set_expression` tool (a subset of these).
 *
 * A face is made of parts (eyes, mouth, brows, extras) drawn in `Face.tsx`, after the sheet
 * of faces Rosto-01 … Rosto-24 (the number of each is noted below).
 */

export type Eyes =
  | 'dot' // 01: small oval dots
  | 'wide' // bigger dots (surprised)
  | 'content' // 04: ∪, closed in joy
  | 'closed' // asleep: a line
  | 'confused' // one round eye, one squint
  | 'worried' // 06: shiny ovals with a tear welling up
  | 'sideEye' // 08: half-lidded, looking aside
  | 'ponder' // 09: thinking
  | 'teary' // 11: closed, moved
  | 'squeeze' // 12: squeezed shut, crying
  | 'sparkle' // 13: big shiny eyes
  | 'hungry' // 14
  | 'calm' // 15: tall ovals with lashes
  | 'shocked' // 17: startled, one eye jumped up
  | 'sly' // 18
  | 'chevron' // 19: > <
  | 'star' // 20
  | 'heart' // 21: pixel hearts
  | 'ring' // 22: empty white eyes
  | 'twinkle' // 23: four-point sparkles
  | 'spiral' // 24: dizzy
  | 'wince'; // squeezed shut, wrinkled: the eye someone just poked

export type Mouth =
  | 'gentle' // 01/04: a soft smile
  | 'smile' // 18: a big smile
  | 'frown' // 03
  | 'bigFrown' // 10
  | 'arch' // 08: narrow, unimpressed
  | 'laugh' // 02: open D with teeth and tongue
  | 'cat' // 05: shy
  | 'gulp' // 06
  | 'shout' // 07
  | 'tiny' // 09
  | 'wobble' // 11
  | 'wail' // 12
  | 'oh' // 13/23: a small round "oh"
  | 'tongue' // 14: drooling
  | 'horseshoe' // 17
  | 'kiss' // 19: "3"
  | 'wide' // 20: wide open smile
  | 'pixel' // 21
  | 'oval' // 22
  | 'squiggle' // 24
  | 'wavy' // confused
  | 'sleepy'
  | 'open' // yawning
  | 'talk' // speaking: the laugh mouth opening and closing
  | 'smirk' // thin and shallow, a little ")" dimple on the side he runs away from (dodging a tap)
  | 'ouch'; // a tilted open "ai!": someone poked his eye

export type Brows = 'none' | 'angry' | 'worried' | 'ponder' | 'arched' | 'cry' | 'calm';

export type Extra = 'blushGreen' | 'blushPink' | 'drops' | 'streams' | 'gloom' | 'pixelBlush';

export interface FaceLook {
  eyes: Eyes;
  mouth: Mouth;
  brows: Brows;
  extras: readonly Extra[];
  /** Relaxed blinking (idle only). */
  blink: boolean;
  /** Small connectivity indicator in a corner. */
  offline: boolean;
  /** For screen readers (pt-BR). */
  label: string;
}

type Look = Omit<FaceLook, 'blink' | 'offline'>;

const look = (
  eyes: Eyes,
  mouth: Mouth,
  label: string,
  brows: Brows = 'none',
  extras: readonly Extra[] = [],
): Look => ({ eyes, mouth, brows, extras, label });

export const BY_EXPRESSION: Record<Expression, Look> = {
  neutral: look('dot', 'gentle', 'tranquilo'), // 01
  happy: look('content', 'gentle', 'feliz'), // 04
  sad: look('dot', 'frown', 'triste'), // 03
  surprised: look('wide', 'oh', 'surpreso'),
  sleepy: look('closed', 'sleepy', 'com sono'),
  confused: look('confused', 'wavy', 'confuso'),
  laughing: look('dot', 'laugh', 'rindo'), // 02
  shy: look('dot', 'cat', 'tímido', 'none', ['blushGreen']), // 05
  worried: look('worried', 'gulp', 'preocupado', 'worried'), // 06
  skeptical: look('sideEye', 'arch', 'desconfiado'), // 08
  teary: look('teary', 'wobble', 'emocionado', 'arched', ['drops']), // 11
  crying: look('squeeze', 'wail', 'chorando', 'cry', ['streams']), // 12
  amazed: look('sparkle', 'oh', 'encantado', 'none', ['blushPink']), // 13
  hungry: look('hungry', 'tongue', 'com fome'), // 14
  calm: look('calm', 'gentle', 'sereno', 'calm'), // 15
  shocked: look('shocked', 'horseshoe', 'assustado'), // 17
  mischievous: look('sly', 'smile', 'maroto'), // 18
  loving: look('chevron', 'kiss', 'carinhoso'), // 19
  starry: look('star', 'wide', 'maravilhado'), // 20
  hearts: look('heart', 'pixel', 'apaixonado', 'none', ['pixelBlush']), // 21
  gloom: look('ring', 'oval', 'chocado', 'none', ['gloom']), // 22
  sparkly: look('twinkle', 'oh', 'deslumbrado'), // 23
  dizzy: look('spiral', 'squiggle', 'tonto'), // 24
  angry: look('dot', 'shout', 'bravo', 'angry'), // 07
  grumpy: look('dot', 'bigFrown', 'zangado', 'angry'), // 10
  // Waking up from rest (one at random, the serene `calm` most often; docs/faces.md).
  morning: look('content', 'smile', 'de bom dia'),
  groggy: look('sideEye', 'tiny', 'ainda grogue'),
  twinkly: look('twinkle', 'gentle', 'com os olhinhos brilhando'),
  excited: look('sparkle', 'wide', 'animado'),
  stretching: look('squeeze', 'laugh', 'se espreguiçando'),
  blushing: look('content', 'cat', 'corado', 'none', ['blushPink']),
};

/**
 * Dodging a tap (flee.ts): a sly little smile, the eyes on the finger (Face.tsx shifts them
 * towards it). Shown by the screen alone while he runs; the expression itself does not change.
 */
export const FLEEING: Look = look('dot', 'smirk', 'fugindo, de canto de boca');

/** A finger right on one eye: that eye squeezes shut (`wince`, Face.tsx) and he goes "ai!". */
export const POKED: Look = look('dot', 'ouch', 'levou um dedo no olho');

/** Eyes that blink when BMO is idle (the others are already closed, or are shapes). */
const BLINKS: ReadonlySet<Eyes> = new Set(['dot', 'wide', 'calm', 'worried', 'sly', 'ring']);

// The assistant's own faces: listening (13), thinking (09), something went wrong (24).
const LISTENING = look('sparkle', 'oh', 'escutando');
const THINKING = look('ponder', 'tiny', 'pensando', 'ponder');
const DIZZY = BY_EXPRESSION.dizzy;

export function faceLook(
  expression: Expression,
  assistant: AssistantStateName = 'idle',
  speaking = false,
): FaceLook {
  const base: FaceLook = { ...BY_EXPRESSION[expression], blink: false, offline: false };
  switch (assistant) {
    case 'listening':
    case 'transcribing':
      return { ...base, ...LISTENING };
    case 'thinking':
    case 'executing_tool':
      return { ...base, ...THINKING };
    case 'speaking':
      return { ...base, mouth: 'talk', label: `falando, ${base.label}` };
    case 'error':
      return { ...base, ...DIZZY };
    case 'sleeping':
      return {
        ...base,
        eyes: 'closed',
        mouth: 'sleepy',
        brows: 'none',
        extras: [],
        label: 'dormindo',
      };
    case 'offline':
      // Offline can last: BMO stays calm (his usual face) with a small cloud in the corner.
      return {
        ...base,
        mouth: speaking ? 'talk' : base.mouth,
        blink: !speaking && BLINKS.has(base.eyes),
        offline: true,
        label: `${base.label}, sem internet`,
      };
    case 'idle':
    case 'interrupted':
      return {
        ...base,
        mouth: speaking ? 'talk' : base.mouth,
        blink: BLINKS.has(base.eyes),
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
