import { MILESTONES, STORY, type NodeUnlock } from '../cartography/content';
import { CHAPTER_MILESTONES } from '../cartography/chapters';
import type { MemoryId } from '../state/save';
import type { ScriptChoice } from '../cartography/content';
import { WINE_QUEST } from '../cartography/stories';
import { DUNGEON_PATH } from '../unesp/content';

/**
 * Anomalias Cartográficas (docs/lich.md §7): the Lich's way of reading the world, leaking into
 * BMO's records long before anyone knows there is a Lich. Pure data; the rules are in
 * model.ts, the shared look and sound in fx.ts.
 *
 * What they touch: never the things themselves, only what is BETWEEN them (a relation on a
 * record, a line on the sheet, a note's place in a song, the meaning in a description). And
 * only the presentation: nothing in the save is removed or changed; the only thing saved is
 * that a manifestation was shown (`narrative.completed['anomalia_<id>']`), so it never plays
 * twice.
 *
 * Player-facing text is never called "anomalia" and never names the Lich before the chamber.
 */

/** What happens on screen. */
export type ManifestationKind =
  /** A line of a record card loses its letters for a moment, then comes back. */
  | 'record_line'
  /** A line of the Cartografia loses its middle for a moment (the nodes stay). */
  | 'connection_gap'
  /** A record playing goes silent for a fraction of a second. */
  | 'sound_gap'
  /** A memory's caption is replaced by a reduced description, then restored. */
  | 'description'
  /** An old text, and a second one whose relational words go missing for a moment. */
  | 'reductive_text'
  /** The earlier gaps flicker together: BMO sees a pattern. */
  | 'pattern';

/** Where it can happen (each scene asks with one of these; see model.ts `dueAnomaly`). */
export type AnomalyTrigger =
  /** Prologue: the first phenomenon was just registered. */
  | { kind: 'record_registered' }
  /** The Cartografia opened with nothing else waiting (no hypothesis). */
  | { kind: 'cartography_opened' }
  /** A record has been playing at Babi's record player for a while, nothing else open. */
  | { kind: 'record_playing' }
  /** A photo memory is being looked at (not its first discovery inside a story scene). */
  | { kind: 'memory_viewed'; memory: MemoryId }
  /** An object in the Biblioteca dos Conhecimentos Proibidos. */
  | { kind: 'dungeon_object'; object: string };

/** A memory variant of the description anomaly: the real caption is never changed. */
export interface DescriptionVariant {
  memory: MemoryId;
  /** What the caption becomes for a moment: its elements, without what joins them. */
  reduced: string;
  /** BMO lists the elements (after "BMO consegue identificar os elementos desta imagem."). */
  elements: string;
  /** Only once this event is done (Goethe: never inside the Villa night itself). */
  requiresEvent?: string;
}

export interface AnomalyDefinition {
  /** Stable: saved as `anomalia_<id>`. */
  id: string;
  /** For the docs and the tests (the game's own chapter numbers). */
  chapter: string;
  /** Every one must hold... */
  after: readonly NodeUnlock[];
  /** ...and this must not (the window closes: an old save never gets a stale one). */
  before: NodeUnlock | null;
  /** At least this many of the earlier manifestations were seen (the pattern needs some). */
  needsSeen?: number;
  trigger: AnomalyTrigger['kind'];
  kind: ManifestationKind;
  /** 0..1: how many fragments, how loud, how dark. The chamber is 1. */
  intensity: number;
  /** How long the gap lasts on screen (ms). */
  durationMs: number;
  /**
   * Waits for a quiet moment: not shown within `SPACING_MS` of another one. The library's is
   * not spaced (it is an object Luís chose to read).
   */
  spaced: boolean;
  /** Recalled by BMO in the chamber (`RECALL` key), or none. */
  recall: RecallKey | null;
  /** Always 'once': a manifestation never plays again, on any visit. */
  repeat: 'once';
}

/** BMO's recognition in the chamber names what it saw, in this order, once each. */
export type RecallKey = 'musica' | 'fotografia' | 'registros' | 'livro';

export const RECALL: ReadonlyArray<{ key: RecallKey; line: string }> = [
  { key: 'musica', line: 'A música.' },
  { key: 'fotografia', line: 'A fotografia.' },
  { key: 'registros', line: 'Os registros incompletos.' },
  { key: 'livro', line: 'O livro de pedra.' },
];

/** Two manifestations never come closer than this (unless `spaced` is false). */
export const SPACING_MS = 8 * 60 * 1000;

/** Saved as a narrative event (no schema change). */
export const anomalyEvent = (id: string) => `anomalia_${id}`;
/** BMO reminded Luís of this manifestation (open the Cartografia, or go where it lives). */
export const reminderEvent = (id: string) => `lembrete_anomalia_${id}`;

