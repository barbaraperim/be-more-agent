import type { AccessoryId, OutfitId } from '../characters/types';
import type { Direction } from '../overworld/world';
import type { RhythmBest, RhythmClass, RhythmDifficulty } from '../rhythm/types';
import { emptyTheatre, parseTheatre, type TheatreSave } from '../theatre/model';
import { emptyTransit, parseTransit, type TransitSave } from '../transit/save';
import { CURRENT_SCHEMA_VERSION, migrateSave } from './migrations';

/**
 * The adventure save of Be More Affection: the player's PROGRESS through the game's content,
 * never the content itself (memories, recipes, places, quests are defined in their
 * registries) and never media (photos and recordings stay in `public/personal/`).
 *
 * Pure TypeScript (no Phaser, no React). `SaveStore` holds the one in-memory copy that every
 * scene shares; persistence to disk is done by the session (see session.ts, autosave.ts,
 * repository.ts). Settings live in their own store (settings.ts): a new adventure keeps them.
 *
 * There is deliberately no relationship score: memories are shared experiences, not points.
 * Every id-keyed section uses plain strings, so new content needs no migration.
 * See docs/save-system.md.
 */
export { CURRENT_SCHEMA_VERSION };

export const MEMORY_IDS = [
  'mirror_photo',
  'shower_song',
  'klimt_fan',
  'cabaret_vinyl',
  'date_with_luis_pov',
  'goethe_monument',
  'uba_night',
  'villa_borghese_map',
  'beijo_tabaco',
  'sirius_para_sempre',
  'virgilio_carinho',
  'tocheco_travesseiros',
] as const;
export type MemoryId = (typeof MEMORY_IDS)[number];

export const ACHIEVEMENT_IDS = [
  'litter_box_guardian',
  'dish_warrior',
  'litter_boxes_guardian',
  /** O Impostor do UBA, first match won (impostor/quest.ts). */
  'guerreiro_moral_duvidosa',
  // Earned from the save's state (titles/rules.ts), checked by the exploration scenes.
  'lorde_da_pia',
  'mestre_mentira_honesta',
  'cacador_de_lich',
  'folha_afiada',
  'meu_nome_e_luis',
  'critico_de_teatro',
  'cartografo_dos_afetos',
  'amigo_dos_gatos',
  'chef_de_lima',
  'pe_de_valsa',
  'arquivista_proibido',
  'interprete_proibido',
] as const;
export type AchievementId = (typeof ACHIEVEMENT_IDS)[number];

/** Both of Luís's outfits are unlocked from the start. */
export const DEFAULT_UNLOCKED_OUTFITS: readonly string[] = ['finn', 'russian'];

export interface SaveMeta {
  /** Random id of this adventure (a new adventure gets a new one). */
  saveId: string;
  /** App version that last wrote the save. */
  gameVersion: string;
  createdAt: string;
  savedAt: string;
  /** Total time with the game open, in ms. */
  playtimeMs: number;
  /** Increases with every change: newer always wins, older writes are refused. */
  revision: number;
}

export interface PlayerSave {
  outfit: OutfitId | null;
  accessories: Partial<Record<AccessoryId, boolean>>;
  unlockedOutfits: string[];
  /** Equipment slot → item id (`weapon`: the dungeon's leaf sword, unesp/leafSword.ts). */
  equipped: Record<string, string>;
  /** Future attributes (health...). None yet. */
  attributes: Record<string, number>;
  /** Last place (location id) Luís walked into: shown on the title screen. */
  lastLocation: string | null;
  /**
   * The title Luís wears (titles/titles.ts): an achievement id, `'none'` (taken off), or null
   * (never chosen: he wears the last one earned).
   */
  title: AchievementId | 'none' | null;
}

/** A place the player can always be put back safely: a map and one of its spawn points. */
export interface Checkpoint {
  scene: string;
  spawn: string;
  facing: Direction;
}

export interface MemoryProgress {
  /** ISO time of discovery. */
  at: string;
  /** 1 for the first memory found... */
  order: number;
  /** The "new memory" notification was shown. */
  notified: boolean;
  /** The player opened it in a memory viewer. */
  viewed: boolean;
}

export type QuestStatus = 'locked' | 'available' | 'active' | 'completed' | 'failed';

export interface QuestProgress {
  status: QuestStatus;
  /** The objective the quest is on (display only). */
  currentObjective: string | null;
  completedObjectives: string[];
  /** Counters for objectives like "read 3 books". */
  counters: Record<string, number>;
  flags: string[];
  /** Reward ids already given: granting is idempotent. */
  rewardsGranted: string[];
  startedAt: string | null;
  completedAt: string | null;
}

/** What Princess Babi wears: chosen by Luís at her wardrobe. */
export interface BabiStyleSave {
  outfit: 'default' | 'gown' | 'frost';
  crown: boolean;
}

export interface NpcProgress {
  met: boolean;
  /** Conversation ids completed (once-only lines, shared activities...). */
  conversations: string[];
  /** Unlocked dialogue branches and story flags about this character. */
  flags: string[];
}

