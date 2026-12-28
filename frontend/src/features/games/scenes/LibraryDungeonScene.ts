import Phaser from 'phaser';
import { SPOTS } from '../discoveries/content';
import type { Interaction } from '../overworld/world';
import {
  DUNGEON_AUDIO,
  DUNGEON_LAYERS,
  DUNGEON_LOCATION_ID,
  DUNGEON_MAP,
  DUNGEON_MAP_ID,
  DUNGEON_NAME,
  DUNGEON_PATH,
  DUNGEON_PATH_TEXT,
  ENCHIRIDION_TEXT,
  DUNGEON_ROOM_NAMES,
  DUNGEON_SUBTITLE,
  DUNGEON_TEXT,
  DUNGEON_TINT,
  DUNGEON_VOLUMES,
  LIBRARY_MAP_ID,
  LIGHT_KINDS,
  UNESP_LIGHT,
  UNESP_SHEETS,
  unespFxFrame,
  type SymbolId,
} from '../unesp/content';
import { dropUsedKeys, keyFor, markDoorOpen, touchSymbol } from '../unesp/dungeon';
import {
  LEAF_SWORD,
  LEAF_SWORD_TEXT,
  ensureLeafSwordTexture,
  hasLeafSword,
  isLeafSwordEquipped,
  takeLeafSword,
} from '../unesp/leafSword';
import type { BmoMenuItem } from '../overworld/bmoMenu';
import {
  ESCAPE,
  ESCAPE_SYMBOL_ART,
  ESCAPE_TEXT,
  MARKED_BOOKS,
  SYMBOL_NAMES,
  bookById,
  bookTaken,
  booksHeld,
  booksRead,
  dropUsedEscapeItems,
  placeBooks,
  safeState,
  slotsState,
  takeBook,
  tryCode,
  unlockSafe,
  type EscapeSymbol,
  type MarkedBook,
} from '../unesp/escape';
import {
  activeCollectibles,
  collect,
  doorOpen,
  doorTiles,
  enemySpawner,
  groupPuzzles,
  parseAmbient,
  parseCollectibles,
  parseEnemySpawns,
  parseLockedDoors,
  parsePuzzleObjects,
  parseRooms,
  parseUnespLights,
  puzzleHandler,
  roomAt,
  type Collectible,
  type LockedDoor,
  type PuzzleObject,
  type Room,
} from '../unesp/model';
import {
  DISCIPLINES,
  FALLEN_BOOKS,
  MOON_ART,
  SECRETS,
  SECRETS_TEXT,
  SHELF_BOOKS,
  isSecretSolved,
  moonOf,
  pullBook,
  secretPage,
  shelvesRight,
  solveSecret,
  type MoonPhase,
  type SecretId,
} from '../unesp/secrets';
import type { AmbientLoop } from '../worldmap/audio';
import { pageById } from '../peru/recipes';
import { UI_DEPTH, bitmapText } from '../overworld/ui';
import { sceneInUse } from '../core/sceneStatus';
import { LICH_SCENE, LICH_TEXT } from '../lich/content';
import { isLichDefeated, type LichInput, type LichOutcome } from '../lich/encounter';
import { HomeScene, TILE } from './HomeScene';
import { CALLBACKS } from '../expression/content';
import { endingStage } from '../ending/ending';
import { ANOMALY_TEXT, BOOK_OBJECT, STATUE_SEEN_EVENT } from '../anomalies/content';
import { dueAnomaly } from '../anomalies/model';
import { completeEvent, isEventDone } from '../state/actions';
import { RecordCard, breakText, fragments } from '../anomalies/fx';
import { CHAPTER_TEXT } from '../cartography/chapters';
import {
  MEANING,
  MEANING_OBJECTS,
  MEANING_RECORDS,
  MEANING_TEXT,
  answerStage,
  currentStage,
  hintOffered,
  isMeaningSolved,
  linkObject,
  linksComplete,
  linksSaved,
  markSeen,
  objectById,
  readLastPage,
  readableStages,
  recordById,
  recordOf,
  runesLit,
  saveLinks,
  stageById,
  stageIndex,
  type AlternativeId,
  type AnswerResult,
  type Links,
  type MeaningStage,
  type StageId,
} from '../unesp/meaning';
import { LinksView, MeaningRoom, QuestionView } from '../unesp/meaningView';
import { drawingEchoDue, markDrawingEcho } from '../unesp/enchiridion';

const TINT_DEPTH = 100;
const LIGHT_DEPTH = 110;
const GATE_DEPTH = 6;
const SYMBOL_DIM = 0x3f6e52;
const SYMBOL_LIT = 0x8dffae;

/** The pedestals' symbols, 8 × 8 ('#' = drawn), tinted dim or lit. */
const SYMBOL_ART: Readonly<Record<SymbolId, readonly string[]>> = {
  caveira: [
    '..####..',
    '.######.',
    '##.##.##',
    '########',
    '.######.',
    '..#..#..',
    '..####..',
    '........',
  ],
  livro: [
    '........',
    '###..###',
    '#..##..#',
    '#.#..#.#',
    '#..##..#',
    '###..###',
    '...##...',
    '........',
  ],
  olho: [
    '........',
    '..####..',
    '.#....#.',
    '#..##..#',
    '#..##..#',
    '.#....#.',
    '..####..',
    '........',
  ],
  vela: [
    '...#....',
    '..##....',
    '..#.....',
    '..###...',
    '..###...',
    '..###...',
    '..###...',
    '.#####..',
  ],
};

/** Which puzzle piece each interaction stands for (the rest only describe themselves). */
const PIECE_FOR: Readonly<Record<string, (variant: string) => string>> = {
  dungeon_pedestal: (v) => `simbolo_${v}`,
  dungeon_book_slots: () => 'ordem_dos_livros',
};

/**
 * Biblioteca dos Conhecimentos Proibidos (`unesp_library_dungeon`) — FOUNDATIONS ONLY.
 *
 * The rooms of the progression (entrada → labirinto | enigmas → arquivo proibido → câmara do
 * Lich → tesouro) are walkable and lit; gates are runtime blockers that open when their
 * requirement (key / puzzle / flag) is met in the save. Puzzles, enemies and the boss are
 * hooks: modules register handlers in `unesp/model.ts` and this scene calls them. With nothing
 * registered, every object just describes itself. No combat, no fail state.
 *
 * Performance (Pi): static tint + baked glows, one tween per flame, floating books animate
 * only in the room Luís is in, no pathfinding.
 */
export class LibraryDungeonScene extends HomeScene {
  private ambient: AmbientLoop[] = [];
  private doors: LockedDoor[] = [];
  private gates = new Map<string, Phaser.GameObjects.Image[]>();
  private rooms: Room[] = [];
  private currentRoom: string | null = null;
  private roomTweens = new Map<string, Phaser.Tweens.Tween[]>();
  private pieces: PuzzleObject[] = [];
  private enemies: { destroy(): void }[] = [];
  /** Pickups on the floor (keys), by collectible id. */
  private pickups = new Map<string, { item: Collectible; sprite: Phaser.GameObjects.Image }>();
  /** Pedestal symbols (by variant) and the orders touched so far (never saved). */
  private symbols = new Map<string, Phaser.GameObjects.Image>();
  private symbolSequence: number[] = [];
  /** The leaf sword on the floor (until found); in his hand, see ExplorationScene. */
  private leafSwordOnFloor: Phaser.GameObjects.Image | null = null;
  /** Escape room drawings: marked books on the floor (by id) and the safe. */
  private escapeObjects = new Map<string, Phaser.GameObjects.Graphics>();
  /** The moon plates (by order), the orders stepped on so far (never saved), the tile Luís
   * stands on (a plate goes down once per step), and wrong tries (BMO's hint after one). */
  private plates = new Map<number, { tile: string; moon: Phaser.GameObjects.Image }>();
  private plateSequence: number[] = [];
  private heroTile = '';
  private plateMistakes = 0;
  /** The fallen books in front of the disciplines' shelf (until shelved). */
  private fallenBooks: Phaser.GameObjects.Graphics | null = null;
  /** O Significado Perdido: the room's art, its two screens, and what lives only in this
   * visit (wrong tries per stage, links made so far, BMO's look at the objects). */
  private meaningRoom: MeaningRoom | null = null;
  private questionView: QuestionView | null = null;
  private linksView: LinksView | null = null;
  private meaningMistakes: Partial<Record<StageId, number>> = {};
  private meaningLinks: Links = {};
  private meaningObjectsSeen = false;

