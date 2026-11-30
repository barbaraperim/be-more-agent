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
}

export interface DialogueHook {
  id: string;
  companion: string;
  when: DialogueConditions;
  lines: readonly string[];
  once?: boolean;
  cooldownMs?: number;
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

export const DIALOGUE_HOOKS: readonly DialogueHook[] = [
  {
    id: 'villa_borghese_together',
    companion: 'babi',
    when: { location: 'villa_borghese', firstVisitTogether: true },
    lines: ['(Fala de Babi na Villa Borghese a ser escrita.)'],
    once: true,
  },
  {
    id: 'sirius_watching',
    companion: 'babi',
    when: { scene: 'babi_apartment_interior', catPresent: 'sirius' },
    lines: ['(Fala de Babi sobre o Sirius a ser escrita.)'],
    cooldownMs: 120000,
  },
  {
    id: 'carbonara_found',
    companion: 'babi',
    when: { recipeLearned: 'carbonara' },
    lines: ['(Fala de Babi sobre a receita romana a ser escrita.)'],
    once: true,
  },
];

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
