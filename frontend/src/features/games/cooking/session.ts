import type { RecipeDefinition } from '../peru/recipes';
import type { CookingResult, CookingStepResult, ResultTier, RecipeStep } from './types';

/**
 * Evaluation and the cooking session's state machine (pure, no Phaser, no save access).
 * A session is temporary: it lives in memory while cooking and is discarded on cancel. Only
 * `commitCooking` (actions) turns its result into durable progress, once per session id.
 */

// --- evaluation -------------------------------------------------------------------------------

export const RESULT_TIERS: readonly { tier: ResultTier; min: number; label: string }[] = [
  { tier: 'master', min: 0.9, label: 'Digno de um mestre-cuca!' },
  { tier: 'delicious', min: 0.72, label: 'Delicioso!' },
  { tier: 'tasty', min: 0.5, label: 'Ficou gostoso!' },
  { tier: 'first_try', min: 0, label: 'Uma primeira tentativa!' },
];

/** Low → high, for "best result" comparisons (stored as this index). */
export const TIER_ORDER: readonly ResultTier[] = ['first_try', 'tasty', 'delicious', 'master'];

export function tierFor(score: number): ResultTier {
  return RESULT_TIERS.find((t) => score >= t.min)?.tier ?? 'first_try';
}

export function tierLabel(tier: ResultTier): string {
  return RESULT_TIERS.find((t) => t.tier === tier)?.label ?? '';
}

/** Weighted average of the steps (weights from the recipe; default 1). */
export function overallScore(
  results: readonly CookingStepResult[],
  steps: readonly RecipeStep[],
): number {
  let total = 0;
  let weights = 0;
  for (const r of results) {
    const w = steps.find((s) => s.id === r.stepId)?.weight ?? 1;
    total += r.score * w;
    weights += w;
  }
  return weights ? total / weights : 0;
}

// --- session ids --------------------------------------------------------------------------------

/** Unique, save-safe id (`[a-z0-9_]`), used to make the result commit idempotent. */
export function newSessionId(now = Date.now(), random = Math.random): string {
  return `cook_${now.toString(36)}_${Math.floor(random() * 36 ** 6).toString(36)}`;
}

// --- state machine ------------------------------------------------------------------------------

export type SessionState =
  | 'idle'
  | 'selecting_recipe'
  | 'validating_ingredients'
  | 'preparing'
  | 'showing_instructions'
  | 'executing_step'
  | 'evaluating_step'
  | 'transitioning'
  | 'plating'
  | 'evaluating_result'
  | 'committing'
  | 'completed'
  | 'paused'
  | 'cancelled'
  | 'error';

const TRANSITIONS: Readonly<Record<SessionState, readonly SessionState[]>> = {
  idle: ['selecting_recipe', 'validating_ingredients', 'cancelled'],
  selecting_recipe: ['validating_ingredients', 'cancelled'],
  validating_ingredients: ['preparing', 'selecting_recipe', 'error', 'cancelled'],
  preparing: ['showing_instructions', 'selecting_recipe', 'cancelled'],
  showing_instructions: ['executing_step', 'plating', 'cancelled'],
  executing_step: ['evaluating_step', 'cancelled'],
  plating: ['evaluating_step', 'cancelled'],
  evaluating_step: ['transitioning', 'evaluating_result'],
  transitioning: ['showing_instructions'],
  evaluating_result: ['committing'],
  committing: ['completed', 'error'],
  // A failed commit can be retried (idempotent) or abandoned (nothing was granted).
  error: ['committing', 'cancelled', 'selecting_recipe'],
  completed: [],
  cancelled: [],
  paused: [],
};

/** States that can be paused (not while committing, not when finished). */
const PAUSABLE: readonly SessionState[] = [
  'selecting_recipe',
  'preparing',
  'showing_instructions',
  'executing_step',
  'plating',
  'evaluating_step',
  'transitioning',
];

export class InvalidTransitionError extends Error {
  constructor(from: SessionState, to: SessionState) {
    super(`Invalid cooking transition ${from} → ${to}`);
  }
}

export interface SessionOptions {
  id?: string;
  kitchenId: string;
  recipe?: RecipeDefinition;
}

export class CookingSession {
  readonly id: string;
  readonly kitchenId: string;
  private current: SessionState = 'idle';
  private before: SessionState | null = null;
  recipe: RecipeDefinition | null = null;
  stepIndex = 0;
  private readonly results: CookingStepResult[] = [];
  missing: string[] = [];
  error: string | null = null;
  private final: CookingResult | null = null;

  constructor(options: SessionOptions) {
    this.id = options.id ?? newSessionId();
    this.kitchenId = options.kitchenId;
    if (options.recipe) this.recipe = options.recipe;
  }

