import { collectedRecords } from '../rhythm/records';
import type { RecordDefinition } from '../rhythm/types';
import type { SaveData } from '../state/save';

/**
 * The records Luís can show someone ("Mostrar um disco", docs/discoveries.md): his collection,
 * read from the rhythm save (never copied). Not the song sleeves, and not "Gravações do Luís":
 * a real home recording, nobody in the game should have an opinion about it.
 */
export const NOT_SHOWN: readonly string[] = ['gravacoes_do_luis'];

export function showableRecords(d: Readonly<SaveData>): RecordDefinition[] {
  return collectedRecords(d).filter(
    (r) => !NOT_SHOWN.includes(r.id) && !r.id.startsWith('sleeve_'),
  );
}
