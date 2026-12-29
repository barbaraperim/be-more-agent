import type { TiledMapAsset } from '../core/tiled';
import type { Line } from '../expression/model';

/**
 * UNESP expansion: the "As 40s" classroom block and its mural (overworld), the Biblioteca da
 * UNESP (`unesp_library`) and the hidden Biblioteca dos Conhecimentos Proibidos
 * (`unesp_library_dungeon`). All player-facing text is here, in pt-BR, and configurable.
 *
 * Every person here is fictional. The mural's pixel version is the game's own drawing (a
 * horned skull-sorcerer); the real artwork can be shown next to it from a local photo.
 */

const SPRITES = 'assets/games/sprites/unesp';
const AUDIO = 'assets/games/audio/unesp';

// --- the 40s and the mural (overworld) -----------------------------------------------------

export const MURAL = {
  id: 'unesp_lich_mural',
  title: 'Desenho na parede',
  options: { look: 'Observar desenho', signature: 'Examinar assinatura', leave: 'Sair' },
  /** Shown when Luís approaches (the subtle indicator's line). */
  approach: 'Tem um desenho pintado direto no concreto.',
  look: 'Uma caveira de chifres, um deles quebrado, com olhos vazios e um brilho verde lá no fundo.',
  context: 'Até os guerreiros deixam suas marcas pelo mundo.',
  /** Luís's thought (null: not said). */
  thought: 'Esse desenho me parece familiar...' as string | null,
  signature: '@aragaios',
  signatureIntro: 'Embaixo do desenho, em tinta branca:',
  /** Close-up hint. */
  viewHint: 'A/B: voltar',
  /** Only when the photo is missing (the pixel version stands in). */
  pixelLabel: 'Recriação em pixel art',
  photoLabel: 'O mural de verdade, nas 40s',
  /**
   * The owner's photo of the real artwork (tracked in `public/personal/`), shown when Luís
   * looks at the mural. Missing file: the pixel version.
   */
  photoUrl: 'personal/murals/aragaios-mural.jpg',
} as const;

/**
 * Future supernatural connection with the dungeon (not implemented: every event is off).
 * A future story step switches one on; the overworld only reads these flags.
 */
export const MURAL_EVENTS: Readonly<
  Record<
    'glowingEyes' | 'symbol' | 'hiddenInscription' | 'puzzleClue' | 'changedAfterDungeon',
    boolean
  >
> = {
  glowingEyes: false,
  symbol: false,
  hiddenInscription: false,
  puzzleClue: false,
  changedAfterDungeon: false,
};

export const FORTIES = {
  sign: { title: 'As 40s', text: 'Bloco de salas de aula. A placa diz "40s".' },
  classroom: {
    title: 'Sala de aula',
    text: [
      'Carteiras enfileiradas, um quadro meio apagado e um ventilador de teto que range.',
      'No quadro, alguém escreveu: "Prova adiada!!!". Ninguém apagou.',
    ],
  },
} as const;

/**
 * Vic and Belly, friends of Luís, chatting outside As 40s (the owner's idea; their look from
 * photos the owner shared, only the look: town_cast.py `vic` and `belly`). They face each other
 * and turn to Luís when he talks to them.
 */
export const FORTIES_FRIENDS = [
  {
    id: 'vic',
    name: 'Vic (bleeh)',
    tile: { x: 150, y: 218 },
    facing: 'right',
    line: ['Oi, Luís!'],
  },
  {
    id: 'belly',
    name: 'Belly',
    tile: { x: 151, y: 218 },
    facing: 'left',
    line: ['Oi, Luís! Vai entrar na aula ou vai ficar aqui fora com a gente?'],
  },
] as const;

/**
 * Belly's talks, one per visit, in order, after her greeting (`FORTIES_FRIENDS`), then from the
 * start again. Written from what Belly told the owner about her and Luís (owner-approved
 * wording, 2026-12-29): the ear-pulling, his overthinking, the only non-smoker of the group,
 * the after-class smoke, George's classes, her stories, hugs from afar, "Carlos Alberto".
 * Plain strings are Belly's; Vic chimes in by name.
 */
export const BELLY_TALKS: readonly (readonly Line[])[] = [
  [
    'E aí, primo. Qual foi a de hoje?',
    'Não, pera. Você fez o quê?',
    'Luís. Senta aqui. Vamos conversar.',
  ],
  [
    'Primo, você tá pensando demais de novo.',
    'Já pensou em todas as versões dessa história, né? Inclusive as que não vão acontecer.',
    'Respira. Não é tão grave quanto parece na sua cabeça.',
  ],
  [
    'Intervalo de novo aqui fora, né?',
    'Fumante passiva oficial do grupo. Quero meu crachá.',
    { speaker: 'Vic (bleeh)', text: 'Fumante passiva com orgulho, prima.' },
  ],
  [
    'Foi aula de psicanálise, né? Então já sei: você e a Vic vão debater até a gente ser expulso da calçada.',
    'Eu vou ficar ouvindo. Vez ou outra dou um pitaco.',
  ],
  [
    'Alguém entendeu alguma coisa do que o George falou?',
    'Eu também não.',
    'Ele e o Géllis de novo naquela disputa de ego... Que espetáculo.',
  ],
  [
    'Primo, preciso te contar do meu último rolê em SP.',
    'Ela voltou dos mortos. Depois de quatro anos!',
    'É complicado. Depois eu te explico com calma.',
    'Tá, eu sei. Eu tô adoro falar de mulher.',
  ],
  ['Oi primo, receba meus abraços de longe.', 'A gente se gosta de longe. É uma pira nossa.'],
  ['Chegou o Carlos Alberto que tava me mandando mensagem', 'Não vou mudar. Já é sua identidade.'],
];

