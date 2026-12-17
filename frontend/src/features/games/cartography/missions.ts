import { CHAPTERS, type ChapterDefinition } from './chapters';
import { MAIN_QUEST } from './content';
import { chapterObjectivesMet } from './model';
import { WINE_QUEST } from './stories';
import type { SaveData } from '../state/save';
import { GI_QUEST } from '../babi/content';
import { RECIPE_PAGE_PLACEMENTS } from '../cooking/pages';
import { pageById, recipeById } from '../peru/recipes';
import { FUNK_QUEST, formatPoints, funkBest, funkQuestStatus } from '../uba/funk';
import { IMPOSTOR_CHAPTER } from '../impostor/quest';
import { BEER_WITH_BABI } from '../uba/content';

/**
 * BMO's mission log ("Missões"), derived from the save: a menu of the phases unlocked so far,
 * and for each phase its objectives and its own side quests. Only objectives already done and
 * the next one are listed: never what comes later (no spoilers, e.g. the dungeon's guardian).
 */

export const MISSIONS_TEXT = {
  menuTitle: 'BMO',
  missions: 'Missões',
  map: 'Mapa de Aventuras',
  /** Under the icons in BMO's menu. */
  mapShort: 'Mapa',
  cartographyShort: 'Cartografia',
  memories: 'Memórias',
  title: 'Missões',
  empty: 'Nenhuma missão agora. BMO está observando!',
  side: 'Missão extra',
  /** The phase's side quests (only that phase's). */
  sideTitle: 'Missões extras desta fase',
  /** Side quests not started yet, with where they begin. */
  pending: 'Por fazer',
  done: 'Concluídas',
  noSide: 'Nenhuma missão extra nesta fase.',
  /** The phase list (first screen). */
  phasesTitle: 'Fases',
  phaseActive: 'em andamento',
  phaseDone: 'concluída',
  listHint: 'A: abrir   B: voltar',
  /** No phase unlocked yet. */
  closeHint: 'B: voltar',
  phaseHint: '< >: fases   B: lista',
  /** When the phase is longer than the screen. */
  phaseScrollHint: '< >: fases   Setas: rolar   B: lista',
} as const;

export interface MissionStep {
  text: string;
  done: boolean;
}

export interface Mission {
  /** "Capítulo II", "Missão extra". */
  label: string;
  title: string;
  steps: MissionStep[];
}

export interface PendingMission {
  title: string;
  /** Where it starts. */
  hint: string;
}

/** One phase (Capítulo I…) in the log: its own steps and only its side quests. */
export interface MissionPhase {
  /** Quest id of the phase (the main quest, or a chapter). */
  id: string;
  label: string;
  title: string;
  status: 'active' | 'completed';
  steps: MissionStep[];
  side: {
    active: Mission[];
    /** Not started yet (their title and where they begin). */
    pending: PendingMission[];
    /** Titles of the finished ones. */
    completed: string[];
  };
}

interface QuestLike {
  id: string;
  title: string;
  objectives: Readonly<Record<string, string>>;
}

/**
 * Every side quest ("Missão extra") and the phase it belongs to (the main quest's or a
 * chapter's id): it is listed only under that phase, once the phase is unlocked.
 */
export const SIDE_QUESTS: readonly (QuestLike & { hint: string; phase: string })[] = [
  // Gi lives at Babi's apartment, first visited in Chapter II.
  { ...GI_QUEST, phase: 'pequenas_coisas' },
  // "Consumir com cautela": the wine stand and Goethe, Chapter III.
  { ...WINE_QUEST, phase: 'cidade_dentro_de_outra' },
];

/** Lost recipes outside the restaurant's phase (Capítulo IV). */
const RECIPE_QUEST_PHASES: Readonly<Record<string, string>> = { carbonara: 'pequenas_coisas' };

export const RECIPE_QUEST_TEXT = {
  title: (dish: string) => `Receita perdida: ${dish}`,
  find: 'Encontre a página perdida.',
  chef: 'Leve a página ao chef do Restaurante Peruano.',
} as const;

/**
 * "Receita perdida: …" side quests: one per lost page that has a clue (`clue` in
 * cooking/pages.ts). The chef's dishes belong to Capítulo IV (the restaurant's phase); the
 * carbonara to Capítulo II (Gi, at Babi's, knows where it is). Derived from the save, never
 * stored: to do while the page is missing (with its clue), active once found, done once the
 * chef has taught it (a complete card, the carbonara, is learned as soon as it is found).
 */
export interface RecipeQuest {
  phase: string;
  recipeId: string;
  title: string;
  hint: string;
}

export const RECIPE_QUESTS: readonly RecipeQuest[] = RECIPE_PAGE_PLACEMENTS.flatMap((p) => {
  const recipe = recipeById(pageById(p.pageId)?.recipeId ?? '');
  if (!p.clue || !recipe) return [];
  return [
    {
      phase: RECIPE_QUEST_PHASES[recipe.id] ?? 'receita_para_dois',
      recipeId: recipe.id,
      title: RECIPE_QUEST_TEXT.title(recipe.name),
      hint: p.clue,
    },
  ];
});