  private readonly handlers: Record<string, (i: Interaction) => Promise<void>> = {
    dungeon_stairs: () => this.stairs(),
    dungeon_gate: (i) => this.gate(i.variant ?? ''),
    dungeon_inscription: (i) => this.inscription(i.variant ?? ''),
    dungeon_giant_book: (i) => this.clue(`giantBook_${i.variant ?? ''}`, 'giantBook'),
    dungeon_statue: () => this.statue(),
    dungeon_manuscripts: () => this.clue('manuscripts', 'manuscripts'),
    dungeon_pickup: (i) => this.pickUp(i.variant ?? ''),
    dungeon_cookbook: () => this.describe('cookbook'),
    dungeon_banner: () => this.describe('banner'),
    dungeon_throne: () => this.throne(),
    dungeon_chest: () => this.chest(),
    dungeon_portal: () => this.describe('portal'),
    dungeon_pedestal: (i) => this.pedestal(i),
    [LEAF_SWORD.interactionId]: () => this.pickUpLeafSword(),
    dungeon_book_slots: () => this.bookSlots(),
    [ESCAPE.bookInteraction]: (i) => this.markedBook(i.variant ?? ''),
    [ESCAPE.safe.interactionId]: () => this.ironSafe(),
    dungeon_creaky_shelf: () => this.creakyShelf(),
    dungeon_moon_plate: (i) => this.moonPlate(Number(i.variant)),
    dungeon_disciplines: () => this.disciplinesShelf(),
    [MEANING.interactions.pedestal]: () => this.meaningPedestal(),
    [MEANING.interactions.shelf]: (i) => this.meaningShelf(i.variant ?? ''),
    [MEANING.interactions.object]: (i) => this.meaningObject(i.variant ?? ''),
    [MEANING.interactions.records]: () => this.meaningRecords(),
  };

  constructor() {
    super({
      key: DUNGEON_MAP_ID,
      map: DUNGEON_MAP,
      layers: { collisions: 'Collisions', belowPlayer: 'Decorations' },
      objectLayers: {
        locations: 'Areas',
        interactive: 'Interactive',
        entrances: 'Entrances',
        transitions: 'Transitions',
        spawns: 'Spawns',
      },
      defaultSpawn: 'entrance',
      bigBanners: false,
      landmarks: false,
    });
  }

  protected override preloadExtra(): void {
    this.loadFxSheet();
    for (const sheet of Object.values(UNESP_SHEETS)) {
      if (!this.textures.exists(sheet.key)) {
        this.load.spritesheet(sheet.key, sheet.url, {
          frameWidth: sheet.frameWidth,
          frameHeight: sheet.frameHeight,
        });
      }
    }
    if (!this.textures.exists(UNESP_LIGHT.key)) this.load.image(UNESP_LIGHT.key, UNESP_LIGHT.url);
    for (const sound of Object.values(DUNGEON_AUDIO)) {
      if (!this.cache.audio.exists(sound.key)) this.load.audio(sound.key, sound.url);
    }
  }

  protected override createContent(): void {
    this.setupHome();
    this.ambient = [];
    this.gates = new Map();
    this.roomTweens = new Map();
    this.currentRoom = null;
    this.enemies = [];

    this.rooms = parseRooms(this.tiled.objects(DUNGEON_LAYERS.rooms));
    this.pieces = parsePuzzleObjects(this.tiled.objects(DUNGEON_LAYERS.puzzles));
    this.doors = parseLockedDoors(this.tiled.objects(DUNGEON_LAYERS.lockedDoors));
    this.dropUsedItems();
    this.pickups = new Map();
    this.symbols = new Map();
    this.symbolSequence = [];
    this.escapeObjects = new Map();
    this.plates = new Map();
    this.plateSequence = [];
    this.heroTile = '';
    this.plateMistakes = 0;
    this.fallenBooks = null;
    this.meaningMistakes = {};
    this.meaningLinks = {};
    this.meaningObjectsSeen = false;
    this.questionView = new QuestionView(this);
    this.linksView = new LinksView(this);
    this.createLighting();
    this.createGates();
    this.createAmbient();
    this.createPickups();
    this.createSymbols();
    this.createLeafSword();
    this.createEscapeRoom();
    this.createSecrets();
    this.createMeaning();

    for (const [key, volume] of [
      [DUNGEON_AUDIO.drone.key, DUNGEON_VOLUMES.drone],
      [DUNGEON_AUDIO.flame.key, DUNGEON_VOLUMES.flame],
    ] as const) {
      const loop = this.gameAudio.loop(key, volume);
      if (loop) this.ambient.push(loop);
    }

    this.showBanner(DUNGEON_NAME, DUNGEON_SUBTITLE, true);
    this.discoverLocation(DUNGEON_LOCATION_ID);
  }

  protected override updateContent(): void {
    this.stepOnPlates();
    const room = roomAt(this.rooms, this.hero)?.id ?? null;
    if (room === this.currentRoom) return;
    this.setRoomActive(this.currentRoom, false);
    this.currentRoom = room;
    this.setRoomActive(room, true);
    if (room) {
      const name = DUNGEON_ROOM_NAMES[room];
      if (name) this.showBanner(name, '', false);
    }
  }

  protected override async interact(interaction: Interaction): Promise<void> {
    const handler = this.handlers[interaction.id];
    if (handler) return handler(interaction);
    return super.interact(interaction);
  }

  protected override onLeave(): void {
    this.ambient.forEach((a) => a.stop());
    this.ambient = [];
    this.enemies.forEach((e) => e.destroy());
    this.enemies = [];
    super.onLeave();
    this.unloadAssets();
  }

  private unloadAssets(): void {
    const game = this.game;
    game.events.once(Phaser.Core.Events.POST_STEP, () => {
      if (this.scene.isActive() || sceneInUse(game, LIBRARY_MAP_ID)) return;
      for (const key of [...Object.values(UNESP_SHEETS).map((s) => s.key), UNESP_LIGHT.key]) {
        if (game.textures.exists(key)) game.textures.remove(key);
      }
      for (const t of DUNGEON_MAP.tilesets)
        if (game.textures.exists(t.key)) game.textures.remove(t.key);
      for (const { key } of [DUNGEON_AUDIO.drone, DUNGEON_AUDIO.flame]) {
        game.sound.removeByKey(key);
        game.cache.audio.remove(key);
      }
      game.cache.tilemap.remove(DUNGEON_MAP.key);
    });
  }

  // --- setup -----------------------------------------------------------------------------------

  private createLighting(): void {
    const { widthInPixels: w, heightInPixels: h } = this.tiled.map;
    this.add
      .rectangle(0, 0, w, h, DUNGEON_TINT.color, DUNGEON_TINT.alpha)
      .setOrigin(0)
      .setDepth(TINT_DEPTH);
    let i = 0;
    for (const light of parseUnespLights(this.tiled.objects(DUNGEON_LAYERS.lighting))) {
      const style = LIGHT_KINDS[light.kind];
      const glow = this.add
        .image(light.x, light.y, UNESP_LIGHT.key)
        .setScale((style.radius * 2) / UNESP_LIGHT.size)
        .setTint(style.color)
        .setAlpha(style.alpha)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(LIGHT_DEPTH);
      if (light.kind !== 'green_flame' && light.kind !== 'candle') continue;
      // A flame sprite over the brazier plus a slow flicker of its glow.
      const flame = this.add
        .sprite(light.x, light.y - 6, UNESP_SHEETS.fx.key, unespFxFrame('flame0'))
        .setDepth(this.characterDepth + (light.y + 8) / 100_000);
      if (light.kind === 'candle') flame.setScale(0.6).setTint(0xf2c878);
      if (!this.anims.exists('unesp-flame'))
        this.anims.create({
          key: 'unesp-flame',
          frames: (['flame0', 'flame1', 'flame2'] as const).map((f) => ({
            key: UNESP_SHEETS.fx.key,
            frame: unespFxFrame(f),
          })),
          frameRate: 6,
          repeat: -1,
        });
      flame.play({ key: 'unesp-flame', startFrame: i++ % 3 });
      this.tweens.add({
        targets: glow,
        alpha: style.alpha * 0.7,
        duration: 600 + (i % 4) * 120,
        yoyo: true,
        repeat: -1,
      });
    }
  }

  /** Saves from before used keys and books left the inventory: drop them now (once). */
  private dropUsedItems(): void {
    const probe = structuredClone(this.save.data);
    if (!dropUsedKeys(probe, this.doors) && !dropUsedEscapeItems(probe)) return;
    this.save.update(
      (d) => {
        dropUsedKeys(d, this.doors);
        dropUsedEscapeItems(d);
      },
      { reason: 'dungeon_used_items' },
    );
  }

  /** Bars over every closed gate; their tiles block the hero until the requirement is met. */
  private createGates(): void {
    for (const door of this.doors) {
      if (doorOpen(door, this.save.data)) continue;
      const bars: Phaser.GameObjects.Image[] = [];
      for (const tile of doorTiles(door, TILE)) {
        const [tx, ty] = tile.split(',').map(Number) as [number, number];
        this.blockedTiles.add(tile);
        // The gallery's passage is a stone seal (MeaningRoom draws it), not bars.
        if (door.id !== MEANING.doorId)
          bars.push(
            this.add
              .image(
                tx * TILE + TILE / 2,
                ty * TILE + TILE / 2,
                UNESP_SHEETS.gate.key,
                door.vertical ? 1 : 0,
              )
              .setDepth(GATE_DEPTH),
          );
        const block = this.add.zone(tx * TILE + TILE / 2, ty * TILE + TILE / 2, TILE, TILE);
        this.physics.add.existing(block, true);
        this.physics.add.collider(this.hero, block);
        bars.push(block as unknown as Phaser.GameObjects.Image);
      }
      this.gates.set(door.id, bars);
    }
  }

