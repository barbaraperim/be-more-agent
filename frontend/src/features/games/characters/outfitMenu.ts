import type { AccessoryId, CharacterDefinition, OutfitId } from './types';

/** Rows of the START menu. Pure data, so the menu logic is unit-tested without Phaser. */
export type OutfitMenuItem =
  | { kind: 'outfit'; outfitId: OutfitId; label: string; active: boolean }
  | { kind: 'accessory'; accessoryId: AccessoryId; label: string; active: boolean }
  | { kind: 'close'; label: string; active: false };

export interface OutfitState {
  outfit: OutfitId;
  isAccessoryVisible(id: AccessoryId): boolean;
  /** Outfits Luís has (the save's `unlockedOutfits`); the worn one always shows. Omitted: all. */
  unlocked?: readonly string[];
}

/** Outfits first, then the current outfit's accessories, then "Fechar". */
export function outfitMenuItems(
  character: CharacterDefinition,
  state: OutfitState,
): OutfitMenuItem[] {
  const current = character.outfits.find((o) => o.id === state.outfit);
  return [
    ...character.outfits
      .filter((o) => !o.hidden)
      .filter((o) => !state.unlocked || o.id === state.outfit || state.unlocked.includes(o.id))
      .map((o) => ({
        kind: 'outfit' as const,
        outfitId: o.id,
        label: o.label,
        active: o.id === state.outfit,
      })),
    ...(current?.accessories ?? []).map((a) => ({
      kind: 'accessory' as const,
      accessoryId: a.id,
      label: a.label,
      active: state.isAccessoryVisible(a.id),
    })),
    { kind: 'close', label: 'Fechar', active: false },
  ];
}

/** The row text without the cursor. */
export function menuItemLabel(item: OutfitMenuItem): string {
  switch (item.kind) {
    case 'outfit':
      return `${item.label}${item.active ? ' ♥' : ''}`;
    case 'accessory':
      return `${item.label}: ${item.active ? 'sim' : 'não'}`;
    case 'close':
      return item.label;
  }
}

export function formatMenuItem(item: OutfitMenuItem, selected: boolean): string {
  return `${selected ? '> ' : '  '}${menuItemLabel(item)}`;
}

/** Moves the cursor with wrap-around. */
export function moveCursor(index: number, delta: number, length: number): number {
  return length === 0 ? 0 : (((index + delta) % length) + length) % length;
}
