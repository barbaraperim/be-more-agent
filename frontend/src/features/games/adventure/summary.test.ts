import { describe, expect, it } from 'vitest';
import { registerCat } from '../catedex/model';
import { FINAL_MESSAGE } from '../ending/finalMessage';
import { emptySave } from '../state/save';
import { adventureSummary } from './summary';

describe('adventure summary (what the assistant may know)', () => {
  it('a new adventure knows nothing yet', () => {
    const s = adventureSummary(emptySave());
    expect(s.campaign).toBe('in_progress');
    expect(s.cats).toEqual([]);
    expect(s.recipes).toEqual([]);
    expect(s.titles).toEqual({ worn: null, earned: [] });
    expect(s.transit.lines).toBe(0);
    expect(s.theatre).toEqual({ known: false, endings: 0 });
    expect(s.cartography.stage).toBe(1);
  });

  it('lists only what was found, by its real name', () => {
    const d = emptySave();
    registerCat(d, 'sirius', 'interact');
    d.restaurant.recipes.ceviche = {
      discovered: true,
      pageRecovered: true,
      learned: true,
      timesCooked: 1,
      bestResult: 0,
    };
    d.achievements.guerreiro_moral_duvidosa = '2026-12-01T10:00:00Z';
    d.exploration.locations.theatre_vampires = { at: '2026-12-01', order: 1, revealed: true };
    const s = adventureSummary(d);
    expect(s.cats.map((c) => c.name)).toEqual(['Sirius']);
    expect(s.recipes).toEqual(['Ceviche Peruano']);
    expect(s.titles.earned).toEqual(['Guerreiro de Moral Duvidosa']);
    expect(s.titles.worn).toBe('Guerreiro de Moral Duvidosa'); // never chosen: the last earned
    d.player.title = 'none';
    expect(adventureSummary(d).titles.worn).toBe(null); // taken off: earned, not worn
    expect(s.theatre.known).toBe(true);
    expect(s.places.length).toBeGreaterThan(0);
  });

  it('never carries the final message, and stays small', () => {
    const d = emptySave();
    registerCat(d, 'sirius', 'interact');
    const json = JSON.stringify(adventureSummary(d));
    for (const line of [...FINAL_MESSAGE.lines, FINAL_MESSAGE.question]) {
      expect(json).not.toContain(line);
    }
    expect(json.length).toBeLessThan(4000);
  });
});
