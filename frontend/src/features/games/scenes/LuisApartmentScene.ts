import Phaser from 'phaser';
import { LIE_TOGETHER } from '../affection/content';
import { SPOTS } from '../discoveries/content';
import {
  APARTMENT_MAP,
  APARTMENT_MAP_ID,
  APARTMENT_SHEETS,
  BALCONY_LINES,
  SMOKE_TEXT,
  CAT_MEOWS,
  LITTER_DONE,
  MIRROR_FRAME,
  SLEEPING_BAG,
  MIRROR_PLACEHOLDER,
  MIRROR_VAMPIRE_EPILOGUE,
  PERSONAL_MEDIA,
  SINK_DONE,
  TOILET_LINES,
  TV_MUSIC_SONG,
  TV_OFF_LINE,
  TV_PROGRAMS,
  TV_PROGRAM_IDS,
  TV_ADVENTURE_TALK,
  TV_SHARED_LINE,
  WASHER_LINES,
  fxFrame,
  mirrorGreeting,
  timeOfDay,
  tvReaction,
  type TvProgramId,
} from '../apartment/content';
import { SHARED_MEAL } from '../cooking/content';
import { preparedMeals } from '../cooking/service';
import type { Companionable } from '../entities/Companionable';
import { Resident } from '../entities/Resident';
import type { NpcPlacement } from '../characters/npcs';
import { LocalAudio, loadImage } from '../apartment/media';
import { APARTMENT_LAYERS, isResidentCat, seatFor, spotsNear } from '../apartment/model';
import { MirrorView, TvView, FridgeView, LUIS_FRIDGE } from '../apartment/views';
import { WINE_FRIDGE_AFTER, WINE_QUEST } from '../cartography/stories';
import { completeConversation, isEventDone } from '../state/actions';
import { NPC_LAYER, parseNpcObjects } from '../characters/npcs';
import { shapeBounds, shapeCenter, type Interaction, type Point } from '../overworld/world';
import type { Actor, BabiActivityHandler } from './ExplorationScene';
import { HomeScene, TILE } from './HomeScene';
import type { Cat } from '../entities/Cat';
import { PROLOGUE } from '../cartography/content';
import { isActive } from '../cartography/model';

/** The shower censor: beige, tan, pink, brown and grey-green squares. */
const CENSOR_COLORS = [0xe3cfb2, 0xc9a274, 0xe2a593, 0x8b6a4c, 0x939d84, 0xb88a6a];

/**
 * Warrior Luís's apartment (`luis_apartment_interior`), reached through the Residencial
 * Up Club door. Every piece of furniture in the Tiled `Interactive` layer has a handler below,
 * keyed by its `interactionId`.
 */
export class LuisApartmentScene extends HomeScene {
  /** Where Babi stands when she visits (the `visitOnly` NPC of the Tiled `NPCs` layer). */
  private babiPlacement: NpcPlacement | null = null;
  private readonly audio = new LocalAudio();
  /** The music videos channel's song (TV_MUSIC_SONG), while the TV is on it. */
  private readonly tvAudio = new LocalAudio();
  private mirror!: MirrorView;
  private tv!: TvView;
  private fridge!: FridgeView;
  private tvProgram: TvProgramId | null = null;
  private tvGlow?: Phaser.GameObjects.Graphics;
  private tvGlowTween?: Phaser.Tweens.Tween;
  private washer?: Phaser.GameObjects.Sprite;
  private kibble?: Phaser.GameObjects.Sprite;
  private readonly handlers: Record<string, (i: Interaction) => Promise<void>> = {
    luis_wardrobe: () => this.wardrobe(),
    luis_mirror: () => this.mirrorInteraction(),
    luis_television: () => this.television(),
    luis_sofa: () => this.sofa(),
    luis_bed: () => this.bed(),
    luis_shower: () => this.shower(),
    luis_guitar: () => this.guitar(),
    luis_fridge: () => this.openFridge(),
    luis_stove: () => this.stove(),
    luis_dining_table: () => this.diningTable(),
    cat_food_bowl: () => this.foodBowl(),
    cat_litter_box: () => this.litterBox(),
    luis_washing_machine: () => this.washingMachine(),
    luis_sink: () => this.sink(),
    luis_toilet: () => this.toilet(),
    luis_balcony: () => this.balcony(),
  };

