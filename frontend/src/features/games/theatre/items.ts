import { IMPOSTOR_REWARDS } from '../impostor/quest';
import { DUNGEON_PATH_TEXT } from '../unesp/content';
import { ESCAPE, ESCAPE_TEXT, MARKED_BOOKS, SYMBOL_NAMES } from '../unesp/escape';
import { LEAF_SWORD, LEAF_SWORD_TEXT } from '../unesp/leafSword';
import { MEANING, MEANING_TEXT } from '../unesp/meaning';
import { ICON_FRAMES } from './assets';
import { TICKET } from './content';

/**
 * The unique items BMO's "Itens" lists (the save's `inventory.items`), with their icon in
 * sprites/theatre/icons.png: the rewards (Carta, ticket) and the library dungeon's items (the
 * leaf sword, the three marked books, the three keys). Only descriptions: items have no
 * attributes. The dungeon's items leave the save once used (unesp/escape.ts, unesp/dungeon.ts),
 * so only what Luís still carries is listed. Descriptions marked `// (game)` were written by the game.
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

const DUNGEON = 'Masmorra da biblioteca'; // (game)

/** The marked books: numeral on the spine, symbol on the page (unesp/escape.ts). */
const BOOK_ITEMS: ItemEntry[] = MARKED_BOOKS.map((b) => ({
  id: b.id,
  name: b.title,
  category: DUNGEON,
  // (game)
  description: `Um dos três livros marcados. Na lombada, o numeral ${b.spine}; numa página, o símbolo: ${SYMBOL_NAMES[b.symbol].toLowerCase()}.`,
  icon: ICON_FRAMES[b.id] ?? 0,
}));

export const ITEM_CATALOG: readonly ItemEntry[] = [
  { ...IMPOSTOR_REWARDS.item, icon: ICON_FRAMES.carta_desconfianca ?? 9 },
  {
    id: TICKET.id,
    name: TICKET.name,
    category: TICKET.category,
    description: TICKET.description,
    icon: ICON_FRAMES.ingresso_theatre ?? 8,
  },
  {
    id: LEAF_SWORD.itemId,
    name: LEAF_SWORD_TEXT.name,
    category: 'Arma', // (game)
    description: LEAF_SWORD_TEXT.found.join(' '),
    icon: ICON_FRAMES.espadinha_folha ?? 16,
  },
  ...BOOK_ITEMS,
  {
    id: ESCAPE.bronzeKey,
    name: ESCAPE_TEXT.bronzeKeyName,
    category: DUNGEON,
    description: 'Saiu de uma gaveta escondida na sala de enigmas. Abre o cadeado do cofre.', // (game)
    icon: ICON_FRAMES.chave_bronze ?? 13,
  },
  {
    id: 'chave_arquivo',
    name: DUNGEON_PATH_TEXT.keys.chave_arquivo.name,
    category: DUNGEON,
    description: `${DUNGEON_PATH_TEXT.keys.chave_arquivo.found} Abre o portão do arquivo.`, // (game)
    icon: ICON_FRAMES.chave_arquivo ?? 14,
  },
  {
    id: ESCAPE.chamberKey,
    name: DUNGEON_PATH_TEXT.keys.chave_camara.name,
    category: DUNGEON,
    // (game)
    description:
      'Uma chave com uma caveira de chifres, guardada no cofre de ferro. Abre o portão da câmara.',
    icon: ICON_FRAMES.chave_camara ?? 15,
  },
  {
    // O Significado Perdido (unesp/meaning.ts): read again from BMO's "Itens".
    id: MEANING.recordItem,
    name: MEANING_TEXT.item.name,
    category: MEANING_TEXT.item.category,
    description: MEANING_TEXT.item.description,
    icon: ICON_FRAMES.registro_bibliotecario ?? 17,
  },
];

/** The listed items Luís has, in the catalog's order. */
export function knownItems(owned: readonly string[]): ItemEntry[] {
  return ITEM_CATALOG.filter((item) => owned.includes(item.id));
}
