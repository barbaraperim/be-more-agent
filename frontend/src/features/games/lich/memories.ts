import { CATS } from '../cats/definitions';
import { connectionsOf, discoveredNodes, nodeById, nodeTitle } from '../cartography/model';
import { INGREDIENTS, RECIPES, ingredientById, type RecipeDefinition } from '../peru/recipes';
import type { CharacterId } from '../characters/types';
import type { SaveData } from '../state/save';

/**
 * Phase II, "O Apagamento das Memórias" (docs/lich.md): the Lich corrupts what Luís found,
 * and Luís restores it. Pure: no Phaser, and it never writes to the save.
 *
 * - The corruption lives only in the encounter (`CorruptionState`). Nothing is removed from
 *   the save; leaving the chamber resumes at the Phase II checkpoint with everything intact.
 * - Challenges are chosen from what the player actually discovered, with fallbacks from the
 *   main story (cats from the prologue, the Villa Borghese from Chapter III) so every player
 *   can finish. Optional content is never required.
 * - Mistakes give gentle feedback, another try, and a hint after a couple of them.
 *
 * Text only reuses what the game already says (Catedex appearance and habitat, recipe data,
 * node titles). No real memory is invented here.
 */

export type ChallengeKind = 'identify_cat' | 'reconnect' | 'ingredients' | 'sequence';
export type Arrow = 'up' | 'right' | 'down' | 'left';

export type ChallengeId = 'felinos' | 'livro' | 'disco' | 'leque' | 'roma' | 'eco';

/** The framework's description of a challenge (brief §10). */
export interface MemoryRestorationChallenge {
  id: ChallengeId;
  title: string;
  challengeType: ChallengeKind;
  /** Cartography nodes it restores (the Rede de Afetos picks them up in Phase III). */
  associatedNodeIds: string[];
  /** From the main story: always there for a player who reached the Lich. */
  fallback: boolean;
}

export interface CatPuzzle {
  id: string;
  name: string;
  characterId: CharacterId;
  /** From the Catedex (appearance). */
  clue: string;
  /** From the Catedex (habitat). */
  hint: string;
}

export interface PickOption {
  id: string;
  label: string;
  correct: boolean;
}

export type ChallengePuzzle =
  | { kind: 'identify_cat'; cats: CatPuzzle[]; names: string[] }
  | {
      kind: 'reconnect';
      targetId: string;
      target: string;
      options: PickOption[];
      /** "Villa Borghese: Uma lembrança" etc., shown once restored. */
      restored: string[];
    }
  | { kind: 'ingredients'; recipeId: string; recipe: string; options: PickOption[] }
  | { kind: 'sequence'; steps: Arrow[] };

export interface ChallengeInstance extends MemoryRestorationChallenge {
  /** What the card shows (corrupted until restored): a recipe, a place, a record. */
  subject: string;
  puzzle: ChallengePuzzle;
}

/** After this many mistakes in a challenge, BMO gives a hint. */
export const HINT_AFTER_MISTAKES = 2;
/** At most this many challenges per encounter (brief: three or four). */
export const MAX_CHALLENGES = 4;
/** Fewer than this and a fallback is added. */
export const MIN_CHALLENGES = 3;

