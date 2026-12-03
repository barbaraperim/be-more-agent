import { CHAPTERS, type ChapterDefinition } from './chapters';
import { MAIN_QUEST } from './content';
import { chapterObjectivesMet } from './model';
import { WINE_QUEST } from './stories';
import type { SaveData } from '../state/save';
import { GI_QUEST } from '../babi/content';

/**
 * BMO's mission log ("Missões"): what the player is doing now, derived from the save.
 * Only objectives already done and the next one are listed: never what comes later (no
 * spoilers, e.g. Chapter IV's last objective).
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
  /** Side quests not started yet, with where they begin. */
  pending: 'Missões extras por fazer',
  done: 'Concluídas',
  hint: 'B: voltar',
  /** When the log is longer than the screen. */
  scrollHint: 'Setas: rolar   B: voltar',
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

export interface MissionLog {
  active: Mission[];
  /** Side quests not started yet (their title and where they begin). */
  pending: PendingMission[];
  /** Titles of the finished chapters and quests, oldest first. */
  completed: string[];
}

interface QuestLike {
  id: string;
  title: string;
  objectives: Readonly<Record<string, string>>;
}

/** Every side quest ("Missão extra"), in the order the log lists them. */
export const SIDE_QUESTS: readonly (QuestLike & { hint: string })[] = [WINE_QUEST, GI_QUEST];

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

export function missionLog(d: Readonly<SaveData>): MissionLog {
  const active: Mission[] = [];
  const pending: PendingMission[] = [];
  const completed: string[] = [];
  const status = (id: string) => d.quests[id]?.status;

  if (status(MAIN_QUEST.id) === 'active') {
    active.push({
      label: 'Capítulo I',
      title: MAIN_QUEST.title,
      steps: orderedSteps(d, MAIN_QUEST),
    });
  } else if (status(MAIN_QUEST.id) === 'completed') {
    completed.push(MAIN_QUEST.title);
  }
  for (const ch of CHAPTERS) {
    if (status(ch.id) === 'active') {
      active.push({ label: ch.label, title: ch.title, steps: chapterSteps(d, ch) });
    } else if (status(ch.id) === 'completed') {
      completed.push(ch.title);
    }
  }
  for (const side of SIDE_QUESTS) {
    if (status(side.id) === 'active') {
      active.push({ label: MISSIONS_TEXT.side, title: side.title, steps: orderedSteps(d, side) });
    } else if (status(side.id) === 'completed') {
      completed.push(side.title);
    } else {
      pending.push({ title: side.title, hint: side.hint });
    }
  }
  return { active, pending, completed };
}
