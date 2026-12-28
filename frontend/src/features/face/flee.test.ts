import { describe, expect, it } from 'vitest';
import { canFlee, FLEE, fleeFrom, hitEye, lookAt, toViewBox } from './flee';
import { FLEEING, POKED } from './look';

/** A fixed sequence of "random" numbers. */
const seq = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length] ?? 0.5;
};

describe('BMO dodging a tap', () => {
  it('runs away from the finger', () => {
    // a tap on his left: he goes right; on his right: left; above: down
    expect(fleeFrom({ x: 120, y: 120 }, null, seq(0.5, 0.5, 0.5)).x).toBeGreaterThan(30);
    expect(fleeFrom({ x: 280, y: 120 }, null, seq(0.5, 0.5, 0.5)).x).toBeLessThan(-30);
    expect(fleeFrom({ x: 200, y: 40 }, null, seq(0.5, 0.5, 0.5)).y).toBeGreaterThan(20);
  });

  it('never leaves the screen, wherever the finger and however many taps', () => {
    let at = null as ReturnType<typeof fleeFrom> | null;
    const rng = seq(0.1, 0.9, 0.3, 0.7, 0.5, 0.05, 0.95);
    for (let i = 0; i < 200; i++) {
      const touch = { x: (i * 37) % 400, y: (i * 53) % 240 };
      at = fleeFrom(touch, at, rng);
      expect(Math.abs(at.x)).toBeLessThanOrEqual(FLEE.maxX);
      expect(Math.abs(at.y)).toBeLessThanOrEqual(FLEE.maxY);
    }
  });

  it('sideways, always away from the finger (never towards it)', () => {
    const rng = seq(0.02, 0.98, 0.5, 0.13, 0.87, 0.31, 0.69, 0.45);
    let at = null as ReturnType<typeof fleeFrom> | null;
    for (let i = 0; i < 300; i++) {
      const face = 200 + (at?.x ?? 0);
      // fingers all around the face, above, below and level with it
      const touch = { x: face + (i % 2 ? 1 : -1) * (20 + (i % 7) * 15), y: (i * 41) % 240 };
      const next = fleeFrom(touch, at, rng);
      const towards = Math.sign(touch.x - face);
      // he moves away, or stays pinned against the far edge; never towards the finger
      expect(Math.sign(next.x - (at?.x ?? 0)) === towards && next.x !== (at?.x ?? 0)).toBe(false);
      at = next;
    }
  });

  it('cornered against the far edge, slips along it instead of darting past the finger', () => {
    const cornered = { x: FLEE.maxX, y: 0 };
    // the finger on his left pushes him right, where there is no room left
    const next = fleeFrom({ x: 200 + FLEE.maxX - 40, y: 120 }, cornered, seq(0.5, 0.5, 0.5));
    expect(next.x).toBe(FLEE.maxX);
    expect(Math.abs(next.y)).toBeGreaterThan(20);
  });

  it('a tap right on his nose still makes him move, leaning the way he goes', () => {
    const next = fleeFrom({ x: 200, y: 120 }, null, seq(0.25, 0.5, 0.5, 0.5));
    expect(Math.hypot(next.x, next.y)).toBeGreaterThan(20);
    expect(Math.sign(next.rotate)).toBe(next.x >= 0 ? 1 : -1);
  });

  it('keeps looking at the finger while running from it', () => {
    // finger on his left, he runs right: his eyes look left
    const away = fleeFrom({ x: 120, y: 120 }, null, seq(0.5, 0.5, 0.5));
    expect(away.look.x).toBeLessThan(0);
    // finger on his right: eyes to the right; never further than the reach
    const other = fleeFrom({ x: 300, y: 60 }, null, seq(0.5, 0.5, 0.5));
    expect(other.look.x).toBeGreaterThan(0);
    expect(other.look.y).toBeLessThan(0);
    expect(Math.hypot(other.look.x, other.look.y)).toBeLessThanOrEqual(FLEE.lookReach + 1);
    expect(lookAt({ x: 200, y: 120 }, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });

  it('a finger on an eye pokes that eye, wherever the face has run to', () => {
    expect(hitEye({ x: 130, y: 95 }, null)).toBe(-1);
    expect(hitEye({ x: 285, y: 110 }, null)).toBe(1);
    expect(hitEye({ x: 200, y: 120 }, null)).toBeNull(); // his nose: he dodges
    expect(hitEye({ x: 200, y: 170 }, null)).toBeNull(); // his mouth
    // run 60 to the right: his left eye is now at 190
    expect(hitEye({ x: 190, y: 95 }, { x: 60, y: 0 })).toBe(-1);
    expect(hitEye({ x: 130, y: 95 }, { x: 60, y: 0 })).toBeNull();
  });

  it('only dodges while free (resting: the tap only wakes him)', () => {
    expect(canFlee('idle')).toBe(true);
    expect(canFlee('offline')).toBe(true);
    expect(canFlee('sleeping')).toBe(false);
    expect(canFlee('listening')).toBe(false);
    expect(canFlee('speaking')).toBe(false);
  });

  it('maps the pointer onto the letterboxed 400×240 face', () => {
    // 800×600 box: scale 2, the face is 480 tall, centered (60 px bands top and bottom)
    const rect = { left: 0, top: 0, width: 800, height: 600 };
    expect(toViewBox({ x: 400, y: 300 }, rect)).toEqual({ x: 200, y: 120 });
    expect(toViewBox({ x: 0, y: 60 }, rect)).toEqual({ x: 0, y: 0 });
  });

  it('smirks while dodging, says "ai!" when poked in the eye', () => {
    expect(FLEEING.extras).toEqual([]);
    expect(FLEEING.mouth).toBe('smirk');
    expect(POKED.mouth).toBe('ouch');
  });
});
