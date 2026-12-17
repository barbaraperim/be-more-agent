import type { Rng } from './rng';
import type {
  Clue,
  ClueTier,
  NpcId,
  Personality,
  PlayerId,
  SaidClue,
  SuspicionTable,
  WordEntry,
} from './types';
import { must } from './types';
import { GENERIC_CLUES, cluesByTag, wordClue } from './wordBank';

/**
 * How the NPCs play: rules and weighted chances, no language model. Every function here gets
 * only what that NPC may know: an investigator gets the word, an impostor never does (its
 * functions do not even take it), and nobody gets the other players' cards.
 */

/** Per character; tune here. Babi: competitive, a good bluffer, hard to fool, not infallible. */
export const PERSONALITIES: Readonly<Record<NpcId, Personality>> = {
  babi: {
    deduction: 0.8,
    bluff: 0.85,
    specificity: 0.45,
    distrust: 0.6,
    error: 0.1,
    confidence: 0.8,
  },
  // The students (fictional).
  psicologia: {
    deduction: 0.7,
    bluff: 0.4,
    specificity: 0.5,
    distrust: 0.75,
    error: 0.2,
    confidence: 0.5,
  },
  vampiro: {
    deduction: 0.45,
    bluff: 0.6,
    specificity: 0.35,
    distrust: 0.4,
    error: 0.3,
    confidence: 0.7,
  },
  filosofia: {
    deduction: 0.55,
    bluff: 0.5,
    specificity: 0.2,
    distrust: 0.5,
    error: 0.35,
    confidence: 0.35,
  },
  // Luís's friends: neutral, balanced players (the owner may give them their real style).
  annie: {
    deduction: 0.6,
    bluff: 0.65,
    specificity: 0.55,
    distrust: 0.4,
    error: 0.25,
    confidence: 0.75,
  },
  vic: {
    deduction: 0.65,
    bluff: 0.55,
    specificity: 0.4,
    distrust: 0.6,
    error: 0.2,
    confidence: 0.6,
  },
  belly: {
    deduction: 0.65,
    bluff: 0.45,
    specificity: 0.5,
    distrust: 0.55,
    error: 0.2,
    confidence: 0.5,
  },
  // Lestat: a vain, superb liar who trusts his instinct a little too much.
  lestat: {
    deduction: 0.6,
    bluff: 0.9,
    specificity: 0.3,
    distrust: 0.4,
    error: 0.25,
    confidence: 0.95,
  },
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Picks an index by weight (weights ≥ 0; all zero → the first). */
export function weightedIndex(rng: Rng, weights: readonly number[]): number {
  const total = weights.reduce((a, b) => a + Math.max(0, b), 0);
  if (total <= 0) return 0;
  let r = rng.next() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= Math.max(0, weights[i] ?? 0);
    if (r < 0) return i;
  }
  return weights.length - 1;
}

// --- clues -----------------------------------------------------------------------------------

/**
 * How much an innocent wants each tier: specific players reveal more, vague ones hide more.
 * Everyone keeps it rather vague: the caught impostor still guesses the word from the table's
 * clues, so a table that almost says it hands the round over.
 */
function tierWeights(p: Personality, pass: number): Record<ClueTier, number> {
  const s = p.specificity;
  return {
    sutil: 1.3 - s,
    intermediaria: 0.75,
    // Saying it almost outright: rare, rarer still on the first pass (the impostor listens).
    especifica: s * (pass === 1 ? 0.2 : 0.45),
    ambigua: 0.35 + 0.5 * (1 - s),
    enganosa: 0.1 + p.error * 0.6,
  };
}

/** An investigator's clue: one of the word's own, never one already said at the table. */
export function innocentClue(
  rng: Rng,
  p: Personality,
  word: WordEntry,
  said: readonly SaidClue[],
  pass: number,
): Clue {
  const used = new Set(said.map((s) => s.clue.text));
  const weights = tierWeights(p, pass);
  const options: { clue: Clue; weight: number }[] = [];
  for (const tier of Object.keys(word.clues) as ClueTier[]) {
    for (const text of word.clues[tier]) {
      if (used.has(text)) continue;
      options.push({ clue: wordClue(word, tier, text), weight: weights[tier] });
    }
  }
  if (options.length === 0) {
    // Every clue of the word was said: an innocent shrugs with something generic.
    return (
      rng.pick(GENERIC_CLUES.filter((c) => !used.has(c.text))) ??
      must(GENERIC_CLUES[0], 'generic clue')
    );
  }
  return must(
    options[
      weightedIndex(
        rng,
        options.map((o) => o.weight),
      )
    ],
    'clue',
  ).clue;
}

