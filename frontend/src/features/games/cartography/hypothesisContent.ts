import { CHAPTER_MILESTONES } from './chapters';
import type { NodeUnlock } from './content';

/**
 * Hipóteses Cartográficas: every line and definition (pure data, Brazilian Portuguese). The
 * rules are in hypotheses.ts; how it works is in docs/cartography.md ("Hipóteses
 * Cartográficas").
 *
 * BMO asks Luís to connect two records himself. There is no right answer: an interpretation
 * below is BMO's curiosity about that pair, and any other pair gets one of the neutral lines.
 * No line here may give away the ending (the project's final name).
 */

export interface HypothesisDefinition {
  /** Stable id: the event `hipotese_<id>` marks it done, `h:<id>` marks it announced. */
  id: string;
  /** "Hipótese I". */
  label: string;
  title: string;
  /** Shown at the top of the sheet while Luís picks. */
  question: string;
  /** It can be offered once this holds (and enough of its nodes are discovered). */
  availableWhen: NodeUnlock;
  /** BMO, before the sheet highlights the nodes. */
  intro: readonly string[];
  /**
   * The nodes it highlights: one per slot, the first discovered of each (a slot whose nodes
   * are all missing is skipped, never blocking). At most `MAX_CANDIDATES`.
   */
  slots: readonly (readonly string[])[];
  /** How many connections Luís may draw in it (he can stop after the first). */
  maxConnections: number;
  /** BMO, after the last connection. */
  outro: readonly string[];
}

/** Highlighted at once: never fewer than 3, never more than 5. */
export const MIN_CANDIDATES = 3;
export const MAX_CANDIDATES = 5;

// Groups of nodes that play the same part in an interpretation ("um disco", "um gato"...).
const RECORDS = ['um_disco', 'record_lover', 'mem_cabaret'] as const;
const MUSIC = [...RECORDS, 'musica_sem_nome', 'mem_shower_song'] as const;
const CATS = ['sirius', 'siena', 'tocheco', 'virgilio'] as const;
const HOMES = ['golden_park', 'up_club'] as const;
const IMAGES = ['mem_villa_map', 'mem_klimt_fan', 'mem_mirror_photo', 'mem_uba_night'] as const;
const MEALS = ['jantar', 'carbonara_luis'] as const;
const RECIPES = ['receita_do_chef', 'carbonara'] as const;

