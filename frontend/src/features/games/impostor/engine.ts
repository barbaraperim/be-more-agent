import {
  PERSONALITIES,
  impostorCandidates,
  impostorClue,
  initialSuspicion,
  innocentClue,
  npcGuess,
  npcVote,
  updateSuspicion,
} from './npcStrategy';
import { Rng } from './rng';
import {
  DEFAULT_GUESTS,
  seatPlayers,
  type Clue,
  type MatchOptions,
  type MatchSummary,
  type NpcId,
  type Phase,
  type PlayerId,
  type PrivateCard,
  type RoundState,
  type RoundSummary,
  type SuspicionTable,
  type WordEntry,
  must,
} from './types';
import { GENERIC_CLUES, availableWords, wordById, wordClue } from './wordBank';

export const ROUNDS_PER_MATCH = 3;
export const CLUE_PASSES = 2;
/** Rounds Luís must win for the match (and the mission). */
export const WINS_NEEDED = 2;

/**
 * One match of O Impostor do UBA, as pure logic: no Phaser, no save. The scene drives it phase
 * by phase (types.ts `Phase`), and a method called in the wrong phase throws, so the flow stays
 * explicit:
 *
 *   startRound → roles → showCards → private_card → nextTurn/say ×10 → clues_1, clues_2
 *   → openVote → vote → tally → reveal → (lastGuess → last_guess) → endRound → round_result
 *   (or match_result after the last round).
 *
 * Same seed, same choices → the same match (tests, `?seed=` in dev).
 */
export class ImpostorMatch {
  readonly rng: Rng;
  readonly rounds: RoundState[] = [];
  readonly summaries: RoundSummary[] = [];
  phase: Phase = 'init';
  /** Everyone at the table, in seat order; the NPCs are all but Luís. */
  readonly players: readonly PlayerId[];
  readonly npcs: readonly NpcId[];
  private readonly words: WordEntry[];
  private readonly firstSpeaker: number;
  private turn = 0;

  constructor(private readonly options: MatchOptions) {
    this.rng = new Rng(options.seed);
    this.players = seatPlayers(options.guests ?? DEFAULT_GUESTS);
    this.npcs = this.players.filter((p): p is NpcId => p !== 'luis');
    const total = options.rounds ?? ROUNDS_PER_MATCH;
    const pool = (options.wordIds ?? availableWords(false).map((w) => w.id))
      .map((id) => wordById(id))
      .filter((w): w is WordEntry => w !== undefined);
    if (pool.length === 0) throw new Error('no words to draw');
    // No word twice in a match (unless the pool is smaller than the match: tests only).
    const drawn = this.rng.shuffle(pool);
    this.words = Array.from({ length: total }, (_, i) => must(drawn[i % drawn.length], 'word'));
    this.firstSpeaker = this.rng.int(this.players.length);
  }

  get totalRounds(): number {
    return this.words.length;
  }

  get round(): RoundState {
    const r = this.rounds[this.rounds.length - 1];
    if (!r) throw new Error('no round started');
    return r;
  }

  get word(): WordEntry {
    return must(wordById(this.round.wordId), this.round.wordId);
  }

  get luisWins(): number {
    return this.summaries.filter((s) => s.luisWon).length;
  }

  get finished(): boolean {
    return this.phase === 'match_result';
  }

  private wordOf(id: string | null): WordEntry {
    return must(id ? wordById(id) : undefined, `word ${id}`);
  }

  private expect(...phases: Phase[]): void {
    if (!phases.includes(this.phase)) {
      throw new Error(`impostor: expected phase ${phases.join('/')}, got ${this.phase}`);
    }
  }

  // --- 1-3: round, roles, private cards ------------------------------------------------------

  /** Draws the round's word and impostor and deals the cards (phase `roles`). */
  startRound(): RoundState {
    this.expect('init', 'round_result');
    const index = this.rounds.length;
    const word = this.words[index];
    if (!word) throw new Error('the match is over');
    const impostor = this.drawImpostor();
    const players = this.players;
    const start = (this.firstSpeaker + index) % players.length;
    const order = players.map((_, i) => must(players[(start + i) % players.length], 'seat'));
    const cards = Object.fromEntries(
      players.map((p): [PlayerId, PrivateCard] => [
        p,
        p === impostor ? { role: 'impostor', word: null } : { role: 'investigador', word: word.id },
      ]),
    ) as Partial<Record<PlayerId, PrivateCard>>;
    const suspicion = Object.fromEntries(
      this.npcs.map((n) => [n, initialSuspicion(this.rng, PERSONALITIES[n], n, players)]),
    ) as RoundState['suspicion'];
    const round: RoundState = {
      index,
      wordId: word.id,
      impostor,
      players,
      order,
      cards,
      clues: [],
      suspicion,
      votes: {},
      accused: null,
      guess: null,
      winner: null,
    };
    this.rounds.push(round);
    this.turn = 0;
    this.phase = 'roles';
    return round;
  }