/** Theme → how many clues said by others evoked it (the table's public consensus). */
export function tagConsensus(said: readonly SaidClue[], exclude?: PlayerId): Map<string, number> {
  const counts = new Map<string, number>();
  for (const s of said) {
    if (s.player === exclude) continue;
    for (const t of s.clue.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return counts;
}

function consensusFit(clue: Clue, consensus: Map<string, number>): number {
  if (consensus.size === 0 || clue.tags.length === 0) return 0;
  const top = Math.max(...consensus.values());
  const hits = clue.tags.reduce((a, t) => a + (consensus.get(t) ?? 0), 0);
  return clamp01(hits / (top * Math.min(2, clue.tags.length)));
}

/**
 * Clues an impostor can say without the word: generic ones, and clues associated with the
 * themes already said at the table (other words' clues that share those themes). Never the
 * word: it is not an input. Sorted by how well they blend in, best first.
 */
export function impostorCandidates(said: readonly SaidClue[]): { clue: Clue; fit: number }[] {
  const used = new Set(said.map((s) => s.clue.text));
  const consensus = tagConsensus(said);
  const index = cluesByTag();
  const seen = new Set<string>();
  const out: { clue: Clue; fit: number }[] = [];
  const push = (clue: Clue) => {
    if (used.has(clue.text) || seen.has(clue.text)) return;
    seen.add(clue.text);
    out.push({ clue, fit: consensusFit(clue, consensus) });
  };
  const themes = [...consensus.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  for (const [tag] of themes) for (const clue of index.get(tag) ?? []) push(clue);
  for (const clue of GENERIC_CLUES) push(clue);
  return out.sort((a, b) => b.fit - a.fit);
}

/**
 * How readily the impostor dares a borrowed clue, by the tier it had in its own word: it does
 * not know the word, so even a good bluff stays vague (a precise clue of the wrong word sounds
 * off to whoever knows it).
 */
const BLUFF_TIER: Readonly<Record<ClueTier, number>> = {
  sutil: 1,
  ambigua: 1,
  enganosa: 0.6,
  intermediaria: 0.35,
  especifica: 0.1,
};

/** An NPC impostor's clue: a good bluffer blends in, a bad one goes vague or off. */
export function impostorClue(rng: Rng, p: Personality, said: readonly SaidClue[]): Clue {
  const candidates = impostorCandidates(said);
  const generic = candidates.filter((c) => c.clue.tier === 'generica');
  const associated = candidates.filter((c) => c.clue.tier !== 'generica');
  if (associated.length === 0 || rng.chance(p.error * 0.6)) {
    return rng.pick(generic.length ? generic : candidates).clue;
  }
  // Bluff: how strongly it goes for the clues that fit the table best (and dares to use one).
  if (!rng.chance(0.35 + 0.6 * p.bluff)) return rng.pick(generic).clue;
  const weights = associated.map(
    (c) => (0.05 + Math.pow(c.fit, 1 + 3 * p.bluff)) * (BLUFF_TIER[c.clue.tier as ClueTier] ?? 1),
  );
  return must(associated[weightedIndex(rng, weights)], 'clue').clue;
}

// --- suspicion -------------------------------------------------------------------------------

/** How well a clue fits the word, for someone who knows it (0: nothing to do, 1: perfect). */
export function wordFit(word: WordEntry, clue: Clue): number {
  for (const tier of Object.keys(word.clues) as ClueTier[]) {
    if (!word.clues[tier].includes(clue.text)) continue;
    return { especifica: 1, intermediaria: 1, sutil: 0.85, ambigua: 0.7, enganosa: 0.5 }[tier];
  }
  if (clue.tags.length === 0) return 0.15;
  const overlap = clue.tags.filter((t) => word.tags.includes(t)).length / clue.tags.length;
  return 0.15 + 0.5 * overlap;
}

/** Where everyone starts: distrustful people suspect a bit of everybody. */
export function initialSuspicion(
  rng: Rng,
  p: Personality,
  self: NpcId,
  players: readonly PlayerId[],
): SuspicionTable {
  const table: SuspicionTable = {};
  for (const other of players) {
    if (other !== self) table[other] = clamp01(0.2 + 0.25 * p.distrust + rng.noise(0.05));
  }
  return table;
}

/**
 * Updates what `self` thinks of `clue.player` after that clue. An investigator judges it
 * against the word (with noise when deduction is low, and now and then a plain misread); the
 * impostor, who does not know the word, judges it against what the others said.
 */
export function updateSuspicion(
  rng: Rng,
  p: Personality,
  table: SuspicionTable,
  self: NpcId,
  clue: SaidClue,
  context: { word: WordEntry | null; said: readonly SaidClue[] },
): void {
  if (clue.player === self) return;
  const fit = context.word
    ? wordFit(context.word, clue.clue)
    : consensusFit(clue.clue, tagConsensus(context.said, clue.player));
  let perceived = clamp01(fit + rng.noise(0.3 * (1 - p.deduction)));
  if (rng.chance(p.error * 0.3)) perceived = clamp01(1 - perceived); // a bad read (now and then)
  const evidence = 1 - perceived;
  const before = table[clue.player] ?? 0.3;
  table[clue.player] = clamp01(before + (evidence - 0.45) * 0.6);
}

/** Who the NPC votes for: the top suspect, or (hesitant) one of the two closest. */
export function npcVote(rng: Rng, p: Personality, table: SuspicionTable, self: NpcId): PlayerId {
  const ranked = (Object.entries(table) as [PlayerId, number][])
    .filter(([id]) => id !== self)
    .sort((a, b) => b[1] - a[1]);
  const [first, second] = ranked;
  if (!first) throw new Error('nobody to vote for');
  if (second && first[1] - second[1] < 0.12 && !rng.chance(0.4 + 0.6 * p.confidence)) {
    return second[0];
  }
  return first[0];
}

/** How much hearing a clue of a word points to it, by the clue's tier. */
const TIER_EVIDENCE: Readonly<Record<ClueTier, number>> = {
  especifica: 1,
  intermediaria: 0.7,
  sutil: 0.4,
  ambigua: 0.25,
  enganosa: 0.15,
};

/** How strongly the public clues (said by others) point to each option. */
export function guessEvidence(
  options: readonly WordEntry[],
  said: readonly SaidClue[],
  self: PlayerId,
): number[] {
  const heard = said.filter((s) => s.player !== self).map((s) => s.clue.text);
  return options.map((w) =>
    (Object.keys(w.clues) as ClueTier[]).reduce(
      (a, tier) => a + w.clues[tier].filter((t) => heard.includes(t)).length * TIER_EVIDENCE[tier],
      0,
    ),
  );
}

/**
 * The caught impostor's last guess among the options, from the public clues alone. The option
 * the clues point to most is the likely pick; how likely depends on deduction and on how clear
 * the clues were (a vague table leaves the impostor guessing). Never reads the secret word.
 */
export function npcGuess(
  rng: Rng,
  p: Personality,
  options: readonly WordEntry[],
  said: readonly SaidClue[],
  self: PlayerId,
): WordEntry {
  const evidence = guessEvidence(options, said, self);
  const ranked = options
    .map((w, i) => ({ w, e: (evidence[i] ?? 0) + rng.noise(0.01) }))
    .sort((a, b) => b.e - a.e);
  const [top, second] = ranked;
  if (!top) throw new Error('no options');
  const margin = top.e - (second?.e ?? 0);
  // Even the best reader is far from sure: the table's clues are meant to be vague.
  const sure = Math.max(0.1, Math.min(0.32, 0.06 + 0.18 * p.deduction + 0.04 * margin));
  return rng.chance(sure) ? top.w : rng.pick(ranked.slice(1)).w;
}
