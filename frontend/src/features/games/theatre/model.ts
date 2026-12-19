import type { Direction } from '../overworld/world';
import {
  EVIDENCE,
  EVIDENCE_ORDER,
  LOUIS_OUTFIT,
  TICKET,
  TRIAL_ROUNDS,
  type EndingId,
  type EvidenceId,
  type RoundId,
  type TrialRound,
} from './content';

/**
 * "Entrevista com Luís, o Vampiro" (docs/theatre.md): the mission's save section and its pure
 * logic: the current attempt's evidence, the trial's record, which ending, and the rewards
 * (granted once). No Phaser here, so all of it is unit-tested (theatre.test.ts).
 */

// --- save -----------------------------------------------------------------------------------

/** Where Luís was, and how he was dressed, when the show began: restored at the end. */
export interface TheatreReturn {
  scene: string;
  x: number;
  y: number;
  facing: Direction;
  outfit: string | null;
  accessories: Record<string, boolean>;
}

/** One visit to the theatre: the evidence found so far. Cleared when the show ends. */
export interface TheatreAttempt {
  startedAt: string;
  evidence: EvidenceId[];
  /** Talks per character this visit (their next line). */
  talks: Record<string, number>;
  /** Saw himself in the mirror (the mission's title card). */
  mirror: boolean;
}

/** What the trial recorded: contradictions found and every decision, in order. */
export interface TrialRecord {
  ending: EndingId;
  contradictions: RoundId[];
  decisions: string[];
}

export interface TheatreSave {
  /** Luís turned Lestat down at least once. */
  refused: boolean;
  attempt: TheatreAttempt | null;
  returnTo: TheatreReturn | null;
  /** Ending id → when it was first reached. */
  endings: Partial<Record<EndingId, string>>;
  lastEnding: EndingId | null;
  completions: number;
  /** Reward ids already given: never twice. */
  rewardsGranted: string[];
  lastRun: TrialRecord | null;
  /** Babi asked where he was (once). */
  babiTold: boolean;
  /** Back from the show: the return scene says "Que rolê estranho" and shows the rewards. */
  afterShow: { ending: EndingId; rewarded: ('ticket' | 'outfit')[] } | null;
}

export function emptyTheatre(): TheatreSave {
  return {
    refused: false,
    attempt: null,
    returnTo: null,
    endings: {},
    lastEnding: null,
    completions: 0,
    rewardsGranted: [],
    lastRun: null,
    babiTold: false,
    afterShow: null,
  };
}

const ENDING_IDS: readonly EndingId[] = ['tragedia', 'rebeliao', 'meu_nome'];
const ROUND_IDS: readonly RoundId[] = TRIAL_ROUNDS.map((r) => r.id);
const FACINGS: readonly Direction[] = ['up', 'down', 'left', 'right'];
const ID = /^[a-z0-9_]{1,64}$/;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
const iso = (v: unknown): string | null =>
  typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const ids = <T extends string>(v: unknown, known: readonly T[]): T[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is T => known.includes(x as T)))] : [];
const isEnding = (v: unknown): v is EndingId => ENDING_IDS.includes(v as EndingId);

function parseReturn(v: unknown): TheatreReturn | null {
  const e = obj(v);
  const x = num(e.x);
  const y = num(e.y);
  if (typeof e.scene !== 'string' || !ID.test(e.scene) || x === null || y === null) return null;
  const accessories: Record<string, boolean> = {};
  for (const [k, a] of Object.entries(obj(e.accessories))) {
    if (ID.test(k) && typeof a === 'boolean') accessories[k] = a;
  }
  return {
    scene: e.scene,
    x: Math.round(x),
    y: Math.round(y),
    facing: FACINGS.includes(e.facing as Direction) ? (e.facing as Direction) : 'down',
    outfit: typeof e.outfit === 'string' && ID.test(e.outfit) ? e.outfit : null,
    accessories,
  };
}

