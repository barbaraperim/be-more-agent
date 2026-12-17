import { describe, expect, it } from 'vitest';
import { activate, nextChapterStep, startChapter } from '../cartography/model';
import { CHAPTERS } from '../cartography/chapters';
import { BABI_COMPANION } from '../companions/definitions';
import { independentScene } from '../companions/state';
import { startQuest } from '../state/actions';
import { emptySave, parseSave, type SaveData } from '../state/save';
import {
  IMPOSTOR_INTRO,
  IMPOSTOR_TEXT,
  LUIS_LINES,
  LinePicker,
  PLAYER_NAMES,
  REACTIONS,
} from './dialogues';
import { FRIENDS, STUDENTS, chooseGuests, parseGuests } from './guests';
import { ImpostorMatch, WINS_NEEDED } from './engine';
import {
  PERSONALITIES,
  impostorCandidates,
  impostorClue,
  innocentClue,
  npcGuess,
  npcVote,
  updateSuspicion,
  wordFit,
} from './npcStrategy';
import {
  IMPOSTOR_CHAPTER,
  IMPOSTOR_EVENTS,
  IMPOSTOR_REWARDS,
  commitMatch,
  impostorOpen,
} from './quest';
import { Rng } from './rng';
import {
  CLUE_TIERS,
  DEFAULT_GUESTS,
  GUEST_IDS,
  seatPlayers,
  type NpcId,
  type MatchSummary,
  type PlayerId,
  type SaidClue,
  type WordCategory,
} from './types';
import { GENERIC_CLUES, WORDS, availableWords, cluesOf, wordById, wordClue } from './wordBank';

const at = '2026-12-17T12:00:00.000Z';
/** The default table (the three students). */
const PLAYER_IDS = seatPlayers(DEFAULT_GUESTS);
const NPC_IDS = PLAYER_IDS.filter((p): p is NpcId => p !== 'luis');
const save = (): SaveData => emptySave(new Date(at));

/** Plays a whole match: Luís picks the first option and votes with `vote` (default: first NPC). */
function playMatch(
  match: ImpostorMatch,
  vote: (m: ImpostorMatch) => PlayerId = () => 'psicologia',
): MatchSummary {
  for (let r = 0; r < match.totalRounds; r++) {
    match.startRound();
    match.showCards();
    for (let t = match.nextTurn(); t; t = match.nextTurn()) {
      if (t.player === 'luis') match.say('luis', match.luisOptions()[0]!);
      else match.say(t.player, match.npcClue(t.player));
    }
    match.openVote();
    match.vote('luis', vote(match));
    match.tally();
    if (match.impostorCaught) {
      if (match.round.impostor === 'luis') match.guess(match.lastGuessOptions()[0]!.id);
      else match.guess(match.npcLastGuess().id);
    }
    match.endRound();
  }
  return match.summary();
}

const said = (player: PlayerId, text: string, tags: string[], pass = 1): SaidClue => ({
  player,
  clue: { text, tags, tier: 'sutil' },
  pass,
});

