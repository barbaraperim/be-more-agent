/**
 * A tap on BMO's face: he dodges away from the finger with a sly little smile, his eyes on it;
 * a finger right on an eye pokes it instead ("ai!") — docs/faces.md.
 * Pure: where to go, given where the finger touched (in the face's 400×240 viewBox) and where
 * the face already is (taps while fleeing push him further).
 */

export interface Point {
  x: number;
  y: number;
}

export interface FleeOffset extends Point {
  /** A little lean, away from the finger (degrees). */
  rotate: number;
  /** Where the eyes shift to keep looking at the finger (viewBox units). */
  look: Point;
}

export const FLEE = {
  /** The face's center at rest, in viewBox units. */
  center: { x: 200, y: 120 },
  /** How far the face may go (it stays on the screen). */
  maxX: 90,
  maxY: 45,
  /** Each dodge goes at least this far, at most this far. */
  minStep: 55,
  maxStep: 95,
  /** How far the eyes shift towards the finger. */
  lookReach: 15,
  /** A tap this close to an eye's center pokes it (a finger is wide). */
  eyeReach: 34,
  /** A poked eye stays squeezed this long. */
  pokeMs: 1400,
  /** He comes back to the middle this long after the last tap. */
  returnMs: 2200,
} as const;

/** States in which a tap makes him dodge (resting: the tap only wakes him up). */
export function canFlee(state: string | undefined): boolean {
  return state === undefined || state === 'idle' || state === 'offline' || state === 'interrupted';
}

const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));

export function fleeFrom(
  touch: Point,
  current: Point | null,
  rng: () => number = Math.random,
): FleeOffset {
  const from = current ?? { x: 0, y: 0 };
  const face = { x: FLEE.center.x + from.x, y: FLEE.center.y + from.y };
  const vx = face.x - touch.x;
  const vy = face.y - touch.y;
  // Sideways he always goes AWAY from the finger (a tap on his left: right); a tap right on
  // his middle picks a side. Up or down follows the finger too, with some randomness.
  const side = Math.abs(vx) < 8 ? (rng() < 0.5 ? -1 : 1) : Math.sign(vx);
  const vertical = Math.abs(vy) < 8 ? rng() * 2 - 1 : Math.sign(vy) * (0.3 + 0.7 * rng());
  const step = FLEE.minStep + rng() * (FLEE.maxStep - FLEE.minStep);
  let x = clamp(from.x + side * step * (0.7 + 0.3 * rng()), FLEE.maxX);
  let y = clamp(from.y + vertical * step * 0.5, FLEE.maxY);
  // Cornered against the edge on the far side: he never darts back past the finger, he
  // slips up or down along that edge instead.
  if (Math.abs(x - from.x) < FLEE.minStep / 3) {
    x = side * FLEE.maxX;
    const up = from.y > 0 ? -1 : from.y < 0 ? 1 : rng() < 0.5 ? -1 : 1;
    y = up * FLEE.maxY * (0.6 + 0.4 * rng());
  }
  const lean = x >= from.x ? 1 : -1;
  return {
    x: Math.round(x),
    y: Math.round(y),
    rotate: Math.round(lean * (4 + rng() * 5)),
    look: lookAt(touch, { x, y }),
  };
}

/** The eyes' shift, from the face at `offset` towards the finger (a little less up and down). */
export function lookAt(touch: Point, offset: Point): Point {
  const dx = touch.x - (FLEE.center.x + offset.x);
  const dy = touch.y - (FLEE.center.y + offset.y);
  const d = Math.hypot(dx, dy);
  if (d < 1) return { x: 0, y: 0 };
  const r = FLEE.lookReach;
  return { x: Math.round((dx / d) * r), y: Math.round((dy / d) * r * 0.7) };
}

/** The eyes' centers at rest (Face.tsx: LEFT, RIGHT, EYE_Y). */
export const EYES = { left: { x: 130, y: 95 }, right: { x: 270, y: 95 } } as const;

/** Which eye the finger landed on (-1 left, 1 right), with the face at `offset`; or none. */
export function hitEye(touch: Point, offset: Point | null): -1 | 1 | null {
  const o = offset ?? { x: 0, y: 0 };
  for (const [side, eye] of [
    [-1, EYES.left],
    [1, EYES.right],
  ] as const) {
    if (Math.hypot(touch.x - (eye.x + o.x), touch.y - (eye.y + o.y)) <= FLEE.eyeReach) return side;
  }
  return null;
}

/** A pointer position on the face's SVG, in viewBox units (it is letterboxed: "meet"). */
export function toViewBox(
  client: Point,
  rect: { left: number; top: number; width: number; height: number },
  viewBox = { width: 400, height: 240 },
): Point {
  const scale = Math.min(rect.width / viewBox.width, rect.height / viewBox.height) || 1;
  const left = rect.left + (rect.width - viewBox.width * scale) / 2;
  const top = rect.top + (rect.height - viewBox.height * scale) / 2;
  return { x: (client.x - left) / scale, y: (client.y - top) / scale };
}
