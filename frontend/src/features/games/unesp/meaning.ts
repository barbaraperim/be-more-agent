import { completeEvent } from '../state/actions';
import type { SaveData } from '../state/save';

/**
 * **O Significado Perdido** (docs/unesp-library.md): a riddle of interpretation in the
 * Galeria dos significados, a narrow gallery off the arquivo proibido. A stone seal blocks its
 * passage north; beside it, a pedestal holds a book whose last page is blank.
 *
 * Three short stages, in order, each one a set of short texts, an inscription (the question)
 * and four interpretations. One interpretation is the best supported by the texts; the others
 * get a reply from BMO pointing at what in the texts they fail to explain. No timer, no
 * penalty, nothing lost: after two wrong tries an optional hint is offered.
 *
 * 1. **Casa** — three stories (shelf "casa"): a place's meaning depends on its relations.
 * 2. **A promessa** — three stories (shelf "promessa"): the same words do different things.
 * 3. **O objeto impossível** — three objects and three loose records: Luís links each object
 *    to its record (the Cartografia's nodes and lines), then BMO asks what changed.
 *
 * Solving all three opens the passage (a way back to the crossing), lights the book's last
 * page (the old librarian's record, kept in BMO → Itens), gives the title Intérprete dos
 * Conhecimentos Proibidos (titles/rules.ts) and an entry in the Projeto Cartografia.
 *
 * Saved only in fields that already exist (no migration): each stage in
 * `dungeon.puzzlesSolved`, the links of stage 3 and the last page in `dungeon.flags`, the
 * record in `inventory.items`, the Cartografia event in `narrative.completed`. Wrong tries and
 * links not yet complete live in the scene, per visit. Pure data and rules (no Phaser); the
 * scene draws and asks (LibraryDungeonScene), the views are in meaningView.ts.
 */

export type StageId = 'casa' | 'promessa' | 'objetos';
export type AlternativeId = 'a' | 'b' | 'c' | 'd';

export interface Evidence {
  id: string;
  title: string;
  text: string;
}

export interface Alternative {
  id: AlternativeId;
  text: string;
  /** BMO's reply: for a wrong one, what in the texts it does not explain. */
  reaction: readonly string[];
}

export interface MeaningStage {
  id: StageId;
  /** Saved in `dungeon.puzzlesSolved` once the best supported reading is chosen. */
  puzzleId: string;
  title: string;
  /** The texts to read (stories, or the objects' records). */
  evidence: readonly Evidence[];
  /** The inscription: the question. */
  question: readonly string[];
  alternatives: readonly Alternative[];
  answer: AlternativeId;
  /** Optional, offered after `MEANING.hintAfter` wrong tries. Never the answer. */
  hint: readonly string[];
  /** What happens in the room when it is solved (a rune, the book). */
  effect: readonly string[];
}

export type ObjectId = 'chave' | 'fotografia' | 'disco';

export interface MeaningObject {
  id: ObjectId;
  name: string;
  /** "Descrição física". */
  physical: string;
}

export interface MeaningRecord {
  id: string;
  label: string;
  text: string;
  /** The object it belongs to. */
  object: ObjectId;
  /** BMO, when it is linked to another object: what in the record does not fit. */
  mismatch: readonly string[];
}

export const MEANING = {
  roomId: 'significado',
  doorId: 'gate_significado',
  /** `dungeon.puzzlesSolved`: the whole riddle (the door's requirement in the map). */
  puzzleId: 'significado_perdido',
  /** `dungeon.flags`: the three objects were linked to their records (stage 3's question). */
  linksFlag: 'significado_ligacoes',
  /** `dungeon.flags`: the pedestal was examined once (BMO's first lines). */
  seenFlag: 'significado_visto',
  /** `dungeon.flags`: the last page was read. */
  lastPageFlag: 'significado_ultima_pagina',
  /** `inventory.items`: the old librarian's record (BMO → Itens). */
  recordItem: 'registro_bibliotecario',
  /** `narrative.completed`: unlocks the Cartografia node (cartography/content.ts). */
  event: 'significado_perdido',
  /** BMO's observation for the Cartografia ("Hipóteses de BMO"). */
  observation: 'obs_significado',
  /** Wrong tries in a stage (this visit) before the hint is offered. */
  hintAfter: 2,
  /** Tiled interactions (interior_dungeon.py). */
  interactions: {
    pedestal: 'meaning_pedestal',
    shelf: 'meaning_shelf',
    object: 'meaning_object',
    records: 'meaning_records',
  },
} as const;

