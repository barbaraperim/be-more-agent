import type { OutfitId } from '../characters/types';
import type { Direction } from '../overworld/world';
import type {
  Checkpoint,
  MemoryId,
  MinigameProgress,
  NpcProgress,
  QuestProgress,
  SaveData,
  SavePriority,
  SaveStore,
} from './save';
import { COOKING_SESSION_MEMORY, ID_PATTERN } from './save';

/**
 * Domain actions on the adventure save. Each one is a pure function on a draft (so several can
 * run inside ONE `store.update()` and land on disk together) and is idempotent: repeating it
 * never duplicates an item, a reward or a discovery. `GameState` wraps them with the right
 * autosave priority and emits gameplay events. See docs/save-system.md.
 */

const MAX_STACK = 999;
const nowIso = () => new Date().toISOString();

function addUnique(list: string[], id: string): boolean {
  if (list.includes(id)) return false;
  list.push(id);
  return true;
}

function assertId(id: string): void {
  if (!ID_PATTERN.test(id)) throw new Error(`Invalid id "${id}"`);
}

// --- player ----------------------------------------------------------------------------------

export function setOutfit(d: SaveData, outfit: OutfitId): boolean {
  if (outfit !== 'default' && !d.player.unlockedOutfits.includes(outfit)) return false;
  if (d.player.outfit === outfit) return false;
  d.player.outfit = outfit;
  return true;
}

export function unlockOutfit(d: SaveData, outfit: string): boolean {
  assertId(outfit);
  return addUnique(d.player.unlockedOutfits, outfit);
}

export function setCheckpoint(d: SaveData, checkpoint: Checkpoint): boolean {
  const c = d.checkpoint;
  if (
    c &&
    c.scene === checkpoint.scene &&
    c.spawn === checkpoint.spawn &&
    c.facing === checkpoint.facing
  ) {
    return false;
  }
  d.checkpoint = { ...checkpoint };
  return true;
}

// --- memories --------------------------------------------------------------------------------

export function discoverMemory(d: SaveData, id: MemoryId | string, at = nowIso()): boolean {
  assertId(id);
  if (d.memories[id]) return false;
  d.memories[id] = {
    at,
    order: Object.keys(d.memories).length + 1,
    notified: false,
    viewed: false,
  };
  return true;
}

export function markMemoryNotified(d: SaveData, id: string): boolean {
  const m = d.memories[id];
  if (!m || m.notified) return false;
  m.notified = true;
  return true;
}

export function markMemoryViewed(d: SaveData, id: string): boolean {
  const m = d.memories[id];
  if (!m || m.viewed) return false;
  m.viewed = true;
  return true;
}

/** Discovered memories whose "new memory" notification was not shown yet (e.g. closed mid-way). */
export function pendingMemoryNotifications(d: Readonly<SaveData>): string[] {
  return Object.entries(d.memories)
    .filter(([, m]) => !m.notified)
    .sort(([, a], [, b]) => a.order - b.order)
    .map(([id]) => id);
}

// --- inventory -------------------------------------------------------------------------------

export type InventoryKind = 'ingredient' | 'stack' | 'unique';

/** Adds a stackable item (never above 999) or a unique one (once). Returns how many were added. */
export function addItem(
  d: SaveData,
  id: string,
  quantity = 1,
  kind: InventoryKind = 'stack',
): number {
  assertId(id);
  if (kind === 'unique') return addUnique(d.inventory.items, id) ? 1 : 0;
  const n = Math.floor(quantity);
  if (!(n > 0)) return 0;
  const bag = kind === 'ingredient' ? d.inventory.ingredients : d.inventory.stacks;
  const before = bag[id] ?? 0;
  bag[id] = Math.min(MAX_STACK, before + n);
  return bag[id] - before;
}

/** Removes items. Nothing is removed (false) if there are not enough: never negative. */
export function removeItem(
  d: SaveData,
  id: string,
  quantity = 1,
  kind: InventoryKind = 'stack',
): boolean {
  if (kind === 'unique') {
    const i = d.inventory.items.indexOf(id);
    if (i < 0) return false;
    d.inventory.items.splice(i, 1);
    return true;
  }
  const n = Math.floor(quantity);
  const bag = kind === 'ingredient' ? d.inventory.ingredients : d.inventory.stacks;
  const have = bag[id] ?? 0;
  if (!(n > 0) || have < n) return false;
  if (have === n) {
    const rest = Object.fromEntries(Object.entries(bag).filter(([k]) => k !== id));
    if (kind === 'ingredient') d.inventory.ingredients = rest;
    else d.inventory.stacks = rest;
  } else bag[id] = have - n;
  return true;
}

