import {
  RECIPES,
  ingredientById,
  missingIngredients,
  recipeEquipment,
  type Inventory,
  type RecipeDefinition,
} from '../peru/recipes';
import type { RecipeProgressSave } from '../state/save';
import { EQUIPMENT_NAMES, type Equipment } from './types';

/**
 * Kitchens: the same cooking mechanics everywhere; only the environment, the equipment, the
 * ingredient sources, the serving options and the dialogue change. Pure data + helpers.
 */

export interface IngredientSource {
  /** Interaction variant (restaurant: `cooking_station` variant). */
  id: string;
  name: string;
  /** What can be taken here (only what learned recipes need is offered). */
  ingredients: readonly string[];
}

export type ServingOption = 'chef' | 'store';

export interface KitchenDefinition {
  id: string;
  name: string;
  /** The Phaser scene the kitchen is in (where the player returns). */
  sceneKey: string;
  /** Counter background (sprites/cooking/counter-<theme>.png). */
  theme: 'restaurant' | 'home' | 'babi';
  equipment: readonly Equipment[];
  sources: readonly IngredientSource[];
  /** Recipes this kitchen can cook ('all' = any learned recipe its equipment allows). */
  recipes: 'all' | readonly string[];
  serving: readonly ServingOption[];
  /** Who guides the tutorial here (only the chef, in the restaurant). */
  guide: 'chef' | null;
  dialogue: {
    /** Shown when nothing can be cooked yet. */
    noRecipes: string;
  };
}

const ALL_EQUIPMENT: readonly Equipment[] = ['board', 'bowl', 'stove', 'grill', 'pot', 'plate'];

export type KitchenId = 'peruvian_restaurant' | 'luis_apartment' | 'babi_apartment';

export const KITCHENS: Readonly<Record<KitchenId, KitchenDefinition>> = {
  peruvian_restaurant: {
    id: 'peruvian_restaurant',
    name: 'Cozinha do Restaurante Peruano',
    sceneKey: 'peruvian_restaurant',
    theme: 'restaurant',
    equipment: ALL_EQUIPMENT,
    sources: [
      {
        id: 'refrigerator',
        name: 'Geladeira',
        ingredients: [
          'fish',
          'lime',
          'beef',
          'chicken',
          'beef_heart',
          'avocado',
          'evaporated_milk',
          'queso_fresco',
          'eggs',
          'mayonnaise',
          'pineapple',
        ],
      },
      {
        id: 'pantry',
        name: 'Despensa',
        ingredients: [
          'potato',
          'yellow_potato',
          'sweet_potato',
          'choclo',
          'rice',
          'bread',
          'soy_sauce',
          'oil',
          'vinegar',
          'purple_corn',
          'sugar',
        ],
      },
      {
        id: 'vegetable_basket',
        name: 'Caixote de legumes',
        ingredients: [
          'red_onion',
          'onion',
          'tomato',
          'garlic',
          'cilantro',
          'spring_onion',
          'ginger',
        ],
      },
      {
        id: 'spice_shelf',
        name: 'Prateleira de temperos',
        ingredients: [
          'salt',
          'aji_limo',
          'aji_amarillo',
          'aji_panca',
          'cumin',
          'cinnamon',
          'cloves',
        ],
      },
    ],
    recipes: 'all',
    serving: ['store', 'chef'],
    guide: 'chef',
    dialogue: {
      noRecipes: 'Você ainda não aprendeu nenhuma receita. Fale com o chef!',
    },
  },
  luis_apartment: {
    id: 'luis_apartment',
    name: 'Cozinha do Luís',
    sceneKey: 'luis_apartment_interior',
    theme: 'home',
    equipment: ['board', 'bowl', 'stove', 'pot', 'plate'],
    sources: [
      {
        id: 'fridge',
        name: 'Geladeira',
        ingredients: ['spaghetti', 'guanciale', 'eggs', 'pecorino', 'black_pepper', 'salt'],
      },
    ],
    recipes: 'all',
    serving: ['store'],
    guide: null,
    dialogue: {
      noRecipes: 'Nenhuma receita aprendida ainda. Quem sabe no restaurante peruano...',
    },
  },
  babi_apartment: {
    id: 'babi_apartment',
    name: 'Cozinha da Princesa Babi',
    sceneKey: 'babi_apartment_interior',
    theme: 'babi',
    equipment: ['board', 'bowl', 'stove', 'pot', 'plate'],
    sources: [
      {
        id: 'fridge',
        name: 'Geladeira',
        ingredients: ['spaghetti', 'guanciale', 'eggs', 'pecorino', 'black_pepper', 'salt'],
      },
    ],
    recipes: 'all',
    serving: ['store'],
    guide: null,
    dialogue: {
      noRecipes: 'Nenhuma receita aprendida ainda.',
    },
  },
};