export const MEANING_OBJECTS: readonly MeaningObject[] = [
  {
    id: 'chave',
    name: 'Chave',
    physical: 'Pequeno objeto metálico utilizado para operar uma fechadura.',
  },
  {
    id: 'fotografia',
    name: 'Fotografia',
    physical: 'Imagem estática produzida pela exposição ou registro de luz.',
  },
  {
    id: 'disco',
    name: 'Disco',
    physical: 'Objeto utilizado para armazenar e reproduzir informações sonoras.',
  },
];

/** In this order on the screen (not the objects' order: the rows are not the answer). */
export const MEANING_RECORDS: readonly MeaningRecord[] = [
  {
    id: 'registro_musica',
    label: 'Registro I',
    text: 'Ele conhecia aquela música havia anos. Mas, depois daquela noite, nunca mais conseguiu escutá-la da mesma maneira.',
    object: 'disco',
    mismatch: ['Esse registro fala de uma música.', 'BMO tentou tocar esse objeto. Não saiu som.'],
  },
  {
    id: 'registro_porta',
    label: 'Registro II',
    text: 'Mesmo depois de a porta deixar de existir, o homem continuou carregando a chave.',
    object: 'chave',
    mismatch: [
      'Esse registro fala de uma porta.',
      'BMO não encontrou fechadura nenhuma nesse objeto.',
    ],
  },
  {
    id: 'registro_foto',
    label: 'Registro III',
    text: 'A fotografia não mostrava nada de extraordinário. Ainda assim, a mulher a levava consigo para todos os lugares.',
    object: 'fotografia',
    mismatch: [
      'Esse registro fala de uma imagem que alguém carrega.',
      'BMO olhou bem de perto. Esse objeto não mostra imagem nenhuma.',
    ],
  },
];

