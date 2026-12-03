import {
  CATS,
  CAT_IDS,
  catById,
  type CatDefinition,
  type CatId,
  type CatInteraction,
  type CatStateId,
  type KnowledgeCategory,
  type KnowledgeEntry,
} from '../cats/definitions';
import { MEMORIES } from '../state/memories';
import type { CatedexEntrySave, SaveData } from '../state/save';

/**
 * Catedex progression (pure). A cat is REGISTERED on its first meaningful encounter (an
 * interaction, an observation, an introduction or a shared activity; never by just loading
 * a map) and its knowledge grows as Luís observes it. Everything is idempotent: registering
 * twice, unlocking twice or replaying an observation changes nothing.
 */

export const CATEDEX_TEXT = {
  title: 'Catedex',
  subtitle: 'Enciclopédia dos seres felinos',
  newCat: 'Novo felino descoberto!',
  registered: (name: string, feminine = false) =>
    `${name} foi registrad${feminine ? 'a' : 'o'} no Catedex!`,
  updated: 'Catedex atualizado',
  unknownName: '???',
  unknownHabitat: '???',
  statusKnown: 'Descoberto',
  statusUnknown: 'Não descoberto',
  lockedCuriosity: 'Uma curiosidade ainda não descoberta.',
  lockedHint: 'Observe mais este felino durante suas aventuras.',
  noMemories: 'Nenhuma memória com este felino ainda.',
  empty: 'Nenhum felino registrado ainda.',
  listHint: 'A: ver ficha   B: voltar',
  profileHint: '< > seções   A: foto   B: voltar',
  /** A cat without a photo (Siena): nothing to switch. */
  profileHintNoPhoto: '< > seções   B: voltar',
  open: 'A: ver ficha',
};

export function catedexEntry(d: Readonly<SaveData>, id: string): CatedexEntrySave | undefined {
  return d.catedex.cats[id];
}

export function isRegistered(d: Readonly<SaveData>, id: string): boolean {
  return Boolean(d.catedex.cats[id]);
}

/** First meaningful encounter. True the first time only. Unlocks the "on register" facts. */
export function registerCat(
  d: SaveData,
  id: string,
  source: string,
  now: Date = new Date(),
): boolean {
  const def = catById(id);
  if (!def || d.catedex.cats[id]) return false;
  const order = Object.keys(d.catedex.cats).length + 1;
  d.catedex.cats[id] = {
    at: now.toISOString(),
    order,
    source,
    knowledge: def.knowledge.filter((k) => k.unlock.kind === 'register').map((k) => k.id),
    notified: false,
    viewed: false,
  };
  return true;
}

/** Unlocks one knowledge entry of a registered cat. True when it is new. */
export function unlockKnowledge(d: SaveData, catId: string, knowledgeId: string): boolean {
  const entry = d.catedex.cats[catId];
  const def = catById(catId);
  if (!entry || !def || !def.knowledge.some((k) => k.id === knowledgeId)) return false;
  if (entry.knowledge.includes(knowledgeId)) return false;
  entry.knowledge.push(knowledgeId);
  return true;
}

function unlockWhere(d: SaveData, catId: string, test: (k: KnowledgeEntry) => boolean): string[] {
  const def = catById(catId);
  if (!def || !d.catedex.cats[catId]) return [];
  return def.knowledge.filter((k) => test(k) && unlockKnowledge(d, catId, k.id)).map((k) => k.id);
}

/** "Observar" (or seeing it happen): the state, and the resting spot if there is one. */
export function observeBehavior(
  d: SaveData,
  catId: string,
  state: CatStateId,
  restingNear: string | null = null,
): string[] {
  return unlockWhere(
    d,
    catId,
    (k) =>
      (k.unlock.kind === 'observe' && k.unlock.state === state) ||
      (restingNear !== null && k.unlock.kind === 'resting_at' && k.unlock.near === restingNear),
  );
}

export function recordInteraction(d: SaveData, catId: string, i: CatInteraction): string[] {
  return unlockWhere(
    d,
    catId,
    (k) => k.unlock.kind === 'interaction' && k.unlock.interaction === i,
  );
}

export function markCatNotified(d: SaveData, id: string): boolean {
  const e = d.catedex.cats[id];
  if (!e || e.notified) return false;
  e.notified = true;
  return true;
}

export function markProfileViewed(d: SaveData, id: string): boolean {
  const e = d.catedex.cats[id];
  if (!e || e.viewed) return false;
  e.viewed = true;
  return true;
}

// --- views ----------------------------------------------------------------------------------

export interface CatedexListEntry {
  id: CatId;
  number: string;
  registered: boolean;
  name: string;
  habitat: string;
  status: string;
}

export function formatNumber(n: number): string {
  return `#${String(n).padStart(3, '0')}`;
}