describe('word bank', () => {
  it('has at least 25 words in every category, each complete and unique', () => {
    expect(WORDS.length).toBeGreaterThanOrEqual(25);
    const categories: WordCategory[] = [
      'psicologia',
      'cinema_teatro',
      'musica',
      'literatura',
      'gastronomia',
      'gatos',
      'vampiros',
      'lugares',
      'hora_de_aventura',
      'cotidiano',
    ];
    for (const c of categories)
      expect(
        WORDS.some((w) => w.category === c),
        c,
      ).toBe(true);
    expect(new Set(WORDS.map((w) => w.id)).size).toBe(WORDS.length);
    for (const w of WORDS) {
      for (const tier of CLUE_TIERS)
        expect(w.clues[tier].length, `${w.id} ${tier}`).toBeGreaterThan(0);
      expect(w.tags.length).toBeGreaterThan(0);
      // The last guess: three other existing words, never a postgame one (it would spoil it).
      expect(new Set(w.guesses).size).toBe(3);
      for (const g of w.guesses) {
        expect(g).not.toBe(w.id);
        expect(wordById(g)?.unlock, `${w.id} → ${g}`).toBeUndefined();
      }
      const texts = cluesOf(w).map((c) => c.text);
      expect(new Set(texts).size, w.id).toBe(texts.length);
      for (const t of texts) {
        // Short enough for the seat panels on a 5" screen, and never the word itself.
        expect(t.length, t).toBeLessThanOrEqual(19);
        expect(t.toLowerCase()).not.toContain(w.word.toLowerCase());
      }
    }
  });

  it('keeps "Afeto" for after the ending (it names it)', () => {
    expect(availableWords(false).some((w) => w.id === 'afeto')).toBe(false);
    expect(availableWords(true).some((w) => w.id === 'afeto')).toBe(true);
  });

  it("misleading and ambiguous clues evoke fewer of the word's themes", () => {
    const roma = wordById('roma')!;
    expect(wordClue(roma, 'especifica', 'x').tags).toEqual(roma.tags);
    expect(wordClue(roma, 'ambigua', 'x').tags).toEqual(roma.tags.slice(0, 1));
    expect(wordClue(roma, 'enganosa', 'x').tags).toEqual(expect.arrayContaining([...roma.mislead]));
  });
});

describe('match: roles, cards and words', () => {
  it('deals one impostor per round; only the investigators get the word', () => {
    const m = new ImpostorMatch({ seed: 7 });
    for (let r = 0; r < 3; r++) {
      const round = m.startRound();
      const impostors = PLAYER_IDS.filter((p) => round.cards[p]?.role === 'impostor');
      expect(impostors).toEqual([round.impostor]);
      for (const p of PLAYER_IDS) {
        expect(round.cards[p]?.word).toBe(p === round.impostor ? null : round.wordId);
      }
      // Nobody's suspicion table includes themselves.
      for (const npc of NPC_IDS) expect(round.suspicion[npc]?.[npc]).toBeUndefined();
      m.showCards();
      for (let t = m.nextTurn(); t; t = m.nextTurn()) {
        m.say(t.player, t.player === 'luis' ? m.luisOptions()[0]! : m.npcClue(t.player));
      }
      m.openVote();
      m.vote('luis', round.impostor === 'babi' ? 'vampiro' : 'babi');
      m.tally();
      if (m.impostorCaught) m.guess(m.lastGuessOptions()[0]!.id);
      m.endRound();
    }
  });

  it('draws three different words, only from the allowed ones', () => {
    for (let seed = 1; seed < 30; seed++) {
      const m = new ImpostorMatch({ seed });
      const words = playMatch(m).rounds.map((r) => r.wordId);
      expect(new Set(words).size).toBe(3);
      expect(words).not.toContain('afeto');
    }
    const only = new ImpostorMatch({ seed: 3, wordIds: ['roma', 'vinho', 'lich'] });
    expect(new Set(playMatch(only).rounds.map((r) => r.wordId))).toEqual(
      new Set(['roma', 'vinho', 'lich']),
    );
  });

  it("can force Luís's role (dev and tests)", () => {
    const imp = new ImpostorMatch({ seed: 5, luisRole: 'impostor' });
    expect(playMatch(imp).rounds.every((r) => r.impostor === 'luis')).toBe(true);
    const inv = new ImpostorMatch({ seed: 5, luisRole: 'investigador' });
    expect(playMatch(inv).rounds.every((r) => r.impostor !== 'luis')).toBe(true);
  });

  it('rotates who speaks first and gives everyone two clues per round', () => {
    const m = new ImpostorMatch({ seed: 11 });
    const firsts: PlayerId[] = [];
    for (let r = 0; r < 3; r++) {
      const round = m.startRound();
      firsts.push(round.order[0]!);
      m.showCards();
      for (let t = m.nextTurn(); t; t = m.nextTurn()) {
        m.say(t.player, t.player === 'luis' ? m.luisOptions()[0]! : m.npcClue(t.player));
      }
      for (const p of PLAYER_IDS) {
        expect(round.clues.filter((c) => c.player === p).map((c) => c.pass)).toEqual([1, 2]);
      }
      // Nobody repeats a clue already said at the table.
      const texts = round.clues.map((c) => c.clue.text);
      expect(new Set(texts).size).toBe(texts.length);
      m.openVote();
      m.vote('luis', 'babi');
      m.tally();
      if (m.impostorCaught) m.guess(m.lastGuessOptions()[0]!.id);
      m.endRound();
    }
    expect(new Set(firsts).size).toBe(3);
  });

  it('is reproducible: same seed, same choices, same match', () => {
    const a = playMatch(new ImpostorMatch({ seed: 42 }));
    const b = playMatch(new ImpostorMatch({ seed: 42 }));
    expect(a).toEqual(b);
  });

  it('keeps the phases explicit: a step out of order throws', () => {
    const m = new ImpostorMatch({ seed: 1 });
    expect(() => m.openVote()).toThrow();
    m.startRound();
    expect(() => m.nextTurn()).toThrow(); // the private card first
    m.showCards();
    expect(() => m.tally()).toThrow();
    const turn = m.nextTurn()!;
    const other = PLAYER_IDS.find((p) => p !== turn.player)!;
    expect(() => m.say(other, GENERIC_CLUES[0]!)).toThrow();
  });
});