  private drawImpostor(): PlayerId {
    const forced = this.options.luisRole;
    if (forced === 'impostor') return 'luis';
    if (forced === 'investigador') return this.rng.pick(this.npcs);
    return this.rng.pick(this.players);
  }

  /** What one player may see. The scene only ever asks for Luís's. */
  card(player: PlayerId): PrivateCard {
    return must(this.round.cards[player], `card of ${player}`);
  }

  /** What an NPC thinks of the others (public clues only). */
  suspicionOf(npc: NpcId): SuspicionTable {
    return must(this.round.suspicion[npc], `suspicion of ${npc}`);
  }

  /** The private card is on screen (phase `private_card`). */
  showCards(): void {
    this.expect('roles');
    this.phase = 'private_card';
  }

  // --- 4-5: two passes of clues --------------------------------------------------------------

  /** Who speaks now, or null when both passes are over. */
  nextTurn(): { player: PlayerId; pass: number } | null {
    this.expect('private_card', 'clues_1', 'clues_2');
    const n = this.players.length;
    if (this.turn >= n * CLUE_PASSES) return null;
    const pass = Math.floor(this.turn / n) + 1;
    this.phase = pass === 1 ? 'clues_1' : 'clues_2';
    return { player: must(this.round.order[this.turn % n], 'speaker'), pass };
  }

  /** The NPC's clue, chosen only from what that NPC knows (its own card). */
  npcClue(npc: NpcId): Clue {
    const turn = this.nextTurn();
    if (turn?.player !== npc) throw new Error(`not ${npc}'s turn`);
    const card = this.card(npc);
    const p = PERSONALITIES[npc];
    if (card.role === 'impostor') return impostorClue(this.rng, p, this.round.clues);
    return innocentClue(this.rng, p, this.wordOf(card.word), this.round.clues, turn.pass);
  }

  /**
   * Luís's options, shuffled and unlabelled. Investigator: 3-4 of the word's clues from
   * different tiers. Impostor: generic and associative clues (the word is never used).
   */
  luisOptions(): Clue[] {
    const turn = this.nextTurn();
    if (turn?.player !== 'luis') throw new Error("not Luís's turn");
    const used = new Set(this.round.clues.map((c) => c.clue.text));
    const card = this.card('luis');
    if (card.role === 'investigador') {
      const w = this.wordOf(card.word);
      const fresh = (tier: keyof WordEntry['clues']) =>
        w.clues[tier].filter((t) => !used.has(t)).map((t) => wordClue(w, tier, t));
      const out: Clue[] = [];
      const tiers = [
        'especifica',
        'intermediaria',
        'sutil',
        this.rng.pick(['ambigua', 'enganosa'] as const),
      ] as const;
      for (const tier of tiers) {
        const options = fresh(tier);
        if (options.length) out.push(this.rng.pick(options));
      }
      // The table already said most of the word's clues: any left, then something vague.
      const rest = (Object.keys(w.clues) as (keyof WordEntry['clues'])[]).flatMap(fresh);
      for (const c of [...this.rng.shuffle(rest), ...this.rng.shuffle(GENERIC_CLUES)]) {
        if (out.length >= 3) break;
        if (!used.has(c.text) && !out.some((o) => o.text === c.text)) out.push(c);
      }
      return this.rng.shuffle(out);
    }
    const candidates = impostorCandidates(this.round.clues);
    const associated = candidates.filter((c) => c.clue.tier !== 'generica').slice(0, 6);
    const generic = candidates.filter((c) => c.clue.tier === 'generica');
    const out: Clue[] = [];
    for (const c of this.rng.shuffle(associated).slice(0, 2)) out.push(c.clue);
    for (const c of this.rng.shuffle(generic)) {
      if (out.length >= 4) break;
      out.push(c.clue);
    }
    return this.rng.shuffle(out);
  }

  /** Records the clue of whoever's turn it is; every NPC updates its suspicion. */
  say(player: PlayerId, clue: Clue): void {
    const turn = this.nextTurn();
    if (turn?.player !== player) throw new Error(`not ${player}'s turn`);
    const said = { player, clue, pass: turn.pass };
    this.round.clues.push(said);
    for (const npc of this.npcs) {
      const card = this.card(npc);
      updateSuspicion(this.rng, PERSONALITIES[npc], this.suspicionOf(npc), npc, said, {
        word: card.word ? this.wordOf(card.word) : null,
        said: this.round.clues,
      });
    }
    this.turn += 1;
  }

