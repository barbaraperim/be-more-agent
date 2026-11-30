import type { RecipeProgressSave } from '../state/save';
import { pageById } from '../peru/recipes';

/**
 * Where the chef's lost recipe pages are found. The cooking system never hardcodes locations:
 * this table associates a page with a source in the world. Any map's interactive object can
 * hold a page (`map` + `interaction` [+ `variant`]); chests, quests, dungeon rewards, NPCs and
 * minigames call `GameState`/ExplorationScene.collectRecipePage(pageId) instead.
 *
 * Pages not listed here are not placed yet (future quests). Nothing ever shows where an
 * undiscovered page is: the recipe book only says the page is missing.
 */
export type PageSource =
  'exploration' | 'hidden_object' | 'chest' | 'quest' | 'dungeon' | 'npc' | 'minigame';

export interface RecipePagePlacement {
  pageId: string;
  source: PageSource;
  /** Scene / map id (for world objects). */
  map?: string;
  /** Interaction id of the Tiled object. */
  interaction?: string;
  variant?: string;
  /** What Luís notices when he finds it (pt-BR). */
  line?: string;
}

export const RECIPE_PAGE_PLACEMENTS: readonly RecipePagePlacement[] = [
  {
    pageId: 'pagina_carbonara',
    source: 'hidden_object',
    map: 'overworld',
    interaction: 'tempietto_diana',
    line: 'Entre as pedras do templozinho, um cartão dobrado, escrito à mão: uma receita romana!',
  },
  {
    pageId: 'pagina_lomo_saltado',
    source: 'hidden_object',
    map: 'peruvian_restaurant',
    interaction: 'llama_wall',
    line: 'Atrás do quadro da lhama tem um papel dobrado... uma página do caderno do chef!',
  },
  {
    pageId: 'pagina_chicha_morada',
    source: 'hidden_object',
    map: 'peruvian_restaurant',
    interaction: 'bottle_shelf',
    line: 'Entre as garrafas, uma folha com manchas roxas. Parece uma receita!',
  },
];

export const PAGE_TEXT = {
  found: 'Nova receita recuperada!',
  bringToChef: 'Leve a página ao chef do Restaurante Peruano para aprender a receita.',
  learnedAtHome: 'A receita está completa: o Luís já pode prepará-la em casa.',
} as const;

/** The page hidden in this world object, if it has not been recovered yet. */
export function pageAt(
  saved: Readonly<Record<string, RecipeProgressSave>>,
  map: string,
  interaction: string,
  variant?: string,
  placements: readonly RecipePagePlacement[] = RECIPE_PAGE_PLACEMENTS,
): RecipePagePlacement | null {
  const p = placements.find(
    (x) =>
      x.map === map &&
      x.interaction === interaction &&
      (x.variant === undefined || x.variant === variant),
  );
  if (!p) return null;
  const page = pageById(p.pageId);
  if (!page || saved[page.recipeId]?.pageRecovered) return null;
  return p;
}

/** Every placement must point at a real page, and a page is placed at most once. */
export function validatePlacements(
  placements: readonly RecipePagePlacement[] = RECIPE_PAGE_PLACEMENTS,
): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const p of placements) {
    if (!pageById(p.pageId)) problems.push(`unknown page ${p.pageId}`);
    if (seen.has(p.pageId)) problems.push(`page placed twice: ${p.pageId}`);
    seen.add(p.pageId);
    if ((p.source === 'hidden_object' || p.source === 'exploration') && !(p.map && p.interaction)) {
      problems.push(`${p.pageId}: a world placement needs map and interaction`);
    }
  }
  return problems;
}
