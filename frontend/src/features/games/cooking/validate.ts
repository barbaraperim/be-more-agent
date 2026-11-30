import {
  MEAL_PREFIX,
  PREPARED_NAMES,
  RECIPES,
  ingredientById,
  type RecipeDefinition,
} from '../peru/recipes';
import { ID_PATTERN } from '../state/save';
import { TECHNIQUES, idsIn } from './techniques';

/**
 * Checks recipe definitions (run by the tests for the whole catalog, and usable for any new
 * recipe). Returns human-readable problems; empty = valid.
 */
export function validateRecipe(recipe: RecipeDefinition): string[] {
  const p: string[] = [];
  const at = (msg: string) => p.push(`${recipe.id}: ${msg}`);
  if (!ID_PATTERN.test(recipe.id)) at('invalid id');
  if (!recipe.name.trim()) at('missing name');
  if (recipe.output !== `${MEAL_PREFIX}${recipe.id}`)
    at(`output should be ${MEAL_PREFIX}${recipe.id}`);
  if (recipe.ingredients.length === 0) at('no ingredients');
  for (const i of recipe.ingredients) {
    if (!ingredientById(i.id)) at(`unknown ingredient ${i.id}`);
    if (!(i.amount >= 1) || !Number.isInteger(i.amount)) at(`bad amount for ${i.id}`);
  }
  for (const a of recipe.accompaniments ?? [])
    if (!ingredientById(a)) at(`unknown accompaniment ${a}`);
  const ids = new Set<string>();
  for (const step of recipe.steps) {
    if (ids.has(step.id)) at(`duplicate step ${step.id}`);
    ids.add(step.id);
    if (!step.label.trim()) at(`step ${step.id} has no label`);
    if (!(step.config.technique in TECHNIQUES)) at(`step ${step.id}: unknown technique`);
    for (const id of idsIn(step.config)) {
      if (!ingredientById(id) && !(id in PREPARED_NAMES)) at(`step ${step.id}: unknown item ${id}`);
    }
    const c = step.config;
    switch (c.technique) {
      case 'select_ingredients':
        if (c.pick.length === 0) at(`step ${step.id}: nothing to pick`);
        if (c.pick.some((x) => c.decoys.includes(x.id)))
          at(`step ${step.id}: decoy is also a target`);
        break;
      case 'cut':
        if (c.cuts < 1 || c.cuts > 8) at(`step ${step.id}: cuts should be 1–8`);
        break;
      case 'squeeze':
      case 'season':
      case 'pour':
        if (!(c.target[0] < c.target[1]) || c.target[0] < 0 || c.target[1] > 1) {
          at(`step ${step.id}: bad target range`);
        }
        break;
      case 'mix':
        if (c.sequence.length === 0 || c.turns < 1) at(`step ${step.id}: empty mixing`);
        break;
      case 'add_ingredients':
        for (const o of c.orders) {
          if (o.length !== c.ingredients.length || !c.ingredients.every((x) => o.includes(x))) {
            at(`step ${step.id}: an order must use every ingredient once`);
          }
        }
        break;
      case 'assemble':
        if (new Set(c.layers).size !== c.layers.length) at(`step ${step.id}: duplicate layer`);
        break;
      default:
        break;
    }
  }
  // A playable recipe starts by gathering its ingredients and ends on a plate or a glass.
  if (recipe.steps.length > 0) {
    const last = recipe.steps[recipe.steps.length - 1]?.config.technique ?? '';
    if (!['plate', 'assemble', 'pour'].includes(last)) at('should end with plating or pouring');
  }
  return p;
}

export function validateCatalog(recipes: readonly RecipeDefinition[] = RECIPES): string[] {
  const seen = new Set<string>();
  const problems: string[] = [];
  for (const r of recipes) {
    if (seen.has(r.id)) problems.push(`duplicate recipe ${r.id}`);
    seen.add(r.id);
    problems.push(...validateRecipe(r));
  }
  return problems;
}
