import { describe, expect, it } from 'vitest';
import { lightAt } from '../transit/journey';
import { timeOfDay } from '../apartment/content';
import { DAYLIGHT_WASH, daylightAt } from './daylight';

const at = (h: number, m = 0) => new Date(2026, 11, 28, h, m);

describe('daylight', () => {
  it('follows the clock: day, sunset, night', () => {
    expect(daylightAt(at(5, 59))).toBe('night');
    expect(daylightAt(at(6))).toBe('day');
    expect(daylightAt(at(16, 59))).toBe('day');
    expect(daylightAt(at(17))).toBe('sunset');
    expect(daylightAt(at(18, 59))).toBe('sunset');
    expect(daylightAt(at(19))).toBe('night');
    expect(daylightAt(at(0))).toBe('night');
  });

  it('is the same clock for the town, the train and the balconies', () => {
    for (let h = 0; h < 24; h++) {
      const d = at(h);
      expect(lightAt(d)).toBe(daylightAt(d));
      expect(timeOfDay(d)).toBe(daylightAt(d) === 'night' ? 'night' : 'day');
    }
  });

  it('day changes nothing; sunset and night tint', () => {
    expect(DAYLIGHT_WASH.day).toBeNull();
    expect(DAYLIGHT_WASH.sunset).not.toBeNull();
    expect(DAYLIGHT_WASH.night).not.toBeNull();
  });
});