export function itemCount(
  d: Readonly<SaveData>,
  id: string,
  kind: InventoryKind = 'stack',
): number {
  if (kind === 'unique') return d.inventory.items.includes(id) ? 1 : 0;
  return (kind === 'ingredient' ? d.inventory.ingredients : d.inventory.stacks)[id] ?? 0;
}

// --- cooking ---------------------------------------------------------------------------------

export interface CookingCommit {
  /** The cooking session's unique id: the same session is never committed twice. */
  sessionId: string;
  recipeId: string;
  /** Ingredient id → amount used (validated and consumed here, never before). */
  ingredients: readonly { id: string; amount: number }[];
  /** Meal item added to the inventory (a stack), if the recipe produces one. */
  mealId?: string;
  /** The result, as an index in TIER_ORDER (cooking/session.ts). */
  result?: number;
  /** The recipe's guided tutorial was played. */
  tutorial?: boolean;
  /** Techniques explained during this session. */
  techniques?: readonly string[];
  /** Unique rewards (granted once ever, by id). */
  rewards?: readonly QuestReward[];
  /** Quest objectives this dish completes (only for quests that are not finished). */
  objectives?: readonly { questId: string; objectiveId: string }[];
}

export type CookingCommitOutcome =
  | { status: 'committed'; firstTime: boolean; newBest: boolean }
  | { status: 'duplicate' }
  | { status: 'missing'; missing: string[] };

/**
 * Finishes a cooking session in ONE consistent change: validates and uses the ingredients,
 * adds the meal, updates the recipe's progress (times cooked, best result), tutorials, quest
 * objectives and unique rewards. Idempotent by session id: a repeated commit (a retry after a
 * failed write, a double press) changes nothing. If an ingredient is missing nothing changes.
 */
export function commitCooking(d: SaveData, c: CookingCommit): CookingCommitOutcome {
  assertId(c.sessionId);
  if (d.cooking.sessions.includes(c.sessionId)) return { status: 'duplicate' };
  const missing = c.ingredients
    .filter(({ id, amount }) => (d.inventory.ingredients[id] ?? 0) < amount)
    .map(({ id }) => id);
  if (missing.length > 0) return { status: 'missing', missing };

  for (const { id, amount } of c.ingredients) removeItem(d, id, amount, 'ingredient');
  const entry = (d.restaurant.recipes[c.recipeId] ??= {
    discovered: true,
    pageRecovered: false,
    learned: false,
    timesCooked: 0,
    bestResult: null,
  });
  const firstTime = entry.timesCooked === 0;
  entry.discovered = true;
  entry.timesCooked += 1;
  let newBest = false;
  if (c.result !== undefined && (entry.bestResult === null || c.result > entry.bestResult)) {
    newBest = entry.bestResult !== null;
    entry.bestResult = c.result;
  }
  if (c.mealId) addItem(d, c.mealId, 1, 'stack');
  if (c.tutorial) {
    addUnique(d.cooking.tutorials, c.recipeId);
    d.cooking.tutorialDone = true;
  }
  for (const t of c.techniques ?? []) addUnique(d.cooking.techniques, t);
  for (const reward of c.rewards ?? []) grantCookingReward(d, reward);
  for (const o of c.objectives ?? []) {
    const q = d.quests[o.questId];
    if (q && q.status !== 'completed' && q.status !== 'failed') {
      completeObjective(
        d,
        o.questId,
        o.objectiveId,
        q.currentObjective === o.objectiveId ? null : q.currentObjective,
      );
    }
  }
  d.cooking.sessions.push(c.sessionId);
  d.cooking.sessions = d.cooking.sessions.slice(-COOKING_SESSION_MEMORY);
  return { status: 'committed', firstTime, newBest };
}

/** Grants a cooking reward once ever (by id). True when it was granted now. */
export function grantCookingReward(d: SaveData, reward: QuestReward): boolean {
  assertId(reward.id);
  if (d.cooking.rewardsGranted.includes(reward.id)) return false;
  reward.apply(d);
  d.cooking.rewardsGranted.push(reward.id);
  return true;
}

/** A technique's explanation was shown (it is not repeated outside tutorials). */
export function markTechniqueExplained(d: SaveData, technique: string): boolean {
  assertId(technique);
  return addUnique(d.cooking.techniques, technique);
}