export const HYPOTHESES: readonly HypothesisDefinition[] = [
  {
    id: 'coisas_que_nao_combinam',
    label: 'Hipótese I',
    title: 'Coisas que não combinam',
    question: 'O que cabe em mais de uma pasta?',
    availableWhen: { kind: 'quest', id: 'pequenas_coisas' },
    intro: [
      'BMO criou uma pasta para músicas.',
      'Uma pasta para gatos.',
      'E uma pasta para coisas que BMO ainda não sabe classificar.',
      'O problema é que algumas coisas parecem pertencer a mais de uma pasta.',
      'Você pode ajudar BMO?',
    ],
    slots: [RECORDS, CATS, ['uma_danca'], HOMES, ['babi']],
    maxConnections: 1,
    outro: [],
  },
  {
    id: 'uma_coisa_dentro_de_outra',
    label: 'Hipótese II',
    title: 'Uma coisa dentro de outra',
    question: 'O que está dentro do quê?',
    availableWhen: { kind: 'milestone', id: CHAPTER_MILESTONES.ch3 },
    intro: [
      'BMO encontrou Roma dentro de Bauru.',
      'Isso é geograficamente impossível.',
      'BMO está começando a suspeitar que mapas não funcionam muito bem para algumas coisas.',
      'Você consegue encontrar uma conexão?',
    ],
    slots: [
      ['villa_borghese'],
      ['mem_goethe'],
      ['vinho_tenda'],
      ['musica_sem_nome', 'record_lover'],
      ['mem_villa_map', 'mem_klimt_fan'],
    ],
    maxConnections: 1,
    outro: [],
  },
  {
    id: 'o_que_acontece_entre_as_coisas',
    label: 'Hipótese III',
    title: 'O que acontece entre as coisas',
    question: 'O que falta na receita?',
    availableWhen: { kind: 'milestone', id: CHAPTER_MILESTONES.date },
    intro: [
      'BMO analisou uma receita.',
      'Ela contém ingredientes, quantidades e instruções.',
      'Mas BMO não encontrou a instrução que transforma uma refeição em um encontro.',
      'Talvez esteja faltando alguma coisa na receita.',
    ],
    slots: [RECIPES, MEALS, ['peruano'], MUSIC, ['mem_date'], HOMES],
    maxConnections: 1,
    outro: [],
  },
  {
    id: 'uma_rede_sem_centro',
    label: 'Hipótese IV',
    title: 'Uma rede sem centro',
    question: 'O que se liga sem passar pelo centro?',
    availableWhen: { kind: 'milestone', id: CHAPTER_MILESTONES.impostor },
    intro: [
      'BMO precisa revisar uma hipótese antiga.',
      'BMO achava que existia uma coisa no centro de todas as outras.',
      'Mas algumas conexões continuam existindo mesmo quando BMO retira essa coisa do mapa.',
      'Talvez BMO estivesse procurando um centro onde não existe nenhum.',
      'Guerreiro, vamos tentar de novo?',
    ],
    // Not Babi: this one is about the pieces that do not pass through her.
    slots: [['luis'], ['bmo'], CATS, ['amigos_uba'], ['biblioteca', 'unesp'], ['theatre'], ['uba']],
    maxConnections: 3,
    outro: [
      'BMO tentou encontrar o elemento mais importante.',
      'Depois tentou encontrar a conexão mais importante.',
      'Talvez BMO esteja fazendo a pergunta errada.',
      'Talvez seja melhor continuar desenhando.',
    ],
  },
  {
    // O Significado Perdido (unesp/meaning.ts): optional, after the riddle in the dungeon.
    id: 'onde_fica_o_significado',
    label: 'Hipótese V',
    title: 'Onde fica o significado',
    question: 'O que aparece quando duas coisas se encontram?',
    availableWhen: { kind: 'event', id: 'significado_perdido' },
    intro: [
      'BMO gostaria de testar uma hipótese.',
      'Talvez o significado não esteja escondido dentro das coisas.',
      'Talvez apareça quando elas se encontram.',
    ],
    slots: [
      ['significado_perdido'],
      ['biblioteca', 'unesp'],
      IMAGES,
      MUSIC,
      ['bmo'],
      [...HOMES, 'villa_borghese', 'peruano'],
    ],
    maxConnections: 1,
    outro: [],
  },
  // A contextual one (docs/discoveries.md, Cadeia E): after Goethe was recognized in stone
  // from the library's book. Only after the first moment, so it never opens free drawing
  // first. (game)
  {
    id: 'o_homem_de_pedra',
    label: 'Uma hipótese',
    title: 'O homem de pedra',
    question: 'Onde mais esse homem aparece?',
    availableWhen: {
      kind: 'all',
      of: [
        { kind: 'event', id: 'hipotese_coisas_que_nao_combinam' },
        { kind: 'event', id: 'descoberta_goethe_de_papel' },
      ],
    },
    intro: [
      'BMO encontrou o mesmo homem em dois lugares.',
      'Um deles é de pedra. O outro é de papel.',
      'BMO não sabe qual dos dois é o original.',
      'Você consegue ligar uma coisa à outra?',
    ],
    slots: [
      ['goethe_de_papel'],
      ['mem_goethe'],
      ['villa_borghese'],
      ['biblioteca', 'unesp'],
      ['vinho_tenda', 'mem_villa_map'],
    ],
    maxConnections: 1,
    outro: [],
  },
];

export interface Interpretation {
  /** One side of the pair (any of these nodes)... */
  a: readonly string[];
  /** ...and the other side (either order). */
  b: readonly string[];
  lines: readonly string[];
}