/** What Belly says on Luís's `visit`-th talk (0-based): her greeting first, then a talk each. */
export function bellyLines(visit: number): readonly Line[] {
  if (visit <= 0) return FORTIES_FRIENDS[1].line;
  return BELLY_TALKS[(visit - 1) % BELLY_TALKS.length] ?? [];
}

// --- the library ----------------------------------------------------------------------------

export const LIBRARY_MAP_ID = 'unesp_library';
export const LIBRARY_LOCATION_ID = 'unesp_library';
export const LIBRARY_NAME = 'Biblioteca da UNESP';
export const LIBRARY_SUBTITLE = 'Silêncio, por favor';

export const LIBRARY_MAP: TiledMapAsset = {
  key: 'map-unesp-library',
  url: 'assets/games/tilemaps/unesp_library.json',
  tilesets: [
    {
      name: 'unesp-library-tiles',
      key: 'tiles-unesp-library',
      url: 'assets/games/tilesets/unesp-library-tiles.png',
    },
  ],
};

export const LIBRARY_LAYERS = {
  npcs: 'NPCs',
  routes: 'NpcRoutes',
  seats: 'Seats',
  lockedDoors: 'LockedDoors',
  puzzles: 'PuzzleObjects',
  collectibles: 'Collectibles',
  lighting: 'Lighting',
} as const;

export const UNESP_FX_FRAMES = [
  'page',
  'zzz',
  'monitor',
  'stamp',
  'dust',
  'flame0',
  'flame1',
  'flame2',
  'book0',
  'book1',
  'spark',
  'key',
  'scroll',
  'rune',
  'cobweb',
] as const;
export type UnespFxFrame = (typeof UNESP_FX_FRAMES)[number];

export function unespFxFrame(name: UnespFxFrame): number {
  return UNESP_FX_FRAMES.indexOf(name);
}

/** Book covers in covers.png (generated by library_fx.py, same order). */
export const COVER_FRAMES = [
  'tcc',
  'vampiros',
  'sonhos',
  'guerreiros',
  'gatos',
  'imortalidade',
  'catalogo',
  'goethe',
] as const;
export type CoverId = (typeof COVER_FRAMES)[number];

export const UNESP_SHEETS = {
  fx: { key: 'unesp-fx', url: `${SPRITES}/fx.png`, frameWidth: 16, frameHeight: 16 },
  covers: { key: 'unesp-covers', url: `${SPRITES}/covers.png`, frameWidth: 32, frameHeight: 44 },
  gate: { key: 'unesp-gate', url: `${SPRITES}/gate.png`, frameWidth: 16, frameHeight: 16 },
} as const;

export const UNESP_IMAGES = {
  mural: { key: 'unesp-mural', url: `${SPRITES}/mural.png` },
  tome: { key: 'unesp-tome', url: `${SPRITES}/tome.png` },
  /** The sheet in the Enchiridion's back cover: erased, then restored (the mural's figure). */
  tomeSheetErased: { key: 'unesp-tome-sheet-erased', url: `${SPRITES}/tome_sheet_erased.png` },
  tomeSheet: { key: 'unesp-tome-sheet', url: `${SPRITES}/tome_sheet.png` },
} as const;

/** BMO's camera (the mural, "Registrar na Cartografia"): loaded on demand on the overworld. */
export const SHUTTER_SOUND = { key: 'unesp-shutter', url: `${AUDIO}/shutter.wav` } as const;

export const UNESP_LIGHT = { key: 'unesp-light', url: `${SPRITES}/light.png`, size: 96 } as const;

export const LIBRARY_AUDIO = {
  room: { key: 'unesp-library-room', url: `${AUDIO}/library.wav` },
  page: { key: 'unesp-page', url: `${AUDIO}/page.wav` },
  keys: { key: 'unesp-keys', url: `${AUDIO}/keys.wav` },
  stamp: { key: 'unesp-stamp', url: `${AUDIO}/stamp.wav` },
  rumble: { key: 'unesp-rumble', url: `${AUDIO}/rumble.wav` },
  mystery: { key: 'unesp-mystery', url: `${AUDIO}/mystery.wav` },
} as const;

export const LIBRARY_VOLUMES = { room: 0.18 } as const;

/** A cool, slightly greenish institutional wash; fluorescent glows on top. */
export const LIBRARY_TINT = { color: 0x203028, alpha: 0.12 } as const;

export type LightKind =
  | 'fluorescent'
  | 'window'
  | 'monitor'
  | 'lamp'
  | 'bulb'
  | 'eerie'
  | 'green_flame'
  | 'inscription'
  | 'portal'
  | 'candle';

export interface LightStyle {
  color: number;
  radius: number;
  alpha: number;
}