// --- quests ----------------------------------------------------------------------------------

function quest(d: SaveData, id: string): QuestProgress {
  assertId(id);
  return (d.quests[id] ??= {
    status: 'locked',
    currentObjective: null,
    completedObjectives: [],
    counters: {},
    flags: [],
    rewardsGranted: [],
    startedAt: null,
    completedAt: null,
  });
}

export function makeQuestAvailable(d: SaveData, id: string): boolean {
  const q = quest(d, id);
  if (q.status !== 'locked') return false;
  q.status = 'available';
  return true;
}

export function startQuest(
  d: SaveData,
  id: string,
  firstObjective: string | null = null,
  at = nowIso(),
): boolean {
  const q = quest(d, id);
  if (q.status === 'active' || q.status === 'completed' || q.status === 'failed') return false;
  q.status = 'active';
  q.startedAt = at;
  q.currentObjective = firstObjective;
  return true;
}

/** Completes an objective once (later calls are no-ops). */
export function completeObjective(
  d: SaveData,
  questId: string,
  objectiveId: string,
  next: string | null = null,
): boolean {
  assertId(objectiveId);
  const q = quest(d, questId);
  if (q.status === 'completed' || q.status === 'failed') return false;
  if (!addUnique(q.completedObjectives, objectiveId)) return false;
  if (q.status === 'locked' || q.status === 'available') q.status = 'active';
  q.currentObjective = next;
  return true;
}

/** Raises an objective counter up to `target` (completing the objective when reached). */
export function advanceObjective(
  d: SaveData,
  questId: string,
  objectiveId: string,
  target: number,
  by = 1,
): number {
  const q = quest(d, questId);
  if (q.completedObjectives.includes(objectiveId)) return target;
  const value = Math.min(target, (q.counters[objectiveId] ?? 0) + Math.max(0, Math.floor(by)));
  q.counters[objectiveId] = value;
  if (value >= target)
    completeObjective(
      d,
      questId,
      objectiveId,
      q.currentObjective === objectiveId ? null : q.currentObjective,
    );
  return value;
}

export interface QuestReward {
  /** Stable reward id: granted at most once per quest. */
  id: string;
  apply: (d: SaveData) => void;
}

/**
 * Completes a quest and grants its rewards exactly once, in the same change. Completing again
 * (or reloading and completing again) grants nothing new.
 */
export function completeQuest(
  d: SaveData,
  id: string,
  rewards: readonly QuestReward[] = [],
  followUps: readonly string[] = [],
  at = nowIso(),
): boolean {
  const q = quest(d, id);
  if (q.status === 'failed') return false;
  const wasCompleted = q.status === 'completed';
  for (const reward of rewards) {
    if (q.rewardsGranted.includes(reward.id)) continue;
    reward.apply(d);
    q.rewardsGranted.push(reward.id);
  }
  for (const next of followUps) makeQuestAvailable(d, next);
  if (wasCompleted) return false;
  q.status = 'completed';
  q.completedAt = at;
  q.currentObjective = null;
  return true;
}

/** Only for quests whose design allows failing. */
export function failQuest(d: SaveData, id: string): boolean {
  const q = quest(d, id);
  if (q.status !== 'active') return false;
  q.status = 'failed';
  return true;
}

export function setQuestFlag(d: SaveData, questId: string, flag: string): boolean {
  assertId(flag);
  return addUnique(quest(d, questId).flags, flag);
}

export function activeQuests(d: Readonly<SaveData>): string[] {
  return Object.entries(d.quests)
    .filter(([, q]) => q.status === 'active')
    .map(([id]) => id);
}

// --- world objects, dungeon ------------------------------------------------------------------

/** Key for a persistent world object: `map:object` (object ids come from Tiled). */
export function objectKey(mapId: string, objectId: string): string {
  assertId(mapId);
  assertId(objectId);
  return `${mapId}:${objectId}`;
}

export function setWorldObject(
  d: SaveData,
  mapId: string,
  objectId: string,
  state: string,
): boolean {
  assertId(state);
  const key = objectKey(mapId, objectId);
  if (d.worldObjects[key] === state) return false;
  d.worldObjects[key] = state;
  return true;
}

export function worldObjectState(
  d: Readonly<SaveData>,
  mapId: string,
  objectId: string,
): string | null {
  return d.worldObjects[`${mapId}:${objectId}`] ?? null;
}