describe('the guests', () => {
  it('mixes students and friends every match; Lestat only with a vampire Luís', () => {
    const rng = new Rng(12);
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      for (const vampire of [false, true]) {
        const g = chooseGuests(rng, { vampire });
        expect(new Set(g).size).toBe(3);
        expect(g.some((x) => STUDENTS.includes(x))).toBe(true);
        expect(g.some((x) => FRIENDS.includes(x))).toBe(true);
        expect(g.includes('lestat')).toBe(vampire);
        g.forEach((x) => seen.add(x));
      }
    }
    // Over many matches, everyone gets a chair.
    expect([...seen].sort()).toEqual([...GUEST_IDS].sort());
  });

  it('plays a whole match with friends and Lestat at the table', () => {
    const m = new ImpostorMatch({ seed: 4, guests: ['annie', 'lestat', 'belly'] });
    expect(m.players).toEqual(['luis', 'annie', 'babi', 'lestat', 'belly']);
    const s = playMatch(m, () => 'annie');
    expect(s.guests).toEqual(['annie', 'lestat', 'belly']);
    expect(s.rounds).toHaveLength(3);
    // Nobody from outside the table votes or is voted.
    for (const r of m.rounds) {
      for (const [voter, target] of Object.entries(r.votes)) {
        expect(m.players).toContain(voter);
        expect(m.players).toContain(target);
      }
    }
    expect(
      () => new ImpostorMatch({ seed: 1, guests: ['annie', 'vic', 'belly'] }).players,
    ).not.toThrow();
  });

  it('every guest has a personality, a name and all kinds of reactions', () => {
    for (const g of GUEST_IDS) {
      expect(PERSONALITIES[g]).toBeDefined();
      expect(PLAYER_NAMES[g]).toBeTruthy();
      for (const kind of [
        'roundStart',
        'suspectLuis',
        'accused',
        'win',
        'lose',
        'luisWins',
      ] as const) {
        expect(REACTIONS[g][kind].length, `${g} ${kind}`).toBeGreaterThan(0);
      }
    }
  });

  it('reads dev guests only when they are three different known ones', () => {
    expect(parseGuests('annie,vic,lestat')).toEqual(['annie', 'vic', 'lestat']);
    expect(parseGuests('annie,annie,vic')).toBeNull();
    expect(parseGuests('annie,vic')).toBeNull();
    expect(parseGuests('annie,vic,rei')).toBeNull();
    expect(parseGuests(null)).toBeNull();
  });
});

