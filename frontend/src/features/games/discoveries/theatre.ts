import type { SaveData } from '../state/save';
import { recordHasBluff, type TrialRecord } from '../theatre/model';
import { BLUFF_ID } from './content';
import { completeDiscovery } from './model';

/**
 * At the end of the show (in the same save update as `finishShow`): the trial's crossed
 * options become events other places read. A show left half-way records nothing. Returns the
 * definitions recorded now.
 */
export function recordShowDiscoveries(d: SaveData, record: TrialRecord, at: string): string[] {
  const out: string[] = [];
  if (recordHasBluff(record) && completeDiscovery(d, BLUFF_ID, at)) out.push(BLUFF_ID);
  return out;
}
