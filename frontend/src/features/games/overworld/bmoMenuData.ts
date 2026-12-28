/** BMO's menu: pure data (icons, grid navigation), unit-tested; drawn by bmoMenu.ts. */

export const BMO_MENU_COLS = 3;

export const BMO_ICONS = {
  missions: [
    '..OOOOOOOO..',
    '.OwwOYYOwwO.',
    '.OWWOOOOWWO.',
    '.OWWWWWWWWO.',
    '.OWWWGWOOOO.',
    '.OGWGWWWWWO.',
    '.OWGWWWWWWO.',
    '.OWWWWWWWWO.',
    '.OWWWGWOOOO.',
    '.OGWGWWWWWO.',
    '.OWGWWWWWWO.',
    '..OOOOOOOO..',
  ],
  map: [
    '............',
    'OOOOOOOOOOOO',
    'OyyyvyyyvyyO',
    'OyGGvyyyvyyO',
    'OGGGvRyRvBBO',
    'OyGyvyRyvBBO',
    'OyyyvRyRvByO',
    'OyyyvyyyvyyO',
    'OBByvyyGvyyO',
    'OBBBvyGGvGyO',
    'OOOOOOOOOOOO',
    '............',
  ],
  cartography: [
    '............',
    '.YY......PP.',
    '.YYO....OPP.',
    '...O....O...',
    '....O..O....',
    '.....RR.....',
    '.....RR.....',
    '....O..O....',
    '...O....O...',
    '.BBO....OGG.',
    '.BB......GG.',
    '............',
  ],
  memories: [
    '.OOOOOOOOOO.',
    '.OWWWWWWWWO.',
    '.ObbbbbbbbO.',
    '.ObRRbbRRbO.',
    '.ObRRRRRRbO.',
    '.ObRRRRRRbO.',
    '.ObbRRRRbbO.',
    '.ObbbRRbbbO.',
    '.ObbbbbbbbO.',
    '.OWWWWWWWWO.',
    '.OWWWWWWWWO.',
    '.OOOOOOOOOO.',
  ],
  catedex: [
    '.O........O.',
    '.OO......OO.',
    '.OCO....OCO.',
    '.OCCOOOOCCO.',
    'OCCCCCCCCCCO',
    'OCKCCCCCCKCO',
    'OCCCCCCCCCCO',
    'OCCCCPPCCCCO',
    'OCCCCKKCCCCO',
    '.OCCCCCCCCO.',
    '..OOOOOOOO..',
    '............',
  ],
  /** An envelope with a heart (shown only after the ending). */
  sword: [
    '..........OO',
    '.........OGO',
    '........OGgO',
    '.......OGgO.',
    '......OGgO..',
    '.....OGgO...',
    '..O.OGgO....',
    '..OOGgO.....',
    '...OGO......',
    '..OCOOO.....',
    '.OCO..GO....',
    '.OO.........',
  ],
  // The front of a little train: BMO Transit.
  transit: [
    '............',
    '..OOOOOOOO..',
    '.OBBBBBBBBO.',
    '.ObbbOObbbO.',
    '.ObbbOObbbO.',
    '.OBBBBBBBBO.',
    '.OBYBBBBYBO.',
    '.OBBBBBBBBO.',
    '..OOOOOOOO..',
    '...O....O...',
    '..OO....OO..',
    'OOOOOOOOOOOO',
  ],
  // Two speech bubbles: "Conversar" with BMO.
  talk: [
    '............',
    '.OOOOOOO....',
    '.OWWWWWO....',
    '.OWKWKWO....',
    '.OWWWWWO....',
    '.OOWOOOOOOO.',
    '..OO.ObbbbO.',
    '.....ObKbKO.',
    '.....ObbbbO.',
    '.....OOObOO.',
    '.......OO...',
    '............',
  ],
  // A medal on a blue and red ribbon: Luís's titles.
  titles: [
    '.BBR....RBB.',
    '..BBR..RBB..',
    '...BBRRBB...',
    '....BRRB....',
    '....OOOO....',
    '...OYYYYO...',
    '..OYYvYYYO..',
    '..OYvvvYYO..',
    '..OYYvYYYO..',
    '..OYYYYYvO..',
    '...OYYYvO...',
    '....OOOO....',
  ],
  // A ticket with a torn line: BMO's "Itens".
  items: [
    '............',
    '.OOOOOOOOOO.',
    '.OYYYYvYYYO.',
    '.OYRRYvYYYO.',
    '..OYRYvYKYO.',
    '..OYYYvYKYO.',
    '.OYYYYvYYYO.',
    '.OYYYYvYYYO.',
    '.OOOOOOOOOO.',
    '............',
    '............',
    '............',
  ],
  message: [
    '............',
    'OOOOOOOOOOOO',
    'OOWWWWWWWWOO',
    'OWOWWWWWWOWO',
    'OWWOWPPWOWWO',
    'OWWWPRRPWWWO',
    'OWWWPRRPWWWO',
    'OWWOWPPWOWWO',
    'OWOWWWWWWOWO',
    'OOWWWWWWWWOO',
    'OOOOOOOOOOOO',
    '............',
  ],
  // A sun and a crescent moon: "Luz do dia".
  daylight: [
    'Y..Y..Y.....',
    '..OOO.......',
    '.OYyYO......',
    'YOYYYOY.....',
    '.OYYYO......',
    '..OOO...OOO.',
    'Y..Y...OWWOO',
    '......OWWO..',
    '......OWO...',
    '......OWWO..',
    '.......OWWOO',
    '........OOO.',
  ],
} as const;
export type BmoIconId = keyof typeof BMO_ICONS;

/** Grid navigation: rows of COLS, the last one maybe shorter. */
export function moveInGrid(
  index: number,
  button: string,
  count: number,
  cols = BMO_MENU_COLS,
): number {
  if (count === 0) return 0;
  const col = index % cols;
  const row = Math.floor(index / cols);
  const rows = Math.ceil(count / cols);
  if (button === 'left') return index === 0 ? count - 1 : index - 1;
  if (button === 'right') return index === count - 1 ? 0 : index + 1;
  if (button === 'up' || button === 'down') {
    const next = (row + (button === 'down' ? 1 : -1) + rows) % rows;
    return Math.min(next * cols + col, count - 1);
  }
  return index;
}