export const LIGHT_KINDS: Readonly<Record<LightKind, LightStyle>> = {
  fluorescent: { color: 0xeef6f0, radius: 40, alpha: 0.16 },
  window: { color: 0xcfe6f2, radius: 34, alpha: 0.2 },
  monitor: { color: 0x7fc0d8, radius: 18, alpha: 0.25 },
  lamp: { color: 0xf2e6b0, radius: 16, alpha: 0.3 },
  bulb: { color: 0xf2c878, radius: 30, alpha: 0.24 },
  eerie: { color: 0x8de08a, radius: 22, alpha: 0.22 },
  green_flame: { color: 0x6fe07a, radius: 46, alpha: 0.42 },
  inscription: { color: 0x8de08a, radius: 30, alpha: 0.3 },
  portal: { color: 0x8de08a, radius: 22, alpha: 0.3 },
  candle: { color: 0xf2c878, radius: 22, alpha: 0.3 },
};

export const LIBRARY_CAST_IDS = [
  'lib_librarian',
  'lib_student_reader',
  'lib_student_sleeper',
  'lib_student_pc',
  'lib_student_walker',
] as const;

export type LibraryRole =
  'librarian' | 'student_reader' | 'student_sleeper' | 'student_pc' | 'student_walker';

export const LIBRARY_ROLES: readonly LibraryRole[] = [
  'librarian',
  'student_reader',
  'student_sleeper',
  'student_pc',
  'student_walker',
];

export const LIBRARY_NAMES: Readonly<Record<LibraryRole, string>> = {
  librarian: 'Bibliotecária',
  student_reader: 'Estudante',
  student_sleeper: 'Estudante',
  student_pc: 'Estudante',
  student_walker: 'Estudante',
};

export const LIBRARIAN_LINES = {
  greeting: 'Silêncio, guerreiro. Aqui até os monstros precisam falar baixo.',
  menu: {
    talk: 'Conversar',
    rules: 'Perguntar sobre as regras',
    archive: 'Perguntar sobre o arquivo',
    leave: 'Sair',
  },
  talk: [
    'Os livros voltam para a estante certa. Os alunos, nem sempre.',
    'Se procurar algo, use o catálogo nos computadores. Ele é velho, mas é honesto.',
    'Psicologia fica à esquerda, Filosofia à direita. Os dois vivem discutindo.',
    'Na estante de psicanálise ninguém devolve no prazo. Dizem que é resistência.',
  ],
  rules:
    'Sem comida, sem barulho e sem dobrar a orelha das páginas. Isso vale para guerreiros também.',
  archive: 'O arquivo? Só papel velho e poeira. E aquela estante que range sozinha. Ignore.',
  /** Chapter VI hints, by step (unesp/enchiridion.ts `librarianHint`). */
  hints: {
    /** Before the strange shelf or book: where to look. */
    look: [
      'Coisas estranhas? Ah... depois que todo mundo vai embora, eu ouço páginas virando lá no arquivo.',
      'E tem uma estante no fundo que nunca fecha direito. Nem chegue perto. Sério.',
    ],
    /** Something strange found, the book not examined yet. */
    examine: [
      'Tem um livro de couro no arquivo que não está no catálogo.',
      'Já olhou ele de perto? Dizem que tem uma folha presa na contracapa.',
    ],
    /** The sheet found (her menu offers "Mostrar a ilustração incompleta" instead). */
    show: 'Encontrou alguma coisa no livro? Pode me mostrar.',
    /** The sheet shown, the mural not recorded: back to where she pointed. */
    mural: [
      'Aquele desenho perto das 40s. Os traços são parecidos com os da folha.',
      'Talvez você conheça o artista.',
    ],
    /** Both records: back to the book. */
    relate: 'Viu o desenho? Então volte ao livro. Leve o que você encontrou.',
    /** Afterwards. */
    after: 'Certas coleções não estão no catálogo. Nem deveriam estar.',
  },
  /** The librarian's menu entry while Chapter VI is on (replaces "Perguntar sobre o arquivo"). */
  askStrange: 'Perguntar sobre coisas estranhas',
  /** Future dialogue (unused until the quest exists). */
  future: {
    missingBooks: 'Tem livros sumindo do acervo. Eles saem do sistema, mas nunca saem pela porta.',
    noises: 'Às vezes, depois que todo mundo vai embora, eu ouço páginas virando lá no arquivo.',
    restricted: 'Certas coleções não estão no catálogo. Nem deveriam estar.',
  },
} as const;

export const STUDENT_LINES: Readonly<Record<Exclude<LibraryRole, 'librarian'>, readonly string[]>> =
  {
    student_reader: [
      'Shh... estou no capítulo 3 de 40. Ou de 400, perdi a conta.',
      'Você sabia que a seção de Artes tem um livro só de cadeiras? Só de cadeiras.',
      'Estou lendo Lacan. Não entendi nada, então acho que estou entendendo.',
    ],
    student_sleeper: [
      'Zzz... cinco minutinhos... Zzz...',
      '(Ele ronca baixinho em cima de um livro de Cálculo.)',
    ],
    student_pc: [
      'O catálogo trava se você pesquisar rápido demais. Ele precisa pensar.',
      'Procurei "como passar em Cálculo" e ele respondeu "nenhum resultado". Sincero.',
    ],
    student_walker: [
      'Alguém viu o livro de História da Arte? Estava aqui ontem.',
      'Às vezes eu acho que as estantes mudam de lugar quando ninguém está olhando.',
      'Vim buscar um livro de Freud e saí com um de culinária. Deve ter sido um ato falho.',
    ],
  };

// --- shelves, books and the catalogue -------------------------------------------------------

