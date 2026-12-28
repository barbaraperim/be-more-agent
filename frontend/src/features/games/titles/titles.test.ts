import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ACHIEVEMENT_IDS, emptySave, parseSave, type SaveData } from '../state/save';
import { saveSummary } from '../state/session';
import { LESTAT } from '../uba/content';
import {
  TITLES,
  TITLES_TEXT,
  TITLE_TRACKS,
  titleProgressLabel,
  titleRows,
  titleToastHeading,
  wearTitle,
  wornTitle,
} from './titles';
import { TITLE_RULES, pendingTitles } from './rules';
import type { AchievementId } from '../state/save';
import { IMPOSTOR_EVENTS } from '../impostor/quest';
import { recordLichSword } from '../lich/encounter';
import { markLichDefeated } from '../lich/finale';
import { isLeafSwordEquipped, setLeafSwordEquipped, takeLeafSword } from '../unesp/leafSword';
import { MENU_RECIPES, RECIPES, isPlayable } from '../peru/recipes';

function save(): SaveData {
  return emptySave(new Date('2026-12-01T12:00:00.000Z'));
}

function earn(d: SaveData, id: (typeof ACHIEVEMENT_IDS)[number], at: string): void {
  d.achievements[id] = at;
}

describe('titles', () => {
  it('every achievement is a title, in exactly one track', () => {
    for (const id of ACHIEVEMENT_IDS) {
      expect(TITLES[id].name.length).toBeGreaterThan(0);
      expect(TITLE_TRACKS.filter((t) => t.tiers.includes(id))).toHaveLength(1);
    }
    for (const t of TITLE_TRACKS) expect(t.hints).toHaveLength(t.tiers.length);
  });

  it('lists one row per track: locked with a hint, then the highest tier earned', () => {
    const d = save();
    expect(titleRows(d).every((r) => r.title === null && r.hint)).toBe(true);
    expect(titleProgressLabel(d)).toBe(`0/${TITLE_TRACKS.length} títulos`);
    expect(wornTitle(d)).toBeNull();

    earn(d, 'litter_box_guardian', '2026-12-01T13:00:00.000Z');
    const litter = titleRows(d).find((r) => r.track.id === 'caixa_de_areia');
    expect(litter?.title).toBe('litter_box_guardian');
    expect(litter?.hint).toBe('Sirius também tem uma caixa de areia...');
    earn(d, 'litter_boxes_guardian', '2026-12-01T14:00:00.000Z');
    expect(titleRows(d).find((r) => r.track.id === 'caixa_de_areia')).toMatchObject({
      title: 'litter_boxes_guardian',
      hint: null,
    });
    expect(titleProgressLabel(d)).toBe(`1/${TITLE_TRACKS.length} títulos`);
    expect(titleToastHeading('litter_box_guardian')).toBe(TITLES_TEXT.newTitle);
    expect(titleToastHeading('litter_boxes_guardian')).toBe(TITLES_TEXT.upgraded);
  });

  it('wears the last one earned until one is chosen; a chosen tier rises; it can come off', () => {
    const d = save();
    earn(d, 'litter_box_guardian', '2026-12-01T13:00:00.000Z');
    earn(d, 'dish_warrior', '2026-12-01T14:00:00.000Z');
    expect(wornTitle(d)).toBe('dish_warrior');

    expect(wearTitle(d, 'guerreiro_moral_duvidosa')).toBe(false); // not earned
    expect(wearTitle(d, 'litter_box_guardian')).toBe(true);
    expect(wornTitle(d)).toBe('litter_box_guardian');
    earn(d, 'litter_boxes_guardian', '2026-12-01T15:00:00.000Z');
    expect(wornTitle(d)).toBe('litter_boxes_guardian');

    expect(wearTitle(d, null)).toBe(true);
    expect(wornTitle(d)).toBeNull();
    earn(d, 'guerreiro_moral_duvidosa', '2026-12-01T16:00:00.000Z');
    expect(wornTitle(d)).toBeNull(); // taken off stays off
  });

  it('is saved, read back (bad values dropped) and shown on the title screen', () => {
    const d = save();
    earn(d, 'dish_warrior', '2026-12-01T13:00:00.000Z');
    wearTitle(d, 'dish_warrior');
    const back = parseSave(JSON.parse(JSON.stringify(d)));
    expect(back.player.title).toBe('dish_warrior');
    expect(saveSummary(back).title).toBe('Guerreiro das Tarefas Domésticas');
    const bad = parseSave({ ...JSON.parse(JSON.stringify(d)), player: { title: 'rei' } });
    expect(bad.player.title).toBeNull();
    expect(saveSummary(save()).title).toBeNull();
  });

  it('Lestat has a word for some titles', () => {
    expect(LESTAT.aboutTitle.guerreiro_moral_duvidosa).toContain('Moral Duvidosa');
  });

  it('can be drawn with the pixel font', () => {
    const xml = readFileSync('public/assets/games/fonts/bmo-pixel.xml', 'utf8');
    const glyphs = new Set([...xml.matchAll(/char id="(\d+)"/g)].map((m) => Number(m[1])));
    const strings = [
      ...Object.values(TITLES).flatMap((t) => [t.name, t.description, t.bmo]),
      ...TITLE_TRACKS.flatMap((t) => t.hints),
      ...Object.values(TITLES_TEXT)
        .filter((v) => typeof v === 'string')
        .map(String),
      TITLES_TEXT.summary('x'),
      ...Object.values(LESTAT.aboutTitle),
    ];
    for (const s of strings) {
      for (const ch of s) expect(glyphs.has(ch.codePointAt(0) ?? 0), `${ch} in "${s}"`).toBe(true);
    }
  });
});