describe("Luís's clue options", () => {
  it("as investigator: 3-4 of the word's own clues, of different tiers, none said yet", () => {
    for (let seed = 1; seed < 40; seed++) {
      const m = new ImpostorMatch({ seed, luisRole: 'investigador' });
      m.startRound();
      m.showCards();
      for (let t = m.nextTurn(); t; t = m.nextTurn()) {
        if (t.player !== 'luis') {
          m.say(t.player, m.npcClue(t.player));
          continue;
        }
        const options = m.luisOptions();
        expect(options.length).toBeGreaterThanOrEqual(3);
        expect(options.length).toBeLessThanOrEqual(4);
        const used = m.round.clues.map((c) => c.clue.text);
        for (const o of options) expect(used).not.toContain(o.text);
        expect(new Set(options.map((o) => o.text)).size).toBe(options.length);
        expect(new Set(options.map((o) => o.tier)).size).toBeGreaterThanOrEqual(2);
        m.say('luis', options[0]!);
      }
    }
  });

  it('as impostor: generic and associative clues only (never a giveaway)', () => {
    for (let seed = 1; seed < 40; seed++) {
      const m = new ImpostorMatch({ seed, luisRole: 'impostor' });
      m.startRound();
      m.showCards();
      expect(m.card('luis')).toEqual({ role: 'impostor', word: null });
      for (let t = m.nextTurn(); t; t = m.nextTurn()) {
        if (t.player !== 'luis') {
          m.say(t.player, m.npcClue(t.player));
          continue;
        }
        const options = m.luisOptions();
        expect(options.length).toBeGreaterThanOrEqual(3);
        expect(options.some((o) => o.tier === 'generica')).toBe(true);
        expect(options.some((o) => o.tier === 'especifica')).toBe(false);
        m.say('luis', options[0]!);
      }
    }
  });
});

describe('NPC strategy', () => {
  it('an innocent never repeats a clue, and specific players give more away', () => {
    const word = wordById('roma')!;
    const count = (specificity: number) => {
      const rng = new Rng(3);
      const p = { ...PERSONALITIES.babi, specificity, error: 0 };
      let n = 0;
      for (let i = 0; i < 400; i++)
        if (innocentClue(rng, p, word, [], 2).tier === 'especifica') n++;
      return n;
    };
    expect(count(0.9)).toBeGreaterThan(count(0.1));
    const used = cluesOf(word)
      .slice(0, 8)
      .map((c, i) => ({ player: 'babi' as const, clue: c, pass: i }));
    const rng = new Rng(9);
    for (let i = 0; i < 50; i++) {
      const c = innocentClue(rng, PERSONALITIES.vampiro, word, used, 2);
      expect(used.map((u) => u.clue.text)).not.toContain(c.text);
    }
  });

  it('an impostor knows only the public clues: with none, it goes generic', () => {
    const rng = new Rng(4);
    for (let i = 0; i < 30; i++) {
      expect(impostorClue(rng, PERSONALITIES.babi, []).tier).toBe('generica');
    }
    // Its function has no way to receive the word: (rng, personality, public clues).
    expect(impostorClue.length).toBe(3);
  });

  it('a good bluffer blends in with the table more than a bad one', () => {
    const table = [
      said('psicologia', 'Coliseu', ['italia', 'viagem', 'lugar', 'antigo']),
      said('filosofia', 'Calor', ['italia', 'viagem', 'lugar', 'antigo']),
    ];
    const fitOf = (bluff: number) => {
      const rng = new Rng(8);
      const p = { ...PERSONALITIES.babi, bluff, error: 0 };
      let fits = 0;
      for (let i = 0; i < 300; i++) {
        const c = impostorClue(rng, p, table);
        if (c.tags.some((t) => ['italia', 'viagem', 'lugar'].includes(t))) fits++;
      }
      return fits;
    };
    expect(fitOf(0.95)).toBeGreaterThan(fitOf(0.05));
    expect(impostorCandidates(table)[0]?.fit).toBeGreaterThan(0);
  });

  it('a clue unrelated to the word raises suspicion; a fitting one lowers it', () => {
    const word = wordById('ceviche')!;
    expect(wordFit(word, { text: 'Limão', tags: word.tags, tier: 'intermediaria' })).toBe(1);
    const p = { ...PERSONALITIES.babi, deduction: 1, error: 0 };
    const table = { psicologia: 0.4, vampiro: 0.4 };
    const ctx = { word, said: [] };
    updateSuspicion(new Rng(1), p, table, 'babi', said('psicologia', 'Vinil', ['musica']), ctx);
    updateSuspicion(new Rng(1), p, table, 'babi', said('vampiro', 'Limão', ['comida']), ctx);
    expect(table.psicologia).toBeGreaterThan(0.4);
    expect(table.vampiro).toBeLessThan(0.4);
  });

  it('votes for the top suspect, never for itself', () => {
    const rng = new Rng(2);
    const table = { luis: 0.2, psicologia: 0.9, filosofia: 0.3, vampiro: 0.1 };
    for (let i = 0; i < 20; i++)
      expect(npcVote(rng, PERSONALITIES.babi, table, 'babi')).toBe('psicologia');
  });

  it('a caught impostor guesses from the clues, more often right when they were clear', () => {
    const word = wordById('roma')!;
    const options = [word, ...word.guesses.map((g) => wordById(g)!)];
    const clear = cluesOf(word)
      .filter((c) => c.tier === 'especifica' || c.tier === 'intermediaria')
      .map((clue, i) => ({ player: NPC_IDS[i % 3]!, clue, pass: 1 }));
    const rng = new Rng(5);
    let right = 0;
    for (let i = 0; i < 400; i++)
      if (npcGuess(rng, PERSONALITIES.babi, options, clear, 'vampiro') === word) right++;
    expect(right / 400).toBeGreaterThan(0.25); // better than a blind pick among four
    expect(right / 400).toBeLessThan(0.45); // never certain: the investigators can still win
  });
});