export const unlockDoor = (d: SaveData, doorId: string) => (
  assertId(doorId),
  addUnique(d.dungeon.doorsOpen, doorId)
);
export const completePuzzle = (d: SaveData, puzzleId: string) => (
  assertId(puzzleId),
  addUnique(d.dungeon.puzzlesSolved, puzzleId)
);
export const activateSwitch = (d: SaveData, id: string) => (
  assertId(id),
  addUnique(d.dungeon.switchesOn, id)
);
export const openChest = (d: SaveData, id: string) => (
  assertId(id),
  addUnique(d.dungeon.chestsOpened, id)
);
export const visitDungeonRoom = (d: SaveData, id: string) => (
  assertId(id),
  addUnique(d.dungeon.roomsVisited, id)
);
export const defeatBoss = (d: SaveData, id: string) => (
  assertId(id),
  addUnique(d.dungeon.bossesDefeated, id)
);

/**
 * How dungeon state behaves when the player leaves and comes back. Permanent progress (doors,
 * solved puzzles, chests, keys, pages, bosses) always persists; these only choose what resets.
 */
export interface DungeonResetPolicy {
  /** Ordinary enemies respawn on re-entry (they are never saved). */
  enemiesRespawn: boolean;
  /** Switches of unsolved puzzles go back to off. */
  resetUnsolvedSwitches: boolean;
}

export const DEFAULT_DUNGEON_RESET: DungeonResetPolicy = {
  enemiesRespawn: true,
  resetUnsolvedSwitches: true,
};

/** Applies the reset policy on dungeon entry. `switchPuzzle` maps switch id → puzzle id. */
export function applyDungeonReset(
  d: SaveData,
  policy: DungeonResetPolicy,
  switchPuzzle: Readonly<Record<string, string>>,
): void {
  if (!policy.resetUnsolvedSwitches) return;
  d.dungeon.switchesOn = d.dungeon.switchesOn.filter((s) => {
    const puzzle = switchPuzzle[s];
    return puzzle === undefined || d.dungeon.puzzlesSolved.includes(puzzle);
  });
}

// --- NPCs, minigames, narrative, Rede de Afetos -----------------------------------------------

function npc(d: SaveData, id: string): NpcProgress {
  assertId(id);
  return (d.npcs[id] ??= { met: false, conversations: [], flags: [] });
}

export function meetNpc(d: SaveData, id: string): boolean {
  const n = npc(d, id);
  if (n.met) return false;
  n.met = true;
  return true;
}

export function completeConversation(d: SaveData, npcId: string, conversationId: string): boolean {
  assertId(conversationId);
  const n = npc(d, npcId);
  n.met = true;
  return addUnique(n.conversations, conversationId);
}

export function setNpcFlag(d: SaveData, npcId: string, flag: string): boolean {
  assertId(flag);
  return addUnique(npc(d, npcId).flags, flag);
}

function minigame(d: SaveData, id: string): MinigameProgress {
  assertId(id);
  return (d.minigames[id] ??= {
    unlocked: false,
    tutorialDone: false,
    firstCompletedAt: null,
    completions: 0,
    best: null,
    rewardsGranted: [],
  });
}

export function unlockMinigame(d: SaveData, id: string): boolean {
  const m = minigame(d, id);
  if (m.unlocked) return false;
  m.unlocked = true;
  return true;
}

export interface MinigameOutcome {
  score?: number;
  /** Lower is better (a time, a number of moves). Default: higher is better. */
  lowerIsBetter?: boolean;
  /** Rewards granted once: id → apply. */
  rewards?: readonly QuestReward[];
  tutorialDone?: boolean;
}

/** Records a finished run (call once, at the minigame's own safe boundary). True if a new record. */
export function completeMinigame(
  d: SaveData,
  id: string,
  outcome: MinigameOutcome = {},
  at = nowIso(),
): boolean {
  const m = minigame(d, id);
  m.unlocked = true;
  m.completions += 1;
  m.firstCompletedAt ??= at;
  if (outcome.tutorialDone) m.tutorialDone = true;
  for (const reward of outcome.rewards ?? []) {
    if (m.rewardsGranted.includes(reward.id)) continue;
    reward.apply(d);
    m.rewardsGranted.push(reward.id);
  }
  const s = outcome.score;
  if (s === undefined || !Number.isFinite(s)) return false;
  const better = m.best === null || (outcome.lowerIsBetter ? s < m.best : s > m.best);
  if (better) m.best = s;
  return better;
}