  /** Floating books and dust: created paused, animated only while Luís is in their room. */
  private createAmbient(): void {
    for (const point of parseAmbient(this.tiled.objects(DUNGEON_LAYERS.ambient))) {
      const frame = point.kind === 'dust' ? 'dust' : point.x % 32 < 16 ? 'book0' : 'book1';
      const sprite = this.add
        .image(point.x, point.y, UNESP_SHEETS.fx.key, unespFxFrame(frame))
        .setDepth(this.characterDepth + (point.y + 24) / 100_000)
        .setAlpha(point.kind === 'dust' ? 0.5 : 0.9);
      const tween = this.tweens.add({
        targets: sprite,
        y: point.y - (point.kind === 'dust' ? 4 : 8),
        angle: point.kind === 'dust' ? 0 : 6,
        duration: point.kind === 'dust' ? 2600 : 1800,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.InOut',
        paused: true,
      });
      const list = this.roomTweens.get(point.roomId) ?? [];
      list.push(tween);
      this.roomTweens.set(point.roomId, list);
    }
  }

  /** Room-based activation: ambient motion and (future) enemies only where Luís is. */
  private setRoomActive(roomId: string | null, active: boolean): void {
    if (!roomId) return;
    for (const tween of this.roomTweens.get(roomId) ?? []) {
      if (active) tween.resume();
      else tween.pause();
    }
    if (!active) {
      this.enemies.forEach((e) => e.destroy());
      this.enemies = [];
      return;
    }
    for (const spawn of parseEnemySpawns(this.tiled.objects('EnemySpawns'))) {
      if (!spawn.enabled || spawn.roomId !== roomId) continue;
      const spawner = enemySpawner(spawn.type);
      if (spawner) this.enemies.push(spawner(spawn));
    }
  }

  // --- interactions ---------------------------------------------------------------------------

  private async describe(key: Exclude<keyof typeof DUNGEON_TEXT, 'stairs'>): Promise<void> {
    const entry = DUNGEON_TEXT[key];
    await this.say(entry.title, entry.text);
    // After the Lich, some objects read differently (docs/discoveries.md).
    if (key === 'statue' || key === 'banner') {
      await this.discoveryAt(SPOTS.dungeonObject, { npc: key });
    }
  }

  /** The throne of books: the way into the Câmara do Vazio (docs/lich.md). */
  private async throne(): Promise<void> {
    if (isLichDefeated(this.save.data)) return this.describe('throne');
    const t = LICH_TEXT.throne;
    const choice = await this.choose(
      [
        { id: 'enter', label: t.enter },
        { id: 'leave', label: t.leave },
      ],
      { title: t.prompt },
    );
    if (choice === 'enter') await this.lichEncounter();
  }

  /** Runs the encounter on top of this map; the dungeon's sounds pause meanwhile. */
  protected async lichEncounter(): Promise<void> {
    this.ambient.forEach((a) => a.pause());
    try {
      await this.startMinigame<LichInput, LichOutcome>(LICH_SCENE, {
        outfit: this.hero.outfit.id,
        leafSword: isLeafSwordEquipped(this.save.data),
      });
    } finally {
      this.gameAudio.attach(this);
      this.ambient.forEach((a) => a.resume());
    }
    // The Lich is gone: the aftermath plays in the library upstairs.
    if (endingStage(this.save.data) === 'aftermath') this.toAftermath();
  }

  /** Back to the ordinary library (by the secret shelf), where the ending goes on. */
  private toAftermath(): void {
    this.goToScene(LIBRARY_MAP_ID, 'secret_shelf');
  }

  protected override storyBeat(): (() => Promise<void>) | null {
    // Closed the game between the chamber and the library: go on with the ending.
    if (endingStage(this.save.data) === 'aftermath') {
      return () => {
        this.toAftermath();
        return Promise.resolve();
      };
    }
    return super.storyBeat();
  }

  private async stairs(): Promise<void> {
    const t = DUNGEON_TEXT.stairs;
    const choice = await this.choose(
      [
        { id: 'up', label: t.up },
        { id: 'stay', label: t.stay },
      ],
      { title: t.title },
    );
    if (choice === 'up') this.goToScene(LIBRARY_MAP_ID, 'secret_shelf');
  }

  private async gate(id: string): Promise<void> {
    const door = this.doors.find((d) => d.id === id);
    if (!door) return this.describe('gate');
    if (doorOpen(door, this.save.data)) {
      const key = keyFor(door);
      // The key stays in the lock: it leaves the inventory (the gate is in doorsOpen now).
      this.save.update(
        (d) => {
          markDoorOpen(d, door.id);
          dropUsedKeys(d, this.doors);
        },
        { reason: 'dungeon_gate' },
      );
      if (this.gates.has(door.id)) {
        this.openGate(door.id);
        if (key) await this.say(DUNGEON_TEXT.gate.title, DUNGEON_PATH_TEXT.gateOpens(keyName(key)));
      }
      return;
    }
    if (door.id === MEANING.doorId) {
      const t = MEANING_TEXT.seal;
      return this.say(t.title, [...(this.hero.y < door.y ? t.north : t.south)]);
    }
    const text =
      door.requires.kind === 'key'
        ? DUNGEON_PATH_TEXT.gateLocked
        : door.requires.kind === 'puzzle'
          ? DUNGEON_PATH_TEXT.gateSymbols
          : DUNGEON_PATH_TEXT.gateTreasure;
    await this.say(DUNGEON_TEXT.gate.title, text);
  }

  // --- the playable path (unesp/dungeon.ts) ----------------------------------------------------

  private async inscription(variant: string): Promise<void> {
    const lines = DUNGEON_PATH_TEXT.inscriptions[variant];
    if (!lines) return this.describe('inscription');
    const title = DUNGEON_TEXT.inscription.title;
    if (variant !== 'arquivo') {
      await this.say(title, [...lines]);
      // The riddle: BMO remembers what Luís said his main skill was (expression/content.ts).
      if (variant === 'enigmas') await this.playCallback(CALLBACKS.decisoes_questionaveis);
      // After the Lich, the entrance reads differently (docs/discoveries.md).
      if (variant === 'entrada') {
        await this.discoveryAt(SPOTS.dungeonObject, { npc: 'inscricao_entrada' });
      }
      return;
    }
    // The archive's inscription hides a second one (the creaky shelf's hint).
    const t = SECRETS_TEXT.inscription;
    if (isSecretSolved(this.save.data, SECRETS.inscription)) {
      return this.say(title, [...lines, ...t.reveal.slice(1)]);
    }
    await this.say(title, [...lines]);
    const choice = await this.choose(
      [
        { id: 'closer', label: t.closer },
        { id: 'leave', label: t.leave },
      ],
      { title },
    );
    if (choice !== 'closer') return;
    this.save.update((d) => void solveSecret(d, SECRETS.inscription), { reason: 'dungeon_puzzle' });
    await this.say(title, [...t.reveal]);
  }

