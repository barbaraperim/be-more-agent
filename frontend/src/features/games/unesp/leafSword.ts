import type Phaser from 'phaser';
import type { SaveData } from '../state/save';

/**
 * The espadinha de folha: a little sword made of leaves, hidden in a corner of the dungeon's
 * labyrinth (off the path, under the bookshelves). Optional: once found it can be equipped in
 * the dungeon (BMO's menu there, or BMO → Itens), Luís carries it, and it is his sword against
 * the Lich. It changes how the sword looks, never the fight's numbers. Beating the Lich puts it
 * back in the bag; from then on BMO → Itens equips or stores it on any map, and Luís carries it
 * everywhere (ExplorationScene `heldSword`), except in the theatre.
 *
 * Saved as an inventory item (`inventory.items`) and, when equipped, `player.equipped.weapon`.
 */
export const LEAF_SWORD = {
  itemId: 'espadinha_folha',
  slot: 'weapon',
  /** Dungeon tile (labirinto, the nook under the bookshelves at its west side). */
  tile: { x: 4, y: 16 },
  /** The interaction id of the sword on the floor. */
  interactionId: 'dungeon_leaf_sword',
  /** BMO menu item id. */
  menuId: 'leaf_sword',
} as const;

export const LEAF_SWORD_TEXT = {
  name: 'Espadinha de folha',
  /** Under its BMO menu icon (short). */
  menuLabel: 'Espadinha',
  found: [
    'Escondida entre as estantes, uma espadinha feita de folhas.',
    'Leve, verde e ainda com cheiro de mato.',
  ],
  prompt: 'Equipar a espadinha de folha?',
  equip: 'Equipar',
  keep: 'Guardar por enquanto',
  equipped: 'Luís equipou a espadinha de folha.',
  stored: 'Luís guardou a espadinha de folha.',
  /** BMO → Itens → the sword (after its card). */
  store: 'Guardar', // (game)
  back: 'Voltar', // (game)
  /** Outside the dungeon before the Lich is defeated. */
  notYet: 'Por enquanto, a espadinha é para a masmorra.', // (game)
  /** Where it cannot be held (the theatre). */
  notHere: 'Aqui não é lugar para a espadinha.', // (game)
} as const;

export function hasLeafSword(d: Readonly<SaveData>): boolean {
  return d.inventory.items.includes(LEAF_SWORD.itemId);
}

export function isLeafSwordEquipped(d: Readonly<SaveData>): boolean {
  return hasLeafSword(d) && d.player.equipped[LEAF_SWORD.slot] === LEAF_SWORD.itemId;
}

/** Picks it up (once). True if new. */
export function takeLeafSword(d: SaveData): boolean {
  if (hasLeafSword(d)) return false;
  d.inventory.items.push(LEAF_SWORD.itemId);
  return true;
}

/** Equips or stores it (only once found). Returns whether it is equipped afterwards. */
export function setLeafSwordEquipped(d: SaveData, on: boolean): boolean {
  if (!hasLeafSword(d)) return false;
  const { [LEAF_SWORD.slot]: current, ...others } = d.player.equipped;
  if (on) d.player.equipped = { ...others, [LEAF_SWORD.slot]: LEAF_SWORD.itemId };
  else if (current === LEAF_SWORD.itemId) d.player.equipped = others;
  return isLeafSwordEquipped(d);
}

// --- pixel art ---------------------------------------------------------------------------------

/** Blade up, leaf guard, wrapped grip, two little leaves at the pommel (7 × 14). */
export const LEAF_SWORD_PIXELS = [
  '...G...',
  '..GgG..',
  '..GgG..',
  '..GgG..',
  '..GgG..',
  '..GgG..',
  '..GgG..',
  '..GgG..',
  '.LGgGL.',
  'LLLGLLL',
  '...b...',
  '...b...',
  '..LbL..',
  '.L...L.',
] as const;

const PIXEL_COLORS: Readonly<Record<string, number>> = {
  G: 0x3f7a2a,
  g: 0x9bd34a,
  L: 0x5f9a2c,
  b: 0x7a5a2a,
};

export const LEAF_SWORD_TEXTURE = 'leaf-sword';

/** Draws the sprite into a texture once per game (kept: it is 7 × 14 pixels). */
export function ensureLeafSwordTexture(scene: Phaser.Scene): string {
  if (scene.textures.exists(LEAF_SWORD_TEXTURE)) return LEAF_SWORD_TEXTURE;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  LEAF_SWORD_PIXELS.forEach((row, y) => {
    [...row].forEach((c, x) => {
      const color = PIXEL_COLORS[c];
      if (color !== undefined) g.fillStyle(color, 1).fillRect(x, y, 1, 1);
    });
  });
  g.generateTexture(LEAF_SWORD_TEXTURE, LEAF_SWORD_PIXELS[0].length, LEAF_SWORD_PIXELS.length);
  g.destroy();
  return LEAF_SWORD_TEXTURE;
}
