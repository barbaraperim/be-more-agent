import { describe, expect, it } from 'vitest';
import { emptySave } from '../state/save';
import { createFight, stepFight } from './combat';
import { ARENA, TUNING } from './content';
import { PHASES, isLichDefeated, lichCheckpoint } from './encounter';
import {
  FINALE,
  FINALE_TEXT,
  FINAL_COMMAND,
  finalCommandIndex,
  finaleTuning,
  markLichDefeated,
  onFloor,
} from './finale';
import { isLeafSwordEquipped, setLeafSwordEquipped, takeLeafSword } from '../unesp/leafSword';

const at = new Date('2026-12-01T12:00:00.000Z');

describe('phase IV: o último golpe', () => {
  it('is playable, and a safe point', () => {
    expect(PHASES.final_strike).toMatchObject({ implemented: true, checkpoint: true });
  });

  it("the Lich's last attack is the command Babi reads", () => {
    const f = createFight(finaleTuning(TUNING.normal), 6);
    f.phaseEndHp = -1;
    f.lich.patternIndex = finalCommandIndex();
    f.lich.timerMs = FINALE.commandDelayMs;
    const still = { move: { x: 0, y: 0 }, attack: false, dodge: false };
    for (let t = 0; t < FINALE.commandDelayMs + 100 && !f.lich.attack; t += 16) {
      stepFight(f, still, 16, () => 0.5);
    }
    expect(f.lich.attack?.id).toBe(FINAL_COMMAND);
    expect(f.lich.attack?.kind).toBe('command');
  });

  it("Babi's warning only gives more time, never more danger", () => {
    const t = finaleTuning(TUNING.normal);
    expect(t.telegraphScale).toBeGreaterThan(TUNING.normal.telegraphScale);
    expect({ ...t, telegraphScale: 1 }).toEqual({ ...TUNING.normal, telegraphScale: 1 });
  });

  it('the opening and Babi stand on the floor, away from the Lich', () => {
    for (const p of [FINALE.portal, FINALE.babiSpot]) {
      expect(onFloor(p)).toBe(true);
      expect(
        Math.hypot(p.x - ARENA.lichVulnerable.x, p.y - ARENA.lichVulnerable.y),
      ).toBeGreaterThan(60);
    }
  });

  it('the defeat is saved once, with its safe point, and nothing else changes', () => {
    const d = emptySave(at);
    const before = JSON.stringify({ ...d, dungeon: null });
    expect(markLichDefeated(d)).toBe(true);
    expect(isLichDefeated(d)).toBe(true);
    expect(lichCheckpoint(d)).toBe('aftermath');
    expect(markLichDefeated(d)).toBe(false);
    expect(d.dungeon.bossesDefeated.filter((b) => b === 'lich')).toHaveLength(1);
    expect(JSON.stringify({ ...d, dungeon: null })).toBe(before);
  });

  it('puts the leaf sword back in the bag (equipping it again is his choice)', () => {
    const d = emptySave(at);
    takeLeafSword(d);
    setLeafSwordEquipped(d, true);
    markLichDefeated(d);
    expect(d.inventory.items).toContain('espadinha_folha');
    expect(isLeafSwordEquipped(d)).toBe(false);
    expect(setLeafSwordEquipped(d, true)).toBe(true);
    expect(markLichDefeated(d)).toBe(false);
    expect(isLeafSwordEquipped(d)).toBe(true); // only once, at the defeat
  });

  it('can be drawn with the pixel font', async () => {
    const { readFileSync } = await import('node:fs');
    const xml = readFileSync('public/assets/games/fonts/bmo-pixel.xml', 'utf8');
    const glyphs = new Set([...xml.matchAll(/char id="(\d+)"/g)].map((m) => Number(m[1])));
    const texts: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === 'string') texts.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(FINALE_TEXT);
    const missing = new Set<string>();
    for (const t of texts)
      for (const ch of t) if (!glyphs.has(ch.codePointAt(0) ?? 0)) missing.add(ch);
    expect([...missing]).toEqual([]);
  });
});