  /**
   * The headless scholar holds a book of stone: a way of reading the world that BMO knows too
   * well (anomalies/, Chapter VI). The first reading is the Anomalias Cartográficas' clearest
   * one before the chamber: after it, the pedestal's sentence loses its relational words for a
   * moment. Later readings show the page quietly.
   */
  private async statue(): Promise<void> {
    const t = ANOMALY_TEXT.book;
    await this.say(DUNGEON_TEXT.statue.title, [DUNGEON_TEXT.statue.text, t.notice]);
    // Seen: from now on BMO may remind Luís of it, if he leaves without reading.
    if (!isEventDone(this.save.data, STATUE_SEEN_EVENT)) {
      this.save.update((d) => void completeEvent(d, STATUE_SEEN_EVENT), { reason: 'statue_seen' });
    }
    const choice = await this.choose(
      [
        { id: 'read', label: t.read },
        { id: 'leave', label: t.leave },
      ],
      { title: DUNGEON_TEXT.statue.title },
    );
    if (choice !== 'read') return;
    const a = dueAnomaly(
      this.save.data,
      { kind: 'dungeon_object', object: BOOK_OBJECT },
      this.anomalyContext(),
    );
    if (a) this.presentAnomaly(a);
    const reduced = this.settings.data.reducedMotion;
    const card = new RecordCard(this, reduced);
    const cleanup = () => card.hideNow();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    try {
      await card.show(t.title, t.page);
      await this.waitForButton(['a', 'b'], CHAPTER_TEXT.cardHint);
      await card.hide();
      if (!a) {
        await this.bmoSay(t.reread);
        return;
      }
      await this.bmoSay(t.bmo);
      await this.wait(600);
      await this.bmoSay(t.bmoAfter);
      // O Significado Perdido already showed that the parts were not enough (brief §11).
      if (isMeaningSolved(this.save.data)) await this.bmoSay(t.meaningContradiction);
      // The second inscription: its relational words go missing for a moment.
      await card.show(t.pedestalTitle, t.pedestal);
      await this.wait(900);
      const lines = t.pedestal.map((_, i) => card.line(i));
      const restores = await Promise.all(
        lines.map((line, i) =>
          line ? breakText(this, line, t.pedestalReduced[i] ?? '', { reduced }) : null,
        ),
      );
      this.anomalySound(a.intensity);
      const c = card.center;
      fragments(this, c.x, c.y, { intensity: a.intensity, reduced, spread: 90 });
      await this.wait(a.durationMs);
      await Promise.all(restores.map((r) => r?.()));
      await this.wait(400);
      await this.bmoSay(t.bmoPedestal);
      await card.hide();
    } finally {
      card.hideNow();
      this.events.off(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    }
  }

  private async clue(id: string, fallback: 'giantBook' | 'manuscripts'): Promise<void> {
    const lines = DUNGEON_PATH_TEXT.clues[id];
    if (!lines) return this.describe(fallback);
    await this.say(DUNGEON_TEXT[fallback].title, [...lines]);
  }

  /** Keys on the floor: a sprite that bobs, and an interaction zone around it. */
  private createPickups(): void {
    const all = parseCollectibles(this.tiled.objects(DUNGEON_LAYERS.collectibles)).map((c) =>
      (DUNGEON_PATH.collectibles as readonly string[]).includes(c.id) ? { ...c, enabled: true } : c,
    );
    for (const item of activeCollectibles(all, this.save.data)) {
      if (item.type !== 'key') continue;
      const sprite = this.add
        .image(item.x, item.y - 4, UNESP_SHEETS.fx.key, unespFxFrame('key'))
        .setDepth(this.characterDepth + item.y / 100_000);
      if (!this.settings.data.reducedMotion)
        this.tweens.add({ targets: sprite, y: item.y - 7, duration: 900, yoyo: true, repeat: -1 });
      this.pickups.set(item.id, { item, sprite });
      this.world.interactions.push({
        id: 'dungeon_pickup',
        kind: 'interactable',
        name: keyName(item.itemId),
        pages: [],
        landmark: false,
        variant: item.id,
        shape: { kind: 'rect', x: item.x - 10, y: item.y - 12, width: 20, height: 20 },
      });
    }
  }

  private async pickUp(id: string): Promise<void> {
    const pickup = this.pickups.get(id);
    if (!pickup) return;
    let got = false;
    this.save.update(
      (d) => {
        got = collect(d, pickup.item);
      },
      { reason: 'dungeon_key', priority: 'important' },
    );
    pickup.sprite.destroy();
    this.pickups.delete(id);
    this.world.interactions = this.world.interactions.filter(
      (i) => !(i.id === 'dungeon_pickup' && i.variant === id),
    );
    if (!got) return;
    this.gameAudio.playEffect(DUNGEON_AUDIO.rumble.key, 0.25);
    const found = keyText(pickup.item.itemId);
    await this.say(DUNGEON_PATH_TEXT.keyTitle, [
      ...(found ? [found.found] : []),
      DUNGEON_PATH_TEXT.got(keyName(pickup.item.itemId)),
    ]);
  }

  // --- the leaf sword (unesp/leafSword.ts) -----------------------------------------------------

  /** Here he may always hold it (it is the dungeon's sword). */
  protected override carriesLeafSword(): boolean {
    return true;
  }

  /** On the floor until found (a faint green glint so it can be noticed). */
  private createLeafSword(): void {
    const texture = ensureLeafSwordTexture(this);
    this.leafSwordOnFloor = null;
    if (hasLeafSword(this.save.data)) return;
    const ts = TILE;
    const x = LEAF_SWORD.tile.x * ts + ts / 2;
    const y = LEAF_SWORD.tile.y * ts + ts / 2;
    const sword = this.add
      .image(x, y + 3, texture)
      .setOrigin(0.5, 1)
      .setAngle(-60)
      .setDepth(this.characterDepth - 1);
    if (!this.settings.data.reducedMotion)
      this.tweens.add({ targets: sword, alpha: 0.65, duration: 1100, yoyo: true, repeat: -1 });
    this.leafSwordOnFloor = sword;
    this.world.interactions.push({
      id: LEAF_SWORD.interactionId,
      kind: 'interactable',
      name: LEAF_SWORD_TEXT.name,
      pages: [],
      landmark: false,
      shape: { kind: 'rect', x: x - 10, y: y - 10, width: 20, height: 20 },
    });
  }

  private async pickUpLeafSword(): Promise<void> {
    let got = false;
    this.save.update(
      (d) => {
        got = takeLeafSword(d);
      },
      { reason: 'leaf_sword', priority: 'important' },
    );
    this.leafSwordOnFloor?.destroy();
    this.leafSwordOnFloor = null;
    this.world.interactions = this.world.interactions.filter(
      (i) => i.id !== LEAF_SWORD.interactionId,
    );
    if (!got) return;
    this.gameAudio.playEffect(DUNGEON_AUDIO.rumble.key, 0.2);
    await this.say(LEAF_SWORD_TEXT.name, [...LEAF_SWORD_TEXT.found]);
    const choice = await this.choose(
      [
        { id: 'equip', label: LEAF_SWORD_TEXT.equip },
        { id: 'keep', label: LEAF_SWORD_TEXT.keep },
      ],
      { title: LEAF_SWORD_TEXT.prompt },
    );
    await this.equipLeafSword(choice === 'equip');
  }

  /** BMO's menu, once the sword is found: equip or store it (this shortcut only in the dungeon). */
  protected override extraBmoItems(): BmoMenuItem[] {
    if (!hasLeafSword(this.save.data)) return [];
    return [{ id: LEAF_SWORD.menuId, label: LEAF_SWORD_TEXT.menuLabel, icon: 'sword' }];
  }

  protected override async bmoItemChosen(id: string): Promise<boolean> {
    if (id !== LEAF_SWORD.menuId) return false;
    const on = !isLeafSwordEquipped(this.save.data);
    await this.equipLeafSword(on);
    return false;
  }

  /** An 8 × 8 white symbol texture (tinted where it is used), made once. */
  private symbolTexture(symbol: EscapeSymbol): string {
    const key = `dungeon-symbol-${symbol}`;
    if (this.textures.exists(key)) return key;
    const art = ESCAPE_SYMBOL_ART[symbol] ?? SYMBOL_ART[symbol as SymbolId];
    const g = this.make.graphics({}, false);
    g.fillStyle(0xffffff, 1);
    art.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        if (ch === '#') g.fillRect(x, y, 1, 1);
      }),
    );
    g.generateTexture(key, 8, 8);
    g.destroy();
    return key;
  }

  // --- the escape room (unesp/escape.ts) -----------------------------------------------------

  /** Marked books on the floor (until taken), the safe, and the books once in their slots. */
  private createEscapeRoom(): void {
    const ts = TILE;
    const d = this.save.data;
    for (const book of MARKED_BOOKS) {
      if (bookTaken(d, book.id)) continue;
      const x = book.tile.x * ts + ts / 2;
      const y = book.tile.y * ts + ts / 2;
      const g = this.drawBook(x, y + 3, book.color).setDepth(this.characterDepth - 1);
      if (!this.settings.data.reducedMotion)
        this.tweens.add({ targets: g, alpha: 0.7, duration: 1300, yoyo: true, repeat: -1 });
      this.world.interactions.push({
        id: ESCAPE.bookInteraction,
        kind: 'interactable',
        name: book.title,
        pages: [],
        landmark: false,
        variant: book.id,
        shape: { kind: 'rect', x: x - 10, y: y - 10, width: 20, height: 20 },
      });
      this.escapeObjects.set(book.id, g);
    }
    // The safe: solid, where the chamber key used to lie.
    const { tile } = ESCAPE.safe;
    const layer = this.collisionLayer;
    const solid = layer?.findTile((t) => t.index >= 0);
    if (layer && solid) layer.putTileAt(solid.index, tile.x, tile.y).setCollision(true);
    this.world.interactions.push({
      id: ESCAPE.safe.interactionId,
      kind: 'interactable',
      name: ESCAPE_TEXT.safe.title,
      pages: [],
      landmark: false,
      shape: {
        kind: 'rect',
        x: tile.x * ts - 2,
        y: tile.y * ts - 2,
        width: ts + 4,
        height: ts + 4,
      },
    });
    this.drawSafe();
    if (slotsState(d) === 'done') this.drawBooksInSlots();
  }

  /** A small closed book seen from above (cover colour, pages edge, spine shade). */
  private drawBook(x: number, y: number, color: number): Phaser.GameObjects.Graphics {
    const g = this.add.graphics({ x, y });
    g.fillStyle(0x000000, 0.25).fillEllipse(0, 4, 12, 3);
    g.fillStyle(0xe8dfc9, 1).fillRect(-5, -3, 10, 7);
    g.fillStyle(color, 1).fillRect(-5, -4, 10, 7);
    g.fillStyle(0x000000, 0.25).fillRect(-5, -4, 2, 7);
    g.fillStyle(0xf2d58a, 1).fillRect(1, -1, 2, 1);
    return g;
  }

  private drawSafe(): void {
    const ts = TILE;
    const { tile } = ESCAPE.safe;
    const x = tile.x * ts;
    const y = tile.y * ts;
    this.escapeObjects.get('safe')?.destroy();
    const open = safeState(this.save.data) === 'open';
    const g = this.add.graphics().setDepth(this.characterDepth + (y + ts) / 100_000);
    g.fillStyle(0x000000, 0.3).fillEllipse(x + ts / 2, y + ts - 1, ts, 4);
    g.fillStyle(0x3a3f44, 1).fillRect(x + 1, y + 1, ts - 2, ts - 2);
    g.fillStyle(0x50565c, 1).fillRect(x + 2, y + 2, ts - 4, 3);
    if (open) {
      g.fillStyle(0x15181b, 1).fillRect(x + 3, y + 5, ts - 6, ts - 8);
      g.fillStyle(0x2f6b3f, 1).fillRect(x + 4, y + ts - 6, ts - 8, 2);
    } else {
      // Three rings and the bronze padlock (gone once unlocked).
      for (let i = 0; i < 3; i++) g.fillStyle(0x8a9096, 1).fillCircle(x + 4 + i * 4, y + 8, 1.5);
      if (safeState(this.save.data) === 'locked')
        g.fillStyle(0xb8863b, 1).fillRect(x + ts / 2 - 2, y + 11, 4, 3);
    }
    this.escapeObjects.set('safe', g);
  }

  /** The three books standing in their slots, once the order was right. */
  private drawBooksInSlots(): void {
    const zone = this.world.interactions.find((i) => i.id === 'dungeon_book_slots');
    if (!zone || zone.shape.kind !== 'rect') return;
    const { x, y, width } = zone.shape;
    const g = this.add.graphics().setDepth(this.characterDepth + (y + 16) / 100_000);
    MARKED_BOOKS.forEach((book, i) => {
      const bx = x + ((i + 0.5) * width) / MARKED_BOOKS.length;
      g.fillStyle(book.color, 1).fillRect(bx - 2, y + 2, 4, 9);
      g.fillStyle(0xf2d58a, 1).fillRect(bx - 1, y + 4, 2, 1);
    });
  }

  /** The page with the symbol, over the game while the lines are read. */
  private async showPage(book: MarkedBook, lines: readonly string[]): Promise<void> {
    const { width } = this.scale;
    const depth = UI_DEPTH - 5;
    const cx = Math.round(width / 2);
    const top = 34;
    const panel = this.add.graphics().setScrollFactor(0).setDepth(depth);
    panel.fillStyle(0x000000, 0.45).fillRect(cx - 52, top - 4, 104, 92);
    panel.fillStyle(0xf3ead2, 1).fillRect(cx - 48, top, 96, 84);
    panel.fillStyle(book.color, 1).fillRect(cx - 48, top, 4, 84);
    const symbol = this.add
      .image(cx + 2, top + 38, this.symbolTexture(book.symbol))
      .setScale(6)
      .setTint(0x2a2622)
      .setScrollFactor(0)
      .setDepth(depth + 1);
    const numeral = bitmapText(this, cx + 40, top + 4, book.spine)
      .setOrigin(1, 0)
      .setTint(0x7a6a50)
      .setScrollFactor(0)
      .setDepth(depth + 1);
    try {
      await this.say(book.title, [...lines]);
    } finally {
      panel.destroy();
      symbol.destroy();
      numeral.destroy();
    }
  }

  private bookLines(book: MarkedBook): string[] {
    return [ESCAPE_TEXT.book.spine(book.spine), ESCAPE_TEXT.book.page(SYMBOL_NAMES[book.symbol])];
  }

  private async markedBook(id: string): Promise<void> {
    const book = bookById(id);
    if (!book) return;
    let got = false;
    this.save.update(
      (d) => {
        got = takeBook(d, id);
      },
      { reason: 'marked_book', priority: 'important' },
    );
    this.escapeObjects.get(id)?.destroy();
    this.escapeObjects.delete(id);
    this.world.interactions = this.world.interactions.filter(
      (i) => !(i.id === ESCAPE.bookInteraction && i.variant === id),
    );
    if (!got) return;
    await this.showPage(book, [...this.bookLines(book), ESCAPE_TEXT.book.got(book.title)]);
    if (booksHeld(this.save.data).length === 1) await this.bmoSay(ESCAPE_TEXT.bmoFirstBook);
  }

  /** The table with slots: the books in the order of their numerals give the bronze key. */
  private async bookSlots(): Promise<void> {
    const t = ESCAPE_TEXT.slots;
    const state = slotsState(this.save.data);
    if (state === 'done') return this.say(t.title, t.done);
    if (state === 'none') return this.say(t.title, [t.text, t.none]);
    if (state === 'missing') {
      await this.say(t.title, [t.text, t.missing(booksHeld(this.save.data).length)]);
      return this.rereadBooks(t.title);
    }
    await this.say(t.title, t.text);
    const choice = await this.choose(
      [
        { id: 'place', label: t.place },
        { id: 'read', label: ESCAPE_TEXT.book.reread },
        { id: 'leave', label: t.leave },
      ],
      { title: t.title },
    );
    if (choice === 'read') return this.rereadBooks(t.title);
    if (choice !== 'place') return;
    const left = [...booksHeld(this.save.data)];
    const order: string[] = [];
    for (const n of ['I', 'II', 'III']) {
      const pick = await this.choose(
        left.map((b) => ({ id: b.id, label: b.title })),
        { title: t.slot(n) },
      );
      const book = left.find((b) => b.id === pick);
      if (!book) return;
      order.push(book.id);
      left.splice(left.indexOf(book), 1);
    }
    let result = '';
    this.save.update(
      (d) => {
        result = placeBooks(d, order);
      },
      { reason: 'book_slots', priority: 'important' },
    );
    if (result !== 'solved') {
      this.gameAudio.playEffect(DUNGEON_AUDIO.rumble.key, 0.15);
      return this.say(t.title, t.wrong);
    }
    this.gameAudio.playEffect(DUNGEON_AUDIO.rumble.key, 0.4);
    this.drawBooksInSlots();
    await this.say(t.title, [...t.solved]);
    await this.say(DUNGEON_PATH_TEXT.keyTitle, DUNGEON_PATH_TEXT.got(ESCAPE_TEXT.bronzeKeyName));
  }

  /** The books Luís carries, one page at a time (nothing to write down). */
  private async rereadBooks(title: string): Promise<void> {
    const held = booksRead(this.save.data);
    if (held.length === 0) return;
    const pick = await this.choose(
      [...held.map((b) => ({ id: b.id, label: b.title })), { id: 'back', label: 'Voltar' }],
      { title },
    );
    const book = bookById(pick ?? '');
    if (book) await this.showPage(book, this.bookLines(book));
  }

  /** The iron safe: the bronze padlock, then three rings of symbols; the chamber key inside. */
  private async ironSafe(): Promise<void> {
    const t = ESCAPE_TEXT.safe;
    let state = safeState(this.save.data);
    if (state === 'open') return this.say(t.title, t.empty);
    if (state === 'locked') {
      let opened = false;
      this.save.update(
        (d) => {
          opened = unlockSafe(d);
        },
        { reason: 'safe_unlocked', priority: 'important' },
      );
      if (!opened) return this.say(t.title, [...t.locked]);
      this.drawSafe();
      await this.say(t.title, t.unlock);
      await this.say(t.title, [...t.riddle]);
      state = 'unlocked';
    }
    for (;;) {
      const choice = await this.choose(
        [
          { id: 'turn', label: t.menu.turn },
          { id: 'read', label: t.menu.read },
          ...(booksRead(this.save.data).length
            ? [
                {
                  id: 'books',
                  label: booksHeld(this.save.data).length
                    ? ESCAPE_TEXT.book.reread
                    : ESCAPE_TEXT.book.recall,
                },
              ]
            : []),
          { id: 'leave', label: t.menu.leave },
        ],
        { title: t.title },
      );
      if (choice === 'read') {
        await this.say(t.title, [...t.riddle]);
        continue;
      }
      if (choice === 'books') {
        await this.rereadBooks(t.title);
        continue;
      }
      if (choice !== 'turn') return;
      const code: string[] = [];
      for (let ring = 0; ring < 3; ring++) {
        const pick = await this.choose(
          ESCAPE.dial.map((s) => ({ id: s, label: SYMBOL_NAMES[s] })),
          { title: t.ring(ring) },
        );
        if (!pick) return;
        code.push(pick);
      }
      let result = '';
      this.save.update(
        (d) => {
          result = tryCode(d, code);
        },
        { reason: 'safe_code', priority: 'important' },
      );
      if (result !== 'solved') {
        await this.say(t.title, t.wrong);
        continue;
      }
      this.gameAudio.playEffect(DUNGEON_AUDIO.rumble.key, 0.4);
      this.drawSafe();
      await this.say(t.title, [...t.solved]);
      await this.say(DUNGEON_PATH_TEXT.keyTitle, DUNGEON_PATH_TEXT.got(keyName(ESCAPE.chamberKey)));
      return;
    }
  }

  /** The four pedestals' symbols, drawn over them; lit once the puzzle is solved. */
  private createSymbols(): void {
    const solved = this.save.data.dungeon.puzzlesSolved.includes(DUNGEON_PATH.symbolsPuzzle);
    for (const [variant, symbol] of Object.entries(DUNGEON_PATH.pedestals)) {
      const zone = this.world.interactions.find(
        (i) => i.id === 'dungeon_pedestal' && i.variant === variant,
      );
      if (!zone || zone.shape.kind !== 'rect') continue;
      const key = this.symbolTexture(symbol);
      const { x, y, width } = zone.shape;
      const image = this.add
        .image(x + width / 2, y + 4, key)
        .setTint(solved ? SYMBOL_LIT : SYMBOL_DIM)
        .setDepth(LIGHT_DEPTH + 1);
      this.symbols.set(variant, image);
    }
  }

  private async pedestal(interaction: Interaction): Promise<void> {
    const variant = interaction.variant ?? '';
    const symbol = DUNGEON_PATH.pedestals[variant as keyof typeof DUNGEON_PATH.pedestals];
    const piece = this.pieces.find((p) => p.name === `simbolo_${variant}`);
    if (!symbol || !piece) return this.puzzle(interaction, 'pedestal');
    const t = DUNGEON_PATH_TEXT;
    const title = DUNGEON_TEXT.pedestal.title;
    if (this.save.data.dungeon.puzzlesSolved.includes(piece.puzzleId)) {
      await this.say(title, [t.pedestal(t.symbols[symbol]), t.solvedBefore]);
      return;
    }
    if (this.symbolSequence.includes(piece.order)) {
      await this.say(title, [t.pedestal(t.symbols[symbol]), t.lit]);
      return;
    }
    const choice = await this.choose(
      [
        { id: 'touch', label: t.touch },
        { id: 'leave', label: t.leave },
      ],
      { title: t.pedestal(t.symbols[symbol]) },
    );
    if (choice !== 'touch') return;
    const total = (groupPuzzles(this.pieces).get(piece.puzzleId) ?? [piece]).length;
    const { sequence, step } = touchSymbol(this.symbolSequence, piece.order, total);
    this.symbolSequence = sequence;
    if (step === 'wrong') {
      this.symbols.get(variant)?.setTint(SYMBOL_LIT);
      await this.say(title, t.touched);
      for (const image of this.symbols.values()) image.setTint(SYMBOL_DIM);
      this.gameAudio.playEffect(DUNGEON_AUDIO.rumble.key, 0.2);
      await this.say(title, t.wrong);
      return;
    }
    this.symbols.get(variant)?.setTint(SYMBOL_LIT);
    if (step === 'lit') {
      await this.say(title, t.touched);
      return;
    }
    this.save.update(
      (d) => {
        if (!d.dungeon.puzzlesSolved.includes(piece.puzzleId))
          d.dungeon.puzzlesSolved.push(piece.puzzleId);
      },
      { reason: 'dungeon_puzzle', priority: 'important' },
    );
    for (const door of this.doors) {
      if (this.gates.has(door.id) && doorOpen(door, this.save.data)) {
        this.save.update((d) => markDoorOpen(d, door.id), { reason: 'dungeon_gate' });
        this.openGate(door.id);
      }
    }
    await this.say(title, [...t.solved]);
  }

  // --- the dungeon's secrets (unesp/secrets.ts) --------------------------------------------

  /** The creaky shelf, the moon plates and the disciplines' shelf: zones and drawings. */
  private createSecrets(): void {
    const zone = (
      id: string,
      name: string,
      piece: PuzzleObject,
      extraRows = 0,
      variant?: string,
    ): void => {
      this.world.interactions.push({
        id,
        kind: 'interactable',
        name,
        pages: [],
        landmark: false,
        variant,
        shape: {
          kind: 'rect',
          x: piece.x,
          y: piece.y,
          width: piece.width,
          height: piece.height + extraRows * TILE,
        },
      });
    };
    const piece = (puzzleId: string) => this.pieces.find((p) => p.puzzleId === puzzleId);
    const shelf = piece(SECRETS.shelf);
    if (shelf) zone('dungeon_creaky_shelf', SECRETS_TEXT.shelf.title, shelf);
    const disciplines = piece(SECRETS.disciplines);
    if (disciplines) {
      // The shelf is two tiles tall; its zone in the map covers only the top.
      zone('dungeon_disciplines', SECRETS_TEXT.disciplines.title, disciplines, 1);
      if (!isSecretSolved(this.save.data, SECRETS.disciplines)) {
        const x = disciplines.x + disciplines.width / 2;
        const y = disciplines.y + 2 * TILE + 6;
        const g = this.add.graphics().setDepth(this.characterDepth - 1);
        const pile: readonly { dx: number; dy: number; color: number }[] = [
          { dx: -6, dy: 1, color: 0x6b4a8a },
          { dx: 5, dy: 2, color: 0x8a6b3b },
          { dx: 0, dy: -2, color: 0x3b6b6b },
        ];
        for (const { dx, dy, color } of pile) {
          g.fillStyle(0x000000, 0.25).fillEllipse(x + dx, y + dy + 4, 12, 3);
          g.fillStyle(0xe8dfc9, 1).fillRect(x + dx - 5, y + dy - 3, 10, 6);
          g.fillStyle(color, 1).fillRect(x + dx - 5, y + dy - 4, 10, 6);
        }
        this.fallenBooks = g;
      }
    }
    const solved = isSecretSolved(this.save.data, SECRETS.plates);
    for (const plate of this.pieces.filter((p) => p.puzzleId === SECRETS.plates)) {
      const phase = moonOf(plate.order);
      if (!phase) continue;
      zone('dungeon_moon_plate', SECRETS_TEXT.plates.title, plate, 0, String(plate.order));
      const moon = this.add
        .image(plate.x + plate.width / 2, plate.y + plate.height / 2, this.moonTexture(phase))
        .setDepth(this.characterDepth - 1);
      const tile = `${Math.floor(plate.x / TILE)},${Math.floor(plate.y / TILE)}`;
      this.plates.set(plate.order, { tile, moon });
      this.setPlateDown(plate.order, solved);
    }
  }

  private moonTexture(phase: MoonPhase): string {
    const key = `unesp-moon-${phase}`;
    if (this.textures.exists(key)) return key;
    const g = this.make.graphics({}, false);
    g.fillStyle(0xffffff, 1);
    MOON_ART[phase].forEach((row, y) =>
      [...row].forEach((ch, x) => {
        if (ch === '#') g.fillRect(x, y, 1, 1);
      }),
    );
    g.generateTexture(key, 8, 8);
    g.destroy();
    return key;
  }

  /** A plate down glows green; up, its moon is a dark engraving in the bronze. */
  private setPlateDown(order: number, down: boolean): void {
    const plate = this.plates.get(order);
    if (!plate) return;
    plate.moon.setTint(down ? SYMBOL_LIT : 0x4a3418).setAlpha(down ? 1 : 0.8);
  }

  /** A plate goes down when Luís steps on it (once per step, not while he stands there). */
  private stepOnPlates(): void {
    if (!this.plates.size) return;
    const { x, y } = this.hero.feet;
    const tile = `${Math.floor(x / TILE)},${Math.floor(y / TILE)}`;
    if (tile === this.heroTile) return;
    this.heroTile = tile;
    if (this.isBusy || isSecretSolved(this.save.data, SECRETS.plates)) return;
    const order = [...this.plates].find(([, p]) => p.tile === tile)?.[0];
    if (order === undefined || this.plateSequence.includes(order)) return;
    const { sequence, step } = touchSymbol(this.plateSequence, order, this.plates.size);
    this.plateSequence = sequence;
    this.setPlateDown(order, true);
    this.gameAudio.playEffect(DUNGEON_AUDIO.rumble.key, 0.15);
    if (step === 'lit') return;
    this.run(async () => {
      const t = SECRETS_TEXT.plates;
      if (step === 'wrong') {
        for (const o of this.plates.keys()) this.setPlateDown(o, false);
        await this.say(t.title, t.wrong);
        if (this.plateMistakes++ === 0) await this.say('BMO', t.hint);
        return;
      }
      await this.say(t.title, [...t.solved]);
      await this.solveSecret(SECRETS.plates);
    });
  }

  private async moonPlate(order: number): Promise<void> {
    const phase = moonOf(order);
    if (!phase) return;
    const t = SECRETS_TEXT.plates;
    if (isSecretSolved(this.save.data, SECRETS.plates)) {
      if (!(await this.secretReward(SECRETS.plates))) await this.say(t.title, t.done);
      return;
    }
    const lines = [t.plate(phase)];
    if (this.plateSequence.includes(order)) lines.push(t.down);
    await this.say(t.title, lines);
  }

  /** Saves the secret and hands over its recipe page. */
  private async solveSecret(id: SecretId): Promise<void> {
    this.save.update((d) => void solveSecret(d, id), {
      reason: 'dungeon_puzzle',
      priority: 'important',
    });
    this.gameAudio.playEffect(DUNGEON_AUDIO.rumble.key, 0.4);
    await this.secretReward(id);
  }

  /** The secret's page, if not taken yet (closed the game right after solving: still there). */
  private async secretReward(id: SecretId): Promise<boolean> {
    const page = secretPage(id);
    const recipe = page && pageById(page.pageId)?.recipeId;
    if (!page || !recipe || this.save.data.restaurant.recipes[recipe]?.pageRecovered) return false;
    this.gameAudio.playEffect(DUNGEON_AUDIO.page.key, 0.5);
    return this.collectRecipePage(page.pageId, page.line);
  }

  private async creakyShelf(): Promise<void> {
    const t = SECRETS_TEXT.shelf;
    if (isSecretSolved(this.save.data, SECRETS.shelf)) {
      if (!(await this.secretReward(SECRETS.shelf))) await this.say(t.title, t.done);
      return;
    }
    await this.say(t.title, [...t.text]);
    for (;;) {
      const choice = await this.choose(
        [
          { id: 'pull', label: t.pull },
          { id: 'leave', label: t.leave },
        ],
        { title: t.title },
      );
      if (choice !== 'pull') return;
      const id = await this.choose(
        SHELF_BOOKS.map((b) => ({ id: b.id, label: b.label })),
        { title: t.which },
      );
      if (!id) continue;
      if (pullBook(id) === 'lever') {
        await this.say(t.title, [...t.lever]);
        await this.solveSecret(SECRETS.shelf);
        return;
      }
      const book = SHELF_BOOKS.find((b) => b.id === id);
      if (book?.pulled) await this.say(t.title, book.pulled);
    }
  }

  private async disciplinesShelf(): Promise<void> {
    const t = SECRETS_TEXT.disciplines;
    if (isSecretSolved(this.save.data, SECRETS.disciplines)) {
      if (!(await this.secretReward(SECRETS.disciplines))) await this.say(t.title, t.done);
      return;
    }
    await this.say(t.title, [...t.text]);
    const choice = await this.choose(
      [
        { id: 'arrange', label: t.arrange },
        { id: 'leave', label: t.leave },
      ],
      { title: t.title },
    );
    if (choice !== 'arrange') return;
    const shelves = Object.entries(DISCIPLINES).map(([id, label]) => ({ id, label }));
    const chosen: string[] = [];
    for (const book of FALLEN_BOOKS) {
      const shelf = await this.choose(shelves, { title: t.where(book.title) });
      if (!shelf) return;
      chosen.push(shelf);
    }
    if (!shelvesRight(chosen)) {
      this.gameAudio.playEffect(DUNGEON_AUDIO.rumble.key, 0.2);
      await this.say(t.title, t.wrong);
      return;
    }
    this.fallenBooks?.destroy();
    this.fallenBooks = null;
    await this.say(t.title, [...t.solved]);
    await this.solveSecret(SECRETS.disciplines);
  }

  /** The treasure's chest: opened once the Lich is gone (the gate only opens then). */
  private async chest(): Promise<void> {
    if (!isLichDefeated(this.save.data)) return this.describe('chest');
    const t = SECRETS_TEXT.chest;
    if (isSecretSolved(this.save.data, SECRETS.chest)) {
      if (!(await this.secretReward(SECRETS.chest))) await this.say(t.title, t.empty);
      return;
    }
    await this.say(t.title, t.open);
    await this.solveSecret(SECRETS.chest);
  }

  // --- O Significado Perdido (unesp/meaning.ts) ---------------------------------------------

  /** The rune circle, the seal and the book, drawn as saved. */
  private createMeaning(): void {
    const pedestal = this.world.interactions.find((i) => i.id === MEANING.interactions.pedestal);
    const door = this.doors.find((d) => d.id === MEANING.doorId);
    this.meaningRoom = null;
    if (!pedestal || pedestal.shape.kind !== 'rect' || !door) return;
    const p = pedestal.shape;
    this.meaningRoom = new MeaningRoom(
      this,
      {
        circle: { x: door.x + door.width / 2, y: door.y + door.height + 2 * TILE },
        seal: { x: door.x, y: door.y, width: door.width, height: door.height },
        book: { x: p.x + p.width / 2, y: p.y - 9 },
        floorDepth: this.characterDepth - 1,
        sealDepth: GATE_DEPTH,
        glowDepth: LIGHT_DEPTH + 1,
        light: { key: UNESP_LIGHT.key, size: UNESP_LIGHT.size },
      },
      this.settings.data.reducedMotion,
    );
    this.meaningRoom.create(runesLit(this.save.data), isMeaningSolved(this.save.data));
  }

  /** The pedestal: the inscription, the interpretations, the texts, the hint, the last page. */
  private async meaningPedestal(): Promise<void> {
    const t = MEANING_TEXT.pedestal;
    let first = false;
    this.save.update(
      (d) => {
        first = markSeen(d);
      },
      { reason: 'meaning_seen' },
    );
    if (first) {
      await this.say(t.title, [...t.look]);
      await this.bmoSay(t.bmoFirst);
      const stage = currentStage(this.save.data);
      if (stage) await this.say(t.title, t.where[stage.id]);
    }
    for (;;) {
      if (isMeaningSolved(this.save.data)) {
        const choice = await this.choose(
          [
            { id: 'page', label: t.menu.lastPage },
            { id: 'reread', label: t.menu.reread },
            { id: 'leave', label: t.menu.leave },
          ],
          { title: t.title },
        );
        if (choice === 'page') await this.meaningLastPage();
        else if (choice === 'reread') await this.meaningReread();
        else return;
        continue;
      }
      const stage = currentStage(this.save.data);
      if (!stage) return;
      const choice = await this.choose(
        [
          { id: 'inscription', label: t.menu.inscription },
          { id: 'answer', label: t.menu.answer },
          { id: 'reread', label: t.menu.reread },
          ...(hintOffered(this.meaningMistakes[stage.id] ?? 0)
            ? [{ id: 'hint', label: t.menu.hint }]
            : []),
          { id: 'leave', label: t.menu.leave },
        ],
        { title: t.title },
      );
      if (choice === 'inscription') await this.meaningInscription(stage);
      else if (choice === 'answer') {
        if (stage.id === 'objetos' && !linksSaved(this.save.data))
          await this.say(t.title, [...t.linksFirst, t.where.objetos]);
        else await this.meaningAnswer(stage);
      } else if (choice === 'reread') await this.meaningReread();
      else if (choice === 'hint') await this.say(MEANING_TEXT.hintTitle, [...stage.hint]);
      else return;
    }
  }

  /** The current inscription (stage 3's question is BMO's, once the objects are linked). */
  private async meaningInscription(stage: MeaningStage): Promise<void> {
    const t = MEANING_TEXT.pedestal;
    if (stage.id === 'objetos') {
      if (!linksSaved(this.save.data)) return this.say(t.title, [...t.linksFirst, t.where.objetos]);
      return this.bmoSay(stage.question);
    }
    const n = stageIndex(stage.id) + 1;
    await this.say(MEANING_TEXT.question.stage(n, stage.title), [
      ...stage.question,
      t.where[stage.id],
    ]);
  }

  /** The four interpretations; BMO answers; the right one lights a rune (the third, the seal). */
  private async meaningAnswer(stage: MeaningStage): Promise<void> {
    const view = this.questionView;
    if (!view) return;
    view.open(stage);
    let pick: AlternativeId | null = null;
    try {
      for (;;) {
        const r = view.press(await this.waitForButton(['up', 'down', 'a', 'b', 'start']));
        if (r.kind === 'cancel') break;
        if (r.kind === 'pick') {
          pick = r.id;
          break;
        }
      }
    } finally {
      view.close();
    }
    if (!pick) return;
    const chosen = pick;
    let result: AnswerResult = { outcome: 'locked', reaction: [], completed: false };
    this.save.update(
      (d) => {
        result = answerStage(d, stage.id, chosen);
      },
      { reason: 'meaning_answer', priority: 'important' },
    );
    if (result.outcome === 'wrong') {
      const mistakes = (this.meaningMistakes[stage.id] ?? 0) + 1;
      this.meaningMistakes[stage.id] = mistakes;
      this.gameAudio.playEffect(DUNGEON_AUDIO.rumble.key, 0.1);
      await this.bmoSay(result.reaction);
      if (mistakes === MEANING.hintAfter) await this.bmoSay([MEANING_TEXT.hintReady]);
      return;
    }
    if (result.outcome !== 'right') return;
    await this.bmoSay(result.reaction);
    const d = this.save.data;
    this.gameAudio.playEffect(DUNGEON_AUDIO.page.key, 0.5);
    this.meaningRoom?.lightRune(stageIndex(stage.id));
    this.meaningRoom?.drawBook(runesLit(d).filter(Boolean).length, isMeaningSolved(d));
    await this.say(MEANING_TEXT.pedestal.title, [...stage.effect]);
    if (result.completed) return this.meaningResolution();
    const next = currentStage(d);
    if (next) await this.say(MEANING_TEXT.pedestal.title, MEANING_TEXT.pedestal.where[next.id]);
  }

  /** The three runes join into a little network, and the seal slides away. */
  private async meaningResolution(): Promise<void> {
    const t = MEANING_TEXT;
    await this.meaningRoom?.connect();
    await this.say(t.seal.title, t.resolution[0]);
    await this.meaningRoom?.openSeal();
    if (this.gates.has(MEANING.doorId)) this.openGate(MEANING.doorId);
    await this.say(t.seal.title, t.resolution[1]);
    await this.bmoSay(t.afterSolved);
  }

  /** The book's last page: the old librarian's record (kept in BMO → Itens the first time). */
  private async meaningLastPage(): Promise<void> {
    const t = MEANING_TEXT.lastPage;
    let first = false;
    this.save.update(
      (d) => {
        first = readLastPage(d);
      },
      { reason: 'meaning_last_page', priority: 'important' },
    );
    this.gameAudio.playEffect(DUNGEON_AUDIO.page.key, 0.4);
    await this.say(t.title, [...t.text]);
    if (!first) return;
    await this.bmoSay(t.bmo);
    await this.say('', t.got);
  }

  /** Every text reached so far, to read again (nothing to memorise). */
  private async meaningReread(): Promise<void> {
    const t = MEANING_TEXT.reread;
    for (;;) {
      const stages = readableStages(this.save.data);
      const pick = await this.choose(
        [
          ...stages.map((s) => ({
            id: s.id,
            label: s.id === 'objetos' ? t.objects : t.stage(s.title),
          })),
          { id: 'back', label: t.back },
        ],
        { title: t.title },
      );
      const stage = stageById(pick ?? '');
      if (!stage) return;
      if (stage.id === 'objetos') await this.meaningReadObjects();
      else await this.meaningReadBooks(stage, t.title);
    }
  }

  /** The three books of a stage, one at a time. */
  private async meaningReadBooks(stage: MeaningStage, title: string): Promise<void> {
    let cursor = 0;
    for (;;) {
      const pick = await this.choose(
        [
          ...stage.evidence.map((e) => ({ id: e.id, label: e.title })),
          { id: 'back', label: MEANING_TEXT.shelf.back },
        ],
        { title, cursor },
      );
      const book = stage.evidence.find((e) => e.id === pick);
      if (!book) return;
      cursor = stage.evidence.indexOf(book);
      this.gameAudio.playEffect(DUNGEON_AUDIO.page.key, 0.25);
      await this.say(book.title, book.text);
    }
  }

  /** The objects (with their physical description) and the loose records. */
  private async meaningReadObjects(): Promise<void> {
    let cursor = 0;
    const items = [
      ...MEANING_OBJECTS.map((o) => ({ id: o.id, label: o.name })),
      ...MEANING_RECORDS.map((r) => ({ id: r.id, label: r.label })),
    ];
    for (;;) {
      const pick = await this.choose([...items, { id: 'back', label: MEANING_TEXT.shelf.back }], {
        title: MEANING_TEXT.reread.objects,
        cursor,
      });
      const object = objectById(pick ?? '');
      const record = recordById(pick ?? '');
      if (!object && !record) return;
      cursor = items.findIndex((i) => i.id === pick);
      if (object) await this.say(object.name, object.physical);
      else if (record) await this.say(record.label, record.text);
    }
  }

  /** A shelf of thin books (casa on the left, promessa on the right): readable at any time. */
  private async meaningShelf(variant: string): Promise<void> {
    const stage = stageById(variant);
    const t = MEANING_TEXT.shelf;
    if (!stage) return this.say(t.title, DUNGEON_TEXT.inscription.text);
    await this.say(t.title, t.text[variant] ?? '');
    await this.meaningReadBooks(stage, t.title);
  }

  /** An object on its plinth: early, only its description; in stage 3, the links screen. */
  private async meaningObject(variant: string): Promise<void> {
    const object = objectById(variant);
    if (!object) return;
    const t = MEANING_TEXT.objects;
    const d = this.save.data;
    if (linksSaved(d)) {
      const record = recordOf(object.id);
      await this.say(object.name, [object.physical, ...(record ? [record.text] : [])]);
      if (!isMeaningSolved(d)) await this.bmoSay([t.question]);
      return;
    }
    if (currentStage(d)?.id !== 'objetos') {
      await this.say(object.name, [object.physical, t.early]);
      return;
    }
    await this.meaningLinksScreen();
  }

  /** The loose records on the floor. */
  private async meaningRecords(): Promise<void> {
    const t = MEANING_TEXT.objects;
    const d = this.save.data;
    if (linksSaved(d)) return this.meaningReadObjects();
    if (currentStage(d)?.id !== 'objetos') return this.say(t.records, t.recordsEarly);
    await this.meaningLinksScreen();
  }

  /** Stage 3: link each object to its record; then BMO asks the question. */
  private async meaningLinksScreen(): Promise<void> {
    const view = this.linksView;
    const stage = stageById('objetos');
    if (!view || !stage) return;
    const t = MEANING_TEXT;
    if (!this.meaningObjectsSeen) {
      this.meaningObjectsSeen = true;
      await this.bmoSay(t.objects.intro);
      // Once, if Luís restored the Enchiridion's drawing (unesp/enchiridion.ts).
      if (drawingEchoDue(this.save.data)) {
        this.save.update((d) => void markDrawingEcho(d), { reason: 'drawing_echo' });
        await this.bmoSay([ENCHIRIDION_TEXT.echo]);
      }
    }
    view.open(this.meaningLinks);
    let done = false;
    try {
      for (;;) {
        const r = view.press(
          await this.waitForButton(['up', 'down', 'left', 'right', 'a', 'b', 'start']),
        );
        if (r.kind === 'close') return;
        if (r.kind === 'taken') {
          await this.bmoSay([t.links.taken]);
          continue;
        }
        if (r.kind !== 'link') continue;
        const { links, outcome } = linkObject(this.meaningLinks, r.object, r.record);
        if (outcome !== 'linked') {
          this.gameAudio.playEffect(DUNGEON_AUDIO.rumble.key, 0.08);
          await this.bmoSay(
            outcome === 'taken' ? [t.links.taken] : (recordById(r.record)?.mismatch ?? []),
          );
          view.setLinks(this.meaningLinks);
          continue;
        }
        this.meaningLinks = links;
        view.setLinks(links);
        this.gameAudio.playEffect(DUNGEON_AUDIO.page.key, 0.35);
        if (!linksComplete(links)) continue;
        this.save.update((d) => void saveLinks(d, links), {
          reason: 'meaning_links',
          priority: 'important',
        });
        await this.say(t.links.title, [...t.links.done]);
        done = true;
        break;
      }
    } finally {
      view.close();
    }
    if (!done) return;
    await this.bmoSay(stage.question);
    await this.meaningAnswer(stage);
  }

  private openGate(id: string): void {
    for (const part of this.gates.get(id) ?? []) part.destroy();
    this.gates.delete(id);
    const door = this.doors.find((d) => d.id === id);
    if (door) doorTiles(door, TILE).forEach((t) => this.blockedTiles.delete(t));
    this.gameAudio.playEffect(DUNGEON_AUDIO.rumble.key, 0.5);
  }

  /** Hands the piece to a registered puzzle module; without one, the object only describes itself. */
  private async puzzle(
    interaction: Interaction,
    fallback: 'pedestal' | 'bookSlots',
  ): Promise<void> {
    const name = PIECE_FOR[interaction.id]?.(interaction.variant ?? '');
    const piece = this.pieces.find((p) => p.name === name);
    const handler = piece?.enabled ? puzzleHandler(piece.kind) : undefined;
    if (!piece || !handler) return this.describe(fallback);
    const pieces = groupPuzzles(this.pieces).get(piece.puzzleId) ?? [piece];
    const result = await handler({ piece, pieces, save: this.save.data });
    if (result !== 'solved') return;
    this.save.update((d) => {
      if (!d.dungeon.puzzlesSolved.includes(piece.puzzleId))
        d.dungeon.puzzlesSolved.push(piece.puzzleId);
    });
    for (const door of this.doors) {
      if (this.gates.has(door.id) && doorOpen(door, this.save.data)) this.openGate(door.id);
    }
  }
}

function keyText(itemId: string): { name: string; found: string } | undefined {
  return (DUNGEON_PATH_TEXT.keys as Readonly<Record<string, { name: string; found: string }>>)[
    itemId
  ];
}

function keyName(itemId: string): string {
  return keyText(itemId)?.name ?? DUNGEON_PATH_TEXT.keyTitle;
}