function parseAttempt(v: unknown): TheatreAttempt | null {
  if (!v || typeof v !== 'object') return null;
  const e = obj(v);
  const talks: Record<string, number> = {};
  for (const [k, n] of Object.entries(obj(e.talks))) {
    const c = num(n);
    if (ID.test(k) && c !== null && c > 0) talks[k] = Math.min(99, Math.floor(c));
  }
  return {
    startedAt: iso(e.startedAt) ?? new Date(0).toISOString(),
    evidence: ids(e.evidence, EVIDENCE_ORDER),
    talks,
    mirror: e.mirror === true,
  };
}

function parseRecord(v: unknown): TrialRecord | null {
  const e = obj(v);
  if (!isEnding(e.ending)) return null;
  return {
    ending: e.ending,
    contradictions: ids(e.contradictions, ROUND_IDS),
    decisions: Array.isArray(e.decisions)
      ? e.decisions.filter((d): d is string => typeof d === 'string' && d.length < 64).slice(0, 40)
      : [],
  };
}

/** Normalises the section (unknown or broken parts fall back to empty, never throw). */
export function parseTheatre(raw: unknown): TheatreSave {
  const e = obj(raw);
  const endings: Partial<Record<EndingId, string>> = {};
  for (const [k, at] of Object.entries(obj(e.endings))) {
    const when = iso(at);
    if (isEnding(k) && when) endings[k] = when;
  }
  const completions = num(e.completions);
  return {
    refused: e.refused === true,
    attempt: parseAttempt(e.attempt),
    returnTo: parseReturn(e.returnTo),
    endings,
    lastEnding: isEnding(e.lastEnding) ? e.lastEnding : null,
    // A save with endings has at least that many completions.
    completions: Math.max(
      completions !== null && completions > 0 ? Math.floor(completions) : 0,
      Object.keys(endings).length,
    ),
    rewardsGranted: Array.isArray(e.rewardsGranted)
      ? [
          ...new Set(
            e.rewardsGranted.filter((r): r is string => typeof r === 'string' && ID.test(r)),
          ),
        ]
      : [],
    lastRun: parseRecord(e.lastRun),
    babiTold: e.babiTold === true,
    afterShow: parseAfterShow(e.afterShow),
  };
}

function parseAfterShow(v: unknown): TheatreSave['afterShow'] {
  const e = obj(v);
  if (!isEnding(e.ending)) return null;
  return { ending: e.ending, rewarded: ids(e.rewarded, ['ticket', 'outfit'] as const) };
}

/** The parts of SaveData the mission reads and writes (kept narrow for the tests). */
export interface TheatreHost {
  theatre: TheatreSave;
  inventory: { items: string[] };
  player: {
    outfit: string | null;
    accessories: Partial<Record<string, boolean>>;
    unlockedOutfits: string[];
  };
  position: { scene: string; x: number; y: number; facing: Direction } | null;
}

// --- the mission's state ------------------------------------------------------------------------

/** Luís has seen the show at least once (Lestat greets him as an old friend). */
export function hasSeenShow(d: Readonly<TheatreHost>): boolean {
  return d.theatre.completions > 0;
}

/** The ticket opens the theatre's door in the bosque. */
export function hasTicket(d: Readonly<TheatreHost>): boolean {
  return d.inventory.items.includes(TICKET.id);
}

/**
 * Lestat's invitation accepted: the ticket, once (it is no longer a reward of the show). True
 * when it is new.
 */
export function grantTicket(d: TheatreHost): boolean {
  const t = d.theatre;
  if (!t.rewardsGranted.includes(TICKET.id)) t.rewardsGranted.push(TICKET.id);
  if (d.inventory.items.includes(TICKET.id)) return false;
  d.inventory.items.push(TICKET.id);
  return true;
}

export function endingsSeen(d: Readonly<TheatreHost>): EndingId[] {
  return ENDING_IDS.filter((e) => d.theatre.endings[e] !== undefined);
}

/** Begins a visit: fresh evidence, and where to come back to. */
export function startAttempt(d: TheatreHost, from: TheatreReturn, at: string): void {
  d.theatre.attempt = { startedAt: at, evidence: [], talks: {}, mirror: false };
  d.theatre.returnTo = { ...from, accessories: { ...from.accessories } };
}

/** A visit with no attempt (a dev link): one is opened. With no `returnTo`, the show ends at
 * the UBA's courtyard. */