export interface BookDefinition {
  id: string;
  title: string;
  /** A short, original description (never a passage from a real book). */
  text: string;
  cover: CoverId;
  section: string;
  /** Future: a clue for a puzzle (null = none yet). */
  clue: string | null;
  /** Shown by the catalogue (false for books that "are not in the system"). */
  catalogued: boolean;
}

export const BOOKS: readonly BookDefinition[] = [
  {
    // Discoveries (docs/discoveries.md, Cadeia E): read here, Goethe's statue in the Villa
    // Borghese has more to say. Original text, never a passage from his books. (game)
    id: 'goethe_italia',
    title: 'Goethe na Itália: um guia ilustrado',
    text: 'Um poeta alemão atravessa os Alpes, chega a Roma e passa meses desenhando ruínas e reclamando do calor. Na última página, alguém anotou a lápis: "hoje ele mora numa estátua na Villa Borghese".',
    cover: 'goethe',
    section: 'artes',
    clue: null,
    catalogued: true,
  },
  {
    id: 'manual_tcc',
    title: 'Manual de Sobrevivência ao TCC',
    text: 'Capítulo 1: aceite. Capítulo 2: a formatação ABNT também é um monstro.',
    cover: 'tcc',
    section: 'computacao',
    clue: null,
    catalogued: true,
  },
  {
    id: 'filosofia_vampiros',
    title: 'Introdução à Filosofia dos Vampiros',
    text: 'Se um vampiro não tem reflexo, ele pode refletir? O autor acha que sim, à noite.',
    cover: 'vampiros',
    section: 'filosofia',
    clue: null,
    catalogued: true,
  },
  {
    // Freud (1900), on the psychoanalysis shelf. Original text, never a passage from the book.
    id: 'interpretacao_sonhos',
    title: 'A Interpretação dos Sonhos, de Sigmund Freud',
    text: 'Um exemplar gasto, cheio de post-its coloridos. Na margem do capítulo sobre sonhos de voar, alguém escreveu a lápis: "sonhei com um BMO. O que isso quer dizer?"',
    cover: 'sonhos',
    section: 'psicologia',
    clue: null,
    catalogued: true,
  },
  {
    id: 'guerreiros_princesas',
    title: 'Tratado sobre Guerreiros e Princesas',
    text: 'Um estudo cheio de notas de rodapé sobre espadas, coroas e quem salva quem.',
    cover: 'guerreiros',
    section: 'historia',
    clue: null,
    catalogued: true,
  },
  {
    id: 'entender_gatos',
    title: 'Como Entender Gatos — Volume I de 97',
    text: 'Conclusão do volume I: ainda faltam 96 volumes.',
    cover: 'gatos',
    section: 'ciencias',
    clue: null,
    catalogued: true,
  },
  {
    // (game) Fiction. Reading it can recall Luís's question about Goethe and wine
    // (expression/content.ts CALLBACKS.goethe_vinho).
    id: 'goethe_roma',
    title: 'Goethe em Roma: um Guia Não Autorizado',
    text: 'Estátuas, ruínas, jardins e muitas opiniões sobre a luz italiana. Nenhuma sobre vinho de tenda.',
    cover: 'imortalidade',
    section: 'literatura',
    clue: null,
    catalogued: true,
  },
  {
    id: 'imortalidade',
    title: 'A Imortalidade e Outros Pequenos Problemas',
    text: 'A primeira página foi arrancada. A última também. O meio está cheio de anotações em verde.',
    cover: 'imortalidade',
    section: 'literatura',
    clue: 'arquivo',
    catalogued: true,
  },
];

export interface ShelfDefinition {
  title: string;
  /** What Luís sees at a glance. */
  look: string;
  /** Books on this shelf (by id) he can pull out and read. */
  books: readonly string[];
  /** A light joke (cycled). */
  jokes: readonly string[];
}

export const SHELVES: Readonly<Record<string, ShelfDefinition>> = {
  psicologia: {
    title: 'Psicologia',
    look: 'Livros sobre a mente, os sonhos e por que ninguém responde no grupo do trabalho. Uma prateleira inteira é de psicanálise: Freud, Lacan, Winnicott, Melanie Klein.',
    books: ['interpretacao_sonhos'],
    jokes: [
      'Um livro chamado "Ansiedade" está com a lombada roída.',
      'Alguém deixou um divã de brinquedo entre os livros de Lacan.',
      'Na ficha de "O Mal-Estar na Civilização", alguém anotou: "devolvo quando melhorar".',
      'Um bilhete dentro de um Freud: "às vezes um charuto é só um charuto".',
    ],
  },
  filosofia: {
    title: 'Filosofia',
    look: 'Grossos, sérios e todos parecem estar olhando de volta.',
    books: ['filosofia_vampiros'],
    jokes: ['Um volume pergunta na capa: "E se a estante não existir?"'],
  },
  artes: {
    title: 'Artes',
    look: 'Livros enormes de pintura, design e um só sobre cadeiras.',
    books: ['goethe_italia'],
    jokes: ['Alguém desenhou um bigode em todos os retratos de um catálogo de museu.'],
  },
  computacao: {
    title: 'Computação',
    look: 'Manuais de linguagens que já mudaram de versão três vezes.',
    books: ['manual_tcc'],
    jokes: ['Um livro de 2009 promete "o futuro da web".'],
  },
  ciencias: {
    title: 'Ciências',
    look: 'Química, física, biologia e uma tabela periódica com café derramado.',
    books: ['entender_gatos'],
    jokes: ['Um post-it diz: "a gravidade é só uma teoria (de cair)".'],
  },
  historia: {
    title: 'História',
    look: 'Impérios, revoluções e um livro inteiro sobre a história da colher.',
    books: ['guerreiros_princesas'],
    jokes: ['As datas de devolução carimbadas na ficha também já são história.'],
  },
  literatura: {
    title: 'Literatura',
    look: 'Romances, poesia e um exemplar muito gasto de um livro que todo mundo diz que leu.',
    books: ['imortalidade', 'goethe_roma'],
    jokes: ['Um poema foi sublinhado com tanta força que furou a página.'],
  },
  devolvidos: {
    title: 'Carrinho de livros',
    look: 'Livros devolvidos esperando alguém colocá-los de volta no lugar.',
    books: [],
    jokes: ['Um deles tem uma passagem de ônibus de 2014 servindo de marcador.'],
  },
};

