import {
  RECIPES,
  itemName,
  recipeEquipment,
  recipeTechniques,
  recipeView,
  type Inventory,
  type RecipeDefinition,
} from '../peru/recipes';
import type { RecipeProgressSave } from '../state/save';
import { COOKING_TEXT } from './content';
import { availability, type KitchenDefinition, type RecipeAvailability } from './kitchens';
import { TIER_ORDER, tierLabel } from './session';
import { TECHNIQUES } from './techniques';
import { DIFFICULTY_NAMES, EQUIPMENT_NAMES, type TechniqueId } from './types';

/**
 * What one spread of the "Livro de Receitas Perdidas" shows (pure, testable). Unknown dishes
 * are silhouettes named "???"; a known dish whose page is still lost shows only what Luís has
 * seen (never where the page is). Learned recipes show everything.
 */
export interface BookEntry {
  recipe: RecipeDefinition;
  state: 'unknown' | 'seen' | 'page_recovered' | 'learned';
  title: string;
  silhouette: boolean;
  difficulty: string | null;
  description: string | null;
  techniques: string[];
  equipment: string[];
  /** "1x Peixe branco: tem" lines (learned only). */
  ingredients: { id: string; label: string; have: boolean }[];
  accompaniments: string[];
  prepared: string;
  best: string | null;
  /** In a kitchen: can it be cooked now, and why not. Null when just reading. */
  availability: RecipeAvailability | null;
  note: string | null;
}

export function bookEntry(
  recipe: RecipeDefinition,
  saved: Readonly<Record<string, RecipeProgressSave>>,
  inventory: Inventory,
  kitchen: KitchenDefinition | null,
): BookEntry {
  const view = recipeView(recipe, saved, inventory);
  const p = view.progress;
  const state = p.learned
    ? 'learned'
    : p.pageRecovered
      ? 'page_recovered'
      : view.silhouette
        ? 'unknown'
        : 'seen';
  const learned = state === 'learned';
  const known = state !== 'unknown';
  return {
    recipe,
    state,
    title: view.title,
    silhouette: view.silhouette,
    difficulty: known ? DIFFICULTY_NAMES[recipe.difficulty] : null,
    description: known ? recipe.description : null,
    techniques: learned
      ? recipeTechniques(recipe).map((t) => TECHNIQUES[t as TechniqueId].name)
      : [],
    equipment: learned ? recipeEquipment(recipe).map((e) => EQUIPMENT_NAMES[e]) : [],
    ingredients: learned
      ? recipe.ingredients.map((i) => {
          const have = (inventory[i.id] ?? 0) >= i.amount;
          return {
            id: i.id,
            have,
            label: `${i.amount}x ${itemName(i.id)}: ${have ? COOKING_TEXT.have : COOKING_TEXT.missing}`,
          };
        })
      : [],
    accompaniments: learned ? (recipe.accompaniments ?? []).map(itemName) : [],
    prepared: p.timesCooked > 0 ? COOKING_TEXT.prepared(p.timesCooked) : COOKING_TEXT.notPrepared,
    best:
      p.bestResult !== null && p.bestResult !== undefined
        ? COOKING_TEXT.best(tierLabel(TIER_ORDER[p.bestResult] ?? 'first_try'))
        : null,
    availability: kitchen ? availability(kitchen, recipe, saved, inventory) : null,
    note: known ? (recipe.note ?? null) : null,
  };
}

/**
 * The book's page order: every catalog recipe (lost ones included, as missing pages). Secret
 * recipes (not the chef's) appear only once discovered.
 */
export function bookRecipes(
  saved: Readonly<Record<string, RecipeProgressSave>> = {},
): readonly RecipeDefinition[] {
  return RECIPES.filter((r) => !r.secret || saved[r.id]?.discovered);
}

/** One line explaining why a recipe cannot be cooked here (never silently disabled). */
export function availabilityLine(a: RecipeAvailability | null): string | null {
  if (!a) return null;
  switch (a.status) {
    case 'ready':
      return 'A: cozinhar';
    case 'not_learned':
      return COOKING_TEXT.notLearned;
    case 'incompatible':
      return a.reason;
    case 'missing_ingredients':
      return `${COOKING_TEXT.missingIngredients} ${a.missing.map(itemName).join(', ')}`;
  }
}