  get state(): SessionState {
    return this.current;
  }

  get isPaused(): boolean {
    return this.current === 'paused';
  }

  get isOver(): boolean {
    return this.current === 'completed' || this.current === 'cancelled';
  }

  get step(): RecipeStep | null {
    return this.recipe?.steps[this.stepIndex] ?? null;
  }

  get stepResults(): readonly CookingStepResult[] {
    return this.results;
  }

  /** Overall progress 0–1 (completed steps). */
  get progress(): number {
    const n = this.recipe?.steps.length ?? 0;
    return n ? this.results.length / n : 0;
  }

  can(to: SessionState): boolean {
    return TRANSITIONS[this.current].includes(to);
  }

  private go(to: SessionState): void {
    if (!this.can(to)) throw new InvalidTransitionError(this.current, to);
    this.current = to;
  }

  /** Open the recipe book (from the start, or back from the overview). */
  openBook(): void {
    this.go('selecting_recipe');
    if (this.current === 'selecting_recipe') this.recipe = null;
  }

  selectRecipe(recipe: RecipeDefinition): void {
    if (recipe.steps.length === 0) throw new Error(`Recipe "${recipe.id}" has no steps`);
    this.go('validating_ingredients');
    this.recipe = recipe;
  }

  /**
   * Checks ingredients (and anything else: `problems` from the kitchen). Returns true and
   * moves on to the overview when everything is there; otherwise back to the book.
   */
  validate(problems: readonly string[]): boolean {
    if (this.current === 'idle' && this.recipe) this.go('validating_ingredients');
    if (this.current !== 'validating_ingredients')
      throw new InvalidTransitionError(this.current, 'preparing');
    this.missing = [...problems];
    if (problems.length > 0) {
      this.go('selecting_recipe');
      return false;
    }
    this.go('preparing');
    return true;
  }

  /** From the overview to the first step's instructions. */
  begin(): void {
    this.go('showing_instructions');
    this.stepIndex = 0;
  }

  /** The instructions were read: play the step. */
  startStep(): void {
    const plating =
      this.step?.config.technique === 'plate' || this.step?.config.technique === 'assemble';
    this.go(plating ? 'plating' : 'executing_step');
  }

  /**
   * Records the step's result. Only once per step: a duplicate (or late) report is ignored
   * and returns false.
   */
  completeStep(index: number, result: CookingStepResult): boolean {
    if (this.current !== 'executing_step' && this.current !== 'plating') return false;
    if (index !== this.stepIndex || this.results.length !== index) return false;
    this.results.push(result);
    this.go('evaluating_step');
    return true;
  }

  /** After a step's feedback: the next step, or the final evaluation. */
  next(): 'next' | 'done' {
    if (!this.recipe) throw new InvalidTransitionError(this.current, 'transitioning');
    if (this.stepIndex + 1 < this.recipe.steps.length) {
      this.go('transitioning');
      this.stepIndex += 1;
      this.go('showing_instructions');
      return 'next';
    }
    this.go('evaluating_result');
    return 'done';
  }

  /** The final result (available from the final evaluation on). */
  result(): CookingResult {
    if (this.final) return this.final;
    if (!this.recipe || this.current !== 'evaluating_result') {
      throw new InvalidTransitionError(this.current, 'evaluating_result');
    }
    const score = overallScore(this.results, this.recipe.steps);
    this.final = {
      sessionId: this.id,
      recipeId: this.recipe.id,
      kitchenId: this.kitchenId,
      score,
      tier: tierFor(score),
      steps: [...this.results],
    };
    return this.final;
  }

  /** Starts (or retries) the commit. Returns the result to commit. */
  beginCommit(): CookingResult {
    const result = this.result();
    this.go('committing');
    this.error = null;
    return result;
  }

  commitSucceeded(): void {
    this.go('completed');
  }

  commitFailed(message: string): void {
    this.error = message;
    this.go('error');
  }

  pause(): boolean {
    if (!PAUSABLE.includes(this.current)) return false;
    this.before = this.current;
    this.current = 'paused';
    return true;
  }

  resume(): boolean {
    if (this.current !== 'paused' || !this.before) return false;
    this.current = this.before;
    this.before = null;
    return true;
  }

  /** Gives up: the temporary state is discarded (nothing was consumed or granted). */
  cancel(): boolean {
    if (this.current === 'paused' && this.before) {
      this.current = this.before;
      this.before = null;
    }
    if (!this.can('cancelled')) return false;
    this.current = 'cancelled';
    this.results.length = 0;
    this.final = null;
    return true;
  }
}
