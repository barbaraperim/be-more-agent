/**
 * O Impostor do UBA: shared types. Pure data, no Phaser (docs/impostor.md).
 *
 * Five players around a table at the UBA. Each round a secret word is drawn; four players get
 * it, one (the impostor) only learns their role. Two passes of clues, then everyone votes.
 * A match is three independent rounds.
 */

/**
 * Who can sit at the table. Luís and Babi always play; three guests fill the other chairs,
 * drawn each match from the students and the friends (guests.ts). Lestat only comes when
 * Luís is dressed as a vampire.
 */
export const GUEST_IDS = [
  'psicologia',
  'filosofia',
  'vampiro',
  'annie',
  'vic',
  'belly',
  'lestat',
] as const;
export type GuestId = (typeof GUEST_IDS)[number];
export type PlayerId = 'luis' | 'babi' | GuestId;
export type NpcId = Exclude<PlayerId, 'luis'>;
export type Guests = readonly [GuestId, GuestId, GuestId];

/** The table before the friends joined (tests, and the default). */
export const DEFAULT_GUESTS: Guests = ['psicologia', 'filosofia', 'vampiro'];

/** The five chairs, clockwise from Luís: left guest, Babi, top-right guest, right guest. */
export function seatPlayers(guests: Guests): readonly PlayerId[] {
  return ['luis', guests[0], 'babi', guests[1], guests[2]];
}

export type WordCategory =
  | 'psicologia'
  | 'cinema_teatro'
  | 'musica'
  | 'literatura'
  | 'gastronomia'
  | 'gatos'
  | 'vampiros'
  | 'lugares'
  | 'hora_de_aventura'
  | 'cotidiano';

/** How much a clue gives away. */
export type ClueTier = 'sutil' | 'intermediaria' | 'especifica' | 'ambigua' | 'enganosa';
export const CLUE_TIERS: readonly ClueTier[] = [
  'sutil',
  'intermediaria',
  'especifica',
  'ambigua',
  'enganosa',
];

/** A clue as said at the table. `tags` are the themes it evokes (public: anyone can read them). */
export interface Clue {
  text: string;
  tags: readonly string[];
  /** Where it came from: one of the word's tiers, or the impostor's generic bank. */
  tier: ClueTier | 'generica';
}

export interface WordEntry {
  id: string;
  word: string;
  category: WordCategory;
  /** Themes of the word (what a clue "about it" tends to evoke). */
  tags: readonly string[];
  clues: Readonly<Record<ClueTier, readonly string[]>>;
  /** Themes its misleading clues evoke instead (they point a little elsewhere). */
  mislead: readonly string[];
  /** Three other word ids: with the word itself, the impostor's last-chance options. */
  guesses: readonly [string, string, string];
  /** 'postgame': only after the main story ends (keeps a word from spoiling the ending). */
  unlock?: 'postgame';
}

export type Role = 'impostor' | 'investigador';

/** A value the rules guarantee (an index in range, a known id); throws if that ever breaks. */
export function must<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`impostor: missing ${what}`);
  return value;
}

/**
 * How an NPC plays, every value in [0, 1]. Configurable per character (npcStrategy.ts).
 * - deduction: reads clues well (less noise when judging a clue).
 * - bluff: as impostor, picks clues that blend in; lies with a straight face.
 * - specificity: as innocent, gives more revealing clues.
 * - distrust: suspects everyone a bit (a higher baseline).
 * - error: chance of a plain mistake (a bad read, a careless clue).
 * - confidence: commits to the top suspect instead of hedging between close ones.
 */
export interface Personality {
  deduction: number;
  bluff: number;
  specificity: number;
  distrust: number;
  error: number;
  confidence: number;
}

/** The match's phases, in order (8 only happens when the impostor is caught). */
export type Phase =
  | 'init'
  | 'roles'
  | 'private_card'
  | 'clues_1'
  | 'clues_2'
  | 'vote'
  | 'reveal'
  | 'last_guess'
  | 'round_result'
  | 'match_result';

export interface SaidClue {
  player: PlayerId;
  clue: Clue;
  /** 1 or 2. */
  pass: number;
}

/** What one player knows privately in a round. Never read across players. */
export interface PrivateCard {
  role: Role;
  /** The secret word, only for the investigators. */
  word: string | null;
}

/** Suspicion (0..1) an NPC holds about each other player, built from public clues only. */
export type SuspicionTable = Partial<Record<PlayerId, number>>;

export interface RoundState {
  index: number;
  wordId: string;
  impostor: PlayerId;
  /** Everyone at the table, in seat order (seatPlayers). */
  players: readonly PlayerId[];
  /** Clockwise from the round's first speaker. */
  order: readonly PlayerId[];
  cards: Readonly<Partial<Record<PlayerId, PrivateCard>>>;
  clues: SaidClue[];
  suspicion: Partial<Record<NpcId, SuspicionTable>>;
  votes: Partial<Record<PlayerId, PlayerId>>;
  accused: PlayerId | null;
  /** The impostor's last chance, when caught. */
  guess: { options: readonly string[]; picked: string | null } | null;
  winner: 'impostor' | 'investigadores' | null;
}

export interface MatchOptions {
  seed: number;
  /** The three guests (default: the three students). */
  guests?: Guests;
  /** Dev / tests: force Luís's role in every round. */
  luisRole?: Role;
  /** Words that may be drawn (default: every word available now). */
  wordIds?: readonly string[];
  rounds?: number;
}

export interface RoundSummary {
  index: number;
  wordId: string;
  impostor: PlayerId;
  accused: PlayerId | null;
  winner: 'impostor' | 'investigadores';
  luisWon: boolean;
  babiWon: boolean;
}

export interface MatchSummary {
  guests: Guests;
  rounds: RoundSummary[];
  luisWins: number;
  /** Luís won at least two of the three rounds (the mission's goal). */
  luisWonMatch: boolean;
}