export const MEANING_STAGES: readonly MeaningStage[] = [
  {
    id: 'casa',
    puzzleId: 'significado_casa',
    title: 'Casa',
    evidence: [
      {
        id: 'viajante',
        title: 'Livro I: O viajante',
        text: 'Depois de muitos anos longe, o viajante retornou à sua casa. As paredes estavam exatamente como ele lembrava, mas ninguém o esperava.',
      },
      {
        id: 'cidade_destruida',
        title: 'Livro II: A cidade destruída',
        text: 'A mulher perdeu sua casa durante a guerra. Anos depois, cercada de amigos em uma cidade desconhecida, disse que finalmente estava em casa.',
      },
      {
        id: 'ultimo_habitante',
        title: 'Livro III: O último habitante',
        text: 'O homem possuía um palácio com centenas de quartos. Ainda assim, todas as noites, sentia que não tinha para onde voltar.',
      },
    ],
    question: ['O que os três relatos revelam sobre o significado da palavra casa?'],
    alternatives: [
      {
        id: 'a',
        text: 'Uma casa é definida pelas suas características físicas.',
        reaction: [
          'Mas o palácio também possui paredes.',
          'BMO acha que precisamos investigar um pouco mais.',
        ],
      },
      {
        id: 'b',
        text: 'Uma casa é sempre o lugar onde uma pessoa nasceu.',
        reaction: [
          'A mulher encontrou uma casa em uma cidade desconhecida.',
          'Isso parece contradizer nossa hipótese.',
        ],
      },
      {
        id: 'c',
        text: 'O significado de casa depende das relações e experiências que a constituem.',
        reaction: [
          'BMO compreende!',
          'As paredes podem continuar iguais enquanto aquilo que elas significam muda.',
          'BMO precisa revisar seus registros de imóveis.',
        ],
      },
      {
        id: 'd',
        text: 'A palavra casa não possui significado algum.',
        reaction: [
          'Se a palavra não significa nada, por que os três relatos parecem tão diferentes?',
        ],
      },
    ],
    answer: 'c',
    hint: [
      'Talvez seja interessante comparar o que permaneceu igual com aquilo que mudou.',
      'O viajante tinha as paredes. A mulher tinha os amigos. Qual dos dois estava em casa?',
    ],
    effect: [
      'Uma runa no chão se acende em verde.',
      'No livro do pedestal, surge uma linha de tinta.',
    ],
  },
  {
    id: 'promessa',
    puzzleId: 'significado_promessa',
    title: 'A promessa',
    evidence: [
      {
        id: 'despedida',
        title: 'Livro I: A despedida',
        text: 'Antes de partir, o viajante disse: eu voltarei. A criança sorriu e começou a contar os dias.',
      },
      {
        id: 'ameaca',
        title: 'Livro II: A ameaça',
        text: 'Derrotado pelo guerreiro, o monstro desapareceu entre as árvores. Antes de sumir, disse: eu voltarei. Os habitantes fecharam suas portas.',
      },
      {
        id: 'ritual',
        title: 'Livro III: O ritual',
        text: 'Todas as manhãs, diante de uma pequena estátua, a sacerdotisa dizia: eu voltarei. Era parte de uma cerimônia repetida havia gerações.',
      },
    ],
    question: ['As palavras são idênticas. Por que seus efeitos são diferentes?'],
    alternatives: [
      {
        id: 'a',
        text: 'Porque cada personagem pronunciou as palavras em um idioma diferente.',
        reaction: ['BMO comparou as frases.', 'São exatamente iguais.'],
      },
      {
        id: 'b',
        text: 'Porque o contexto e as relações entre os personagens modificam a função das palavras.',
        reaction: [
          'As palavras são iguais.',
          'Mas aquilo que elas fazem é diferente.',
          'Isso complica consideravelmente o projeto de um dicionário universal.',
        ],
      },
      {
        id: 'c',
        text: 'Porque as palavras possuem sempre uma intenção ameaçadora.',
        reaction: ['A criança pareceu bastante feliz.', 'Talvez não tenha recebido uma ameaça.'],
      },
      {
        id: 'd',
        text: 'Porque somente a primeira personagem compreendeu o significado da frase.',
        reaction: [
          'Os habitantes também compreenderam alguma coisa.',
          'Eles fecharam todas as portas.',
        ],
      },
    ],
    answer: 'b',
    hint: [
      'Talvez seja interessante comparar o que permaneceu igual com aquilo que mudou.',
      'A frase foi a mesma nas três vezes. Quem falava e quem ouvia, não.',
    ],
    effect: ['A segunda runa se acende.', 'A linha de tinta no livro ganha uma irmã.'],
  },
  {
    id: 'objetos',
    puzzleId: 'significado_objetos',
    title: 'O objeto impossível',
    evidence: MEANING_RECORDS.map((r) => ({ id: r.id, title: r.label, text: r.text })),
    question: [
      'BMO analisou todos os objetos.',
      'A chave continua sendo feita de metal.',
      'A fotografia continua sendo uma imagem.',
      'E o disco continua reproduzindo a mesma música.',
      'Então o que mudou?',
    ],
    alternatives: [
      {
        id: 'a',
        text: 'As propriedades físicas dos objetos.',
        reaction: [
          'BMO mediu de novo. A chave pesa o mesmo. A fotografia tem o mesmo tamanho.',
          'As propriedades não mudaram. Alguma outra coisa mudou.',
        ],
      },
      {
        id: 'b',
        text: 'A capacidade dos objetos de armazenar informações.',
        reaction: [
          'O disco continua guardando a mesma música.',
          'Mas o homem não consegue mais escutá-la da mesma maneira.',
          'O problema não parece ser de memória do disco.',
        ],
      },
      {
        id: 'c',
        text: 'Nada mudou, pois os objetos continuam fisicamente iguais.',
        reaction: [
          'Então por que o homem continua carregando a chave de uma porta que não existe?',
          'Alguma coisa mudou. BMO só não sabe onde ela está.',
        ],
      },
      {
        id: 'd',
        text: 'As relações que esses objetos possuem com as experiências das pessoas.',
        reaction: [
          'BMO encontrou uma informação que não estava nos objetos.',
          'Mas também não estava completamente fora deles.',
          'Talvez BMO estivesse procurando no lugar errado.',
          'Talvez seja necessário investigar aquilo que existe entre as coisas.',
        ],
      },
    ],
    answer: 'd',
    hint: [
      'Talvez seja interessante comparar o que permaneceu igual com aquilo que mudou.',
      'BMO pesou tudo de novo: nada mudou de peso. Talvez a mudança não seja do tipo que se pesa.',
    ],
    effect: ['A terceira runa se acende.'],
  },
];

