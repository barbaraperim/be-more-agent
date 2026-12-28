import Phaser from 'phaser';
import { KISS_BABI } from '../affection/content';
import { preloadPortraits } from '../portraits/assets';
import {
  ENDING_TEXT,
  FINAL_MESSAGE_SCENE,
  canReplayEnding,
  endingStage,
  markPostgameRemark,
  shouldRemarkPostgame,
  type FinalMessageInput,
} from '../ending/ending';
import type { ButtonName } from '../../../protocol/events';
import { createCharacterAnimations, preloadCharacters } from '../characters/assets';
import type { AccessoryId } from '../characters/types';
import { getBridge, getSession } from '../core/createGame';
import {
  DAYLIGHT_CHOICES,
  DAYLIGHT_MENU,
  effectiveDaylight,
  type Daylight,
} from '../core/daylight';
import { COOKING_SCENE, type CookingInput, type CookingOutcome } from '../cooking/launch';
import { PAGE_TEXT, pageAt } from '../cooking/pages';
import { SHARED_MEAL } from '../cooking/content';
import { KITCHENS, type KitchenId } from '../cooking/kitchens';
import { collectRecipePage, preparedMeals, shareMeal, takeFromSource } from '../cooking/service';
import { getMinigames, type MinigameResult } from '../core/minigame';
import type { RhythmInput, RhythmOutcome } from '../rhythm/launch';
import { RHYTHM_TEXT } from '../rhythm/content';
import { runRhythm } from '../rhythm/lifecycle';
import { announceRecord, pendingAnnouncements, recordById } from '../rhythm/records';
import { itemName, pageById, recipeById } from '../peru/recipes';
import {
  createTiledMap,
  preloadTiledMap,
  type LoadedTiledMap,
  type TileLayer,
  type TiledMapAsset,
} from '../core/tiled';
import type { GameBridge } from '../core/types';
import { Character } from '../entities/Character';
import {
  ACTION_BUTTONS,
  INTERACT_REACH,
  LANDMARK_RADIUS,
  OVERWORLD_MAP,
  PLAYER_CHARACTER,
  UI_FONT,
} from '../overworld/config';
import { DebugOverlay } from '../overworld/debug';
import { DirectionTracker, isDirection } from '../overworld/directions';
import {
  ChoiceMenu,
  DialogueBox,
  HintLabel,
  InteractPrompt,
  LocationBanner,
  OutfitMenu,
  Toast,
  UI_DEPTH,
  type ChoiceItem,
  type MenuPlacement,
} from '../overworld/ui';
import {
  DIRECTIONS,
  DIRECTION_VECTORS,
  containsPoint,
  distanceToShape,
  interactionAt,
  locationAt,
  parseOverworld,
  pickSpawn,
  readLaunchOptions,
  shapeCenter,
  type Interaction,
  type LaunchOptions,
  type OverworldData,
  type Point,
} from '../overworld/world';
import { MemoryViewer, type MemoryViewerOptions } from '../memories/MemoryViewer';
import { markMemoryNotified, markMemoryViewed } from '../state/actions';
import { positionIsSafe, resolveRestore } from '../state/checkpoint';
import { MEMORIES, memoryProgressLabel, revisitableMemories } from '../state/memories';
import { SaveStore, type MemoryId } from '../state/save';
import { MESSAGES, type GameSession } from '../state/session';
import { SettingsStore, TEXT_SPEEDS } from '../state/settings';
import { applySettingsChoice, settingsItems } from '../overworld/settingsMenu';
import { SaveIndicator } from '../overworld/saveIndicator';
import { createWorldMapAnimations, preloadWorldMap } from '../worldmap/assets';
import { GameAudio } from '../worldmap/audio';
import { DiscoveryService } from '../worldmap/discovery';
import { BmoHudButton, DiscoveryNotification } from '../worldmap/hud';
import { MISSIONS_TEXT, missionPhases } from '../cartography/missions';
import {
  TITLES,
  TITLES_TEXT,
  titleProgressLabel,
  titleRows,
  titleToastHeading,
  wearTitle,
  wornTitle,
} from '../titles/titles';
import { pendingTitles } from '../titles/rules';
import type { AchievementId } from '../state/save';
import { MissionsView } from '../cartography/MissionsView';
import { BmoMenuView, type BmoMenuItem } from '../overworld/bmoMenu';
import {
  STARTING_LOCATION,
  allLocations,
  discoverySoundIds,
  getLocation,
  locationOfScene,
  type LocationDefinition,
} from '../worldmap/locations';
import { TRANSIT_EVENT_IDS, TRANSIT_TEXT } from '../transit/content';
import {
  entranceOf,
  entranceKind,
  entrancesIn,
  stationClosed,
  introDue,
  newParts,
  newStations,
  availableStations,
  operatingLines,
  placeOf,
  isOutdoors,
  stationName,
  unlockTransit,
} from '../transit/model';
import { ENTRANCE_SIZE, entranceTexture } from '../transit/entranceArt';
import type { StationEntrance } from '../transit/content';
import { planJourney, recordJourney } from '../transit/journey';
import { reachableFrom } from '../transit/network';
import { TransitApp } from '../transit/ui/TransitApp';
import { OverworldTrains } from '../transit/overworldTrains';
import { WayGuide } from '../overworld/wayGuide';
import { loadStreetGrid } from '../transit/streetView';
import type { TransitHost } from '../transit/ui/kit';
import {
  TRANSIT_JOURNEY_SCENE,
  type JourneyInput,
  type JourneyOutcome,
} from './TransitJourneyScene';
import {
  checkTravel,
  discoveryAt,
  nearestOpenTile,
  parseDiscoveryZones,
  parseWorldMapData,
  type DiscoveryZone,
  type RawTiledMap,
  type TravelCheck,
  type WorldMapData,
} from '../worldmap/model';
import { teleportById, teleportFor } from '../worldmap/teleport';
import { WorldMapOverlay } from '../worldmap/WorldMapOverlay';
import { NavGrid } from '../apartment/nav';
import type { Companionable } from '../entities/Companionable';
import type { NpcSpot } from '../babi/model';
import { CompanionManager } from '../companions/CompanionManager';
import { CompanionController } from '../companions/CompanionController';
import { transitionOutcome } from '../companions/state';
import { RARE_TALK_CHANCE } from '../companions/definitions';
import {
  activityById,
  availableActivities,
  completeActivity,
  type ActivityDefinition,
} from '../companions/activities';
import { DISCOVERIES, DISCOVERY_SPEAKERS, RECORD_SHOW, SPOTS } from '../discoveries/content';
import {
  ReactionMemory,
  finishDiscovery,
  fillLine,
  pickAt,
  type DiscoveryDefinition,
  type DiscoveryLine,
} from '../discoveries/model';
import { showableRecords } from '../discoveries/records';
import {
  hookLines,
  markHookSaid,
  pickHook,
  type DialogueContext,
  type HookLine,
} from '../companions/dialogue';
import { catById, type CatId } from '../cats/definitions';
import { ANOMALY_IDS, ANOMALY_TEXT, LINK_TARGETS, RECIPE_TARGETS } from '../anomalies/content';
import type { AnomalyDefinition } from '../anomalies/content';
import {
  descriptionVariant,
  dueAnomaly,
  markReminded,
  reminderDue,
  reminderLines,
  markPresented,
  patternTargets,
  recordCardLines,
  visibleTarget,
  type AnomalyContext,
} from '../anomalies/model';
import {
  RecordCard,
  breakText,
  fragments,
  loadAnomalySound,
  playAnomalySound,
} from '../anomalies/fx';
import { CatedexView, pawTrail } from '../catedex/CatedexView';
import { CATEDEX_TEXT, markCatNotified, markProfileViewed, registerCat } from '../catedex/model';
import {
  completeEvent,
  completeObjective,
  completeQuest,
  isEventDone,
  reachMilestone,
  recordDecision,
  startQuest,
  type GameplayEvent,
} from '../state/actions';
import { CARTOGRAPHY_OVERLAY_DEPTH, CartographyView } from '../cartography/CartographyView';
import { HYPOTHESIS_TEXT, type HypothesisDefinition } from '../cartography/hypothesisContent';
import {
  addAuthored,
  canDrawFreely,
  completeHypothesis,
  declineHypothesis,
  hypothesisCandidates,
  hypothesisToAnnounce,
  interpretation,
  isAuthored,
  isHypothesisDone,
  markHypothesisAnnounced,
  pendingHypothesis,
  removeAuthored,
} from '../cartography/hypotheses';
import { ITEM_ICONS } from '../theatre/assets';
import {
  BABI_AFTER,
  ENDINGS,
  LOUIS_OUTFIT,
  RETURN_LINES,
  REWARD_TEXT,
  THEATRE_SCENE,
  TICKET,
  type Beat,
} from '../theatre/content';
import { ITEMS_MENU, knownItems, type ItemEntry } from '../theatre/items';
import { MEANING, MEANING_TEXT } from '../unesp/meaning';
import {
  BABI_CHAT,
  BABI_TOPICS,
  BMO_TALK,
  BMO_TOPICS,
  MOMENTS,
  SHOW_TOPIC_ID,
  showBmoMoment,
} from '../expression/content';
import {
  availableTopics,
  callbackDue,
  hasQuestion,
  markCallback,
  optionsNow,
  recordMoment,
  resolvePick,
  type Callback,
  type ExpressionContext,
  type Line,
  type Moment,
  type MomentOption,
  type Topic,
} from '../expression/model';
import {
  LEAF_SWORD,
  LEAF_SWORD_TEXT,
  ensureLeafSwordTexture,
  isLeafSwordEquipped,
  setLeafSwordEquipped,
} from '../unesp/leafSword';
import { LICH_SWORD_FLAGS, isLichDefeated, recordLichSword } from '../lich/encounter';
import { endingsSeen, grantTicket, startAttempt } from '../theatre/model';
import { itemCard } from '../theatre/views';
import { CARBONARA, WINE_QUEST, type WineObjective } from '../cartography/stories';
import { GI_QUEST, type GiObjective } from '../babi/content';
import { CHAPTER_TEXT } from '../cartography/chapters';
import {
  BMO,
  CARTOGRAPHY_TEXT,
  CONNECTION_LABELS,
  CONNECTIONS,
  MAIN_QUEST,
  MILESTONES,
  PROLOGUE,
  STORY,
  OBSERVATIONS,
  type MainObjective,
  type ScriptChoice,
} from '../cartography/content';
import {
  activate,
  chapterMission,
  closeChapter,
  closePrologue,
  completeChapterObjective,
  nextChapterStep,
  startChapter,
  type ChapterStep,
  hasNews,
  isActive,
  markAnnounced,
  nodeById,
  nodeLabel,
  observe,
  pendingAnnouncements as pendingCartography,
  projectTitle,
} from '../cartography/model';

/** Connecting two records in the Cartografia: the Lich arena's reconnect sound (lich.md §5). */
const CARTOGRAPHY_SOUND = {
  key: 'cartography-connect',
  url: 'assets/games/audio/lich/restore.wav',
};

export interface ExplorationConfig {
  /** Scene key; also the `targetScene` doors use to come here. */
  key: string;
  map: TiledMapAsset;
  layers: { collisions: string; belowPlayer: string };
  objectLayers: {
    locations: string;
    interactive: string;
    entrances: string;
    transitions: string;
    spawns: string;
    /** Mapa de Aventuras discovery zones (overworld only). */
    discovery?: string;
  };
  defaultSpawn: string;
  /** This map is the one drawn on the world map: exploring it clears the fog. */
  fogOfWar?: boolean;
  /** Big name banners for town areas, small ones for rooms. */
  bigBanners: boolean;
  /** Show landmark names when walking past them. */
  landmarks: boolean;
}

/** Passed to `scene.start()` when changing maps. */
export interface SceneEntry {
  spawn?: string;
  /** Arrived by fast travel: the teleport animation to play (see worldmap/teleport.ts). */
  arrival?: string;
  /** Continue from the saved position (game reopened). */
  resume?: boolean;
  /** New game: Luís wakes up in bed and BMO starts the story (LuisApartmentScene). */
  wakeUp?: boolean;
  /** Into the Théâtre des Vampires: the curtain rises (TheatreScene). */
  curtain?: boolean;
  /** Arrived by BMO Transit: Luís comes up the stairs of this station's metro entrance. */
  station?: string;
}

/** A shared activity's handler in a scene ("Fazer algo juntos"). */
export type BabiActivityHandler = (babi: Companionable) => Promise<void>;

/** Anything that walks around on its own: overworld NPCs, cats, Babi. */
export interface Actor {
  readonly sprite: Character;
  update(delta: number): void;
}

type ModalHandler = (button: ButtonName) => void;

/** Max distance (px) between the point in front of the player and an interaction zone. */
const INTERACT_TOLERANCE = 6;
/** B right after a dialogue or menu closes is a skip too many, not "leave the adventure". */
const BACK_GRACE_MS = 450;
/** B on the map asks before leaving the adventure (the cursor starts on staying). */
const LEAVE_CONFIRM = { title: 'Sair da aventura?', stay: 'Continuar', leave: 'Sair' } as const;
/**
 * START is a long press of the triangle, and nothing else on the map teaches it: shown once
 * per launch, at the first quiet moment, for a few seconds.
 */
const PAUSE_HINT = 'segure ▲: pausa';
const PAUSE_HINT_MS = 6000;
const PAUSE_HINT_SHOWN = 'pauseHintShown';

function nearestWithin(interactions: Interaction[], p: Point, max: number): Interaction | null {
  let best: Interaction | null = null;
  let bestDistance = max;
  for (const i of interactions) {
    const d = distanceToShape(i.shape, p.x, p.y);
    if (d <= bestDistance) {
      best = i;
      bestDistance = d;
    }
  }
  return best;
}

const SAVE_KEY = 'bmo:save';
/** The title screen's scene key (see TitleScene). */
export const TITLE_SCENE = 'title';

/** How a restore target becomes a scene entry. */
export function restoreEntry(target: ReturnType<typeof resolveRestore>): SceneEntry {
  if (target.kind === 'position') return { resume: true };
  if (target.kind === 'checkpoint') return { spawn: target.spawn };
  return {};
}
const LAUNCHED_KEY = 'bmo:launched';
/** Scene keys the story beats look at (kept as strings: no scene imports here). */
const OVERWORLD_SCENE = 'overworld';
const GOLDEN_PARK_SCENE = 'babi_apartment_interior';
const LUIS_HOME_SCENE = 'luis_apartment_interior';
const WORLD_DATA_KEY = 'bmo:worldmap-data';
/** Depth for teleport effects: above roofs and characters, below the UI. */
const FX_DEPTH = 700;
/** Within this distance (px) of a place's arrival point, the player counts as being there. */
const ARRIVAL_RADIUS = 48;
/** Interaction ids of BMO Transit's metro entrances: this prefix + the station id. */
const STATION_INTERACTION = 'transit_station:';

/**
 * One SaveStore per game, shared by every map: the session's (booted by GameHost: durable
 * storage, autosave, recovery), or a local-only store when a scene runs without one (demo).
 */
export function getSave(scene: Phaser.Scene): SaveStore {
  const session = getSession(scene);
  if (session) return session.store;
  let save = scene.registry.get(SAVE_KEY) as SaveStore | undefined;
  if (!save) {
    save = new SaveStore();
    scene.registry.set(SAVE_KEY, save);
  }
  return save;
}

const SETTINGS_REGISTRY_KEY = 'bmo:settings';

/** Game preferences (separate from the adventure). */
export function getSettings(scene: Phaser.Scene): SettingsStore {
  const session = getSession(scene);
  if (session) return session.settings;
  let settings = scene.registry.get(SETTINGS_REGISTRY_KEY) as SettingsStore | undefined;
  if (!settings) {
    settings = new SettingsStore();
    scene.registry.set(SETTINGS_REGISTRY_KEY, settings);
  }
  return settings;
}

/**
 * Shared base for explorable maps (the town, interiors). Loads a Tiled map, places the player
 * at a spawn, handles walking, interactions, dialogue, menus, doors between maps and the debug
 * view. Subclasses add content through the hooks at the bottom.
 *
 * Interactions are written as async functions with `say()`, `choose()` and `waitForButton()`.
 * While one runs, the player stands still and buttons go to the topmost open dialogue/menu.
 *
 * Buttons (see ACTION_BUTTONS): D-pad walks, A interacts, START opens the outfit menu, SELECT
 * opens the Mapa de Aventuras, B cancels menus or (when nothing is open) leaves the game.
 * The debug view toggles with F3 (dev builds or `?debug=1`).
 *
 * Every map also runs the world-map systems: the HUD map icon, discovery zones and
 * notifications, fog-of-war exploration (on the overworld), fast travel and its arrival.
 */
export abstract class ExplorationScene extends Phaser.Scene {
  protected bridge!: GameBridge;
  protected save!: SaveStore;
  protected hero!: Character;
  protected world!: OverworldData;
  protected tiled!: LoadedTiledMap;
  protected collisionLayer?: TileLayer;
  /** Depth band for characters: just above the layer they walk "on". */
  protected characterDepth = 0;
  private overworldTrains: OverworldTrains | undefined;
  /** The trail to Golden Park, the first time only (after Babi's call). */
  private wayGuide: WayGuide | undefined;
  protected actors: Actor[] = [];
  protected dialogue!: DialogueBox;
  protected menu!: ChoiceMenu;
  protected toast!: Toast;
  protected hint!: HintLabel;
  protected launch!: LaunchOptions;
  protected entry: SceneEntry = {};
  protected discovery!: DiscoveryService;
  protected gameAudio!: GameAudio;
  protected settings!: SettingsStore;
  /** The save session (null when the scene runs without one, e.g. tests/demo). */
  protected session: GameSession | null = null;
  /**
   * Princess Babi on this map, if she is here: her independent self (a Resident placed by
   * the scene, see `createIndependentBabi`) or the companion following Luís. Never both:
   * the CompanionManager decides from the save. The base updates her and routes A to
   * `talkToBabi()`; scenes must not put her in `actors`.
   */
  protected babi: Companionable | null = null;
  protected companions!: CompanionManager;
  private babiGreetedOnce = false;
  private lastActivity: string | null = null;
  private readonly hookCooldowns = new Map<string, number>();
  /** Cross-system reactions said in this scene (visits and cooldowns; docs/discoveries.md). */
  protected readonly reactions = new ReactionMemory();
  /** When this visit of the place began (`eventBeforeVisit`). */
  private visitStartedAt = '';
  private baseNav: NavGrid | null = null;
  /** BMO Transit's metro entrances placed on this map (station ids). */
  private readonly placedEntrances = new Map<string, Phaser.GameObjects.Image>();
  private saveIndicator: SaveIndicator | null = null;