  constructor() {
    super({
      key: APARTMENT_MAP_ID,
      map: APARTMENT_MAP,
      layers: { collisions: 'Collisions', belowPlayer: 'Decorations' },
      objectLayers: {
        locations: APARTMENT_LAYERS.rooms,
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
    const { fx, tv, fridge } = APARTMENT_SHEETS;
    for (const sheet of [fx, tv, fridge]) {
      this.load.spritesheet(sheet.key, sheet.url, {
        frameWidth: sheet.frameWidth,
        frameHeight: sheet.frameHeight,
      });
    }
    this.load.image(MIRROR_FRAME.key, MIRROR_FRAME.url);
    this.load.image(SLEEPING_BAG.key, SLEEPING_BAG.url);
  }

  protected override createContent(): void {
    this.setupHome();
    this.mirror = new MirrorView(this, this.fx);
    this.tv = new TvView(this);
    // After the night at the wine stand (bible §8), the wine knows.
    const wineKnows = isEventDone(this.save.data, WINE_QUEST.events.wine);
    this.fridge = new FridgeView(
      this,
      wineKnows
        ? {
            ...LUIS_FRIDGE,
            items: LUIS_FRIDGE.items.map((i) =>
              i.id === 'wine' ? { ...i, description: WINE_FRIDGE_AFTER } : i,
            ),
          }
        : LUIS_FRIDGE,
    );
    this.tvProgram = null;
    if (!this.anims.exists('apt-washer-spin')) {
      this.anims.create({
        key: 'apt-washer-spin',
        frames: [0, 1, 2, 3].map((i) => ({
          key: APARTMENT_SHEETS.fx.key,
          frame: fxFrame(`washer${i}` as 'washer0'),
        })),
        frameRate: 12,
        repeat: -1,
      });
    }

    this.createNpcs();
    this.createHouseholdState();
    this.createBalconyLight();
    this.showBanner('Apartamento do Guerreiro Luís', 'Residencial Up Club', true);
    if (this.entry.wakeUp && !isActive(this.save.data)) this.wakeUp();
  }

  // --- the prologue: a new adventure starts in bed (docs/narrative-bible.md §7) ----------

  /** Luís is asleep when the game starts; BMO wakes him up and the story begins. */
  private wakeUp(): void {
    const bed = seatFor(this.seats, 'luis_bed', 'luis');
    if (!bed) return;
    this.hero.setPosition(bed.x, bed.y + 12);
    this.hero.setPose('lie', bed.facing);
    const untuck = this.tuckIn();
    // `run` keeps him in bed (no walking) until the scene is over.
    this.run(async () => {
      const stopZ = this.fx.zzz(() => ({ x: this.hero.x, y: this.hero.y - 12 }), 900);
      await this.wait(1600);
      await this.bmoSay(PROLOGUE.wake);
      stopZ();
      const spawn = this.world.spawns.find((sp) => sp.id === 'bedroom');
      const at = spawn
        ? { x: spawn.x, y: spawn.y + 4 }
        : { x: bed.x - TILE * 4, y: bed.y + TILE * 6 };
      await this.standUp(this.hero, at, 'down', untuck);
      await this.prologueIntro([]);
    });
  }

  /** "Fazer carinho" also counts as the prologue's first phenomenon. */
  /** A meal shared here ends with a hug on the sofa. */
  protected override get mealAtHome(): boolean {
    return true;
  }

  protected override async petCat(cat: Cat): Promise<void> {
    await super.petCat(cat);
    await this.registerFirstPhenomenon(cat.id);
  }

  protected override interactiveActors(): Actor[] {
    return [...this.cats];
  }

  // Princess Babi: visiting (her routine is here when `visits.babi`) or accompanying Luís.
  protected override createIndependentBabi(at: Point | null): Companionable | null {
    const placement = this.babiPlacement;
    if (!placement) return null;
    const babi = new Resident(this, { ...placement, ...(at ?? {}) }, this.nav, []);
    babi.sprite.depthBase = this.characterDepth;
    return babi;
  }

  protected override babiGreeting(): string | null {
    return this.companions.companion ? null : 'Oi, Guerreiro! Vim visitar você e os meninos.';
  }

  protected override babiActivityHandlers(): Readonly<Record<string, BabiActivityHandler>> {
    return {
      ...super.babiActivityHandlers(),
      shared_meal: () => this.diningTable(true),
      sit_together: () => this.sofa(),
      lie_together: () => this.lieTogether('luis_bed'),
    };
  }

  protected override async interact(interaction: Interaction): Promise<void> {
    const handler = this.handlers[interaction.id];
    if (handler) await handler(interaction);
    else await super.interact(interaction);
  }

  protected override onLeave(): void {
    this.audio.stop();
    this.tvAudio.stop();
    this.mirror?.destroy();
    super.onLeave();
  }

  // --- setup ---------------------------------------------------------------------------

  private createNpcs(): void {
    const placements = parseNpcObjects(this.tiled.objects(NPC_LAYER));
    this.babiPlacement = null;
    for (const placement of placements) {
      if (placement.behavior === 'cat' && isResidentCat(placement.characterId)) {
        const meows = CAT_MEOWS[placement.characterId as keyof typeof CAT_MEOWS] ?? ['Miau!'];
        this.spawnCat(placement, meows);
      } else if (placement.characterId === 'babi') {
        // Her visit spot: the CompanionManager decides whether she is here (never twice).
        this.babiPlacement = { ...placement, behavior: 'resident' };
      }
    }
    this.actors = [...this.cats];
  }

  private createHouseholdState(): void {
    const washer = this.zone('luis_washing_machine');
    if (washer) {
      const c = shapeCenter(washer.shape);
      this.washer = this.fx.icon('washer0', c.x, c.y, this.characterDepth - 1).setVisible(false);
      if (this.save.data.apartment.washerOn) this.setWasher(true);
    }
    const bowl = this.zone('cat_food_bowl');
    if (bowl) {
      const c = shapeCenter(bowl.shape);
      this.kibble = this.fx.icon('kibble', c.x, c.y, this.characterDepth - 1).setVisible(false);
      if (this.save.data.apartment.bowlFull) {
        this.kibble.setVisible(true);
        this.time.delayedCall(2500, () => this.callCatsToBowl());
      }
    }
  }

  /** At night the balcony gets darker and the string lights glow. */
  private createBalconyLight(): void {
    const balcony = this.world.locations.find((l) => l.id === 'sacada');
    if (!balcony || timeOfDay(new Date()) === 'day') return;
    const b = shapeBounds(balcony.shape);
    this.add
      .rectangle(b.x - TILE, b.y - TILE, b.width + TILE * 2, b.height + TILE, 0x1b2050, 0.28)
      .setOrigin(0)
      .setDepth(this.characterDepth + 40);
    for (let x = b.x + TILE * 2.5; x < b.x + b.width; x += TILE / 2) {
      const glow = this.add.circle(x, b.y - 9, 2, 0xf2c14e, 0.8).setDepth(this.characterDepth + 41);
      this.tweens.add({
        targets: glow,
        alpha: 0.35,
        yoyo: true,
        repeat: -1,
        duration: 700 + (x % 5) * 90,
      });
    }
  }

  // --- 1. wardrobe -----------------------------------------------------------------------

  private async wardrobe(): Promise<void> {
    this.hero.stopAndFace('left');
    await this.outfitMenu({ title: 'Guarda-roupa', preview: true });
    this.noteObservation('obs_guarda_roupa');
    await this.say(
      'Guarda-roupa',
      this.isVampire
        ? 'O agasalho preto de três listras. Os caninos estão afiados.'
        : 'Gorro branco, camiseta azul. Pronto para a aventura!',
    );
  }

  // --- 2. mirror (memory: mirror_photo) -----------------------------------------------

  private async mirrorInteraction(): Promise<void> {
    await this.say('Espelho', mirrorGreeting(this.isVampire));
    const choice = await this.choose(
      [
        { id: 'look', label: 'Olhar mais de perto' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Espelho' },
    );
    if (choice !== 'look') return;

    // Zoom into the mirror, dip to dark, then the close-up (UI is drawn unzoomed).
    const target = this.zoneCenter('luis_mirror');
    const [photo] = await Promise.all([
      loadImage(PERSONAL_MEDIA.mirrorPhoto),
      this.zoomInto({ x: target.x + 8, y: target.y }),
    ]);
    await this.mirror.open(photo);
    if (photo) {
      this.celebrateMemory('mirror_photo');
      if (this.isVampire) {
        await this.wait(500);
        await this.say('Luís', MIRROR_VAMPIRE_EPILOGUE);
      }
    } else {
      await this.say('Espelho', MIRROR_PLACEHOLDER);
    }
    await this.waitForButton(['a', 'b', 'start'], 'A: voltar');
    await this.mirror.close();
    this.followHero();
  }

  // --- 3. television ---------------------------------------------------------------------

  private async television(): Promise<void> {
    const items = [
      ...TV_PROGRAM_IDS.map((id) => ({ id, label: TV_PROGRAMS[id].menu })),
      { id: 'off', label: 'Desligar televisão' },
    ];
    const choice = await this.choose(items, { title: 'Televisão' });
    if (!choice) return;
    if (choice === 'off') {
      this.setTv(null);
      await this.say('Televisão', TV_OFF_LINE);
      return;
    }
    await this.watch(choice as TvProgramId);
  }

  private async watch(program: TvProgramId): Promise<void> {
    this.setTv(program);
    this.tv.show(program);
    if (program === 'music' && !this.tvAudio.playing) {
      const result = await this.tvAudio.play(TV_MUSIC_SONG.url, this.gameAudio.recordingVolume);
      if (result === 'playing') {
        await this.say(
          TV_PROGRAMS.music.title,
          `Tocando: ${TV_MUSIC_SONG.title} (${TV_MUSIC_SONG.artist}).`,
        );
      }
    }
    await this.waitForButtonOr(3200, ['a', 'b'], 'A: continuar');
    this.tv.hide();
    const sharing = this.babi?.sprite.pose === 'sit' && this.hero.pose === 'sit';
    if (sharing && program === 'adventure' && (await this.adventureTalk())) return;
    await this.say(
      'Luís',
      sharing ? TV_SHARED_LINE : tvReaction(program, this.isVampire, Math.random()),
    );
  }

  /**
   * Hora de Aventura on the sofa with Babi, the first time: who would each of them be?
   * Unlocks her Rainha Gelada outfit. False when already seen (the usual line plays instead).
   */
  private async adventureTalk(): Promise<boolean> {
    const t = TV_ADVENTURE_TALK;
    if (this.save.data.npcs[t.npcId]?.conversations.includes(t.conversationId)) return false;
    for (const line of t.lines) await this.say(line.speaker, line.text);
    if (this.babi) this.fx.hearts(this.babi.sprite.x, this.babi.sprite.y - 14, 3);
    this.fx.hearts(this.hero.x, this.hero.y - 14, 3);
    await this.say('', t.laugh);
    this.save.update((d) => {
      completeConversation(d, t.npcId, t.conversationId);
    });
    this.toast.show(t.unlockTitle, t.unlockName);
    return true;
  }

  /** The TV light spilling over the living room (stays while the TV is on). */
  private setTv(program: TvProgramId | null): void {
    this.tvProgram = program;
    if (program !== 'music') this.tvAudio.stop(); // another channel, or the TV is off
    this.tvGlowTween?.stop();
    this.tvGlow?.destroy();
    this.tvGlow = undefined;
    if (!program) return;
    const tv = this.zone('luis_television');
    if (!tv) return;
    const b = shapeBounds(tv.shape);
    const g = this.add.graphics().setDepth(this.characterDepth - 1);
    const color = TV_PROGRAMS[program].glow;
    for (let i = 0; i < 4; i++) {
      g.fillStyle(color, 0.16 - i * 0.03).fillRect(
        b.x - (i + 1) * 14,
        b.y + 8 - i * 3,
        (i + 1) * 14,
        b.height - 16 + i * 6,
      );
    }
    g.fillStyle(color, 0.7).fillRect(b.x + 2, b.y + 13, 3, b.height - 26);
    this.tvGlow = g;
    this.tvGlowTween = this.tweens.add({
      targets: g,
      alpha: 0.55,
      yoyo: true,
      repeat: -1,
      duration: 260,
      ease: 'Stepped',
    });
  }

  // --- 4. sofa ---------------------------------------------------------------------------

  private async sofa(): Promise<void> {
    const seat = seatFor(this.seats, 'luis_sofa', 'luis');
    if (!seat) return;
    const back = { x: this.hero.x, y: this.hero.y };
    await this.seat(this.hero, seat);

    // Babi (when visiting) sits beside him; the nearest cat comes to curl up on the sofa.
    const babiSeat = seatFor(this.seats, 'luis_sofa', 'babi');
    const babiBack = this.babi ? { x: this.babi.sprite.x, y: this.babi.sprite.y } : null;
    this.babi?.hold();
    if (this.babi && babiSeat) await this.seat(this.babi.sprite, babiSeat);
    const spot =
      spotsNear(this.catSpots, 'sofa').find((s) => s.onFurniture) ??
      spotsNear(this.catSpots, 'sofa')[0];
    const cat = this.nearestCats(seat)[0];
    if (cat && spot)
      cat.goTo({ ...spot, facing: 'right' }, 'rest', 15000, () =>
        this.fx.hearts(spot.x, spot.y - 12, 2),
      );

    await this.say(
      'Luís',
      this.tvProgram ? 'Ahh... o sofá e uma boa programação.' : 'Ahh... o melhor lugar da casa.',
    );
    if (cat && spot) await this.registerFirstPhenomenon(cat.id);
    for (;;) {
      const button = await this.waitForButton(['a', 'b', 'start'], 'A: opções  B: levantar');
      if (button !== 'a') break;
      const choice = await this.choose(
        [
          { id: 'tv', label: this.tvProgram ? 'Mudar de canal' : 'Ligar a televisão' },
          { id: 'up', label: 'Levantar' },
        ],
        { title: 'Sofá' },
      );
      if (choice === 'up') break;
      if (choice === 'tv') {
        const program = await this.choose(
          TV_PROGRAM_IDS.map((id) => ({ id, label: TV_PROGRAMS[id].title })),
          { title: 'Canal' },
        );
        if (program) await this.watch(program as TvProgramId);
      }
    }
    if (this.babi && babiBack) await this.standUp(this.babi.sprite, babiBack, 'left');
    this.babi?.release();
    await this.standUp(this.hero, back, 'right');
  }

  // --- 5. bed ----------------------------------------------------------------------------

  private async bed(): Promise<void> {
    const choice = await this.choose(
      [
        { id: 'rest', label: 'Descansar' },
        { id: 'sleep', label: 'Dormir' },
        ...(this.babi ? [{ id: 'together', label: LIE_TOGETHER.bedOption }] : []),
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Cama' },
    );
    if (choice === 'together') {
      await this.lieTogether('luis_bed');
      return;
    }
    if (choice !== 'rest' && choice !== 'sleep') return;
    const seat = seatFor(this.seats, 'luis_bed', 'luis');
    if (!seat) return;
    const back = { x: this.hero.x, y: this.hero.y };
    const facing = this.hero.facing;
    // Sleeping (not a nap) is done inside his sleeping bag.
    let untuck: (() => void) | undefined;
    await this.seat(this.hero, seat, () => {
      if (choice === 'sleep') untuck = this.tuckIn();
    });
    const stopZ = this.fx.zzz(
      () => ({ x: this.hero.x, y: this.hero.y - 12 }),
      choice === 'sleep' ? 800 : 1300,
    );

    // A nearby cat comes to curl up at his feet.
    const spot = spotsNear(this.catSpots, 'bed', 'sleep')[0];
    const cat = this.nearestCats(seat, TILE * 10)[0];
    if (cat && spot) cat.goTo({ ...spot, facing: 'left' }, 'sleep', 20000);

    if (choice === 'rest') {
      await this.waitForButtonOr(3500, ['a', 'b'], 'A: levantar');
      stopZ();
      await this.standUp(this.hero, back, facing);
      await this.say('Luís', 'Um cochilo rápido. Energia renovada!');
      return;
    }

    const night = this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, 0x10122a, 1)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(650)
      .setAlpha(0);
    this.tweens.add({ targets: night, alpha: 0.55, duration: 900 });
    for (;;) {
      await this.waitForButton(['a', 'b', 'start'], 'A: acordar');
      const up = await this.choose(
        [
          { id: 'up', label: 'Levantar' },
          { id: 'more', label: 'Dormir mais um pouco' },
        ],
        { title: 'Cama' },
      );
      if (up !== 'more') break;
    }
    stopZ();
    this.tweens.add({ targets: night, alpha: 0, duration: 500, onComplete: () => night.destroy() });
    await this.standUp(this.hero, back, facing, untuck);
    await this.say('Luís', 'Bom dia, apartamento!');
  }

  // --- 6. shower (memory: shower_song) -----------------------------------------------------

  private async shower(): Promise<void> {
    const choice = await this.choose(
      [
        { id: 'bath', label: 'Tomar banho' },
        { id: 'sing', label: 'Cantar no chuveiro' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Chuveiro' },
    );
    if (choice !== 'bath' && choice !== 'sing') return;

    const zone = this.zone('luis_shower');
    if (!zone) return;
    const area = shapeBounds(zone.shape);
    const back = { x: this.hero.x, y: this.hero.y };
    const facing = this.hero.facing;
    const inside = { x: area.x + area.width / 2 + 2, y: area.y + area.height / 2 + 6 };
    // Clothes off inside the shower, on again on the way out (a mosaic keeps it PG).
    let dress: () => void = () => undefined;
    await this.seat(
      this.hero,
      {
        ...inside,
        id: 'shower',
        facing: 'down',
        pose: 'stand',
        occupant: 'luis',
        interactionId: 'luis_shower',
      },
      () => (dress = this.undress()),
    );
    (this.hero.body as Phaser.Physics.Arcade.Body).enable = false;
    try {
      await this.showerTime(choice, inside, area);
    } finally {
      await this.standUp(this.hero, back, facing, dress);
    }
    await this.say(
      'Luís',
      choice === 'bath'
        ? 'Banho tomado. Cheirinho de guerreiro limpo.'
        : 'Os vizinhos com certeza adoraram.',
    );
  }

  private async showerTime(
    choice: 'bath' | 'sing',
    inside: Point,
    area: { x: number; y: number; width: number; height: number },
  ): Promise<void> {
    const stopWater = this.fx.shower(
      'drop',
      { x: area.x + 6, y: area.y + 6, width: area.width - 8, height: area.height - 10 },
      70,
    );

    if (choice === 'bath') {
      const stopBubbles = this.fx.shower(
        'bubble',
        { x: inside.x - 10, y: inside.y - 28, width: 20, height: 20 },
        260,
        'up',
      );
      await this.waitForButtonOr(2600, ['a', 'b']);
      stopBubbles();
      stopWater();
      return;
    }

    // Singing: bob from side to side with notes flying, and play the real recording.
    const stopNotes = this.fx.notes(() => ({ x: this.hero.x, y: this.hero.y - 26 }));
    const sway = this.tweens.add({
      targets: this.hero,
      x: inside.x + 2,
      yoyo: true,
      repeat: -1,
      duration: 260,
      ease: 'Sine.InOut',
    });
    const turn = this.time.addEvent({
      delay: 520,
      loop: true,
      callback: () => this.hero.stopAndFace(this.hero.facing === 'left' ? 'right' : 'left'),
    });
    await this.singSong('Chuveiro');
    turn.remove();
    sway.stop();
    stopNotes();
    stopWater();
  }

  /** Luís asleep in his sleeping bag (the bag has his face): replaces the lying sprite.
   * Returns the call that takes him out of it. */
  private tuckIn(): () => void {
    const bag = this.add
      .image(this.hero.x - 8, this.hero.y - this.hero.definition.frameHeight, SLEEPING_BAG.key)
      .setOrigin(0)
      .setDepth(this.hero.depth);
    this.hero.setVisible(false);
    return () => {
      bag.destroy();
      this.hero.setVisible(true);
    };
  }

  /** No clothes in the shower, with a pixel mosaic over his hips that follows him.
   * Returns the call that dresses him again in the outfit he had on. */
  private undress(): () => void {
    const outfit = this.hero.outfit.id;
    this.hero.setOutfit('shower');
    const censor = this.add.graphics();
    const draw = () => {
      censor.clear();
      for (let y = -8; y < -2; y += 2) {
        for (let x = -5; x < 5; x += 2) {
          censor.fillStyle(Phaser.Utils.Array.GetRandom(CENSOR_COLORS), 1).fillRect(x, y, 2, 2);
        }
      }
    };
    const follow = () =>
      censor
        .setPosition(Math.round(this.hero.x), Math.round(this.hero.y))
        .setDepth(this.hero.depth + 0.001)
        .setAlpha(this.hero.alpha);
    draw();
    follow();
    const shimmer = this.time.addEvent({ delay: 220, loop: true, callback: draw });
    this.events.on(Phaser.Scenes.Events.POST_UPDATE, follow);
    return () => {
      this.events.off(Phaser.Scenes.Events.POST_UPDATE, follow);
      shimmer.remove();
      censor.destroy();
      this.hero.setOutfit(outfit);
    };
  }

  // --- 6b. guitar (memory: shower_song, "All Gummed Up Inside") ----------------------------

  private async guitar(): Promise<void> {
    const choice = await this.choose(
      [
        { id: 'play', label: 'Tocar e cantar' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Violão' },
    );
    if (choice !== 'play') return;
    const zone = this.zone('luis_guitar');
    if (zone) this.hero.stopAndFace(this.hero.x > shapeBounds(zone.shape).x + 16 ? 'left' : 'up');
    const stopNotes = this.fx.notes(() => ({ x: this.hero.x, y: this.hero.y - 26 }));
    const restY = this.hero.y;
    const strum = this.tweens.add({
      targets: this.hero,
      y: restY - 1,
      yoyo: true,
      repeat: -1,
      duration: 220,
      ease: 'Sine.InOut',
    });
    await this.singSong('Violão');
    strum.stop();
    this.hero.y = restY;
    stopNotes();
    await this.say('Luís', 'Valeu, valeu! Obrigado, Residencial Up Club!');
  }

  /**
   * Plays Luís's real recording ("All Gummed Up Inside") and reveals its memory. The
   * recording has the audio focus: discovery jingles wait until it ends. A stops it.
   */
  private async singSong(title: string): Promise<void> {
    const releaseFocus = this.gameAudio.claimFocus();
    this.tvAudio.stop(); // Luís sings: the music video goes quiet
    const result = await this.audio.play(PERSONAL_MEDIA.luisSong, this.gameAudio.recordingVolume);
    if (result === 'playing') {
      this.celebrateMemory('shower_song');
      await this.waitForButtonOr(this.audio.ended(), ['a', 'b', 'start'], 'A: parar');
    } else {
      await this.say(
        title,
        result === 'missing'
          ? 'Luís limpa a garganta... mas a gravação ainda não está aqui. (Coloque all-gummed-up-inside.mp3 em personal/memories.)'
          : 'Luís limpa a garganta... mas o navegador bloqueou o som. Tente de novo.',
      );
    }
    this.audio.stop();
    releaseFocus();
  }

  // --- 7. fridge ---------------------------------------------------------------------------

  private async openFridge(): Promise<void> {
    this.fridge.open();
    await this.modalView((button) => {
      const result = this.fridge.press(button);
      if (result === 'select' && this.fridge.current === 'cat_food') {
        for (const cat of this.cats) cat.follow(this.hero, 5000);
      }
      return result !== 'close';
    });
    this.fridge.close();
    await this.takeKitchenIngredients('luis_apartment', 'Geladeira');
  }

  // --- 8. stove -------------------------------------------------------------------------------

  private async stove(): Promise<void> {
    const choice = await this.choose(
      [
        { id: 'cook', label: 'Cozinhar uma receita' },
        { id: 'recipes', label: 'Livro de receitas' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Fogão' },
    );
    if (choice === 'cook' || choice === 'recipes') {
      await this.startCooking({
        kitchenId: 'luis_apartment',
        mode: choice === 'cook' ? 'cook' : 'browse',
      });
    }
  }

  // --- 9. dining table ---------------------------------------------------------------------

  /** `dinner`: Babi was invited ("Quer jantar comigo?"), the meal starts right away. */
  private async diningTable(dinner = false): Promise<void> {
    const seat = seatFor(this.seats, 'luis_dining_table', 'luis');
    if (!seat) return;
    if (!dinner) {
      const choice = await this.choose(
        [
          { id: 'sit', label: 'Sentar' },
          { id: 'leave', label: 'Sair' },
        ],
        { title: 'Mesa de jantar' },
      );
      if (choice !== 'sit') return;
    }
    const back = this.tileFeet(Math.floor(seat.x / TILE) - 1, Math.floor(seat.y / TILE));
    await this.seat(this.hero, seat);
    const babiSeat = seatFor(this.seats, 'luis_dining_table', 'babi');
    const babiBack = this.babi ? { x: this.babi.sprite.x, y: this.babi.sprite.y } : null;
    this.babi?.hold();
    if (this.babi && babiSeat) await this.seat(this.babi.sprite, babiSeat);

    const onTable = { x: seat.x + 14, y: seat.y - 8 };
    const share = () =>
      this.shareMealWithBabi(() => [
        this.fx.icon('plate', onTable.x, onTable.y - 4),
        this.fx.icon('plate', onTable.x, onTable.y + 4),
      ]);
    if (dinner && this.babi) await share();
    for (;;) {
      const action = await this.choose(
        [
          ...(this.babi && preparedMeals(this.save.data).length
            ? [{ id: 'share', label: SHARED_MEAL.invite }]
            : []),
          { id: 'eat', label: 'Comer algo' },
          { id: 'drink', label: 'Beber algo' },
          ...(this.babi ? [{ id: 'talk', label: 'Conversar com a Babi' }] : []),
          { id: 'up', label: 'Levantar' },
        ],
        { title: 'Mesa' },
      );
      if (!action || action === 'up') break;
      if (action === 'share') {
        await share();
      } else if (action === 'eat') {
        const plate = this.fx.icon('plate', onTable.x, onTable.y);
        await this.wait(900);
        await this.say('Luís', 'Arroz, feijão e um ovo frito. Comida de verdade.');
        plate.destroy();
      } else if (action === 'drink') {
        const glass = this.fx.icon(
          this.isVampire ? 'wine_glass' : 'water_glass',
          onTable.x,
          onTable.y,
        );
        await this.wait(700);
        await this.say(
          'Luís',
          this.isVampire
            ? 'Uma taça de vinho tinto. Bem vampiresco.'
            : 'Um copo de água gelada. Hidratação é tudo.',
        );
        glass.destroy();
      } else if (action === 'talk') {
        await this.say('Princesa Babi', 'Essa mesa já ouviu tantas conversas boas...');
      }
    }
    if (this.babi && babiBack) await this.standUp(this.babi.sprite, babiBack, 'left');
    this.babi?.release();
    await this.standUp(this.hero, back, 'right');
  }

  // --- 10. cat food bowl -------------------------------------------------------------------

  private async foodBowl(): Promise<void> {
    if (this.save.data.apartment.bowlFull) {
      await this.say('Pote de ração', 'O pote já está cheio. Tocheco e Virgílio agradecem.');
      return;
    }
    const choice = await this.choose(
      [
        { id: 'fill', label: 'Encher o pote' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Pote de ração' },
    );
    if (choice !== 'fill') return;
    await this.pourKibble(this.zoneCenter('cat_food_bowl'));
    this.kibble?.setVisible(true);
    this.save.update((d) => {
      d.apartment.bowlFull = true;
    });
    this.callCatsToBowl();
    await this.say('Luís', 'Hora do rango, meninos!');
    this.noteObservation('obs_tigela');
  }

  /** Both cats run to the bowl, eat, show some love, and the bowl is empty again. */
  private callCatsToBowl(): void {
    const spots = spotsNear(this.catSpots, 'bowl', 'eat');
    const bowl = this.zoneCenter('cat_food_bowl');
    let eating = 0;
    this.cats.forEach((cat, i) => {
      const spot = spots[i % Math.max(1, spots.length)];
      if (!spot) return;
      eating += 1;
      const facing = spot.x < bowl.x ? 'right' : 'left';
      cat.goTo({ ...spot, facing }, 'eat', 5000, () => {
        this.fx.hearts(cat.sprite.x, cat.sprite.y - 12, 2);
        this.time.delayedCall(4800, () => {
          this.fx.hearts(cat.sprite.x, cat.sprite.y - 14, 3);
          eating -= 1;
          if (eating === 0) {
            this.kibble?.setVisible(false);
            this.save.update((d) => {
              d.apartment.bowlFull = false;
            });
          }
        });
      });
    });
  }

  // --- 11. litter box -------------------------------------------------------------------------

  private async litterBox(): Promise<void> {
    const choice = await this.choose(
      [
        { id: 'clean', label: 'Limpar a caixa' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Caixa de areia' },
    );
    if (choice !== 'clean') return;
    const c = this.zoneCenter('cat_litter_box');
    await this.scoopLitter(c);
    this.save.update((d) => {
      d.apartment.litterCleaned += 1;
    });
    await this.say('Caixa de areia', LITTER_DONE);
    this.celebrateAchievement('litter_box_guardian');
    // Both homes' boxes cleaned (Sirius's too): the bigger title.
    if (this.save.data.babiApartment.litterCleaned > 0) {
      this.celebrateAchievement('litter_boxes_guardian');
    }
    const cat = this.nearestCats(c)[0];
    if (cat) {
      this.fx.hearts(cat.sprite.x, cat.sprite.y - 12, 3);
      this.fx.speech(cat.sprite, 'Miau! ♥');
    }
  }

  // --- 12. washing machine ----------------------------------------------------------------

  private setWasher(on: boolean): void {
    if (!this.washer) return;
    this.washer.setVisible(on);
    if (on) this.washer.play('apt-washer-spin');
    else this.washer.stop();
  }

  private async washingMachine(): Promise<void> {
    const on = this.save.data.apartment.washerOn;
    const choice = await this.choose(
      [
        { id: 'toggle', label: on ? 'Desligar' : 'Ligar' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Máquina de lavar' },
    );
    if (choice !== 'toggle') return;
    this.setWasher(!on);
    this.save.update((d) => {
      d.apartment.washerOn = !on;
    });
    if (!on && this.washer) {
      this.tweens.add({
        targets: this.washer,
        x: this.washer.x + 1,
        yoyo: true,
        repeat: 5,
        duration: 60,
      });
    }
    await this.say(
      'Máquina de lavar',
      on
        ? 'A máquina para. Silêncio na cozinha.'
        : (Phaser.Utils.Array.GetRandom([...WASHER_LINES]) as string),
    );
  }

  // --- 13. sink ---------------------------------------------------------------------------------

  private async sink(): Promise<void> {
    const choice = await this.choose(
      [
        { id: 'wash', label: 'Lavar a louça' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Pia' },
    );
    if (choice !== 'wash') return;
    const zone = this.zone('luis_sink');
    if (!zone) return;
    const b = shapeBounds(zone.shape);
    const stopBubbles = this.fx.shower(
      'bubble',
      { x: b.x + 4, y: b.y - 10, width: b.width - 8, height: 16 },
      140,
      'up',
    );
    const stopDrops = this.fx.shower(
      'drop',
      { x: b.x + b.width / 2 - 3, y: b.y - 6, width: 6, height: 10 },
      120,
    );
    await this.waitForButtonOr(2000, ['a', 'b']);
    stopBubbles();
    stopDrops();
    this.save.update((d) => {
      d.apartment.dishesWashed += 1;
    });
    await this.say('Pia', SINK_DONE);
    this.celebrateAchievement('dish_warrior');
  }

  // --- 14. toilet --------------------------------------------------------------------------------

  private async toilet(): Promise<void> {
    const choice = await this.choose(
      [
        { id: 'use', label: 'Usar o banheiro' },
        { id: 'flush', label: 'Dar descarga' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Vaso sanitário' },
    );
    if (choice === 'use') {
      const curtain = this.add
        .rectangle(0, 0, this.scale.width, this.scale.height, 0x000000, 1)
        .setOrigin(0)
        .setScrollFactor(0)
        .setDepth(650)
        .setAlpha(0);
      this.tweens.add({ targets: curtain, alpha: 1, duration: 300 });
      await this.wait(400);
      await this.say('...', TOILET_LINES.use);
      this.tweens.add({
        targets: curtain,
        alpha: 0,
        duration: 300,
        onComplete: () => curtain.destroy(),
      });
      await this.flush();
    } else if (choice === 'flush') {
      await this.flush();
    }
  }

  private async flush(): Promise<void> {
    const c = this.zoneCenter('luis_toilet');
    const stop = this.fx.loop(90, () =>
      this.fx.float('drop', c.x + Phaser.Math.Between(-4, 2), c.y, { rise: 6, duration: 400 }),
    );
    await this.wait(800);
    stop();
    await this.say('Vaso sanitário', TOILET_LINES.flush);
  }

  // --- 15. balcony -------------------------------------------------------------------------

  private async balcony(): Promise<void> {
    const when = timeOfDay(new Date());
    // Tocheco's corner, once the Catedex knows he rests here (docs/discoveries.md).
    const corner = this.discoveryOption(SPOTS.luisBalcony);
    const choice = await this.choose(
      [
        { id: 'sky', label: 'Observar o céu' },
        { id: 'cats', label: 'Chamar os gatos' },
        ...(corner ? [{ id: 'corner', label: corner.label ?? corner.id }] : []),
        { id: 'smoke', label: SMOKE_TEXT.menu },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Sacada' },
    );
    if (choice === 'smoke') return this.smoke();
    if (choice === 'corner') return this.tochecoCorner();
    if (choice === 'sky') {
      this.hero.stopAndFace('up');
      const p = { x: this.hero.x, y: this.hero.y - 40 };
      if (when === 'day') this.fx.float('sun', p.x, p.y, { rise: 10, duration: 2200 });
      else {
        this.fx.float('moon', p.x, p.y, { rise: 10, duration: 2200 });
        for (let i = 0; i < 4; i++) {
          this.fx.float(
            'star',
            p.x + Phaser.Math.Between(-40, 40),
            p.y + Phaser.Math.Between(-6, 10),
            { rise: 4, duration: 1800, delay: i * 200 },
          );
        }
      }
      await this.wait(700);
      await this.say('Sacada', BALCONY_LINES[when].sky);
      this.noteObservation('obs_sacada');
    } else if (choice === 'cats') {
      const spots = spotsNear(this.catSpots, 'balcony');
      this.cats.forEach((cat, i) => {
        const spot = spots[i] ?? {
          x: this.hero.x + (i ? 18 : -18),
          y: this.hero.y,
          onFurniture: false,
        };
        cat.goTo({ ...spot, x: spot.x + i * 14 }, 'rest', 12000, () =>
          this.fx.hearts(cat.sprite.x, cat.sprite.y - 12, 2),
        );
      });
      await this.say('Luís', 'Psss psss psss! Tocheco! Virgílio!');
    }
  }

  /** "Sentar no cantinho do Tocheco": Luís sits, Tocheco (if he is home) comes and rests. */
  private async tochecoCorner(): Promise<void> {
    const seat = seatFor(this.seats, 'luis_balcony', 'luis');
    if (seat) this.hero.setPosition(seat.x, seat.y);
    this.hero.stopAndFace('up');
    const tocheco = this.cats.find((c) => c.id === 'tocheco');
    const spot = spotsNear(this.catSpots, 'balcony')[0];
    if (tocheco && spot) {
      tocheco.goTo(spot, 'rest', 12000, () =>
        this.fx.hearts(tocheco.sprite.x, tocheco.sprite.y - 12, 2),
      );
    }
    await this.discoveryAt(SPOTS.luisBalcony, { names: { place: 'Sacada' } });
  }

  /** "Fumar um cigarro": the first time, the memory `beijo_tabaco` (its photo) opens. */
  private async smoke(): Promise<void> {
    const seat = seatFor(this.seats, 'luis_balcony', 'luis');
    if (seat) this.hero.setPosition(seat.x, seat.y);
    this.hero.stopAndFace('up');
    const babiSeat = seatFor(this.seats, 'luis_balcony', 'babi');
    const withBabi = Boolean(this.babi && babiSeat);
    if (this.babi && babiSeat) {
      this.babi.hold();
      this.babi.sprite.setPosition(babiSeat.x, babiSeat.y);
      this.babi.sprite.stopAndFace('up');
    }
    try {
      await this.say(SMOKE_TEXT.title, SMOKE_TEXT.takeCase);
      if (!this.save.isMemoryDiscovered('beijo_tabaco')) await this.rememberMoment('beijo_tabaco');
      // The lighter: a small spark by his hand, then the smoke rises.
      const hand = { x: this.hero.x + 5, y: this.hero.y - 10 };
      this.fx.float('sparkle', hand.x, hand.y, { rise: 2, duration: 500 });
      await this.wait(500);
      const timer = this.time.addEvent({
        delay: 700,
        loop: true,
        callback: () => this.smokePuff(hand.x, hand.y),
      });
      await this.say(SMOKE_TEXT.title, withBabi ? SMOKE_TEXT.lightWithBabi : SMOKE_TEXT.light);
      await this.waitForButtonOr(3500, ['a', 'b']);
      timer.remove();
      await this.say(SMOKE_TEXT.title, SMOKE_TEXT.end);
    } finally {
      this.babi?.release();
    }
  }

  /** One puff: a pale circle that grows, drifts sideways and fades (Luís is by the top wall). */
  private smokePuff(x: number, y: number): void {
    const puff = this.add.circle(x, y, 2, 0xe4e1dc, 0.85).setDepth(this.hero.depth + 1);
    this.tweens.add({
      targets: puff,
      x: x + Phaser.Math.Between(8, 16),
      y: y - Phaser.Math.Between(6, 10),
      scale: 2.4,
      alpha: 0,
      duration: 2000,
      ease: 'Sine.Out',
      onComplete: () => puff.destroy(),
    });
  }
}