export const SHELF_MENU = { read: 'Ler um livro', look: 'Olhar a estante', leave: 'Sair' } as const;

export interface CatalogSearch {
  id: string;
  label: string;
  /** Result lines. */
  result: readonly string[];
  /** Future: a dungeon clue unlocked by this search (null = none yet). */
  clue: string | null;
}

export const CATALOG = {
  title: 'Catálogo — Biblioteca da UNESP',
  menu: { browse: 'Consultar catálogo', search: 'Pesquisar livro', leave: 'Sair' },
  boot: 'O computador liga com um zumbido. Uma tela verde e azul pisca: "SISTEMA DE CATÁLOGO".',
  browse: [
    'Acervo: Psicologia, Filosofia, Artes, Computação, Ciências, História, Literatura.',
    'Arquivo restrito: consulta somente com autorização.',
  ],
  /** "Pesquisar livro": a fixed list of searches (no typing on BMO's buttons). */
  searches: [
    {
      id: 'tcc',
      label: 'TCC',
      result: ['1 resultado: "Manual de Sobrevivência ao TCC" — Computação.'],
      clue: null,
    },
    {
      id: 'vampiros',
      label: 'Vampiros',
      result: ['1 resultado: "Introdução à Filosofia dos Vampiros" — Filosofia.'],
      clue: null,
    },
    {
      id: 'gatos',
      label: 'Gatos',
      result: ['97 resultados. Exibindo o volume I. Os outros "estão emprestados".'],
      clue: null,
    },
    {
      id: 'psicanalise',
      label: 'Psicanálise',
      result: [
        '214 resultados. Os mais emprestados: Freud, Lacan e Winnicott.',
        'Aviso do sistema: "ato falho na busca". O computador não explica.',
      ],
      clue: null,
    },
    {
      id: 'livro_sem_nome',
      label: 'Enchiridion',
      result: ['Nenhum resultado.', 'A tela pisca em verde por um instante. Deve ser o monitor.'],
      clue: 'catalogo',
    },
  ] as readonly CatalogSearch[],
} as const;

// --- the rest of the library ---------------------------------------------------------------------

export const STUDY_TABLE = {
  title: 'Mesa de estudos',
  menu: { sit: 'Sentar', read: 'Ler', rest: 'Descansar', talk: 'Conversar', up: 'Levantar' },
  sit: 'Luís se senta. A cadeira faz um barulho que ecoa pela biblioteca inteira.',
  read: [
    'Luís abre um livro qualquer e lê duas páginas. Depois lê as mesmas duas de novo.',
    'Ele aprende uma palavra nova: "palimpsesto". Fica feliz por uns cinco minutos.',
    'Na mesa, alguém esqueceu anotações sobre o inconsciente. Metade está riscada. A outra metade também, só que com mais força.',
  ],
  rest: 'Luís apoia a cabeça nos braços por um momento. O zumbido das lâmpadas é quase uma canção de ninar.',
  nobody: 'Não tem ninguém por perto para conversar.',
  taken: 'Todas as cadeiras dessa mesa estão ocupadas.',
} as const;

export const READING_NOOK = {
  title: 'Cantinho de leitura',
  text: 'Duas poltronas macias e uma mesinha. O lugar mais disputado da biblioteca.',
} as const;