export const MEMORY_TEXT = {
  intro: {
    bmo: [
      'A câmara ficou escura!',
      'BMO está vendo o Projeto Cartografia perder as conexões!',
      'As coisas que vocês encontraram estão se apagando...',
      'Luís, ajude BMO a restaurar as memórias!',
    ],
    lich: ['Nomes. Sabores. Lugares.', 'Tudo vira poeira.'],
  },
  progress: (n: number, total: number) => `Memórias restauradas: ${n}/${total}`,
  restoreLabel: 'Restaurar',
  /** Before a marked option (the font has no brackets or check marks). */
  marked: '* ',
  unmarked: '  ',
  toggleHint: 'A: marcar. Depois, Restaurar.',
  wrongMissing: ['Ainda falta alguma coisa.', 'Tudo bem, tente de novo.'],
  wrongExtra: ['Algo aí não pertence a esta memória.', 'Tudo bem, tente de novo.'],
  hintTitle: 'Dica do BMO',
  /** After a few mistakes BMO points at one option (one that is missing, or a false one). */
  hintMissing: (label: string) => `BMO lembra de uma: ${label}.`,
  hintExtra: (label: string) => `Isto o Lich inventou: ${label}.`,
  relinked: (labels: readonly string[]) => `Ligado de novo: ${joinPt(labels)}.`,
  challenges: {
    felinos: {
      title: 'Os Felinos Esquecidos',
      corrupted: ['Os gatos perderam os nomes.', 'Só sobraram sombras.'],
      prompt: 'Quem é esta sombra?',
      menu: 'Quem é?',
      wrong: ['Hmm, não parece.', 'Olhe de novo para a pelagem e os olhos.'],
      hint: (habitat: string) => `Mora no ${habitat}.`,
      restoredOne: (name: string) => `${name} lembrou o próprio nome!`,
      restored: ['Os gatos voltaram para o Catedex!'],
    },
    livro: {
      title: 'O Livro Sem Sabores',
      corrupted: ['Uma receita perdeu os ingredientes.', 'A página ficou sem sabor nenhum.'],
      prompt: (recipe: string) => `${recipe}: o que levava?`,
      menu: 'Ingredientes',
      restored: ['Os sabores voltaram para a página!', 'E a receita lembrou da cozinha.'],
    },
    disco: {
      title: 'O Disco Sem Música',
      corrupted: ['O disco gira, mas não sai som nenhum.'],
      prompt: 'Repita as notas com as setas.',
      wrong: ['A nota escapou.', 'Tudo bem, de novo do começo.'],
      restored: ['A música voltou!', 'O disco tem cor de novo.'],
    },
    leque: {
      title: 'O Leque Sem História',
      corrupted: ['O leque ficou sozinho.', 'Perdeu tudo o que o ligava aos outros.'],
      prompt: 'O que estava ligado ao leque?',
      menu: 'Ligações',
      restored: ['O leque lembrou de onde veio.'],
    },
    roma: {
      title: 'Fragmentos de Roma',
      corrupted: ['Este lugar virou só um ponto no mapa.', 'Sem caminhos. Sem ninguém.'],
      prompt: 'O que estava ligado a este lugar?',
      menu: 'Ligações',
      restored: [
        'Um lugar no mapa é só um lugar.',
        'O que acontece nele é o que faz dele uma memória.',
      ],
    },
    eco: {
      title: 'O Eco Sem Som',
      corrupted: ['O Lich apagou até o eco da câmara.'],
      prompt: 'Repita as notas com as setas.',
      wrong: ['A nota escapou.', 'Tudo bem, de novo do começo.'],
      restored: ['O eco voltou!'],
    },
  },
  /** Fallback title when the Villa Borghese is not on the sheet (only on test saves). */
  placeTitle: 'Um Lugar Sem Caminhos',
  /** The Lich's false links in a reconnect puzzle: plainly corrupted, never a real place. */
  falseLinks: ['Um lugar sem ninguém', 'Uma rua que não leva a nada', 'Um nome apagado'],
  end: {
    lich: ['Você as segura...', 'Por enquanto.'],
    bmo: ['BMO conseguiu! Quer dizer... vocês conseguiram!', 'As memórias voltaram!'],
  },
} as const;

// --- helpers -----------------------------------------------------------------------------