/** Collection order by number. Undiscovered cats show as silhouettes; secret ones not at all. */
export function catedexList(d: Readonly<SaveData>): CatedexListEntry[] {
  return CAT_IDS.map((id) => CATS[id])
    .filter((c) => !c.secret || isRegistered(d, c.id))
    .sort((a, b) => a.number - b.number)
    .map((c) => {
      const registered = isRegistered(d, c.id);
      return {
        id: c.id,
        number: formatNumber(c.number),
        registered,
        name: registered ? c.name : CATEDEX_TEXT.unknownName,
        habitat: registered ? c.habitat.label : CATEDEX_TEXT.unknownHabitat,
        status: registered ? CATEDEX_TEXT.statusKnown : CATEDEX_TEXT.statusUnknown,
      };
    });
}

/** "02/03": registered / shown in the collection (secret cats only count once found). */
export function catedexCounter(d: Readonly<SaveData>): string {
  const list = catedexList(d);
  const found = list.filter((e) => e.registered).length;
  return `${String(found).padStart(2, '0')}/${String(list.length).padStart(2, '0')}`;
}

export type ProfileSectionId =
  'identification' | 'habitat' | 'personality' | 'behaviors' | 'curiosities' | 'memories';

export const PROFILE_SECTIONS: readonly { id: ProfileSectionId; title: string }[] = [
  { id: 'identification', title: 'Identificação' },
  { id: 'habitat', title: 'Habitat' },
  { id: 'personality', title: 'Personalidade' },
  { id: 'behaviors', title: 'Comportamentos observados' },
  { id: 'curiosities', title: 'Curiosidades' },
  { id: 'memories', title: 'Memórias' },
];

const SECTION_CATEGORIES: Readonly<Record<ProfileSectionId, readonly KnowledgeCategory[]>> = {
  identification: ['appearance'],
  habitat: ['habitat'],
  personality: ['personality'],
  behaviors: ['behavior', 'favorite_activity'],
  curiosities: ['curiosity'],
  memories: ['memory'],
};

export interface ProfileLine {
  text: string;
  locked: boolean;
}

/** Memories (already discovered) that reference this cat: never a second collection. */
export function catMemories(d: Readonly<SaveData>, catId: string): string[] {
  return Object.entries(MEMORIES)
    .filter(([id, m]) => (m.cats ?? []).includes(catId) && d.memories[id])
    .sort(([a], [b]) => (d.memories[a]?.order ?? 0) - (d.memories[b]?.order ?? 0))
    .map(([id]) => id);
}

/**
 * One profile section: unlocked facts, then one placeholder if anything is still unknown
 * (never the hidden text itself).
 */
export function profileSection(
  d: Readonly<SaveData>,
  def: CatDefinition,
  section: ProfileSectionId,
): ProfileLine[] {
  const entry = d.catedex.cats[def.id];
  const known = new Set(entry?.knowledge ?? []);
  const lines: ProfileLine[] = [];
  if (section === 'identification') {
    lines.push({ text: `${formatNumber(def.number)} ${def.name}`, locked: false });
  }
  if (section === 'personality') {
    for (const p of def.personality) lines.push({ text: p, locked: false });
  }
  if (section === 'memories') {
    const ids = catMemories(d, def.id);
    for (const id of ids) {
      lines.push({ text: MEMORIES[id as keyof typeof MEMORIES].title, locked: false });
    }
    if (!ids.length) lines.push({ text: CATEDEX_TEXT.noMemories, locked: true });
  }
  let missing = false;
  for (const k of def.knowledge) {
    if (!SECTION_CATEGORIES[section].includes(k.category)) continue;
    if (k.text && known.has(k.id)) lines.push({ text: k.text, locked: false });
    else missing = true;
  }
  if (section !== 'memories' && (missing || lines.length === 0)) {
    lines.push({
      text: section === 'curiosities' ? CATEDEX_TEXT.lockedCuriosity : CATEDEX_TEXT.lockedHint,
      locked: true,
    });
  }
  return lines;
}

// --- interactions -----------------------------------------------------------------------------

export type CatAction = 'pet' | 'flip' | 'play' | 'observe' | 'treat' | 'catedex' | 'leave';

export const CAT_ACTION_LABELS: Readonly<Record<CatAction, string>> = {
  pet: 'Fazer carinho',
  flip: 'Virar de ponta-cabeça',
  play: 'Brincar',
  observe: 'Observar',
  treat: 'Oferecer petisco',
  catedex: 'Ver no Catedex',
  leave: 'Sair',
};

export interface CatActionContext {
  state: CatStateId;
  registered: boolean;
  /** In its own home (where the treats are). */
  inHabitat: boolean;
  /** No treat given in the last few minutes (a cooldown, never hunger). */
  treatReady: boolean;
  /** A cat calm enough to be turned upside down (profile `temperament.flippable`). */
  flippable?: boolean;
}

/** Only the options that make sense right now. */
export function catActions(c: CatActionContext): CatAction[] {
  const asleep = c.state === 'sleeping';
  const busy = c.state === 'eating';
  const out: CatAction[] = [];
  if (!asleep) out.push('pet');
  if (!asleep && !busy && c.flippable) out.push('flip');
  if (!asleep && !busy) out.push('play');
  out.push('observe');
  if (!asleep && !busy && c.inHabitat && c.treatReady) out.push('treat');
  if (c.registered) out.push('catedex');
  out.push('leave');
  return out;
}
