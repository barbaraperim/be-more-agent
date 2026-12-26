import { describe, expect, it } from 'vitest';
import { buildTrack, nearestAlong, type Pt } from '../transit/network';
import { WayPlan } from './wayPlan';

describe('nearestAlong', () => {
  const track = buildTrack([
    [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
    ],
  ]);

  it('finds the closest spot along the way and how far off it is', () => {
    expect(nearestAlong(track, { x: 40, y: 10 })).toEqual({ along: 40, off: 10 });
    expect(nearestAlong(track, { x: 110, y: 30 })).toEqual({ along: 130, off: 10 });
  });

  it('clamps to the ends', () => {
    expect(nearestAlong(track, { x: -30, y: 0 })).toEqual({ along: 0, off: 30 });
    expect(nearestAlong(track, { x: 100, y: 80 })).toEqual({ along: 150, off: 30 });
  });
});

describe('the way plan', () => {
  const target = { x: 500, y: 0 };
  const street = (from: Pt): Pt[] => [from, { x: from.x, y: 0 }, target];

  it('draws a trail only for a real route; never a straight line through walls', () => {
    const plan = new WayPlan(target, () => null);
    expect(plan.update({ x: 0, y: 0 }, 0)).toBeNull();
    const routed = new WayPlan(target, street);
    const track = routed.update({ x: 0, y: 100 }, 0);
    expect(track?.length).toBe(100 + 500);
  });

  it('keeps the trail while Luís stays near it, reroutes when he strays', () => {
    const calls: Pt[] = [];
    const plan = new WayPlan(target, (from) => (calls.push(from), street(from)));
    plan.update({ x: 0, y: 100 }, 0);
    plan.update({ x: 10, y: 50 }, 1000); // 10 px off: same trail
    expect(calls).toHaveLength(1);
    plan.update({ x: 200, y: 200 }, 2000); // far away: worked out again
    expect(calls).toHaveLength(2);
  });

  it('does not reroute more than every interval', () => {
    const calls: Pt[] = [];
    const plan = new WayPlan(target, (from) => (calls.push(from), street(from)));
    plan.update({ x: 0, y: 100 }, 0);
    plan.update({ x: 300, y: 300 }, 100);
    plan.update({ x: 300, y: 320 }, 200);
    expect(calls).toHaveLength(1);
    plan.update({ x: 300, y: 330 }, 700);
    expect(calls).toHaveLength(2);
  });

  it('without a route, tries again only after Luís really moved', () => {
    let calls = 0;
    const plan = new WayPlan(target, () => (calls++, null));
    plan.update({ x: 0, y: 0 }, 0);
    plan.update({ x: 5, y: 5 }, 1000); // a few px: no new search
    plan.update({ x: 10, y: 0 }, 5000);
    expect(calls).toBe(1);
    plan.update({ x: 60, y: 0 }, 6000);
    expect(calls).toBe(2);
  });

  it('an old trail far behind is not shown while the next reroute waits', () => {
    const plan = new WayPlan(target, street);
    expect(plan.update({ x: 0, y: 100 }, 0)).not.toBeNull();
    expect(plan.update({ x: 400, y: 400 }, 100)).toBeNull();
  });
});