/** Marks a one-time event / cutscene as started: if the game closes now, it stays triggerable. */
export function beginEvent(d: SaveData, id: string): boolean {
  assertId(id);
  if (d.narrative.completed[id]) return false;
  return addUnique(d.narrative.pending, id);
}

export function completeEvent(d: SaveData, id: string, at = nowIso()): boolean {
  assertId(id);
  d.narrative.pending = d.narrative.pending.filter((p) => p !== id);
  if (d.narrative.completed[id]) return false;
  d.narrative.completed[id] = at;
  return true;
}

export function isEventDone(d: Readonly<SaveData>, id: string): boolean {
  return d.narrative.completed[id] !== undefined;
}

export function recordDecision(d: SaveData, choiceId: string, optionId: string): boolean {
  assertId(choiceId);
  assertId(optionId);
  if (d.narrative.decisions[choiceId] === optionId) return false;
  d.narrative.decisions[choiceId] = optionId;
  return true;
}

export function reachMilestone(d: SaveData, id: string): boolean {
  assertId(id);
  return addUnique(d.narrative.milestones, id);
}

export function viewNetworkEntry(d: SaveData, id: string): boolean {
  assertId(id);
  return addUnique(d.affectionNetwork.viewedEntries, id);
}

export function unlockConnection(d: SaveData, id: string): boolean {
  assertId(id);
  return addUnique(d.affectionNetwork.connections, id);
}

/**
 * Rede de Afetos nodes are DERIVED (never stored twice): discovered memories, completed
 * quests and milestones. Only "viewed" and narrative connections are saved.
 */
export function affectionNodes(
  d: Readonly<SaveData>,
): { kind: 'memory' | 'quest' | 'milestone'; id: string }[] {
  return [
    ...Object.entries(d.memories)
      .sort(([, a], [, b]) => a.order - b.order)
      .map(([id]) => ({ kind: 'memory' as const, id })),
    ...Object.entries(d.quests)
      .filter(([, q]) => q.status === 'completed')
      .map(([id]) => ({ kind: 'quest' as const, id })),
    ...d.narrative.milestones.map((id) => ({ kind: 'milestone' as const, id })),
  ];
}

// --- GameState facade --------------------------------------------------------------------------

export type GameplayEvent =
  | { type: 'memory_discovered'; id: string }
  | { type: 'quest_started' | 'quest_completed'; id: string }
  | { type: 'objective_completed'; questId: string; objectiveId: string }
  | { type: 'item_added'; id: string; quantity: number }
  | { type: 'outfit_changed'; outfit: OutfitId }
  | { type: 'checkpoint'; checkpoint: Checkpoint }
  | { type: 'event_completed'; id: string }
  | { type: 'world_object'; key: string; state: string }
  | { type: 'minigame_completed'; id: string }
  // Companions, cats and the Catedex (see companions/, cats/, catedex/).
  | { type: 'companion.invited' | 'companion.dismissed' | 'companion.resumed'; companionId: string }
  | { type: 'companion.waiting'; companionId: string; scene: string }
  | { type: 'companion.arrived'; companionId: string; scene: string }
  | {
      type: 'companion.activityStarted' | 'companion.activityCompleted';
      companionId: string;
      activityId: string;
    }
  | { type: 'companion.dialogueHook'; companionId: string; hookId: string }
  // Expressive moments (expression/): which option, never a score. null: silence.
  | { type: 'expression.chosen'; momentId: string; optionId: string | null }
  | { type: 'cat.interacted'; catId: string; action: string }
  | { type: 'cat.behaviorObserved'; catId: string; behavior: string }
  | { type: 'catedex.catRegistered'; catId: string }
  | { type: 'catedex.knowledgeUnlocked'; catId: string; knowledgeId: string }
  | { type: 'catedex.profileViewed'; catId: string }
  // BMO Transit (transit/): a journey arrived (or was skipped: it still counts).
  | { type: 'transit.journey'; from: string; to: string; km: number }
  | { type: 'record.discovered' | 'record.collected'; recordId: string }
  | {
      type: 'rhythm.sessionStarted';
      sessionId: string;
      trackId: string;
      difficulty: string;
      venueId: string;
    }
  | {
      type: 'rhythm.trackCompleted';
      sessionId: string;
      trackId: string;
      difficulty: string;
      venueId: string;
      firstTime: boolean;
    }
  | { type: 'rhythm.personalBestAchieved'; trackId: string; difficulty: string; score: number }
  | { type: 'rhythm.challengeCompleted'; challengeId: string }
  | {
      type: 'rhythm.sharedDanceCompleted';
      companionId: string;
      venueId: string;
      firstTime: boolean;
    };

