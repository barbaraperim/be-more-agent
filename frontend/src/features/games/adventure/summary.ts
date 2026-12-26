import { CAT_IDS, CATS } from '../cats/definitions';
import { isActive as cartographyActive, stage as cartographyStage } from '../cartography/model';
import { missionPhases } from '../cartography/missions';
import { endingStage } from '../ending/ending';
import { IMPOSTOR_MINIGAME } from '../impostor/quest';
import { recipeById } from '../peru/recipes';
import { collectedRecords } from '../rhythm/records';
import type { SaveData } from '../state/save';
import { hasTitle, TITLES, wornTitle } from '../titles/titles';
import type { AchievementId } from '../state/save';
import { getLocation } from '../worldmap/locations';

/**
 * What BMO, the assistant outside the game, may know about the adventure (docs/adventure.md):
 * a small read-only projection of the save, computed from the save and the game's own content
 * each time the game saves, and sent along with it. Never the save itself, never the final
 * message, never anything still locked: only what the game already shows the player (the
 * mission log, the Catedex, the titles, the records, the map, BMO Transit's numbers).
 *
 * It is not a second progression: the save stays the only source of truth, and the backend
 * uses this only while it matches the save it was computed from (same `saveId`).
 */
export const ADVENTURE_SUMMARY_VERSION = 1;

/** Caps so the projection stays small whatever the save holds. */
const MAX_ITEMS = 60;
const MAX_TRAITS = 4;
const MAX_TEXT = 120;

export interface AdventureSummary {
  version: typeof ADVENTURE_SUMMARY_VERSION;
  /** in_progress → lich_defeated (aftermath, final message pending) → ended (postgame). */
  campaign: 'in_progress' | 'lich_defeated' | 'ended';
  /** The mission log's current phase ("Capítulo III", its title), null when none. */
  chapter: { label: string; title: string } | null;
  chaptersCompleted: string[];
  sideQuestsCompleted: string[];
  places: string[];
  cats: { name: string; known: string[] }[];
  recipes: string[];
  records: string[];
  titles: { worn: string | null; earned: string[] };
  transit: { unlocked: boolean; lines: number; trains: number; trips: number; km: number };
  /** Projeto Cartografia: stage 1-4 (4 = the ending's milestone). */
  cartography: { active: boolean; stage: number };
  theatre: { known: boolean; endings: number };
  impostor: { played: number };
}

const clip = (s: string) => (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT - 1)}…` : s);
const cap = <T>(list: T[]) => list.slice(0, MAX_ITEMS);

export function adventureSummary(d: Readonly<SaveData>): AdventureSummary {
  const stage = endingStage(d);
  const phases = missionPhases(d);
  const current = phases.find((p) => p.status === 'active') ?? null;
  const earned = (Object.keys(TITLES) as AchievementId[]).filter((id) => hasTitle(d, id));
  const worn = wornTitle(d);
  return {
    version: ADVENTURE_SUMMARY_VERSION,
    campaign: stage === 'none' ? 'in_progress' : stage === 'postgame' ? 'ended' : 'lich_defeated',
    chapter: current ? { label: clip(current.label), title: clip(current.title) } : null,
    chaptersCompleted: cap(
      phases.filter((p) => p.status === 'completed').map((p) => clip(p.title)),
    ),
    sideQuestsCompleted: cap(phases.flatMap((p) => p.side.completed).map(clip)),
    places: cap(
      Object.keys(d.exploration.locations)
        .map((id) => getLocation(id)?.name)
        .filter((n): n is string => Boolean(n))
        .map(clip),
    ),
    cats: cap(
      CAT_IDS.filter((id) => d.catedex.cats[id]).map((id) => {
        const def = CATS[id];
        const known = new Set(d.catedex.cats[id]?.knowledge ?? []);
        const facts = def.knowledge.flatMap((k) => (k.text && known.has(k.id) ? [k.text] : []));
        return {
          name: def.name,
          known: [...def.personality, ...facts].slice(0, MAX_TRAITS).map(clip),
        };
      }),
    ),
    recipes: cap(
      Object.entries(d.restaurant.recipes)
        .filter(([, p]) => p.learned)
        .map(([id]) => recipeById(id)?.name)
        .filter((n): n is string => Boolean(n))
        .map(clip),
    ),
    records: cap(collectedRecords(d).map((r) => clip(`${r.title} (${r.artist})`))),
    titles: {
      worn: worn ? TITLES[worn].name : null,
      earned: cap(earned.map((id) => TITLES[id].name)),
    },
    transit: {
      unlocked: d.transit.unlocked,
      lines: d.transit.lines.length,
      trains: d.transit.trains.length,
      trips: d.transit.trips,
      km: d.transit.distance,
    },
    cartography: { active: cartographyActive(d), stage: cartographyStage(d) },
    theatre: {
      known: d.exploration.locations.theatre_vampires !== undefined,
      endings: Object.keys(d.theatre.endings).length,
    },
    impostor: { played: d.minigames[IMPOSTOR_MINIGAME]?.completions ?? 0 },
  };
}
