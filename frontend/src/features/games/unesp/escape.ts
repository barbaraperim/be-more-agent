import type { SaveData } from '../state/save';

/**
 * The dungeon's escape room, before the Lich's chamber (docs/unesp-library.md):
 *
 * 1. Three marked books lie in three rooms. Each has a numeral on its spine (I, II, III) and,
 *    on one page, a symbol drawn by hand (an eye, an hourglass, a moon).
 * 2. The table with slots (sala de enigmas) takes them in the order of their numerals; a hidden
 *    drawer then gives the bronze key.
 * 3. The iron safe (arquivo proibido) has a bronze padlock; inside its lid, a riddle orders the
 *    symbols; three rings set to that order open it, and the chamber key is inside.
 *
 * Pure data and rules (no Phaser), saved in the existing fields: books and the bronze key in
 * `inventory.items`, the chamber key also in `dungeon.collected`, the two puzzles in
 * `dungeon.puzzlesSolved`, the unlocked padlock in `dungeon.flags`. Each item leaves the
 * inventory once used (the books stay in their slots, the bronze key in the padlock): what
 * happened is read from the puzzles and the flag, never from the items.
 */

export type EscapeSymbol = 'lua' | 'olho' | 'ampulheta' | 'caveira' | 'vela' | 'livro';

export interface MarkedBook {
  id: string;
  title: string;
  spine: 'I' | 'II' | 'III';
  symbol: EscapeSymbol;
  /** Dungeon tile where it lies (and the room, for the docs and tests). */
  tile: { x: number; y: number };
  room: 'labirinto' | 'enigmas' | 'arquivo_proibido';
  /** Cover colour (drawn book and the page view). */
  color: number;
}

export const MARKED_BOOKS: readonly MarkedBook[] = [
  {
    id: 'livro_verde',
    title: 'Livro de capa verde',
    spine: 'I',
    symbol: 'olho',
    tile: { x: 42, y: 13 },
    room: 'enigmas',
    color: 0x3f8a4a,
  },
  {
    id: 'livro_vermelho',
    title: 'Livro de capa vermelha',
    spine: 'II',
    symbol: 'ampulheta',
    tile: { x: 9, y: 28 },
    room: 'arquivo_proibido',
    color: 0xa23b3b,
  },
  {
    id: 'livro_azul',
    title: 'Livro de capa azul',
    spine: 'III',
    symbol: 'lua',
    tile: { x: 16, y: 12 },
    room: 'labirinto',
    color: 0x3b5aa2,
  },
];

export const ESCAPE = {
  bookInteraction: 'dungeon_marked_book',
  /** The book slots table (Tiled interaction `dungeon_book_slots`). */
  shelfPuzzle: 'estante_livros',
  bronzeKey: 'chave_bronze',
  safe: {
    interactionId: 'dungeon_safe',
    /** Where the chamber key used to lie on the floor. */
    tile: { x: 33, y: 30 },
    puzzle: 'cofre',
    unlockedFlag: 'cofre_destrancado',
    code: ['ampulheta', 'lua', 'olho'] as readonly EscapeSymbol[],
  },
  /** The rings' symbols, in their order on the dial. */
  dial: ['lua', 'olho', 'ampulheta', 'caveira', 'vela', 'livro'] as readonly EscapeSymbol[],
  chamberKey: 'chave_camara',
} as const;

export const SYMBOL_NAMES: Readonly<Record<EscapeSymbol, string>> = {
  lua: 'Lua',
  olho: 'Olho',
  ampulheta: 'Ampulheta',
  caveira: 'Caveira',
  vela: 'Vela',
  livro: 'Livro',
};

