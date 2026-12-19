import { preparedMeals } from '../cooking/service';
import { completeEvent, removeItem } from '../state/actions';
import type { SaveData } from '../state/save';
import { UBA_MEAL_EVENT } from './content';

/**
 * A prepared meal served to the students at a UBA table (docs/discoveries.md). Pure. The meal
 * is used up only here, when it is really served: never when the menu opens or is left.
 */
export function canServeTable(d: Readonly<SaveData>, guests: number): boolean {
  return guests > 0 && preparedMeals(d).length > 0;
}

/** Serves one: true if it was there. The first time is remembered (`UBA_MEAL_EVENT`). */
export function serveTable(d: SaveData, mealId: string, at?: string): boolean {
  if (!removeItem(d, mealId, 1, 'stack')) return false;
  completeEvent(d, UBA_MEAL_EVENT, at);
  return true;
}
