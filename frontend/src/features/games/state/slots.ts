import { SAVE_KEY, type StorageLike } from './save';

/**
 * Save slots: two independent adventures. `main` is the original slot (its backend folder
 * `data/game/slots/main/` and its browser journal key are unchanged), so existing saves are
 * "Aventura 1" without any migration. Each slot has its own save, backups and journal; the
 * settings are shared.
 */
export const SAVE_SLOTS = [
  { id: 'main', label: 'Aventura 1' },
  { id: 'aventura2', label: 'Aventura 2' },
] as const;

export type SlotId = (typeof SAVE_SLOTS)[number]['id'];

export const DEFAULT_SLOT_ID: SlotId = 'main';

/** The slot the game opens with: the last one played (per browser / BMO). */
export const ACTIVE_SLOT_KEY = 'bmo:be-more-affection:active-slot';

export function isSlotId(value: unknown): value is SlotId {
  return SAVE_SLOTS.some((s) => s.id === value);
}

export function slotLabel(slot: string): string {
  return SAVE_SLOTS.find((s) => s.id === slot)?.label ?? slot;
}

/** The browser journal of a slot (the main slot keeps the original key). */
export function journalKey(slot: SlotId): string {
  return slot === DEFAULT_SLOT_ID ? SAVE_KEY : `${SAVE_KEY}:${slot}`;
}

export function readActiveSlot(storage: StorageLike | null): SlotId {
  try {
    const value = storage?.getItem(ACTIVE_SLOT_KEY);
    return isSlotId(value) ? value : DEFAULT_SLOT_ID;
  } catch {
    return DEFAULT_SLOT_ID;
  }
}

export function writeActiveSlot(storage: StorageLike | null, slot: SlotId): void {
  try {
    storage?.setItem(ACTIVE_SLOT_KEY, slot);
  } catch {
    // Storage unavailable: the game opens with the main slot next time.
  }
}