/** BMO's reading of a pair, first match wins. The owner's lines (the brief, 2026-12-17). */
export const INTERPRETATIONS: readonly Interpretation[] = [
  // Hipótese V (game): the old librarian's book with a picture or a song.
  {
    a: ['significado_perdido'],
    b: [...IMAGES, ...MUSIC],
    lines: [
      'Uma imagem continua sendo uma imagem. Uma música continua sendo uma música.',
      'Mas BMO já não tem certeza de que é só isso.',
    ],
  },
  // Hipótese I
  {
    a: RECORDS,
    b: CATS,
    lines: [
      'Uma música e um gato.',
      'Talvez os dois sejam maneiras de fazer companhia sem precisar conversar.',
    ],
  },
  {
    a: ['uma_danca'],
    b: RECORDS,
    lines: [
      'BMO achava que uma música era uma coisa que se escutava.',
      'Aparentemente, também é uma coisa que se faz.',
    ],
  },
  {
    a: HOMES,
    b: CATS,
    lines: [
      'BMO registrou este apartamento como uma construção.',
      'Talvez "casa" seja uma categoria diferente.',
    ],
  },
  {
    a: ['babi'],
    b: RECORDS,
    lines: [
      'A música continua sendo a mesma quando a Princesa não está aqui.',
      'Mas talvez escutá-la seja uma experiência diferente.',
    ],
  },
  // Hipótese II
  {
    a: ['mem_goethe'],
    b: ['vinho_tenda'],
    lines: ['Separadamente: uma bebida e um homem de pedra.', 'Juntos: uma história.'],
  },
  {
    a: MUSIC,
    b: ['villa_borghese'],
    lines: ['Talvez uma música também possa ser uma forma de voltar a um lugar.'],
  },
  {
    a: IMAGES,
    b: MUSIC,
    lines: ['Uma imagem não tem som.', 'Mas talvez consiga guardar uma música.'],
  },
  {
    a: ['vinho_tenda'],
    b: IMAGES,
    lines: [
      'BMO não consegue determinar o gosto de uma fotografia.',
      'Talvez esse seja um problema das especificações técnicas de BMO.',
    ],
  },
  // Hipótese III
  {
    a: RECIPES,
    b: MEALS,
    lines: [
      'BMO sabe explicar como preparar uma refeição.',
      'Ainda está aprendendo o que significa compartilhá-la.',
    ],
  },
  {
    a: RECIPES,
    b: HOMES,
    lines: ['Uma receita pode viajar sem sair do papel.', 'Interessante.'],
  },
  {
    a: MUSIC,
    b: MEALS,
    lines: ['Algumas coisas não precisam fazer parte da receita para fazer parte do jantar.'],
  },
  {
    a: ['peruano'],
    b: ['mem_date'],
    lines: [
      'BMO consegue registrar onde aconteceu.',
      'Mas o lugar não parece explicar tudo o que aconteceu.',
    ],
  },
  // Hipótese IV
  {
    a: CATS,
    b: ['amigos_uba'],
    lines: ['BMO encontrou diferentes formas de companhia.', 'Algumas delas possuem bigodes.'],
  },
  {
    a: ['biblioteca', 'unesp'],
    b: ['uba'],
    lines: [
      'Em um lugar, as pessoas discutem ideias.',
      'No outro lugar, as pessoas também discutem ideias.',
      'A diferença parece ser a quantidade de cerveja.',
    ],
  },
  {
    a: ['theatre'],
    b: ['luis'],
    lines: [
      'BMO encontrou vários nomes para a mesma pessoa.',
      'Talvez uma pessoa não precise caber em uma única descrição.',
    ],
  },
  {
    a: ['bmo'],
    b: ['luis'],
    lines: [
      'BMO começou este projeto para estudar o mundo.',
      'BMO não tinha considerado que também fazia parte dele.',
    ],
  },
  // The records the cross-system discoveries leave (docs/discoveries.md). (game, for the
  // owner to review; hers above come first.)
  {
    a: ['goethe_de_papel'],
    b: ['mem_goethe', 'villa_borghese'],
    lines: [
      'Um homem de pedra numa praça.',
      'O mesmo homem, em papel, numa estante.',
      'BMO acha que algumas pessoas viajam em mais de um formato.',
    ],
  },
  {
    a: ['goethe_de_papel'],
    b: ['biblioteca', 'unesp'],
    lines: ['Um livro sobre uma viagem.', 'BMO leu a viagem inteira sem sair da biblioteca.'],
  },
  {
    a: ['esconderijo_sirius'],
    b: ['sirius'],
    lines: ['O suspeito e as evidências.', 'BMO decidiu não abrir um processo.'],
  },
  {
    a: ['esconderijo_sirius'],
    b: ['golden_park'],
    lines: [
      'BMO achava que conhecia este apartamento.',
      'Ele tinha um andar a mais: o de baixo da estante.',
    ],
  },
  {
    a: ['blefe_tribunal'],
    b: ['theatre'],
    lines: [
      'Um tribunal onde todos estão atuando.',
      'BMO não sabe se isso torna o julgamento mais justo ou menos.',
    ],
  },
  {
    a: ['blefe_tribunal'],
    b: ['amigos_uba', 'uba'],
    lines: ['O que se aprende numa mesa de bar não fica na mesa de bar.'],
  },
  {
    a: ['musica_reconhecida'],
    b: RECORDS,
    lines: ['O disco é o mesmo.', 'Mas agora BMO sabe quem mais guarda essa música.'],
  },
  {
    a: ['musica_reconhecida'],
    b: ['amigos_uba', 'uba', 'theatre', 'biblioteca'],
    lines: ['Uma música pode servir de apresentação.', 'BMO vai testar com a próxima pessoa.'],
  },
  // Cadeia B: the secret carbonara reached the chef.
  {
    a: ['carbonara'],
    b: ['peruano'],
    lines: [
      'Uma receita italiana chegou a uma cozinha peruana.',
      'BMO não sabe se ela pediu licença.',
    ],
  },
];