export const MEANING_TEXT = {
  roomName: 'Galeria dos significados',
  pedestal: {
    title: 'Pedestal',
    look: [
      'Um livro aberto sobre um pedestal de pedra.',
      'Todas as páginas estão escritas, menos a última, que está em branco.',
      'Na pedra, uma inscrição:',
      '"Conhecer as palavras não é o mesmo que compreender aquilo que elas significam."',
    ],
    /** BMO tries to analyse the mechanism (first time only). */
    bmoFirst: [
      'BMO encontrou uma fechadura.',
      'Mas não encontrou um lugar para colocar a chave.',
      'Talvez seja uma fechadura intelectual.',
      'Guerreiro, prepare seu cérebro.',
    ],
    /** Where the current stage's texts are. */
    where: {
      casa: 'Os relatos sobre casas estão na estante da esquerda.',
      promessa: 'Os relatos sobre promessas estão na estante da direita.',
      objetos: 'Agora são os três objetos nos pedestais pequenos, e os papéis soltos no chão.',
    } satisfies Record<StageId, string>,
    menu: {
      inscription: 'Ler a inscrição',
      answer: 'Propor uma interpretação',
      reread: 'Reler os relatos',
      hint: 'Pedir uma dica a BMO',
      lastPage: 'Ler a última página',
      leave: 'Sair',
    },
    /** Stage 3 before its objects were linked. */
    linksFirst: [
      'A inscrição desta vez está incompleta.',
      'BMO acha que primeiro é preciso entender os objetos.',
    ],
    open: 'O livro continua aberto. A última página agora tem palavras.',
  },
  question: {
    hint: 'A: escolher  B: voltar',
    stage: (n: number, title: string) => `Inscrição ${n} de 3: ${title}`,
  },
  reread: {
    title: 'Reler os relatos',
    stage: (title: string) => title,
    objects: 'Os objetos e os registros',
    back: 'Voltar',
  },
  shelf: {
    title: 'Estante',
    text: {
      casa: 'Três livros finos. Na lombada de todos, a mesma palavra: casa.',
      promessa: 'Três livros finos. Na lombada de todos, a mesma frase: eu voltarei.',
    } as Readonly<Record<string, string>>,
    back: 'Voltar',
  },
  objects: {
    title: 'Pedestal pequeno',
    early: 'BMO acha que esse objeto vai fazer sentido depois.',
    records: 'Papéis soltos',
    recordsEarly: 'Três papéis soltos no chão, cada um com um parágrafo. Ainda não é a vez deles.',
    /** Stage 3 starts: BMO, once. */
    intro: [
      'Uma chave, uma fotografia e um disco.',
      'E três registros soltos no chão.',
      'BMO acha que cada registro pertence a um objeto.',
    ],
    /** Touching an object once the links are made, before the answer. */
    question: 'A pergunta está no pedestal, guerreiro.',
  },
  links: {
    title: 'O objeto impossível',
    controls: 'Setas: olhar  A: escolher e ligar  B: voltar',
    chosen: (name: string) => `${name}: agora escolha o outro lado.`,
    taken: 'Esse já encontrou seu par.',
    done: [
      'Os três objetos encontraram seus registros.',
      'Na pedra do pedestal, a inscrição se completa.',
    ],
  },
  hintTitle: 'Dica do BMO',
  /** BMO, after the second wrong try in a stage. */
  hintReady: 'Se quiser, BMO tem uma dica. É só pedir no pedestal.',
  /** After the third stage: the runes connect and the seal opens. */
  resolution: [
    'As três runas se ligam por fios de luz.',
    'O selo de pedra da passagem desliza para o lado.',
  ],
  /** BMO, right after, pointing at the book. */
  afterSolved: ['Guerreiro! A última página do livro.', 'Ela não está mais em branco.'],
  lastPage: {
    title: 'Registro do antigo bibliotecário',
    text: [
      'É possível descrever uma coisa enumerando suas partes.',
      'É possível pesar seus componentes, medir suas dimensões e registrar sua composição.',
      'Mas aquele que conhece somente as partes talvez ainda não conheça aquilo que está diante dele.',
      'Cuidado com quem afirma compreender o mundo depois de separá-lo em pedaços.',
    ],
    bmo: [
      'BMO consegue separar praticamente qualquer coisa em categorias.',
      'BMO está começando a suspeitar que isso não é suficiente.',
    ],
    got: 'Luís copiou o registro. Ele fica com os itens, no menu do BMO.',
  },
  /** The sealed passage, from either side. */
  seal: {
    title: 'Passagem selada',
    north: [
      'Uma laje de pedra fecha a passagem.',
      'No meio dela, três runas apagadas e nenhuma fechadura.',
      'Do outro lado, uma luz verde fraca.',
    ],
    south: [
      'Uma laje de pedra fecha a passagem.',
      'No meio dela, três runas apagadas e nenhuma fechadura.',
    ],
  },
  /** Item card (BMO → Itens). */
  item: {
    name: 'Registro do antigo bibliotecário',
    category: 'Masmorra da biblioteca',
    description:
      'Um texto sobre aquilo que permanece invisível quando observamos apenas as partes.',
    read: 'Ler o registro',
  },
  /** The Lich, in Phase II, when the riddle was solved (docs/lich.md). Nothing is saved. */
  lich: {
    lich: [
      'Uma fotografia é apenas uma imagem.',
      'Uma música é apenas uma sequência de sons.',
      'Um corpo é apenas matéria.',
    ],
    bmo: [
      'BMO já investigou essa hipótese.',
      'Ela não explica todos os registros.',
      'Guerreiro, você lembra do livro?',
    ],
  },
} as const;

