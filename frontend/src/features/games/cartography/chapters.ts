import { MILESTONES, STORY, type NodeUnlock } from './content';
import { WINE_QUEST } from './stories';

/**
 * The chapters after the prologue (docs/narrative-bible.md §6): what starts each one, its
 * objectives and BMO's lines. Pure data; the logic is in model.ts (`nextChapterStep`).
 *
 * Objectives are DERIVED from progress that already exists (a meal shared, a place found, an
 * activity done...), like the cartography nodes: a player who did something before the chapter
 * started gets it counted, silently, when the chapter begins. Nothing has to be done twice.
 *
 * Chapter I is the main quest of the prologue (content.ts, MAIN_QUEST): it ends when Luís
 * arrives at Golden Park. Chapter V and the ending are in docs/narrative-ending.md.
 */

export interface ChapterObjective {
  id: string;
  /** Shown as the mission when this objective is the next one. */
  text: string;
  /** Short name, for chapters where any `need` of the objectives will do ("um jantar"). */
  short: string;
  when: NodeUnlock;
}

export interface ChapterDefinition {
  /** Also the quest id in save.quests. */
  id: string;
  /** "Capítulo II" (title card). */
  label: string;
  title: string;
  /** Mission text when any `need` objectives will do (e.g. "Pequenas coisas com a Babi"). */
  summary?: string;
  /** The chapter begins when this holds (and nothing else is playing). */
  startsWhen: NodeUnlock;
  /** BMO, after the title card. */
  intro: readonly string[];
  objectives: readonly ChapterObjective[];
  /** How many objectives close the chapter (default: all, in order). */
  need?: number;
  /** BMO, when the chapter closes (empty: the chapter stays open). */
  outro: readonly string[];
  /** Milestones reached when it closes (the first one is the chapter's own). */
  milestones: readonly string[];
}

export const CHAPTER_TEXT = {
  /** "Pequenas coisas (1/3): um disco, um gato." */
  anyOf: (title: string, n: number, need: number, left: readonly string[]) =>
    `${title} (${n}/${need}): ${left.join(', ')}.`,
  cardHint: 'A: continuar',
  objectiveDone: 'Objetivo concluído',
  chapterDone: 'Capítulo concluído',
} as const;

export const CHAPTER_MILESTONES = {
  ch2: 'capitulo_2',
  ch3: 'capitulo_3',
  ch4: 'capitulo_4',
} as const;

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
        id: 'jantar',
        text: 'Divida uma refeição com a Princesa Babi.',
        short: 'um jantar',
        when: { kind: 'event', id: 'shared_meal_first' },
      },
      {
        id: 'disco',
        text: 'Ouça um disco com a Princesa Babi.',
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
    ],
    need: 3,
    outro: [
      'BMO revisou os registros.',
      'Um jantar não era só comida.',
      'Um disco não era só música.',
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
        text: 'Leve a Princesa Babi à tenda de vinho, do outro lado da rua da Villa.',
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
    // Open on purpose: the Lich and the dungeon are still to be designed (bible §10).
    id: 'conhecimentos_proibidos',
    label: 'Capítulo IV',
    title: 'Os conhecimentos proibidos',
    startsWhen: { kind: 'milestone', id: CHAPTER_MILESTONES.ch3 },
    intro: [
      'Lembra da inconsistência perto das 40s?',
      'BMO não esqueceu.',
      'Tem alguma coisa na UNESP que não está em mapa nenhum.',
    ],
    objectives: [
      {
        id: 'unesp',
        text: 'Vá até a UNESP.',
        short: 'a UNESP',
        when: { kind: 'location', id: 'unesp' },
      },
      {
        id: 'mural',
        text: 'Investigue o mural perto das 40s.',
        short: 'o mural',
        when: { kind: 'mural' },
      },
      {
        // The mysterious book opens the shelf (unesp/dungeon.ts, DUNGEON_PATH.unlockEvent).
        id: 'passagem',
        text: 'Procure o brilho verde na Biblioteca da UNESP.',
        short: 'a biblioteca',
        when: { kind: 'event', id: 'passagem_secreta' },
      },
      {
        id: 'lich',
        text: 'Descubra quem guarda os conhecimentos proibidos.',
        short: 'o guardião',
        when: { kind: 'event', id: 'lich_resolvido' },
      },
    ],
    outro: [],
    milestones: [CHAPTER_MILESTONES.ch4],
  },
];
