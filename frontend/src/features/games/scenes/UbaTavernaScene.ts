import Phaser from 'phaser';
import { KISS_LESTAT } from '../affection/content';
import type { Seat } from '../apartment/model';
import { parseNpcSpots, type NpcSpot } from '../babi/model';
import {
  createCharacterAnimations,
  preloadCharacters,
  unloadCharacters,
} from '../characters/assets';
import type { NpcPlacement } from '../characters/npcs';
import { Npc } from '../entities/Npc';
import { Patron } from '../entities/Patron';
import { Resident } from '../entities/Resident';
import type { Companionable } from '../entities/Companionable';
import { shapeBounds, shapeCenter, type Interaction, type Point } from '../overworld/world';
import {
  ANNIE,
  LESTAT,
  BABI_AT_TAVERN,
  BABI_GREETING,
  BABI_LINES,
  BABI_NAME,
  BABI_TALK,
  BARTENDER_GREETING,
  BARTENDER_NAME,
  BEER_WITH_BABI,
  BARTENDER_TALK,
  CHATTER,
  FIREFLIES,
  LED_COLORS,
  LIGHT_KINDS,
  NIGHT,
  ORDERS,
  PATRON_LINES,
  PATRON_NAMES,
  POOL,
  POSTERS,
  SEATING,
  OWNER_SONGS,
  SONGS,
  type OwnerSong,
  SPEAKER,
  UBA_AUDIO,
  UBA_LAYERS,
  UBA_LIGHT,
  UBA_LOCATION_ID,
  UBA_MAP,
  UBA_MAP_ID,
  UBA_NAME,
  UBA_PATRON_IDS,
  UBA_SHEETS,
  VOLUMES,
  memoryForHook,
  orderById,
  lestatIsHere,
  outfitReaction,
  ubaFxFrame,
  type OrderDefinition,
  type Song,
  type UbaFxFrame,
  type UbaMemoryHook,
  type VolumeId,
} from '../uba/content';
import { activityById } from '../companions/activities';
import { GO_FOR_A_WALK, SIXTY_SEVEN } from '../cartography/stories';
import { completeEvent, isEventDone } from '../state/actions';
import { FRIEND_EVENTS } from '../cartography/content';
import { hearVenue } from '../rhythm/progress';
import { ubaMinigame } from '../uba/minigames';
import { FUNK_QUEST, funkQuestStatus } from '../uba/funk';
import { IMPOSTOR_TEXT } from '../impostor/dialogues';
import { parseGuests } from '../impostor/guests';
import { IMPOSTOR_SCENE, type ImpostorInput, type ImpostorOutcome } from '../impostor/launch';
import { IMPOSTOR_EVENTS, impostorChapterActive, impostorOpen } from '../impostor/quest';
import { endingStage } from '../ending/ending';
import {
  babiPresent,
  cycleLine,
  parseLights,
  parsePatrons,
  parseRoofZones,
  parseRoutes,
  pickBabiSpot,
  roofAlpha,
  tableSeats,
  underRoof,
  type Rect,
} from '../uba/model';
import { LocalAudio, probeAudio } from '../apartment/media';
import type { AmbientLoop } from '../worldmap/audio';
import type { Actor, BabiActivityHandler } from './ExplorationScene';
import { INVITATION, THEATRE_SCENE, type Beat } from '../theatre/content';
import { hasSeenShow, hasTicket } from '../theatre/model';
import {
  DISCOVERIES,
  RECORD_LISTENERS,
  RECORD_SHOW,
  SPOTS,
  UBA_MEAL,
} from '../discoveries/content';
import { canServeTable, serveTable } from '../discoveries/meals';
import { preparedMeals } from '../cooking/service';
import { itemName } from '../peru/recipes';
import { pickAt } from '../discoveries/model';
import { HomeScene, TILE } from './HomeScene';

/** O Impostor do UBA's table (Tiled `uba_seating` variant) and its fifth chair. */
const IMPOSTOR_TABLE = {
  id: 'mesa_filosofia',
  babiSpot: 'impostor_table',
  /** South side of the table, beside Babi's chair (tile 13,11). */
  vampireFan: { x: 216, y: 190 },
} as const;

/** Night tint above the map and roof, then the glows, then LEDs and fireflies. All of
 * them stay under the interaction prompt and the UI. */
const NIGHT_DEPTH = 100;
const LIGHT_DEPTH = 110;
const GLOW_DEPTH = 120;
const LED_ANIM = 'uba-led';

interface PlacedLight {
  image: Phaser.GameObjects.Image;
  alpha: number;
  indoor: boolean;
}

/**
 * UBA Taverna (`uba_taverna`), the university tavern of location `bar_uba`. One scene with
 * the covered veranda, the service counters, the pool table, the east social area and the
 * open courtyard. Every `Interactive` object has a handler below, keyed by `interactionId`
 * (several zones share an id and differ by `variant`, e.g. the tables and posters).
 *
 * Static night: a dark tint over everything with baked additive glows (no dynamic lights).
 * The roof fades out while Luís is under it. Patrons and tavern assets are loaded on entry
 * and freed on exit.
 */
export class UbaTavernaScene extends HomeScene {
  private patrons: Patron[] = [];
  private annie: Npc | null = null;
  /** Always there; he only talks to a vampire Luís (uba/content.ts LESTAT, `lestatIsHere`). */
  private lestat: Npc | null = null;
  private lestatTalks = 0;
  private lestatKisses = 0;
  /** The students' table conversation was joined this visit (expression/content.ts uba_mesa). */
  private tableDebated = false;
  private roofZones: Rect[] = [];
  private roof?: Phaser.GameObjects.Components.Alpha;
  private roofShown = 1;
  private glows: PlacedLight[] = [];
  private led?: Phaser.GameObjects.Sprite;
  private ambient: AmbientLoop[] = [];
  private music: AmbientLoop | null = null;
  /** The owner's songs (OWNER_SONGS) play through this, not through Phaser. */
  private readonly ownerAudio = new LocalAudio();
  /** OWNER_SONGS whose files exist here. */
  private ownerSongs: OwnerSong[] = [];
  private song: Song | OwnerSong | null = null;
  private volume: VolumeId = 'mid';
  private stopNotes?: () => void;
  private stoppers: (() => void)[] = [];
  private carrying: OrderDefinition | null = null;
  private readonly reacted = new Set<Patron>();
  /** Outfit lines already said this visit: two patrons never repeat the same one. */
  private readonly saidReactions = new Set<string>();
  private greetedByBartender = false;
  private babiTalks = 0;
  /** "Quão bêbado você está?" comes once per visit (bible §9.1). */
  private askedSixtySeven = false;
  private bartenderTalks = 0;
  private lineIndex = 0;