describe('votes, reveal and the last guess', () => {
  /** A round up to the vote, then everyone's vote replaced. */
  const toVote = (seed: number, votes: Partial<Record<PlayerId, PlayerId>>) => {
    const m = new ImpostorMatch({ seed, luisRole: 'investigador' });
    m.startRound();
    m.showCards();
    for (let t = m.nextTurn(); t; t = m.nextTurn()) {
      m.say(t.player, t.player === 'luis' ? m.luisOptions()[0]! : m.npcClue(t.player));
    }
    m.openVote();
    for (const [voter, target] of Object.entries(votes)) m.vote(voter as PlayerId, target);
    return m;
  };

  it("Luís's vote breaks a tie at the top", () => {
    const m = toVote(1, {
      luis: 'babi',
      babi: 'vampiro',
      psicologia: 'babi',
      filosofia: 'vampiro',
      vampiro: 'psicologia',
    });
    expect(m.tally()).toBe('babi');
  });

  it('a tie Luís did not vote in accuses nobody (the impostor escapes)', () => {
    const m = toVote(1, {
      luis: 'filosofia',
      babi: 'vampiro',
      psicologia: 'babi',
      filosofia: 'vampiro',
      vampiro: 'babi',
    });
    expect(m.tally()).toBeNull();
    expect(m.endRound().winner).toBe('impostor');
  });

  it('the most voted is accused; nobody votes for themselves', () => {
    const m = toVote(1, {
      luis: 'filosofia',
      babi: 'filosofia',
      psicologia: 'filosofia',
      filosofia: 'babi',
      vampiro: 'babi',
    });
    expect(() => m.vote('babi', 'babi')).toThrow();
    expect(m.tally()).toBe('filosofia');
  });

  it('caught: the impostor still wins by guessing the word among four', () => {
    for (const rightGuess of [true, false]) {
      const probe = toVote(2, {});
      const impostor = probe.round.impostor;
      const others = PLAYER_IDS.filter((p) => p !== impostor);
      const votes = Object.fromEntries(
        PLAYER_IDS.map((p) => [p, p === impostor ? others[0]! : impostor]),
      );
      const m = toVote(2, votes);
      expect(m.tally()).toBe(impostor);
      const options = m.lastGuessOptions();
      expect(options).toHaveLength(4);
      expect(options.map((w) => w.id)).toContain(m.round.wordId);
      const pick = rightGuess ? m.round.wordId : options.find((w) => w.id !== m.round.wordId)!.id;
      expect(m.guess(pick)).toBe(rightGuess);
      const s = m.endRound();
      expect(s.winner).toBe(rightGuess ? 'impostor' : 'investigadores');
      expect(s.luisWon).toBe(!rightGuess);
    }
  });
});

