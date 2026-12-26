import { describe, expect, it } from 'vitest';
import { buildTrack, nearestAlong } from '../transit/network';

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
