import type { OutfitId } from '../characters/types';
import { allHold, type Condition } from '../discoveries/conditions';
import type { SaveData } from '../state/save';
import { setNpcFlag } from '../state/actions';

/**
 * Contextual lines for "Conversar" (pure). A hook matches when ALL its conditions hold; the
 * first matching hook that is not on cooldown (and, if `once`, not used yet) is said instead
 * of the generic talk lines. One-time hooks are remembered in `npcs[companion].flags`
 * (`hook_<id>`); cooldowns are per session (never saved). Nothing opens by itself.
 *
 * Lines are placeholders the owner may rewrite: they never invent memories or real quotes.
 */

export interface DialogueConditions {
  scene?: string;
  /** World-map location id (Tiled `Locations`, e.g. villa_borghese). */
  location?: string;
  /** Only the first time this hook could be said here (use with `once`). */
  firstVisitTogether?: boolean;
  memory?: string;
  outfit?: string;
  /** Standing near this interaction id. */
  near?: string;
  quest?: { id: string; status: string };
  activity?: string;
  catPresent?: string;
  recipeLearned?: string;
  milestone?: string;
  /**
   * Any other system's state, with the shared conditions (discoveries/conditions.ts): a title,
   * an item, a record, a theatre ending... (docs/discoveries.md).
   */
  requires?: readonly Condition[];
}

/** A plain string is the companion's line; `{ speaker, text }` is someone else's (e.g. Luís). */
export type HookLine = string | { speaker: string; text: string };

export interface DialogueHook {
  id: string;
  companion: string;
  when: DialogueConditions;
  lines: readonly HookLine[];
  /** 'all' (default): every line, in order. 'one': one line at random each time. */
  pick?: 'all' | 'one';
  once?: boolean;
  cooldownMs?: number;
  /**
   * After the lines, Luís answers (a menu); then `then`. Cancelling the menu ends the talk and
   * the hook is not marked as said (it comes back).
   */
  reply?: { options: readonly string[]; then: readonly HookLine[] };
  /** An expressive moment (expression/content.ts MOMENTS) played after the lines. */
  moment?: string;
}

export interface DialogueContext {
  scene: string;
  location: string | null;
  outfit: string | null;
  near: string | null;
  /** Last shared activity in this scene visit. */
  activity: string | null;
  catsPresent: readonly string[];
}

/** Luís's own answer to "E aí, como foi?", by the ending of that show. (game) */
const THEATRE_ANSWER = {
  tragedia: 'Acho que agora me chamo Louis.',
  rebeliao: 'Ajudei duas vampiras a fugir pela saída de emergência.',
  meu_nome: 'Lembrei que meu nome é Luís.',
} as const;