export function kitchenById(id: string): KitchenDefinition | undefined {
  return Object.prototype.hasOwnProperty.call(KITCHENS, id) ? KITCHENS[id as KitchenId] : undefined;
}

export type Compatibility = { ok: true } | { ok: false; reason: string };

/** Can this kitchen prepare the recipe? A clear reason when not (never silently disabled). */
export function kitchenSupports(
  kitchen: KitchenDefinition,
  recipe: RecipeDefinition,
): Compatibility {
  if (recipe.steps.length === 0) {
    return { ok: false, reason: 'O chef ainda não escreveu os passos desta receita.' };
  }
  if (recipe.kitchens && !recipe.kitchens.includes(kitchen.id)) {
    return { ok: false, reason: 'Esta receita é para fazer em casa.' };
  }
  if (kitchen.recipes !== 'all' && !kitchen.recipes.includes(recipe.id)) {
    return { ok: false, reason: 'Esta receita não combina com esta cozinha.' };
  }
  const lacking = recipeEquipment(recipe).filter((e) => !kitchen.equipment.includes(e));
  if (lacking.length > 0) {
    const names = lacking.map((e) => EQUIPMENT_NAMES[e]).join(' e ');
    return { ok: false, reason: `Esta cozinha não tem ${names}.` };
  }
  return { ok: true };
}

export type RecipeAvailability =
  | { status: 'ready' }
  | { status: 'missing_ingredients'; missing: string[] }
  | { status: 'incompatible'; reason: string }
  | { status: 'not_learned' };

/** What the recipe book shows for one recipe in this kitchen right now. */
export function availability(
  kitchen: KitchenDefinition,
  recipe: RecipeDefinition,
  saved: Readonly<Record<string, RecipeProgressSave>>,
  inventory: Inventory,
): RecipeAvailability {
  if (!saved[recipe.id]?.learned) return { status: 'not_learned' };
  const compat = kitchenSupports(kitchen, recipe);
  if (!compat.ok) return { status: 'incompatible', reason: compat.reason };
  const missing = missingIngredients(recipe, inventory);
  return missing.length ? { status: 'missing_ingredients', missing } : { status: 'ready' };
}

/** Learned recipes, in catalog order. */
export function learnedRecipes(
  saved: Readonly<Record<string, RecipeProgressSave>>,
): RecipeDefinition[] {
  return RECIPES.filter((r) => saved[r.id]?.learned);
}

/**
 * What a source gives: enough of its ingredients for one batch of every learned recipe that
 * needs them (no economy, no farming: just the missing amounts). Unlearned recipes are never
 * hinted at.
 */
export function ingredientsFromSource(
  source: IngredientSource,
  saved: Readonly<Record<string, RecipeProgressSave>>,
  inventory: Inventory,
): Record<string, number> {
  const want: Record<string, number> = {};
  for (const recipe of learnedRecipes(saved)) {
    for (const { id, amount } of recipe.ingredients) {
      if (!source.ingredients.includes(id)) continue;
      want[id] = Math.max(want[id] ?? 0, amount);
    }
  }
  const give: Record<string, number> = {};
  for (const [id, amount] of Object.entries(want)) {
    const missing = amount - (inventory[id] ?? 0);
    if (missing > 0 && ingredientById(id)) give[id] = missing;
  }
  return give;
}

/** Recipes the book lists as cookable (learned + compatible) in this kitchen. */
export function cookableRecipes(
  kitchen: KitchenDefinition,
  saved: Readonly<Record<string, RecipeProgressSave>>,
): RecipeDefinition[] {
  return learnedRecipes(saved).filter((r) => kitchenSupports(kitchen, r).ok);
}
