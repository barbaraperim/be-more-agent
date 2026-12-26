import {
  EXPRESSION_LINES,
  LUIS_OUTFIT_SHEETS,
  PORTRAIT_SHEETS,
  PORTRAIT_SPEAKERS,
  type PortraitSheetId,
  type PortraitWho,
} from './content';

/** What the dialogue box draws beside a line: a sheet and its frame (the expression). */
export interface PortraitPick {
  sheet: PortraitSheetId;
  expression: string;
  frame: number;
}

export interface PortraitContext {
  /** Luís's current outfit id (null: his default look). */
  luisOutfit: string | null;
}

let byLine: Map<string, string> | null = null;

function lineKey(who: PortraitWho, text: string): string {
  return `${who}|${text.trim()}`;
}

function expressionIndex(): Map<string, string> {
  if (byLine) return byLine;
  byLine = new Map();
  for (const [who, lists] of Object.entries(EXPRESSION_LINES) as [
    PortraitWho,
    Record<string, readonly string[]>,
  ][]) {
    for (const [expression, lines] of Object.entries(lists)) {
      for (const line of lines) byLine.set(lineKey(who, line), expression);
    }
  }
  return byLine;
}

export function portraitWho(speaker: string): PortraitWho | null {
  return PORTRAIT_SPEAKERS[speaker.trim()] ?? null;
}

export function sheetFor(who: PortraitWho, speaker: string, ctx: PortraitContext): PortraitSheetId {
  if (who === 'babi') return 'babi';
  if (who === 'bmo') return 'bmo';
  if (speaker.trim() === 'Louis') return 'luis-louis';
  return LUIS_OUTFIT_SHEETS[ctx.luisOutfit ?? ''] ?? 'luis-finn';
}

export function expressionFor(who: PortraitWho, text: string): string {
  const listed = expressionIndex().get(lineKey(who, text));
  if (listed) return listed;
  if (who === 'bmo' && text.trim().endsWith('!')) return 'feliz';
  return 'normal';
}

/** The portrait for this speaker and line, or null (narration, everyone else). */
export function portraitFor(
  speaker: string,
  text: string,
  ctx: PortraitContext,
): PortraitPick | null {
  const who = portraitWho(speaker);
  if (!who) return null;
  const sheet = sheetFor(who, speaker, ctx);
  const expressions = PORTRAIT_SHEETS[sheet].expressions;
  const wanted = expressionFor(who, text);
  const frame = Math.max(0, expressions.indexOf(wanted));
  return { sheet, expression: expressions[frame] ?? 'normal', frame };
}
