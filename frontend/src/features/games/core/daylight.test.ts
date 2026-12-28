import { describe, expect, it } from 'vitest';
import { lightAt } from '../transit/journey';
import { timeOfDay } from '../apartment/content';
import { defaultSettings, parseSettings } from '../state/settings';
import {
  DAYLIGHT_CHOICES,
  DAYLIGHT_MENU,
  DAYLIGHT_WASH,
  daylightAt,
  effectiveDaylight,
} from './daylight';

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

describe('daylight choice (BMO menu)', () => {
  it('auto follows the clock; the others hold their light at any hour', () => {
    expect(effectiveDaylight('auto', at(12))).toBe('day');
    expect(effectiveDaylight('auto', at(21))).toBe('night');
    for (let h = 0; h < 24; h += 5) {
      expect(effectiveDaylight('day', at(h))).toBe('day');
      expect(effectiveDaylight('sunset', at(h))).toBe('sunset');
      expect(effectiveDaylight('night', at(h))).toBe('night');
    }
  });

  it('is a game setting: auto by default, unknown values fall back to auto', () => {
    expect(defaultSettings().daylight).toBe('auto');
    expect(parseSettings({ daylight: 'night' }).daylight).toBe('night');
    expect(parseSettings({ daylight: 'meia-noite' }).daylight).toBe('auto');
    expect(parseSettings({}).daylight).toBe('auto');
  });

  it('has a label for every choice', () => {
    for (const c of DAYLIGHT_CHOICES) expect(DAYLIGHT_MENU.options[c]).not.toBe('');
  });
});
