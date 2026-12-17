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
    expect(titleProgressLabel(d)).toBe('0/3 títulos');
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
    expect(titleProgressLabel(d)).toBe('1/3 títulos');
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
    expect(saveSummary(back).title).toBe('Guerreiro das tarefas domésticas');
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