export function ensureAttempt(d: TheatreHost, at: string): TheatreAttempt {
  d.theatre.attempt ??= { startedAt: at, evidence: [], talks: {}, mirror: false };
  return d.theatre.attempt;
}

/** Adds a piece of evidence to this visit. False if it was already there. */
export function collectEvidence(d: TheatreHost, id: EvidenceId): boolean {
  const a = d.theatre.attempt;
  if (!a || a.evidence.includes(id)) return false;
  a.evidence.push(id);
  // Keep the case file in the story's order.
  a.evidence.sort((x, y) => EVIDENCE_ORDER.indexOf(x) - EVIDENCE_ORDER.indexOf(y));
  return true;
}

export function hasEvidence(d: Readonly<TheatreHost>, id: EvidenceId): boolean {
  return d.theatre.attempt?.evidence.includes(id) ?? false;
}

/** Which talk a character is on (and moves to the next; the last one repeats). */
export function nextTalk(d: TheatreHost, who: string, count: number): number {
  const a = d.theatre.attempt;
  const n = a?.talks[who] ?? 0;
  if (a) a.talks[who] = n + 1;
  return Math.min(n, count - 1);
}

/** How menacing the theatre looks (0..1): it darkens as Luís finds out what is going on. */
export function menace(evidence: readonly EvidenceId[]): number {
  const useful = evidence.filter((e) => !EVIDENCE[e].optional).length;
  return Math.min(1, useful / 7);
}

// --- the trial ----------------------------------------------------------------------------------

export type Presentation = 'correct' | 'wrong' | 'silent';

/** At least this many of the four contradictions turn the audience (Final II). */
export const SUPPORT_NEEDED = 3;

/** The round where the Carta da Desconfiança opens a question: Armand only watches. */
export const BLUFF_ROUND: RoundId = 'armand';
const BLUFF_DECISION = 'blefe';

/** The trial (as recorded) recognized the bluff. */
export function recordHasBluff(record: Readonly<TrialRecord>): boolean {
  return record.decisions.includes(`${BLUFF_ROUND}:${BLUFF_DECISION}`);
}

export type IdentityOption = 'accept' | 'defend' | 'portrait' | 'page' | 'leave';

/**
 * The trial's record: one presentation per round (a wrong piece or silence loses that
 * contradiction), then Lestat's question. Never shows a score.
 */
export class Trial {
  readonly contradictions: RoundId[] = [];
  readonly decisions: string[] = [];
  private readonly shown = new Set<'portrait' | 'page'>();
  private leaveTried = false;

  constructor(readonly evidence: readonly EvidenceId[]) {}

  /** Evidence that can be presented: only what was found. */
  get caseFile(): readonly EvidenceId[] {
    return this.evidence;
  }

  press(round: TrialRound): void {
    this.decisions.push(`${round.id}:questionar`);
  }

  /**
   * The Carta da Desconfiança's question (docs/discoveries.md): reading the witness like an
   * impostor at the UBA table. Once per trial, only in `BLUFF_ROUND`. It is not a
   * contradiction and changes no ending: only what is said, and what Lestat remembers.
   */
  recognizeBluff(round: TrialRound): boolean {
    if (round.id !== BLUFF_ROUND || this.bluffRecognized) return false;
    this.decisions.push(`${round.id}:${BLUFF_DECISION}`);
    return true;
  }

  get bluffRecognized(): boolean {
    return this.decisions.includes(`${BLUFF_ROUND}:${BLUFF_DECISION}`);
  }

  present(round: TrialRound, id: EvidenceId | null): Presentation {
    if (id === null) {
      this.decisions.push(`${round.id}:calado`);
      return 'silent';
    }
    if (!this.evidence.includes(id)) throw new Error(`"${id}" was not found in this visit`);
    this.decisions.push(`${round.id}:${id}`);
    if (id !== round.answer) return 'wrong';
    if (!this.contradictions.includes(round.id)) this.contradictions.push(round.id);
    return 'correct';
  }

  get support(): number {
    return this.contradictions.length;
  }