export interface MinigameProgress {
  unlocked: boolean;
  tutorialDone: boolean;
  firstCompletedAt: string | null;
  completions: number;
  /** Optional personal record (higher is better unless the minigame says otherwise). */
  best: number | null;
  rewardsGranted: string[];
}

export interface NarrativeSave {
  /** Event / cutscene id → ISO time completed. One-time events never replay automatically. */
  completed: Record<string, string>;
  /** Started but not finished (the game closed mid-scene): they can trigger again. */
  pending: string[];
  /** Important choices: choice id → option id. */
  decisions: Record<string, string>;
  milestones: string[];
}

/** Rede de Afetos: only what cannot be derived from memories, quests and events. */
export interface AffectionNetworkSave {
  viewedEntries: string[];
  connections: string[];
  /** Projeto Cartografia: discoveries already notified ("n:<node>", "c:<connection>"). */
  announced: string[];
}

/** Cooking progression shared by every kitchen (the recipes themselves are in `restaurant`). */
export interface CookingSave {
  /** The chef's Ceviche tutorial was completed (a dish was committed with him). */
  tutorialDone: boolean;
  /** Techniques whose explanation was already shown (not repeated every time). */
  techniques: string[];
  /** Recipes whose guided tutorial is done (by recipe id). */
  tutorials: string[];
  /** Last committed cooking session ids: a result is never committed twice. */
  sessions: string[];
  /** Unique cooking rewards already granted (e.g. the chef's tutorial ingredients). */
  rewardsGranted: string[];
}

/**
 * Companions (Princess Babi): who accompanies Luís and where each companion is. Only stable
 * assignments are saved, never live positions, paths, animation frames or timers. One-time
 * dialogue flags and completed shared activities live in `npcs[id]` (flags/conversations),
 * first-time events in `narrative.completed`. See docs/companions.md.
 */
export type CompanionMode = 'independent' | 'following' | 'waiting';

/** A place Luís asked a companion to wait at: a map and a tile (validated on load). */
export interface CompanionWaitSpot {
  scene: string;
  tx: number;
  ty: number;
}

export interface CompanionProgress {
  mode: CompanionMode;
  /** Where she waits (mode `waiting`). */
  waitingAt: CompanionWaitSpot | null;
  /** Independent routine: the map she spends her time in (null = her default home). */
  location: string | null;
}

export interface CompanionsSave {
  /** The companion accompanying (or waiting for) Luís: at most one at a time. */
  active: string | null;
  members: Record<string, CompanionProgress>;
}

/** One cat in the Catedex. Cats are met and known, never captured or owned. */
export interface CatedexEntrySave {
  /** ISO time of the first meaningful encounter. */
  at: string;
  /** 1 for the first cat registered... */
  order: number;
  /** How the cat was met (`interact`, `observe`, `intro`, `activity`...). */
  source: string;
  /** Knowledge ids unlocked (appearance, behaviours, habitat observations... see catedex/). */
  knowledge: string[];
  /** "Novo felino descoberto!" was shown. */
  notified: boolean;
  /** The profile was opened at least once. */
  viewed: boolean;
}

export interface CatedexSave {
  cats: Record<string, CatedexEntrySave>;
}

/** How many committed session ids are remembered (enough for any retry). */
export const COOKING_SESSION_MEMORY = 40;
export const RHYTHM_SESSION_MEMORY = 40;

/** One song in the rhythm game: bests per difficulty (never a performance in progress). */
export interface RhythmTrackSave {
  /** ISO time it was first heard or seen in a song list. */
  discoveredAt: string;
  /** Finished performances. */
  completions: number;
  best: Partial<Record<RhythmDifficulty, RhythmBest>>;
}

/**
 * Rhythm minigame and "Coleção de Discos". Only durable results: discovered and collected
 * records, discovered songs, bests, finished challenges, shared dances and the last session
 * ids (a result is committed once). A performance in progress is never saved or resumed.
 * See docs/rhythm.md.
 */
export interface RhythmSave {
  records: {
    /** Record id → ISO time it became known. */
    discovered: Record<string, string>;
    /** Record id → ISO time it joined the collection. */
    collected: Record<string, string>;
    /** "Novo disco descoberto!" was shown. */
    announced: string[];
  };
  tracks: Record<string, RhythmTrackSave>;
  /** Venue id → finished performances there. */
  venues: Record<string, number>;
  /** Venues whose music Luís listened to (a record can be discovered there). */
  heard: string[];
  /** Challenge id → ISO time it was completed. */
  challenges: Record<string, string>;
  /** Venue id → dances finished together with Babi. */
  sharedDances: Record<string, number>;
  sessions: string[];
  rewardsGranted: string[];
}