describe('winning the match', () => {
  it("counts Luís's rounds: two of three win the match", () => {
    let won = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = playMatch(new ImpostorMatch({ seed }));
      expect(s.rounds).toHaveLength(3);
      expect(s.luisWins).toBe(s.rounds.filter((r) => r.luisWon).length);
      expect(s.luisWonMatch).toBe(s.luisWins >= WINS_NEEDED);
      if (s.luisWonMatch) won++;
    }
    expect(won).toBeGreaterThan(0);
  });

  it('is winnable but not free: a careful player wins more than a careless one', () => {
    /** Careful: votes for whoever said clues that are not the word's (as investigator). */
    const careful = (m: ImpostorMatch): PlayerId => {
      const all = cluesOf(m.word).map((c) => c.text);
      const odd = NPC_IDS.map((n) => ({
        n,
        bad: m.round.clues.filter((c) => c.player === n && !all.includes(c.clue.text)).length,
      })).sort((a, b) => b.bad - a.bad);
      return odd[0]!.n;
    };
    const rate = (vote?: (m: ImpostorMatch) => PlayerId) => {
      let wins = 0;
      for (let seed = 1; seed <= 300; seed++) {
        if (playMatch(new ImpostorMatch({ seed, luisRole: 'investigador' }), vote).luisWonMatch)
          wins++;
      }
      return wins / 300;
    };
    const good = rate(careful);
    expect(good).toBeGreaterThan(0.2);
    expect(good).toBeLessThan(0.9);
    expect(good).toBeGreaterThan(rate());
  });
});

describe('save: mission and rewards', () => {
  const summary = (luisWins: number): MatchSummary => ({
    guests: DEFAULT_GUESTS,
    rounds: [],
    luisWins,
    luisWonMatch: luisWins >= 2,
  });

  it('a lost match counts as played, without rewards', () => {
    const d = save();
    expect(commitMatch(d, summary(1))).toEqual({ firstMatch: true, rewarded: false });
    expect(d.narrative.completed[IMPOSTOR_EVENTS.played]).toBeDefined();
    expect(d.narrative.completed[IMPOSTOR_EVENTS.won]).toBeUndefined();
    expect(d.inventory.items).not.toContain(IMPOSTOR_REWARDS.item.id);
  });

  it('the first win grants the card and the achievement, never twice', () => {
    const d = save();
    expect(commitMatch(d, summary(2)).rewarded).toBe(true);
    expect(d.inventory.items.filter((i) => i === IMPOSTOR_REWARDS.item.id)).toHaveLength(1);
    expect(d.achievements.guerreiro_moral_duvidosa).toBeDefined();
    expect(commitMatch(d, summary(3))).toEqual({ firstMatch: false, rewarded: false });
    expect(d.inventory.items.filter((i) => i === IMPOSTOR_REWARDS.item.id)).toHaveLength(1);
    expect(d.minigames.impostor?.completions).toBe(2);
    expect(d.minigames.impostor?.best).toBe(3);
  });

  it('survives a save round trip (what the store keeps after every change)', () => {
    const d = save();
    commitMatch(d, summary(2));
    const back = parseSave(JSON.parse(JSON.stringify(d)));
    expect(back.inventory.items).toContain(IMPOSTOR_REWARDS.item.id);
    expect(back.achievements.guerreiro_moral_duvidosa).toBeDefined();
    expect(back.minigames.impostor?.rewardsGranted).toEqual([
      IMPOSTOR_REWARDS.item.id,
      IMPOSTOR_REWARDS.achievement.id,
    ]);
    expect(back.narrative.completed[IMPOSTOR_EVENTS.won]).toBeDefined();
  });
});