  // --- 6-7: vote and reveal ------------------------------------------------------------------

  /** The clues are over: the NPCs make up their minds (phase `vote`). */
  openVote(): void {
    this.expect('clues_2');
    if (this.turn < this.players.length * CLUE_PASSES) throw new Error('clues are not over');
    this.phase = 'vote';
    for (const npc of this.npcs) {
      this.round.votes[npc] = npcVote(this.rng, PERSONALITIES[npc], this.suspicionOf(npc), npc);
    }
  }

  vote(voter: PlayerId, target: PlayerId): void {
    this.expect('vote');
    if (voter === target) throw new Error('nobody votes for themselves');
    if (!this.players.includes(voter) || !this.players.includes(target)) {
      throw new Error(`${voter} or ${target} is not at the table`);
    }
    this.round.votes[voter] = target;
  }

  /** Votes per player, most first; ties keep the table order. */
  votes(): { player: PlayerId; count: number }[] {
    const counts = this.players.map((player) => ({
      player,
      count: Object.values(this.round.votes).filter((t) => t === player).length,
    }));
    return counts.filter((c) => c.count > 0).sort((a, b) => b.count - a.count);
  }

  /**
   * Counts the votes (phase `reveal`). The most voted is accused. A tie at the top is broken by
   * Luís's vote when it went to one of the tied players; otherwise nobody is accused (the table
   * could not agree, and the impostor slips away). Deterministic.
   */
  tally(): PlayerId | null {
    this.expect('vote');
    if (Object.keys(this.round.votes).length < this.players.length)
      throw new Error('votes missing');
    const counts = this.votes();
    const top = counts.filter((c) => c.count === counts[0]?.count).map((c) => c.player);
    const luisVote = this.round.votes.luis;
    const accused =
      top.length === 1 ? (top[0] ?? null) : luisVote && top.includes(luisVote) ? luisVote : null;
    this.round.accused = accused;
    this.phase = 'reveal';
    return accused;
  }

  // --- 8: the caught impostor's last chance --------------------------------------------------

  /** Whether the round goes to the last guess (the impostor was caught). */
  get impostorCaught(): boolean {
    return this.round.accused === this.round.impostor;
  }

  /** The word and its three alternatives, shuffled (phase `last_guess`). */
  lastGuessOptions(): WordEntry[] {
    this.expect('reveal', 'last_guess');
    if (!this.impostorCaught) throw new Error('the impostor was not caught');
    if (!this.round.guess) {
      const w = this.word;
      const ids = this.rng.shuffle([w.id, ...w.guesses]);
      this.round.guess = { options: ids, picked: null };
    }
    this.phase = 'last_guess';
    return this.round.guess.options.map((id) => this.wordOf(id));
  }

  /** The NPC impostor guesses from the public clues. */
  npcLastGuess(): WordEntry {
    const impostor = this.round.impostor;
    if (impostor === 'luis') throw new Error('Luís guesses for himself');
    return npcGuess(
      this.rng,
      PERSONALITIES[impostor],
      this.lastGuessOptions(),
      this.round.clues,
      impostor,
    );
  }

  /** Records the guess; true if it is the word. */
  guess(wordId: string): boolean {
    this.expect('last_guess');
    const g = must(this.round.guess, 'last guess');
    if (!g.options.includes(wordId)) throw new Error('not an option');
    g.picked = wordId;
    return wordId === this.round.wordId;
  }

  // --- 9-10: results ---------------------------------------------------------------------------

  endRound(): RoundSummary {
    this.expect('reveal', 'last_guess');
    const r = this.round;
    if (this.impostorCaught && r.guess?.picked == null)
      throw new Error('the last guess is missing');
    const guessed = r.guess?.picked === r.wordId;
    r.winner = !this.impostorCaught || guessed ? 'impostor' : 'investigadores';
    const sideWon = (p: PlayerId) => (r.winner === 'impostor') === (p === r.impostor);
    const summary: RoundSummary = {
      index: r.index,
      wordId: r.wordId,
      impostor: r.impostor,
      accused: r.accused,
      winner: r.winner,
      luisWon: sideWon('luis'),
      babiWon: sideWon('babi'),
    };
    this.summaries.push(summary);
    this.phase = this.summaries.length >= this.totalRounds ? 'match_result' : 'round_result';
    return summary;
  }

  summary(): MatchSummary {
    return {
      guests: this.options.guests ?? DEFAULT_GUESTS,
      rounds: [...this.summaries],
      luisWins: this.luisWins,
      luisWonMatch: this.luisWins >= WINS_NEEDED,
    };
  }
}
