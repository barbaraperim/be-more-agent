import { describe, expect, it } from 'vitest';
import { CHAPTERS } from '../cartography/chapters';
import { MILESTONES, STORY } from '../cartography/content';
import {
  activate,
  chapterMission,
  closeChapter,
  closePrologue,
  completeChapterObjective,
  currentChapter,
  nextChapterStep,
  projectTitle,
  stage,
  startChapter,
} from '../cartography/model';
import { DATE_NIGHT, WINE_QUEST } from '../cartography/stories';
import { registerCat } from '../catedex/model';
import {
  completeAftermath,
  endingStage,
  markMessageViewed,
  shouldRemarkPostgame,
} from '../ending/ending';
import {
  PHASES,
  PHASE_ORDER,
  entryPhase,
  isLichDefeated,
  markStarted,
  saveCheckpoint,
} from '../lich/encounter';
import { markLichDefeated } from '../lich/finale';
import { completeEvent } from '../state/actions';
import { emptySave, parseSave, type SaveData } from '../state/save';
import { noticeLibraryStrangeness } from '../unesp/dungeon';
import {
  recordMural,
  registerIllustration,
  restoreDrawing,
  showIllustration,
} from '../unesp/enchiridion';
import { adventureSummary } from './summary';

/**
 * The whole campaign at the model level (final QA): a new save to the post-game, every step
 * through the functions the scenes call, with a save → load after each one (the game can be
 * closed anywhere). Not a playthrough of the scenes: the browser QA covers those.
 */

const at = '2026-12-01T12:00:00.000Z';

function reload(d: SaveData): SaveData {
  return parseSave(JSON.parse(JSON.stringify(d)));
}

function place(d: SaveData, id: string): void {
  d.exploration.locations[id] ??= {
    at,
    order: Object.keys(d.exploration.locations).length + 1,
    revealed: true,
  };
}

function babiDid(d: SaveData, ...conversations: string[]): void {
  d.npcs.babi = { met: true, conversations, flags: [] } as never;
}

/**
 * Runs every chapter step that is due, in order, as ExplorationScene's story beat does (the
 * pending final message comes first there: Chapter VI's last lines never precede it).
 */
function advance(d: SaveData): string[] {
  const steps: string[] = [];
  for (let guard = 0; guard < 40 && endingStage(d) !== 'message'; guard++) {
    const step = nextChapterStep(d);
    if (!step) break;
    if (step.kind === 'start') startChapter(d, step.chapter);
    else if (step.kind === 'objective') completeChapterObjective(d, step.chapter, step.objective);
    else closeChapter(d, step.chapter);
    steps.push(`${step.kind}:${step.kind === 'objective' ? step.objective.id : step.chapter.id}`);
  }
  return steps;
}

/** Whenever a chapter is open and nothing is due, the mission log says what to do next. */
function expectGuidance(d: SaveData): void {
  if (currentChapter(d) && endingStage(d) === 'none' && nextChapterStep(d) === null)
    expect(chapterMission(d)).toBeTruthy();
}