/**
 * The interface gameplay code uses (`gameState.startQuest(...)`). Each call is one atomic save
 * change with the right autosave priority, and emits a gameplay event when something changed.
 * For a change spanning several domains, use `transaction()` with the draft functions above.
 */
export class GameState {
  private readonly listeners = new Set<(e: GameplayEvent) => void>();

  constructor(readonly store: SaveStore) {}

  get data(): Readonly<SaveData> {
    return this.store.data;
  }

  on(listener: (e: GameplayEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Several domain changes as ONE save change (e.g. a recipe page: collectible + inventory + quest). */
  transaction<T>(
    reason: string,
    change: (d: SaveData) => T,
    priority: SavePriority = 'important',
  ): T {
    let result!: T;
    this.store.update(
      (d) => {
        result = change(d);
      },
      { priority, reason },
    );
    return result;
  }

  discoverMemory(id: MemoryId): boolean {
    const ok = this.store.discoverMemory(id);
    if (ok) this.emit({ type: 'memory_discovered', id });
    return ok;
  }

  startQuest(id: string, firstObjective: string | null = null): boolean {
    if (!this.would((d) => startQuest(d, id, firstObjective))) return false;
    this.emit({ type: 'quest_started', id });
    return true;
  }

  completeObjective(questId: string, objectiveId: string, next: string | null = null): boolean {
    if (!this.would((d) => completeObjective(d, questId, objectiveId, next))) return false;
    this.emit({ type: 'objective_completed', questId, objectiveId });
    return true;
  }

  completeQuest(
    id: string,
    rewards: readonly QuestReward[] = [],
    followUps: readonly string[] = [],
  ): boolean {
    if (!this.would((d) => completeQuest(d, id, rewards, followUps))) return false;
    this.emit({ type: 'quest_completed', id });
    return true;
  }

  addItem(id: string, quantity = 1, kind: InventoryKind = 'stack'): number {
    const added = this.transaction(
      'add_item',
      (d) => addItem(d, id, quantity, kind),
      kind === 'unique' ? 'important' : 'normal',
    );
    if (added > 0) this.emit({ type: 'item_added', id, quantity: added });
    return added;
  }

  setPlayerOutfit(outfit: OutfitId): boolean {
    if (!this.would((d) => setOutfit(d, outfit), 'set_outfit')) return false;
    this.emit({ type: 'outfit_changed', outfit });
    return true;
  }

  setCheckpoint(scene: string, spawn: string, facing: Direction): boolean {
    const checkpoint = { scene, spawn, facing };
    if (!this.would((d) => setCheckpoint(d, checkpoint), 'checkpoint', 'normal')) return false;
    this.emit({ type: 'checkpoint', checkpoint });
    return true;
  }

  setWorldObject(mapId: string, objectId: string, state: string): boolean {
    if (!this.would((d) => setWorldObject(d, mapId, objectId, state), 'world_object')) return false;
    this.emit({ type: 'world_object', key: objectKey(mapId, objectId), state });
    return true;
  }

  unlockDoor(doorId: string): boolean {
    return this.would((d) => unlockDoor(d, doorId), 'unlock_door');
  }

  completePuzzle(puzzleId: string): boolean {
    return this.would((d) => completePuzzle(d, puzzleId), 'complete_puzzle');
  }

  completeEvent(id: string): boolean {
    if (!this.would((d) => completeEvent(d, id), 'complete_event')) return false;
    this.emit({ type: 'event_completed', id });
    return true;
  }

  completeMinigame(id: string, outcome: MinigameOutcome = {}): boolean {
    const record = this.transaction('complete_minigame', (d) => completeMinigame(d, id, outcome));
    this.emit({ type: 'minigame_completed', id });
    return record;
  }

  /** Runs `change` only when it would change something (no empty saves). */
  private would(
    change: (d: SaveData) => boolean,
    reason = 'progress',
    priority: SavePriority = 'important',
  ): boolean {
    const probe = structuredClone(this.store.data) as SaveData;
    if (!change(probe)) return false;
    this.store.update((d) => void change(d), { priority, reason });
    return true;
  }

  /** Announces an event whose save change was already made (companions, cats, Catedex). */
  notify(e: GameplayEvent): void {
    this.emit(e);
  }

  private emit(e: GameplayEvent): void {
    for (const l of this.listeners) l(e);
  }
}
