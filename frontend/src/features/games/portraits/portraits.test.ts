import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXPRESSION_LINES, PORTRAIT_SHEETS, PORTRAIT_SIZE } from './content';
import { expressionFor, portraitFor } from './model';

const GAMES = new URL('..', import.meta.url).pathname;
const PUBLIC = new URL('../../../../public/', import.meta.url).pathname;

/** Every .ts file of the game but this folder and the tests: where the lines really live. */
function gameSources(dir = GAMES): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'portraits' ? [] : gameSources(path);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [path] : [];
  });
}

/** Width and height of a PNG, from its header. */
function pngSize(path: string): { w: number; h: number } {
  const b = readFileSync(path);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

describe('dialogue portraits', () => {
  it('Babi, Luís and BMO have one; narration and everyone else do not', () => {
    const ctx = { luisOutfit: null };
    expect(portraitFor('Princesa Babi', 'Oi', ctx)?.sheet).toBe('babi');
    expect(portraitFor('Luís', 'Oi', ctx)?.sheet).toBe('luis-finn');
    expect(portraitFor('BMO', 'Oi', ctx)?.sheet).toBe('bmo');
    expect(portraitFor('', 'Os dois ficam em silêncio.', ctx)).toBeNull();
    expect(portraitFor('Lestat de Lioncourt', 'Mon Dieu.', ctx)).toBeNull();
  });

  it('their friends Annie, Vic, Belly and Gi have one too, by the names the game gives them', () => {
    const ctx = { luisOutfit: 'russian' };
    expect(portraitFor('Annie', 'Oi', ctx)?.sheet).toBe('annie');
    expect(portraitFor('Vic (bleeh)', 'Oi', ctx)?.sheet).toBe('vic');
    expect(portraitFor('Belly', 'Oi', ctx)?.sheet).toBe('belly');
    expect(portraitFor('Gi', 'Oi', ctx)?.sheet).toBe('gi');
    expect(expressionFor('annie', 'Logo eu, gente?!')).toBe('surpresa');
    expect(expressionFor('vic', 'Primo, essa pista não me convenceu.')).toBe('desconfiada');
    expect(expressionFor('gi', 'Não! É Snap Back.')).toBe('brava');
    // The same words are Vic's face, not Belly's.
    expect(expressionFor('belly', 'Oi, Luís!')).toBe('normal');
  });

  it("Luís's portrait follows his outfit; in the theatre he is Louis", () => {
    expect(portraitFor('Luís', 'Oi', { luisOutfit: 'russian' })?.sheet).toBe('luis-russian');
    expect(portraitFor('Luís', 'Oi', { luisOutfit: 'louis' })?.sheet).toBe('luis-louis');
    expect(portraitFor('Luís', 'Oi', { luisOutfit: 'default' })?.sheet).toBe('luis-finn');
    expect(portraitFor('Louis', 'Oi', { luisOutfit: 'finn' })?.sheet).toBe('luis-louis');
  });

  it('the face comes from the line; unlisted lines are normal', () => {
    expect(expressionFor('babi', 'Que nojoooo, Luís!')).toBe('nojo');
    expect(expressionFor('babi', 'Você é muito querido, sabia?')).toBe('carinho');
    expect(expressionFor('babi', 'Uma fala qualquer.')).toBe('normal');
    expect(expressionFor('luis', 'Ah, eu fico sem graça...')).toBe('sem_graca');
    expect(expressionFor('bmo', 'Estranho.')).toBe('confuso');
    expect(expressionFor('bmo', 'TRENS!')).toBe('feliz');
    const pick = portraitFor('Princesa Babi', 'Que nojoooo, Luís!', { luisOutfit: null });
    expect(pick?.frame).toBe(PORTRAIT_SHEETS.babi.expressions.indexOf('nojo'));
  });

  it('every listed line exists in the game (a reworded line would silently lose its face)', () => {
    const all = gameSources()
      .map((p) => readFileSync(p, 'utf8'))
      .join('\n');
    for (const lists of Object.values(EXPRESSION_LINES)) {
      for (const lines of Object.values(lists) as (readonly string[])[]) {
        for (const line of lines) expect(all.includes(line), line).toBe(true);
      }
    }
  });

  it('every expression used has a frame, and every sheet is a strip of 32x32 frames', () => {
    for (const [who, lists] of Object.entries(EXPRESSION_LINES)) {
      const sheets = Object.values(PORTRAIT_SHEETS).filter(
        (s) => s.key === `portrait-${who}` || s.key.startsWith(`portrait-${who}-`),
      );
      expect(sheets.length, who).toBeGreaterThan(0);
      for (const expression of Object.keys(lists)) {
        for (const s of sheets)
          expect(s.expressions, `${s.key} ${expression}`).toContain(expression);
      }
    }
    for (const s of Object.values(PORTRAIT_SHEETS)) {
      const { w, h } = pngSize(PUBLIC + s.url);
      expect(h, s.url).toBe(PORTRAIT_SIZE);
      expect(w, s.url).toBe(PORTRAIT_SIZE * s.expressions.length);
    }
  });
});