describe('Chapter V: Uma mesa de suspeitos', () => {
  const ready = (): SaveData => {
    const d = save();
    activate(d);
    for (const ch of CHAPTERS.slice(0, 3)) {
      startQuest(d, ch.id, null);
      d.quests[ch.id]!.status = 'completed';
    }
    d.narrative.milestones.push('capitulo_2', 'capitulo_3', 'capitulo_encontro');
    return d;
  };

  it('comes after the date, before the dungeon', () => {
    const ids = CHAPTERS.map((c) => c.id);
    expect(ids.indexOf(IMPOSTOR_CHAPTER)).toBe(ids.indexOf('receita_para_dois') + 1);
    expect(ids.indexOf('conhecimentos_proibidos')).toBe(ids.indexOf(IMPOSTOR_CHAPTER) + 1);
    const d = ready();
    const step = nextChapterStep(d);
    expect(step?.kind === 'start' && step.chapter.id).toBe(IMPOSTOR_CHAPTER);
  });

  it('is skipped by saves that already started the dungeon (the table stays open)', () => {
    const d = ready();
    const dungeon = CHAPTERS.find((c) => c.id === 'conhecimentos_proibidos')!;
    startChapter(d, dungeon);
    const step = nextChapterStep(d);
    expect(step?.chapter.id).not.toBe(IMPOSTOR_CHAPTER);
    expect(impostorOpen(d)).toBe(true);
  });

  it('sends Babi to the UBA while it lasts', () => {
    const d = ready();
    expect(independentScene(d, BABI_COMPANION)).not.toBe('uba_taverna');
    startChapter(
      d,
      CHAPTERS.find((c) => c.id === IMPOSTOR_CHAPTER)!,
    );
    expect(independentScene(d, BABI_COMPANION)).toBe('uba_taverna');
  });

  it('the table is closed before the date', () => {
    expect(impostorOpen(save())).toBe(false);
  });
});

describe('lines', () => {
  it('never repeats a reaction before saying all of that kind', () => {
    const picker = new LinePicker(new Rng(1));
    const n = REACTIONS.babi.lose.length;
    const lines = Array.from({ length: n }, () => picker.pick('babi', 'lose'));
    expect(new Set(lines).size).toBe(n);
  });

  it("keeps Babi's lines word for word", () => {
    expect(REACTIONS.babi.roundStart).toContain('Boa sorte, guerreiro. Você vai precisar.');
    expect(REACTIONS.babi.lose).toContain('Percebe-se, lindo. Boa tarde.');
    expect(IMPOSTOR_INTRO.invite).toBe(
      'Lindo oi. Senta aqui, estamos precisando de mais uma pessoa.',
    );
  });

  it('the pixel font can draw every line and word of the game', async () => {
    const { readFileSync } = await import('node:fs');
    const xml = readFileSync('public/assets/games/fonts/bmo-pixel.xml', 'utf8');
    const glyphs = new Set([...xml.matchAll(/char id="(\d+)"/g)].map((m) => Number(m[1])));
    const strings = (v: unknown): string[] =>
      typeof v === 'string'
        ? [v]
        : typeof v === 'function'
          ? [
              String(
                (v as (...a: unknown[]) => unknown)(
                  v === IMPOSTOR_TEXT.table ? Object.values(PLAYER_NAMES) : 'Teste',
                  2,
                  3,
                ),
              ),
            ]
          : Array.isArray(v)
            ? v.flatMap(strings)
            : v && typeof v === 'object'
              ? Object.values(v).flatMap(strings)
              : [];
    const texts = [
      ...strings(IMPOSTOR_INTRO),
      ...strings(IMPOSTOR_TEXT),
      ...strings(REACTIONS),
      ...strings(LUIS_LINES),
      ...strings(PLAYER_NAMES),
      ...strings(IMPOSTOR_REWARDS),
      ...WORDS.flatMap((w) => [w.word, ...cluesOf(w).map((c) => c.text)]),
      ...GENERIC_CLUES.map((c) => c.text),
      '▼',
    ];
    const missing = new Set<string>();
    for (const t of texts)
      for (const ch of t) if (ch !== '\n' && !glyphs.has(ch.codePointAt(0)!)) missing.add(ch);
    expect([...missing]).toEqual([]);
  });
});