export const ESCAPE_TEXT = {
  book: {
    spine: (n: string) => `Na lombada, um número gasto: ${n}.`,
    page: (symbol: string) =>
      `Quase todas as páginas estão em branco. Numa delas, desenhado à mão: ${symbol.toLowerCase()}.`,
    got: (title: string) => `Luís guardou o ${title.toLowerCase()}.`,
    reread: 'Reler os livros marcados',
    /** At the safe, once the books stand in their slots (Luís no longer carries them). */
    recall: 'Lembrar dos livros marcados',
  },
  /** BMO, after the first marked book. */
  bmoFirstBook: ['BMO anotou: um número e um símbolo.', 'BMO acha que isso abre alguma coisa.'],
  slots: {
    title: 'Mesa com encaixes',
    text: 'Três encaixes do tamanho de livros, marcados I, II e III.',
    none: 'Luís ainda não tem nenhum livro para encaixar aqui.',
    missing: (n: number) =>
      `Luís tem ${n} dos três livros. Os encaixes vazios parecem esperar o resto.`,
    place: 'Encaixar os livros',
    leave: 'Sair',
    slot: (n: string) => `Encaixe ${n}`,
    wrong: 'Os livros não se firmam e escorregam de volta. A ordem não é essa.',
    solved: [
      'Clique. Os três livros afundam um pouco nos encaixes.',
      'Uma gaveta escondida se abre debaixo da mesa.',
      'Lá dentro: uma chave de bronze.',
    ],
    done: 'Os três livros continuam firmes nos encaixes.',
  },
  safe: {
    title: 'Cofre de ferro',
    locked: ['Um cofre de ferro, pesado demais para mover.', 'O cadeado é de bronze.'],
    unlock: 'Luís usa a chave de bronze. O cadeado cede, mas a porta tem três anéis de símbolos.',
    riddle: [
      'Por dentro da tampa, uma inscrição:',
      '"Primeiro, o que mede o tempo."',
      '"Depois, o que só aparece à noite."',
      '"Por fim, o que tudo vê."',
    ],
    menu: { turn: 'Girar os anéis', read: 'Ler a inscrição', leave: 'Sair' },
    ring: (n: number) => `${['Primeiro', 'Segundo', 'Terceiro'][n] ?? ''} anel`,
    wrong: 'Clique, clique... nada. Os anéis voltam ao começo.',
    solved: [
      'A porta do cofre se abre com um suspiro de poeira.',
      'Lá dentro, sobre um pano verde: a chave da câmara.',
    ],
    empty: 'O cofre está aberto e vazio.',
  },
  bronzeKeyName: 'Chave de bronze',
} as const;

// --- rules ---------------------------------------------------------------------------------

export function bookById(id: string): MarkedBook | undefined {
  return MARKED_BOOKS.find((b) => b.id === id);
}

export function booksHeld(d: Readonly<SaveData>): MarkedBook[] {
  return MARKED_BOOKS.filter((b) => d.inventory.items.includes(b.id));
}

/** Whether a book left the floor: carried, or already in its slot. */
export function bookTaken(d: Readonly<SaveData>, id: string): boolean {
  return d.inventory.items.includes(id) || isSolved(d, ESCAPE.shelfPuzzle);
}

/** The books Luís has read: the ones he carries, or all three once they are in the slots. */
export function booksRead(d: Readonly<SaveData>): MarkedBook[] {
  return isSolved(d, ESCAPE.shelfPuzzle) ? [...MARKED_BOOKS] : booksHeld(d);
}

/** Picks a marked book up (once). True if new. */
export function takeBook(d: SaveData, id: string): boolean {
  if (!bookById(id) || bookTaken(d, id)) return false;
  d.inventory.items.push(id);
  return true;
}

function drop(d: SaveData, item: string): void {
  d.inventory.items = d.inventory.items.filter((i) => i !== item);
}

/**
 * Drops the escape room's items already used (saves from before they left on use): the books
 * once in their slots, the bronze key once the padlock is open. True if anything left.
 */