export function recipeQuestStatus(
  d: Readonly<SaveData>,
  q: RecipeQuest,
): 'pending' | 'active' | 'completed' {
  const p = d.restaurant.recipes[q.recipeId];
  if (p?.learned) return 'completed';
  return p?.pageRecovered ? 'active' : 'pending';
}

/** An ordered quest: the objectives done, then the current one. */
function orderedSteps(d: Readonly<SaveData>, quest: QuestLike): MissionStep[] {
  const q = d.quests[quest.id];
  if (!q) return [];
  const steps: MissionStep[] = [];
  for (const [id, text] of Object.entries(quest.objectives)) {
    if (q.completedObjectives.includes(id)) steps.push({ text, done: true });
    else if (q.currentObjective === id) steps.push({ text, done: false });
  }
  return steps;
}

function chapterSteps(d: Readonly<SaveData>, ch: ChapterDefinition): MissionStep[] {
  const done = d.quests[ch.id]?.completedObjectives ?? [];
  if (d.quests[ch.id]?.status === 'completed') {
    return ch.objectives.map((o) => ({ text: o.text, done: true }));
  }
  if (ch.anyOrder) {
    // Any order: all are shown (they are small things to do).
    const met = new Set(chapterObjectivesMet(d, ch).map((o) => o.id));
    return ch.objectives.map((o) => ({ text: o.text, done: done.includes(o.id) || met.has(o.id) }));
  }
  const steps: MissionStep[] = [];
  for (const o of ch.objectives) {
    if (done.includes(o.id)) {
      steps.push({ text: o.text, done: true });
    } else {
      steps.push({ text: o.text, done: false });
      break;
    }
  }
  return steps;
}

function sideQuestsOf(d: Readonly<SaveData>, phase: string): MissionPhase['side'] {
  const side: MissionPhase['side'] = { active: [], pending: [], completed: [] };
  for (const q of SIDE_QUESTS.filter((x) => x.phase === phase)) {
    const status = d.quests[q.id]?.status;
    if (status === 'active') {
      side.active.push({ label: MISSIONS_TEXT.side, title: q.title, steps: orderedSteps(d, q) });
    } else if (status === 'completed') {
      side.completed.push(q.title);
    } else {
      side.pending.push({ title: q.title, hint: q.hint });
    }
  }
  if (phase === IMPOSTOR_CHAPTER) {
    // "Cerveja com a Babi" (uba/content.ts), a moment: to do, then done.
    if (d.narrative.completed[BEER_WITH_BABI.event]) side.completed.push(BEER_WITH_BABI.title);
    else side.pending.push({ title: BEER_WITH_BABI.title, hint: BEER_WITH_BABI.hint });
    // "Funk no pátio" (uba/funk.ts), the UBA's phase.
    const status = funkQuestStatus(d);
    const best = funkBest(d);
    if (status === 'active') {
      side.active.push({
        label: MISSIONS_TEXT.side,
        title: FUNK_QUEST.title,
        steps: [
          {
            text: FUNK_QUEST.step(
              formatPoints(FUNK_QUEST.points),
              best !== null ? formatPoints(best) : null,
            ),
            done: false,
          },
        ],
      });
    } else if (status === 'completed') {
      side.completed.push(FUNK_QUEST.title);
    } else {
      side.pending.push({ title: FUNK_QUEST.title, hint: FUNK_QUEST.hint });
    }
  }
  for (const q of RECIPE_QUESTS.filter((x) => x.phase === phase)) {
    const status = recipeQuestStatus(d, q);
    if (status === 'active') {
      side.active.push({
        label: MISSIONS_TEXT.side,
        title: q.title,
        steps: [
          { text: RECIPE_QUEST_TEXT.find, done: true },
          { text: RECIPE_QUEST_TEXT.chef, done: false },
        ],
      });
    } else if (status === 'completed') {
      side.completed.push(q.title);
    } else {
      side.pending.push({ title: q.title, hint: q.hint });
    }
  }
  return side;
}

/**
 * The phases unlocked so far (started or finished), oldest first: Capítulo I (the prologue's
 * main quest), then each chapter. Locked phases are never listed (no spoilers).
 */
export function missionPhases(d: Readonly<SaveData>): MissionPhase[] {
  const phases: MissionPhase[] = [];
  const unlocked = (id: string) => {
    const status = d.quests[id]?.status;
    return status === 'active' || status === 'completed' ? status : null;
  };
  const main = unlocked(MAIN_QUEST.id);
  if (main) {
    phases.push({
      id: MAIN_QUEST.id,
      label: 'Capítulo I',
      title: MAIN_QUEST.title,
      status: main,
      steps: orderedSteps(d, MAIN_QUEST),
      side: sideQuestsOf(d, MAIN_QUEST.id),
    });
  }
  for (const ch of CHAPTERS) {
    const status = unlocked(ch.id);
    if (!status) continue;
    phases.push({
      id: ch.id,
      label: ch.label,
      title: ch.title,
      status,
      steps: chapterSteps(d, ch),
      side: sideQuestsOf(d, ch.id),
    });
  }
  return phases;
}

/** The phase the log opens on: the last one being played, else the last unlocked. */
export function currentPhaseIndex(phases: readonly MissionPhase[]): number {
  for (let i = phases.length - 1; i >= 0; i--) if (phases[i]?.status === 'active') return i;
  return Math.max(0, phases.length - 1);
}
