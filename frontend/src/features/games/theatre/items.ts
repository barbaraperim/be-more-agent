import { IMPOSTOR_REWARDS } from '../impostor/quest';
import { ICON_FRAMES } from './assets';
import { TICKET } from './content';

/**
 * The unique items BMO's "Itens" lists (the save's `inventory.items`), with their icon in
 * sprites/theatre/icons.png. Items with no entry here (the dungeon's books, ...) have their own
 * screens and are not listed. Only descriptions: items have no attributes.
 */
export interface ItemEntry {
  id: string;
  name: string;
  category?: string;
  description: string;
  icon: number;
}

export const ITEMS_MENU = {
  label: 'Itens', // (game)
  title: 'Itens do Luís', // (game)
  back: 'Voltar',
} as const;

export const ITEM_CATALOG: readonly ItemEntry[] = [
  { ...IMPOSTOR_REWARDS.item, icon: ICON_FRAMES.carta_desconfianca ?? 9 },
  {
    id: TICKET.id,
    name: TICKET.name,
    category: TICKET.category,
    description: TICKET.description,
    icon: ICON_FRAMES.ingresso_theatre ?? 8,
  },
];

/** The listed items Luís has, in the catalog's order. */
export function knownItems(owned: readonly string[]): ItemEntry[] {
  return ITEM_CATALOG.filter((item) => owned.includes(item.id));
}