export const RECEPTION = {
  title: 'Informações',
  bell: 'Luís toca a campainha bem de leve.',
} as const;
export const RETURN_COUNTER = {
  title: 'Devolução',
  text: 'Uma caixa para devolver livros. O carimbo de data está pronto para agir.',
  stamp: 'Tum! O carimbo marca a data de hoje numa ficha em branco.',
} as const;
export const RULES = {
  title: 'Regras da biblioteca',
  text: [
    '1. Silêncio. 2. Nada de comida. 3. Devolva os livros no prazo.',
    '4. Não converse com os livros. 5. Se um livro conversar com você, avise a recepção.',
  ],
} as const;
export const NOTICEBOARD = {
  title: 'Mural de avisos',
  text: [
    '"Grupo de estudos de Cálculo: traga café." "Vendo calculadora, quase nunca usada."',
    '"Procura-se: um livro de couro com uma espada na capa. Se encontrar, NÃO abra." Sem assinatura.',
  ],
} as const;
export const LIBRARY_EXTRAS: Readonly<Record<string, { title: string; text: string | string[] }>> =
  {
    library_window: {
      title: 'Janela',
      text: 'Lá fora, as árvores da praça do Setor C balançam em silêncio.',
    },
    library_display_case: {
      title: 'Vitrine',
      text: [
        '"Acervo histórico". Livros antigos atrás do vidro.',
        'Um espaço vazio na vitrine. A etiqueta diz: "em restauração".',
      ],
    },
    library_lockers: {
      title: 'Guarda-volumes',
      text: 'Armários para mochilas. Um deles está com a chave pendurada por fora. Clássico.',
    },
    library_fountain: {
      title: 'Bebedouro',
      text: 'Luís bebe um gole. Gelado como prova surpresa.',
    },
    library_archive_sign: {
      title: 'Arquivo',
      text: 'Arquivo restrito. Fale baixo. Mais baixo ainda.',
    },
    library_archive_boxes: {
      title: 'Caixas de arquivo',
      text: 'Atas, fichas e relatórios antigos. Cheiro de papel guardado.',
    },
    library_archive_files: {
      title: 'Arquivo de aço',
      text: 'Gavetas de fichas catalográficas. Uma delas está sem etiqueta e não abre.',
    },
  };

export const ARCHIVE = {
  shelf: {
    title: 'Estante antiga',
    text: [
      'Livros antigos, cobertos de poeira. Alguns títulos já se apagaram.',
      'Uma lombada parece ter sido puxada há pouco: o pó está remexido.',
    ],
  },
  door: {
    title: 'Porta do depósito',
    text: 'Uma porta gradeada. A placa diz "Depósito". Pela grade, só caixas de papelão e cadeiras empilhadas.',
  },
} as const;

/** The suspicious shelf: the hidden dungeon entrance (locked until a future quest). */
export const SECRET_SHELF = {
  title: 'Estante estranha',
  locked: 'Há algo estranho atrás desta estante...',
  details: 'Ela não encosta direito na parede. Uma luz verde e fraca escapa por baixo.',
  open: 'A estante range e desliza para o lado, revelando degraus de pedra que descem no escuro.',
  enter: { go: 'Descer', stay: 'Ficar' },
} as const;

/** The mysterious book: part of the future unlocking sequence. */
export const MYSTERIOUS_BOOK = {
  id: 'unesp_mysterious_book',
  title: 'Livro misterioso',
  description: 'Este livro não parece constar no catálogo da biblioteca.',
  details: [
    'Couro velho, cantos de metal. Na capa, uma palavra só: ENCHIRIDION. Sem autor.',
    'Uma espada entre uvas, uma pomba e uma caveira, num anel de seis pedras.',
    'Cinco brilham. A pedra verde da direita está apagada.',
  ],
  /** Once restored (the passage open). */
  detailsOpen: [
    'As seis pedras brilham juntas.',
    'Na contracapa, o desenho inteiro. Na primeira página, uma frase escrita à mão.',
  ],
  options: {
    look: 'Examinar',
    open: 'Tentar abrir',
    relation: 'Investigar a relação',
    leave: 'Deixar',
  },
  closed: 'As páginas não se separam. É como se estivessem coladas por dentro.',
  /** Already open. */
  open: 'O livro está aberto. Atrás da estante, a passagem continua lá.',
} as const;

// --- O desenho que antecedeu a descoberta (unesp/enchiridion.ts) -----------------------------

/**
 * The Enchiridion's way to the passage, in Chapter VI: events (save.narrative.completed) and
 * the Cartografia records it leaves (cartography/content.ts NODES).
 */
export const ENCHIRIDION = {
  events: {
    /** The sheet in the back cover was found ("Examinar"). */
    illustration: 'enchiridion_ilustracao',
    /** Shown to the librarian. */
    shown: 'enchiridion_ilustracao_mostrada',
    /** The mural photographed by BMO ("Registrar na Cartografia"). */
    mural: 'mural_registrado',
    /** Luís connected the two records: the drawing is restored, the book opens. */
    relation: 'desenho_antecedeu',
    /** BMO remembered it once in O Significado Perdido. */
    echo: 'desenho_lembrado',
  },
  nodes: {
    illustration: 'enchiridion_ilustracao',
    mural: 'mural_aragaios',
    discovery: 'desenho_antecedeu',
  },
} as const;

