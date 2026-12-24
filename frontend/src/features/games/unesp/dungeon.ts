import { completeEvent } from '../state/actions';
import type { SaveData } from '../state/save';
import { DUNGEON_PATH } from './content';
import type { LockedDoor } from './model';

/**
 * The playable path through the Biblioteca dos Conhecimentos Proibidos, as pure rules (no
 * Phaser): when the secret shelf unlocks, the gates that keys open, and the symbols puzzle.
 * Data and lines: DUNGEON_PATH and DUNGEON_PATH_TEXT in content.ts.
 */

/** Chapter VI: the quest id of "Os conhecimentos proibidos" (cartography/chapters.ts). */
const CHAPTER_VI = 'conhecimentos_proibidos';

function chapterVStarted(d: Readonly<SaveData>): boolean {
  const status = d.quests[CHAPTER_VI]?.status;
  return status === 'active' || status === 'completed';
}

/** Chapter VI's first library clue (the strange shelf or the mysterious book). True if new. */
export function noticeLibraryStrangeness(d: SaveData): boolean {
  if (!chapterVStarted(d)) return false;
  return completeEvent(d, DUNGEON_PATH.strangeEvent);
}

/**
 * Opens the passage behind the shelf (and records the chapter event). True if new. Only the
 * restored Enchiridion calls it (unesp/enchiridion.ts `restoreDrawing`).
 */
export function unlockDungeon(d: SaveData): boolean {
  if (d.library.dungeonUnlocked) return false;
  d.library.dungeonUnlocked = true;
  completeEvent(d, DUNGEON_PATH.unlockEvent);
  return true;
}

/** The key a gate needs, if it is a key gate. */
export function keyFor(door: LockedDoor): string | null {
  return door.requires.kind === 'key' ? door.requires.id : null;
}

/** Records a gate as open for good (after a key or a puzzle). True if new. */
export function markDoorOpen(d: SaveData, doorId: string): boolean {
  if (d.dungeon.doorsOpen.includes(doorId)) return false;
  d.dungeon.doorsOpen.push(doorId);
  return true;
}

/**
 * The keys of gates already recorded as open leave the inventory: the gate stays open through
 * `dungeon.doorsOpen` (doorOpen), and the key stays in its lock. True if any key left.
 */
export function dropUsedKeys(d: SaveData, doors: readonly LockedDoor[]): boolean {
  const used = new Set(
    doors
      .filter((door) => d.dungeon.doorsOpen.includes(door.id))
      .map(keyFor)
      .filter((k): k is string => k !== null),
  );
  if (!d.inventory.items.some((i) => used.has(i))) return false;
  d.inventory.items = d.inventory.items.filter((i) => !used.has(i));
  return true;
}

export type SymbolStep = 'lit' | 'wrong' | 'solved';

/**
 * One touch in the symbols puzzle. `sequence` holds the orders touched so far (kept by the
 * scene, never saved: leaving the room just starts over). `order` is the touched pedestal's
 * order; `total` how many pedestals there are. A wrong touch clears everything.
 */
export function touchSymbol(
  sequence: readonly number[],
  order: number,
  total: number,
): { sequence: number[]; step: SymbolStep } {
  if (order !== sequence.length + 1) return { sequence: [], step: 'wrong' };
  const next = [...sequence, order];
  return { sequence: next, step: next.length === total ? 'solved' : 'lit' };
}