export const DIALOGUE_HOOKS: readonly DialogueHook[] = [
  {
    id: 'villa_borghese_together',
    companion: 'babi',
    when: { location: 'villa_borghese', firstVisitTogether: true },
    // The date invitation, the first time they talk in the Villa (owner's lines).
    lines: ['Date em Roma, nadave?', { speaker: 'Luís', text: 'Tudo a ver!!!' }],
    once: true,
  },
  // --- Discoveries (docs/discoveries.md): Babi notices, once, a few things Luís did. Her lines
  // are the owner's (the discoveries brief); Luís's answers fit what really happened.
  ...(['tragedia', 'rebeliao', 'meu_nome'] as const).map((ending): DialogueHook => ({
    // After a later show (the first one has "Onde você estava?"), once per ending.
    id: `teatro_como_foi_${ending}`,
    companion: 'babi',
    when: { requires: [{ theatreLast: ending }, { theatreShows: 2 }] },
    lines: ['E aí, como foi?'],
    reply: {
      options: [
        'Fui julgado por vampiros.',
        THEATRE_ANSWER[ending],
        'Não quero falar sobre o sistema judiciário francês.',
      ],
      then: ['Eu deixo você sozinho por alguns minutos...'],
    },
    once: true,
  })),
  {
    // A record found outside the starting collection: the one from the UBA's sound system.
    id: 'disco_noites_uba',
    companion: 'babi',
    when: { requires: [{ record: 'noites_na_uba' }] },
    lines: ['Você encontrou esse disco?', 'Depois coloca para tocar lá em casa.'],
    once: true,
  },
  {
    id: 'conhecimentos_proibidos',
    companion: 'babi',
    when: {
      requires: [
        {
          any: [
            { bookRead: 'filosofia_vampiros' },
            { bookRead: 'imortalidade' },
            { title: 'arquivista_proibido' },
          ],
        },
      ],
    },
    lines: [
      'Você está começando a acumular conhecimentos proibidos.',
      'Estou orgulhosa e moderadamente preocupada.',
    ],
    once: true,
  },
  {
    // A book about them (the Tratado sobre Guerreiros e Princesas). The owner's lines; Luís
    // answers.
    id: 'embasamento_teorico',
    companion: 'babi',
    when: { requires: [{ bookRead: 'guerreiros_princesas' }] },
    lines: ['Você leu isso?', 'Ótimo. Agora podemos discordar com embasamento teórico.'],
    reply: {
      options: [
        'Concordo com a sua discordância.',
        'Prefiro discutir depois de uma cerveja.',
        'Não entendi nada, mas achei interessante.',
      ],
      then: [],
    },
    once: true,
  },
  {
    // Next to the Goethe statue, once: Babi's question and Luís's answer (expression/content.ts).
    id: 'villa_goethe_statue',
    companion: 'babi',
    when: { location: 'villa_borghese', near: 'goethe_statue' },
    lines: [],
    once: true,
    moment: 'villa_goethe',
  },
  {
    // Every other time in the Villa: one of these (owner's lines, docs/dialogue-to-write.md §1.2).
    id: 'villa_borghese_talk',
    companion: 'babi',
    when: { location: 'villa_borghese' },
    pick: 'one',
    lines: [
      'Seria muita coincidência se a gente tivesse no mesmo hotel...',
      'Tinha muita fila no Coliseu hoje.',
      'Não pode fotografar a Capela Sistina, sabia?',
      'Trouxe o vinho que ganhei no cruzeiro e os cigarros chineses para a gente experimentar.',
    ],
  },
  {
    id: 'sirius_watching',
    companion: 'babi',
    when: { scene: 'babi_apartment_interior', catPresent: 'sirius' },
    // Owner's lines (docs/dialogue-to-write.md §1.3): one at random each time.
    pick: 'one',
    lines: [
      'O Sirius é muito sapeca, cuidado, mas ele só quer brincar.',
      'O Sirius vai te deixar marquinhas de amor.',
      'Olha o meu gordinho, tá precisando ozempicar igual o seu.',
    ],
    cooldownMs: 120000,
  },
  {
    id: 'carbonara_found',
    companion: 'babi',
    when: { recipeLearned: 'carbonara' },
    // Owner's lines (docs/dialogue-to-write.md §1.4), said in order, once: Luís has just
    // recovered the recipe (he has not cooked it yet).
    lines: [
      'Humm... não sou muito fã de macarrão, mas sou sua fã, então se você fizer para mim eu topo...',
      'Hummm... pressinto que você vai adicionar alguns pedaços de bacon a mais na receita.',
    ],
    once: true,
  },
  {
    // Luís in the vampire outfit (owner's lines).
    id: 'vampire_outfit',
    companion: 'babi',
    // Any vampire outfit: the Russian vampire, and Louis de Pointe du Lac after the theatre.
    when: { requires: [{ trait: 'vampire' }] },
    pick: 'one',
    cooldownMs: 90000,
    lines: [
      'Você está particularmente Louis de Pointe du Lac hoje.',
      'Não acredito que desenvolvi afetos por uma criatura da noite.',
    ],
  },
  {
    // At Luís's place, about his cats (owner's lines).
    id: 'luis_cats',
    companion: 'babi',
    when: { scene: 'luis_apartment_interior' },
    pick: 'one',
    cooldownMs: 90000,
    lines: [
      'Você se recusa a escolher um filho favorito. Acho isso muito digno.',
      'Não perturbe os nenens. Eles estão realizando atividades de extrema importância.',
      'Virgílio possui conhecimentos que estão além da nossa compreensão.',
    ],
  },
  {
    // The UNESP library (owner's lines).
    id: 'unesp_library_talk',
    companion: 'babi',
    when: { scene: 'unesp_library' },
    pick: 'one',
    lines: [
      'Cuidado. Algumas pessoas entraram aqui e saíram lacanianas.',
      'Se encontrar um psicanalista hostil, não responda à demanda.',
    ],
  },
];

/** The lines to say for this hook now. `roll` in [0, 1) picks the line of a 'one' hook. */
export function hookLines(hook: DialogueHook, roll: number): readonly HookLine[] {
  if (hook.pick !== 'one') return hook.lines;
  const line = hook.lines[Math.floor(roll * hook.lines.length) % hook.lines.length];
  return line === undefined ? [] : [line];
}

export function hookFlag(id: string): string {
  return `hook_${id}`;
}

function matches(d: Readonly<SaveData>, w: DialogueConditions, c: DialogueContext): boolean {
  if (w.scene && w.scene !== c.scene) return false;
  if (w.location && w.location !== c.location) return false;
  if (w.memory && !d.memories[w.memory]) return false;
  if (w.outfit && w.outfit !== c.outfit) return false;
  if (w.near && w.near !== c.near) return false;
  if (w.quest && d.quests[w.quest.id]?.status !== w.quest.status) return false;
  if (w.activity && w.activity !== c.activity) return false;
  if (w.catPresent && !c.catsPresent.includes(w.catPresent)) return false;
  if (w.recipeLearned && !d.restaurant.recipes[w.recipeLearned]?.learned) return false;
  if (w.milestone && !d.narrative.milestones.includes(w.milestone)) return false;
  if (
    w.requires &&
    !allHold(d, w.requires, { scene: c.scene, outfit: c.outfit as OutfitId | null })
  )
    return false;
  return true;
}

/** The hook to say now, or null. `lastSaid` holds this session's cooldowns (hook id → ms). */
export function pickHook(
  d: Readonly<SaveData>,
  companion: string,
  context: DialogueContext,
  now: number,
  lastSaid: ReadonlyMap<string, number>,
  hooks: readonly DialogueHook[] = DIALOGUE_HOOKS,
): DialogueHook | null {
  const flags = d.npcs[companion]?.flags ?? [];
  for (const h of hooks) {
    if (h.companion !== companion) continue;
    if ((h.once || h.when.firstVisitTogether) && flags.includes(hookFlag(h.id))) continue;
    const last = lastSaid.get(h.id);
    if (last !== undefined && now - last < (h.cooldownMs ?? 0)) continue;
    if (matches(d, h.when, context)) return h;
  }
  return null;
}

/** Remembers a one-time hook (idempotent). */
export function markHookSaid(d: SaveData, companion: string, hook: DialogueHook): boolean {
  if (!hook.once && !hook.when.firstVisitTogether) return false;
  return setNpcFlag(d, companion, hookFlag(hook.id));
}