describe('titles earned from the save (rules.ts)', () => {
  it('every rule is a title, and nothing is pending in a new game', () => {
    for (const id of Object.keys(TITLE_RULES)) expect(TITLES[id as AchievementId]).toBeDefined();
    expect(pendingTitles(save())).toEqual([]);
  });

  it('each one comes from the state it describes', () => {
    const d = save();
    d.apartment.dishesWashed = 9;
    expect(pendingTitles(d)).toEqual([]);
    d.apartment.dishesWashed = 10;
    d.narrative.completed[IMPOSTOR_EVENTS.wonAsImpostor] = '2026-12-01T12:00:00.000Z';
    d.theatre.endings.meu_nome = '2026-12-01T12:00:00.000Z';
    expect(pendingTitles(d)).toEqual(['lorde_da_pia', 'mestre_mentira_honesta', 'meu_nome_e_luis']);
    d.theatre.endings.tragedia = '2026-12-01T12:00:00.000Z';
    d.theatre.endings.rebeliao = '2026-12-01T12:00:00.000Z';
    expect(pendingTitles(d)).toContain('critico_de_teatro');
    for (const id of pendingTitles(d)) earn(d, id, '2026-12-01T12:00:00.000Z');
    expect(pendingTitles(d)).toEqual([]);
  });

  it('Chef de Lima: every dish of the menu that can be cooked (not the secret one, not a menu-only dish)', () => {
    const d = save();
    const cook = (id: string) =>
      (d.restaurant.recipes[id] = {
        discovered: true,
        pageRecovered: true,
        learned: true,
        timesCooked: 1,
        bestResult: 0,
      });
    const playable = MENU_RECIPES.filter(isPlayable);
    expect(playable.length).toBeGreaterThan(0);
    expect(playable.length).toBeLessThan(MENU_RECIPES.length); // some dishes have no kitchen steps
    for (const r of playable.slice(1)) cook(r.id);
    expect(pendingTitles(d)).not.toContain('chef_de_lima');
    const first = playable[0];
    if (!first) throw new Error('recipe');
    cook(first.id);
    // Reachable: the secret recipe and the dishes with no steps were never cooked.
    expect(
      RECIPES.filter((r) => r.secret || !isPlayable(r)).every((r) => !d.restaurant.recipes[r.id]),
    ).toBe(true);
    expect(pendingTitles(d)).toContain('chef_de_lima');
  });

  it('Folha Afiada: only with the sword in hand when the Lich fell', () => {
    const withSword = save();
    takeLeafSword(withSword);
    setLeafSwordEquipped(withSword, true);
    markLichDefeated(withSword);
    expect(pendingTitles(withSword)).toEqual(['cacador_de_lich', 'folha_afiada']);

    const without = save();
    takeLeafSword(without);
    markLichDefeated(without);
    setLeafSwordEquipped(without, true); // afterwards: too late
    expect(pendingTitles(without)).toEqual(['cacador_de_lich']);
    // The chance is gone: its row is not listed.
    expect(titleRows(without).some((r) => r.track.id === 'folha')).toBe(false);
    expect(titleRows(save()).some((r) => r.track.id === 'folha')).toBe(true);
  });

  it('an older save past the Lich is looked at once (the sword it holds now)', () => {
    const d = save();
    takeLeafSword(d);
    setLeafSwordEquipped(d, true);
    d.dungeon.bossesDefeated.push('lich'); // defeated before the sword was recorded
    expect(recordLichSword(d, isLeafSwordEquipped(d))).toBe(true);
    expect(recordLichSword(d, false)).toBe(false);
    expect(pendingTitles(d)).toContain('folha_afiada');
  });
});