export interface SaveData {
  version: typeof CURRENT_SCHEMA_VERSION;
  meta: SaveMeta;
  player: PlayerSave;
  /** Where the player was, to continue from there (validated on load; see checkpoint.ts). */
  position: SavedPosition | null;
  /** Last safe spawn point: the fallback when `position` is not valid any more. */
  checkpoint: Checkpoint | null;
  memories: Record<string, MemoryProgress>;
  achievements: Partial<Record<AchievementId, string>>;
  apartment: {
    bowlFull: boolean;
    washerOn: boolean;
    litterCleaned: number;
    dishesWashed: number;
  };
  /** Princess Babi's apartment (Sirius's bowl and litter box). */
  babiApartment: { bowlFull: boolean; litterCleaned: number };
  /** Future narrative events switch these on (e.g. Babi visiting the apartment). */
  visits: { babi: boolean };
  /** Mapa de Aventuras: discovered places (public and secret), fog of war, map stars. */
  exploration: ExplorationSave;
  /** Restaurante Peruano: the kitchen door and the "Receitas Perdidas" progress. */
  restaurant: RestaurantSave;
  cooking: CookingSave;
  inventory: InventorySave;
  /** Biblioteca da UNESP and the 40s mural: what Luís looked at, and the secret passage. */
  library: LibrarySave;
  /** Biblioteca dos Conhecimentos Proibidos. */
  dungeon: DungeonSave;
  quests: Record<string, QuestProgress>;
  /** Persistent world-object state by `map:objectId` (opened, moved, triggered...). */
  worldObjects: Record<string, string>;
  npcs: Record<string, NpcProgress>;
  minigames: Record<string, MinigameProgress>;
  narrative: NarrativeSave;
  affectionNetwork: AffectionNetworkSave;
  companions: CompanionsSave;
  babiStyle: BabiStyleSave;
  catedex: CatedexSave;
  rhythm: RhythmSave;
  /** "Entrevista com Luís, o Vampiro" (theatre/model.ts): endings, this visit, rewards. */
  theatre: TheatreSave;
  /** BMO Transit (transit/save.ts): lines, trains, journeys, collectibles found. */
  transit: TransitSave;
}

/**
 * Inventory: ids and counts only (definitions live in the item registries).
 * - `ingredients`: stackable ingredients (restaurant).
 * - `items`: unique items (keys, clues, quest items): present or not.
 * - `stacks`: any other stackable item (prepared meals, future collectibles).
 */
export interface InventorySave {
  ingredients: Record<string, number>;
  items: string[];
  stacks: Record<string, number>;
}

/**
 * Progress of one recipe. "Ingredients available" is never stored: it is derived from the
 * inventory (see peru/recipes.ts).
 */
export interface RecipeProgressSave {
  discovered: boolean;
  pageRecovered: boolean;
  learned: boolean;
  /** How many times Luís cooked it (0 = never prepared). */
  timesCooked: number;
  /** Best cooking result: index in TIER_ORDER (cooking/session.ts), null = never cooked. */
  bestResult: number | null;
}

export interface RestaurantSave {
  /** Luís talked to the chef: the kitchen door is open. */
  kitchenUnlocked: boolean;
  /** By recipe id (string, so new recipes need no save migration). */
  recipes: Record<string, RecipeProgressSave>;
}

export interface LibrarySave {
  /** The suspicious shelf opens (set by the future unlocking quest, never by default). */
  dungeonUnlocked: boolean;
  muralSeen: boolean;
  signatureSeen: boolean;
  mysteriousBookSeen: boolean;
  secretShelfExamined: boolean;
  booksRead: string[];
  catalogSearches: string[];
}

export interface DungeonSave {
  doorsOpen: string[];
  puzzlesSolved: string[];
  /** Collectibles ids already picked up (so they never respawn). */
  collected: string[];
  /** Story flags (e.g. `bossDefeated`). */
  flags: string[];
  roomsVisited: string[];
  switchesOn: string[];
  chestsOpened: string[];
  bossesDefeated: string[];
  completed: boolean;
  /** Last safe point inside the dungeon (a spawn id of its map). */
  checkpoint: string | null;
}

export interface LocationDiscovery {
  at: string;
  order: number;
  /** The magical reveal on the world map was already shown. */
  revealed: boolean;
}

export interface ExplorationSave {
  locations: Record<string, LocationDiscovery>;
  /** Fog of war: explored map cells, as a hex bitset (see worldmap/model.ts). */
  explored: string;
  /** Memories whose star was already shown on the map (newer ones twinkle once). */
  mapMemoriesSeen: string[];
  /** Points of interest found (landmarks read...). */
  pointsOfInterest: string[];
}

export interface SavedPosition {
  scene: string;
  x: number;
  y: number;
  facing: Direction;
}