const ev = (id: string): NodeUnlock => ({ kind: 'event', id });
const ms = (id: string): NodeUnlock => ({ kind: 'milestone', id });

export const ANOMALY_IDS = {
  record: 'registro',
  link: 'ligacao',
  note: 'nota',
  photo: 'descricao',
  recipe: 'receita',
  pattern: 'padrao',
  book: 'livro',
} as const;

/** The game's own event ids the windows use (kept here so the table reads in one place). */
const SHARED_MEAL = 'shared_meal_first';
const DUNGEON_UNLOCKED = DUNGEON_PATH.unlockEvent;
/** ending/ending.ts ENDING_EVENTS.aftermath (a literal here: no import cycle with the ending). */
const LICH_RESOLVED = 'lich_resolvido';

/**
 * One significant manifestation per chapter, at most. Some players will miss some of them:
 * that is part of it. Nothing rewards finding them, nothing counts them.
 */
export const ANOMALIES: readonly AnomalyDefinition[] = [
  {
    id: ANOMALY_IDS.record,
    chapter: 'Prólogo',
    after: [ev(STORY.activated)],
    before: ms(MILESTONES.prologue),
    trigger: 'record_registered',
    kind: 'record_line',
    intensity: 0.2,
    durationMs: 900,
    spaced: false,
    recall: 'registros',
    repeat: 'once',
  },
  {
    // The bible's "Chapter I" (the first days with Babi): the game's Chapter I closes on
    // arriving at Golden Park, so the window runs through Chapter II.
    id: ANOMALY_IDS.link,
    chapter: 'Capítulo I–II',
    after: [ev(STORY.babiVisited)],
    before: ms(CHAPTER_MILESTONES.ch3),
    trigger: 'cartography_opened',
    kind: 'connection_gap',
    intensity: 0.3,
    durationMs: 1100,
    spaced: true,
    recall: 'registros',
    repeat: 'once',
  },
  {
    id: ANOMALY_IDS.note,
    chapter: 'Capítulo II',
    after: [ev(STORY.babiVisited)],
    before: ms(CHAPTER_MILESTONES.date),
    trigger: 'record_playing',
    kind: 'sound_gap',
    intensity: 0.3,
    durationMs: 420,
    spaced: true,
    recall: 'musica',
    repeat: 'once',
  },
  {
    id: ANOMALY_IDS.photo,
    chapter: 'Capítulo III',
    after: [ms(CHAPTER_MILESTONES.ch2)],
    before: ms(CHAPTER_MILESTONES.impostor),
    trigger: 'memory_viewed',
    kind: 'description',
    intensity: 0.4,
    durationMs: 2200,
    spaced: true,
    recall: 'fotografia',
    repeat: 'once',
  },
  {
    id: ANOMALY_IDS.recipe,
    chapter: 'Capítulo IV',
    after: [ms(CHAPTER_MILESTONES.ch3), ev(SHARED_MEAL)],
    before: ev(DUNGEON_UNLOCKED),
    trigger: 'cartography_opened',
    kind: 'connection_gap',
    intensity: 0.45,
    durationMs: 1500,
    spaced: true,
    recall: 'registros',
    repeat: 'once',
  },
  {
    id: ANOMALY_IDS.pattern,
    chapter: 'Capítulo V',
    after: [ms(CHAPTER_MILESTONES.impostor)],
    before: ev(DUNGEON_UNLOCKED),
    needsSeen: 2,
    trigger: 'cartography_opened',
    kind: 'pattern',
    intensity: 0.55,
    durationMs: 1800,
    spaced: true,
    recall: null,
    repeat: 'once',
  },
  {
    id: ANOMALY_IDS.book,
    chapter: 'Capítulo VI',
    after: [ms(CHAPTER_MILESTONES.impostor)],
    before: ev(LICH_RESOLVED),
    trigger: 'dungeon_object',
    kind: 'reductive_text',
    intensity: 0.7,
    durationMs: 2000,
    spaced: false,
    recall: 'livro',
    repeat: 'once',
  },
];

// --- what each one affects --------------------------------------------------------------

/**
 * The line the Chapter I–II gap interrupts: the first of these that is on the sheet (a line
 * just found with Babi). Node ids from cartography/content.ts.
 */
export const LINK_TARGETS: readonly (readonly [string, string])[] = [
  ['babi', 'luis'],
  ['babi', 'golden_park'],
  ['sirius', 'babi'],
  ['um_disco', 'golden_park'],
  ['luis', 'up_club'],
];

/** Chapter IV: the meal and what was shared around it, never the recipe itself. */
export const RECIPE_TARGETS: readonly (readonly [string, string])[] = [
  ['carbonara', 'jantar'],
  ['jantar', 'babi'],
  ['jantar', 'luis'],
];

