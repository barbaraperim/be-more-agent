import { MILESTONES, STORY, type NodeUnlock } from './content';
import { GI_QUEST } from '../babi/content';
import { RECIPES } from '../peru/recipes';
import { DUNGEON_PATH, ENCHIRIDION } from '../unesp/content';
import { DATE_NIGHT, WINE_QUEST } from './stories';
import { IMPOSTOR_CHAPTER, IMPOSTOR_EVENTS } from '../impostor/quest';
import { BEER_WITH_BABI } from '../uba/content';

/**
 * The chapters after the prologue (docs/narrative-bible.md §6): what starts each one, its
 * objectives and BMO's lines. Pure data; the logic is in model.ts (`nextChapterStep`).
 *
 * Objectives are DERIVED from progress that already exists (a meal shared, a place found, an
 * activity done...), like the cartography nodes: a player who did something before the chapter
 * started gets it counted, silently, when the chapter begins. Nothing has to be done twice.
 *
 * Chapter I is the main quest of the prologue (content.ts, MAIN_QUEST): it ends when Luís
 * arrives at Golden Park. The ending has no chapter of its own: after the Lich, the aftermath
 * (the Rede de Afetos) and the final message close Chapter VI (ending/ending.ts,
 * docs/narrative-ending.md).
 */

export interface ChapterObjective {
  id: string;
  /** Shown as the mission when this objective is the next one. */
  text: string;
  /** Short name, for chapters whose objectives come in any order ("um jantar"). */
  short: string;
  when: NodeUnlock;
}

export interface ChapterDefinition {
  /** Also the quest id in save.quests. */
  id: string;
  /** "Capítulo II" (title card). */
  label: string;
  title: string;
  /** Mission text for chapters in any order (e.g. "Pequenas coisas com a Babi"). */
  summary?: string;
  /** The chapter begins when this holds (and nothing else is playing). */
  startsWhen: NodeUnlock;
  /** BMO, after the title card. */
  intro: readonly string[];
  objectives: readonly ChapterObjective[];
  /**
   * The objectives can be done in any order (all are listed at once). Otherwise only the next
   * one shows. Either way, the chapter closes only when every objective is done.
   */
  anyOrder?: boolean;
  /** BMO, when the chapter closes (empty: the chapter stays open). */
  outro: readonly string[];
  /** Milestones reached when it closes (the first one is the chapter's own). */
  milestones: readonly string[];
}

export const CHAPTER_TEXT = {
  /** "Pequenas coisas (1/3): um disco, um gato." */
  anyOf: (title: string, n: number, total: number, left: readonly string[]) =>
    `${title} (${n}/${total}): ${left.join(', ')}.`,
  cardHint: 'A: continuar',
  objectiveDone: 'Objetivo concluído',
  /** After an objective: the next one, in the same notification. */
  next: (mission: string) => `Agora: ${mission}`,
  chapterDone: 'Capítulo concluído',
} as const;

export const CHAPTER_MILESTONES = {
  ch2: 'capitulo_2',
  ch3: 'capitulo_3',
  /** Chapter IV, the date at the Peruvian restaurant (added after the beta test). */
  date: 'capitulo_encontro',
  /** Chapter V, O Impostor do UBA (impostor/; added before the dungeon). */
  impostor: 'capitulo_impostor',
  /** Chapter VI, the dungeon (its id predates the date chapter, kept for existing saves). */
  ch4: 'capitulo_4',
} as const;

/** Any of these events, or the passage already open (older saves count every step). */
const anyOf = (...ids: string[]): NodeUnlock => ({
  kind: 'any',
  of: [...ids, DUNGEON_PATH.unlockEvent].map((id) => ({ kind: 'event', id })),
});
const activity = (id: string): NodeUnlock => ({ kind: 'activity', id });

