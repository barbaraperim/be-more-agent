import { RECIPE_PAGE_PLACEMENTS, type RecipePagePlacement } from '../cooking/pages';
import type { SaveData } from '../state/save';

/**
 * The dungeon's secrets (docs/unesp-library.md): optional puzzles off the way to the throne,
 * each hiding one of the chef's lost recipe pages. None of them is needed for the Lich.
 *
 * - **A estante que range** (labirinto, `estante_movel`): one of its books is a lever. The
 *   hidden inscription in the arquivo proibido says which.
 * - **As placas da lua** (sala de enigmas, `interruptores`): three bronze plates in the floor,
 *   each engraved with a moon; stepped on in the moon's order, a stone opens.
 * - **A estante das disciplinas** (arquivo proibido, `disciplinas`): three fallen books back on
 *   their shelves.
 * - **O baú do tesouro** (after the Lich): no puzzle, the reward of the treasure room.
 *
 * Which page each one gives is in `RECIPE_PAGE_PLACEMENTS` (cooking/pages.ts, `puzzle`). Saved
 * in `dungeon.puzzlesSolved` (the page itself in the restaurant's recipes, as any page). Pure
 * data and rules; the scene draws and asks (LibraryDungeonScene).
 */

export const SECRETS = {
  shelf: 'passagem_do_labirinto',
  plates: 'interruptores',
  disciplines: 'disciplinas',
  inscription: 'inscricao_oculta',
  chest: 'bau_do_tesouro',
} as const;
export type SecretId = (typeof SECRETS)[keyof typeof SECRETS];

/** The moon on each plate, by the plate's `order` in the map (the moon's order in the sky). */
export const MOONS = { 1: 'crescente', 2: 'cheia', 3: 'minguante' } as const;
export type MoonPhase = (typeof MOONS)[keyof typeof MOONS];

export interface ShelfBook {
  id: string;
  label: string;
  /** What happens when it is pulled (the lever has none: it opens the shelf). */
  pulled: string | null;
}

export const SHELF_BOOKS: readonly ShelfBook[] = [
  {
    id: 'atlas',
    label: 'Um atlas pesado',
    pulled: 'Só um atlas. Os mapas são de lugares que não existem.',
  },
  { id: 'sem_nome', label: 'Um livro sem nome na lombada', pulled: null },
  {
    id: 'poemas',
    label: 'Um livro de poemas',
    pulled: 'Só um livro de poemas. Todos os versos param no meio.',
  },
  {
    id: 'dicionario',
    label: 'Um dicionário sem capa',
    pulled: 'Só um dicionário. Alguém arrancou todas as páginas da letra A.',
  },
];

export type DisciplineId = 'psicologia' | 'filosofia' | 'artes';

export const DISCIPLINES: Readonly<Record<DisciplineId, string>> = {
  psicologia: 'Psicologia',
  filosofia: 'Filosofia',
  artes: 'Artes',
};

/** The fallen books, in the order Luís picks them up, and their shelf. */
export const FALLEN_BOOKS: readonly { title: string; shelf: DisciplineId }[] = [
  { title: 'Assim Falou Zaratustra', shelf: 'filosofia' },
  { title: 'A História da Arte', shelf: 'artes' },
  { title: 'A Interpretação dos Sonhos', shelf: 'psicologia' },
];