/** Chapter III: the photo memories of Rome (the real captions are in state/memories.ts). */
export const DESCRIPTION_VARIANTS: readonly DescriptionVariant[] = [
  {
    memory: 'villa_borghese_map',
    reduced: 'Uma placa. Caminhos, nomes e cores.',
    elements: 'Caminhos. Nomes. Uma mancha verde.',
  },
  {
    memory: 'goethe_monument',
    reduced: 'Duas pessoas, árvores e uma estátua.',
    elements: 'Pessoas. Árvores. Uma estátua.',
    requiresEvent: WINE_QUEST.events.goethe,
  },
];

/** Chapter VI: the headless scholar in the Arquivo proibido holds a book of stone. */
export const BOOK_OBJECT = 'dungeon_statue';

/**
 * Luís has looked at the statue (read its book or not). BMO's reminder about it ("a estátua
 * quebrada… segurava alguma coisa") only makes sense after that: the archive is behind a gate,
 * so opening the dungeon is not enough.
 */
export const STATUE_SEEN_EVENT = 'estatua_vista';

// --- the lines ----------------------------------------------------------------------------

export const ANOMALY_TEXT = {
  /**
   * A Cartografia manifestation is waiting and Luís has not opened it: BMO asks him to, once
   * per manifestation, without saying what it is.
   */
  reminder: [
    'BMO teve a impressão de que alguma coisa mudou na Cartografia.',
    'Aperta o triângulo ▲ e dá uma olhada quando puder?',
  ],
  /**
   * The other manifestations, kept simple: BMO points at the place, never at what will happen
   * there. Once each, like the Cartografia's (the prologue's record is on the story's path).
   */
  reminderElsewhere: {
    record_playing: [
      'BMO está com vontade de ouvir música.',
      'Que tal tocar um disco na casa da Princesa Babi?',
    ],
    memory_viewed: [
      'BMO estava pensando em Roma.',
      'Que tal rever as fotos da viagem em Memórias?',
    ],
    dungeon_object: [
      'BMO ficou pensando na estátua quebrada do Arquivo proibido.',
      'Ela segurava alguma coisa, não segurava?',
    ],
  } as Readonly<Partial<Record<AnomalyTrigger['kind'], readonly string[]>>>,
  /** Prologue: BMO's record of the first phenomenon (the last line goes missing). */
  record: {
    title: 'REGISTRO: FENÔMENO 001',
    lines: (cat: string) => [
      `Entidade: gato (${cat})`,
      'Local: apartamento',
      'Comportamento: aproximação',
      'Relação: companhia',
    ],
    fallbackCat: 'não identificado',
    first: ['Registro concluído.', '...'],
    again: ['Registro concluído novamente.', 'BMO está sendo particularmente eficiente hoje.'],
  },
  link: [
    'BMO encontrou dois elementos.',
    'BMO também encontrou alguma coisa entre eles.',
    '...',
    'Estranho.',
    'A segunda informação não foi salva corretamente.',
    'Talvez BMO precise atualizar seus drivers.',
  ],
  note: {
    lines: [
      'BMO detectou uma irregularidade na música.',
      'Analisando arquivo...',
      'Arquivo completo.',
      'Todas as informações estão presentes.',
      'Então por que parece que alguma coisa está faltando?',
    ],
    after: ['Talvez BMO precise limpar os ouvidos.', 'BMO não possui ouvidos.'],
  },
  photo: {
    first: 'BMO consegue identificar os elementos desta imagem.',
    after: [
      'Mas a descrição parece incompleta.',
      'BMO não sabe exatamente o que deixou de registrar.',
    ],
    choices: [
      {
        id: 'nao_so_foto',
        label: 'Talvez não seja só uma fotografia.',
        reply: ['BMO vai deixar um espaço em branco na descrição.', 'Para a parte que não é foto.'],
      },
      {
        id: 'analisando_demais',
        label: 'Você está analisando demais.',
        reply: ['BMO analisa na velocidade normal.', 'Talvez a velocidade normal seja demais.'],
      },
      {
        id: 'arvores',
        label: 'As árvores são a parte mais importante, obviamente.',
        reply: ['BMO adicionou: árvores, muito importantes.', 'Obviamente.'],
      },
      {
        id: 'nao_registravel',
        label: 'Talvez algumas coisas não possam ser registradas.',
        reply: [
          'BMO não gostou dessa hipótese.',
          'Mas BMO também não consegue provar que ela está errada.',
        ],
      },
    ] satisfies ScriptChoice[],
  },
  recipe: [
    'BMO registrou todos os ingredientes.',
    'BMO registrou todas as etapas do preparo.',
    'BMO registrou a temperatura e o tempo de preparação.',
    'Curioso.',
    'Nenhuma dessas informações explica por que o jantar apareceu em outra categoria.',
    'Talvez a receita não contenha tudo o que aconteceu.',
  ],
  pattern: {
    lines: [
      'BMO comparou os registros inconsistentes.',
      'Nenhum objeto desapareceu.',
      'Nenhum lugar deixou de existir.',
      'Nenhuma informação física foi perdida.',
      'Mas alguma coisa continua desaparecendo.',
      'BMO suspeita que estava procurando o problema no lugar errado.',
    ],
    question: 'Guerreiro, o que você acha que está acontecendo?',
    choices: [
      {
        id: 'apagando',
        label: 'Talvez alguém esteja apagando as conexões.',
        reply: ['Uma interferência externa.', 'Hipótese registrada.'],
      },
      {
        id: 'categorias',
        label: 'Talvez suas categorias estejam erradas.',
        reply: ['BMO admite essa possibilidade.', 'Com algum desconforto técnico.'],
      },
      {
        id: 'atualizacao',
        label: 'Talvez você precise de uma atualização.',
        reply: ['BMO verificou.', 'BMO já é a versão mais recente de BMO.'],
      },
      {
        id: 'sem_dados',
        label: 'Ainda não temos informações suficientes.',
        reply: [
          'Concordo.',
          'BMO não gostaria de transformar uma hipótese em uma certeza prematura.',
        ],
      },
    ] satisfies ScriptChoice[],
  },
  book: {
    /** After the statue's own description, the first time. */
    notice: 'Na outra mão, um livro de pedra, aberto. Ninguém assinou.',
    read: 'Ler o livro de pedra',
    leave: 'Sair',
    title: 'Livro de pedra',
    page: [
      'Uma música é uma sucessão de vibrações.',
      'Uma imagem é uma distribuição de formas e cores.',
      'Uma lembrança é uma alteração na matéria.',
      'Um encontro é a proximidade temporária de dois corpos.',
      'Retire de cada coisa aquilo que lhe foi atribuído',
      'e encontrará o que ela realmente é.',
      'O restante é invenção.',
    ],
    bmo: [
      'BMO reconhece este método de análise.',
      'Separar os elementos.',
      'Identificar suas propriedades.',
      'Eliminar informações consideradas desnecessárias.',
      '...',
      'BMO utilizava um método parecido.',
    ],
    bmoAfter: [
      'Mas algumas informações importantes desapareceriam se BMO aplicasse essas instruções aos registros atuais.',
      'BMO não sabe se isso significa que o livro está errado.',
      'Ou que BMO estava errado antes.',
    ],
    pedestalTitle: 'Na base da estátua',
    /** Two lines each (the card is narrow); the relational words go missing. */
    pedestal: ['O significado de uma coisa também depende', 'daquilo com que ela se relaciona.'],
    pedestalReduced: ['O significado de uma coisa depende', 'daquilo que ela é.'],
    bmoPedestal: [
      '...',
      'BMO leu duas frases diferentes no mesmo lugar.',
      'BMO vai registrar as duas.',
    ],
    /** Only when O Significado Perdido was solved (unesp/meaning.ts): no new test, a remark. */
    meaningContradiction: [
      'O livro afirma que basta conhecer as partes.',
      'Mas as partes não foram suficientes para resolver aquele enigma.',
      'BMO encontrou uma contradição.',
    ],
    /** Reading it again later: the page, quietly. */
    reread: ['BMO já leu este livro.', 'BMO continua não concordando com a última linha.'],
  },
} as const;

