import { describe, expect, it } from 'vitest';
import { balancedBreak } from './balance';

// About the real font at double size (the question is ~438 px there, wider than 360).
const chars = (s: string) => s.length * 10;

describe('balancedBreak (the final question on two even lines)', () => {
  it('breaks before "minha", never inside the words', () => {
    const q = 'Você quer constituir minha rede de afetos?';
    const out = balancedBreak(q, 360, chars);
    expect(out).toBe('Você quer constituir\nminha rede de afetos?');
    expect(out.replace('\n', ' ')).toBe(q);
  });

  it('keeps one line when it fits, and the text as it is when no two lines fit', () => {
    expect(balancedBreak('Curta.', 360, chars)).toBe('Curta.');
    const long = 'palavras '.repeat(20).trim();
    expect(balancedBreak(long, 360, chars)).toBe(long);
  });
});