  private banner!: LocationBanner;
  private prompt!: InteractPrompt;
  private debug!: DebugOverlay;
  private readonly directions = new DirectionTracker();
  private pendingButtons: ButtonName[] = [];
  /** When the last dialogue, menu or interaction ended (scene time), for B's grace period. */
  private lastInteractionEnd = -Infinity;
  private modal: ModalHandler[] = [];
  private busy = 0;
  private leaving = false;
  private currentLocation: string | null = null;
  private nearbyLandmark: string | null = null;
  private focus: { interaction: Interaction } | { actor: Actor } | null = null;
  private mapHud!: BmoHudButton;
  private notification!: DiscoveryNotification;
  private discoveryZones: DiscoveryZone[] = [];
  private storyScheduled = false;
  /** The final message was offered on this visit (a pending one plays once per map). */
  private epilogueTried = false;
  /** The arrival hint was looked for in this visit (docs/discoveries.md). */
  private arrivalHintTried = false;
  /** Kisses this visit: Babi's answers take turns (affection/content.ts). */
  private kisses = 0;
  /** The Cartografia manifestation already due when Luís came in (BMO reminds only of that). */
  private reminderAtEntry: string | null = null;

  constructor(protected readonly config: ExplorationConfig) {
    super(config.key);
  }

  init(data?: SceneEntry): void {
    this.entry = data ?? {};
  }

  preload(): void {
    preloadTiledMap(this, this.config.map);
    preloadCharacters(this);
    preloadPortraits(this);
    this.load.bitmapFont(UI_FONT.key, UI_FONT.png, UI_FONT.xml);
    // The world map is drawn from the overworld's Tiled zones, from any map.
    if (!this.cache.tilemap.exists(OVERWORLD_MAP.key)) {
      this.load.tilemapTiledJSON(OVERWORLD_MAP.key, OVERWORLD_MAP.url);
    }
    preloadWorldMap(this, discoverySoundIds());
    // Item icons (BMO's "Itens", the theatre's evidence): one tiny sheet.
    if (!this.textures.exists(ITEM_ICONS.key)) {
      this.load.spritesheet(ITEM_ICONS.key, ITEM_ICONS.url, {
        frameWidth: ITEM_ICONS.frameWidth,
        frameHeight: ITEM_ICONS.frameHeight,
      });
    }
    this.preloadExtra();
  }

  create(): void {
    this.bridge = getBridge(this);
    this.save = getSave(this);
    this.session = getSession(this);
    this.settings = getSettings(this);
    this.discovery = new DiscoveryService(this.save);
    // A new visit: `visit` reactions can come back, revisits see what happened before.
    this.reactions.leave();
    this.visitStartedAt = new Date().toISOString();
    this.gameAudio = GameAudio.get(this, this.settings);
    this.launch = readLaunchOptions(window.location.search);
    this.currentLocation = null;
    this.nearbyLandmark = null;
    this.focus = null;
    this.directions.clear();
    this.pendingButtons = [];
    this.modal = [];
    this.busy = 0;
    this.lastInteractionEnd = -Infinity;
    this.leaving = false;
    this.epilogueTried = false;
    this.arrivalHintTried = false;
    this.reminderAtEntry =
      reminderDue(this.save.data, { nowMs: Date.now(), minigame: false })?.id ?? null;
    this.actors = [];
    this.babi = null;
    this.babiGreetedOnce = false;
    this.lastActivity = null;
    this.baseNav = null;
    createCharacterAnimations(this);

    // First launch only: `?map=` jumps straight into another map (dev convenience).
    const firstLaunch = !this.registry.get(LAUNCHED_KEY);
    this.registry.set(LAUNCHED_KEY, true);
    if (firstLaunch && this.launch.map && this.launch.map !== this.config.key) {
      if (this.sceneExists(this.launch.map)) {
        this.scene.start(this.launch.map, { spawn: this.launch.spawn ?? undefined });
        return;
      }
    }
    // Reopening the game continues where Luís was (unless the URL asks for a place).
    const saved = this.save.data.position;
    if (
      firstLaunch &&
      !this.launch.map &&
      !this.launch.spawn &&
      (saved || this.save.data.checkpoint)
    ) {
      const target = resolveRestore(this.save.data, (k) => this.sceneExists(k));
      if (target.scene !== this.config.key && this.sceneExists(target.scene)) {
        this.scene.start(target.scene, restoreEntry(target));
        return;
      }
      if (target.scene === this.config.key) this.entry = { ...this.entry, ...restoreEntry(target) };
    }
    createWorldMapAnimations(this);

    // Sparse layers (decorations, roofs, collisions) store nulls instead of empty tiles.
    this.tiled = createTiledMap(this, this.config.map, { insertNull: true });
    const { widthInPixels: w, heightInPixels: h } = this.tiled.map;
    this.physics.world.setBounds(0, 0, w, h);
    this.cameras.main.setBounds(0, 0, w, h).setRoundPixels(true);

    const depthOf = new Map<string, number>();
    [...this.tiled.layers.keys()].forEach((name, i) => {
      depthOf.set(name, i * 10);
      this.tiled.layers.get(name)?.setDepth(i * 10);
    });
    this.characterDepth = (depthOf.get(this.config.layers.belowPlayer) ?? 0) + 5;
    this.collisionLayer = this.tiled.layers.get(this.config.layers.collisions);
    this.collisionLayer?.setVisible(false).setDepth(800);

    const layers = this.config.objectLayers;
    this.world = parseOverworld({
      Locations: this.tiled.objects(layers.locations),
      Interactive: this.tiled.objects(layers.interactive),
      Entrances: this.tiled.objects(layers.entrances),
      Transitions: this.tiled.objects(layers.transitions),
      Spawns: this.tiled.objects(layers.spawns),
    });
    this.discoveryZones = layers.discovery
      ? parseDiscoveryZones(this.tiled.objects(layers.discovery))
      : [];
    // Metro entrances block their tiles, so they go in before Luís is placed.
    this.placedEntrances.clear();
    this.syncStationEntrances();

    const requested = this.entry.spawn ?? (firstLaunch ? this.launch.spawn : null);
    const spawn = pickSpawn(this.world.spawns, requested, this.config.defaultSpawn);
    // Spawn points mark the centre of a tile; the player's origin is at their feet.
    let start = spawn
      ? { x: spawn.x, y: spawn.y + 4, facing: spawn.facing }
      : { x: w / 2, y: h / 2, facing: 'down' as const };
    const resumeAt = this.save.data.position;
    let resumed = false;
    if (this.entry.resume && resumeAt?.scene === this.config.key) {
      // Never restore inside a wall or off the map: fall back to the checkpoint / entrance.
      const solid = (tx: number, ty: number) => Boolean(this.collisionLayer?.getTileAt(tx, ty));
      const size = { width: w, height: h, tileSize: this.tiled.map.tileWidth };
      if (positionIsSafe(resumeAt, size, solid)) {
        start = { x: resumeAt.x, y: resumeAt.y, facing: resumeAt.facing };
        resumed = true;
      } else {
        const c = this.save.data.checkpoint;
        const fallback =
          c?.scene === this.config.key
            ? pickSpawn(this.world.spawns, c.spawn, this.config.defaultSpawn)
            : null;
        if (fallback) start = { x: fallback.x, y: fallback.y + 4, facing: fallback.facing };
      }
    }
    const station = this.entry.station ? entranceOf(this.entry.station) : null;
    if (station && station.scene === this.config.key && !resumed) {
      const tile = this.tiled.map.tileWidth;
      // In front of the stairs, facing the street: he has just come up.
      start = {
        x: (station.tile.x + 2) * tile,
        y: (station.tile.y + 2) * tile + tile - 4,
        facing: 'down',
      };
    }
    start = this.safeStart(start);
    // Entering by a spawn point (door, fast travel, new game) makes it the safe checkpoint.
    if (!resumed && spawn) {
      this.save.update(
        (d) => {
          d.checkpoint = { scene: this.config.key, spawn: spawn.id, facing: spawn.facing };
        },
        { priority: 'important', reason: 'scene_transition' },
      );
    }
    this.hero = this.createHero(start.x, start.y, start.facing);
    this.createHeldSword();
    if (this.collisionLayer) this.physics.add.collider(this.hero, this.collisionLayer);
    this.cameras.main.startFollow(this.hero, true, 0.2, 0.2);

    this.dialogue = new DialogueBox(this);
    this.dialogue.luisOutfit = () => this.hero?.outfit.id ?? null;
    this.banner = new LocationBanner(this);
    this.prompt = new InteractPrompt(this, this.characterDepth + 100);
    this.menu = new ChoiceMenu(this);
    this.toast = new Toast(this);
    this.hint = new HintLabel(this);
    this.applySettings();
    // Session listeners outlive scenes (and the whole Phaser game when BMO switches modes):
    // drop them on SHUTDOWN (map change) and DESTROY (game closed).
    const offs = [this.settings.subscribe(() => this.applySettings())];
    if (this.session) {
      const indicator = new SaveIndicator(this);
      indicator.quiet = () => this.modal.length > 0;
      this.saveIndicator = indicator;
      offs.push(
        this.session.scheduler.onStatus((e) => {
          if (!e.manual) indicator.show(e);
        }),
      );
    }
    const detachSession = () => {
      offs.splice(0).forEach((off) => off());
      this.saveIndicator = null;
      this.brightnessVeil = null;
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, detachSession);
    this.events.once(Phaser.Scenes.Events.DESTROY, detachSession);

    // Titles earned from the save's state (titles/rules.ts): on arrival, after each change
    // while this map runs, and when a minigame on top of it ends (onResume, below).
    this.time.delayedCall(900, () => this.checkTitles());
    offs.push(
      this.save.subscribe(() => {
        if (!this.sys.isActive()) return;
        this.time.delayedCall(0, () => {
          this.checkTitles();
          this.syncStationEntrances();
        });
      }),
    );

    this.mapHud = new BmoHudButton(this, () => {
      if (this.modal.length === 0 && this.busy === 0 && !this.leaving)
        this.run(() => this.bmoMenu());
    });
    this.notification = new DiscoveryNotification(this, (location) => {
      this.gameAudio.playDiscovery(location);
      this.mapHud.celebrate(location.secret ? 0xb58cf0 : 0xf2c14e);
      this.mapHud.setBadge(true);
    });
    // A new game knows where Luís lives; its reveal plays the first time the map opens.
    if (this.discovery.discovered().length === 0) this.discovery.discover(STARTING_LOCATION);
    this.mapHud.setBadge(this.discovery.hasNews());

    // Companions: Babi following / waiting here is spawned before the content; her
    // independent self (if her routine is on this map) right after, by the scene.
    this.companions = new CompanionManager({
      scene: this,
      key: this.config.key,
      hero: this.hero,
      nav: () => this.companionNav(),
      sideBySide: () => this.isOpenArea(),
      heroMoving: () => this.directions.current !== null && this.busy === 0,
      save: this.save,
      spawns: this.world.spawns,
      characterDepth: this.characterDepth,
      collisionLayer: this.collisionLayer,
      visiting: this.launch.visit === 'babi',
      emit: (e) => this.emitEvent(e),
    });
    this.babi = this.companions.spawn(
      resumed ? null : (spawn?.id ?? null),
      Boolean(this.entry.arrival),
    );

    this.createContent();
    // trem lines run along the streets: on the outside map only, rails on the ground and the
    // little trains sorted with the characters
    this.overworldTrains = isOutdoors(this.config.key)
      ? new OverworldTrains(
          this,
          () => this.save.data,
          this.characterDepth - 1,
          this.characterDepth,
        )
      : undefined;
    this.wayGuide = undefined;
    this.companions.companion?.useSpots(this.babiSpots());
    if (!this.babi && this.companions.independentHere())
      this.babi = this.createIndependentBabi(null);

    this.debug = new DebugOverlay(this, this.world, this.collisionLayer, 900);
    this.debug.showDiscoveryZones(this.discoveryZones.map((z) => z.shape));
    if (this.launch.debug) this.debug.toggle(true);
    // Dev-only handle for automated play-testing (stripped from production builds).
    if (import.meta.env.DEV && this.launch.debug) {
      (globalThis as { __bmoScene?: ExplorationScene }).__bmoScene = this;
    }

    // Buttons arrive as events (keyboard or BMO's GPIO); handle them in update().
    const unsubscribe = this.bridge.input.subscribe((button, action) => {
      // While a minigame runs on top, this scene is paused: its input goes to the minigame.
      if (this.scene.isPaused()) return;
      if (isDirection(button) && this.modal.length === 0) {
        if (action === 'press') this.directions.press(button);
        else this.directions.release(button);
      } else if (action === 'press') {
        this.pendingButtons.push(button);
      }
    });
    if (import.meta.env.DEV || this.launch.debug) {
      this.input.keyboard?.on('keydown-F3', () => this.debug.toggle());
    }

    // Exploration: the camera view clears the fog; progress and position are saved now and
    // then (and when leaving), never every frame.
    const timers = [
      this.time.addEvent({ delay: 300, loop: true, callback: () => this.exploreView() }),
      this.time.addEvent({ delay: 4000, loop: true, callback: () => this.discovery.flushFog() }),
      this.time.addEvent({ delay: 3000, loop: true, callback: () => this.savePosition() }),
    ];
    const leave = () => {
      timers.forEach((t) => t.remove());
      unsubscribe();
      this.exploreView();
      this.discovery.flushFog();
      this.onLeave();
      this.babi?.destroy();
      this.babi = null;
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, leave);
    this.events.once(Phaser.Scenes.Events.DESTROY, leave);
    // Back from a minigame: nothing pressed meanwhile leaks into the world, sounds play here.
    const onResume = () => {
      this.directions.clear();
      this.pendingButtons = [];
      this.gameAudio.attach(this);
      this.scheduleStory(300);
      this.time.delayedCall(600, () => this.checkTitles());
    };
    this.events.on(Phaser.Scenes.Events.RESUME, onResume);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () =>
      this.events.off(Phaser.Scenes.Events.RESUME, onResume),
    );
    this.cameras.main.fadeIn(250, 0, 0, 0);

