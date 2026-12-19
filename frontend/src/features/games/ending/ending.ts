import { MILESTONES } from '../cartography/content';
import { authoredConnections } from '../cartography/hypotheses';
import { isLichDefeated, saveCheckpoint } from '../lich/encounter';
import { completeEvent, isEventDone, reachMilestone } from '../state/actions';
import type { SaveData } from '../state/save';

/**
 * The ending (docs/narrative-ending.md, docs/lich.md §2.4), as save state. Pure.
 *
 * After the Lich: the library aftermath (Babi, BMO's conclusion, the Rede de Afetos made
 * permanent), then the final message on BMO's face, then the post-game (the world stays open;
 * Chapter VI closes with BMO's post-game lines, its outro in
 * cartography/chapters.ts). Each step is resumable: closing the game
 * between them plays the missing step next time Luís is in the library.
 *
 * Saved only in the existing narrative section (no schema change):
 * - event `lich_resolvido`: the aftermath is done (also Chapter VI's last objective);
 * - milestone `rede_de_afetos`: the Projeto Cartografia is now the Rede de Afetos (stage 4);
 * - event `mensagem_final_vista`: the final message was shown (unlocks its replay);
 * - event `curiosidade_pos_jogo`: BMO's post-game remark about a new discovery was said.
 */

/** The scene that shows the final message (scenes/FinalMessageScene.ts). */
export const FINAL_MESSAGE_SCENE = 'final_message';

export interface FinalMessageInput {
  /** Watched again from BMO's menu (nothing is saved). */
  replay: boolean;
}

export const ENDING_EVENTS = {
  aftermath: 'lich_resolvido',
  messageViewed: 'mensagem_final_vista',
  postgameRemark: 'curiosidade_pos_jogo',
} as const;

export type EndingStage = 'none' | 'aftermath' | 'message' | 'postgame';

export function endingStage(d: Readonly<SaveData>): EndingStage {
  if (!isLichDefeated(d)) return 'none';
  if (!isEventDone(d, ENDING_EVENTS.aftermath)) return 'aftermath';
  if (!isEventDone(d, ENDING_EVENTS.messageViewed)) return 'message';
  return 'postgame';
}

/**
 * The aftermath is done: one atomic change, idempotent (a second call changes nothing):
 * the event that ends Chapter VI's last objective, the permanent Rede de Afetos, and the
 * encounter's last checkpoint.
 */
export function completeAftermath(d: SaveData): boolean {
  if (!isLichDefeated(d)) return false;
  const a = completeEvent(d, ENDING_EVENTS.aftermath);
  const b = reachMilestone(d, MILESTONES.network);
  const c = saveCheckpoint(d, 'completed');
  return a || b || c;
}

export function markMessageViewed(d: SaveData): boolean {
  return completeEvent(d, ENDING_EVENTS.messageViewed);
}

/** The final message can be watched again from BMO's menu once it was shown. */
export function canReplayEnding(d: Readonly<SaveData>): boolean {
  return isEventDone(d, ENDING_EVENTS.messageViewed);
}

/** BMO's post-game remark, once, the first time something new is found after the ending. */
export function shouldRemarkPostgame(d: Readonly<SaveData>, newNodes: number): boolean {
  return (
    newNodes > 0 && endingStage(d) === 'postgame' && !isEventDone(d, ENDING_EVENTS.postgameRemark)
  );
}

export function markPostgameRemark(d: SaveData): boolean {
  return completeEvent(d, ENDING_EVENTS.postgameRemark);
}

export const ENDING_TEXT = {
  /** The library after the chamber: a quiet moment first. */
  babi: ['Bom...', 'Acho que essa foi a visita mais estranha que já fiz a uma biblioteca.'],
  bmo: [
    'Projeto Cartografia concluído!',
    'Ou talvez não.',
    'BMO começou este projeto para compreender o mundo.',
    'BMO achava que, com registros suficientes, encontraria uma explicação completa.',
    'Depois, BMO procurou o centro de todas as conexões.',
    'Depois, uma conexão mais importante que as outras.',
    'BMO não encontrou nenhuma dessas coisas.',
    'Mas encontrou muitas outras.',
    'Talvez afeto seja algo que acontece entre as coisas. E entre as pessoas.',
    // The last line (Luís's own lines are mentioned before it): no universal explanation,
    // the way the Lich would want one; the project stays open (anomalies/, docs/lich.md §7).
    'BMO gostaria de continuar o projeto. Mesmo sem saber onde ele termina.',
  ],
  /** Before BMO's last line, only when Luís drew connections himself (Hipóteses Cartográficas). */
  bmoHypotheses: [
    'BMO revisou todos os registros.',
    'Algumas ligações foram encontradas por BMO.',
    'Outras foram desenhadas por você.',
    'BMO não teria chegado a esta rede sozinho.',
    'Talvez isso também seja uma descoberta.',
  ],
  newDiscovery: 'Nova descoberta',
  networkName: 'Rede de Afetos',
  /** Before the message. */
  epilogue: ['Ah! BMO quase esqueceu!', 'A Princesa Babi deixou uma mensagem para você.'],
  /** The first new discovery after the ending. */
  postgameRemark: [
    'BMO achava que tinha terminado o mapa.',
    'Mas parece que mapas de afetos nunca ficam completamente prontos!',
  ],
  /** BMO's menu item that replays the message (only after it was shown). */
  replayLabel: 'Mensagem',
} as const;

/** BMO's conclusion in the library: with Luís's own lines, BMO mentions them before its last line. */
export function aftermathLines(d: Readonly<SaveData>): string[] {
  const lines = [...ENDING_TEXT.bmo];
  if (authoredConnections(d).length === 0) return lines;
  const last = lines.pop();
  return [...lines, ...ENDING_TEXT.bmoHypotheses, ...(last ? [last] : [])];
}
