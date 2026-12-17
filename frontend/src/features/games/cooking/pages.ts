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
  /** The dungeon puzzle that gives it (`dungeon.puzzlesSolved` id, unesp/secrets.ts). */
  puzzle?: string;
  /** What Luís notices when he finds it (pt-BR). */
  line?: string;
  /**
   * Its "Receita perdida" side quest (cartography/missions.ts) gives this as the clue of where
   * to look. Vague on purpose (no place a player has not seen).
   */
  clue?: string;
}

export const RECIPE_PAGE_PLACEMENTS: readonly RecipePagePlacement[] = [
  {
    pageId: 'pagina_carbonara',
    source: 'hidden_object',
    map: 'overworld',
    interaction: 'tempietto_diana',
    clue: 'A Gi entende de comida. Talvez ela saiba onde procurar.',
    line: 'Entre as pedras do templozinho, um cartão dobrado, escrito à mão: uma receita romana!',
  },
  {
    pageId: 'pagina_lomo_saltado',
    source: 'hidden_object',
    map: 'peruvian_restaurant',
    interaction: 'llama_wall',
    clue: 'Talvez atrás de um dos quadros do Restaurante Peruano.',
    line: 'Atrás do quadro da lhama tem um papel dobrado... uma página do caderno do chef!',
  },
  {
    pageId: 'pagina_chicha_morada',
    source: 'hidden_object',
    map: 'peruvian_restaurant',
    interaction: 'bottle_shelf',
    clue: 'Talvez entre as garrafas do Restaurante Peruano.',
    line: 'Entre as garrafas, uma folha com manchas roxas. Parece uma receita!',
  },
  // The dungeon's secrets (unesp/secrets.ts, docs/unesp-library.md).
  {
    pageId: 'pagina_arroz_chaufa',
    source: 'dungeon',
    map: 'unesp_library_dungeon',
    puzzle: 'passagem_do_labirinto',
    clue: 'Dizem que uma estante muito antiga guarda essa página.',
    line: 'No vão escondido, uma folha com uma mancha de shoyu: uma página de receita!',
  },
  {
    pageId: 'pagina_causa_limena',
    source: 'dungeon',
    map: 'unesp_library_dungeon',
    puzzle: 'interruptores',
    clue: 'Dizem que as luas sabem onde ela está.',
    line: 'Dentro do vão, uma folha dobrada com cheiro de limão: uma página de receita!',
  },
  {
    pageId: 'pagina_aji_de_gallina',
    source: 'dungeon',
    map: 'unesp_library_dungeon',
    puzzle: 'disciplinas',
    clue: 'Dizem que está onde cada livro tem sua prateleira.',
    line: 'Presa no fundo da estante, uma folha manchada de amarelo: uma página de receita!',
  },
  {
    pageId: 'pagina_anticuchos',
    source: 'chest',
    map: 'unesp_library_dungeon',
    puzzle: 'bau_do_tesouro',
    clue: 'Dizem que está guardada num baú trancado.',
    line: 'Embrulhada num pano verde, uma folha com cheiro de brasa: uma página de receita!',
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