export const ENCHIRIDION_TEXT = {
  sheet: {
    title: 'Folha na contracapa',
    found: [
      'Presa na contracapa, uma folha solta.',
      'O desenho de uma criatura com chifres. O rosto foi apagado.',
    ],
    written: 'Embaixo, escrito à mão:',
    /** Written under the drawing. */
    inscription: 'Aquilo que foi apagado destas páginas ainda pode existir fora delas.',
    bmo: [
      'Guerreiro, alguém apagou uma parte do livro.',
      'Mas apagar o desenho de uma coisa é diferente de apagar a coisa, não é?',
    ],
  },
  /** "Tentar abrir" while the book is shut, in Chapter VI. */
  closed: 'As páginas não se separam. É como se alguma coisa estivesse faltando.',
  /** ...once both records exist (BMO points at the new option, gently). */
  closedRelate: 'BMO tem dois registros. Talvez seja melhor olhar para os dois juntos.',
  librarian: {
    option: 'Mostrar a ilustração incompleta',
    reply: [
      'Curioso... Esses traços me lembram um desenho que fizeram perto das 40s.',
      'Talvez você conheça o artista.',
    ],
  },
  mural: {
    luis: 'Mas esse desenho é meu.',
    bmo: ['Seu?!', 'Como você desenhou uma coisa que BMO só descobriu hoje?'],
    luis2: 'É uma longa história.',
    bmo2: 'BMO gosta de histórias longas.',
    option: 'Registrar na Cartografia',
    recorded: [
      'Dois registros em lugares diferentes. A mesma criatura.',
      'Talvez o que esteja faltando no livro esteja aqui.',
    ],
  },
  relation: {
    label: 'Enchiridion',
    question: 'O que liga um registro ao outro?',
    intro: ['Um registro no livro. Outro no muro.', 'Guerreiro, ligue um ao outro.'],
    /** Leaving the sheet without connecting: nothing lost. */
    later: 'Os registros não vão a lugar nenhum. BMO espera.',
  },
  restored: {
    bmo: [
      'O desenho não estava perdido. Só estava em outro lugar.',
      'BMO precisou olhar para fora do livro para compreender o que estava dentro dele.',
    ],
    /** Revealed when the pages open. */
    inscription: 'Nem todo conhecimento está contido em livros.',
  },
  /** O Significado Perdido, stage 3, once. */
  echo: 'Isso lembra aquele desenho nas 40s. BMO não conseguiu compreender o livro olhando só para ele.',
  /** Close-up hint. */
  hint: 'A/B: fechar',
} as const;

/**
 * Memory hooks in the library and the 40s (all `memoryId: null`: the game never invents
 * memories). To add one: add the id to MEMORY_IDS (state/save.ts), the memory to
 * state/memories.ts with its locationId, then set it here.
 */
export const UNESP_MEMORY_HOOKS: Readonly<
  Record<
    'mural' | 'classroom' | 'studyTable' | 'book' | 'photo' | 'object',
    { memoryId: string | null }
  >
> = {
  mural: { memoryId: null },
  classroom: { memoryId: null },
  studyTable: { memoryId: null },
  book: { memoryId: null },
  photo: { memoryId: null },
  object: { memoryId: null },
};

// --- the dungeon ------------------------------------------------------------------------------

export const DUNGEON_MAP_ID = 'unesp_library_dungeon';
export const DUNGEON_LOCATION_ID = 'unesp_library_dungeon';
export const DUNGEON_NAME = 'Biblioteca dos Conhecimentos Proibidos';
export const DUNGEON_SUBTITLE = 'Algo lê você de volta';

export const DUNGEON_MAP: TiledMapAsset = {
  key: 'map-unesp-dungeon',
  url: 'assets/games/tilemaps/unesp_library_dungeon.json',
  tilesets: [
    {
      name: 'unesp-dungeon-tiles',
      key: 'tiles-unesp-dungeon',
      url: 'assets/games/tilesets/unesp-dungeon-tiles.png',
    },
  ],
};

export const DUNGEON_LAYERS = {
  rooms: 'Areas',
  puzzles: 'PuzzleObjects',
  enemies: 'EnemySpawns',
  collectibles: 'Collectibles',
  lockedDoors: 'LockedDoors',
  lighting: 'Lighting',
  ambient: 'Ambient',
} as const;

export const DUNGEON_AUDIO = {
  drone: { key: 'unesp-dungeon-drone', url: `${AUDIO}/dungeon.wav` },
  flame: { key: 'unesp-flame', url: `${AUDIO}/flame.wav` },
  rumble: LIBRARY_AUDIO.rumble,
  mystery: LIBRARY_AUDIO.mystery,
  page: LIBRARY_AUDIO.page,
} as const;

export const DUNGEON_VOLUMES = { drone: 0.3, flame: 0.12 } as const;
/** Dark green-violet wash over the dungeon (static: no shaders). */
export const DUNGEON_TINT = { color: 0x0c1410, alpha: 0.45 } as const;

export const DUNGEON_ROOM_NAMES: Readonly<Record<string, string>> = {
  entrada: 'Câmara de entrada',
  labirinto: 'Labirinto de estantes',
  enigmas: 'Sala de enigmas',
  arquivo_proibido: 'Arquivo proibido',
  camara: 'Câmara do Lich',
  tesouro: 'Sala do tesouro',
  significado: 'Galeria dos significados',
};

export const DUNGEON_TEXT = {
  stairs: {
    title: 'Escada',
    text: 'Os degraus sobem de volta ao arquivo.',
    up: 'Subir',
    stay: 'Ficar',
  },
  inscription: {
    title: 'Inscrição',
    text: 'Letras verdes que brilham na pedra. Luís não consegue ler... ainda.',
  },
  pedestal: { title: 'Pedestal', text: 'Um símbolo apagado. Parece esperar alguma coisa.' },
  bookSlots: {
    title: 'Mesa com encaixes',
    text: 'Cinco encaixes do tamanho de livros. Todos vazios.',
  },
  giantBook: {
    title: 'Livro gigante',
    text: 'Um livro do tamanho de uma porta. As letras são grandes demais para caber numa frase.',
  },
  statue: {
    title: 'Estátua quebrada',
    text: 'Um estudioso de pedra sem cabeça. Ainda segura a caneta.',
  },
  manuscripts: {
    title: 'Manuscritos',
    text: 'Pilhas de manuscritos esquecidos. Nenhum tem final.',
  },
  cookbook: {
    title: 'Livro de receitas antigo',
    text: 'Um livro de receitas muito antigo, escondido entre tratados. Falta uma página.',
  },
  banner: {
    title: 'Estandarte',
    text: 'Um estandarte rasgado com uma caveira de chifres. Igualzinha à do desenho nas 40s.',
  },
  throne: {
    title: 'Trono de livros',
    text: 'Um trono vazio feito de livros. Ninguém está sentado nele. Por enquanto.',
  },
  chest: { title: 'Baú', text: 'Um baú pesado, trancado com um cadeado em forma de caveira.' },
  portal: { title: 'Círculo de runas', text: 'Um círculo de runas apagado no chão.' },
  gate: { title: 'Portão', text: 'Um portão de ferro trancado.' },
} as const;

