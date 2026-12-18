import { describe, expect, it } from 'vitest';
import { CHAPTERS } from '../cartography/chapters';
import {
  activate,
  closeChapter,
  nextChapterStep,
  projectTitle,
  startChapter,
  stage,
} from '../cartography/model';
import { markLichDefeated } from '../lich/finale';
import { lichCheckpoint } from '../lich/encounter';
import { emptySave, type SaveData } from '../state/save';
import { addAuthored, authoredConnections } from '../cartography/hypotheses';
import {
  ENDING_TEXT,
  aftermathLines,
  canReplayEnding,
  completeAftermath,
  endingStage,
  markMessageViewed,
  markPostgameRemark,
  shouldRemarkPostgame,
} from './ending';
import { FINAL_MESSAGE } from './finalMessage';

const at = '2026-12-01T12:00:00.000Z';

/** Chapter VI open, the project active, the Lich defeated. */
function defeatedSave(): SaveData {
  const d = emptySave(new Date(at));
  d.exploration.locations.luis_apartment = { at, order: 1, revealed: true };
  activate(d);
  for (const ch of CHAPTERS.slice(0, -1)) {
    startChapter(d, ch);
    closeChapter(d, ch);
  }
  const ch4 = CHAPTERS[CHAPTERS.length - 1];
  if (ch4) startChapter(d, ch4);
  markLichDefeated(d);
  return d;
}

describe('the ending', () => {
  it('goes aftermath → message → post-game, from the save alone', () => {
    expect(endingStage(emptySave(new Date(at)))).toBe('none');
    const d = defeatedSave();
    expect(endingStage(d)).toBe('aftermath');
    completeAftermath(d);
    expect(endingStage(d)).toBe('message');
    expect(canReplayEnding(d)).toBe(false);
    markMessageViewed(d);
    expect(endingStage(d)).toBe('postgame');
    expect(canReplayEnding(d)).toBe(true);
  });

  it('the aftermath is one idempotent change: the Rede de Afetos for good, the last checkpoint', () => {
    const d = defeatedSave();
    expect(stage(d)).toBeLessThan(4);
    expect(completeAftermath(d)).toBe(true);
    expect(stage(d)).toBe(4);
    expect(projectTitle(d)).toBe('Rede de Afetos');
    expect(lichCheckpoint(d)).toBe('completed');
    const once = JSON.stringify(d);
    expect(completeAftermath(d)).toBe(false);
    expect(JSON.stringify(d)).toBe(once);
  });

  it('needs the Lich defeated first', () => {
    const d = emptySave(new Date(at));
    expect(completeAftermath(d)).toBe(false);
    expect(endingStage(d)).toBe('none');
  });

  it('then Chapter VI completes its last objective and closes with the post-game lines', () => {
    const d = defeatedSave();
    completeAftermath(d);
    markMessageViewed(d);
    const step = nextChapterStep(d);
    expect(step?.kind).toBe('objective');
    if (step?.kind !== 'objective') return;
    expect(step.objective.id).toBe('lich');
  });

  it("BMO's post-game remark comes once, for a new discovery after the ending", () => {
    const d = defeatedSave();
    expect(shouldRemarkPostgame(d, 1)).toBe(false);
    completeAftermath(d);
    markMessageViewed(d);
    expect(shouldRemarkPostgame(d, 0)).toBe(false);
    expect(shouldRemarkPostgame(d, 1)).toBe(true);
    markPostgameRemark(d);
    expect(shouldRemarkPostgame(d, 1)).toBe(false);
  });
});

describe('the final message', () => {
  it('asks only the question the owner chose, without answers to pick', () => {
    expect(FINAL_MESSAGE.question).toBe('Você quer constituir minha rede de afetos?');
    expect(FINAL_MESSAGE.voice).toBe(null);
    expect(FINAL_MESSAGE.continueHint).not.toMatch(/sim|não/i);
  });

  it('appears nowhere else in the game (no menu, quest, hint or notification)', async () => {
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const root = 'src/features/games';
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.ts$/.test(name) && !/\.test\.ts$/.test(name)) files.push(p);
      }
    };
    walk(root);
    const leaks = files.filter((f) => {
      if (f.endsWith(join('ending', 'finalMessage.ts'))) return false;
      const src = readFileSync(f, 'utf8');
      return src.includes('constituir minha rede') || src.includes('pouquinho do meu');
    });
    expect(leaks).toEqual([]);
  });

  it('can be drawn with the pixel font', async () => {
    const { readFileSync } = await import('node:fs');
    const xml = readFileSync('public/assets/games/fonts/bmo-pixel.xml', 'utf8');
    const glyphs = new Set([...xml.matchAll(/char id="(\d+)"/g)].map((m) => Number(m[1])));
    const ch4 = CHAPTERS[CHAPTERS.length - 1];
    const texts = [
      ...Object.values(ENDING_TEXT).flat(),
      ...FINAL_MESSAGE.lines,
      FINAL_MESSAGE.question,
      FINAL_MESSAGE.continueHint,
      ...(ch4?.outro ?? []),
    ];
    const missing = new Set<string>();
    for (const t of texts)
      for (const ch of t) if (!glyphs.has(ch.codePointAt(0) ?? 0)) missing.add(ch);
    expect([...missing]).toEqual([]);
  });
});

describe('the ending and the lines Luís drew', () => {
  it('BMO mentions them before its last line, only when there are some', () => {
    const d = defeatedSave();
    expect(aftermathLines(d)).toEqual([...ENDING_TEXT.bmo]);
    expect(addAuthored(d, 'bmo', 'luis')).toBe(true);
    const lines = aftermathLines(d);
    expect(lines.slice(0, ENDING_TEXT.bmo.length - 1)).toEqual(ENDING_TEXT.bmo.slice(0, -1));
    expect(lines).toEqual(expect.arrayContaining([...ENDING_TEXT.bmoHypotheses]));
    expect(lines[lines.length - 1]).toBe(ENDING_TEXT.bmo[ENDING_TEXT.bmo.length - 1]);
  });

  it('they stay after the ending, and more can be drawn in the post-game', () => {
    const d = defeatedSave();
    addAuthored(d, 'bmo', 'luis');
    completeAftermath(d);
    markMessageViewed(d);
    expect(endingStage(d)).toBe('postgame');
    expect(projectTitle(d)).toBe('Rede de Afetos');
    expect(authoredConnections(d).map((c) => c.id)).toEqual(['bmo__luis']);
    expect(addAuthored(d, 'bmo', 'up_club')).toBe(true);
    expect(authoredConnections(d)).toHaveLength(2);
  });

  it('none of them is needed to reach the ending', () => {
    const d = defeatedSave();
    completeAftermath(d);
    markMessageViewed(d);
    expect(endingStage(d)).toBe('postgame');
    expect(d.affectionNetwork.connections).toEqual([]);
  });
});
