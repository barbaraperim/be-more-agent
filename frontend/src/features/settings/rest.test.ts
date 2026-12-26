import { describe, expect, it } from 'vitest';
import { nextOption, REST_TEXT, restButton, restOptionLabel } from './rest';

describe('Descanso', () => {
  it('cycles through Nunca, 5, 10, 15, 30 minutes', () => {
    expect(nextOption(10, 1)).toBe(15);
    expect(nextOption(30, 1)).toBe(0);
    expect(nextOption(0, -1)).toBe(30);
    expect(restOptionLabel(0)).toBe('Nunca');
    expect(restOptionLabel(15)).toBe('15 min');
  });

  it('rests now, changes the time, goes back', () => {
    expect(restButton(0, 'a', 10)).toEqual({ index: 0, effect: { kind: 'start' } });
    expect(restButton(1, 'a', 10)).toEqual({ index: 1, effect: { kind: 'set', afterMin: 15 } });
    expect(restButton(1, 'left', 10)).toEqual({ index: 1, effect: { kind: 'set', afterMin: 5 } });
    expect(restButton(0, 'right', 10)).toEqual({ index: 0 });
    expect(restButton(2, 'a', 10).effect).toEqual({ kind: 'back' });
    expect(restButton(1, 'b', 10).effect).toEqual({ kind: 'back' });
    expect(restButton(0, 'up', 10)).toEqual({ index: 2 });
  });

  it('never promises saving power', () => {
    expect(REST_TEXT.explain).toMatch(/não desliga/);
    expect(REST_TEXT.visual).toMatch(/pode não economizar/);
  });
});
