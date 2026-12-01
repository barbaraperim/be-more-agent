import Phaser from 'phaser';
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
import { keyFor, markDoorOpen, touchSymbol } from '../unesp/dungeon';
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
import type { AmbientLoop } from '../worldmap/audio';
import { sceneInUse } from '../core/sceneStatus';
import { LICH_SCENE, LICH_TEXT } from '../lich/content';
import { isLichDefeated, type LichInput, type LichOutcome } from '../lich/encounter';
import { HomeScene, TILE } from './HomeScene';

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

  private readonly handlers: Record<string, (i: Interaction) => Promise<void>> = {
    dungeon_stairs: () => this.stairs(),
    dungeon_gate: (i) => this.gate(i.variant ?? ''),
    dungeon_inscription: (i) => this.inscription(i.variant ?? ''),
    dungeon_giant_book: (i) => this.clue(`giantBook_${i.variant ?? ''}`, 'giantBook'),
    dungeon_statue: () => this.describe('statue'),
    dungeon_manuscripts: () => this.clue('manuscripts', 'manuscripts'),
    dungeon_pickup: (i) => this.pickUp(i.variant ?? ''),
    dungeon_cookbook: () => this.describe('cookbook'),
    dungeon_banner: () => this.describe('banner'),
    dungeon_throne: () => this.throne(),
    dungeon_chest: () => this.describe('chest'),
    dungeon_portal: () => this.describe('portal'),
    dungeon_pedestal: (i) => this.pedestal(i),
    dungeon_book_slots: (i) => this.puzzle(i, 'bookSlots'),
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
    this.pickups = new Map();
    this.symbols = new Map();
    this.symbolSequence = [];
    this.createLighting();
    this.createGates();
    this.createAmbient();
    this.createPickups();
    this.createSymbols();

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

  /** Bars over every closed gate; their tiles block the hero until the requirement is met. */
  private createGates(): void {
    for (const door of this.doors) {
      if (doorOpen(door, this.save.data)) continue;
      const bars: Phaser.GameObjects.Image[] = [];
      for (const tile of doorTiles(door, TILE)) {
        const [tx, ty] = tile.split(',').map(Number) as [number, number];
        this.blockedTiles.add(tile);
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

  private describe(key: Exclude<keyof typeof DUNGEON_TEXT, 'stairs'>): Promise<void> {
    const entry = DUNGEON_TEXT[key];
    return this.say(entry.title, entry.text);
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
      });
    } finally {
      this.gameAudio.attach(this);
      this.ambient.forEach((a) => a.resume());
    }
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
      this.save.update((d) => markDoorOpen(d, door.id), { reason: 'dungeon_gate' });
      if (this.gates.has(door.id)) {
        this.openGate(door.id);
        if (key) await this.say(DUNGEON_TEXT.gate.title, DUNGEON_PATH_TEXT.gateOpens(keyName(key)));
      }
      return;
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
    await this.say(DUNGEON_TEXT.inscription.title, [...lines]);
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

  /** The four pedestals' symbols, drawn over them; lit once the puzzle is solved. */
  private createSymbols(): void {
    const solved = this.save.data.dungeon.puzzlesSolved.includes(DUNGEON_PATH.symbolsPuzzle);
    for (const [variant, symbol] of Object.entries(DUNGEON_PATH.pedestals)) {
      const zone = this.world.interactions.find(
        (i) => i.id === 'dungeon_pedestal' && i.variant === variant,
      );
      if (!zone || zone.shape.kind !== 'rect') continue;
      const key = `dungeon-symbol-${symbol}`;
      if (!this.textures.exists(key)) {
        const g = this.make.graphics({}, false);
        g.fillStyle(0xffffff, 1);
        SYMBOL_ART[symbol].forEach((row, y) =>
          [...row].forEach((ch, x) => {
            if (ch === '#') g.fillRect(x, y, 1, 1);
          }),
        );
        g.generateTexture(key, 8, 8);
        g.destroy();
      }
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