/** "A", "A e B", "A, B e C". */
export function joinPt(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1] ?? ''}`;
}

export type Rng = () => number;

function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/** "Villa Borghese" → "Vi#la B#rg#ese": a name the Lich is erasing (glyphs the font has). */
export function corrupt(text: string): string {
  let letter = 0;
  return [...text]
    .map((ch) => {
      if (!/\p{L}/u.test(ch)) return ch;
      letter += 1;
      return letter % 3 === 2 ? '#' : ch;
    })
    .join('');
}

function discoveredIds(d: Readonly<SaveData>): Set<string> {
  return new Set(discoveredNodes(d).map((n) => n.id));
}

function learnedRecipes(d: Readonly<SaveData>): RecipeDefinition[] {
  return RECIPES.filter((r) => {
    const p = d.restaurant.recipes[r.id];
    return p !== undefined && (p.learned || p.timesCooked > 0);
  });
}

function registeredCats(d: Readonly<SaveData>) {
  return Object.values(CATS).filter((c) => d.catedex.cats[c.id] !== undefined);
}

/** The node a reconnect puzzle uses: the first with something to reconnect. */
function reconnectTarget(d: Readonly<SaveData>, ids: readonly string[]): string | null {
  const found = discoveredIds(d);
  return ids.find((id) => found.has(id) && connectionsOf(d, id).length > 0) ?? null;
}

const ROMA_TARGETS = ['villa_borghese', 'golden_park', 'babi', 'luis'] as const;
const MAX_TRUE_LINKS = 3;
const FALSE_LINKS = 2;
const MAX_INGREDIENTS = 5;
const FALSE_INGREDIENTS = 3;
const SEQUENCE_LENGTH = 4;
const ARROWS: readonly Arrow[] = ['up', 'right', 'down', 'left'];

function reconnectPuzzle(d: Readonly<SaveData>, targetId: string, rng: Rng): ChallengePuzzle {
  const node = nodeById(targetId);
  const target = node ? nodeTitle(node) : targetId;
  const links = connectionsOf(d, targetId).slice(0, MAX_TRUE_LINKS);
  const real: PickOption[] = links.map((l) => ({
    id: l.other.id,
    label: nodeTitle(l.other),
    correct: true,
  }));
  const fake: PickOption[] = shuffle(MEMORY_TEXT.falseLinks, rng)
    .slice(0, FALSE_LINKS)
    .map((label, i) => ({ id: `false_${i}`, label, correct: false }));
  return {
    kind: 'reconnect',
    targetId,
    target,
    options: shuffle([...real, ...fake], rng),
    restored: links.map((l) => nodeTitle(l.other)),
  };
}

function ingredientsPuzzle(recipe: RecipeDefinition, rng: Rng): ChallengePuzzle {
  const ids = [...new Set(recipe.ingredients.map((i) => i.id))].slice(0, MAX_INGREDIENTS);
  const real: PickOption[] = ids.map((id) => ({
    id,
    label: ingredientById(id)?.name ?? id,
    correct: true,
  }));
  const all = new Set(recipe.ingredients.map((i) => i.id));
  const fake: PickOption[] = shuffle(
    INGREDIENTS.filter((i) => !all.has(i.id)),
    rng,
  )
    .slice(0, FALSE_INGREDIENTS)
    .map((i) => ({ id: i.id, label: i.name, correct: false }));
  return {
    kind: 'ingredients',
    recipeId: recipe.id,
    recipe: recipe.name,
    options: shuffle([...real, ...fake], rng),
  };
}

function sequencePuzzle(rng: Rng): ChallengePuzzle {
  const steps: Arrow[] = [];
  while (steps.length < SEQUENCE_LENGTH) {
    const a = ARROWS[Math.floor(rng() * ARROWS.length)] ?? 'up';
    // No arrow twice in a row, and no back-and-forth (up, down, up): easier to follow.
    if (steps[steps.length - 1] !== a && steps[steps.length - 2] !== a) steps.push(a);
  }
  return { kind: 'sequence', steps };
}

// --- the challenges ----------------------------------------------------------------------

interface ChallengeSource extends Omit<MemoryRestorationChallenge, 'associatedNodeIds'> {
  eligible: (d: Readonly<SaveData>) => boolean;
  build: (d: Readonly<SaveData>, rng: Rng) => ChallengeInstance['puzzle'];
  nodes: (d: Readonly<SaveData>, puzzle: ChallengePuzzle) => string[];
}

const T = MEMORY_TEXT.challenges;

/** In the order they are played. Roma is last: it leads into the network (Phase III). */
const SOURCES: readonly ChallengeSource[] = [
  {
    id: 'felinos',
    title: T.felinos.title,
    challengeType: 'identify_cat',
    fallback: true,
    eligible: (d) => registeredCats(d).length > 0,
    build: (d, rng) => {
      const cats = registeredCats(d);
      return {
        kind: 'identify_cat',
        cats: shuffle(cats, rng)
          .slice(0, 3)
          .map((c) => ({
            id: c.id,
            name: c.name,
            characterId: c.characterId,
            clue: `${c.appearance.fur}. ${c.appearance.eyes}.`,
            hint: T.felinos.hint(c.habitat.label),
          })),
        names: cats.map((c) => c.name),
      };
    },
    nodes: (_d, p) => (p.kind === 'identify_cat' ? p.cats.map((c) => c.id) : []),
  },
  {
    id: 'livro',
    title: T.livro.title,
    challengeType: 'ingredients',
    fallback: false,
    eligible: (d) => learnedRecipes(d).length > 0,
    build: (d, rng) => {
      const learned = learnedRecipes(d);
      // The carbonara first when there is one: it ties the kitchen to Rome.
      const recipe = learned.find((r) => r.id === 'carbonara') ?? learned[0];
      return recipe ? ingredientsPuzzle(recipe, rng) : sequencePuzzle(rng);
    },
    nodes: (d, p) => {
      if (p.kind !== 'ingredients') return [];
      const found = discoveredIds(d);
      return [p.recipeId, 'peruano'].filter((id) => found.has(id));
    },
  },
  {
    id: 'disco',
    title: T.disco.title,
    challengeType: 'sequence',
    fallback: false,
    eligible: (d) => {
      const found = discoveredIds(d);
      return found.has('mem_cabaret') || found.has('record_lover');
    },
    build: (_d, rng) => sequencePuzzle(rng),
    nodes: (d) => ['mem_cabaret', 'record_lover'].filter((id) => discoveredIds(d).has(id)),
  },
  {
    id: 'leque',
    title: T.leque.title,
    challengeType: 'reconnect',
    fallback: false,
    eligible: (d) => reconnectTarget(d, ['mem_klimt_fan']) !== null,
    build: (d, rng) => reconnectPuzzle(d, 'mem_klimt_fan', rng),
    nodes: (_d, p) =>
      p.kind === 'reconnect'
        ? [p.targetId, ...p.options.filter((o) => o.correct).map((o) => o.id)]
        : [],
  },
  {
    id: 'roma',
    title: T.roma.title,
    challengeType: 'reconnect',
    fallback: true,
    eligible: (d) => reconnectTarget(d, ROMA_TARGETS) !== null,
    build: (d, rng) => reconnectPuzzle(d, reconnectTarget(d, ROMA_TARGETS) ?? 'luis', rng),
    nodes: (_d, p) =>
      p.kind === 'reconnect'
        ? [p.targetId, ...p.options.filter((o) => o.correct).map((o) => o.id)]
        : [],
  },
];

/** Always possible: needs nothing from the save (only used when too little was found). */
const ECHO: ChallengeSource = {
  id: 'eco',
  title: T.eco.title,
  challengeType: 'sequence',
  fallback: true,
  eligible: () => true,
  build: (_d, rng) => sequencePuzzle(rng),
  nodes: () => [],
};

const OPTIONAL: readonly ChallengeId[] = ['livro', 'disco', 'leque'];

function instance(source: ChallengeSource, d: Readonly<SaveData>, rng: Rng): ChallengeInstance {
  const puzzle = source.build(d, rng);
  const title =
    source.id === 'roma' && puzzle.kind === 'reconnect' && puzzle.targetId !== 'villa_borghese'
      ? MEMORY_TEXT.placeTitle
      : source.title;
  const subject =
    puzzle.kind === 'reconnect'
      ? puzzle.target
      : puzzle.kind === 'ingredients'
        ? puzzle.recipe
        : puzzle.kind === 'sequence'
          ? (firstNodeTitle(source.nodes(d, puzzle)) ?? title)
          : '';
  return {
    id: source.id,
    title,
    subject,
    challengeType: source.challengeType,
    fallback: source.fallback,
    associatedNodeIds: source.nodes(d, puzzle),
    puzzle,
  };
}

function firstNodeTitle(ids: readonly string[]): string | null {
  const node = ids.map(nodeById).find((n) => n !== undefined);
  return node ? nodeTitle(node) : null;
}

/** The challenges eligible for this save (without choosing among them). */
export function eligibleChallenges(d: Readonly<SaveData>): ChallengeId[] {
  return SOURCES.filter((s) => s.eligible(d)).map((s) => s.id);
}

/**
 * The challenges of one encounter: the main-story ones (cats, Rome), plus optional ones the
 * player found (in order), up to MAX_CHALLENGES; the echo is added when fewer than
 * MIN_CHALLENGES were found. Always at least one. Never changes the save.
 */
export function selectChallenges(
  d: Readonly<SaveData>,
  rng: Rng = Math.random,
): ChallengeInstance[] {
  const eligible = new Set(eligibleChallenges(d));
  const required = SOURCES.filter((s) => s.fallback && eligible.has(s.id)).map((s) => s.id);
  const room = MAX_CHALLENGES - required.length;
  const extra = OPTIONAL.filter((id) => eligible.has(id)).slice(0, Math.max(0, room));
  const chosen = new Set<ChallengeId>([...required, ...extra]);
  const picked: ChallengeSource[] = SOURCES.filter((s) => chosen.has(s.id));
  if (picked.length < MIN_CHALLENGES) {
    // Before Rome, so the phase still ends on a place when there is one.
    const roma = picked.findIndex((s) => s.id === 'roma');
    if (roma >= 0) picked.splice(roma, 0, ECHO);
    else picked.push(ECHO);
  }
  return picked.map((s) => instance(s, d, rng));
}

// --- answers -----------------------------------------------------------------------------

export type PickVerdict = 'restored' | 'missing' | 'extra';

/** A selection in a reconnect or ingredients puzzle. A false link counts before a missing one. */
export function checkPick(
  options: readonly PickOption[],
  selected: ReadonlySet<string>,
): PickVerdict {
  if (options.some((o) => !o.correct && selected.has(o.id))) return 'extra';
  if (options.some((o) => o.correct && !selected.has(o.id))) return 'missing';
  return 'restored';
}

/** Arrow sequences: where the player is after a press. Wrong goes back to the start. */
export function stepSequence(
  steps: readonly Arrow[],
  index: number,
  pressed: Arrow,
): { index: number; result: 'next' | 'wrong' | 'restored' } {
  if (steps[index] !== pressed) return { index: 0, result: 'wrong' };
  const next = index + 1;
  return next >= steps.length
    ? { index: next, result: 'restored' }
    : { index: next, result: 'next' };
}

export function shouldHint(mistakes: number): boolean {
  return mistakes >= HINT_AFTER_MISTAKES;
}

/** BMO's hint for a pick puzzle: a false option still marked, else a real one not marked. */
export function pickHint(options: readonly PickOption[], selected: ReadonlySet<string>): string {
  const extra = options.find((o) => !o.correct && selected.has(o.id));
  if (extra) return MEMORY_TEXT.hintExtra(extra.label);
  const missing = options.find((o) => o.correct && !selected.has(o.id));
  return missing ? MEMORY_TEXT.hintMissing(missing.label) : '';
}

// --- the corruption (encounter only) -----------------------------------------------------

/** Lives in the scene for this visit only. Never saved. */
export interface CorruptionState {
  challenges: ChallengeInstance[];
  restored: ChallengeId[];
}

export function createCorruption(d: Readonly<SaveData>, rng: Rng = Math.random): CorruptionState {
  return { challenges: selectChallenges(d, rng), restored: [] };
}

export function markRestored(s: CorruptionState, id: ChallengeId): void {
  if (!s.restored.includes(id)) s.restored.push(id);
}

export function isFullyRestored(s: CorruptionState): boolean {
  return s.challenges.every((c) => s.restored.includes(c.id));
}

/** The nodes restored in this visit (for Phase III). */
export function restoredNodes(s: CorruptionState): string[] {
  const ids = s.challenges
    .filter((c) => s.restored.includes(c.id))
    .flatMap((c) => c.associatedNodeIds);
  return [...new Set(ids)];
}