export const CHAPTERS: readonly ChapterDefinition[] = [
  {
    id: 'pequenas_coisas',
    label: 'Capítulo II',
    title: 'As pequenas coisas extraordinárias',
    summary: 'Pequenas coisas com a Princesa Babi',
    startsWhen: { kind: 'event', id: STORY.babiVisited },
    intro: [
      'A Princesa Babi mora aqui. Com dois gatos.',
      'BMO tem uma hipótese nova:',
      'os fenômenos acontecem mais perto dela.',
      'Ou perto de vocês dois. BMO ainda não sabe.',
      'Missão: fazer coisas pequenas juntos. BMO observa.',
    ],
    objectives: [
      {
        id: 'disco',
        text: 'Toque um disco na vitrola da Princesa Babi e ouça com ela.',
        short: 'um disco',
        when: activity('listen_music'),
      },
      {
        id: 'gato',
        text: 'Conheça um gato do Golden Park.',
        short: 'um gato',
        when: {
          kind: 'any',
          of: [
            { kind: 'cat', id: 'sirius' },
            { kind: 'cat', id: 'siena' },
          ],
        },
      },
      {
        id: 'danca',
        text: 'Dance com a Princesa Babi.',
        short: 'uma dança',
        when: {
          kind: 'any',
          of: [activity('dance_together_uba'), activity('dance_together_golden_park')],
        },
      },
      {
        // The owner's quiz (babi/content.ts GI_QUEST); it used to be a side quest.
        id: 'gi',
        text: 'Conquiste a Gi, que divide o apartamento com a Princesa Babi.',
        short: 'conquistar a Gi',
        when: { kind: 'event', id: GI_QUEST.events.won },
      },
    ],
    anyOrder: true,
    outro: [
      'BMO revisou os registros. Ou quase todos.',
      'Um disco não era só música.',
      'Uma dança não era só passos.',
      'BMO tentou guardar cada coisa numa pasta.',
      'As pastas ficaram ligadas umas nas outras.',
      'BMO vai precisar de mais linhas.',
    ],
    milestones: [CHAPTER_MILESTONES.ch2],
  },
  {
    id: 'cidade_dentro_de_outra',
    label: 'Capítulo III',
    title: 'Uma cidade dentro de outra',
    startsWhen: { kind: 'milestone', id: CHAPTER_MILESTONES.ch2 },
    intro: [
      'BMO achou uma inconsistência no mapa.',
      'Tem uma cidade inteira dentro desta cidade.',
      'Com estátuas, árvores e um homem de pedra.',
      'BMO acha que você e a Princesa Babi já estiveram lá.',
      'BMO acha que você lembra melhor do que BMO.',
    ],
    objectives: [
      {
        id: 'villa',
        text: 'Explore a Villa Borghese.',
        short: 'a Villa',
        when: { kind: 'location', id: 'villa_borghese' },
      },
      {
        id: 'tenda',
        text: 'Leve a Princesa Babi à tenda de vinho, no meio da Villa.',
        short: 'a tenda',
        when: { kind: 'event', id: WINE_QUEST.events.wine },
      },
      {
        id: 'goethe',
        text: 'Sente com a Princesa Babi aos pés de Goethe.',
        short: 'o Goethe',
        when: { kind: 'event', id: WINE_QUEST.events.goethe },
      },
    ],
    outro: [
      'BMO revisou a noite na Villa.',
      'O vinho, a música sem nome, o Goethe.',
      'BMO tentou separar os registros.',
      'Não deu.',
      'Um puxa o outro, que puxa o outro.',
      'BMO não vai mais desenhar tracejado.',
    ],
    milestones: [CHAPTER_MILESTONES.ch3, MILESTONES.interdependence],
  },
  {
    // Required before the dungeon: the Lich's library asks for a recipe Luís knows
    // (lich/memories.ts), and the only recipes are the Peruvian chef's.
    id: 'receita_para_dois',
    label: 'Capítulo IV',
    title: 'Uma receita para dois',
    startsWhen: { kind: 'milestone', id: CHAPTER_MILESTONES.ch3 },
    intro: [
      'BMO notou uma coisa.',
      'Vocês já dividiram vinho, música e um homem de pedra.',
      'Ainda não dividiram uma receita.',
      'O chef do restaurante peruano guarda várias.',
      'Missão: chamar a Princesa Babi para um encontro lá.',
    ],
    objectives: [
      {
        id: 'encontro',
        text: 'Chame a Princesa Babi (seguir) e sentem à mesa especial do restaurante peruano.',
        short: 'o encontro',
        when: { kind: 'event', id: DATE_NIGHT.event },
      },
      {
        id: 'receita',
        text: 'Peça uma receita ao chef do restaurante peruano.',
        short: 'a receita',
        when: { kind: 'any', of: RECIPES.map((r) => ({ kind: 'recipe', id: r.id }) as const) },
      },
      {
        id: 'cozinhar',
        text: 'Cozinhe a receita e divida a refeição com a Princesa Babi.',
        short: 'o jantar',
        when: { kind: 'event', id: 'shared_meal_first' },
      },
    ],
    outro: [
      'BMO revisou o encontro.',
      'Um jantar não era só comida.',
      'Era uma receita, uma mesa e duas cadeiras.',
      'Os ingredientes continuam iguais. A experiência parece diferente.',
      'BMO guardou a receita.',
      'BMO acha que ela ainda vai ser útil.',
    ],
    milestones: [CHAPTER_MILESTONES.date],
  },
  {
    // O Impostor do UBA (docs/impostor.md): a card game with Babi and three guests
    // (students and friends, impostor/guests.ts). Saves
    // that had already started the dungeon skip it (nextChapterStep); the table stays open.
    id: IMPOSTOR_CHAPTER,
    label: 'Capítulo V',
    title: 'Uma mesa de suspeitos',
    startsWhen: { kind: 'milestone', id: CHAPTER_MILESTONES.date },
    intro: [
      'BMO registrou um fenômeno novo no UBA.',
      'Cinco pessoas, uma mesa e uma palavra secreta.',
      'Uma delas mente. As outras desconfiam.',
      'Mesmo assim, ninguém levanta da mesa.',
      'BMO não entende. Missão: sentar e observar.',
    ],
    objectives: [
      {
        id: 'partida',
        text: 'A Princesa Babi está no UBA com estudantes e amigos. Sente à mesa deles.',
        short: 'a partida',
        when: { kind: 'event', id: IMPOSTOR_EVENTS.played },
      },
      {
        id: 'vitoria',
        text: 'Vença pelo menos 2 das 3 rodadas do Impostor do UBA.',
        short: 'a vitória',
        when: { kind: 'event', id: IMPOSTOR_EVENTS.won },
      },
      {
        // "Cerveja com a Babi" (uba/content.ts): a drink with her at one of the UBA's tables
        // (during the chapter she leaves the game table to sit with Luís). Done before counts.
        id: 'cerveja',
        text: 'Comemore com a Princesa Babi: sente com ela a uma mesa do UBA e peça uma bebida.',
        short: 'a cerveja',
        when: { kind: 'event', id: BEER_WITH_BABI.event },
      },
    ],
    outro: [
      'BMO revisou a partida.',
      'Todos mentiram um pouco. Todos riram muito.',
      'Desconfiar junto também é uma forma de estar junto.',
      'BMO encontrou uma conexão que não estava procurando.',
      'BMO anotou isso. Ainda não sabe onde colocar.',
    ],
    milestones: [CHAPTER_MILESTONES.impostor],
  },
  {
    id: 'conhecimentos_proibidos',
    label: 'Capítulo VI',
    title: 'Os conhecimentos proibidos',
    startsWhen: { kind: 'milestone', id: CHAPTER_MILESTONES.impostor },
    intro: [
      'BMO detectou uma leitura estranha.',
      'Vem da UNESP. Não aparece em mapa nenhum.',
      'Mas está lá. BMO tem certeza. Quase.',
      'BMO ainda não compreende completamente.',
      'Mas BMO gostaria de continuar investigando.',
      'Missão: descobrir o que está acontecendo por lá.',
    ],
    // In order: the library, the Enchiridion's erased drawing, the librarian, the 40s mural,
    // the relation (unesp/enchiridion.ts, "O desenho que antecedeu a descoberta"). Saves that
    // already opened the passage count every step. New ids for the new steps, so an older
    // save's "mural" (the old rule) never skips them.
    objectives: [
      {
        id: 'unesp',
        text: 'Vá até a UNESP: BMO detectou algo estranho por lá.',
        short: 'a UNESP',
        when: { kind: 'location', id: 'unesp' },
      },
      {
        id: 'biblioteca',
        text: 'Procure algo estranho na Biblioteca da UNESP.',
        short: 'a biblioteca',
        when: anyOf(DUNGEON_PATH.strangeEvent, ENCHIRIDION.events.illustration),
      },
      {
        id: 'livro',
        text: 'Examine o livro misterioso no arquivo da biblioteca.',
        short: 'o livro',
        when: anyOf(ENCHIRIDION.events.illustration),
      },
      {
        id: 'ilustracao',
        text: 'Mostre a ilustração incompleta à bibliotecária.',
        short: 'a bibliotecária',
        when: anyOf(ENCHIRIDION.events.shown, ENCHIRIDION.events.mural),
      },
      {
        id: 'mural_registro',
        text: 'Investigue o mural das 40s.',
        short: 'o mural',
        when: anyOf(ENCHIRIDION.events.mural),
      },
      {
        // The relation opens the book and the shelf (DUNGEON_PATH.unlockEvent).
        id: 'passagem',
        text: 'Retorne ao Enchiridion.',
        short: 'o Enchiridion',
        when: { kind: 'event', id: DUNGEON_PATH.unlockEvent },
      },
      {
        id: 'lich',
        text: 'Descubra quem guarda os conhecimentos proibidos.',
        short: 'o guardião',
        when: { kind: 'event', id: 'lich_resolvido' },
      },
    ],
    // Played after the final message (ending/ending.ts): the post-game begins.
    outro: [
      'BMO terminou o projeto.',
      'Quer dizer... BMO terminou a primeira versão.',
      'Parece que ainda existem muitas conexões para descobrir.',
    ],
    milestones: [CHAPTER_MILESTONES.ch4],
  },
];
