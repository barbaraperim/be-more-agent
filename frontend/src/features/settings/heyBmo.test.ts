import { describe, expect, it } from 'vitest';
import { heyButton, SENSITIVITY, sensitivityIndex } from './heyBmo';

const off = { wakeWord: false, wakeThreshold: 0.5 };

describe('Configurações → Hey BMO', () => {
  it('moves between the rows and goes back with B or "Voltar"', () => {
    expect(heyButton(0, 'down', off)).toEqual({ index: 1 });
    expect(heyButton(0, 'up', off)).toEqual({ index: 2 });
    expect(heyButton(1, 'b', off).effect).toEqual({ kind: 'back' });
    expect(heyButton(2, 'a', off).effect).toEqual({ kind: 'back' });
    expect(heyButton(2, 'right', off).effect).toBeUndefined();
  });

  it('turns the wake word on and off with A, ◀ or ▶', () => {
    expect(heyButton(0, 'a', off).effect).toEqual({ kind: 'set', patch: { wakeWord: true } });
    expect(heyButton(0, 'left', { ...off, wakeWord: true }).effect).toEqual({
      kind: 'set',
      patch: { wakeWord: false },
    });
  });

  it('steps the sensitivity through Baixa, Média and Alta (wrapping)', () => {
    const set = (threshold: number, button: 'a' | 'left' | 'right') =>
      heyButton(1, button, { ...off, wakeThreshold: threshold }).effect;
    expect(set(0.5, 'right')).toEqual({ kind: 'set', patch: { wakeThreshold: 0.3 } });
    expect(set(0.5, 'left')).toEqual({ kind: 'set', patch: { wakeThreshold: 0.7 } });
    expect(set(0.3, 'a')).toEqual({ kind: 'set', patch: { wakeThreshold: 0.7 } });
  });

  it('shows a dashboard threshold as the closest level', () => {
    expect(SENSITIVITY[sensitivityIndex(0.45)]?.label).toBe('Média');
    expect(SENSITIVITY[sensitivityIndex(0.2)]?.label).toBe('Alta');
    expect(SENSITIVITY[sensitivityIndex(0.85)]?.label).toBe('Baixa');
  });
});