describe('campaign: a new save to the post-game (model level)', () => {
  it('has no softlock, no circular dependency and survives a reload at every step', () => {
    let d = emptySave(new Date(at));
    const step = (fn: (d: SaveData) => void): string[] => {
      fn(d);
      const steps = advance(d);
      d = reload(d);
      expectGuidance(d);
      // A reload never makes a step due again (nothing is counted twice).
      expect(advance(reload(d))).toEqual([]);
      return steps;
    };

    // Prologue: BMO wakes up, the cats' phenomenon, then Babi calls.
    expect(
      step((d) => {
        place(d, 'luis_apartment');
        activate(d);
      }),
    ).toEqual([]);
    expect(adventureSummary(d).campaign).toBe('in_progress');
    step((d) => {
      completeEvent(d, STORY.firstPhenomenon, at);
      registerCat(d, 'tocheco', 'phenomenon', new Date(at));
    });
    step((d) => {
      completeEvent(d, STORY.babiCall, at);
      closePrologue(d);
    });
    expect(d.narrative.milestones).toContain(MILESTONES.prologue);

    // Golden Park: Chapter II opens (Tocheco is Luís's own cat: not one of its objectives).
    expect(
      step((d) => {
        place(d, 'babi_apartment');
        completeEvent(d, STORY.babiVisited, at);
      }),
    ).toEqual(['start:pequenas_coisas']);
    expect(d.quests.pequenas_coisas?.completedObjectives).toEqual([]);
    expect(step((d) => void registerCat(d, 'sirius', 'interact', new Date(at)))).toEqual([
      'objective:gato',
    ]);

    // Out of order: during Chapter II he goes to the Villa (wine, Goethe), learns a recipe
    // and shares a meal. Nothing of that is lost or asked again later.
    expect(
      step((d) => {
        place(d, 'villa_borghese');
        completeEvent(d, WINE_QUEST.events.wine, at);
        completeEvent(d, WINE_QUEST.events.goethe, at);
        d.restaurant.recipes.ceviche = { learned: true, timesCooked: 1 } as never;
        completeEvent(d, 'shared_meal_first', at);
      }),
    ).toEqual([]);
    expect(currentChapter(d)?.id).toBe('pequenas_coisas');

    step((d) => babiDid(d, 'activity_dance_together_uba'));
    step((d) => babiDid(d, 'activity_dance_together_uba', 'activity_listen_music'));
    // Closing Chapter II opens III, already done (start, its three objectives, the end),
    // and IV with what is already done counted (the recipe and the meal).
    const afterGi = step((d) => void completeEvent(d, 'gi_conquistada', at));
    expect(afterGi.slice(0, 2)).toEqual(['objective:gi', 'end:pequenas_coisas']);
    expect(afterGi).toContain('end:cidade_dentro_de_outra');
    expect(afterGi).toContain('start:receita_para_dois');
    expect(currentChapter(d)?.id).toBe('receita_para_dois');

    // Chapter IV: the date at the Peruvian restaurant.
    expect(step((d) => void completeEvent(d, DATE_NIGHT.event, at))).toContain(
      'end:receita_para_dois',
    );
    expect(currentChapter(d)?.id).toBe('mesa_de_suspeitos');

    // Chapter V: O Impostor do UBA.
    step((d) => void completeEvent(d, 'impostor_partida', at));
    step((d) => void completeEvent(d, 'impostor_vitoria', at));
    expect(step((d) => void completeEvent(d, 'cerveja_com_babi', at))).toEqual([
      'objective:cerveja',
      'end:mesa_de_suspeitos',
      'start:conhecimentos_proibidos',
    ]);

    // Chapter VI: straight into the library from the street (never the campus zone).
    expect(step((d) => place(d, 'unesp_library'))).toEqual(['objective:unesp']);
    step((d) => void noticeLibraryStrangeness(d));
    step((d) => void registerIllustration(d));
    step((d) => void showIllustration(d));
    step((d) => void recordMural(d));
    expect(step((d) => void restoreDrawing(d))).toEqual(['objective:passagem']);
    expect(d.library.dungeonUnlocked).toBe(true);
    expect(currentChapter(d)?.id).toBe('conhecimentos_proibidos');

    // The Lich: each safe point survives closing the game.
    step((d) => void markStarted(d));
    expect(entryPhase(d)).toBe('intro');
    for (const phase of PHASE_ORDER.filter((p) => PHASES[p].checkpoint && p !== 'aftermath')) {
      if (phase === 'completed') break;
      step((d) => void saveCheckpoint(d, phase));
      expect(entryPhase(d)).toBe(phase);
    }
    expect(step((d) => void markLichDefeated(d))).toEqual([]);
    expect(isLichDefeated(d)).toBe(true);
    expect(endingStage(d)).toBe('aftermath');
    expect(adventureSummary(d).campaign).toBe('lich_defeated');

    // The aftermath, then the final message: only then does Chapter VI close.
    expect(step((d) => void completeAftermath(d))).toEqual([]);
    expect(projectTitle(d)).toBe('Rede de Afetos');
    expect(stage(d)).toBe(4);
    expect(endingStage(d)).toBe('message');
    expect(step((d) => void markMessageViewed(d))).toEqual([
      'objective:lich',
      'end:conhecimentos_proibidos',
    ]);

    // Post-game: nothing left to do, nothing taken away, exploring goes on.
    expect(endingStage(d)).toBe('postgame');
    expect(currentChapter(d)).toBeNull();
    expect(adventureSummary(d).campaign).toBe('ended');
    expect(Object.values(d.quests).filter((q) => q.status === 'failed')).toEqual([]);
    for (const ch of CHAPTERS) expect(d.quests[ch.id]?.status).toBe('completed');
    step((d) => place(d, 'peruvian_restaurant'));
    expect(shouldRemarkPostgame(d, 1)).toBe(true);
  });
});
