import { describe, expect, it } from 'vitest';
import { emptySave, parseSave } from '../state/save';
import {
  clampToArena,
  createFight,
  stepFight,
  type FightInput,
  type FightState,
  type Rng,
} from './combat';
import { ARENA, ATTACKS, LICH, LICH_TEXT, LIMITS, PHASE_ONE_PATTERN, TUNING } from './content';
import {
  entryPhase,
  isAssistOn,
  lichCheckpoint,
  markStarted,
  saveCheckpoint,
  setAssist,
} from './encounter';

function seeded(seed = 7): Rng {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const idle: FightInput = { move: { x: 0, y: 0 }, attack: false, dodge: false };

function run(s: FightState, ms: number, input: FightInput = idle, rng = seeded()): string[] {
  const all: string[] = [];
  for (let t = 0; t < ms; t += 33) all.push(...stepFight(s, input, 33, rng));
  return all;
}

/** Luís right under the Lich's resting spot, facing up, out of the way of nothing. */
function nextToLich(s: FightState): void {
  s.player.x = ARENA.lichVulnerable.x;
  s.player.y = ARENA.lichVulnerable.y + 24;
  s.player.facing = 'up';
}

describe('lich content', () => {
  it('has every attack of the pattern, with readable warnings and a window to strike', () => {
    for (const id of PHASE_ONE_PATTERN) expect(ATTACKS.some((a) => a.id === id)).toBe(true);
    for (const a of ATTACKS) {
      expect(a.telegraphMs).toBeGreaterThanOrEqual(800);
      expect(a.windowMs).toBeGreaterThanOrEqual(2000);
    }
  });

  it('can be drawn with the pixel font', async () => {
    const { readFileSync } = await import('node:fs');
    const xml = readFileSync('public/assets/games/fonts/bmo-pixel.xml', 'utf8');
    const glyphs = new Set([...xml.matchAll(/char id="(\d+)"/g)].map((m) => Number(m[1])));
    const strings = (v: unknown): string[] =>
      typeof v === 'string'
        ? [v]
        : Array.isArray(v)
          ? v.flatMap(strings)
          : v && typeof v === 'object'
            ? Object.values(v).flatMap(strings)
            : [];
    const missing = new Set<string>();
    for (const t of [...strings(LICH_TEXT), ...ATTACKS.map((a) => a.name)]) {
      for (const ch of t) if (!glyphs.has(ch.codePointAt(0) ?? 0)) missing.add(ch);
    }
    expect([...missing]).toEqual([]);
  });
});

describe('lich fight', () => {
  it('starts with full health on both sides; help means more hearts, never a different story', () => {
    const normal = createFight(TUNING.normal);
    expect(normal.player.halves).toBe(10);
    expect(normal.lich.hp).toBe(LICH.maxHp);
    expect(createFight(TUNING.assist).player.halves).toBeGreaterThan(10);
  });

  it('deflects the sword while he is protected, and lands one hit per swing in a window', () => {
    const s = createFight(TUNING.normal);
    s.lich.mode = 'idle';
    s.lich.timerMs = 99_999;
    s.lich.x = ARENA.lichVulnerable.x;
    s.lich.y = ARENA.lichVulnerable.y;
    nextToLich(s);
    const deflect = run(s, 330, { ...idle, attack: true });
    expect(deflect).toContain('deflect');
    expect(s.lich.hp).toBe(LICH.maxHp);

    s.lich.mode = 'window';
    s.lich.timerMs = 99_999;
    const events: string[] = [];
    events.push(...stepFight(s, { ...idle, attack: true }, 33, seeded()));
    events.push(...run(s, 300));
    expect(events.filter((e) => e === 'hit')).toHaveLength(1);
    expect(s.lich.hp).toBe(LICH.maxHp - 1);
  });

  it('hurts Luís once, then gives him time; dodging is invulnerable', () => {
    const s = createFight(TUNING.normal);
    s.lich.timerMs = 99_999;
    const shot = s.projectiles[0];
    if (!shot) throw new Error('pool');
    Object.assign(shot, { active: true, x: s.player.x, y: s.player.y, vx: 0, vy: 0, r: 3 });
    stepFight(s, idle, 33, seeded());
    expect(s.player.halves).toBe(8);
    Object.assign(shot, { active: true, x: s.player.x, y: s.player.y });
    stepFight(s, idle, 33, seeded());
    expect(s.player.halves).toBe(8); // still blinking

    const d = createFight(TUNING.normal);
    d.lich.timerMs = 99_999;
    stepFight(d, { ...idle, dodge: true }, 33, seeded());
    const s2 = d.projectiles[0];
    if (!s2) throw new Error('pool');
    Object.assign(s2, { active: true, x: d.player.x, y: d.player.y, vx: 0, vy: 0, r: 3 });
    stepFight(d, idle, 33, seeded());
    expect(d.player.halves).toBe(10);
  });

  it('ends in "defeat" at zero hearts (and clears everything), never deeper', () => {
    const s = createFight(TUNING.normal);
    s.lich.timerMs = 99_999;
    for (let i = 0; i < 5; i++) {
      s.player.hurtMs = 0;
      const shot = s.projectiles[i];
      if (!shot) throw new Error('pool');
      Object.assign(shot, { active: true, x: s.player.x, y: s.player.y, vx: 0, vy: 0, r: 3 });
      stepFight(s, idle, 33, seeded());
    }
    expect(s.player.halves).toBe(0);
    expect(s.over).toBe('defeat');
    expect(s.projectiles.some((p) => p.active)).toBe(false);
    expect(stepFight(s, idle, 33, seeded())).toEqual([]);
  });

  it('ends Phase I when the Lich reaches half of his health', () => {
    const s = createFight(TUNING.normal, s0Hp());
    s.lich.mode = 'window';
    s.lich.timerMs = 99_999;
    s.lich.x = ARENA.lichVulnerable.x;
    s.lich.y = ARENA.lichVulnerable.y;
    nextToLich(s);
    const events: string[] = stepFight(s, { ...idle, attack: true }, 33, seeded());
    events.push(...run(s, 200));
    expect(events).toContain('phase_end');
    expect(s.over).toBe('phase_end');
  });

  it('cycles through every attack: warning, attack, then a window', () => {
    const s = createFight(TUNING.normal);
    s.player.halves = 9999; // a punching bag: we only watch the Lich
    const seen = new Set<string>();
    let windows = 0;
    const rng = seeded(3);
    for (let t = 0; t < 120_000 && windows < PHASE_ONE_PATTERN.length; t += 33) {
      if (s.lich.attack) seen.add(s.lich.attack.id);
      for (const e of stepFight(s, idle, 33, rng)) if (e === 'window') windows += 1;
      s.player.hurtMs = 0;
    }
    expect(windows).toBe(PHASE_ONE_PATTERN.length);
    expect([...seen].sort()).toEqual([...new Set(PHASE_ONE_PATTERN)].sort());
  });

  it('stays within its pools and keeps Luís on the floor, whatever the buttons do', () => {
    const s = createFight(TUNING.normal);
    s.player.halves = 9999;
    const rng = seeded(11);
    for (let t = 0; t < 90_000; t += 33) {
      const r = rng();
      const input: FightInput = {
        move: { x: Math.round(rng() * 2 - 1), y: Math.round(rng() * 2 - 1) },
        attack: r < 0.1,
        dodge: r > 0.95,
      };
      stepFight(s, input, 33, rng);
      expect(s.projectiles.length).toBe(LIMITS.projectiles);
      expect(s.books.length).toBe(LIMITS.books);
      const p = s.player;
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      const c = clampToArena({ x: p.x, y: p.y });
      expect(Math.hypot(c.x - p.x, c.y - p.y)).toBeLessThan(0.5);
    }
  });
});

function s0Hp(): number {
  return Math.ceil(LICH.maxHp * LICH.phaseOneEndsAt) + 1;
}

describe('lich checkpoints', () => {
  it('starts at the intro, resumes at the furthest safe point, survives a save round trip', () => {
    const d = emptySave(new Date('2026-12-01T00:00:00Z'));
    expect(entryPhase(d)).toBe('intro');
    expect(markStarted(d)).toBe(true);
    expect(markStarted(d)).toBe(false);
    expect(saveCheckpoint(d, 'intro')).toBe(false); // not a safe point
    saveCheckpoint(d, 'physical_combat');
    saveCheckpoint(d, 'memory_corruption');
    expect(saveCheckpoint(d, 'memory_corruption')).toBe(false);
    expect(lichCheckpoint(d)).toBe('memory_corruption');
    setAssist(d, true);
    const back = parseSave(JSON.parse(JSON.stringify(d)));
    expect(entryPhase(back)).toBe('memory_corruption');
    expect(isAssistOn(back)).toBe(true);
    setAssist(back, false);
    expect(isAssistOn(back)).toBe(false);
  });
});