  private readonly handlers: Record<string, (i: Interaction) => Promise<void>> = {
    uba_counter: () => this.counter(),
    uba_pool_table: () => this.poolTable(),
    uba_speaker: () => this.speaker(),
    uba_seating: (i) =>
      i.variant === IMPOSTOR_TABLE.id && impostorOpen(this.save.data)
        ? this.impostorTable()
        : this.sitAt(i.variant ?? ''),
    uba_posters: (i) => this.poster(i),
    uba_outdoor_trees: (i) => this.say(i.name, i.pages),
  };

  constructor() {
    super({
      key: UBA_MAP_ID,
      map: UBA_MAP,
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
    preloadCharacters(this, UBA_PATRON_IDS);
    if (!this.textures.exists(UBA_SHEETS.fx.key)) {
      this.load.spritesheet(UBA_SHEETS.fx.key, UBA_SHEETS.fx.url, {
        frameWidth: UBA_SHEETS.fx.frameWidth,
        frameHeight: UBA_SHEETS.fx.frameHeight,
      });
    }
    if (!this.textures.exists(UBA_LIGHT.key)) this.load.image(UBA_LIGHT.key, UBA_LIGHT.url);
    for (const sound of [...Object.values(UBA_AUDIO), ...SONGS]) {
      if (!this.cache.audio.exists(sound.key)) this.load.audio(sound.key, sound.url);
    }
  }

  protected override createContent(): void {
    this.setupHome();
    this.resetState();
    createCharacterAnimations(this, UBA_PATRON_IDS);
    this.roof = this.tiled.layers.get(UBA_LAYERS.roof);
    this.roofZones = parseRoofZones(this.tiled.objects(UBA_LAYERS.roofZones));
    this.roofShown = underRoof(this.roofZones, this.hero.feet) ? 0 : 1;
    this.roof?.setAlpha(this.roofShown);

    this.createNight();
    this.createPatrons();
    this.seatImpostorPlayers();
    this.createAnnie();
    this.createLestat();
    this.actors = this.interactiveActors();
    this.createSpeaker();
    this.createFireflies();
    this.createAmbience();
    this.startMusic(SONGS[0] ?? null);
    // The owner's funk and forró: offered only when their files exist here.
    void Promise.all(OWNER_SONGS.map(async (s) => ((await probeAudio(s.url)) ? s : null))).then(
      (found) => {
        this.ownerSongs = found.filter((s): s is OwnerSong => s !== null);
      },
    );

    this.showBanner(UBA_NAME, 'A taverna universitária', true);
    this.discoverLocation(UBA_LOCATION_ID);
    // Dev: `?map=uba_taverna&impostor=1&seed=42&role=impostor` opens the table straight away.
    if (import.meta.env.DEV && this.launch.impostor) {
      this.time.delayedCall(600, () => void this.impostorTable(true));
    }
  }

  private resetState(): void {
    this.patrons = [];
    this.annie = null;
    this.lestat = null;
    this.lestatTalks = 0;
    this.tableDebated = false;
    this.glows = [];
    this.ambient = [];
    this.music = null;
    this.song = null;
    this.volume = 'mid';
    this.stopNotes = undefined;
    this.stoppers = [];
    this.carrying = null;
    this.reacted.clear();
    this.saidReactions.clear();
    this.greetedByBartender = false;
    this.babiTalks = 0;
    this.askedSixtySeven = false;
    this.bartenderTalks = 0;
    this.lineIndex = 0;
  }

  protected override interactiveActors(): Actor[] {
    return [
      ...this.patrons,
      ...(this.annie ? [this.annie] : []),
      ...(this.lestat ? [this.lestat] : []),
    ];
  }

  protected override async interactWithActor(actor: Actor): Promise<void> {
    if (actor === this.annie) await this.talkToAnnie(this.annie);
    else if (actor === this.lestat) await this.talkToLestat(this.lestat);
    else if (actor instanceof Patron) await this.talkToPatron(actor);
  }

  protected override async interact(interaction: Interaction): Promise<void> {
    const handler = this.handlers[interaction.id];
    if (handler) await handler(interaction);
    else await super.interact(interaction);
  }

  protected override updateContent(delta: number): void {
    const hidden = underRoof(this.roofZones, this.hero.feet);
    const next = roofAlpha(this.roofShown, hidden, delta);
    if (next === this.roofShown) return;
    this.roofShown = next;
    this.roof?.setAlpha(next);
    // Lights under the roof dim while the roof is shown (they would glow through it).
    for (const l of this.glows) {
      if (l.indoor) l.image.setAlpha(l.alpha * (1 - 0.75 * next));
    }
    this.led?.setAlpha(1 - next);
  }

  protected override onLeave(): void {
    this.stopMusic();
    this.ambient.forEach((a) => a.stop());
    this.ambient = [];
    this.stoppers.forEach((s) => s());
    this.stoppers = [];
    this.patrons.forEach((p) => p.destroy());
    this.patrons = [];
    this.annie?.sprite.destroy();
    this.annie = null;
    this.lestat?.sprite.destroy();
    this.lestat = null;
    super.onLeave();
    this.unloadAssets();
  }

  /** Frees the tavern's textures, sounds and map once the scene is gone (Pi memory). */
  private unloadAssets(): void {
    const game = this.game;
    game.events.once(Phaser.Core.Events.POST_STEP, () => {
      if (this.scene.isActive()) return; // re-entered meanwhile: keep everything
      // Lestat's sheet is the theatre's too: keep it while the show is starting or on.
      const theatre = this.scene.get(THEATRE_SCENE)?.sys.settings.status ?? 0;
      const showOn = theatre >= Phaser.Scenes.INIT && theatre <= Phaser.Scenes.SLEEPING;
      unloadCharacters(
        this,
        showOn ? UBA_PATRON_IDS.filter((id) => id !== 'uba_lestat') : UBA_PATRON_IDS,
      );
      game.anims.remove(LED_ANIM);
      for (const key of [UBA_SHEETS.fx.key, UBA_LIGHT.key, ...UBA_MAP.tilesets.map((t) => t.key)]) {
        if (game.textures.exists(key)) game.textures.remove(key);
      }
      for (const { key } of [...Object.values(UBA_AUDIO), ...SONGS]) {
        game.sound.removeByKey(key);
        game.cache.audio.remove(key);
      }
      game.cache.tilemap.remove(UBA_MAP.key);
    });
  }

  // --- setup -----------------------------------------------------------------------------

  private createNight(): void {
    const { widthInPixels: w, heightInPixels: h } = this.tiled.map;
    this.add.rectangle(0, 0, w, h, NIGHT.color, NIGHT.alpha).setOrigin(0).setDepth(NIGHT_DEPTH);
    for (const light of parseLights(this.tiled.objects(UBA_LAYERS.lighting))) {
      const style = LIGHT_KINDS[light.kind];
      const alpha = style.indoor ? style.alpha * (1 - 0.75 * this.roofShown) : style.alpha;
      const image = this.add
        .image(light.x, light.y, UBA_LIGHT.key)
        .setScale((style.radius * 2) / UBA_LIGHT.size)
        .setTint(style.color)
        .setAlpha(alpha)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(LIGHT_DEPTH);
      this.glows.push({ image, alpha: style.alpha, indoor: style.indoor });
    }
  }

  /** Annie, standing on the patio by the yellow table. */
  private createAnnie(): void {
    const tile = this.nav.nearestWalkable({ tx: ANNIE.tile.x, ty: ANNIE.tile.y });
    const feet = tile ? this.nav.feetOf(tile) : this.tileFeet(ANNIE.tile.x, ANNIE.tile.y);
    this.annie = new Npc(this, {
      characterId: 'annie',
      x: feet.x,
      y: feet.y,
      facing: ANNIE.facing,
      behavior: 'idle',
      wanderRadius: 0,
    });
    this.annie.sprite.depthBase = this.characterDepth;
    this.physics.add.collider(this.hero, this.annie.sprite);
  }

  /** Lestat, on the right side of the social area, always. */
  private createLestat(): void {
    const tile = this.nav.nearestWalkable({ tx: LESTAT.tile.x, ty: LESTAT.tile.y });
    const feet = tile ? this.nav.feetOf(tile) : this.tileFeet(LESTAT.tile.x, LESTAT.tile.y);
    this.lestat = new Npc(this, {
      characterId: 'uba_lestat',
      x: feet.x,
      y: feet.y,
      facing: LESTAT.facing,
      behavior: 'idle',
      wanderRadius: 0,
    });
    this.lestat.sprite.depthBase = this.characterDepth;
    this.physics.add.collider(this.hero, this.lestat.sprite);
  }

  private createPatrons(): void {
    const routes = parseRoutes(this.tiled.objects(UBA_LAYERS.routes));
    for (const placement of parsePatrons(this.tiled.objects(UBA_LAYERS.npcs))) {
      const patron = new Patron(this, placement, this.nav, routes.get(placement.route) ?? []);
      patron.sprite.depthBase = this.characterDepth;
      if (placement.pose === 'stand' && placement.role !== 'bartender') {
        this.physics.add.collider(this.hero, patron.sprite);
      }
      this.patrons.push(patron);
      if (placement.role === 'sleepy') {
        this.stoppers.push(
          this.fx.zzz(() => ({ x: patron.sprite.x + 4, y: patron.sprite.y - 18 }), 1600),
        );
      }
      if (placement.role === 'artist') {
        this.ubaIcon(
          'sketchbook',
          patron.sprite.x + 12,
          patron.sprite.y - 4,
          this.characterDepth + 1,
        );
      }
    }
    // Overheard bits of conversation (and a laugh or a clink now and then).
    const chatter = this.time.addEvent({
      delay: 4200,
      loop: true,
      callback: () => this.chatter(),
    });
    this.stoppers.push(() => chatter.remove());
  }

  protected override babiSpots(): readonly NpcSpot[] {
    return parseNpcSpots(this.tiled.objects(UBA_LAYERS.npcSpots)).filter(
      (s) => s.characterId === 'babi',
    );
  }

  /** Her routine brings her here (CompanionManager); `at`: she stays after a walk together. */
  protected override createIndependentBabi(at: Point | null): Companionable | null {
    // Chapter V: she is at the game table, waiting for Luís to make five.
    if (!at && impostorChapterActive(this.save.data)) return this.babiAtImpostorTable();
    if (!at && !babiPresent(BABI_AT_TAVERN.presence, Math.random())) return null;
    const spots = parseNpcSpots(this.tiled.objects(UBA_LAYERS.npcSpots));
    const start = pickBabiSpot(spots, BABI_AT_TAVERN.spot, Math.random());
    if (!start) return null;
    const placement: NpcPlacement = {
      characterId: 'babi',
      x: at?.x ?? start.x,
      y: at?.y ?? start.y,
      facing: start.facing,
      behavior: 'resident',
      wanderRadius: 0,
    };
    const own = spots.filter((s) => s.characterId === 'babi');
    const babi = new Resident(this, placement, this.nav, own, [45000, 90000]);
    babi.sprite.depthBase = this.characterDepth;
    if (!at) babi.goTo(start);
    return babi;
  }

  private babiAtImpostorTable(): Companionable | null {
    const seat = tableSeats(this.seats, IMPOSTOR_TABLE.id).babi;
    if (!seat) return null;
    const spot: NpcSpot = {
      id: IMPOSTOR_TABLE.babiSpot,
      characterId: 'babi',
      x: seat.x,
      y: seat.y,
      facing: seat.facing,
      pose: 'sit',
      near: 'uba_seating',
    };
    const placement: NpcPlacement = {
      characterId: 'babi',
      x: seat.x,
      y: seat.y,
      facing: seat.facing,
      behavior: 'resident',
      wanderRadius: 0,
    };
    // Her only spot is the table: she stays there the whole chapter.
    const babi = new Resident(this, placement, this.nav, [spot], [600000, 900000]);
    babi.sprite.depthBase = this.characterDepth;
    babi.goTo(spot);
    return babi;
  }

  /** Once the game exists, the vampire fan joins the philosophy table (the fifth chair). */
  private seatImpostorPlayers(): void {
    if (!impostorOpen(this.save.data)) return;
    const fan = this.patrons.find((p) => p.role === 'vampire_fan');
    if (!fan) return;
    const { x, y } = IMPOSTOR_TABLE.vampireFan;
    fan.sprite.setPosition(x, y);
    fan.sprite.setPose('sit', 'up');
  }

  /**
   * O Impostor do UBA (docs/impostor.md): the philosophy table, now a card table. Babi has to be
   * here (she is a player); the match runs over the paused tavern and saves itself once done.
   */
  private async impostorTable(dev = false): Promise<void> {
    const d = this.save.data;
    if (!this.babi && !dev) {
      await this.say(SEATING.title, IMPOSTOR_TEXT.waiting);
      return;
    }
    const dev0 = dev ? this.launch.impostor : null;
    const vampire = lestatIsHere(this.hero.outfit);
    // Lestat may remember something Luís did elsewhere (the theatre, the Carta, the outfit).
    const entrance = vampire
      ? pickAt(
          DISCOVERIES,
          d,
          SPOTS.impostorLestat,
          { scene: this.scene.key, outfit: this.hero.outfit.id },
          this.reactions,
          this.time.now,
        )
      : null;
    const input: ImpostorInput = {
      outfit: this.hero.outfit.id,
      // A vampire Luís brings Lestat to the table (he only talks to a vampire).
      vampire,
      lestatEntrance: entrance
        ? { id: entrance.id, once: entrance.repeat === 'once', lines: entrance.lines }
        : undefined,
      guests: parseGuests(dev0?.guests ?? null) ?? undefined,
      babiOutfit: this.babi?.sprite.outfit.id,
      firstTime: !isEventDone(d, IMPOSTOR_EVENTS.played),
      postgame: endingStage(d) === 'postgame',
      seed: dev0?.seed ?? undefined,
      luisRole: dev0?.role ?? undefined,
    };
    // The tavern's music keeps playing under the cards (it is still the UBA).
    this.babi?.hold();
    const result = await this.startMinigame<ImpostorInput, ImpostorOutcome>(IMPOSTOR_SCENE, input);
    // One-time entrances are saved by the table with the match; the others are this visit's.
    if (entrance && result.value?.entranceSaid) this.reactions.note(entrance.id, this.time.now);
    this.babi?.release(60000);
  }

  protected override babiGreeting(): string | null {
    return this.companions.companion ? null : BABI_GREETING;
  }

  protected override babiTalkLine(): string | null {
    const line = cycleLine(BABI_TALK, this.babiTalks++);
    this.memoryHook('babi_conversation');
    return line;
  }

  protected override babiActivityHandlers(): Readonly<Record<string, BabiActivityHandler>> {
    return {
      sit_together: (babi) => {
        babi.release(0);
        return this.sitAt('mesa_quieta');
      },
      drink: (babi) => this.drinkTogether(babi),
      pool: async () => {
        await this.say(BABI_NAME, BABI_LINES.pool);
        await this.playPool(true);
      },
      dance_together_uba: (babi) => this.danceRhythm(babi),
      keep_company: (babi) => this.keepCompany(babi, BABI_LINES.company),
    };
  }

  private createSpeaker(): void {
    const zone = this.zone('uba_speaker');
    if (!zone) return;
    const c = shapeCenter(zone.shape);
    if (!this.anims.exists(LED_ANIM)) {
      this.anims.create({
        key: LED_ANIM,
        frames: [0, 1, 2, 3].map((i) => ({
          key: UBA_SHEETS.fx.key,
          frame: ubaFxFrame(`led${i}` as UbaFxFrame),
        })),
        frameRate: 5,
        repeat: -1,
      });
    }
    this.led = this.add
      .sprite(c.x, c.y, UBA_SHEETS.fx.key, ubaFxFrame('led0'))
      .setDepth(GLOW_DEPTH)
      .setAlpha(1 - this.roofShown);
    // The speaker's own glow cycles through the LED colours.
    const glow = this.glows.find(
      (l) => Math.hypot(l.image.x - c.x, l.image.y - c.y) < TILE && l.indoor,
    );
    let k = 0;
    const cycle = this.time.addEvent({
      delay: 600,
      loop: true,
      callback: () => {
        if (!this.music) return;
        k = (k + 1) % LED_COLORS.length;
        glow?.image.setTint(LED_COLORS[k] ?? 0xa76ee1);
      },
    });
    this.stoppers.push(() => cycle.remove());
  }

  private createFireflies(): void {
    const area = this.world.locations.find((l) => l.id === 'patio');
    if (!area) return;
    const b = shapeBounds(area.shape);
    for (let i = 0; i < FIREFLIES; i++) {
      const x = Phaser.Math.Between(b.x + 16, b.x + b.width - 16);
      const y = Phaser.Math.Between(b.y + 8, b.y + b.height - 24);
      const fly = this.ubaIcon('firefly', x, y, GLOW_DEPTH).setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({
        targets: fly,
        x: x + Phaser.Math.Between(-24, 24),
        y: y + Phaser.Math.Between(-14, 14),
        duration: Phaser.Math.Between(2600, 4600),
        yoyo: true,
        repeat: -1,
        ease: 'Sine.InOut',
      });
      this.tweens.add({
        targets: fly,
        alpha: { from: 0.15, to: 1 },
        duration: Phaser.Math.Between(700, 1400),
        yoyo: true,
        repeat: -1,
        delay: Phaser.Math.Between(0, 1200),
      });
    }
  }

  private createAmbience(): void {
    for (const [sound, volume] of [
      [UBA_AUDIO.murmur, 0.16],
      [UBA_AUDIO.crickets, 0.1],
    ] as const) {
      const loop = this.gameAudio.loop(sound.key, volume);
      if (loop) this.ambient.push(loop);
    }
  }

  private chatter(): void {
    if (this.isBusy) return;
    const view = this.cameras.main.worldView;
    const seated = this.patrons.filter(
      (p) =>
        p.sprite.pose === 'sit' && p.role !== 'sleepy' && view.contains(p.sprite.x, p.sprite.y),
    );
    const p = Phaser.Utils.Array.GetRandom(seated) as Patron | undefined;
    if (p && Math.random() < 0.6) {
      this.fx.speech(p.sprite, Phaser.Utils.Array.GetRandom([...CHATTER]) as string, 1500);
    }
    const roll = Math.random();
    if (roll < 0.15) this.gameAudio.playEffect(UBA_AUDIO.laugh.key, 0.18);
    else if (roll < 0.28) this.gameAudio.playEffect(UBA_AUDIO.clink.key, 0.15);
  }

  // --- music ------------------------------------------------------------------------------

  private startMusic(song: Song | OwnerSong | null): void {
    this.stopMusic();
    if (!song) return;
    const volume = VOLUMES.find((v) => v.id === this.volume)?.volume ?? 0.22;
    if ('genre' in song) {
      // A full mix, not a quiet loop: the speaker's steps scale the recordings volume.
      const level =
        (volume / (VOLUMES[VOLUMES.length - 1]?.volume ?? 1)) * this.gameAudio.recordingVolume;
      const audio = this.ownerAudio;
      void audio.play(song.url, level, true).then((r) => {
        if (r !== 'playing' && this.song === song) this.stopMusic();
      });
      this.music = {
        pause: () => audio.pause(),
        resume: () => audio.resume(),
        stop: () => audio.stop(),
        fadeOut: (ms) => audio.fadeOut(ms),
      };
    } else {
      this.music = this.gameAudio.loop(song.key, volume);
    }
    this.song = song;
    this.led?.play(LED_ANIM);
    const c = this.zoneCenter('uba_speaker');
    this.stopNotes = this.fx.notes(() => ({ x: c.x, y: c.y - 10 }), 900);
  }

  private stopMusic(): void {
    this.music?.stop();
    this.music = null;
    this.stopNotes?.();
    this.stopNotes = undefined;
    if (this.led?.active) this.led.stop().setFrame(ubaFxFrame('led0'));
  }

  // --- helpers ---------------------------------------------------------------------------

  private ubaIcon(frame: UbaFxFrame, x: number, y: number, depth = 700): Phaser.GameObjects.Sprite {
    return this.add
      .sprite(Math.round(x), Math.round(y), UBA_SHEETS.fx.key, ubaFxFrame(frame))
      .setDepth(depth);
  }

  private memoryHook(hook: UbaMemoryHook): void {
    const id = memoryForHook(hook);
    if (id) this.celebrateMemory(id);
  }

  private patronByRole(role: Patron['role']): Patron | undefined {
    return this.patrons.find((p) => p.role === role);
  }

  private tween(config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
    return new Promise((resolve) => {
      this.tweens.add({ ...config, onComplete: () => resolve() });
    });
  }

  /** The nearest walkable tile next to a seat: where someone stands up to. */
  private besideSeat(seat: Seat): Point {
    const tile = this.nav.nearestWalkable(this.nav.tileAt(seat));
    return tile ? this.nav.feetOf(tile) : { x: this.hero.x, y: this.hero.y };
  }

  // --- the counter -------------------------------------------------------------------------

  private async counter(): Promise<void> {
    const bartender = this.patronByRole('bartender');
    if (bartender) {
      bartender.hold();
      await this.bartenderTo(bartender, this.hero.x);
    }
    if (!this.greetedByBartender) {
      this.greetedByBartender = true;
      await this.say(BARTENDER_NAME, BARTENDER_GREETING);
    }
    const choice = await this.choose(
      [
        ...ORDERS.map((o) => ({ id: o.id, label: o.label })),
        { id: 'talk', label: 'Conversar' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Balcão' },
    );
    const order = orderById(choice);
    if (order) {
      await this.serve(order, bartender);
      await this.say(BARTENDER_NAME, order.line);
      this.memoryHook('counter_drink');
    } else if (choice === 'talk') {
      await this.say(BARTENDER_NAME, cycleLine(BARTENDER_TALK, this.bartenderTalks++));
    }
    bartender?.release();
  }

  /** The bartender walks behind the counter to face Luís. */
  private async bartenderTo(bartender: Patron, x: number): Promise<void> {
    const sprite = bartender.sprite;
    const target = Phaser.Math.Clamp(x, 15 * TILE + 8, 30 * TILE + 8);
    const distance = Math.abs(target - sprite.x);
    if (distance > 4) {
      sprite.walk(target > sprite.x ? 'right' : 'left', 0);
      await this.tween({ targets: sprite, x: target, duration: (distance / 60) * 1000 });
    }
    sprite.stopAndFace('down');
  }

  /** The order appears on the counter and floats over to Luís. */
  private async serve(order: OrderDefinition, bartender?: Patron): Promise<void> {
    this.gameAudio.playEffect(UBA_AUDIO.serve.key, 0.5);
    const from = bartender
      ? { x: bartender.sprite.x, y: bartender.sprite.y - 6 }
      : { x: this.hero.x, y: this.hero.y - 30 };
    const icon = this.ubaIcon(order.icon, from.x, from.y);
    await this.tween({ targets: icon, y: from.y + 12, duration: 450, ease: 'Sine.Out' });
    await this.wait(250);
    await this.tween({
      targets: icon,
      x: this.hero.x,
      y: this.hero.y - 28,
      duration: 420,
      ease: 'Sine.InOut',
    });
    this.gameAudio.playEffect(UBA_AUDIO.clink.key, 0.4);
    this.fx.burst('sparkle', this.hero.x, this.hero.y - 28, 5, 10);
    this.carrying = order;
    this.time.delayedCall(1400, () => icon.destroy());
  }

  // --- pool ------------------------------------------------------------------------------

  private async poolTable(): Promise<void> {
    const choice = await this.choose(
      [
        { id: 'play', label: 'Jogar sinuca' },
        { id: 'watch', label: 'Observar a partida' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: POOL.title },
    );
    if (choice === 'play') await this.playPool(false);
    else if (choice === 'watch') await this.watchPool();
  }

  private async playPool(withBabi: boolean): Promise<void> {
    const minigame = ubaMinigame('pool');
    if (minigame) {
      await minigame({ partner: withBabi ? 'babi' : null });
      if (withBabi) this.memoryHook('pool_match');
      return;
    }
    const cue = this.ubaIcon('cue', this.hero.x + 6, this.hero.y - 12, this.characterDepth + 2);
    await this.tween({ targets: cue, x: cue.x - 3, duration: 160, yoyo: true, repeat: 1 });
    cue.destroy();
    await this.shot();
    if (withBabi && this.babi) {
      await this.wait(300);
      await this.shot();
      this.memoryHook('pool_match');
    }
    await this.say(POOL.title, cycleLine(POOL.play, this.lineIndex++));
  }

  /** One shot on the table: the cue ball rolls into another, which drops into a pocket. */
  private async shot(): Promise<void> {
    const zone = this.zone('uba_pool_table');
    if (!zone) return;
    const b = shapeBounds(zone.shape);
    const depth = this.characterDepth - 2;
    const y = b.y + Phaser.Math.Between(9, 14);
    const white = this.ubaIcon('ball_white', b.x + 14, y, depth);
    const red = this.ubaIcon('ball_red', b.x + 36, y + Phaser.Math.Between(-2, 2), depth);
    this.gameAudio.playEffect(UBA_AUDIO.pool.key, 0.5);
    await this.tween({ targets: white, x: red.x - 4, duration: 320, ease: 'Quad.Out' });
    const pocket = { x: b.x + b.width - 6, y: b.y + (Math.random() < 0.5 ? 5 : 21) };
    this.tweens.add({ targets: white, x: white.x + 6, duration: 300, ease: 'Quad.Out' });
    await this.tween({ targets: red, x: pocket.x, y: pocket.y, duration: 420, ease: 'Quad.In' });
    await this.tween({ targets: red, alpha: 0, scale: 0.4, duration: 160 });
    await this.wait(250);
    white.destroy();
    red.destroy();
  }

  private async watchPool(): Promise<void> {
    const player = this.patronByRole('pool_player');
    player?.hold(this.zoneCenter('uba_pool_table'));
    await this.shot();
    await this.say(POOL.title, cycleLine(POOL.watch, this.lineIndex++));
    player?.release();
  }

  // --- speaker ---------------------------------------------------------------------------

  private async speaker(): Promise<void> {
    const choice = await this.choose(
      [
        { id: 'song', label: SPEAKER.menu.song },
        { id: 'dance', label: SPEAKER.menu.dance },
        { id: 'volume', label: SPEAKER.menu.volume },
        ...(this.music ? [{ id: 'off', label: SPEAKER.menu.off }] : []),
        { id: 'leave', label: SPEAKER.menu.leave },
      ],
      { title: this.song && this.music ? this.song.title : SPEAKER.title },
    );
    if (choice === 'song') {
      const pick = await this.choose(
        [
          ...SONGS.map((s) => ({ id: s.id, label: s.title })),
          ...this.ownerSongs.map((s) => ({ id: s.id, label: `${s.title} (${s.genre})` })),
          { id: 'back', label: 'Voltar' },
        ],
        { title: SPEAKER.menu.song },
      );
      const song = [...SONGS, ...this.ownerSongs].find((s) => s.id === pick);
      if (!song) return;
      this.startMusic(song);
      this.memoryHook('song');
      const artist = 'genre' in song && song.artist ? ` (${song.artist})` : '';
      await this.say(SPEAKER.title, `Tocando: ${song.title}${artist}.`);
      // Listening to the tavern's music: its record can be discovered.
      this.save.update((d) => void hearVenue(d, 'uba_taverna_music'), {
        priority: 'important',
        reason: 'rhythm_heard',
      });
      await this.announceRecords();
    } else if (choice === 'dance') {
      await this.dance();
    } else if (choice === 'volume') {
      const current = VOLUMES.findIndex((v) => v.id === this.volume);
      const pick = await this.choose(
        VOLUMES.map((v) => ({ id: v.id, label: v.label })),
        { title: 'Volume', cursor: Math.max(0, current) },
      );
      const volume = VOLUMES.find((v) => v.id === pick);
      if (!volume) return;
      this.volume = volume.id;
      if (this.music) this.startMusic(this.song);
    } else if (choice === 'off') {
      this.stopMusic();
      await this.say(SPEAKER.title, SPEAKER.off);
    }
  }

  /**
   * "Dançar": one entry. With Babi here, then "Com quem?" (with her it is her shared
   * activity, the same as her own "Dançar"). The rhythm challenges need no menu of their
   * own: any song danced completes the ones it meets.
   */
  private async dance(): Promise<void> {
    const activity = activityById('dance_together_uba');
    if (this.babi && activity) {
      const who = await this.choose(
        [
          { id: 'babi', label: SPEAKER.menu.withBabi },
          { id: 'alone', label: SPEAKER.menu.alone },
          { id: 'back', label: SPEAKER.menu.leave },
        ],
        { title: SPEAKER.menu.withWhom },
      );
      if (who === 'babi') return this.runBabiActivity(activity);
      if (who !== 'alone') return;
    }
    await this.danceRhythm(null);
  }

  /**
   * "Dançando na taverna": the shared rhythm minigame, over the paused tavern. With Babi, she
   * dances along (never scored); the shared activity is recorded by runBabiActivity.
   */
  private async danceRhythm(babi: Companionable | null): Promise<void> {
    if (babi) await this.say(BABI_NAME, BABI_LINES.dance);
    const funkBefore = funkQuestStatus(this.save.data);
    await this.startRhythm({
      venueId: 'uba_taverna_music',
      mode: 'select',
      withBabi: babi !== null,
    });
    // "Funk no pátio" (uba/funk.ts): derived from the bests, so it is announced here.
    if (funkBefore !== 'completed' && funkQuestStatus(this.save.data) === 'completed')
      this.toast.show(FUNK_QUEST.done, FUNK_QUEST.title);
    this.memoryHook('song');
    await this.announceRecords();
  }

  /** The speaker and the crowd go quiet while the rhythm game plays its own song. */
  protected override suspendAmbience(): void {
    this.music?.pause();
    this.ambient.forEach((a) => a.pause());
  }

  protected override restoreAmbience(): void {
    this.music?.resume();
    this.ambient.forEach((a) => a.resume());
  }

  // --- tables ------------------------------------------------------------------------------

  /** Luís sits at a table; Babi (if here) sits beside or across. Drinks go on the table and
   * the music keeps playing. A: talk / order, B: stand up. */
  private async sitAt(table: string): Promise<void> {
    const { luis: seat, babi: babiSeat } = tableSeats(this.seats, table);
    if (!seat) {
      await this.say(SEATING.title, SEATING.full);
      return;
    }
    const back = { x: this.hero.x, y: this.hero.y };
    const backFacing = this.hero.facing;
    await this.seat(this.hero, seat);

    const babi = this.babi;
    let babiBack: Point | null = null;
    if (babi && babiSeat) {
      babi.hold();
      babiBack =
        babi.sprite.pose === 'stand'
          ? { x: babi.sprite.x, y: babi.sprite.y }
          : this.besideSeat(babiSeat);
      await this.seat(babi.sprite, babiSeat);
    }
    const together = Boolean(babi && babiSeat);

    const tableZone = this.world.interactions.find(
      (i) => i.id === 'uba_seating' && i.variant === table,
    );
    const centre = tableZone ? shapeCenter(tableZone.shape) : { x: seat.x, y: seat.y };
    const onTable: Phaser.GameObjects.Sprite[] = [];
    const putOnTable = (frame: UbaFxFrame, dx: number) =>
      onTable.push(this.ubaIcon(frame, centre.x + dx, centre.y - 6, this.characterDepth - 1));
    if (this.carrying) putOnTable(this.carrying.icon, -5);
    if (together) putOnTable('beer', 6);

    const neighbours = this.patrons.filter(
      (p) =>
        p.sprite.pose === 'sit' && Math.hypot(p.sprite.x - centre.x, p.sprite.y - centre.y) < 36,
    );
    await this.say(
      'Luís',
      together
        ? cycleLine(SEATING.withBabi, this.lineIndex++)
        : neighbours.length
          ? SEATING.withPatrons
          : cycleLine(SEATING.alone, this.lineIndex++),
    );
    this.memoryHook('table');

    for (;;) {
      const button = await this.waitForButton(['a', 'b', 'start'], 'A: opções  B: levantar');
      if (button !== 'a') break;
      const serve = canServeTable(this.save.data, neighbours.length);
      const choice = await this.choose(
        [
          { id: 'talk', label: 'Conversar' },
          { id: 'order', label: 'Pedir uma bebida' },
          ...(serve ? [{ id: 'serve', label: UBA_MEAL.option }] : []),
          { id: 'up', label: 'Levantar' },
        ],
        { title: SEATING.title },
      );
      if (choice === 'up') break;
      if (choice === 'serve') {
        await this.serveTheTable(neighbours, (frame, dx) => putOnTable(frame, dx));
        continue;
      }
      if (choice === 'talk') {
        if (together) {
          await this.say(BABI_NAME, cycleLine(BABI_TALK, this.babiTalks++));
          this.memoryHook('babi_conversation');
        } else if (neighbours[0] && !this.tableDebated) {
          // The first table conversation of the visit: Luís joins in his own way.
          this.tableDebated = true;
          await this.expressive('uba_mesa');
        } else if (neighbours[0]) {
          const p = neighbours[this.lineIndex % neighbours.length] ?? neighbours[0];
          await this.say(PATRON_NAMES[p.role], cycleLine(PATRON_LINES[p.role], p.talks++));
        } else {
          await this.say('Luís', cycleLine(SEATING.alone, this.lineIndex++));
        }
      } else if (choice === 'order') {
        this.gameAudio.playEffect(UBA_AUDIO.serve.key, 0.4);
        const order = ORDERS[0];
        if (order) {
          putOnTable(order.icon, onTable.length * 5 - 8);
          this.carrying = order;
        }
        await this.say(BARTENDER_NAME, 'Já vai! Uma gelada saindo para a mesa.');
        if (together) await this.beerWithBabi();
      }
    }
    onTable.forEach((s) => s.destroy());
    this.carrying = null;
    if (babi && babiBack) {
      await this.standUp(babi.sprite, babiBack, 'down');
      babi.release();
    }
    await this.standUp(this.hero, back, backFacing);
  }

  /**
   * A prepared meal for the students at this table (docs/discoveries.md): BMO's diagnosis,
   * the dish in the middle, a word from each. The meal is used up only once it is chosen.
   */
  private async serveTheTable(
    guests: readonly Patron[],
    putOnTable: (frame: UbaFxFrame, dx: number) => void,
  ): Promise<void> {
    const meals = preparedMeals(this.save.data);
    const pick = await this.choose(
      [
        ...meals.map(([id, n]) => ({ id, label: `${itemName(id)} (${n})` })),
        { id: 'back', label: UBA_MEAL.back },
      ],
      { title: UBA_MEAL.title },
    );
    if (!pick || pick === 'back') return;
    let served = false;
    this.save.update(
      (d) => {
        served = serveTable(d, pick);
      },
      { priority: 'important', reason: 'serve_table' },
    );
    if (!served) return;
    await this.say('BMO', [...UBA_MEAL.bmo]);
    this.gameAudio.playEffect(UBA_AUDIO.serve.key, 0.4);
    putOnTable('portion', 0);
    await this.say(SEATING.title, UBA_MEAL.served(itemName(pick)));
    for (const g of guests.slice(0, 3)) {
      this.fx.hearts(g.sprite.x, g.sprite.y - 18, 1);
      await this.say(PATRON_NAMES[g.role], UBA_MEAL.reactions[g.role] ?? UBA_MEAL.empty);
    }
    await this.say('BMO', UBA_MEAL.after);
  }

  /**
   * "Cerveja com a Babi" (Chapter V's last objective, the owner's lines): the first drink at a
   * table with her, then the memory of that night (the UBA night photo; revisits from the
   * collection).
   */
  private async beerWithBabi(): Promise<void> {
    if (isEventDone(this.save.data, BEER_WITH_BABI.event)) return;
    for (const line of BEER_WITH_BABI.lines) await this.say(line.speaker, line.text);
    const memory = memoryForHook('beer_with_babi');
    if (memory && !this.save.isMemoryDiscovered(memory)) await this.rememberMoment(memory);
    let first = false;
    this.save.update(
      (d) => {
        first = completeEvent(d, BEER_WITH_BABI.event);
      },
      { priority: 'important', reason: 'cerveja_com_babi' },
    );
    // during Chapter V the chapter announces it (its objective); otherwise, its own toast
    if (first && !impostorChapterActive(this.save.data))
      this.toast.show(BEER_WITH_BABI.done, BEER_WITH_BABI.title);
  }

  // --- posters and trees --------------------------------------------------------------------

  private async poster(interaction: Interaction): Promise<void> {
    const poster = POSTERS[interaction.variant ?? ''];
    if (!poster) {
      await this.say(interaction.name, interaction.pages);
      return;
    }
    await this.say(poster.title, poster.text);
  }

  // --- people --------------------------------------------------------------------------------

  /** Annie turns to Luís and says her line (uba/content.ts ANNIE). */
  private async talkToAnnie(annie: Npc): Promise<void> {
    const dx = this.hero.x - annie.sprite.x;
    const dy = this.hero.y - annie.sprite.y;
    annie.sprite.stopAndFace(
      Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up',
    );
    await this.say(ANNIE.name, ANNIE.line);
    annie.sprite.stopAndFace(ANNIE.facing);
    // Her node in the Rede de Afetos (cartography/content.ts FRIEND_EVENTS).
    this.save.update((d) => void completeEvent(d, FRIEND_EVENTS.annie), { reason: 'friend_met' });
  }

  /**
   * Lestat (docs/theatre.md). A vampire Luís is "Louis" to him. Without the ticket: the
   * invitation and its three options (he can come back and accept later); accepting gives the
   * ticket and the way to the theatre, in the bosque. With the ticket: where the theatre is,
   * or, after the first show, "Voltou, mon cher?". Later talks in the same visit: one of his
   * `lines`. Any other look: a polite mistake.
   */
  private async talkToLestat(lestat: Npc): Promise<void> {
    const dx = this.hero.x - lestat.sprite.x;
    const dy = this.hero.y - lestat.sprite.y;
    lestat.sprite.stopAndFace(
      Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up',
    );
    const play = async (beats: readonly Beat[]) => {
      for (const b of beats) {
        if ('who' in b) await this.say(b.who === 'lestat' ? LESTAT.name : 'Luís', b.text);
      }
    };
    const done = () => lestat.sprite.stopAndFace(LESTAT.facing);
    if (!lestatIsHere(this.hero.outfit)) {
      await play(INVITATION.mistaken);
      return done();
    }
    const talk = this.lestatTalks++;
    if (talk > 0) {
      await this.say(LESTAT.name, cycleLine(LESTAT.lines, talk - 1));
      // Later talks, once he gave the ticket: a kiss, or a record to show him
      // (docs/discoveries.md).
      if (hasTicket(this.save.data)) {
        const pick = await this.choose(
          [
            { id: 'kiss', label: KISS_LESTAT.option },
            { id: 'record', label: RECORD_SHOW.option },
            { id: 'bye', label: 'Até mais' },
          ],
          { title: LESTAT.name },
        );
        if (pick === 'kiss') await this.kissLestat(lestat);
        else if (pick === 'record') await this.showRecord('lestat', LESTAT.name);
        return done();
      }
    } else {
      this.fx.float('sparkle', lestat.sprite.x + 8, lestat.sprite.y - 12, { rise: 6 });
    }
    const d = this.save.data;
    if (hasTicket(d)) {
      if (talk === 0) await play(hasSeenShow(d) ? INVITATION.back : INVITATION.waiting);
      // Something he remembers: the trial, a title Luís wears (discoveries/content.ts).
      if (talk === 0) await this.discoveryAt(SPOTS.ubaLestat);
      return done();
    }
    if (talk === 0) await play(d.theatre.refused ? INVITATION.again : INVITATION.opening);
    for (;;) {
      const pick = await this.choose(
        [
          { id: 'accept', label: INVITATION.options.accept },
          { id: 'ask', label: INVITATION.options.ask },
          { id: 'refuse', label: INVITATION.options.refuse },
          { id: 'kiss', label: KISS_LESTAT.option },
        ],
        { title: INVITATION.menuTitle },
      );
      if (pick === 'ask') {
        await play(INVITATION.about);
        continue;
      }
      if (pick === 'kiss') {
        await this.kissLestat(lestat);
        continue;
      }
      if (pick === 'accept') {
        this.fx.float('sparkle', lestat.sprite.x, lestat.sprite.y - 24, { rise: 10 });
        await play(INVITATION.accepted);
        await this.giveTicket();
        return done();
      }
      await play(INVITATION.refused);
      this.save.update(
        (draft) => {
          draft.theatre.refused = true;
        },
        { reason: 'theatre_refused' },
      );
      return done();
    }
  }

  /** "Beijar" (affection/content.ts): Luís kisses Lestat, who has a word about it. */
  private async kissLestat(lestat: Npc): Promise<void> {
    await this.kiss(lestat.sprite);
    this.fx.float('sparkle', lestat.sprite.x + 8, lestat.sprite.y - 14, { rise: 8 });
    await this.say('', KISS_LESTAT.narration);
    await this.say(LESTAT.name, cycleLine(KISS_LESTAT.lines, this.lestatKisses++));
  }

  /** "Mostrar um disco" or goodbye, after a talk. */
  private async offerRecord(npc: string, name: string): Promise<void> {
    const pick = await this.choose(
      [
        { id: 'record', label: RECORD_SHOW.option },
        { id: 'bye', label: 'Até mais' },
      ],
      { title: name },
    );
    if (pick === 'record') await this.showRecord(npc, name);
  }

  private async talkToPatron(patron: Patron): Promise<void> {
    patron.hold(this.hero.feet);
    const name = PATRON_NAMES[patron.role];
    const first = !this.reacted.has(patron);
    this.reacted.add(patron);
    if (patron.role === 'artist') {
      this.fx.float('sparkle', patron.sprite.x + 10, patron.sprite.y - 10, { rise: 6 });
    }
    // The first talk of a visit: what they heard about Luís (a title, the theatre), else his
    // outfit, else their usual lines (docs/discoveries.md).
    if (
      first &&
      (await this.discoveryAt(SPOTS.ubaPatron, { names: { npc: name }, npc: patron.role }))
    ) {
      patron.release();
      return;
    }
    let reaction = first ? outfitReaction(this.hero.outfit.id, patron.role) : null;
    if (reaction && this.saidReactions.has(reaction)) reaction = null;
    if (reaction) this.saidReactions.add(reaction);
    await this.say(name, reaction ?? cycleLine(PATRON_LINES[patron.role], patron.talks++));
    // The ones who care about music can be shown a record.
    if ((RECORD_LISTENERS as readonly string[]).includes(patron.role)) {
      await this.offerRecord(patron.role, name);
    }
    patron.release();
  }

  private async drinkTogether(babi: Companionable): Promise<void> {
    await this.say(BABI_NAME, BABI_LINES.drink);
    this.gameAudio.playEffect(UBA_AUDIO.serve.key, 0.4);
    for (const who of [this.hero, babi.sprite]) {
      const icon = this.ubaIcon('beer', who.x, who.y - 28);
      this.tweens.add({ targets: icon, y: icon.y - 4, yoyo: true, duration: 300, repeat: 2 });
      this.time.delayedCall(2000, () => icon.destroy());
    }
    await this.wait(700);
    this.gameAudio.playEffect(UBA_AUDIO.clink.key, 0.5);
    this.fx.burst('sparkle', (this.hero.x + babi.sprite.x) / 2, this.hero.y - 30, 5, 10);
    this.carrying = ORDERS[0] ?? null;
    this.memoryHook('counter_drink');
    await this.wait(900);
    await this.sixtySeven();
  }

  /** 67% (bible §9.1, [real]): their joke, once per visit, after a drink together. */
  private async sixtySeven(): Promise<void> {
    if (this.askedSixtySeven) return;
    this.askedSixtySeven = true;
    await this.say(BABI_NAME, SIXTY_SEVEN.babiAsks);
    await this.scriptChoice(SIXTY_SEVEN.answers);
    await this.say(BABI_NAME, SIXTY_SEVEN.babiNods);
    this.save.update((d) => void completeEvent(d, SIXTY_SEVEN.event), { reason: 'piada_67' });
    this.noteObservation('obs_67');
  }

  protected override babiMenuExtras(following: boolean): { id: string; label: string }[] {
    return [
      ...(impostorOpen(this.save.data)
        ? [{ id: 'impostor', label: IMPOSTOR_TEXT.tableLabel }]
        : []),
      ...(isEventDone(this.save.data, SIXTY_SEVEN.event)
        ? [{ id: 'sixty_seven', label: SIXTY_SEVEN.luisAsks }]
        : []),
      ...(following ? [{ id: 'walk', label: GO_FOR_A_WALK.option }] : []),
    ];
  }

  protected override async babiMenuExtra(id: string): Promise<'stay' | 'gone'> {
    if (id === 'impostor') {
      await this.impostorTable();
      return 'stay';
    }
    if (id === 'sixty_seven') {
      await this.say(BABI_NAME, SIXTY_SEVEN.babiAnswer);
      return 'stay';
    }
    if (id !== 'walk') return 'stay';
    // "Vai lá, Lui" (bible §9.4, [real]): she stays and does her own thing in the tavern.
    await this.say(BABI_NAME, GO_FOR_A_WALK.babi);
    await this.letBabiStay();
    this.save.update((d) => void completeEvent(d, GO_FOR_A_WALK.event), { reason: 'vai_la_lui' });
    this.noteObservation('obs_vai_la_lui');
    return 'gone';
  }
}