export const SECRETS_TEXT = {
  shelf: {
    title: 'Estante que range',
    text: [
      'Uma estante que range quando Luís encosta nela.',
      'Alguns livros estão mais para fora que os outros.',
    ],
    pull: 'Puxar um livro',
    leave: 'Sair',
    which: 'Qual livro?',
    lever: [
      'Luís puxa o livro, mas ele não sai: é uma alavanca!',
      'Clique. O fundo da estante desliza para o lado.',
    ],
    done: 'O vão atrás da estante está vazio.',
  },
  plates: {
    title: 'Placa de bronze',
    plate: (moon: MoonPhase) =>
      `Uma placa de bronze no chão, com uma lua ${moon} gravada. Ela afunda quando alguém pisa.`,
    down: 'A placa está afundada.',
    wrong: 'Clac! As três placas voltam para cima.',
    /** BMO, after the first wrong try. */
    hint: 'BMO acha que essas luas têm uma ordem. Como no céu.',
    solved: [
      'As três placas afundam juntas.',
      'Entre elas, uma pedra do chão desliza e abre um vão.',
    ],
    done: 'As três luas continuam afundadas no chão.',
  },
  disciplines: {
    title: 'Estante das disciplinas',
    text: [
      'Três prateleiras com plaquinhas: Psicologia, Filosofia, Artes.',
      'Estão vazias. No chão, três livros caídos.',
    ],
    arrange: 'Arrumar os livros',
    leave: 'Sair',
    where: (title: string) => `Onde vai "${title}"?`,
    wrong:
      'Os livros escorregam das prateleiras e voltam para o chão. Algum estava no lugar errado.',
    solved: [
      'Os três livros ficam firmes nas prateleiras.',
      'Atrás deles, a madeira do fundo se solta.',
    ],
    done: 'Os livros continuam nas prateleiras certas.',
  },
  inscription: {
    closer: 'Olhar mais de perto',
    leave: 'Sair',
    reveal: [
      'BMO acende a tela para iluminar a pedra.',
      'Embaixo da frase, letras quase apagadas:',
      '"Na estante que range, o livro que perdeu o nome guarda o que foi esquecido."',
    ],
  },
  chest: {
    title: 'Baú',
    open: 'O cadeado de caveira está no chão, partido. Sem o Lich, ele não segura mais nada.',
    empty: 'O baú está aberto e vazio.',
  },
} as const;

// --- rules ---------------------------------------------------------------------------------

export function isSecretSolved(d: Readonly<SaveData>, id: SecretId): boolean {
  return d.dungeon.puzzlesSolved.includes(id);
}

/** Records a secret as solved. True if it was new. */
export function solveSecret(d: SaveData, id: SecretId): boolean {
  if (isSecretSolved(d, id)) return false;
  d.dungeon.puzzlesSolved.push(id);
  return true;
}

/** The recipe page a secret hides (cooking/pages.ts). */
export function secretPage(
  id: SecretId,
  placements: readonly RecipePagePlacement[] = RECIPE_PAGE_PLACEMENTS,
): RecipePagePlacement | undefined {
  return placements.find((p) => p.puzzle === id);
}

export function pullBook(id: string): 'lever' | 'plain' | null {
  const book = SHELF_BOOKS.find((b) => b.id === id);
  if (!book) return null;
  return book.pulled === null ? 'lever' : 'plain';
}

/** The shelves Luís chose, one per fallen book (in `FALLEN_BOOKS` order). */
export function shelvesRight(chosen: readonly string[]): boolean {
  return (
    chosen.length === FALLEN_BOOKS.length && FALLEN_BOOKS.every((b, i) => chosen[i] === b.shelf)
  );
}

export function moonOf(order: number): MoonPhase | undefined {
  return (MOONS as Readonly<Record<number, MoonPhase>>)[order];
}

// --- art -----------------------------------------------------------------------------------

/** 8 × 8 moons ('#' drawn), engraved on the plates, as seen from Brazil (crescente lit on the left). */
export const MOON_ART: Readonly<Record<MoonPhase, readonly string[]>> = {
  crescente: [
    '...##...',
    '..##....',
    '.##.....',
    '.##.....',
    '.##.....',
    '.##.....',
    '..##....',
    '...##...',
  ],
  cheia: [
    '..####..',
    '.######.',
    '########',
    '########',
    '########',
    '########',
    '.######.',
    '..####..',
  ],
  minguante: [
    '...##...',
    '....##..',
    '.....##.',
    '.....##.',
    '.....##.',
    '.....##.',
    '....##..',
    '...##...',
  ],
};
