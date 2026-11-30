/**
 * Domain model of the cooking minigame (pure TypeScript, no Phaser).
 *
 *   IngredientDefinition / IngredientRequirement  → what a dish needs (peru/recipes.ts catalog)
 *   RecipeDefinition                              → the dish: data only, ordered RecipeSteps
 *   RecipeStep + CookingTechniqueConfig           → one short interactive challenge
 *   CookingTechnique                              → reusable module (techniques/*.ts)
 *   CookingSession                                → the runtime state machine (session.ts)
 *   CookingStepResult / CookingResult             → evaluation (evaluation.ts)
 *   RecipeProgress                                → durable progression (save: restaurant.recipes)
 *
 * Definitions, runtime sessions and persistent progress never share objects.
 */

export type ButtonName = 'up' | 'down' | 'left' | 'right' | 'a' | 'b' | 'start' | 'select';
export type Direction = 'up' | 'right' | 'down' | 'left';

/** Kitchen equipment a step needs. A kitchen without it cannot prepare the recipe. */
export type Equipment = 'board' | 'bowl' | 'stove' | 'grill' | 'pot' | 'plate';

export const EQUIPMENT_NAMES: Readonly<Record<Equipment, string>> = {
  board: 'tábua de corte',
  bowl: 'tigela',
  stove: 'fogão',
  grill: 'grelha',
  pot: 'panela',
  plate: 'pratos',
};

export type TechniqueId =
  | 'select_ingredients'
  | 'cut'
  | 'squeeze'
  | 'mix'
  | 'season'
  | 'heat_control'
  | 'add_ingredients'
  | 'flip'
  | 'mash'
  | 'assemble'
  | 'plate'
  | 'pour';

export type CutPattern = 'cubes' | 'slices' | 'pieces' | 'fine';

/** A [min, max] range on a 0–1 scale. */
export type Range01 = readonly [number, number];

/** Heat bands of the stove (0–1 temperature). */
export type HeatLevel = 'low' | 'medium' | 'high';
export const HEAT_BANDS: Readonly<Record<HeatLevel, Range01>> = {
  low: [0.2, 0.45],
  medium: [0.4, 0.68],
  high: [0.62, 0.88],
};

/**
 * One technique's configuration, per technique (discriminated union): cutting fish and
 * cutting onions use the same `cut` module with different sprites, patterns and difficulty.
 */
export type CookingTechniqueConfig =
  | {
      technique: 'select_ingredients';
      /** Ingredients to pick, with how many of each (default 1). */
      pick: readonly { id: string; count?: number }[];
      /** Wrong options shown on the counter (never consumed). */
      decoys: readonly string[];
      /** Must be picked in this order. */
      ordered?: boolean;
    }
  | {
      technique: 'cut';
      ingredient: string;
      pattern: CutPattern;
      /** Cuts per pass (cubes do two passes). */
      cuts: number;
      /** Half-width of a good cut, in pixels (default 7; timing assistance widens it). */
      tolerance?: number;
    }
  | { technique: 'squeeze'; ingredient: string; fruits: number; target: Range01 }
  | {
      technique: 'mix';
      ingredients: readonly string[];
      sequence: readonly Direction[];
      turns: number;
      vessel: 'bowl' | 'pot';
      /** The mixture's look once done (an icon name). */
      result: string;
    }
  | { technique: 'season'; ingredient: string; target: Range01; container: string }
  | {
      technique: 'heat_control';
      ingredients: readonly string[];
      target: HeatLevel;
      /** Seconds of cooking at the right heat. */
      seconds: number;
      vessel: 'pan' | 'pot';
      /** Icon names: raw → cooked (the food darkens between them). */
      cooked?: string;
    }
  | {
      technique: 'add_ingredients';
      ingredients: readonly string[];
      /** Valid orders (any of them). Empty: any order. */
      orders: readonly (readonly string[])[];
      vessel: 'pan' | 'pot' | 'bowl';
      hint?: string;
    }
  | { technique: 'flip'; ingredient: string; sides: number; rounds: number }
  | { technique: 'mash'; ingredient: string; presses: number; result: string }
  | { technique: 'assemble'; layers: readonly string[] }
  | {
      technique: 'plate';
      /** Must be on the plate. */
      main: readonly string[];
      /** Optional garnishes and accompaniments (creative freedom). */
      extras: readonly string[];
    }
  | { technique: 'pour'; liquid: string; target: Range01 };

export type TechniqueOf<T extends TechniqueId> = Extract<CookingTechniqueConfig, { technique: T }>;

export interface RecipeStep {
  /** Stable within the recipe. */
  id: string;
  /** Short instruction on screen (pt-BR). */
  label: string;
  config: CookingTechniqueConfig;
  /** The chef's line before this step (tutorial; shown again from the pause menu). */
  chef?: string;
  /** Weight in the final evaluation (default 1). */
  weight?: number;
}

export interface IngredientRequirement {
  id: string;
  amount: number;
}

export type RecipeDifficulty = 1 | 2 | 3 | 4 | 5;

export const DIFFICULTY_NAMES: Readonly<Record<RecipeDifficulty, string>> = {
  1: 'Fácil',
  2: 'Fácil/Médio',
  3: 'Médio',
  4: 'Médio/Difícil',
  5: 'Difícil',
};

/** One step's evaluation (0–1 per dimension; missing = not relevant). */
export interface CookingStepResult {
  stepId: string;
  technique: TechniqueId;
  /** Overall 0–1. */
  score: number;
  accuracy?: number;
  timing?: number;
  selection?: number;
  temperature?: number;
  consistency?: number;
  completion: number;
  /** A friendly line about this step. */
  feedback: string;
}

export type ResultTier = 'first_try' | 'tasty' | 'delicious' | 'master';

export interface CookingResult {
  sessionId: string;
  recipeId: string;
  kitchenId: string;
  score: number;
  tier: ResultTier;
  steps: readonly CookingStepResult[];
}