/** Any other pair: BMO is curious, never judging (picked by the pair, so always the same). */
export const NEUTRAL_LINES: readonly string[] = [
  'BMO não tinha pensado nisso.',
  'Hipótese registrada. BMO vai continuar investigando.',
  'BMO ainda não compreende essa ligação. Mas não precisa compreender tudo agora.',
  'Talvez essa conexão faça mais sentido para você do que para BMO.',
  'BMO vai guardar isso.',
];

export const HYPOTHESIS_TEXT = {
  /** The discreet notification (never during a minigame, a dialogue or a cutscene). */
  notify: 'BMO tem uma hipótese',
  notifyWhere: 'Veja no Projeto Cartografia.',
  /** Opening the Cartografia with a hypothesis waiting. */
  offer: (label: string, title: string) => `${label}: ${title}`,
  listen: 'Ouvir o BMO',
  later: 'Agora não',
  /** Stops offering this hypothesis (the later ones still come). */
  never: 'Não',
  /** Free mode, from a record's page (after the first hypothesis). */
  draw: 'Desenhar uma conexão',
  freeQuestion: 'Ligar a quê?',
  /** Taught after the first hypothesis. */
  freeUnlocked: [
    'Se você encontrar outras ligações, pode desenhar também.',
    'É só abrir um registro e escolher "Desenhar uma conexão".',
  ],
  /** The connections Luís drew. */
  authored: 'Hipótese de Luís',
  pair: (a: string, b: string) => `${a} — ${b}`,
  hintPickFirst: 'A: escolher   B: sair',
  hintPickSecond: 'A: escolher   B: trocar',
  hintConfirm: 'A: conectar   B: trocar',
  hintDetail: 'A: escolher   B: voltar',
  duplicate: 'Essa hipótese já está na Cartografia.',
  another: 'Desenhar outra conexão',
  enough: 'Por enquanto é isso',
  remove: 'Apagar esta hipótese',
  removeQuestion: 'Apagar a hipótese?',
  removeYes: 'Apagar',
  removeNo: 'Manter',
  removed: 'Hipótese apagada',
  saved: 'Hipótese registrada',
} as const;
