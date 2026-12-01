import { CHAPTERS, type ChapterDefinition } from './chapters';
import { MAIN_QUEST } from './content';
import { chapterObjectivesMet } from './model';
import { WINE_QUEST } from './stories';
import type { SaveData } from '../state/save';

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

export interface MissionLog {
  active: Mission[];
  /** Titles of the finished chapters and quests, oldest first. */
  completed: string[];
}

interface QuestLike {
  id: string;
  title: string;
  objectives: Readonly<Record<string, string>>;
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
  const need = ch.need ?? ch.objectives.length;
  if (need < ch.objectives.length) {
    // Any `need` of them: all are shown (they are small things to do, in any order).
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
  if (status(WINE_QUEST.id) === 'active') {
    active.push({
      label: MISSIONS_TEXT.side,
      title: WINE_QUEST.title,
      steps: orderedSteps(d, WINE_QUEST),
    });
  } else if (status(WINE_QUEST.id) === 'completed') {
    completed.push(WINE_QUEST.title);
  }
  return { active, completed };
}
