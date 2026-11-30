import type { ResultTier } from './types';

/** How a kitchen launches the cooking minigame (see scenes/CookingScene.ts). */
export const COOKING_SCENE = 'cooking_minigame';

/** What a kitchen asks for. */
export interface CookingInput {
  kitchenId: string;
  /** 'browse': only read the book. 'cook': the book, then cooking. */
  mode: 'cook' | 'browse';
  /** Start this recipe directly (the chef's "Cozinhar com o chef"). */
  recipeId?: string;
  /** The chef explains every step (first Ceviche). */
  tutorial?: boolean;
}

/** What the kitchen gets back. */
export interface CookingOutcome {
  recipeId: string | null;
  committed: boolean;
  tier: ResultTier | null;
  firstTime: boolean;
  /** The player chose to serve the dish (the kitchen handles it, e.g. the chef tastes it). */
  serve: boolean;
}