  /** Lestat's question: the choices open right now. */
  identityOptions(): IdentityOption[] {
    const out: IdentityOption[] = ['accept', 'defend'];
    if (this.evidence.includes('retrato_louis') && !this.shown.has('portrait'))
      out.push('portrait');
    if (this.evidence.includes('pagina_rasgada') && !this.shown.has('page')) out.push('page');
    // Leaving needs the page; after hesitating once, it needs the portrait too.
    if (this.shown.has('page') && (!this.leaveTried || this.confronted)) out.push('leave');
    return out;
  }

  /** Records a choice. `leave` without having said who he is only bounces (once). */
  choose(option: IdentityOption): 'ending' | 'continue' | 'unsure' {
    this.decisions.push(`identidade:${option}`);
    if (option === 'portrait' || option === 'page') {
      this.shown.add(option);
      return 'continue';
    }
    if (option === 'leave' && !this.confronted) {
      this.leaveTried = true;
      return 'unsure';
    }
    return 'ending';
  }

  /** He showed Lestat the portrait: "Eu sou Luís Argeu". */
  get confronted(): boolean {
    return this.shown.has('portrait');
  }

  /** What "Continuar defendendo" leads to. */
  defense(): 'no_support' | 'no_key' | 'key' {
    if (this.support < SUPPORT_NEEDED) return 'no_support';
    return this.evidence.includes('chave_emergencia') ? 'key' : 'no_key';
  }

  record(ending: EndingId): TrialRecord {
    return { ending, contradictions: [...this.contradictions], decisions: [...this.decisions] };
  }
}

/**
 * The ending for a final choice. `helped` is Luís's answer to Claudia ("Mostrar a chave"),
 * asked only when the defense has support and the key.
 */
export function endingFor(trial: Trial, option: IdentityOption, helped = false): EndingId {
  if (option === 'leave' && trial.confronted) return 'meu_nome';
  if (option === 'defend' && trial.defense() === 'key' && helped) return 'rebeliao';
  return 'tragedia';
}

// --- the end of the show ----------------------------------------------------------------------

export interface FinishResult {
  /** The first time this ending was reached. */
  newEnding: boolean;
  /** The first ending ever. */
  firstCompletion: boolean;
  /** Rewards granted now: `outfit` (never twice); `ticket` only for a save that came in
   * without one (Lestat gives it before the show). */
  rewarded: ('ticket' | 'outfit')[];
  /** Where Luís goes back to. */
  returnTo: TheatreReturn | null;
}

/**
 * Ends the show: records the ending and the trial, grants the rewards once, clears the visit's
 * evidence, puts Luís's clothes and position back. Idempotent for the rewards.
 */
export function finishShow(d: TheatreHost, record: TrialRecord, at: string): FinishResult {
  const t = d.theatre;
  const newEnding = t.endings[record.ending] === undefined;
  if (newEnding) t.endings[record.ending] = at;
  const firstCompletion = t.completions === 0;
  t.completions += 1;
  t.lastEnding = record.ending;
  t.lastRun = record;
  const rewarded: FinishResult['rewarded'] = [];
  if (!t.rewardsGranted.includes(TICKET.id)) {
    t.rewardsGranted.push(TICKET.id);
    if (!d.inventory.items.includes(TICKET.id)) d.inventory.items.push(TICKET.id);
    rewarded.push('ticket');
  }
  if (!t.rewardsGranted.includes(LOUIS_OUTFIT.id)) {
    t.rewardsGranted.push(LOUIS_OUTFIT.id);
    if (!d.player.unlockedOutfits.includes(LOUIS_OUTFIT.id))
      d.player.unlockedOutfits.push(LOUIS_OUTFIT.id);
    rewarded.push('outfit');
  }
  const returnTo = t.returnTo;
  if (returnTo) {
    if (returnTo.outfit) d.player.outfit = returnTo.outfit;
    d.player.accessories = { ...returnTo.accessories };
    d.position = { scene: returnTo.scene, x: returnTo.x, y: returnTo.y, facing: returnTo.facing };
  }
  t.attempt = null;
  t.returnTo = null;
  t.afterShow = { ending: record.ending, rewarded: [...rewarded] };
  return { newEnding, firstCompletion, rewarded, returnTo };
}