// --- rules ---------------------------------------------------------------------------------

export function stageById(id: string): MeaningStage | undefined {
  return MEANING_STAGES.find((s) => s.id === id);
}

export function stageIndex(id: StageId): number {
  return MEANING_STAGES.findIndex((s) => s.id === id);
}

export function isStageSolved(d: Readonly<SaveData>, id: StageId): boolean {
  const stage = stageById(id);
  return stage !== undefined && d.dungeon.puzzlesSolved.includes(stage.puzzleId);
}

/** The whole riddle (the seal is open). */
export function isMeaningSolved(d: Readonly<SaveData>): boolean {
  return d.dungeon.puzzlesSolved.includes(MEANING.puzzleId);
}

/** The first stage not solved yet, in order (null once all three are). */
export function currentStage(d: Readonly<SaveData>): MeaningStage | null {
  return MEANING_STAGES.find((s) => !isStageSolved(d, s.id)) ?? null;
}

/** One per stage, in order: whether its rune is lit. */
export function runesLit(d: Readonly<SaveData>): boolean[] {
  return MEANING_STAGES.map((s) => isStageSolved(d, s.id));
}

/** The stages whose texts can be reread at the pedestal: the solved ones and the current one. */
export function readableStages(d: Readonly<SaveData>): MeaningStage[] {
  const current = currentStage(d);
  return MEANING_STAGES.filter((s) => isStageSolved(d, s.id) || s === current);
}

export function linksSaved(d: Readonly<SaveData>): boolean {
  return d.dungeon.flags.includes(MEANING.linksFlag) || isStageSolved(d, 'objetos');
}

/** Whether a stage's question can be answered now (in order; stage 3 after its links). */
export function canAnswer(d: Readonly<SaveData>, id: StageId): boolean {
  if (currentStage(d)?.id !== id) return false;
  return id !== 'objetos' || linksSaved(d);
}

export type AnswerOutcome = 'right' | 'wrong' | 'locked' | 'done';

export interface AnswerResult {
  outcome: AnswerOutcome;
  /** BMO's reply (empty when locked or already done). */
  reaction: readonly string[];
  /** True when this answer solved the whole riddle (the seal opens). */
  completed: boolean;
}

/**
 * Luís proposes an interpretation for a stage. The best supported one solves it (saved);
 * any other gets BMO's reply and nothing else changes. Solving the third stage completes the
 * riddle (`completeMeaning`).
 */
export function answerStage(d: SaveData, id: StageId, choice: AlternativeId): AnswerResult {
  const stage = stageById(id);
  if (!stage) return { outcome: 'locked', reaction: [], completed: false };
  if (isStageSolved(d, id)) return { outcome: 'done', reaction: [], completed: false };
  if (!canAnswer(d, id)) return { outcome: 'locked', reaction: [], completed: false };
  const alternative = stage.alternatives.find((a) => a.id === choice);
  if (!alternative) return { outcome: 'locked', reaction: [], completed: false };
  if (choice !== stage.answer)
    return { outcome: 'wrong', reaction: alternative.reaction, completed: false };
  d.dungeon.puzzlesSolved.push(stage.puzzleId);
  const completed = MEANING_STAGES.every((s) => isStageSolved(d, s.id)) && completeMeaning(d);
  return { outcome: 'right', reaction: alternative.reaction, completed };
}