    if (this.entry.arrival) {
      const animation = teleportById(this, this.entry.arrival);
      this.run(() =>
        animation.arrive({ scene: this, hero: this.hero, depth: FX_DEPTH }).then(() => {
          this.hero.setAlpha(1);
          this.companions.companion?.reveal();
          this.savePosition(true);
        }),
      );
    } else {
      this.savePosition();
    }
    this.storyScheduled = false;
    this.scheduleStory(900);
  }

  update(_time: number, delta: number): void {
    if (!this.hero) return; // redirected to another map in create()
    this.directions.sync((d) => this.bridge.input.isDown(d));
    for (const button of this.pendingButtons.splice(0)) this.onButton(button);

    this.dialogue.update(delta);
    for (const actor of this.actors) actor.update(delta);
    this.babi?.update(delta);
    this.dressBabi();
    this.overworldTrains?.update();
    this.updateWayGuide();

    if (this.busy > 0 || this.leaving) {
      this.prompt.hide();
    } else {
      this.hero.walk(this.directions.current);
      this.focus = this.findFocus();
      if (this.focus) this.prompt.showAt(this.hero.x, this.hero.y - 26);
      else this.prompt.hide();
      this.checkTransitions();
      this.checkDiscovery();
    }

    this.trackLocation();
    this.updateContent?.(delta);
    this.debug.update(this.debugLines());
  }

  // --- flow helpers for interactions ---------------------------------------------------

  /** True while an interaction (or a menu) runs: the player does not walk. */
  protected get isBusy(): boolean {
    return this.busy > 0;
  }

  /** Runs an interaction; the player stands still until it finishes. */
  protected run(task: () => Promise<void>): void {
    this.busy += 1;
    if (this.hint.current === PAUSE_HINT) this.hint.hide();
    this.directions.clear();
    if (this.hero.pose === 'stand') this.hero.walk(null);
    task()
      .catch((err: unknown) => console.error('[exploration] interaction failed', err))
      .finally(() => {
        this.busy = Math.max(0, this.busy - 1);
        this.lastInteractionEnd = this.time.now;
        this.hint.hide();
        this.scheduleStory(60);
      });
  }

  /** Shows dialogue pages; resolves when the last one is dismissed (A or B). */
  protected say(title: string, pages: string | string[]): Promise<void> {
    return new Promise((resolve) => {
      this.dialogue.open(title, Array.isArray(pages) ? pages : [pages]);
      const handler: ModalHandler = (button) => {
        if (button !== 'a' && button !== 'b') return;
        if (!this.dialogue.advance()) {
          this.popModal(handler);
          resolve();
        }
      };
      this.modal.push(handler);
    });
  }

  /**
   * A list of options. Resolves with the chosen id, or null when cancelled (B/START). With
   * `startId`, START (holding ▲) resolves with it instead: the caller opens its pause.
   */
  protected choose(
    items: ChoiceItem[],
    options: { title?: string; placement?: MenuPlacement; cursor?: number; startId?: string } = {},
  ): Promise<string | null> {
    return new Promise((resolve) => {
      this.menu.open(items, options);
      const handler: ModalHandler = (button) => {
        if (button === 'start' && options.startId !== undefined) {
          this.menu.close();
          this.popModal(handler);
          resolve(options.startId);
          return;
        }
        const result = this.menu.press(button);
        if (result.type === 'select' || result.type === 'cancel') {
          this.menu.close();
          this.popModal(handler);
          resolve(result.type === 'select' ? result.item.id : null);
        }
      };
      this.modal.push(handler);
    });
  }

  /** Waits for one of `buttons`, optionally showing a hint like "A: levantar". */
  protected waitForButton(
    buttons: readonly ButtonName[] = ['a', 'b', 'start'],
    hint?: string,
  ): Promise<ButtonName> {
    if (hint) this.hint.show(hint);
    return new Promise((resolve) => {
      const handler: ModalHandler = (button) => {
        if (!buttons.includes(button)) return;
        this.popModal(handler);
        this.hint.hide();
        resolve(button);
      };
      this.modal.push(handler);
    });
  }

  /** Like waitForButton, but also resolves with null after `ms`, or when `until` resolves. */
  protected waitForButtonOr(
    ms: number | Promise<unknown>,
    buttons: readonly ButtonName[] = ['a', 'b', 'start'],
    hint?: string,
  ): Promise<ButtonName | null> {
    if (hint) this.hint.show(hint);
    return new Promise((resolve) => {
      let done = false;
      const finish = (value: ButtonName | null) => {
        if (done) return;
        done = true;
        this.popModal(handler);
        this.hint.hide();
        resolve(value);
      };
      const handler: ModalHandler = (button) => {
        if (buttons.includes(button)) finish(button);
      };
      this.modal.push(handler);
      if (typeof ms === 'number') this.time.delayedCall(ms, () => finish(null));
      else void ms.then(() => finish(null));
    });
  }

  protected wait(ms: number): Promise<void> {
    return new Promise((resolve) => this.time.delayedCall(ms, () => resolve()));
  }

  /** Remembers the outfit and accessories, so they survive map changes and restarts. */
  protected persistPlayer(): void {
    // A scene-only look (the shower) is put back before anything worth saving happens.
    if (this.hero.outfit.hidden) return;
    const accessories: Partial<Record<AccessoryId, boolean>> = {};
    for (const outfit of this.hero.definition.outfits) {
      for (const a of outfit.accessories) {
        if (outfit.id === this.hero.outfit.id)
          accessories[a.id] = this.hero.isAccessoryVisible(a.id);
        else if (this.save.data.player.accessories[a.id] !== undefined) {
          accessories[a.id] = this.save.data.player.accessories[a.id];
        }
      }
    }
    const p = this.save.data.player;
    if (
      p.outfit === this.hero.outfit.id &&
      JSON.stringify(p.accessories) === JSON.stringify(accessories)
    )
      return;
    this.save.update(
      (d) => {
        d.player.outfit = this.hero.outfit.id;
        d.player.accessories = accessories;
      },
      { priority: 'important', reason: 'outfit' },
    );
  }

  /** Opens an outfit menu (START, wardrobe) and waits until it is closed. */
  protected outfitMenu(options: { title?: string; preview?: boolean } = {}): Promise<void> {
    return new Promise((resolve) => {
      const menu = new OutfitMenu(this, this.hero, {
        ...options,
        placement: 'top-right',
        onChange: () => this.persistPlayer(),
        unlocked: () => this.save.data.player.unlockedOutfits,
      });
      menu.open();
      const handler: ModalHandler = (button) => {
        if (!menu.press(button)) {
          this.popModal(handler);
          resolve();
        }
      };
      this.modal.push(handler);
    });
  }

  /** Applies the settings that affect every map (text speed, brightness). */
  private applySettings(): void {
    const s = this.settings.data;
    this.dialogue.charsPerSecond = TEXT_SPEEDS[s.textSpeed];
    const veil = 1 - s.brightness;
    this.cameras.main.setAlpha(1);
    this.brightnessVeil ??= this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, 0x000000, 1)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(UI_DEPTH - 50);
    this.brightnessVeil.setAlpha(veil).setVisible(veil > 0);
  }

  private brightnessVeil: Phaser.GameObjects.Rectangle | null = null;

  /**
   * Pause menu (START): Continuar, Salvar progresso, Configurações, Voltar ao menu principal.
   * Gameplay is paused while it is open. The map, missions, memories, Catedex and the
   * Projeto Cartografia live in BMO's menu (SELECT); Luís changes clothes at his wardrobe.
   * `midScene` (the theatre's trial, which is not saved mid-way): no "Salvar progresso", and
   * leaving asks first and keeps the last position from before the scene, so "Continuar"
   * comes back there (as when the game closes mid-way). Resolves true when it left.
   */
  protected async pauseMenu(options: { midScene?: { confirm: string } } = {}): Promise<boolean> {
    const midScene = options.midScene;
    this.physics.world.pause();
    try {
      for (;;) {
        const choice = await this.choose(
          [
            { id: 'continue', label: 'Continuar' },
            ...(!midScene && this.session ? [{ id: 'save', label: 'Salvar progresso' }] : []),
            { id: 'settings', label: 'Configurações' },
            ...(this.sceneExists(TITLE_SCENE)
              ? [{ id: 'title', label: 'Voltar ao menu principal' }]
              : []),
          ],
          { title: 'Pausa', placement: 'center' },
        );
        if (choice === 'save') {
          await this.manualSave();
          return false;
        }
        if (choice === 'settings') {
          await this.settingsMenu();
          continue;
        }
        if (choice === 'title') {
          if (midScene) {
            const sure = await this.choose(
              [
                { id: 'stay', label: LEAVE_CONFIRM.stay },
                { id: 'leave', label: LEAVE_CONFIRM.leave },
              ],
              { title: midScene.confirm, placement: 'center' },
            );
            if (sure !== 'leave') continue;
          } else {
            this.persistPlayer();
            this.savePosition(true);
          }
          this.discovery.flushFog();
          await this.session?.scheduler.flush('title');
          this.goToScene(TITLE_SCENE);
          return true;
        }
        return false;
      }
    } finally {
      this.physics.world.resume();
    }
  }

  /**
   * "Salvar progresso": captures the current valid state and waits for the storage to confirm
   * before saying it worked. Only reachable from the pause menu (never mid-transition).
   */
  private async manualSave(): Promise<void> {
    if (!this.session) return;
    this.persistPlayer();
    this.savePosition(true);
    this.discovery.flushFog();
    this.saveIndicator?.show({ status: 'saving', manual: true });
    const ok = await this.session.scheduler.saveManually();
    this.saveIndicator?.show({ status: ok ? 'saved' : 'failed', manual: true });
    await this.say('', ok ? MESSAGES.saved : MESSAGES.saveFailed);
  }

  /** Discovered memories only (never hidden ones). Revisitable ones open again. */
  private async memoriesMenu(): Promise<void> {
    const found = Object.entries(this.save.data.memories)
      .sort(([, a], [, b]) => a.order - b.order)
      .map(([id]) => id)
      .filter((id): id is MemoryId => id in MEMORIES);
    if (found.length === 0) {
      await this.say('Memórias', 'Nenhuma memória encontrada ainda.');
      return;
    }
    const revisitable = new Set<string>(revisitableMemories());
    const pick = await this.choose(
      [...found.map((id) => ({ id, label: MEMORIES[id].title })), { id: 'back', label: 'Voltar' }],
      { title: memoryProgressLabel(this.save.data.memories), placement: 'center' },
    );
    if (!pick || pick === 'back') return;
    const id = pick as MemoryId;
    if (revisitable.has(id)) await this.viewMemory(id);
    else await this.say(MEMORIES[id].title, 'Esta memória vive no lugar onde foi encontrada.');
    this.save.update(
      (d) => {
        const m = d.memories[id];
        if (m) m.viewed = true;
      },
      { priority: 'normal', reason: 'memory_viewed' },
    );
  }

  /**
   * Luís's titles (titles/titles.ts): earned ones by name (A: wear it), the others as "???"
   * with a hint. The worn one is marked and named in the header.
   */
  /** The light outside now: the one chosen in BMO's menu, or the clock's (core/daylight.ts). */
  protected get daylight(): Daylight {
    return effectiveDaylight(this.settings.data.daylight, new Date());
  }

  /** The balconies' sky (day or night; sunset still counts as day there). */
  protected get skyTime(): 'day' | 'night' {
    return this.daylight === 'night' ? 'night' : 'day';
  }

  /** BMO's "Luz do dia": follow the clock (default) or hold day, sunset or night. */
  private async daylightMenu(): Promise<void> {
    const now = this.settings.data.daylight;
    const items = [
      ...DAYLIGHT_CHOICES.map((id) => ({
        id,
        label: `${DAYLIGHT_MENU.options[id]}${id === now ? ` ${DAYLIGHT_MENU.current}` : ''}`,
      })),
      { id: 'back', label: DAYLIGHT_MENU.back },
    ];
    const pick = await this.choose(items, {
      title: DAYLIGHT_MENU.title,
      placement: 'center',
      cursor: Math.max(0, DAYLIGHT_CHOICES.indexOf(now)),
    });
    const choice = DAYLIGHT_CHOICES.find((c) => c === pick);
    if (choice && choice !== now) this.settings.update({ daylight: choice });
  }

  private async titlesMenu(): Promise<void> {
    let cursor = 0;
    for (;;) {
      const d = this.save.data;
      const rows = titleRows(d);
      if (rows.every((r) => !r.title)) {
        await this.say(TITLES_TEXT.menu, TITLES_TEXT.none);
        return;
      }
      const worn = wornTitle(d);
      const items = [
        ...rows.map((r) => ({
          id: r.title ?? `locked:${r.track.id}`,
          label: r.title
            ? `${TITLES[r.title].name}${r.title === worn ? ` ${TITLES_TEXT.wearing}` : ''}`
            : TITLES_TEXT.locked,
        })),
        ...(worn ? [{ id: 'take_off', label: TITLES_TEXT.takeOff }] : []),
        { id: 'back', label: TITLES_TEXT.back },
      ];
      const pick = await this.choose(items, {
        title: titleProgressLabel(d),
        placement: 'center',
        cursor,
      });
      cursor = Math.max(
        0,
        items.findIndex((i) => i.id === pick),
      );
      if (!pick || pick === 'back') return;
      if (pick === 'take_off') {
        this.save.update((s) => void wearTitle(s, null), { reason: 'title' });
        await this.say(TITLES_TEXT.menu, TITLES_TEXT.tookOff);
        continue;
      }
      const row = rows.find((r) => (r.title ?? `locked:${r.track.id}`) === pick);
      if (!row) return;
      if (!row.title) {
        await this.say(TITLES_TEXT.locked, row.hint ?? '');
        continue;
      }
      const id = row.title;
      const lines = [TITLES[id].description, ...(row.hint ? [row.hint] : [])];
      await this.say(TITLES[id].name, lines);
      if (id === worn) continue;
      const wear = await this.choose(
        [
          { id: 'wear', label: TITLES_TEXT.wear },
          { id: 'back', label: TITLES_TEXT.back },
        ],
        { title: TITLES[id].name, placement: 'center' },
      );
      if (wear !== 'wear') continue;
      this.save.update((s) => void wearTitle(s, id), { reason: 'title' });
      await this.bmoSay([TITLES[id].bmo]);
    }
  }

  private async settingsMenu(): Promise<void> {
    let cursor = 0;
    for (;;) {
      const items = settingsItems(this.settings);
      const choice = await this.choose(items, {
        title: 'Configurações',
        placement: 'center',
        cursor,
      });
      cursor = Math.max(
        0,
        items.findIndex((i) => i.id === choice),
      );
      if (!applySettingsChoice(this.settings, choice)) return;
    }
  }

  protected sceneExists(key: string | undefined): key is string {
    return Boolean(key && this.game.scene.keys[key]);
  }

  /**
   * Fade out and open another map at `spawn`, keeping outfit and game state. A following
   * companion comes along; if the destination does not allow her, she says she will wait
   * here first (never silently left behind).
   */
  protected goToScene(key: string, spawn?: string, extra: Omit<SceneEntry, 'spawn'> = {}): void {
    if (this.leaving || !this.sceneExists(key)) return;
    const def = this.companions?.definition;
    if (
      def &&
      this.companions.companion &&
      key !== TITLE_SCENE &&
      transitionOutcome(this.save.data, def, key) === 'waits_outside'
    ) {
      this.leaving = true;
      this.hero.walk(null);
      this.run(async () => {
        this.companions.companion?.hold(this.hero);
        await this.say(def.name, def.lines.waitsOutside);
        this.companions.beforeLeave(key);
        this.companions.companion?.release();
        this.leaving = false;
        this.leaveTo(key, spawn, extra);
      });
      return;
    }
    if (key !== TITLE_SCENE) this.companions?.beforeLeave(key);
    this.leaveTo(key, spawn, extra);
  }

  private leaveTo(key: string, spawn: string | undefined, extra: Omit<SceneEntry, 'spawn'>): void {
    if (this.leaving) return;
    this.leaving = true;
    this.hero.walk(null);
    this.persistPlayer();
    this.cameras.main.fadeOut(250, 0, 0, 0);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.scene.start(key, { spawn, ...extra } satisfies SceneEntry);
    });
  }

  // --- Mapa de Aventuras -------------------------------------------------------------------

  /** Discovers a place (first time only): notification, sound, HUD glow. For secret places
   * this is the hook to call from interactions, NPC talks or story events. */
  protected discoverLocation(id: string): boolean {
    const result = this.discovery.discover(id);
    if (result.kind !== 'new') return false;
    this.notification.show(result.location);
    this.scheduleStory(1500);
    return true;
  }

  /** Where the player is, as a world-map location id (zone on the overworld, or interior). */
  protected currentLocationId(): string | null {
    if (!this.config.fogOfWar) return locationOfScene(this.config.key)?.id ?? null;
    if (this.currentLocation) return this.currentLocation;
    // Standing at a place's arrival point (e.g. the park gate) also counts as being there.
    const { x, y } = this.hero.feet;
    const near = allLocations().find((l) => {
      if (l.arrival?.scene !== this.config.key) return false;
      const spawn = this.world.spawns.find((sp) => sp.id === l.arrival?.spawn);
      return spawn !== undefined && Math.hypot(spawn.x - x, spawn.y - y) <= ARRIVAL_RADIUS;
    });
    return near?.id ?? null;
  }

  protected canTravel(location: LocationDefinition): TravelCheck {
    return checkTravel(location, {
      isDiscovered: (id) => this.discovery.isDiscovered(id),
      currentLocationId: this.currentLocationId(),
      sceneExists: (key) => this.sceneExists(key),
      busy: this.leaving,
    });
  }

  /**
   * BMO's menu (SELECT, or a tap on BMO in the corner): Missões, Mapa de Aventuras, the
   * Projeto Cartografia, Memórias and the Catedex. SELECT again goes straight to the map.
   * Gameplay is paused while it is open.
   */
  private async bmoMenu(): Promise<void> {
    this.physics.world.pause();
    try {
      await this.bmoMenuLoop();
    } finally {
      this.physics.world.resume();
    }
  }

  private async bmoMenuLoop(): Promise<void> {
    let cursor = 0;
    for (;;) {
      const title = projectTitle(this.save.data);
      const items: BmoMenuItem[] = [
        { id: 'missions', label: MISSIONS_TEXT.missions, icon: 'missions' },
        { id: 'map', label: MISSIONS_TEXT.mapShort, icon: 'map', news: this.discovery.hasNews() },
        ...(isActive(this.save.data)
          ? [
              {
                id: 'cartography',
                // "Cartografia" fits under its icon; the final name is shown whole.
                label: title === CARTOGRAPHY_TEXT.title ? MISSIONS_TEXT.cartographyShort : title,
                icon: 'cartography' as const,
                news: hasNews(this.save.data) || pendingHypothesis(this.save.data) !== null,
              },
            ]
          : []),
        // BMO Transit, once BMO introduced it (a dot for new parts or stations).
        ...(this.save.data.transit.unlocked
          ? [
              {
                id: 'transit',
                label: TRANSIT_TEXT.menuLabel,
                icon: 'transit' as const,
                news: newParts(this.save.data).length > 0 || newStations(this.save.data).length > 0,
              },
            ]
          : []),
        { id: 'memories', label: MISSIONS_TEXT.memories, icon: 'memories' },
        { id: 'catedex', label: CATEDEX_TEXT.title, icon: 'catedex' },
        { id: 'titles', label: TITLES_TEXT.menu, icon: 'titles' },
        // Luís talks to BMO; a dot when BMO has a question of its own (never a popup).
        {
          id: 'talk',
          label: BMO_TALK.label,
          icon: 'talk',
          news: hasQuestion(this.save.data, BMO_TOPICS, this.expressionContext(), MOMENTS),
        },
        ...(knownItems(this.save.data.inventory.items).length
          ? [{ id: 'items', label: ITEMS_MENU.label, icon: 'items' as const }]
          : []),
        { id: 'daylight', label: DAYLIGHT_MENU.label, icon: 'daylight' },
        ...this.extraBmoItems(),
        // Only once the ending was seen: watch the message again.
        ...(canReplayEnding(this.save.data)
          ? [{ id: 'message', label: ENDING_TEXT.replayLabel, icon: 'message' as const }]
          : []),
      ];
      const choice = await new Promise<string | null>((resolve) => {
        let handler: ModalHandler = () => undefined;
        const finish = (id: string | null) => {
          cursor = view.cursorIndex;
          view.destroy();
          this.events.off(Phaser.Scenes.Events.SHUTDOWN, cleanup);
          this.popModal(handler);
          resolve(id);
        };
        const view = new BmoMenuView(this, items, (id) => finish(id), MISSIONS_TEXT.menuTitle);
        const cleanup = () => view.destroy();
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
        view.setCursor(cursor);
        handler = (button) => {
          if (button === ACTION_BUTTONS.worldMap) {
            finish('map');
            return;
          }
          const result = view.press(button);
          if (result.type === 'select') finish(result.id);
          else if (result.type === 'cancel') finish(null);
        };
        this.modal.push(handler);
      });
      if (choice === 'map') {
        this.physics.world.resume();
        this.openWorldMap();
        return;
      }
      if (choice === 'memories') {
        await this.memoriesMenu();
        continue;
      }
      if (choice === 'transit') {
        await this.openTransit();
        continue;
      }
      if (choice === 'catedex') {
        await this.openCatedex();
        continue;
      }
      if (choice === 'titles') {
        await this.titlesMenu();
        continue;
      }
      if (choice === 'talk') {
        // Talking is done outside the menu, in the dialogue box.
        await this.bmoTalk();
        return;
      }
      if (choice === 'items') {
        await this.itemsMenu();
        continue;
      }
      if (choice === 'daylight') {
        await this.daylightMenu();
        continue;
      }
      if (choice === 'missions') {
        await this.showMissions();
        continue;
      }
      if (choice === 'cartography') {
        await this.openCartography();
        if (this.mustSeeCartography()) {
          await this.cartographySeen();
          return;
        }
        continue;
      }
      if (choice === 'message') {
        await this.playFinalMessage(true);
        continue;
      }
      if (choice && (await this.bmoItemChosen?.(choice))) continue;
      return;
    }
  }

  /** BMO's "Itens": the unique items, each with its card. */
  private async itemsMenu(): Promise<void> {
    let cursor = 0;
    for (;;) {
      const items = knownItems(this.save.data.inventory.items);
      const pick = await this.choose(
        [
          ...items.map((i) => ({ id: i.id, label: i.name })),
          { id: 'back', label: ITEMS_MENU.back },
        ],
        { title: ITEMS_MENU.title, cursor },
      );
      const item = items.find((i) => i.id === pick);
      if (!item) return;
      cursor = items.indexOf(item);
      await this.showItemCard(item);
      if (item.id === TICKET.id) await this.ticketEndings();
      if (item.id === LEAF_SWORD.itemId) await this.leafSwordFromItems();
      if (item.id === MEANING.recordItem)
        await this.say(MEANING_TEXT.lastPage.title, [...MEANING_TEXT.lastPage.text]);
    }
  }

  // --- titles earned from the save (titles/rules.ts) ------------------------------------------

  private checkingTitles = false;

  /** Whether this map celebrates titles (not the theatre: they come after the show). */
  protected celebratesTitles(): boolean {
    // Not during the ending's quiet moment and the message: the titles come right after.
    const stage = endingStage(this.save.data);
    return stage !== 'aftermath' && stage !== 'message';
  }

  /**
   * Grants and celebrates every title whose rule now holds. Older saves past the Lich first
   * get the leaf sword recorded (whether it was in hand then: the title Folha Afiada).
   */
  protected checkTitles(): void {
    if (this.checkingTitles || !this.celebratesTitles()) return;
    this.checkingTitles = true;
    try {
      const d = this.save.data;
      if (isLichDefeated(d) && !d.dungeon.flags.includes(LICH_SWORD_FLAGS.checked)) {
        this.save.update((s) => void recordLichSword(s, isLeafSwordEquipped(s)), {
          reason: 'lich_sword',
          priority: 'important',
        });
      }
      for (const id of pendingTitles(this.save.data)) {
        if (this.save.unlockAchievement(id)) this.celebrateTitle(id);
      }
    } finally {
      this.checkingTitles = false;
    }
  }

  /** "Novo título!" (or "Título melhorado!" for a higher tier) with the title's name. */
  protected celebrateTitle(id: AchievementId): void {
    this.toast.show(titleToastHeading(id), TITLES[id].name, () => this.titleSparkle());
  }

  /** A little flourish with the toast (the home scenes' stars). */
  protected titleSparkle(): void {}

  // --- the leaf sword (unesp/leafSword.ts) -----------------------------------------------------

  /** Luís's leaf sword in his hand, on maps where he carries it (`carriesLeafSword`). */
  private heldSword: Phaser.GameObjects.Image | null = null;

  /**
   * Whether this map lets Luís hold the leaf sword: anywhere once the Lich is defeated (the
   * dungeon always; the theatre never). Equipping goes by the same rule.
   */
  protected carriesLeafSword(): boolean {
    return isLichDefeated(this.save.data);
  }

  /** BMO → Itens → the sword: equip or store it, where this map allows it. */
  private async leafSwordFromItems(): Promise<void> {
    if (!this.carriesLeafSword()) {
      const elsewhere = isLichDefeated(this.save.data);
      await this.say('', elsewhere ? LEAF_SWORD_TEXT.notHere : LEAF_SWORD_TEXT.notYet);
      return;
    }
    const on = isLeafSwordEquipped(this.save.data);
    const pick = await this.choose(
      [
        on
          ? { id: 'store', label: LEAF_SWORD_TEXT.store }
          : { id: 'equip', label: LEAF_SWORD_TEXT.equip },
        { id: 'back', label: LEAF_SWORD_TEXT.back },
      ],
      { title: LEAF_SWORD_TEXT.menuLabel },
    );
    if (pick === 'equip' || pick === 'store') await this.equipLeafSword(pick === 'equip');
  }

  /** Equips or stores the sword (one save update) and says so. */
  protected async equipLeafSword(on: boolean): Promise<void> {
    this.save.update((d) => void setLeafSwordEquipped(d, on), {
      reason: 'leaf_sword_equip',
      priority: 'important',
    });
    await this.say('', on ? LEAF_SWORD_TEXT.equipped : LEAF_SWORD_TEXT.stored);
  }

  private createHeldSword(): void {
    const texture = ensureLeafSwordTexture(this);
    this.heldSword = this.add.image(0, 0, texture).setOrigin(0.5, 0.8).setVisible(false);
    const follow = () => this.placeHeldSword();
    this.events.on(Phaser.Scenes.Events.POST_UPDATE, follow);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off(Phaser.Scenes.Events.POST_UPDATE, follow);
      this.heldSword = null;
    });
  }

  /** In his hand, by facing: in front of him, or behind when he walks away (up). */
  private placeHeldSword(): void {
    const sword = this.heldSword;
    if (!sword) return;
    const hero = this.hero;
    const show =
      isLeafSwordEquipped(this.save.data) &&
      this.carriesLeafSword() &&
      hero.visible &&
      hero.pose === 'stand';
    sword.setVisible(show);
    if (!show) return;
    const at = {
      down: { dx: 6, angle: 0, behind: false },
      up: { dx: -6, angle: 0, behind: true },
      right: { dx: 4, angle: 25, behind: false },
      left: { dx: -4, angle: -25, behind: false },
    }[hero.facing];
    sword
      .setPosition(Math.round(hero.x + at.dx), Math.round(hero.y - 7))
      .setAngle(at.angle)
      .setAlpha(hero.alpha)
      .setDepth(hero.depth + (at.behind ? -0.0001 : 0.0001));
  }

  private async showItemCard(item: ItemEntry, header?: string): Promise<void> {
    const card = itemCard(
      this,
      header ?? item.category ?? ITEMS_MENU.label,
      item.icon,
      item.name,
      item.description,
    );
    await this.wait(250);
    await this.waitForButton(['a', 'b']);
    card.destroy();
  }

  /** The ticket: the endings seen, or where the theatre is (its door opens with it). */
  private async ticketEndings(): Promise<void> {
    const names = endingsSeen(this.save.data).map((id) => ENDINGS[id].name);
    await this.say(TICKET.name, names.length ? TICKET.endings(names) : TICKET.where);
  }

  /** Lestat's ticket (theatre/model.ts `grantTicket`) and its card, the first time. */
  protected async giveTicket(): Promise<void> {
    let fresh = false;
    this.save.update(
      (d) => {
        fresh = grantTicket(d);
      },
      { reason: 'theatre_ticket' },
    );
    const ticket = knownItems([TICKET.id])[0];
    if (fresh && ticket) await this.showItemCard(ticket, REWARD_TEXT.item);
  }

  /**
   * Into the Théâtre des Vampires (its door in the bosque, with the ticket): the return point (map,
   * position, clothes) is saved, the world fades slowly to black and the curtain rises there.
   */
  protected async enterTheatre(): Promise<void> {
    // A following Babi says she will wait here before the lights go down (not in the dark).
    const def = this.companions?.definition;
    const companion = this.companions?.companion;
    const waits =
      def &&
      companion &&
      !companion.isWaiting &&
      transitionOutcome(this.save.data, def, THEATRE_SCENE) === 'waits_outside';
    if (waits) {
      companion.hold(this.hero);
      await this.say(def.name, def.lines.waitsOutside);
      companion.release();
    }
    this.persistPlayer();
    const p = this.save.data.player;
    const from = {
      scene: this.config.key,
      x: Math.round(this.hero.x),
      y: Math.round(this.hero.y),
      facing: this.hero.facing,
      outfit: p.outfit,
      accessories: { ...p.accessories } as Record<string, boolean>,
    };
    this.save.update((d) => startAttempt(d, from, new Date().toISOString()), {
      priority: 'important',
      reason: 'theatre_start',
    });
    this.hero.walk(null);
    const veil = this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, 0x000000, 1)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(UI_DEPTH - 2)
      .setAlpha(0);
    await new Promise<void>((resolve) =>
      this.tweens.add({
        targets: veil,
        alpha: 1,
        duration: 1400,
        ease: 'Sine.easeIn',
        onComplete: () => resolve(),
      }),
    );
    if (!this.sceneExists(THEATRE_SCENE)) return;
    this.companions?.beforeLeave(THEATRE_SCENE);
    this.leaveTo(THEATRE_SCENE, 'entrance', { curtain: true });
  }

  /** Plays theatre lines outside the theatre (the return, Babi): Luís and Babi only. */
  private async playTheatreBeats(beats: readonly Beat[]): Promise<void> {
    const babiName = this.companions?.definition.name ?? 'Babi';
    for (const beat of beats) {
      if ('who' in beat) await this.say(beat.who === 'babi' ? babiName : 'Luís', beat.text);
    }
  }

  /** Back from the show: "... Que rolê estranho.", then the rewards (the first time). */
  private async afterTheatre(): Promise<void> {
    const after = this.save.data.theatre.afterShow;
    if (!after) return;
    await this.wait(500);
    await this.playTheatreBeats(RETURN_LINES);
    // Babi waited at the door during the show: she comes along again (otherwise she would
    // stay there, away from her routine, until Luís came back for her).
    if (this.companions?.companion?.isWaiting) this.companions.resume();
    if (after.rewarded.includes('ticket')) {
      const ticket = knownItems([TICKET.id])[0];
      if (ticket) await this.showItemCard(ticket, REWARD_TEXT.item);
    }
    if (after.rewarded.includes('outfit')) {
      this.toast.show(REWARD_TEXT.outfit, LOUIS_OUTFIT.name);
      await this.say(LOUIS_OUTFIT.name, [LOUIS_OUTFIT.description, REWARD_TEXT.outfitWhere]);
    }
    // Done only now: closing the game during the lines or the cards shows them again.
    this.save.update(
      (d) => {
        d.theatre.afterShow = null;
      },
      { priority: 'important', reason: 'theatre_return' },
    );
  }

  /** Entries a map adds to BMO's menu (the dungeon: the leaf sword, once found). */
  protected extraBmoItems(): BmoMenuItem[] {
    return [];
  }

  /** Handles one of `extraBmoItems` (by id); true keeps the menu open. */
  protected bmoItemChosen?(id: string): Promise<boolean>;

  /** The final message on BMO's face (scenes/FinalMessageScene.ts); `replay` saves nothing. */
  protected async playFinalMessage(replay: boolean): Promise<void> {
    await this.startMinigame<FinalMessageInput, { viewed: boolean }>(FINAL_MESSAGE_SCENE, {
      replay,
    });
  }

  /** The mission log, by phase: the unlocked phases, then each one's missions. */
  private async showMissions(): Promise<void> {
    const view = new MissionsView(this, missionPhases(this.save.data));
    const cleanup = () => view.destroy();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    for (;;) {
      const button = await this.waitForButton([
        'up',
        'down',
        'left',
        'right',
        'a',
        'b',
        'start',
        'select',
      ]);
      if (!view.press(button)) break;
    }
    this.events.off(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    view.destroy();
  }

  private worldMapData(): WorldMapData | null {
    const cached = this.registry.get(WORLD_DATA_KEY) as WorldMapData | undefined;
    if (cached) return cached;
    const raw = this.cache.tilemap.get(OVERWORLD_MAP.key) as { data?: RawTiledMap } | undefined;
    if (!raw?.data) return null;
    const data = parseWorldMapData(raw.data);
    this.registry.set(WORLD_DATA_KEY, data);
    return data;
  }

  private openWorldMap(): void {
    const data = this.worldMapData();
    if (!data) return;
    this.run(async () => {
      this.exploreView();
      const overlay = new WorldMapOverlay(this, {
        data,
        discovery: this.discovery,
        fog: this.discovery.fog(data.width, data.height, data.tileSize),
        player: this.config.fogOfWar ? this.hero.feet : null,
        currentLocationId: this.currentLocationId(),
        outfit: this.hero.outfit.id,
        canTravel: (location) => this.canTravel(location),
        mapButton: ACTION_BUTTONS.worldMap,
      });
      const handler: ModalHandler = (button) => overlay.press(button);
      this.modal.push(handler);
      this.mapHud.setVisible(false);
      this.mapHud.setBadge(false);
      const result = await overlay.open();
      this.popModal(handler);
      this.mapHud.setVisible(true);
      this.mapHud.setBadge(this.discovery.hasNews());
      if (result && 'travelTo' in result) await this.fastTravel(result.travelTo);
      else if (result && 'revisit' in result) await this.viewMemory(result.revisit);
    });
  }

  /**
   * Opens a photo memory in the MemoryViewer (its table, or the memories collection on the
   * map). The player stays as long as they like; A or B returns.
   */
  protected async viewMemory(id: MemoryId, options: MemoryViewerOptions = {}): Promise<void> {
    const viewer = new MemoryViewer(this, this.gameAudio);
    const cleanup = () => viewer.destroy();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    // Anomalias Cartográficas, Chapter III: the caption is reduced to its elements for a
    // moment (the memory itself is never changed).
    const anomaly = dueAnomaly(
      this.save.data,
      { kind: 'memory_viewed', memory: id },
      this.anomalyContext(),
    );
    const variant = anomaly ? descriptionVariant(this.save.data, id) : null;
    if (anomaly && variant) {
      this.presentAnomaly(anomaly);
      options = {
        ...options,
        anomaly: {
          reduced: variant.reduced,
          holdMs: anomaly.durationMs,
          intensity: anomaly.intensity,
          reducedMotion: this.settings.data.reducedMotion,
          onBroken: () =>
            playAnomalySound((k, v) => this.gameAudio.playEffect(k, v), anomaly.intensity),
        },
      };
    }
    await viewer.open(id, options);
    for (;;) {
      const button = await this.waitForButton(['a', 'b', 'start', 'select', 'left', 'right']);
      if (!viewer.press(button)) break;
    }
    await viewer.close();
    this.events.off(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    // Seen (and announced, when it opened with its discovery): never re-notified.
    if (this.save.isMemoryDiscovered(id)) {
      this.save.update(
        (d) => {
          markMemoryNotified(d, id);
          markMemoryViewed(d, id);
        },
        { reason: 'memory_viewed' },
      );
    }
    if (anomaly && variant && isActive(this.save.data)) {
      const t = ANOMALY_TEXT.photo;
      await this.bmoSay([t.first, variant.elements, ...t.after]);
      await this.scriptChoice(t.choices, BMO, `anomalia_${ANOMALY_IDS.photo}`);
    }
  }

  /**
   * "Relembrar um momento": the world fades, the photo memory opens (discovered and announced
   * the first time), then the world comes back. Revisits are unlimited.
   */
  protected async rememberMoment(id: MemoryId): Promise<void> {
    const first = !this.save.isMemoryDiscovered(id);
    const { width, height } = this.scale;
    const dark = this.add
      .rectangle(0, 0, width, height, 0x1a1014, 1)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(UI_DEPTH + 35)
      .setAlpha(0);
    const fade = (alpha: number, duration: number) =>
      new Promise<void>((resolve) => {
        this.tweens.add({ targets: dark, alpha, duration, onComplete: () => resolve() });
      });
    await fade(0.92, 600);
    if (first) this.save.discoverMemory(id);
    await this.viewMemory(id, { announce: first });
    await fade(0, 500);
    dark.destroy();
  }

  /** FastTravelService: same flow for every outfit; only the animation differs. */
  private async fastTravel(location: LocationDefinition): Promise<void> {
    const arrival = location.arrival;
    if (!arrival || !this.canTravel(location).ok) return;
    // Fast travel is a way out too: the prologue's missions at home come first.
    const held = this.prologueDoorLine();
    if (held) {
      await this.bmoSay(held);
      return;
    }
    const animation = teleportFor(this, this.hero.outfit.id);
    this.persistPlayer();
    // A following companion travels too: she fades out with Luís and arrives beside him.
    const companion = this.companions.companion;
    if (companion && !companion.isWaiting) {
      this.tweens.add({ targets: companion.sprite, alpha: 0, duration: 400 });
    }
    await animation.depart({ scene: this, hero: this.hero, depth: FX_DEPTH });
    this.save.update((d) => {
      d.position = null; // the destination saves the new position on arrival
    });
    this.goToScene(arrival.scene, arrival.spawn, { arrival: animation.id });
  }

  private checkDiscovery(): void {
    if (this.discoveryZones.length === 0) return;
    const zone = discoveryAt(
      this.discoveryZones,
      this.hero.feet,
      (id) => this.discovery.isDiscovered(id),
      this.hero.outfit.id,
    );
    if (zone) this.discoverLocation(zone.locationId);
  }

  private exploreView(): void {
    if (!this.config.fogOfWar || !this.hero || !this.cameras?.main) return;
    const data = this.worldMapData();
    if (!data) return;
    this.discovery.fog(data.width, data.height, data.tileSize);
    const v = this.cameras.main.worldView;
    this.discovery.explore(v.x, v.y, v.width, v.height);
  }

  private savePosition(force = false): void {
    if (!this.hero || this.leaving || this.hero.pose !== 'stand') return;
    if (this.busy > 0 && !force) return;
    const { x, y } = this.hero;
    const facing = this.hero.facing;
    const p = this.save.data.position;
    if (p && p.scene === this.config.key && Math.abs(p.x - x) < 1 && Math.abs(p.y - y) < 1) return;
    // Passive: reaches the disk with the periodic save or the next progress save.
    this.save.update(
      (d) => {
        d.position = { scene: this.config.key, x: Math.round(x), y: Math.round(y), facing };
      },
      { priority: 'passive', reason: 'position' },
    );
  }

  /** Never start inside a wall: move to the nearest walkable tile if needed. */
  private safeStart<T extends { x: number; y: number }>(start: T): T {
    const layer = this.collisionLayer;
    const map = this.tiled.map;
    if (!layer) return start;
    const ts = map.tileWidth;
    const isSolid = (tx: number, ty: number) => Boolean(layer.getTileAt(tx, ty));
    // The feet stand a little above the origin: test the tile under them.
    const tx = Math.floor(start.x / ts);
    const ty = Math.floor((start.y - 2) / ts);
    if (!isSolid(tx, ty) && tx >= 0 && ty >= 0 && tx < map.width && ty < map.height) return start;
    const open = nearestOpenTile(isSolid, map.width, map.height, tx, ty);
    if (!open) return start;
    return { ...start, x: open.tx * ts + ts / 2, y: open.ty * ts + ts / 2 + 4 };
  }

  /** Point just in front of the player's feet. */
  // --- minigames and recipe pages ----------------------------------------------------------

  /**
   * Runs the cooking minigame on top of this (paused) scene and resumes here afterwards. The
   * position is saved first: if the game closes mid-cooking, Luís is back in this kitchen and
   * nothing from the unfinished session exists (ingredients are only used on completion).
   */
  protected async startCooking(input: CookingInput): Promise<MinigameResult<CookingOutcome>> {
    const result = await this.startMinigame<CookingInput, CookingOutcome>(COOKING_SCENE, input);
    const outcome = result.value;
    const home = input.kitchenId === 'luis_apartment' || input.kitchenId === 'babi_apartment';
    if (result.status === 'completed' && outcome?.committed && home) {
      if (outcome.recipeId === CARBONARA.recipeId) await this.carbonaraBacon();
    }
    return result;
  }

  /**
   * Any minigame scene on top of this (paused) one. The position is saved first: if the game
   * closes inside the minigame, Luís is back here.
   */
  protected startMinigame<I, O>(key: string, input: I): Promise<MinigameResult<O>> {
    this.savePosition(true);
    this.persistPlayer();
    this.directions.clear();
    if (this.hero.pose === 'stand') this.hero.walk(null);
    return getMinigames(this).start<I, O>(this.scene.key, key, input);
  }

  /**
   * Luís's carbonara (bible §9.2): after cooking the strict Roman recipe at home, he may add
   * bacon. Never a mistake; BMO counts it the first time.
   */
  private async carbonaraBacon(): Promise<void> {
    const pick = await this.choose(
      CARBONARA.baconChoice.map((c) => ({ id: c.id, label: c.label })),
      { title: CARBONARA.baconTitle },
    );
    if (pick !== 'bacon') return;
    await this.say('', CARBONARA.withBacon);
    let first = false;
    this.save.update(
      (d) => {
        first = completeEvent(d, CARBONARA.baconEvent);
      },
      { reason: 'carbonara_bacon' },
    );
    if (first && isActive(this.save.data)) await this.bmoSay(CARBONARA.bmoBacon);
  }

  /**
   * Runs the rhythm minigame on top of this (paused) scene and resumes here afterwards. The
   * venue's own music is silenced first (sounds are global: two songs would play at once) and
   * comes back after; Babi stays where she was and goes back to what she was doing. Position
   * is saved first: if the game closes mid-song, nothing from the performance exists.
   */
  protected async startRhythm(
    input: Omit<RhythmInput, 'outfit' | 'accessories' | 'babiOutfit'>,
  ): Promise<MinigameResult<RhythmOutcome>> {
    this.savePosition(true);
    this.persistPlayer();
    this.directions.clear();
    if (this.hero.pose === 'stand') this.hero.walk(null);
    const accessories = this.hero.accessories
      .filter((a) => this.hero.isAccessoryVisible(a.id))
      .map((a) => a.id);
    return runRhythm(
      getMinigames(this),
      this.scene.key,
      {
        ...input,
        withBabi: input.withBabi && this.babi !== null,
        outfit: this.hero.outfit.id,
        accessories,
        babiOutfit: this.babi?.sprite.outfit.id,
      },
      {
        suspendAudio: () => this.suspendAmbience(),
        restoreAudio: () => {
          this.gameAudio.attach(this);
          this.restoreAmbience();
        },
        captureCompanion: () => {
          const babi = this.babi;
          if (!babi) return null;
          const held = babi.isHeld;
          if (!held) babi.hold();
          return { held };
        },
        restoreCompanion: (snapshot) => {
          const s = snapshot as { held: boolean } | null;
          if (s && !s.held && this.babi?.isHeld) this.babi.release();
        },
      },
    );
  }

  /** "Novo disco descoberto!" for each record found and not announced yet (once each). */
  protected async announceRecords(): Promise<void> {
    for (const id of pendingAnnouncements(this.save.data)) {
      const rec = recordById(id);
      let first = false;
      this.save.update(
        (d) => {
          first = announceRecord(d, id);
        },
        { priority: 'important', reason: 'record_discovered' },
      );
      if (!rec || !first) continue;
      this.emitEvent({ type: 'record.discovered', recordId: id });
      await this.say(RHYTHM_TEXT.newRecord, rec.title);
    }
  }

  /** Pause this place's music and ambience while a minigame plays its own (override). */
  protected suspendAmbience(): void {}

  /** Bring this place's music and ambience back (override). */
  protected restoreAmbience(): void {}

  /** A lost recipe page hidden in this object (cooking/pages.ts), if still there. */
  private async findHiddenPage(interaction: Interaction): Promise<void> {
    const placement = pageAt(
      this.save.data.restaurant.recipes,
      this.scene.key,
      interaction.id,
      interaction.variant,
    );
    if (placement) await this.collectRecipePage(placement.pageId, placement.line);
  }

  /**
   * "Nova receita recuperada!": any source (world object, chest, quest, NPC, minigame) calls
   * this. Saved at once; the chef teaches it when the page is returned to him (a complete
   * recipe card, `unlock: 'found'`, is learned at once).
   */
  protected async collectRecipePage(pageId: string, line?: string): Promise<boolean> {
    const page = pageById(pageId);
    if (!page) return false;
    let found = false;
    this.save.update(
      (d) => {
        found = collectRecipePage(d, pageId);
      },
      { priority: 'important', reason: 'recipe_page' },
    );
    if (!found) return false;
    if (line) await this.say('Luís', line);
    const recipe = recipeById(page.recipeId);
    this.toast.show(PAGE_TEXT.found, recipe?.name ?? page.title);
    const next = recipe?.unlock === 'found' ? PAGE_TEXT.learnedAtHome : PAGE_TEXT.bringToChef;
    await this.say(PAGE_TEXT.found, [recipe?.name ?? page.title, next]);
    return true;
  }

  /**
   * "Quer jantar comigo?" with Princess Babi, anywhere (restaurant table, apartments). Luís
   * picks a prepared meal; `place` puts it on the table (and returns what it drew). One meal
   * leaves the inventory and the first time is a narrative event. No score, no meter; the
   * lines are the owner's (SHARED_MEAL). True when a meal was shared.
   */
  protected async shareMealWithBabi(
    place: (mealId: string) => Phaser.GameObjects.GameObject[],
  ): Promise<boolean> {
    const meals = preparedMeals(this.save.data);
    if (!meals.length) return false;
    const only = meals.length === 1 ? meals[0] : undefined;
    const pick = only
      ? only[0]
      : await this.choose(
          [
            ...meals.map(([id, n]) => ({ id, label: `${itemName(id)} (${n})` })),
            { id: 'back', label: 'Voltar' },
          ],
          { title: SHARED_MEAL.chooseDish },
        );
    if (!pick || pick === 'back') return false;
    const placed = place(pick);
    const carbonara = pick === CARBONARA.mealId;
    if (carbonara) {
      // His carbonara (bible §9.2): "Eu que fiz!", what he always says, and her answer.
      const [first] = SHARED_MEAL.lines;
      if (first) await this.say(first.speaker, first.text);
      await this.scriptChoice(CARBONARA.luisAfter);
      await this.say(this.companions.definition.name, CARBONARA.babi);
    } else {
      // How Luís presents it is the player's (expression/content.ts); her answer stays hers.
      const present = MOMENTS.refeicao_apresentar;
      if (present) await this.expressive(present);
      else for (const line of SHARED_MEAL.lines) await this.say(line.speaker, line.text);
      const replies = SHARED_MEAL.babiReplies;
      const reply = replies[Math.floor(Math.random() * replies.length)];
      if (reply) await this.say(this.companions.definition.name, reply);
    }
    // Eating, gently: the dishes empty little by little.
    await new Promise<void>((resolve) => {
      if (!placed.length) return resolve();
      this.tweens.add({
        targets: placed,
        alpha: 0.35,
        duration: 1800,
        ease: 'Sine.InOut',
        onComplete: () => resolve(),
      });
    });
    let shared = false;
    this.save.update(
      (d) => {
        shared = shareMeal(d, pick, SHARED_MEAL.firstEventId);
        if (shared && carbonara) completeEvent(d, CARBONARA.sharedEvent);
      },
      { priority: 'important', reason: 'shared_meal' },
    );
    placed.forEach((o) => o.destroy());
    if (shared && carbonara) this.noteObservation('obs_carbonara');
    if (shared) {
      // Her closing narration ("Os dois comem...") already says it: no generic line before.
      const end: string[] = [...SHARED_MEAL.end];
      if (this.mealAtHome) end.push(SHARED_MEAL.endAtHome);
      await this.say('', end);
    } else {
      await this.say('', SHARED_MEAL.eating);
    }
    return shared;
  }

  /** A shared meal here ends on the sofa (the apartments override it). */
  protected get mealAtHome(): boolean {
    return false;
  }

  /** Takes from a kitchen's sources (e.g. the apartment fridge) what learned recipes lack. */
  protected async takeKitchenIngredients(kitchenId: KitchenId, speaker: string): Promise<void> {
    const taken: Record<string, number> = {};
    this.save.update(
      (d) => {
        for (const source of KITCHENS[kitchenId].sources) {
          Object.assign(taken, takeFromSource(d, source));
        }
      },
      { priority: 'normal', reason: 'take_ingredients' },
    );
    const names = Object.entries(taken).map(([id, n]) => `${n}x ${itemName(id)}`);
    if (names.length) await this.say(speaker, `Luís pega para cozinhar: ${names.join(', ')}.`);
  }

  // --- companions (Princess Babi) ------------------------------------------------------

  /** Navigation for companions: HomeScene maps override it with their own grid. */
  protected companionNav(): NavGrid {
    if (this.baseNav) return this.baseNav;
    const layer = this.collisionLayer;
    const { width, height, tileWidth } = this.tiled.map;
    this.baseNav = new NavGrid(
      width,
      height,
      (tx, ty) => Boolean(layer?.getTileAt(tx, ty)),
      tileWidth,
    );
    return this.baseNav;
  }

  /** Open area (Villa Borghese...): she may walk side by side with Luís. */
  protected isOpenArea(): boolean {
    const def = this.companions?.definition;
    return Boolean(
      def && this.currentLocation && def.sideBySideLocations.includes(this.currentLocation),
    );
  }

  /** The scene's independent Babi (a Resident), when her routine is on this map. */
  protected createIndependentBabi(at: Point | null): Companionable | null {
    void at;
    return null;
  }

  /** Babi's resting points on this map (`NpcSpots` with characterId babi). */
  protected babiSpots(): readonly NpcSpot[] {
    return [];
  }

  /** Said the first time she is talked to on this visit (null: nothing). */
  protected babiGreeting(): string | null {
    return null;
  }

  /** "Conversar" when no contextual line applies (null: her generic talk lines). */
  protected babiTalkLine(): string | { readonly text: string; readonly luis: string } | null {
    return null;
  }

  /** Handlers of the shared activities this scene can play (see companions/activities.ts). */
  protected babiActivityHandlers(): Readonly<Record<string, BabiActivityHandler>> {
    return { keep_company: (babi) => this.keepCompany(babi) };
  }

  /** Default "Fazer companhia": a quiet moment with little hearts. */
  protected async keepCompany(babi: Companionable, line?: string): Promise<void> {
    const stop = this.time.addEvent({
      delay: 700,
      loop: true,
      callback: () => this.floatSymbol('♥', (babi.sprite.x + this.hero.x) / 2, this.hero.y - 26),
    });
    await this.waitForButtonOr(3000, ['a', 'b']);
    stop.remove();
    await this.say(this.companions.definition.name, line ?? '♥');
  }

  protected floatSymbol(text: string, x: number, y: number, tint = 0xe0569a): void {
    const t = this.add
      .bitmapText(x, y, UI_FONT.key, text, UI_FONT.size)
      .setOrigin(0.5, 1)
      .setTint(tint)
      .setDepth(FX_DEPTH);
    this.tweens.add({
      targets: t,
      y: y - 10,
      alpha: 0,
      duration: 1200,
      onComplete: () => t.destroy(),
    });
  }

  protected emitEvent(e: GameplayEvent): void {
    this.session?.gameState.notify(e);
  }

  /**
   * Talking to Babi (A): Conversar, the scene's extras, Fazer algo juntos, and only the follow
   * option that fits: "Vamos passear? (seguir)" when she is on her own (or waiting for Luís),
   * "Até mais! (deixar de seguir)" when she is following. No score anywhere; nothing here is
   * required.
   */
  protected async talkToBabi(): Promise<void> {
    const babi = this.babi;
    if (!babi) return;
    const def = this.companions.definition;
    const m = def.menu;
    babi.hold(this.hero);
    const fromTheShow = this.save.data.theatre.completions > 0 && !this.save.data.theatre.babiTold;
    const greeting = this.babiGreetedOnce || fromTheShow ? null : this.babiGreeting();
    this.babiGreetedOnce = true;
    if (greeting) await this.say(def.name, greeting);
    if (fromTheShow) {
      // Once, after the first show: "Onde você estava?"
      this.save.update(
        (d) => {
          d.theatre.babiTold = true;
        },
        { reason: 'theatre_babi' },
      );
      await this.playTheatreBeats(BABI_AFTER);
    }
    const companion = this.companions.companion === babi ? this.companions.companion : null;
    const activities = this.activitiesHere();
    const together = activities.length ? [{ id: 'together', label: m.together }] : [];
    const extras = this.babiMenuExtras(companion !== null);
    const follow = !companion
      ? { id: 'invite', label: m.invite }
      : companion.isWaiting
        ? { id: 'resume', label: m.invite }
        : { id: 'dismiss', label: m.dismiss };
    const items = [
      { id: 'talk', label: m.talk },
      { id: 'chat', label: BABI_CHAT.label },
      { id: 'kiss', label: KISS_BABI.option },
      ...extras,
      follow,
      ...together,
    ];
    const choice = await this.choose(items, { title: def.name });
    if (choice && extras.some((e) => e.id === choice)) {
      if ((await this.babiMenuExtra(choice)) === 'gone') return;
    } else if (choice === 'talk') {
      await this.babiTalk();
    } else if (choice === 'chat') {
      await this.topicMenu(BABI_TOPICS, BABI_CHAT.label, BABI_CHAT.back);
    } else if (choice === 'kiss') {
      await this.kissBabi(babi);
    } else if (choice === 'invite') {
      await this.say(def.name, def.lines.accept);
      this.inviteBabi();
      return;
    } else if (choice === 'together') {
      const pick = await this.choose(
        [...activities.map((a) => ({ id: a.id, label: a.label })), { id: 'back', label: m.back }],
        { title: m.together },
      );
      const activity = pick ? activityById(pick) : undefined;
      if (activity) {
        await this.runBabiActivity(activity);
        return;
      }
    } else if (choice === 'resume') {
      await this.say(def.name, def.lines.resume);
      this.companions.resume();
    } else if (choice === 'dismiss') {
      await this.say(def.name, def.lines.dismiss);
      babi.release();
      const stayAt = await this.companions.dismiss();
      this.babi = stayAt ? this.createIndependentBabi(stayAt) : null;
      return;
    }
    if (this.babi?.isHeld) this.babi.release();
  }

  /** "Beijar" (affection/content.ts): the kiss, a line of narration, and her answer. */
  protected async kissBabi(babi: Companionable): Promise<void> {
    await this.kiss(babi.sprite);
    await this.say('', KISS_BABI.narration);
    const lines = KISS_BABI.lines;
    await this.say(this.companions.definition.name, lines[this.kisses++ % lines.length] ?? '');
  }

  /**
   * A kiss: Luís turns to `other` and leans in (standing only: on a bed he stays put), with
   * hearts rising between them.
   */
  protected async kiss(other: Character): Promise<void> {
    const dx = other.x - this.hero.x;
    const dy = other.y - this.hero.y;
    const midX = (other.x + this.hero.x) / 2;
    const midY = Math.min(other.y, this.hero.y) - 22;
    this.kissHearts(midX, midY);
    if (this.hero.pose !== 'stand') {
      await this.wait(700);
      return;
    }
    this.hero.stopAndFace(
      Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up',
    );
    const len = Math.hypot(dx, dy) || 1;
    await new Promise<void>((resolve) => {
      this.tweens.add({
        targets: this.hero,
        x: this.hero.x + (dx / len) * 3,
        y: this.hero.y + (dy / len) * 3,
        duration: 180,
        hold: 380,
        yoyo: true,
        onComplete: () => resolve(),
      });
    });
  }

  /** The hearts of a kiss (the apartments draw their own heart sprites). */
  protected kissHearts(x: number, y: number): void {
    for (let i = 0; i < 3; i++) {
      this.time.delayedCall(i * 260, () => this.floatSymbol('♥', x + (i - 1) * 5, y));
    }
  }

  /** Scene-specific options in Babi's menu (after "Conversar"). `following`: she is along. */
  protected babiMenuExtras(following: boolean): { id: string; label: string }[] {
    void following;
    return [];
  }

  /** Runs one of `babiMenuExtras`. 'gone': she left Luís's side (the menu must not release her). */
  protected babiMenuExtra(id: string): Promise<'stay' | 'gone'> {
    void id;
    return Promise.resolve('stay');
  }

  /**
   * Babi stops following and goes about her own business here (independent), like
   * "Seguir sozinha", without her goodbye line.
   */
  protected async letBabiStay(): Promise<void> {
    const babi = this.babi;
    if (!babi) return;
    babi.release();
    const stayAt = await this.companions.dismiss();
    this.babi = stayAt ? this.createIndependentBabi(stayAt) : null;
  }

  private activitiesHere(): ActivityDefinition[] {
    const handlers = this.babiActivityHandlers();
    return availableActivities(this.save.data, this.config.key, Object.keys(handlers));
  }

  /** Runs one shared activity; afterwards Babi goes back to what she was doing. */
  protected async runBabiActivity(activity: ActivityDefinition): Promise<void> {
    const handler = this.babiActivityHandlers()[activity.id];
    const babi = this.babi;
    if (!handler || !babi) return;
    const companionId = this.companions.definition.id;
    this.lastActivity = activity.id;
    this.emitEvent({ type: 'companion.activityStarted', companionId, activityId: activity.id });
    await handler(babi);
    if (this.babi?.isHeld) this.babi.release();
    this.save.update((d) => void completeActivity(d, companionId, activity), {
      priority: 'important',
      reason: 'shared_activity',
    });
    this.emitEvent({ type: 'companion.activityCompleted', companionId, activityId: activity.id });
  }

  /**
   * A cross-system reaction at a spot (docs/discoveries.md): the best one open now is said,
   * then remembered (a one-time one in the save, the others in this scene's memory). `names`
   * turns speaker keys into names (`npc`: the one Luís is talking to); `vars` fills `{disco}`
   * and the like. Leaving Luís's answer menu records nothing. False when there was none.
   */
  protected async discoveryAt(
    spot: string,
    opts: {
      names?: Readonly<Record<string, string>>;
      npc?: string;
      record?: string;
      near?: string;
      vars?: Readonly<Record<string, string>>;
    } = {},
  ): Promise<boolean> {
    const def = this.discoveryOption(spot, opts);
    if (!def) return false;
    const vars = opts.vars ?? {};
    const sayAll = async (lines: readonly DiscoveryLine[]) => {
      for (const l of lines) {
        const who = opts.names?.[l.who] ?? DISCOVERY_SPEAKERS[l.who] ?? l.who;
        await this.say(who, fillLine(l.text, vars));
      }
    };
    await sayAll(def.lines);
    if (def.reply) {
      const answer = await this.choose(
        def.reply.options.map((o, i) => ({ id: String(i), label: o })),
        { title: DISCOVERY_SPEAKERS.luis },
      );
      if (answer === null) return true;
      await this.say(DISCOVERY_SPEAKERS.luis ?? 'Luís', def.reply.options[Number(answer)] ?? '');
      await sayAll(def.reply.then);
    }
    this.reactions.note(def.id, this.time.now);
    if (def.repeat === 'once' || def.catedex) {
      let known: string[] = [];
      this.save.update(
        (d) => {
          known = finishDiscovery(d, def);
        },
        { reason: 'discovery' },
      );
      if (def.catedex) this.noteCatKnowledge(def.catedex.cat, known);
    }
    return true;
  }

  /** The definition open at a spot now (for a menu option it adds), or null. */
  protected discoveryOption(
    spot: string,
    opts: { npc?: string; record?: string; near?: string } = {},
  ): DiscoveryDefinition | null {
    return pickAt(
      DISCOVERIES,
      this.save.data,
      spot,
      {
        scene: this.config.key,
        outfit: this.hero.outfit.id,
        npc: opts.npc,
        record: opts.record,
        near: opts.near,
        visitStartedAt: this.visitStartedAt,
      },
      this.reactions,
      this.time.now,
    );
  }

  /**
   * "Mostrar um disco" (docs/discoveries.md): Luís picks a record of his collection and shows
   * it; the record stays his. `npc` is the listener's key in the definitions, `name` its name.
   */
  protected async showRecord(npc: string, name: string): Promise<void> {
    const records = showableRecords(this.save.data);
    if (records.length === 0) return;
    const pick = await this.choose(
      [
        ...records.map((r) => ({ id: r.id, label: r.title })),
        { id: 'back', label: RECORD_SHOW.back },
      ],
      { title: RECORD_SHOW.title },
    );
    const record = records.find((r) => r.id === pick);
    if (!record) return;
    await this.say(DISCOVERY_SPEAKERS.luis ?? 'Luís', RECORD_SHOW.luis(record.title));
    await this.discoveryAt(SPOTS.showRecord, {
      names: { npc: name },
      npc,
      record: record.id,
      vars: { disco: record.title },
    });
  }

  private async babiTalk(): Promise<void> {
    const def = this.companions.definition;
    const context: DialogueContext = {
      scene: this.config.key,
      location: this.currentLocation,
      outfit: this.hero.outfit.id,
      near: this.findFocusInteractionNear(),
      activity: this.lastActivity,
      catsPresent: this.catsPresent(),
    };
    const now = this.time.now;
    const hook = pickHook(this.save.data, def.id, context, now, this.hookCooldowns);
    // Now and then an affectionate line, anywhere, but never instead of a one-time moment.
    const oneTime = hook && (hook.once || hook.when.firstVisitTogether);
    const rare = def.lines.rareTalk ?? [];
    if (!oneTime && rare.length && Math.random() < RARE_TALK_CHANCE) {
      await this.say(def.name, rare[Math.floor(Math.random() * rare.length)] ?? '');
      return;
    }
    if (hook) {
      this.hookCooldowns.set(hook.id, now);
      const sayAll = async (lines: readonly HookLine[]) => {
        for (const line of lines) {
          if (typeof line === 'string') await this.say(def.name, line);
          else await this.say(line.speaker, line.text);
        }
      };
      await sayAll(hookLines(hook, Math.random()));
      if (hook.reply) {
        const answer = await this.choose(
          hook.reply.options.map((o, i) => ({ id: String(i), label: o })),
          { title: 'Luís' },
        );
        // Left without answering: not said, it comes back next time.
        if (answer === null) return;
        await this.say('Luís', hook.reply.options[Number(answer)] ?? '');
        await sayAll(hook.reply.then);
      }
      this.save.update((d) => void markHookSaid(d, def.id, hook), { reason: 'dialogue_hook' });
      const moment = hook.moment ? MOMENTS[hook.moment] : undefined;
      if (moment) await this.expressive(moment);
      this.emitEvent({ type: 'companion.dialogueHook', companionId: def.id, hookId: hook.id });
      return;
    }
    const line = this.babiTalkLine();
    if (line) {
      if (typeof line === 'string') {
        await this.say(def.name, line);
      } else {
        await this.say(def.name, line.text);
        await this.say('Luís', line.luis);
      }
      return;
    }
    const lines = def.lines.talk;
    await this.say(def.name, lines[Math.floor(Math.random() * lines.length)] ?? '');
  }

  /** Cats on this map (HomeScene overrides it). */
  protected catsPresent(): string[] {
    return [];
  }

  private findFocusInteractionNear(): string | null {
    const near = nearestWithin(this.world.interactions, this.hero.feet, 24);
    return near?.id ?? null;
  }

  /** "Vamos passear?": her independent self becomes the companion, where she stands. */
  protected inviteBabi(): void {
    const babi = this.babi;
    if (!babi) return;
    let at = { x: babi.sprite.x, y: babi.sprite.y };
    if (babi.sprite.pose !== 'stand') {
      // Seated (sofa, table): she gets up onto the nearest floor tile first.
      const nav = this.companionNav();
      const tile = nav.nearestWalkable(nav.tileAt(babi.sprite));
      if (tile) at = nav.feetOf(tile);
    }
    const facing = babi.sprite.facing;
    if (!(babi instanceof CompanionController)) babi.destroy();
    this.babi = this.companions.invite(at, facing)?.useSpots(this.babiSpots()) ?? null;
  }

  // --- story: Projeto Cartografia (docs/narrative-bible.md, docs/cartography.md) ----------

  /**
   * Checks for story beats and cartography news soon, when nothing else is happening. Called
   * after every interaction, on arrival, after minigames and after a place is discovered.
   */
  protected scheduleStory(delay = 0): void {
    if (this.storyScheduled || !this.time) return;
    this.storyScheduled = true;
    this.time.delayedCall(delay, () => {
      this.storyScheduled = false;
      this.tickStory();
    });
  }

  private tickStory(): void {
    if (!this.hero || this.leaving || this.busy > 0 || this.modal.length > 0) return;
    if (this.scene.isPaused()) return;
    this.announceCartography();
    // BMO's post-game remark started a dialogue: the story beat waits for the next check
    // (two dialogues at once would leave an invisible one holding the buttons).
    if (this.busy > 0) return;
    const beat = this.storyBeat();
    if (beat) this.run(beat);
    else this.showPauseHintOnce();
  }

  private showPauseHintOnce(): void {
    if (this.game.registry.get(PAUSE_HINT_SHOWN)) return;
    this.game.registry.set(PAUSE_HINT_SHOWN, true);
    this.hint.show(PAUSE_HINT);
    this.time.delayedCall(PAUSE_HINT_MS, () => {
      if (this.hint.current === PAUSE_HINT) this.hint.hide();
    });
  }

  /**
   * The next story scene to play here, if any. Subclasses add their own and fall back to
   * `super.storyBeat()`. Each beat must mark itself done, or it would run again.
   */
  protected storyBeat(): (() => Promise<void>) | null {
    const d = this.save.data;
    if (d.theatre.afterShow && this.config.key !== THEATRE_SCENE) return () => this.afterTheatre();
    if (!isActive(d)) return () => this.prologueIntro(PROLOGUE.call);
    if (
      this.config.key === OVERWORLD_SCENE &&
      isEventDone(d, STORY.firstPhenomenon) &&
      !isEventDone(d, STORY.babiCall)
    ) {
      return () => this.babiCall();
    }
    if (
      this.config.key === GOLDEN_PARK_SCENE &&
      isEventDone(d, STORY.babiCall) &&
      !isEventDone(d, STORY.babiVisited)
    ) {
      return () => this.arriveAtGoldenPark();
    }
    // The final message is pending (the game closed during it): it plays wherever Luís is,
    // and Chapter VI waits for it, so its closing lines never come before the message.
    if (endingStage(d) === 'message') {
      if (this.epilogueTried) return null;
      this.epilogueTried = true;
      return () => this.epilogue();
    }
    const step = nextChapterStep(d);
    if (step) return () => this.chapterStep(step);
    // BMO Transit's introduction: in town or at home, once enough places are stations.
    if (introDue(d) && (this.config.fogOfWar || this.config.key === 'luis_apartment_interior')) {
      return () => this.transitIntro();
    }
    return this.anomalyReminder() ?? this.arrivalHint();
  }

  /**
   * A manifestation is waiting (anomalies/, docs/lich.md) and Luís has not found it: BMO
   * mentions it once (open the Cartografia, or the place where it lives). Only for one that was
   * already due when he came into this place, so he has had a whole place to find it alone.
   */
  private anomalyReminder(): (() => Promise<void>) | null {
    const a = reminderDue(this.save.data, this.anomalyContext());
    if (!a || a.id !== this.reminderAtEntry) return null;
    return async () => {
      this.save.update((d) => void markReminded(d, a.id), { reason: 'anomaly_reminder' });
      await this.wait(400);
      await this.bmoSay([...reminderLines(a)]);
    };
  }

  /**
   * BMO's organic hint for this place (docs/discoveries.md), only at the first quiet moment of
   * a visit and only when no story scene wants it: optional lines never come before the story.
   */
  private arrivalHint(): (() => Promise<void>) | null {
    if (this.arrivalHintTried) return null;
    this.arrivalHintTried = true;
    if (!this.discoveryOption(SPOTS.arrival)) return null;
    return async () => {
      await this.discoveryAt(SPOTS.arrival);
    };
  }

  // --- BMO Transit (transit/, docs/transit.md) ---------------------------------------------------

  /** "TRENS!": BMO introduces the railway and installs the app in its menu. */
  private async transitIntro(): Promise<void> {
    await this.wait(400);
    await this.bmoSay(TRANSIT_TEXT.intro);
    await this.bmoSay([TRANSIT_TEXT.introQuestion]);
    const pick = await this.choose([...TRANSIT_TEXT.introChoices], {
      title: TRANSIT_TEXT.introQuestion,
    });
    await this.bmoSay(TRANSIT_TEXT.introAfter[pick ?? 'talvez'] ?? []);
    this.save.update(
      (d) => {
        unlockTransit(d);
        completeEvent(d, TRANSIT_EVENT_IDS.intro);
      },
      { priority: 'important', reason: 'transit_unlocked' },
    );
    this.toast.show(TRANSIT_TEXT.unlockedToast, TRANSIT_TEXT.menuLabel);
    await this.bmoSay(TRANSIT_TEXT.introEnd);
  }

  /** What the BMO Transit app needs from the game. */
  private transitHost(): TransitHost {
    return {
      data: () => this.save.data,
      update: (change, reason, important) =>
        this.save.update(change, { priority: important ? 'important' : 'normal', reason }),
      playSound: (key, volume) => this.gameAudio.playEffect(key, volume),
      reducedMotion: () => this.settings.data.reducedMotion,
    };
  }

  /** The app (BMO's menu): the network, the workshop and the fleet. Boarding is at stations. */
  protected async openTransit(initialTab?: number): Promise<void> {
    const app = new TransitApp(this, this.transitHost());
    const handler: ModalHandler = (button) => app.press(button);
    this.modal.push(handler);
    try {
      await app.run(initialTab);
    } finally {
      this.popModal(handler);
    }
    // a line built, changed or paused shows on the map at once
    this.overworldTrains?.refresh();
    this.syncStationEntrances();
  }

  /**
   * A at a station's entrance: where its trains and metros go (every station reachable from
   * here over the active lines, transfers included), and off he goes. BMO explains when the
   * station has no line yet or nothing can be reached.
   */
  private async boardAtStation(station: string): Promise<void> {
    const d = this.save.data;
    const closed = stationClosed(d, station);
    if (closed) {
      await this.bmoSay(
        closed === 'no_transit' ? TRANSIT_TEXT.stationNoTransit : TRANSIT_TEXT.stationUnknownPlace,
      );
      return;
    }
    const lines = operatingLines(d);
    if (!lines.some((l) => l.stations.includes(station))) {
      await this.bmoSay(TRANSIT_TEXT.noLinesHere);
      return;
    }
    const reach = reachableFrom(lines, station);
    const destinations = availableStations(d).filter((s) => s.id !== station && reach.has(s.id));
    if (!destinations.length) {
      await this.bmoSay(TRANSIT_TEXT.noPath);
      return;
    }
    const pick = await this.choose(
      destinations.map((s) => ({ id: s.id, label: stationName(s.id) })),
      { title: TRANSIT_TEXT.boardTitle(stationName(station)) },
    );
    if (!pick) return;
    const location = getLocation(placeOf(pick));
    if (!location || !this.canTravel(location).ok) {
      await this.bmoSay([TRANSIT_TEXT.cannotTravel]);
      return;
    }
    await this.rideTransit(station, pick);
  }

  /**
   * A journey: the carriage scene on top of this (paused) map, then the arrival at the
   * destination's arrival point, like fast travel (same rules, a following companion comes
   * along and sits across from Luís). Statistics are recorded once, skipped or not.
   */
  private async rideTransit(from: string, to: string): Promise<void> {
    const location = getLocation(placeOf(to));
    const companion = this.companions.companion;
    const babiWithLuis = Boolean(companion && !companion.isWaiting && this.babi);
    // the journey's length follows the streets (the overworld is loaded: boarding is outside)
    loadStreetGrid(this);
    const plan = planJourney(this.save.data, from, to, {
      now: new Date(),
      rng: Math.random,
      babiWithLuis,
      light: this.daylight,
    });
    if (!plan || !location?.arrival || !this.canTravel(location).ok) return;
    const { width, height } = this.scale;
    const veil = this.add
      .rectangle(0, 0, width, height, 0x000000, 1)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(UI_DEPTH + 60)
      .setAlpha(0);
    await new Promise<void>((resolve) =>
      this.tweens.add({ targets: veil, alpha: 1, duration: 300, onComplete: () => resolve() }),
    );
    const accessories = this.hero.accessories
      .filter((a) => this.hero.isAccessoryVisible(a.id))
      .map((a) => a.id);
    const style = this.save.data.babiStyle;
    const result = await this.startMinigame<JourneyInput, JourneyOutcome>(TRANSIT_JOURNEY_SCENE, {
      plan,
      outfit: this.hero.outfit.id,
      accessories,
      babiStyle: {
        outfit: style.outfit as JourneyInput['babiStyle']['outfit'],
        crown: style.crown,
      },
      babiWithLuis,
      view: this.save.data.transit.journeyView,
    });
    if (result.status === 'error') {
      veil.destroy();
      return;
    }
    this.save.update(
      (d) => {
        recordJourney(d, plan);
        if (result.status === 'completed' && result.value)
          d.transit.journeyView = result.value.view;
        d.position = null; // the destination saves the new position on arrival
      },
      { priority: 'important', reason: 'transit_journey' },
    );
    this.emitEvent({ type: 'transit.journey', from, to, km: plan.km });
    if (companion && !companion.isWaiting) companion.sprite.setAlpha(0);
    // Up the stairs of the destination's metro entrance (or the usual arrival point).
    const exit = entranceOf(to);
    if (exit && this.sceneExists(exit.scene)) {
      this.goToScene(exit.scene, exit.spawn, { arrival: 'fade', station: to });
    } else {
      this.goToScene(location.arrival.scene, location.arrival.spawn, { arrival: 'fade' });
    }
  }

  /** "A Princesa Babi deixou uma mensagem para você." Then BMO's face. */
  /**
   * Draws the metro entrances this map should have (content.ts `STATION_ENTRANCES`) and makes
   * them solid and talkable. Only adds: called on arrival and after each save change (a
   * secret place found while walking shows its entrance).
   */
  private syncStationEntrances(): void {
    const layer = this.collisionLayer;
    if (!layer) return;
    for (const e of entrancesIn(this.save.data, this.config.key)) {
      const placed = this.placedEntrances.get(e.station);
      if (!placed) this.placeEntrance(e, layer);
      // stairs down to the metro or up to a trem: follows the lines through the station
      else placed.setTexture(entranceTexture(this, entranceKind(this.save.data, e.station)));
    }
  }

  private placeEntrance(e: StationEntrance, layer: TileLayer): void {
    const solid = layer.findTile((t) => t.index > 0);
    if (!solid) return;
    const tile = this.tiled.map.tileWidth;
    const x = e.tile.x * tile;
    const y = e.tile.y * tile;
    const bottom = y + 2 * tile;
    const texture = entranceTexture(this, entranceKind(this.save.data, e.station));
    const image = this.add
      .image(x, bottom, texture)
      .setOrigin(0, 1)
      .setDisplaySize((ENTRANCE_SIZE.w * tile) / 16, (ENTRANCE_SIZE.h * tile) / 16)
      .setDepth(this.characterDepth + bottom / 100_000 - 0.000001);
    this.placedEntrances.set(e.station, image);
    for (let ty = e.tile.y; ty < e.tile.y + 2; ty++) {
      for (let tx = e.tile.x; tx < e.tile.x + 3; tx++) {
        layer.putTileAt(solid.index, tx, ty)?.setCollision(true, true, true, true);
      }
    }
    layer.calculateFacesWithin(e.tile.x - 1, e.tile.y - 1, 5, 4);
    this.baseNav = null; // companions re-read the walls
    this.world.interactions.push({
      id: `${STATION_INTERACTION}${e.station}`,
      kind: 'interactable',
      name: `Estação ${stationName(e.station)}`,
      pages: [],
      landmark: false,
      shape: { kind: 'rect', x, y, width: 3 * tile, height: 2 * tile },
    });
  }

  protected async epilogue(): Promise<void> {
    await this.bmoSay(ENDING_TEXT.epilogue);
    await this.playFinalMessage(false);
  }

  /** One chapter step (cartography/chapters.ts): a chapter opening, an objective, a closing. */
  private async chapterStep(step: ChapterStep): Promise<void> {
    const ch = step.chapter;
    if (step.kind === 'start') {
      await this.wait(500);
      await this.titleCard([ch.label, ch.title]);
      await this.bmoSay(ch.intro);
      this.save.update((d) => void startChapter(d, ch), {
        priority: 'important',
        reason: 'chapter_started',
      });
      this.emitEvent({ type: 'quest_started', id: ch.id });
      // One notification: the title card already showed the chapter's name.
      this.toast.show(CARTOGRAPHY_TEXT.newMission, chapterMission(this.save.data) ?? ch.title);
    } else if (step.kind === 'objective') {
      this.save.update((d) => void completeChapterObjective(d, ch, step.objective), {
        priority: 'important',
        reason: 'chapter_objective',
      });
      // One notification: what comes next (the chapter's end has its own). When several
      // objectives were met at once, only the last one says "Agora:" (the others would name
      // an objective that is about to be ticked too).
      const mission = chapterMission(this.save.data);
      const next = mission && nextChapterStep(this.save.data) === null ? mission : null;
      this.toast.show(
        CHAPTER_TEXT.objectiveDone,
        next ? CHAPTER_TEXT.next(next) : step.objective.text,
      );
    } else {
      await this.wait(600);
      await this.bmoSay(ch.outro);
      let closed = false;
      this.save.update(
        (d) => {
          closed = closeChapter(d, ch);
        },
        { priority: 'important', reason: 'chapter_closed' },
      );
      if (closed) {
        this.emitEvent({ type: 'quest_completed', id: ch.id });
        this.toast.show(CHAPTER_TEXT.chapterDone, `${ch.label}: ${ch.title}`);
      }
    }
  }

  protected bmoSay(lines: readonly string[]): Promise<void> {
    return lines.length ? this.say(BMO, [...lines]) : Promise.resolve();
  }

  // --- expressive moments (expression/, docs/expression.md) ---------------------------------

  protected expressionContext(): ExpressionContext {
    return { scene: this.config.key, location: this.currentLocation };
  }

  /** Plays lines: plain strings by `speaker`, the others by their own speaker. */
  protected async sayLines(speaker: string, lines: readonly Line[]): Promise<void> {
    for (const line of lines) {
      if (typeof line === 'string') await this.say(speaker, line);
      else await this.say(line.speaker, line.text);
    }
  }

  /**
   * An expressive moment: the prompt, Luís's options, the specific reaction, and back to the
   * flow. Returns the chosen option, or null (cancelled, or silence). Records only what
   * `recordMoment` allows: nothing when an optional talk is cancelled.
   */
  protected async expressive(moment: Moment | string): Promise<MomentOption | null> {
    const m = typeof moment === 'string' ? MOMENTS[moment] : moment;
    if (!m) return null;
    const options = optionsNow(this.save.data, m, this.expressionContext());
    if (!options.length) return null;
    // The last line of the prompt stays on screen, whole, while Luís chooses.
    const last = m.prompt.at(-1);
    await this.sayLines(m.speaker, m.prompt.slice(0, -1));
    if (last !== undefined) {
      this.dialogue.open(typeof last === 'string' ? m.speaker : last.speaker, [
        typeof last === 'string' ? last : last.text,
      ]);
      this.dialogue.advance();
    }
    const pick = await this.choose(
      options.map((o) => ({ id: o.id, label: o.label })),
      m.title ? { title: m.title } : {},
    );
    if (last !== undefined) this.dialogue.close();
    const resolution = resolvePick(m, pick);
    if (resolution.kind === 'cancel') return null;
    this.save.update((d) => void recordMoment(d, m, resolution), { reason: 'expression' });
    this.emitEvent({
      type: 'expression.chosen',
      momentId: m.id,
      optionId: resolution.kind === 'option' ? resolution.option.id : null,
    });
    await this.sayLines(m.speaker, resolution.lines);
    return resolution.kind === 'option' ? resolution.option : null;
  }

  /** A planned callback, once, when its earlier choice was made. Returns true if it played. */
  protected async playCallback(cb: Callback): Promise<boolean> {
    if (!callbackDue(this.save.data, cb)) return false;
    this.save.update((d) => void markCallback(d, cb), { reason: 'expression_callback' });
    await this.sayLines(cb.speaker, cb.lines);
    return true;
  }

  /**
   * Conversations Luís starts himself (BMO's "Conversar", Babi's "Puxar assunto"). B or
   * "Deixa pra lá" leave without anything said or recorded.
   */
  protected async topicMenu(
    topics: readonly Topic[],
    title: string,
    back: string,
    extra: (topic: Topic) => boolean = () => true,
  ): Promise<void> {
    const here = availableTopics(this.save.data, topics, this.expressionContext(), MOMENTS).filter(
      extra,
    );
    const pick = await this.choose(
      [...here.map((t) => ({ id: t.id, label: t.label })), { id: 'back', label: back }],
      { title },
    );
    const topic = here.find((t) => t.id === pick);
    if (!topic) return;
    await this.playTopic(topic);
  }

  protected async playTopic(topic: Topic): Promise<void> {
    if (topic.id === SHOW_TOPIC_ID && !topic.moment) {
      await this.showToBmo();
      return;
    }
    if (topic.moment) {
      await this.expressive(topic.moment);
      return;
    }
    if (topic.lines) await this.sayLines(topic.speaker ?? '', topic.lines);
  }

  /** "Conversar" in BMO's menu: BMO's questions and Luís's own topics. */
  private async bmoTalk(): Promise<void> {
    const items = knownItems(this.save.data.inventory.items);
    await this.topicMenu(BMO_TOPICS, BMO_TALK.title, BMO_TALK.back, (t) =>
      t.id === SHOW_TOPIC_ID ? items.length > 0 : true,
    );
  }

  /** "Mostrar uma coisa ao BMO": one option per item Luís has. */
  private async showToBmo(): Promise<void> {
    const items = knownItems(this.save.data.inventory.items);
    if (items.length) await this.expressive(showBmoMoment(items));
  }

  /** Luís answers; the reply (if any) comes from `replier`. Returns the chosen id. */
  protected async scriptChoice(
    choices: readonly ScriptChoice[],
    replier = BMO,
    decision?: string,
  ): Promise<string> {
    const pick = await this.choose(choices.map((c) => ({ id: c.id, label: c.label })));
    // B is not "no answer": the first option stands in for it.
    const chosen = choices.find((c) => c.id === pick) ?? choices[0];
    if (!chosen) return '';
    if (decision) {
      this.save.update((d) => void recordDecision(d, decision, chosen.id), {
        reason: 'decision',
      });
    }
    if (chosen.reply.length) await this.say(replier, [...chosen.reply]);
    return chosen.id;
  }

  /** BMO's problem, the project's activation and the first quest (prologue, §7). */
  protected async prologueIntro(opening: readonly string[]): Promise<void> {
    await this.bmoSay(opening);
    await this.bmoSay(PROLOGUE.problem);
    await this.scriptChoice(PROLOGUE.firstChoice, BMO, 'prologo_coisas');
    await this.bmoSay(PROLOGUE.mystery);
    await this.scriptChoice(PROLOGUE.secondChoice, BMO, 'prologo_investigar');
    await this.activationScreen();
    this.save.update(
      (d) => {
        activate(d);
        startQuest(d, MAIN_QUEST.id, 'investigar_apartamento');
      },
      { priority: 'important', reason: 'cartography_activated' },
    );
    this.emitEvent({ type: 'event_completed', id: STORY.activated });
    this.emitEvent({ type: 'quest_started', id: MAIN_QUEST.id });
    this.toast.show(CARTOGRAPHY_TEXT.newMission, MAIN_QUEST.title);
    await this.bmoSay(PROLOGUE.afterActivation);
  }

  /** "PROJETO CARTOGRAFIA / Status: experimental...": lines appear one by one. */
  private activationScreen(): Promise<void> {
    return this.titleCard(CARTOGRAPHY_TEXT.activation);
  }

  /**
   * A full-screen card: the first line highlighted, the others appearing one by one. Toasts
   * wait while it is up (they used to slide by unseen under it).
   */
  private async titleCard(lines: readonly string[]): Promise<void> {
    this.toast.hold();
    try {
      await this.titleCardShown(lines);
    } finally {
      this.toast.release();
    }
  }

  private async titleCardShown(lines: readonly string[]): Promise<void> {
    const { width, height } = this.scale;
    const depth = UI_DEPTH + 30;
    const objects: Phaser.GameObjects.GameObject[] = [];
    const veil = this.add
      .rectangle(0, 0, width, height, 0x222d32, 0)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(depth);
    objects.push(veil);
    this.tweens.add({ targets: veil, fillAlpha: 0.94, duration: 300 });
    await this.wait(320);
    const top = Math.round(height / 2 - (lines.length * 16) / 2);
    for (const [i, line] of lines.entries()) {
      const t = this.add
        .bitmapText(Math.round(width / 2), top + i * 16, UI_FONT.key, line, UI_FONT.size)
        .setOrigin(0.5, 0)
        .setTint(i === 0 ? 0xf2d58a : 0xe0e7df)
        .setScrollFactor(0)
        .setDepth(depth + 1)
        .setAlpha(0);
      objects.push(t);
      this.tweens.add({ targets: t, alpha: 1, duration: 220 });
      await this.wait(i === 0 ? 700 : 420);
    }
    await this.waitForButton(['a', 'b', 'start'], CHAPTER_TEXT.cardHint);
    await new Promise<void>((resolve) => {
      this.tweens.add({
        targets: objects,
        alpha: 0,
        duration: 300,
        onComplete: () => resolve(),
      });
    });
    objects.forEach((o) => o.destroy());
  }

  /**
   * The prologue's first phenomenon (the cats came for no reason). The cat that came is met
   * (Catedex) too. True the first time.
   */
  protected async registerFirstPhenomenon(catId?: string): Promise<boolean> {
    const d = this.save.data;
    if (!isActive(d) || isEventDone(d, STORY.firstPhenomenon)) return false;
    await this.bmoSay(PROLOGUE.firstPhenomenon);
    if (catId) this.registerCatEncounter(catId, 'phenomenon');
    this.save.update(
      (draft) => {
        completeEvent(draft, STORY.firstPhenomenon);
        completeObjective(draft, MAIN_QUEST.id, 'investigar_apartamento', 'ver_cartografia');
      },
      { priority: 'important', reason: 'first_phenomenon' },
    );
    this.emitEvent({ type: 'event_completed', id: STORY.firstPhenomenon });
    this.announceCartography();
    await this.recordAnomaly(catId);
    await this.bmoSay(PROLOGUE.afterFirstPhenomenon);
    this.toast.show(CARTOGRAPHY_TEXT.mission, MAIN_QUEST.objectives.ver_cartografia);
    return true;
  }

  /** The prologue mission "Veja o Projeto Cartografia" is the current one. */
  private mustSeeCartography(): boolean {
    return this.save.data.quests[MAIN_QUEST.id]?.currentObjective === 'ver_cartografia';
  }

  /** The first look at the Cartografia (prologue): the mission is done, go outside. */
  private async cartographySeen(): Promise<void> {
    if (!this.mustSeeCartography()) return;
    this.save.update(
      (d) => void completeObjective(d, MAIN_QUEST.id, 'ver_cartografia', 'explorar'),
      { priority: 'important', reason: 'cartography_seen' },
    );
    this.toast.show(CARTOGRAPHY_TEXT.objectiveDone, MAIN_QUEST.objectives.ver_cartografia);
    await this.bmoSay(PROLOGUE.afterCartography);
    this.toast.show(CARTOGRAPHY_TEXT.mission, MAIN_QUEST.objectives.explorar);
  }

  /**
   * The prologue keeps Luís home until its missions there are done (the bible: opening the
   * door ends the prologue): before the first phenomenon, then before the Cartografia. BMO's
   * line, else null. The first one holds only at home, where the phenomenon happens (an older
   * save that left before it can always walk back).
   */
  private prologueDoorLine(): readonly string[] | null {
    const objective = this.save.data.quests[MAIN_QUEST.id]?.currentObjective;
    if (objective === 'investigar_apartamento' && this.config.key === LUIS_HOME_SCENE)
      return PROLOGUE.investigateFirst;
    if (objective === 'ver_cartografia') return PROLOGUE.seeCartographyFirst;
    return null;
  }

  /** Leaving during the prologue's missions at home: BMO stops Luís at the door (a step back). */
  private async holdAtDoor(lines: readonly string[]): Promise<void> {
    const v = {
      up: { x: 0, y: -1 },
      down: { x: 0, y: 1 },
      left: { x: -1, y: 0 },
      right: { x: 1, y: 0 },
    }[this.hero.facing];
    this.hero.setPosition(this.hero.x - v.x * 10, this.hero.y - v.y * 10);
    await this.bmoSay(lines);
  }

  /** Leaving home for the first time: BMO's hint, then Babi calls (Chapter I begins). */
  private async babiCall(): Promise<void> {
    await this.wait(600);
    await this.bmoSay(PROLOGUE.outside);
    await this.bmoSay(PROLOGUE.babiCalling);
    const pick = await this.scriptChoice(PROLOGUE.babiChoice, BMO, 'chamado_babi');
    await this.say(this.companions.definition.name, [...PROLOGUE.babiLine]);
    this.save.update(
      (d) => {
        completeEvent(d, STORY.babiCall);
        closePrologue(d);
        completeObjective(d, MAIN_QUEST.id, 'explorar', 'visitar_babi');
        if (pick === 'sei_la') observe(d, 'obs_sei_la_ai');
      },
      { priority: 'important', reason: 'babi_call' },
    );
    this.emitEvent({ type: 'event_completed', id: STORY.babiCall });
    await this.bmoSay(PROLOGUE.afterBabiCall);
    this.toast.show(CARTOGRAPHY_TEXT.mission, MAIN_QUEST.objectives.visitar_babi);
  }

  /**
   * The first walk to Golden Park (after Babi's call, before the visit): a trail of teal
   * dots along the streets to Babi's door, on the town map only. Gone once she is visited.
   */
  private updateWayGuide(): void {
    const d = this.save.data;
    const due =
      this.config.key === OVERWORLD_SCENE &&
      isEventDone(d, STORY.babiCall) &&
      !isEventDone(d, STORY.babiVisited);
    if (!due) {
      this.wayGuide?.destroy();
      this.wayGuide = undefined;
      return;
    }
    if (!this.wayGuide) {
      const door = this.world.interactions.find((i) => i.id === 'babi_apartment_door');
      if (!door) return;
      const c = shapeCenter(door.shape);
      this.wayGuide = new WayGuide(
        this,
        { x: c.x, y: c.y + 16 },
        this.characterDepth - 1,
        this.characterDepth + 50,
        () => this.settings.data.reducedMotion,
      );
    }
    this.wayGuide.update(this.hero.feet, this.time.now);
  }

  private async arriveAtGoldenPark(): Promise<void> {
    await this.wait(600);
    await this.bmoSay(PROLOGUE.goldenPark);
    await this.say(this.companions.definition.name, [...PROLOGUE.babiPhenomena]);
    this.save.update(
      (d) => {
        completeEvent(d, STORY.babiVisited);
        completeObjective(d, MAIN_QUEST.id, 'visitar_babi', null);
        completeQuest(d, MAIN_QUEST.id);
        reachMilestone(d, MILESTONES.chapter1);
      },
      { priority: 'important', reason: 'golden_park_visit' },
    );
    this.emitEvent({ type: 'event_completed', id: STORY.babiVisited });
    this.toast.show(CARTOGRAPHY_TEXT.objectiveDone, MAIN_QUEST.objectives.visitar_babi);
  }

  // --- Anomalias Cartográficas (anomalies/, docs/lich.md §7) -------------------------------

  /** For `dueAnomaly`: now, and whether a minigame is running on top (this scene paused). */
  protected anomalyContext(): AnomalyContext {
    return { nowMs: Date.now(), minigame: this.scene.isPaused() };
  }

  /** Nothing is open or playing here (no dialogue, menu or scripted moment). */
  protected get quietMoment(): boolean {
    return this.busy === 0 && this.modal.length === 0 && !this.leaving;
  }

  /**
   * Saves that it was shown, before it plays: it never plays twice, even if the game closes in
   * the middle (it is optional, and missing one is part of the design). The sound is loaded
   * here, so it is ready by the time the gap comes.
   */
  protected presentAnomaly(a: AnomalyDefinition): void {
    loadAnomalySound(this);
    this.save.update((d) => void markPresented(d, a.id), { reason: 'anomaly_presented' });
  }

  protected anomalySound(intensity: number): void {
    playAnomalySound((k, v) => this.gameAudio.playEffect(k, v), intensity);
  }

  /**
   * Prologue: BMO's record of the first phenomenon. Its last line, the relation, goes missing
   * for a moment and BMO writes it again. Easy to miss, on purpose.
   */
  private async recordAnomaly(catId?: string): Promise<void> {
    const a = dueAnomaly(this.save.data, { kind: 'record_registered' }, this.anomalyContext());
    if (!a) return;
    this.presentAnomaly(a);
    const t = ANOMALY_TEXT.record;
    const reduced = this.settings.data.reducedMotion;
    // Below the "Novo fenômeno registrado!" and Catedex notifications, which teach things.
    const card = new RecordCard(this, reduced, UI_DEPTH + 20, 46);
    const cleanup = () => card.hideNow();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    const lines = recordCardLines(catId ? (catById(catId)?.name ?? null) : null);
    await card.show(t.title, lines);
    await this.bmoSay([t.first[0] ?? '']);
    const relation = card.line(lines.length - 1);
    if (relation) {
      const restore = await breakText(this, relation, '', { reduced });
      this.anomalySound(a.intensity);
      fragments(this, relation.x + relation.width / 2, relation.y + 5, {
        intensity: a.intensity,
        reduced,
        spread: 30,
      });
      await this.bmoSay(t.first.slice(1));
      await restore();
    }
    await this.bmoSay(t.again);
    await card.hide();
    this.events.off(Phaser.Scenes.Events.SHUTDOWN, cleanup);
  }

  /**
   * On the Cartografia: a line loses its middle for a moment (Chapters I–II, IV), or the lines
   * that did blink together while BMO compares them (Chapter V). Nothing is removed.
   */
  private async cartographyAnomaly(view: CartographyView): Promise<void> {
    const d = this.save.data;
    const a = dueAnomaly(d, { kind: 'cartography_opened' }, this.anomalyContext());
    if (!a) return;
    const t = ANOMALY_TEXT;
    const gap = (pairs: readonly (readonly [string, string])[], dashed = false) => {
      this.anomalySound(a.intensity);
      return view.interfere(pairs, { ms: a.durationMs, intensity: a.intensity, dashed });
    };
    if (a.id === ANOMALY_IDS.link) {
      const pair = visibleTarget(d, LINK_TARGETS);
      if (!pair) return;
      this.presentAnomaly(a);
      await this.wait(500);
      await this.overSheet(() => this.bmoSay(t.link.slice(0, 2)));
      await gap([pair]);
      await this.overSheet(() => this.bmoSay(t.link.slice(2)));
    } else if (a.id === ANOMALY_IDS.recipe) {
      const pair = visibleTarget(d, RECIPE_TARGETS);
      if (!pair) return;
      this.presentAnomaly(a);
      await this.wait(500);
      await gap([pair]);
      await this.overSheet(() => this.bmoSay(t.recipe));
    } else if (a.id === ANOMALY_IDS.pattern) {
      const pairs = patternTargets(d);
      if (!pairs.length) return;
      this.presentAnomaly(a);
      await this.wait(500);
      await this.overSheet(() => this.bmoSay(t.pattern.lines.slice(0, 1)));
      await gap(pairs, true);
      await this.overSheet(() => this.bmoSay(t.pattern.lines.slice(1)));
      await this.overSheet(async () => {
        await this.bmoSay([t.pattern.question]);
        await this.scriptChoice(t.pattern.choices, BMO, `anomalia_${ANOMALY_IDS.pattern}`);
      });
    }
  }

  /** A queued BMO observation: a small notification, never a dialogue. */
  protected noteObservation(id: string): void {
    let added = false;
    this.save.update(
      (d) => {
        added = observe(d, id);
      },
      { reason: 'bmo_observation' },
    );
    const o = OBSERVATIONS.find((x) => x.id === id);
    if (added && o) this.toast.show(CARTOGRAPHY_TEXT.newObservation, o.lines[0] ?? '');
  }

  /** "Novo fenômeno registrado!" / "Nova conexão identificada!" for what is new. */
  private announceCartography(): void {
    const d = this.save.data;
    if (!isActive(d)) return;
    this.announceHypothesis();
    const pending = pendingCartography(d);
    if (!pending.length) return;
    this.save.update((draft) => void markAnnounced(draft, pending), {
      priority: 'important',
      reason: 'cartography_news',
    });
    const nodes = pending.filter((a) => a.kind === 'node');
    const links = pending.filter((a) => a.kind === 'connection');
    // After the ending, the first new discovery: maps of affection are never finished.
    if (shouldRemarkPostgame(this.save.data, nodes.length)) {
      this.save.update((draft) => void markPostgameRemark(draft), { reason: 'postgame_remark' });
      this.run(() => this.bmoSay(ENDING_TEXT.postgameRemark));
    }
    // Everything new in one notification, however much it is.
    if (nodes.length) {
      const only = nodes.length === 1 && nodes[0] ? nodeById(nodes[0].id) : undefined;
      const what = only
        ? nodeLabel(this.save.data, only)
        : nodes.length > 1
          ? CARTOGRAPHY_TEXT.nodeCount(nodes.length)
          : '';
      this.toast.show(
        nodes.length === 1 ? CARTOGRAPHY_TEXT.newNode : CARTOGRAPHY_TEXT.newNodes,
        links.length ? `${what} ${CARTOGRAPHY_TEXT.linkCount(links.length)}` : what,
      );
      return;
    }
    const firstId = links[0]?.id;
    const first = firstId ? CONNECTIONS.find((c) => c.id === firstId) : undefined;
    const link = first ? CONNECTION_LABELS[first.label] : null;
    if (link) {
      this.toast.show(
        CARTOGRAPHY_TEXT.newConnection,
        links.length > 1 ? `${link} (+${links.length - 1})` : link,
      );
    }
  }

  /** The main quest's current objective, as text (null: none). */
  protected currentObjective(): string | null {
    const quests = this.save.data.quests;
    const id = quests[MAIN_QUEST.id]?.currentObjective;
    if (id && id in MAIN_QUEST.objectives) return MAIN_QUEST.objectives[id as MainObjective];
    const chapter = chapterMission(this.save.data);
    if (chapter) return chapter;
    const side = quests[WINE_QUEST.id]?.currentObjective;
    if (side && side in WINE_QUEST.objectives) return WINE_QUEST.objectives[side as WineObjective];
    const gi = quests[GI_QUEST.id]?.currentObjective;
    if (gi && gi in GI_QUEST.objectives) return GI_QUEST.objectives[gi as GiObjective];
    return null;
  }

  /**
   * A hypothesis is waiting (cartography/hypotheses.ts): one discreet notification, once, only
   * when nothing else is happening (this runs from `tickStory`). Never all at once: the next
   * one is announced only after this one is done.
   */
  private announceHypothesis(): void {
    const h = hypothesisToAnnounce(this.save.data);
    if (!h) return;
    this.save.update((d) => void markHypothesisAnnounced(d, h), { reason: 'hypothesis_news' });
    this.toast.show(HYPOTHESIS_TEXT.notify, HYPOTHESIS_TEXT.notifyWhere);
  }

  /** The Projeto Cartografia screen (adventure menu). */
  protected async openCartography(focus?: string): Promise<void> {
    this.loadCartographySound();
    const view = new CartographyView(
      this,
      () => this.save.data,
      (change) => {
        let changed = false;
        this.save.update(
          (d) => {
            changed = change(d);
          },
          { reason: 'cartography_viewed' },
        );
        return changed;
      },
      () => this.currentObjective(),
      () => this.settings.data.reducedMotion,
    );
    const cleanup = () => view.close();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    view.open(focus);
    /** The hypothesis being played on the sheet, and how many lines it got this time. */
    let session: { h: HypothesisDefinition; made: number } | null = null;
    session = await this.offerHypothesis(view);
    // Something strange on the sheet, only when no hypothesis is waiting (that comes first).
    if (!session && !pendingHypothesis(this.save.data)) await this.cartographyAnomaly(view);
    const buttons = ['up', 'down', 'left', 'right', 'a', 'b', 'start', 'select'] as const;
    for (;;) {
      const result = view.press(await this.waitForButton(buttons));
      if (result === 'open') continue;
      if (result === 'closed') break;
      if (result === 'pickCancelled') {
        // Leaving a hypothesis: what was drawn stays; with nothing drawn it keeps waiting.
        if (session && session.made > 0) await this.finishHypothesis(view, session.h);
        else view.endPick();
        session = null;
        continue;
      }
      if ('connect' in result) {
        session = await this.drawConnection(view, result.connect, session);
        continue;
      }
      if ('remove' in result) {
        await this.removeHypothesis(view, result.remove);
        continue;
      }
      // A memory or a Catedex page, then back to the same node.
      view.close();
      const link = result.link;
      if (link.kind === 'cat') {
        await this.openCatedex(link.id as CatId);
      } else if (new Set<string>(revisitableMemories()).has(link.id)) {
        await this.viewMemory(link.id);
      } else {
        await this.say(MEMORIES[link.id].title, 'Esta memória vive no lugar onde foi encontrada.');
      }
      view.open(result.focus, true);
    }
    view.close();
    this.events.off(Phaser.Scenes.Events.SHUTDOWN, cleanup);
  }

  // --- Hipóteses Cartográficas (cartography/hypotheses.ts, docs/cartography.md) ----------

  /** The arena's "reconnect" sound, loaded on demand: the same sound as in the Lich's network. */
  private loadCartographySound(): void {
    const { key, url } = CARTOGRAPHY_SOUND;
    if (this.cache.audio.exists(key)) return;
    this.load.audio(key, url);
    this.load.start();
  }

  /** Dialogue and menus drawn over the Cartografia while `fn` runs. */
  private async overSheet<T>(fn: () => Promise<T>): Promise<T> {
    this.dialogue.setLayer(CARTOGRAPHY_OVERLAY_DEPTH);
    this.menu.setLayer(CARTOGRAPHY_OVERLAY_DEPTH);
    try {
      return await fn();
    } finally {
      this.dialogue.setLayer();
      this.menu.setLayer();
    }
  }

  /** Opening the sheet with a hypothesis waiting: BMO asks (Luís can leave it for later). */
  private async offerHypothesis(
    view: CartographyView,
  ): Promise<{ h: HypothesisDefinition; made: number } | null> {
    const h = pendingHypothesis(this.save.data);
    if (!h) return null;
    this.save.update((d) => void markHypothesisAnnounced(d, h), { reason: 'hypothesis_news' });
    const choice = await this.overSheet(() =>
      this.choose(
        [
          { id: 'listen', label: HYPOTHESIS_TEXT.listen },
          { id: 'later', label: HYPOTHESIS_TEXT.later },
          { id: 'never', label: HYPOTHESIS_TEXT.never },
        ],
        { title: HYPOTHESIS_TEXT.offer(h.label, h.title) },
      ),
    );
    if (choice === 'never') {
      this.save.update((d) => void declineHypothesis(d, h), {
        priority: 'important',
        reason: 'hypothesis_declined',
      });
    }
    if (choice !== 'listen') return null;
    await this.overSheet(() => this.bmoSay(h.intro));
    this.startHypothesisPick(view, h);
    return { h, made: 0 };
  }

  private startHypothesisPick(view: CartographyView, h: HypothesisDefinition): void {
    view.startPick({
      candidates: hypothesisCandidates(this.save.data, h),
      label: h.label,
      question: h.question,
    });
  }

  /**
   * Luís confirmed a line: it is saved at once (closing the game now keeps it), turns solid,
   * and BMO reads it. In a hypothesis, the first line closes it, except the last one, which
   * allows up to three. Returns the hypothesis still being played, if any.
   */
  private async drawConnection(
    view: CartographyView,
    [a, b]: [string, string],
    session: { h: HypothesisDefinition; made: number } | null,
  ): Promise<{ h: HypothesisDefinition; made: number } | null> {
    let added = false;
    this.save.update(
      (d) => {
        added = addAuthored(d, a, b);
      },
      { priority: 'important', reason: 'hypothesis_connection' },
    );
    if (!added) {
      view.endPick();
      return session;
    }
    this.gameAudio.playEffect(CARTOGRAPHY_SOUND.key, 0.5);
    await view.showConnection(a, b);
    await this.overSheet(() => this.bmoSay(interpretation(a, b)));
    if (!session) {
      view.endPick(a);
      return null;
    }
    session.made += 1;
    const { h } = session;
    const candidates = hypothesisCandidates(this.save.data, h);
    const free = candidates.some((x, i) =>
      candidates.slice(i + 1).some((y) => !isAuthored(this.save.data, x, y)),
    );
    if (session.made < h.maxConnections && free) {
      const again = await this.overSheet(() =>
        this.choose([
          { id: 'again', label: HYPOTHESIS_TEXT.another },
          { id: 'enough', label: HYPOTHESIS_TEXT.enough },
        ]),
      );
      if (again === 'again') {
        this.startHypothesisPick(view, h);
        return session;
      }
    }
    await this.finishHypothesis(view, h, a);
    return null;
  }

  /** The hypothesis is done: BMO's closing lines, and (the first time) free drawing. */
  private async finishHypothesis(
    view: CartographyView,
    h: HypothesisDefinition,
    focus?: string,
  ): Promise<void> {
    const firstEver = !canDrawFreely(this.save.data);
    if (!isHypothesisDone(this.save.data, h)) {
      this.save.update((d) => void completeHypothesis(d, h), {
        priority: 'important',
        reason: 'hypothesis_done',
      });
    }
    view.endPick(focus);
    await this.overSheet(() => this.bmoSay(h.outro));
    if (firstEver) await this.overSheet(() => this.bmoSay(HYPOTHESIS_TEXT.freeUnlocked));
  }

  /** "Apagar esta hipótese": asked first; the discovered connections are never removable. */
  private async removeHypothesis(view: CartographyView, [a, b]: [string, string]): Promise<void> {
    const answer = await this.overSheet(() =>
      this.choose(
        [
          { id: 'keep', label: HYPOTHESIS_TEXT.removeNo },
          { id: 'remove', label: HYPOTHESIS_TEXT.removeYes },
        ],
        { title: HYPOTHESIS_TEXT.removeQuestion },
      ),
    );
    if (answer !== 'remove') return;
    this.save.update((d) => void removeAuthored(d, a, b), {
      priority: 'important',
      reason: 'hypothesis_removed',
    });
    view.afterRemove();
  }

  /**
   * A relation Luís draws himself on the Projeto Cartografia (the Enchiridion, unesp/
   * enchiridion.ts): the sheet opens with only `records` to pick, BMO's intro over it, and
   * the same picking as a hypothesis (D-pad, A, A, A to confirm, B to undo or leave). It is
   * not kept as his own pink line: the caller records the event and the discovered
   * connection takes its place. True once connected; false if Luís leaves (nothing lost).
   */
  protected async drawRelation(options: {
    records: [string, string];
    label: string;
    question: string;
    intro: readonly string[];
    later: string;
  }): Promise<boolean> {
    const [a, b] = options.records;
    // A pink line he already drew between them becomes the relation itself (put back if he
    // leaves without connecting: nothing lost).
    const hadLine = isAuthored(this.save.data, a, b);
    if (hadLine) {
      this.save.update((d) => void removeAuthored(d, a, b), { reason: 'relation_replaces_line' });
    }
    this.loadCartographySound();
    const view = new CartographyView(
      this,
      () => this.save.data,
      (change) => {
        let changed = false;
        this.save.update(
          (d) => {
            changed = change(d);
          },
          { reason: 'cartography_viewed' },
        );
        return changed;
      },
      () => this.currentObjective(),
      () => this.settings.data.reducedMotion,
    );
    const cleanup = () => view.close();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    view.open(a);
    await this.overSheet(() => this.bmoSay(options.intro));
    view.startPick({ candidates: [a, b], label: options.label, question: options.question });
    const buttons = ['up', 'down', 'left', 'right', 'a', 'b', 'start', 'select'] as const;
    let made = false;
    for (;;) {
      const result = view.press(await this.waitForButton(buttons));
      if (result === 'pickCancelled' || result === 'closed') break;
      if (typeof result === 'object' && 'connect' in result) {
        this.gameAudio.playEffect(CARTOGRAPHY_SOUND.key, 0.5);
        await view.showConnection(...result.connect);
        made = true;
        break;
      }
    }
    if (!made) await this.overSheet(() => this.bmoSay([options.later]));
    if (!made && hadLine) {
      this.save.update((d) => void addAuthored(d, a, b), { reason: 'relation_line_kept' });
    }
    view.close();
    this.events.off(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    return made;
  }

  // --- Catedex --------------------------------------------------------------------------

  /** First meaningful encounter with a cat: registers it (notification shown once). */
  protected registerCatEncounter(catId: string, source: string): boolean {
    const def = catById(catId);
    if (!def) return false;
    let added = false;
    this.save.update(
      (d) => {
        added = registerCat(d, catId, source);
      },
      { priority: 'important', reason: 'catedex_register' },
    );
    if (!added) return false;
    this.emitEvent({ type: 'catedex.catRegistered', catId });
    this.toast.show(CATEDEX_TEXT.newCat, CATEDEX_TEXT.registered(def.name, def.feminine), () =>
      pawTrail(this, this.scale.width / 2 - 18, 40),
    );
    this.save.update((d) => void markCatNotified(d, catId), { reason: 'catedex_notified' });
    return true;
  }

  /** New knowledge about a cat: one small notification, however many facts. */
  protected noteCatKnowledge(catId: string, ids: readonly string[]): void {
    const def = catById(catId);
    if (!def) return;
    const facts: string[] = [];
    for (const id of ids) {
      this.emitEvent({ type: 'catedex.knowledgeUnlocked', catId, knowledgeId: id });
      const text = def.knowledge.find((k) => k.id === id)?.text;
      if (text) facts.push(text);
    }
    // One notification per cat, however many facts.
    if (facts.length === 1) this.toast.show(CATEDEX_TEXT.updated, `${def.name}: ${facts[0]}`);
    else if (facts.length > 1)
      this.toast.show(CATEDEX_TEXT.updated, CATEDEX_TEXT.facts(def.name, facts.length));
  }

  /** The Catedex (adventure menu, or "Ver no Catedex" on a cat). */
  protected async openCatedex(catId?: CatId): Promise<void> {
    const view = new CatedexView(this, () => this.save.data, {
      onProfileViewed: (id) => {
        let first = false;
        this.save.update(
          (d) => {
            first = markProfileViewed(d, id);
          },
          { reason: 'catedex_viewed' },
        );
        if (first) this.emitEvent({ type: 'catedex.profileViewed', catId: id });
      },
    });
    const cleanup = () => view.close();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    view.open(catId);
    for (;;) {
      const button = await this.waitForButton(['up', 'down', 'left', 'right', 'a', 'b', 'start']);
      if (!view.press(button)) break;
    }
    view.close();
    this.events.off(Phaser.Scenes.Events.SHUTDOWN, cleanup);
  }

  protected probe(reach = INTERACT_REACH): Point {
    const v = DIRECTION_VECTORS[this.hero.facing];
    const { x, y } = this.hero.feet;
    return { x: x + v.x * reach, y: y + v.y * reach };
  }

  // --- hooks -------------------------------------------------------------------------

  protected preloadExtra(): void {}

  /** Called once the map, the player and the UI exist. Create NPCs and extras here. */
  protected createContent(): void {}

  /**
   * Babi wears what Luís chose at her wardrobe (`babiStyle` in the save), on every map,
   * whether she is on her own or with him. Cheap: only acts when something differs.
   */
  private dressBabi(): void {
    const sprite = this.babi?.sprite;
    if (!sprite) return;
    const style = this.save.data.babiStyle;
    if (sprite.outfit.id !== style.outfit) sprite.setOutfit(style.outfit);
    if (sprite.isAccessoryVisible('crown') !== style.crown) {
      sprite.setAccessoryVisible('crown', style.crown);
    }
  }

  /** Called every frame after the actors moved. */
  protected updateContent?(delta: number): void;

  /** Actors the player can talk to with A (cats, Babi). */
  protected interactiveActors(): Actor[] {
    return [];
  }

  /** A pressed in front of one of `interactiveActors()`. */
  protected interactWithActor?(actor: Actor): Promise<void>;

  /** Default: doors to existing maps open, everything else shows its Tiled dialogue. */
  protected async interact(interaction: Interaction): Promise<void> {
    if (interaction.id.startsWith(STATION_INTERACTION)) {
      await this.boardAtStation(interaction.id.slice(STATION_INTERACTION.length));
      return;
    }
    if (interaction.kind === 'entrance' && this.sceneExists(interaction.targetScene)) {
      this.goToScene(interaction.targetScene, interaction.targetSpawn);
      return;
    }
    await this.say(interaction.name, interaction.pages);
  }

  /** Called when the scene shuts down (map change, game closed): stop sounds, timers... */
  protected onLeave(): void {}

  // --- internals -----------------------------------------------------------------------

  private createHero(x: number, y: number, facing: (typeof DIRECTIONS)[number]): Character {
    const saved = this.save.data.player;
    const hero = new Character(this, x, y, PLAYER_CHARACTER, { facing });
    // A saved outfit that no longer exists falls back to the default one.
    if (saved.outfit && hero.definition.outfits.some((o) => o.id === saved.outfit && !o.hidden)) {
      hero.setOutfit(saved.outfit);
    }
    for (const [id, visible] of Object.entries(saved.accessories)) {
      if (typeof visible === 'boolean') hero.setAccessoryVisible(id as AccessoryId, visible);
    }
    hero.depthBase = this.characterDepth;
    return hero;
  }

  private popModal(handler: ModalHandler): void {
    this.modal = this.modal.filter((h) => h !== handler);
    this.lastInteractionEnd = this.time.now;
  }

  /**
   * B on the map: "Sair da aventura?" first (the progress is saved either way when leaving).
   * Not a `run()` task: when Luís leaves, the scene ends here and nothing may run after it.
   */
  private async confirmLeave(): Promise<void> {
    this.busy += 1;
    if (this.hint.current === PAUSE_HINT) this.hint.hide();
    this.directions.clear();
    if (this.hero.pose === 'stand') this.hero.walk(null);
    this.physics.world.pause();
    const pick = await this.choose(
      [
        { id: 'stay', label: LEAVE_CONFIRM.stay },
        { id: 'leave', label: LEAVE_CONFIRM.leave },
      ],
      { title: LEAVE_CONFIRM.title, placement: 'center' },
    );
    this.physics.world.resume();
    this.busy = Math.max(0, this.busy - 1);
    if (pick !== 'leave') return;
    this.persistPlayer();
    this.savePosition();
    this.discovery.flushFog();
    void this.session?.scheduler.flush('exit');
    this.bridge.end('exited');
  }

  private onButton(button: ButtonName): void {
    const top = this.modal[this.modal.length - 1];
    if (top) {
      top(button);
      return;
    }
    if (this.busy > 0 || this.leaving || isDirection(button)) return;
    if (button === ACTION_BUTTONS.worldMap) {
      this.run(() => this.bmoMenu());
    } else if (button === ACTION_BUTTONS.back) {
      // B also skips dialogue: one press too many right after it closes must not leave the
      // whole adventure.
      if (this.time.now - this.lastInteractionEnd < BACK_GRACE_MS) return;
      void this.confirmLeave();
    } else if (button === ACTION_BUTTONS.pause) {
      this.run(async () => void (await this.pauseMenu()));
    } else if (button === ACTION_BUTTONS.interact && this.focus) {
      const focus = this.focus;
      this.run(() =>
        'actor' in focus
          ? focus.actor === this.babi
            ? this.talkToBabi()
            : (this.interactWithActor?.(focus.actor) ?? Promise.resolve())
          : this.interact(focus.interaction).then(() => this.findHiddenPage(focus.interaction)),
      );
    }
  }

  private findFocus(): { interaction: Interaction } | { actor: Actor } | null {
    const probe = this.probe();
    const candidates = [...(this.babi ? [this.babi] : []), ...this.interactiveActors()];
    const actor = candidates.find((a) => {
      const f = a.sprite.feet;
      return a.sprite.visible && Math.hypot(f.x - probe.x, f.y - probe.y) <= 10;
    });
    if (actor) return { actor };
    // Exact hit first; then a few pixels of tolerance, so half a tile off still works.
    const interaction =
      interactionAt(this.world.interactions, this.hero.feet, this.hero.facing, INTERACT_REACH) ??
      nearestWithin(this.world.interactions, probe, INTERACT_TOLERANCE);
    return interaction ? { interaction } : null;
  }

  /** Walking into an open door (an enabled Transition) changes maps. */
  private checkTransitions(): void {
    if (!this.directions.current) return;
    const probe = this.probe();
    for (const t of this.world.transitions) {
      if (
        t.enabled &&
        this.sceneExists(t.targetScene) &&
        containsPoint(t.shape, probe.x, probe.y)
      ) {
        const held = this.prologueDoorLine();
        if (held) {
          this.run(() => this.holdAtDoor(held));
          return;
        }
        this.goToScene(t.targetScene, t.targetSpawn);
        return;
      }
    }
  }

  private trackLocation(): void {
    const { x, y } = this.hero.feet;
    const location = locationAt(this.world.locations, x, y);
    const id = location?.id ?? null;
    if (id !== this.currentLocation) {
      this.currentLocation = id;
      if (location) this.banner.show(location.name, location.subtitle, this.config.bigBanners);
      if (id && id !== this.save.data.player.lastLocation) {
        this.save.update((d) => void (d.player.lastLocation = id), {
          priority: 'passive',
          reason: 'location',
        });
      }
    }
    if (!this.config.landmarks) return;
    const landmark = this.world.interactions.find(
      (i) => i.landmark && distanceToShape(i.shape, x, y) <= LANDMARK_RADIUS,
    );
    const landmarkId = landmark?.id ?? null;
    if (landmarkId !== this.nearbyLandmark) {
      this.nearbyLandmark = landmarkId;
      if (landmark) this.banner.show(landmark.name, '', false);
    }
  }

  protected showBanner(title: string, subtitle = '', big = true): void {
    this.banner.show(title, subtitle, big);
  }

  private debugLines(): string[] {
    if (!this.debug.isEnabled) return [];
    const { x, y } = this.hero.feet;
    const held = DIRECTIONS.filter((d) => this.bridge.input.isDown(d)).join(',') || '-';
    const focus = this.focus
      ? 'actor' in this.focus
        ? this.focus.actor.sprite.definition.id
        : this.focus.interaction.id
      : '-';
    return [
      `${this.config.key}  tile ${Math.floor(x / 16)},${Math.floor(y / 16)}  px ${Math.round(x)},${Math.round(y)}`,
      `location ${this.currentLocation ?? '-'}  facing ${this.hero.facing}`,
      `focus ${focus}  held ${held}`,
      `fps ${Math.round(this.game.loop.actualFps)}`,
    ];
  }
}
