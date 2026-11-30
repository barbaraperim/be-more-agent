import {
  addIngredients,
  learnRecipe,
  pageById,
  recipeById,
  recipeTechniques,
  recoverPage,
  teachRecipe,
  type RecipeDefinition,
} from '../peru/recipes';
import {
  commitCooking,
  completeConversation,
  completeEvent,
  grantCookingReward,
  removeItem,
  type CookingCommit,
  type CookingCommitOutcome,
} from '../state/actions';
import type { SaveData, SaveStore } from '../state/save';
import { ingredientsFromSource, type IngredientSource } from './kitchens';
import { TIER_ORDER } from './session';
import type { CookingResult } from './types';

/**
 * Cooking ↔ persistent state. Every change is a draft function run inside ONE store update
 * (so it lands on disk as one consistent change), and every one is idempotent.
 */

export const CHEF_ID = 'peru_chef';
export const COOKING_INTRO = 'cooking_intro';
export const FIRST_RECIPE = 'ceviche';
/** The chef's gift: the ingredients of the first recipe (granted once ever). */
export const CHEF_GIFT_REWARD = 'chef_ceviche_ingredients';

export function cookingIntroDone(d: Readonly<SaveData>): boolean {
  return d.npcs[CHEF_ID]?.conversations.includes(COOKING_INTRO) ?? false;
}

export function ingredientsOf(recipe: RecipeDefinition): Record<string, number> {
  return Object.fromEntries(recipe.ingredients.map((i) => [i.id, i.amount]));
}

/**
 * The chef's introduction: he teaches the first recipe and gives its ingredients. No quest,
 * no dungeon: the tutorial is always reachable once the kitchen is open.
 */
export function chefTeachesFirstRecipe(d: SaveData): { taught: boolean; gift: boolean } {
  completeConversation(d, CHEF_ID, COOKING_INTRO);
  const recipe = recipeById(FIRST_RECIPE);
  if (!recipe) return { taught: false, gift: false };
  const taught = teachRecipe(d, recipe.id);
  const gift = grantCookingReward(d, {
    id: CHEF_GIFT_REWARD,
    apply: (draft) => addIngredients(draft, ingredientsOf(recipe)),
  });
  return { taught, gift };
}

/** Takes what learned recipes still need from a source. Returns what was added. */
export function takeFromSource(d: SaveData, source: IngredientSource): Record<string, number> {
  const give = ingredientsFromSource(source, d.restaurant.recipes, d.inventory.ingredients);
  addIngredients(d, give);
  return give;
}

/**
 * A recipe page found in the world (any source). True the first time. A complete recipe
 * (`unlock: 'found'`, e.g. the carbonara) is learned at once; the chef's pages wait for him.
 */
export function collectRecipePage(d: SaveData, pageId: string): boolean {
  if (!recoverPage(d, pageId)) return false;
  const recipe = recipeById(pageById(pageId)?.recipeId ?? '');
  if (recipe?.unlock === 'found') learnRecipe(d, recipe.id);
  return true;
}

/** Eats one prepared meal together (no score, no meter). True if the meal was there. */
export function shareMeal(d: SaveData, mealId: string, firstEventId: string): boolean {
  if (!removeItem(d, mealId, 1, 'stack')) return false;
  completeEvent(d, firstEventId);
  return true;
}

/** Prepared meals in the inventory, as [mealId, count]. */
export function preparedMeals(d: Readonly<SaveData>): [string, number][] {
  return Object.entries(d.inventory.stacks).filter(([id, n]) => id.startsWith('meal_') && n > 0);
}

export interface CommitOptions {
  tutorial?: boolean;
  techniques?: readonly string[];
}

/** The commit for a finished session (ingredients are consumed only here). */
export function buildCommit(
  recipe: RecipeDefinition,
  result: CookingResult,
  options: CommitOptions = {},
): CookingCommit {
  return {
    sessionId: result.sessionId,
    recipeId: recipe.id,
    ingredients: recipe.ingredients,
    mealId: recipe.output,
    result: TIER_ORDER.indexOf(result.tier),
    tutorial: options.tutorial ?? false,
    techniques: options.techniques ?? recipeTechniques(recipe),
  };
}

export interface CommitReport {
  outcome: CookingCommitOutcome;
  /** The change reached durable storage (true without a storage backend: tests, dev maps). */
  persisted: boolean;
}

/**
 * Applies the commit to the store (idempotent by session id) and asks for durable
 * persistence. If persistence fails, call again with the same commit: nothing is granted or
 * consumed twice, and the write is simply retried.
 */
export async function commitAndPersist(
  store: SaveStore,
  commit: CookingCommit,
  persist?: () => Promise<boolean>,
): Promise<CommitReport> {
  let outcome = { status: 'duplicate' } as CookingCommitOutcome;
  store.update(
    (d) => {
      outcome = commitCooking(d, commit);
    },
    { priority: 'important', reason: 'cooking' },
  );
  if (outcome.status === 'missing') return { outcome, persisted: false };
  let persisted = true;
  if (persist) {
    try {
      persisted = await persist();
    } catch {
      persisted = false;
    }
  }
  return { outcome, persisted };
}