export function dropUsedEscapeItems(d: SaveData): boolean {
  const before = d.inventory.items.length;
  if (isSolved(d, ESCAPE.shelfPuzzle)) for (const b of MARKED_BOOKS) drop(d, b.id);
  if (safeState(d) !== 'locked') drop(d, ESCAPE.bronzeKey);
  return d.inventory.items.length !== before;
}

export function isSolved(d: Readonly<SaveData>, puzzle: string): boolean {
  return d.dungeon.puzzlesSolved.includes(puzzle);
}

function solve(d: SaveData, puzzle: string): void {
  if (!d.dungeon.puzzlesSolved.includes(puzzle)) d.dungeon.puzzlesSolved.push(puzzle);
}

function give(d: SaveData, item: string): void {
  if (!d.inventory.items.includes(item)) d.inventory.items.push(item);
}

export type SlotsResult = 'done' | 'none' | 'missing' | 'wrong' | 'solved';

/** Where the slots stand before placing anything. */
export function slotsState(d: Readonly<SaveData>): 'done' | 'none' | 'missing' | 'ready' {
  if (isSolved(d, ESCAPE.shelfPuzzle)) return 'done';
  const held = booksHeld(d).length;
  if (held === 0) return 'none';
  return held < MARKED_BOOKS.length ? 'missing' : 'ready';
}

/** The books in slots I, II, III (by id). Right: the drawer gives the bronze key. */
export function placeBooks(d: SaveData, order: readonly string[]): SlotsResult {
  const state = slotsState(d);
  if (state !== 'ready') return state;
  const right = ['I', 'II', 'III'].every((n, i) => bookById(order[i] ?? '')?.spine === n);
  if (!right) return 'wrong';
  solve(d, ESCAPE.shelfPuzzle);
  // The books stay in their slots.
  for (const b of MARKED_BOOKS) drop(d, b.id);
  give(d, ESCAPE.bronzeKey);
  return 'solved';
}

export type SafeState = 'locked' | 'unlocked' | 'open';

export function safeState(d: Readonly<SaveData>): SafeState {
  if (isSolved(d, ESCAPE.safe.puzzle)) return 'open';
  return d.dungeon.flags.includes(ESCAPE.safe.unlockedFlag) ? 'unlocked' : 'locked';
}

/** The bronze key on the padlock. True if it opened now. */
export function unlockSafe(d: SaveData): boolean {
  if (safeState(d) !== 'locked' || !d.inventory.items.includes(ESCAPE.bronzeKey)) return false;
  d.dungeon.flags.push(ESCAPE.safe.unlockedFlag);
  // The key stays in the padlock.
  drop(d, ESCAPE.bronzeKey);
  return true;
}

/** The three rings. Right: the safe opens and the chamber key is Luís's. */
export function tryCode(
  d: SaveData,
  code: readonly string[],
): 'locked' | 'wrong' | 'solved' | 'open' {
  const state = safeState(d);
  if (state !== 'unlocked') return state;
  const right =
    code.length === ESCAPE.safe.code.length && ESCAPE.safe.code.every((s, i) => code[i] === s);
  if (!right) return 'wrong';
  solve(d, ESCAPE.safe.puzzle);
  give(d, ESCAPE.chamberKey);
  if (!d.dungeon.collected.includes(ESCAPE.chamberKey)) d.dungeon.collected.push(ESCAPE.chamberKey);
  return 'solved';
}

// --- art -----------------------------------------------------------------------------------

/** 8 × 8 symbols ('#' drawn) for the book pages; the pedestals' set has the others. */
export const ESCAPE_SYMBOL_ART: Readonly<Partial<Record<EscapeSymbol, readonly string[]>>> = {
  lua: [
    '...###..',
    '..##....',
    '.##.....',
    '.##.....',
    '.##.....',
    '..##....',
    '...###..',
    '........',
  ],
  ampulheta: [
    '.######.',
    '.#....#.',
    '..#..#..',
    '...##...',
    '..#..#..',
    '.#.##.#.',
    '.######.',
    '........',
  ],
};