export function newSaveId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `save-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const GAME_VERSION: string =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_APP_VERSION) || '0.1.0';

export function emptySave(now: Date = new Date()): SaveData {
  const at = now.toISOString();
  return {
    version: CURRENT_SCHEMA_VERSION,
    meta: {
      saveId: newSaveId(),
      gameVersion: GAME_VERSION,
      createdAt: at,
      savedAt: at,
      playtimeMs: 0,
      revision: 0,
    },
    player: {
      outfit: null,
      accessories: {},
      unlockedOutfits: [...DEFAULT_UNLOCKED_OUTFITS],
      equipped: {},
      attributes: {},
      lastLocation: null,
      title: null,
    },
    position: null,
    checkpoint: null,
    memories: {},
    achievements: {},
    apartment: { bowlFull: false, washerOn: false, litterCleaned: 0, dishesWashed: 0 },
    babiApartment: { bowlFull: false, litterCleaned: 0 },
    visits: { babi: false },
    exploration: { locations: {}, explored: '', mapMemoriesSeen: [], pointsOfInterest: [] },
    restaurant: { kitchenUnlocked: false, recipes: {} },
    cooking: {
      tutorialDone: false,
      techniques: [],
      tutorials: [],
      sessions: [],
      rewardsGranted: [],
    },
    inventory: { ingredients: {}, items: [], stacks: {} },
    library: {
      dungeonUnlocked: false,
      muralSeen: false,
      signatureSeen: false,
      mysteriousBookSeen: false,
      secretShelfExamined: false,
      booksRead: [],
      catalogSearches: [],
    },
    dungeon: {
      doorsOpen: [],
      puzzlesSolved: [],
      collected: [],
      flags: [],
      roomsVisited: [],
      switchesOn: [],
      chestsOpened: [],
      bossesDefeated: [],
      completed: false,
      checkpoint: null,
    },
    quests: {},
    worldObjects: {},
    npcs: {},
    minigames: {},
    narrative: { completed: {}, pending: [], decisions: {}, milestones: [] },
    affectionNetwork: { viewedEntries: [], connections: [], announced: [] },
    companions: { active: null, members: {} },
    babiStyle: { outfit: 'default', crown: false },
    catedex: { cats: {} },
    rhythm: emptyRhythm(),
    theatre: emptyTheatre(),
    transit: emptyTransit(),
  };
}

// --- validation / normalisation ---------------------------------------------------------------

export const ID_PATTERN = /^[a-z0-9_]{1,64}$/;
/** World-object keys: `map:object_id` (both parts ids). */
const OBJECT_KEY = /^[a-z0-9_]{1,64}(:[a-z0-9_]{1,64})?$/;
const FACINGS: readonly Direction[] = ['up', 'down', 'left', 'right'];
const QUEST_STATUSES: readonly QuestStatus[] = [
  'locked',
  'available',
  'active',
  'completed',
  'failed',
];
const MAX_COUNT = 999;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
const bool = (v: unknown, d = false): boolean => (typeof v === 'boolean' ? v : d);
const count = (v: unknown, max = Number.MAX_SAFE_INTEGER): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(max, Math.floor(v)) : 0;
const str = (v: unknown): string | null => (typeof v === 'string' && v.length < 200 ? v : null);
const isoOrNull = (v: unknown): string | null =>
  typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null;

/** A list of distinct ids (unknown shapes are dropped, unknown ids are kept). */
export function parseIds(raw: unknown, pattern: RegExp = ID_PATTERN): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((v): v is string => typeof v === 'string' && pattern.test(v)))];
}

/** id → T for every entry whose key is an id and whose value parses. */
function record<T>(
  raw: unknown,
  parse: (v: unknown) => T | null,
  pattern: RegExp = ID_PATTERN,
): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [id, v] of Object.entries(obj(raw))) {
    if (!pattern.test(id)) continue;
    const parsed = parse(v);
    if (parsed !== null) out[id] = parsed;
  }
  return out;
}

function counts(raw: unknown): Record<string, number> {
  return record(raw, (v) => {
    const n = count(v, MAX_COUNT);
    return n > 0 ? n : null;
  });
}

function parseMeta(raw: Obj, base: SaveMeta): SaveMeta {
  return {
    saveId:
      typeof raw.saveId === 'string' && /^[\w-]{4,64}$/.test(raw.saveId) ? raw.saveId : base.saveId,
    gameVersion: str(raw.gameVersion) ?? base.gameVersion,
    createdAt: isoOrNull(raw.createdAt) ?? base.createdAt,
    savedAt: isoOrNull(raw.savedAt) ?? base.savedAt,
    playtimeMs: count(raw.playtimeMs),
    revision: count(raw.revision),
  };
}

function parsePlayer(raw: Obj): PlayerSave {
  const accessories: Partial<Record<AccessoryId, boolean>> = {};
  for (const [k, v] of Object.entries(obj(raw.accessories))) {
    if (typeof v === 'boolean' && ID_PATTERN.test(k)) accessories[k as AccessoryId] = v;
  }
  const unlocked = parseIds(raw.unlockedOutfits);
  return {
    outfit: typeof raw.outfit === 'string' ? (raw.outfit as OutfitId) : null,
    accessories,
    unlockedOutfits: [...new Set([...DEFAULT_UNLOCKED_OUTFITS, ...unlocked])],
    equipped: record(raw.equipped, (v) => (typeof v === 'string' && ID_PATTERN.test(v) ? v : null)),
    attributes: record(raw.attributes, (v) =>
      typeof v === 'number' && Number.isFinite(v) ? v : null,
    ),
    lastLocation:
      typeof raw.lastLocation === 'string' && ID_PATTERN.test(raw.lastLocation)
        ? raw.lastLocation
        : null,
    title:
      raw.title === 'none' || (ACHIEVEMENT_IDS as readonly unknown[]).includes(raw.title)
        ? (raw.title as AchievementId | 'none')
        : null,
  };
}

function parseMemories(raw: unknown): Record<string, MemoryProgress> {
  const out = record<MemoryProgress>(raw, (v) => {
    const e = obj(v);
    const at = isoOrNull(e.at);
    if (!at) return null;
    return {
      at,
      order: count(e.order),
      notified: bool(e.notified, true),
      viewed: bool(e.viewed),
    };
  });
  // Old or hand-edited saves without an order: number them by time.
  const missing = Object.entries(out).filter(([, m]) => m.order === 0);
  if (missing.length > 0) {
    const sorted = Object.entries(out).sort(
      ([, a], [, b]) => (a.order || Infinity) - (b.order || Infinity) || a.at.localeCompare(b.at),
    );
    sorted.forEach(([id, m], i) => {
      out[id] = { ...m, order: i + 1 };
    });
  }
  return out;
}

function parseExploration(raw: Obj): ExplorationSave {
  const locations = record<LocationDiscovery>(raw.locations, (v) => {
    const e = obj(v);
    if (typeof e.at !== 'string') return null;
    return { at: e.at, order: count(e.order), revealed: e.revealed === true };
  });
  const explored =
    typeof raw.explored === 'string' && /^[0-9a-f]*$/.test(raw.explored) ? raw.explored : '';
  return {
    locations,
    explored,
    mapMemoriesSeen: parseIds(raw.mapMemoriesSeen),
    pointsOfInterest: parseIds(raw.pointsOfInterest),
  };
}

function parseRestaurant(raw: Obj): RestaurantSave {
  const recipes = record<RecipeProgressSave>(raw.recipes, (v) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const e = v as Obj;
    return {
      discovered: e.discovered === true,
      pageRecovered: e.pageRecovered === true,
      learned: e.learned === true,
      timesCooked: count(e.timesCooked),
      bestResult:
        typeof e.bestResult === 'number' &&
        Number.isInteger(e.bestResult) &&
        e.bestResult >= 0 &&
        e.bestResult <= 3
          ? e.bestResult
          : null,
    };
  });
  return { kitchenUnlocked: raw.kitchenUnlocked === true, recipes };
}

function parseLibrary(raw: Obj): LibrarySave {
  return {
    dungeonUnlocked: raw.dungeonUnlocked === true,
    muralSeen: raw.muralSeen === true,
    signatureSeen: raw.signatureSeen === true,
    mysteriousBookSeen: raw.mysteriousBookSeen === true,
    secretShelfExamined: raw.secretShelfExamined === true,
    booksRead: parseIds(raw.booksRead),
    catalogSearches: parseIds(raw.catalogSearches),
  };
}

function parseDungeon(raw: Obj): DungeonSave {
  return {
    doorsOpen: parseIds(raw.doorsOpen),
    puzzlesSolved: parseIds(raw.puzzlesSolved),
    collected: parseIds(raw.collected),
    flags: parseIds(raw.flags),
    roomsVisited: parseIds(raw.roomsVisited),
    switchesOn: parseIds(raw.switchesOn),
    chestsOpened: parseIds(raw.chestsOpened),
    bossesDefeated: parseIds(raw.bossesDefeated),
    completed: raw.completed === true,
    checkpoint:
      typeof raw.checkpoint === 'string' && ID_PATTERN.test(raw.checkpoint) ? raw.checkpoint : null,
  };
}

function parseQuest(v: unknown): QuestProgress | null {
  const e = obj(v);
  if (!QUEST_STATUSES.includes(e.status as QuestStatus)) return null;
  return {
    status: e.status as QuestStatus,
    currentObjective:
      typeof e.currentObjective === 'string' && ID_PATTERN.test(e.currentObjective)
        ? e.currentObjective
        : null,
    completedObjectives: parseIds(e.completedObjectives),
    counters: record(e.counters, (n) => (count(n) > 0 ? count(n) : null)),
    flags: parseIds(e.flags),
    rewardsGranted: parseIds(e.rewardsGranted),
    startedAt: isoOrNull(e.startedAt),
    completedAt: isoOrNull(e.completedAt),
  };
}

function parseBabiStyle(e: Record<string, unknown>): BabiStyleSave {
  const outfit = e.outfit === 'gown' || e.outfit === 'frost' ? e.outfit : 'default';
  return { outfit, crown: e.crown === true };
}

function parseNpc(v: unknown): NpcProgress | null {
  const e = obj(v);
  return {
    met: e.met === true,
    conversations: parseIds(e.conversations),
    flags: parseIds(e.flags),
  };
}

function parseMinigame(v: unknown): MinigameProgress | null {
  const e = obj(v);
  return {
    unlocked: e.unlocked === true,
    tutorialDone: e.tutorialDone === true,
    firstCompletedAt: isoOrNull(e.firstCompletedAt),
    completions: count(e.completions),
    best: typeof e.best === 'number' && Number.isFinite(e.best) ? e.best : null,
    rewardsGranted: parseIds(e.rewardsGranted),
  };
}

function parseNarrative(raw: Obj): NarrativeSave {
  const completed = record(raw.completed, isoOrNull);
  return {
    completed,
    pending: parseIds(raw.pending).filter((id) => completed[id] === undefined),
    decisions: record(raw.decisions, (v) =>
      typeof v === 'string' && ID_PATTERN.test(v) ? v : null,
    ),
    milestones: parseIds(raw.milestones),
  };
}

function parsePosition(raw: unknown): SavedPosition | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Obj;
  if (typeof p.scene !== 'string' || !ID_PATTERN.test(p.scene)) return null;
  if (typeof p.x !== 'number' || typeof p.y !== 'number') return null;
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  const facing = FACINGS.includes(p.facing as Direction) ? (p.facing as Direction) : 'down';
  return { scene: p.scene, x: p.x, y: p.y, facing };
}

function parseCheckpoint(raw: unknown): Checkpoint | null {
  const p = obj(raw);
  if (typeof p.scene !== 'string' || !ID_PATTERN.test(p.scene)) return null;
  if (typeof p.spawn !== 'string' || !ID_PATTERN.test(p.spawn)) return null;
  const facing = FACINGS.includes(p.facing as Direction) ? (p.facing as Direction) : 'down';
  return { scene: p.scene, spawn: p.spawn, facing };
}

const COMPANION_MODES: readonly CompanionMode[] = ['independent', 'following', 'waiting'];
const idOrNull = (v: unknown): string | null =>
  typeof v === 'string' && ID_PATTERN.test(v) ? v : null;
const tileCoord = (v: unknown): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 10000 ? v : null;

function parseCompanions(raw: Obj): CompanionsSave {
  const members = record<CompanionProgress>(raw.members, (v) => {
    const e = obj(v);
    const w = obj(e.waitingAt);
    const scene = idOrNull(w.scene);
    const tx = tileCoord(w.tx);
    const ty = tileCoord(w.ty);
    const waitingAt = scene && tx !== null && ty !== null ? { scene, tx, ty } : null;
    let mode = COMPANION_MODES.includes(e.mode as CompanionMode)
      ? (e.mode as CompanionMode)
      : 'independent';
    // Waiting without a valid place: safest is to keep her with Luís (never lost).
    if (mode === 'waiting' && !waitingAt) mode = 'following';
    return {
      mode,
      waitingAt: mode === 'waiting' ? waitingAt : null,
      location: idOrNull(e.location),
    };
  });
  // At most one active companion; the others go back to their routine.
  let active = idOrNull(raw.active);
  if (active && members[active]?.mode === 'independent') active = null;
  if (!active) {
    active = Object.entries(members).find(([, m]) => m.mode !== 'independent')?.[0] ?? null;
  }
  for (const [id, m] of Object.entries(members)) {
    if (id !== active && m.mode !== 'independent') {
      members[id] = { mode: 'independent', waitingAt: null, location: m.location };
    }
  }
  return { active, members };
}

function parseCatedex(raw: Obj): CatedexSave {
  const cats = record<CatedexEntrySave>(raw.cats, (v) => {
    const e = obj(v);
    const at = isoOrNull(e.at);
    if (!at) return null;
    return {
      at,
      order: count(e.order),
      source: idOrNull(e.source) ?? 'interact',
      knowledge: parseIds(e.knowledge),
      notified: bool(e.notified, true),
      viewed: bool(e.viewed),
    };
  });
  // Missing or repeated orders: renumber by time (stable, idempotent).
  const sorted = Object.entries(cats).sort(
    ([, a], [, b]) => (a.order || Infinity) - (b.order || Infinity) || a.at.localeCompare(b.at),
  );
  sorted.forEach(([id, c], i) => {
    cats[id] = { ...c, order: i + 1 };
  });
  return { cats };
}

export function emptyRhythm(): RhythmSave {
  return {
    records: { discovered: {}, collected: {}, announced: [] },
    tracks: {},
    venues: {},
    heard: [],
    challenges: {},
    sharedDances: {},
    sessions: [],
    rewardsGranted: [],
  };
}

const RHYTHM_DIFFICULTIES: readonly RhythmDifficulty[] = ['tranquilo', 'animado', 'insano'];
const RHYTHM_CLASSES: readonly RhythmClass[] = ['dancar', 'mandou_bem', 'que_ritmo', 'estrela'];

function parseRhythmBest(v: unknown): RhythmBest | null {
  const e = obj(v);
  const accuracy = typeof e.accuracy === 'number' && Number.isFinite(e.accuracy) ? e.accuracy : -1;
  if (accuracy < 0 || accuracy > 1) return null;
  return {
    score: count(e.score),
    accuracy,
    maxCombo: count(e.maxCombo),
    className: RHYTHM_CLASSES.includes(e.className as RhythmClass)
      ? (e.className as RhythmClass)
      : 'dancar',
  };
}

function parseRhythm(raw: Obj): RhythmSave {
  const records = obj(raw.records);
  const collected = record(records.collected, isoOrNull);
  const discovered = record(records.discovered, isoOrNull);
  // Collected implies discovered.
  for (const [id, at] of Object.entries(collected)) discovered[id] ??= at;
  return {
    records: { discovered, collected, announced: parseIds(records.announced) },
    tracks: record(raw.tracks, (v) => {
      const e = obj(v);
      const at = isoOrNull(e.discoveredAt);
      if (!at) return null;
      const best: Partial<Record<RhythmDifficulty, RhythmBest>> = {};
      for (const d of RHYTHM_DIFFICULTIES) {
        const b = parseRhythmBest(obj(e.best)[d]);
        if (b && obj(e.best)[d] !== undefined) best[d] = b;
      }
      return { discoveredAt: at, completions: count(e.completions), best };
    }),
    venues: counts(raw.venues),
    heard: parseIds(raw.heard),
    challenges: record(raw.challenges, isoOrNull),
    sharedDances: counts(raw.sharedDances),
    sessions: parseIds(raw.sessions).slice(-RHYTHM_SESSION_MEMORY),
    rewardsGranted: parseIds(raw.rewardsGranted),
  };
}

/**
 * Normalises a save of the CURRENT schema: keeps known fields with the right types and drops
 * malformed entries; missing fields get defaults. Older schemas go through `migrateSave`
 * first (parseSave does that too). Unknown ids are kept: content may be added later.
 */
export function parseSave(raw: unknown): SaveData {
  const base = emptySave();
  if (!raw || typeof raw !== 'object') return base;
  let r = raw as Obj;
  if (typeof r.version !== 'number' || r.version < CURRENT_SCHEMA_VERSION) {
    r = migrateSave(r).data;
  }
  const apartment = obj(r.apartment);
  const babiApartment = obj(r.babiApartment);
  const inventory = obj(r.inventory);
  const cooking = obj(r.cooking);
  const network = obj(r.affectionNetwork);
  const stamp = (v: unknown): Partial<Record<AchievementId, string>> => {
    const out: Partial<Record<AchievementId, string>> = {};
    for (const id of ACHIEVEMENT_IDS) {
      const at = isoOrNull(obj(v)[id]);
      if (at) out[id] = at;
    }
    return out;
  };
  return {
    version: CURRENT_SCHEMA_VERSION,
    meta: parseMeta(obj(r.meta), base.meta),
    player: parsePlayer(obj(r.player)),
    position: parsePosition(r.position),
    checkpoint: parseCheckpoint(r.checkpoint),
    memories: parseMemories(r.memories),
    achievements: stamp(r.achievements),
    apartment: {
      bowlFull: bool(apartment.bowlFull),
      washerOn: bool(apartment.washerOn),
      litterCleaned: count(apartment.litterCleaned),
      dishesWashed: count(apartment.dishesWashed),
    },
    babiApartment: {
      bowlFull: bool(babiApartment.bowlFull),
      litterCleaned: count(babiApartment.litterCleaned),
    },
    visits: { babi: bool(obj(r.visits).babi) },
    exploration: parseExploration(obj(r.exploration)),
    restaurant: parseRestaurant(obj(r.restaurant)),
    cooking: {
      tutorialDone: bool(cooking.tutorialDone),
      techniques: parseIds(cooking.techniques),
      tutorials: parseIds(cooking.tutorials),
      sessions: parseIds(cooking.sessions).slice(-COOKING_SESSION_MEMORY),
      rewardsGranted: parseIds(cooking.rewardsGranted),
    },
    inventory: {
      ingredients: counts(inventory.ingredients),
      items: parseIds(inventory.items),
      stacks: counts(inventory.stacks),
    },
    library: parseLibrary(obj(r.library)),
    dungeon: parseDungeon(obj(r.dungeon)),
    quests: record(r.quests, parseQuest),
    worldObjects: record(
      r.worldObjects,
      (v) => (typeof v === 'string' && ID_PATTERN.test(v) ? v : null),
      OBJECT_KEY,
    ),
    npcs: record(r.npcs, parseNpc),
    minigames: record(r.minigames, parseMinigame),
    narrative: parseNarrative(obj(r.narrative)),
    affectionNetwork: {
      viewedEntries: parseIds(network.viewedEntries, OBJECT_KEY),
      connections: parseIds(network.connections),
      announced: parseIds(network.announced, OBJECT_KEY),
    },
    companions: parseCompanions(obj(r.companions)),
    babiStyle: parseBabiStyle(obj(r.babiStyle)),
    catedex: parseCatedex(obj(r.catedex)),
    rhythm: parseRhythm(obj(r.rhythm)),
    theatre: parseTheatre(r.theatre),
    transit: parseTransit(r.transit),
  };
}

// --- the store -------------------------------------------------------------------------------

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

/** localStorage key of the local journal (the in-browser copy of the current adventure). */
export const SAVE_KEY = 'bmo:be-more-affection:save';

/**
 * How a change should reach the disk (see autosave.ts):
 * - `passive`: position, fog, playtime: only with the next periodic/other save;
 * - `normal`: ordinary progress, debounced;
 * - `important`: discoveries, quests, unique items...: saved almost immediately.
 */
export type SavePriority = 'passive' | 'normal' | 'important';

export interface SaveChange {
  revision: number;
  priority: SavePriority;
  reason?: string;
}

export interface UpdateOptions {
  priority?: SavePriority;
  /** Short label for logs/dev tools ("discover_location"...). */
  reason?: string;
}

/**
 * The one in-memory adventure every scene shares. Changes go through `update()`, which
 * validates the result, bumps the revision, mirrors it to the local journal and notifies
 * listeners (the autosave scheduler, the save indicator...). Storage failures never break
 * the game: it keeps working with the in-memory state.
 */
export class SaveStore {
  private state: SaveData;
  private readonly listeners = new Set<(change: SaveChange) => void>();
  /** Writes are refused (a save from a newer game version was loaded: never overwrite it). */
  readOnly = false;

  constructor(
    private readonly storage: StorageLike | null = defaultStorage(),
    private readonly key = SAVE_KEY,
    private readonly now: () => Date = () => new Date(),
    initial?: SaveData,
  ) {
    this.state = initial ?? this.load();
  }

  get data(): Readonly<SaveData> {
    return this.state;
  }

  get revision(): number {
    return this.state.meta.revision;
  }

  /**
   * Applies a change to a copy and keeps it only if it validates. Several domains changed in
   * one callback are saved together (atomic for the save file).
   */
  update(change: (draft: SaveData) => void, options: UpdateOptions = {}): void {
    const draft = structuredClone(this.state);
    change(draft);
    const next = parseSave(draft);
    next.meta = { ...next.meta, revision: this.state.meta.revision + 1 };
    this.state = next;
    this.journal();
    this.emit({
      revision: next.meta.revision,
      priority: options.priority ?? 'normal',
      reason: options.reason,
    });
  }

  /** Replaces the whole adventure (load, new game, import, recovery). */
  replace(data: SaveData, reason = 'replace'): void {
    this.state = data;
    this.journal();
    this.emit({ revision: data.meta.revision, priority: 'important', reason });
  }

  /** Counts play time without asking for a save of its own. */
  addPlaytime(ms: number): void {
    if (!(ms > 0)) return;
    this.state = {
      ...this.state,
      meta: { ...this.state.meta, playtimeMs: this.state.meta.playtimeMs + Math.floor(ms) },
    };
  }

  /** A copy stamped for writing to disk. */
  snapshot(): SaveData {
    const copy = structuredClone(this.state);
    copy.meta.savedAt = this.now().toISOString();
    copy.meta.gameVersion = GAME_VERSION;
    return copy;
  }

  subscribe(listener: (change: SaveChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  isMemoryDiscovered(id: string): boolean {
    return this.state.memories[id] !== undefined;
  }

  /** Returns true only the first time, so callers can celebrate. */
  discoverMemory(id: MemoryId): boolean {
    if (this.isMemoryDiscovered(id)) return false;
    const at = this.now().toISOString();
    this.update(
      (d) => {
        const order = Object.keys(d.memories).length + 1;
        d.memories[id] = { at, order, notified: false, viewed: false };
      },
      { priority: 'important', reason: 'discover_memory' },
    );
    return true;
  }

  /** Returns true only the first time. */
  unlockAchievement(id: AchievementId): boolean {
    if (this.state.achievements[id] !== undefined) return false;
    const at = this.now().toISOString();
    this.update(
      (d) => {
        d.achievements[id] = at;
      },
      { priority: 'important', reason: 'achievement' },
    );
    return true;
  }

  private emit(change: SaveChange): void {
    for (const listener of this.listeners) listener(change);
  }

  private load(): SaveData {
    try {
      const text = this.storage?.getItem(this.key);
      return text ? parseSave(JSON.parse(text)) : emptySave(this.now());
    } catch {
      return emptySave(this.now());
    }
  }

  /** Mirrors the state to the local journal (cheap: the browser batches its own writes). */
  private journal(): void {
    if (this.readOnly) return;
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.state));
    } catch {
      // Ignore: the durable repository and the in-memory state still work.
    }
  }
}

export function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