// --- the playable path (docs/unesp-library.md, "The way to the throne") ----------------------

/**
 * How the dungeon is played to the throne: the unlock in the library, the keys, the symbols
 * puzzle and the clues. Pure data; the rules are in unesp/dungeon.ts.
 *
 * Two ways to the Arquivo proibido (either one is enough): the key hidden in the maze, or the
 * symbols in the puzzle room. Then the chamber key, in the archive, opens the Lich's chamber.
 */
export const DUNGEON_PATH = {
  /** Narrative event recorded when the secret shelf is unlocked (Chapter VI objective). */
  unlockEvent: 'passagem_secreta',
  /**
   * Chapter VI: something strange in the library (the strange shelf or the mysterious book).
   * The rest of the way to the passage is the Enchiridion's (ENCHIRIDION below). Older saves
   * may also hold `mural_ligado`, from before it: nothing reads it any more.
   */
  strangeEvent: 'biblioteca_estranha',
  /** Map collectibles shown in play (the map keeps all of them disabled by default). */
  // The chamber key is no longer on the floor: it is in the safe (unesp/escape.ts).
  collectibles: ['chave_arquivo'],
  /** Symbol drawn on each pedestal (Tiled `variant`); the order is in the map's PuzzleObjects. */
  pedestals: { '1': 'caveira', '2': 'livro', '3': 'olho', '4': 'vela' },
  symbolsPuzzle: 'simbolos',
} as const;
export type SymbolId = (typeof DUNGEON_PATH.pedestals)[keyof typeof DUNGEON_PATH.pedestals];

export const DUNGEON_PATH_TEXT = {
  /** BMO, the first time something strange is found in the library (Chapter VI). */
  strangeFound: [
    'BMO detectou! A leitura estranha vem daqui.',
    'Alguma coisa nesta biblioteca não aparece em índice nenhum.',
  ],
  book: {
    rumble: 'Lá no fundo do arquivo, alguma coisa range.',
  },
  keys: {
    chave_arquivo: {
      name: 'Chave do arquivo',
      found: 'Presa entre dois livros fechados, uma chave de ferro.',
    },
    chave_camara: {
      name: 'Chave da câmara',
      found: 'Dentro de uma caixa de fichas, uma chave com uma caveira de chifres.',
    },
  },
  keyTitle: 'Uma chave',
  got: (name: string) => `Luís pegou: ${name}.`,
  gateOpens: (name: string) => `Luís usa a ${name.toLowerCase()}. O portão range e abre.`,
  gateLocked: 'Um portão de ferro trancado. A fechadura espera uma chave.',
  gateSymbols: 'Um portão de ferro trancado. Sem fechadura: só um círculo com quatro marcas.',
  gateTreasure: 'Um portão de ferro trancado. Do outro lado, um baú.',
  symbols: {
    caveira: 'uma caveira',
    livro: 'um livro aberto',
    olho: 'um olho',
    vela: 'uma vela',
  } satisfies Record<SymbolId, string>,
  pedestal: (symbol: string) => `Um pedestal com o símbolo de ${symbol}.`,
  lit: 'Este símbolo já está brilhando.',
  touch: 'Tocar o símbolo',
  leave: 'Sair',
  touched: 'O símbolo se acende em verde.',
  wrong: 'Os símbolos se apagam todos de uma vez.',
  solved: ['Os quatro símbolos brilham juntos.', 'Em algum lugar desta sala, um portão se abre.'],
  solvedBefore: 'Os quatro símbolos continuam brilhando.',
  /** The inscriptions, per Tiled `variant`. The puzzle room's is the riddle. */
  inscriptions: {
    entrada: ['"Tudo o que é lembrado, um dia é esquecido."'],
    enigmas: [
      'Primeiro, se lê.',
      'Depois, se acende.',
      'Então, tudo termina.',
      'Por fim, só resta observar.',
    ],
    arquivo: ['"Aqui ficam as coisas que ninguém mais procura."'],
  } as Readonly<Record<string, readonly string[]>>,
  /** Foreshadowing (docs/lich.md): what the Lich does to memories. Per object and variant. */
  clues: {
    giantBook_labirinto: [
      'Um livro do tamanho de uma porta.',
      'Parágrafos inteiros foram apagados. Só sobraram as vírgulas.',
    ],
    giantBook_arquivo: [
      'Um álbum de fotografias enorme.',
      'As fotos ainda estão lá. Os rostos sumiram de todas.',
    ],
    manuscripts: [
      'Partituras empilhadas até o teto.',
      'As notas foram raspadas. Só sobrou a pauta, em silêncio.',
    ],
  } as Readonly<Record<string, readonly string[]>>,
} as const;
