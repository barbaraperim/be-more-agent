import { CHARACTERS } from '../characters/registry';
import type { OutfitId } from '../characters/types';
import type { AchievementId, QuestStatus, SaveData } from '../state/save';
import { wornTitle } from '../titles/titles';

/**
 * Conditions for the cross-system interactions (docs/discoveries.md). Each one only **reads**
 * the state another system owns (the inventory for items, the Catedex for cats, the titles for
 * titles...), so nothing is duplicated. Pure: no Phaser.
 */
export type Condition =
  /** A unique item in `inventory.items` (e.g. `carta_desconfianca`). */
  | { item: string }
  /** A title earned (`achievements`). */
  | { title: AchievementId }
  /** The title Luís wears now (titles/titles.ts `wornTitle`). */
  | { wearing: AchievementId }
  /** Luís's outfit now (the scene's, else the save's). */
  | { outfit: OutfitId }
  /** A trait of Luís's outfit now (e.g. `vampire`). */
  | { trait: 'vampire' }
  /** A narrative event (`narrative.completed`), including the discoveries' own events. */
  | { event: string }
  /**
   * The event, recorded before this visit of the place began (a revisit: the place is the
   * same, the one coming back is not). Without the scene's `visitStartedAt`: like `event`.
   */
  | { eventBeforeVisit: string }
  | { memory: string }
  | { recipeLearned: string }
  | { recipeCooked: string }
  /** A record in the collection (`rhythm.records.collected`). */
  | { record: string }
  /** A cat registered in the Catedex, optionally with one piece of knowledge unlocked. */
  | { cat: string; knows?: string }
  | { quest: string; status: QuestStatus }
  /** A place on the Mapa de Aventuras (`exploration.locations`). */
  | { visited: string }
  /** The companion following Luís now (`companions.active`). */
  | { companion: string }
  /** A theatre ending reached at least once (`'any'`: the show was seen). */
  | { theatreEnding: 'tragedia' | 'rebeliao' | 'meu_nome' | 'any' }
  /** The ending of the last show seen (`theatre.lastEnding`). */
  | { theatreLast: 'tragedia' | 'rebeliao' | 'meu_nome' }
  /** At least this many shows seen. */
  | { theatreShows: number }
  /** A book read at the UNESP library (`library.booksRead`). */
  | { bookRead: string }
  /** A dungeon boss defeated (`dungeon.bossesDefeated`, e.g. `lich`). */
  | { bossDefeated: string }
  /** The character Luís is talking to (the scene says who: a role or an id). */
  | { npc: string }
  /** The record Luís is showing right now ("Mostrar um disco"). */
  | { showing: string }
  /** Where the one Luís is with is now (a cat's resting spot: `bookshelf`, `balcony`...). */
  | { near: string }
  | { scene: string }
  | { not: Condition }
  | { any: readonly Condition[] };

/** What only the scene knows. Everything else comes from the save. */
export interface ConditionContext {
  /** The scene key now. */
  scene?: string;
  /**
   * The outfit Luís is wearing in the scene, when it differs from the save's (the theatre's
   * Louis costume is never saved as his outfit).
   */
  outfit?: OutfitId | null;
  /** Who Luís is talking to (a patron's role, an NPC id). */
  npc?: string;
  /** The record being shown. */
  record?: string;
  /** Where the one Luís is with is (a cat's resting spot). */
  near?: string;
  /** When this visit of the place began (ISO, like `narrative.completed`). */
  visitStartedAt?: string;
}

function outfitNow(d: Readonly<SaveData>, ctx: ConditionContext): OutfitId | null {
  return ctx.outfit !== undefined ? ctx.outfit : d.player.outfit;
}

function vampireNow(d: Readonly<SaveData>, ctx: ConditionContext): boolean {
  const id = outfitNow(d, ctx);
  const outfit = CHARACTERS.luis.outfits.find((o) => o.id === id);
  return outfit?.traits.vampire === true;
}

export function holds(d: Readonly<SaveData>, c: Condition, ctx: ConditionContext = {}): boolean {
  if ('not' in c) return !holds(d, c.not, ctx);
  if ('any' in c) return c.any.some((x) => holds(d, x, ctx));
  if ('item' in c) return d.inventory.items.includes(c.item);
  if ('title' in c) return d.achievements[c.title] !== undefined;
  if ('wearing' in c) return wornTitle(d) === c.wearing;
  if ('outfit' in c) return outfitNow(d, ctx) === c.outfit;
  if ('trait' in c) return vampireNow(d, ctx);
  if ('event' in c) return d.narrative.completed[c.event] !== undefined;
  if ('eventBeforeVisit' in c) {
    const at = d.narrative.completed[c.eventBeforeVisit];
    if (at === undefined) return false;
    return ctx.visitStartedAt === undefined || at < ctx.visitStartedAt;
  }
  if ('memory' in c) return d.memories[c.memory] !== undefined;
  if ('recipeLearned' in c) return d.restaurant.recipes[c.recipeLearned]?.learned === true;
  if ('recipeCooked' in c) return (d.restaurant.recipes[c.recipeCooked]?.timesCooked ?? 0) > 0;
  if ('record' in c) return d.rhythm.records.collected[c.record] !== undefined;
  if ('cat' in c) {
    const cat = d.catedex.cats[c.cat];
    return cat !== undefined && (c.knows === undefined || cat.knowledge.includes(c.knows));
  }
  if ('quest' in c) return d.quests[c.quest]?.status === c.status;
  if ('visited' in c) return d.exploration.locations[c.visited] !== undefined;
  if ('companion' in c) return d.companions.active === c.companion;
  if ('theatreEnding' in c) {
    return c.theatreEnding === 'any'
      ? d.theatre.completions > 0
      : d.theatre.endings[c.theatreEnding] !== undefined;
  }
  if ('theatreLast' in c) return d.theatre.lastEnding === c.theatreLast;
  if ('theatreShows' in c) return d.theatre.completions >= c.theatreShows;
  if ('bookRead' in c) return d.library.booksRead.includes(c.bookRead);
  if ('bossDefeated' in c) return d.dungeon.bossesDefeated.includes(c.bossDefeated);
  if ('npc' in c) return ctx.npc === c.npc;
  if ('showing' in c) return ctx.record === c.showing;
  if ('near' in c) return ctx.near === c.near;
  return ctx.scene === c.scene;
}

export function allHold(
  d: Readonly<SaveData>,
  conditions: readonly Condition[],
  ctx: ConditionContext = {},
): boolean {
  return conditions.every((c) => holds(d, c, ctx));
}

/** The narrative events a set of conditions reads (for the dependency check). */
export function eventsRead(conditions: readonly Condition[]): string[] {
  return conditions.flatMap((c): string[] => {
    if ('event' in c) return [c.event];
    if ('eventBeforeVisit' in c) return [c.eventBeforeVisit];
    if ('not' in c) return eventsRead([c.not]);
    if ('any' in c) return eventsRead(c.any);
    return [];
  });
}