/**
 * The chamber (lich/: Phase II and III). The Lich stays short and sure of himself; BMO names
 * what it saw before, only what this save really showed.
 */
export const CHAMBER_TEXT = {
  /** Phase II, after his "Tudo vira poeira.". */
  lichReduces: [
    'Uma fotografia é apenas uma imagem.',
    'Uma música é apenas som.',
    'Um lugar é apenas matéria organizada.',
    'Nada existe entre essas coisas.',
  ],
  bmoRecognizes: ['...', 'BMO reconhece essa interferência.'],
  bmoRealizes: ['Nenhuma dessas coisas estava realmente desaparecendo.', 'Eram as conexões.'],
  /** A save that never showed a manifestation (or a very old one): no list to recall. */
  bmoRealizesFresh: [
    '...',
    'Nada está desaparecendo de verdade.',
    'São as conexões entre as coisas.',
  ],
  /** Phase II's end, after the memories came back. */
  lichInvented: ['Conexões inventadas.', 'Retire-as e encontrará a verdade.'],
  bmoUsedTo: ['BMO também pensava assim.'],
  lichThenYou: ['Então você compreende.'],
  bmoLess: [
    'BMO compreendia menos.',
    'BMO encontrou novas informações.',
    'BMO modificou sua hipótese.',
  ],
  lichTruth: ['A verdade não se modifica.'],
  bmoProblem: ['Talvez esse seja o problema.'],
} as const;