/**
 * The riddle solved: the seal's puzzle id (opens `gate_significado`), the door recorded as
 * open, the Cartografia event. Idempotent: true only the first time.
 */
export function completeMeaning(d: SaveData): boolean {
  if (!MEANING_STAGES.every((s) => isStageSolved(d, s.id))) return false;
  if (isMeaningSolved(d)) return false;
  d.dungeon.puzzlesSolved.push(MEANING.puzzleId);
  if (!d.dungeon.doorsOpen.includes(MEANING.doorId)) d.dungeon.doorsOpen.push(MEANING.doorId);
  completeEvent(d, MEANING.event);
  return true;
}

/** Whether the optional hint is offered (after a few wrong tries in this stage). */
export function hintOffered(mistakes: number): boolean {
  return mistakes >= MEANING.hintAfter;
}

/** BMO's first look at the mechanism. True the first time. */
export function markSeen(d: SaveData): boolean {
  if (d.dungeon.flags.includes(MEANING.seenFlag)) return false;
  d.dungeon.flags.push(MEANING.seenFlag);
  return true;
}

/**
 * The last page, once the riddle is solved: the old librarian's record goes to the items (once)
 * and the page counts as read. True the first time (BMO's reaction, the item card).
 */
export function readLastPage(d: SaveData): boolean {
  if (!isMeaningSolved(d)) return false;
  if (!d.inventory.items.includes(MEANING.recordItem)) d.inventory.items.push(MEANING.recordItem);
  if (d.dungeon.flags.includes(MEANING.lastPageFlag)) return false;
  d.dungeon.flags.push(MEANING.lastPageFlag);
  return true;
}

// --- stage 3: objects and records ----------------------------------------------------------

/** The links made so far in this visit: record id → object id. */
export type Links = Readonly<Record<string, ObjectId>>;

export function objectById(id: string): MeaningObject | undefined {
  return MEANING_OBJECTS.find((o) => o.id === id);
}

export function recordById(id: string): MeaningRecord | undefined {
  return MEANING_RECORDS.find((r) => r.id === id);
}

export function recordOf(object: ObjectId): MeaningRecord | undefined {
  return MEANING_RECORDS.find((r) => r.object === object);
}

export type LinkOutcome = 'linked' | 'wrong' | 'taken';

/**
 * Luís links an object to a record. Only the record that belongs to it holds (the line is
 * drawn); any other gets the record's `mismatch` from BMO and nothing is linked. An object or
 * record already linked is `taken`.
 */
export function linkObject(
  links: Links,
  objectId: ObjectId,
  recordId: string,
): { links: Links; outcome: LinkOutcome } {
  const record = recordById(recordId);
  if (!record || !objectById(objectId)) return { links, outcome: 'wrong' };
  if (links[recordId] || Object.values(links).includes(objectId))
    return { links, outcome: 'taken' };
  if (record.object !== objectId) return { links, outcome: 'wrong' };
  return { links: { ...links, [recordId]: objectId }, outcome: 'linked' };
}

export function linksComplete(links: Links): boolean {
  return MEANING_RECORDS.every((r) => links[r.id] === r.object);
}

/** Every object with its own record (stage 3 already linked, or solved: drawn complete). */
export function allLinks(): Links {
  return Object.fromEntries(MEANING_RECORDS.map((r) => [r.id, r.object]));
}

/** Records the three links (stage 3's question opens). True if new. */
export function saveLinks(d: SaveData, links: Links): boolean {
  if (!linksComplete(links) || linksSaved(d)) return false;
  d.dungeon.flags.push(MEANING.linksFlag);
  return true;
}

// --- art -----------------------------------------------------------------------------------

/** 5 × 5 runes ('#' drawn), one per stage, carved in the floor circle and on the seal. */
export const RUNE_ART: Readonly<Record<StageId, readonly string[]>> = {
  casa: ['..#..', '.#.#.', '#...#', '#...#', '#####'],
  promessa: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  objetos: ['..#..', '..#..', '#####', '..#..', '.#.#.'],
};
