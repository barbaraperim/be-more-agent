import Phaser from 'phaser';
import { LIE_TOGETHER } from '../affection/content';
import { SPOTS } from '../discoveries/content';
import { CAT_MEOWS, PERSONAL_MEDIA, timeOfDay } from '../apartment/content';
import { SHARED_MEAL } from '../cooking/content';
import { preparedMeals } from '../cooking/service';
import { LocalAudio, loadImage } from '../apartment/media';
import { seatFor, spotsNear, type Seat } from '../apartment/model';
import { FridgeView, PhotoCloseup } from '../apartment/views';
import {
  ARM_OFFSET,
  BABI_AT_HOME,
  BABI_AUDIO,
  BABI_COMPANY,
  BABI_FRIDGE_ITEMS,
  BABI_FRIDGE_ITEM_IDS,
  BABI_IMAGES,
  BABI_LAYERS,
  BABI_MAP,
  BABI_MAP_ID,
  BABI_MUSIC,
  BABI_NAME,
  BABI_SHEETS,
  BABI_TALK,
  type BabiHomeLine,
  BABI_STYLE,
  BALCONY_MUSIC,
  BALCONY_PLANTS,
  BED_LINES,
  BOOKSHELF,
  CABARET_LINE,
  CABARET_MESSAGE,
  CABARET_PLACEHOLDER,
  COFFEE_LINES,
  COMPUTER_LINES,
  COUNTER_CEVICHE,
  FAN_LINE,
  FAN_MESSAGE,
  FAN_PLACEHOLDER,
  GI,
  GI_QUEST,
  GI_TALK,
  drawGiQuiz,
  LITTER_LINE,
  LIVING_BALCONY_LINES,
  OFFICE_NOTES_LINE,
  PLATTER_OFFSET,
  PRIVACY_LINE,
  PRIVATE_BALCONY_LINES,
  RECORDS,
  RECORD_LINES,
  SIRIUS_APPROVAL,
  SIRIUS_ASSESS,
  SIRIUS_BOWL,
  SIRIUS_MEOWS,
  WARDROBE_LINE,
  babiFxFrame,
  isRoomPrivate,
  recordById,
  type RecordDefinition,
} from '../babi/content';
import { parseNpcSpots, parsePrivateRooms, type NpcSpot, type PrivateRoom } from '../babi/model';
import { CodeEditorView } from '../babi/views';
import { activityById, completeActivity } from '../companions/activities';
import { trackById } from '../rhythm/tracks';
import { NPC_LAYER, parseNpcObjects, type NpcPlacement } from '../characters/npcs';
import type { Cat } from '../entities/Cat';
import type { Companionable } from '../entities/Companionable';
import { Resident } from '../entities/Resident';
import { completeEvent, completeObjective, completeQuest, startQuest } from '../state/actions';
import { FRIEND_EVENTS } from '../cartography/content';
import { shapeBounds, type Direction, type Interaction, type Point } from '../overworld/world';
import type { AmbientLoop } from '../worldmap/audio';
import { ANOMALY_TEXT } from '../anomalies/content';
import { dueAnomaly } from '../anomalies/model';
import { fragments } from '../anomalies/fx';
import type { Actor, BabiActivityHandler } from './ExplorationScene';
import { HomeScene, TILE } from './HomeScene';

type PlayerState = 'empty' | 'loaded' | 'playing' | 'paused';
const VINYL_ANIM = 'babi-vinyl-spin';

/**
 * Princess Babi's apartment (`babi_apartment_interior`), reached through the Golden Park
 * door. Every interaction in the Tiled `Interactive` layer has a handler below, keyed by its
 * `interactionId`. Sirius lives here; Babi moves between her favourite spots (`NpcSpots`).
 */
export class BabiApartmentScene extends HomeScene {
  private sirius: Cat | null = null;
  private gi: Resident | null = null;
  /** Her `NpcSpots` (sofa, bookshelf, record player...), for her routine and activities. */
  private ownSpots: NpcSpot[] = [];
  private babiPlacement: NpcPlacement | null = null;
  private readonly audio = new LocalAudio();
  private fan!: PhotoCloseup;
  private cover!: PhotoCloseup;
  private editor!: CodeEditorView;
  private fridge!: FridgeView;
  private kibble?: Phaser.GameObjects.Sprite;
  private privateRooms: PrivateRoom[] = [];
  private privacyCooldown = 0;
  private siriusMet = false;
  private coffeeReady = false;
  private talkIndex = 0;
  // record player
  private playerState: PlayerState = 'empty';
  private record: RecordDefinition | null = null;
  private vinyl?: Phaser.GameObjects.Sprite;
  private arm?: Phaser.GameObjects.Sprite;
  private stopNotes?: () => void;
  private crackle: AmbientLoop | null = null;
  private recordSound: Phaser.Sound.BaseSound | null = null;
  /** The record was playing when a minigame started (it plays again after). */
  private resumeAfterMinigame = false;
  private releaseFocus?: () => void;

  private readonly handlers: Record<string, (i: Interaction) => Promise<void>> = {
    babi_record_player: () => this.recordPlayer(),
    babi_cabaret_vinyl: () => this.cabaretVinyl(),
    babi_bookshelf: () => this.bookshelf(),
    babi_sofa: () => this.sofa(),
    babi_living_room_balcony: () => this.livingBalcony(),
    babi_computer: () => this.computer(),
    babi_office_notes: () => this.say('Anotações', OFFICE_NOTES_LINE),
    babi_klimt_fan: () => this.klimtFan(),
    babi_bed: () => this.bed(),
    babi_wardrobe: () => this.wardrobe(),
    sirius_food_bowl: () => this.foodBowl(),
    sirius_litter_box: () => this.litterBox(),
    babi_private_balcony: () => this.privateBalcony(),
    babi_fridge: () => this.openFridge(),
    babi_coffee: () => this.coffee(),
    babi_stove: () => this.stove(),
    babi_counter: () => this.say('Bancada', [...COUNTER_CEVICHE]),
  };

  constructor() {
    super({
      key: BABI_MAP_ID,
      map: BABI_MAP,
      layers: { collisions: 'Collisions', belowPlayer: 'Decorations' },
      objectLayers: {
        locations: 'Rooms',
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
    for (const sheet of [BABI_SHEETS.fx, BABI_SHEETS.fridge]) {
      this.load.spritesheet(sheet.key, sheet.url, {
        frameWidth: sheet.frameWidth,
        frameHeight: sheet.frameHeight,
      });
    }
    for (const image of Object.values(BABI_IMAGES)) this.load.image(image.key, image.url);
    for (const sound of Object.values(BABI_AUDIO)) {
      if (!this.cache.audio.exists(sound.key)) this.load.audio(sound.key, sound.url);
    }
  }

  protected override createContent(): void {
    this.setupHome();
    this.resetState();
    this.fan = new PhotoCloseup(this, this.fx, {
      frameKey: BABI_IMAGES.fanFrame.key,
      hole: { w: BABI_IMAGES.fanCloseup.w, h: BABI_IMAGES.fanCloseup.h },
      round: false,
      glass: 0x5a2537,
      ariaLabel: 'Foto do leque de Klimt',
      placeholderKey: BABI_IMAGES.fanCloseup.key,
      particles: { frames: ['sparkle', 'star', 'sparkle'], tint: 0xf4d27a },
      centerY: 100,
    });
    this.cover = new PhotoCloseup(this, this.fx, {
      frameKey: BABI_IMAGES.coverFrame.key,
      hole: { w: BABI_IMAGES.coverCloseup.w, h: BABI_IMAGES.coverCloseup.h },
      round: false,
      glass: 0x231f25,
      ariaLabel: 'Foto do disco de Cabaret',
      placeholderKey: BABI_IMAGES.coverCloseup.key,
      particles: { frames: ['sparkle', 'heart', 'sparkle'], tint: 0xe0569a },
      centerY: 100,
    });
    this.editor = new CodeEditorView(this);
    this.fridge = new FridgeView(this, {
      title: 'Geladeira',
      items: BABI_FRIDGE_ITEM_IDS.map((id) => ({ id, ...BABI_FRIDGE_ITEMS[id] })),
      sheetKey: BABI_SHEETS.fridge.key,
    });
    if (!this.anims.exists(VINYL_ANIM)) {
      this.anims.create({
        key: VINYL_ANIM,
        frames: [0, 1, 2, 3].map((i) => ({
          key: BABI_SHEETS.fx.key,
          frame: babiFxFrame(`vinyl${i}` as 'vinyl0'),
        })),
        frameRate: 9,
        repeat: -1,
      });
    }

    this.createPrivacy();
    this.createCharacters();
    this.createRecordPlayer();
    this.createBowl();
    this.createBalconyNight();
    this.showBanner('Apartamento da Princesa Babi', 'Golden Park', true);
    this.time.delayedCall(2600, () => this.offerGiQuest());
  }

  private resetState(): void {
    this.sirius = null;
    this.gi = null;
    this.ownSpots = [];
    this.babiPlacement = null;
    this.privacyCooldown = 0;
    this.siriusMet = false;
    this.coffeeReady = false;
    this.playerState = 'empty';
    this.record = null;
    this.crackle = null;
    this.recordSound = null;
    this.resumeAfterMinigame = false;
    this.stopNotes = undefined;
    this.releaseFocus = undefined;
  }

  protected override interactiveActors(): Actor[] {
    return [...this.cats, ...(this.gi ? [this.gi] : [])];
  }

  protected override async interactWithActor(actor: Actor): Promise<void> {
    if (actor === this.gi) {
      await this.talkToGi();
      return;
    }
    await super.interactWithActor?.(actor);
  }

  // --- side quest "Conquistar a Gi" (babi/content.ts GI_QUEST) ---------------------------

  private giQuestStatus(): string | undefined {
    return this.save.data.quests[GI_QUEST.id]?.status;
  }

  /**
   * The first time Luís is here, the quest starts (silently: it is a Capítulo II objective now,
   * announced with the chapter, cartography/chapters.ts).
   */
  private offerGiQuest(): void {
    if (!this.gi || this.giQuestStatus() === 'active' || this.giQuestStatus() === 'completed')
      return;
    let started = false;
    this.save.update(
      (d) => {
        started = startQuest(d, GI_QUEST.id, 'conversa');
      },
      { priority: 'important', reason: 'quest_started' },
    );
    if (started) this.emitEvent({ type: 'quest_started', id: GI_QUEST.id });
  }

  /** Gi stops and turns to Luís; he picks a topic (music wins her over). */
  private async talkToGi(): Promise<void> {
    const gi = this.gi;
    if (!gi) return;
    gi.hold(this.hero);
    // Her node in the Rede de Afetos (cartography/content.ts FRIEND_EVENTS).
    this.save.update((d) => void completeEvent(d, FRIEND_EVENTS.gi), { reason: 'friend_met' });
    try {
      if (this.giQuestStatus() === 'completed') {
        await this.say('', [...GI_TALK.afterWon]);
        if (!this.carbonaraFound()) await this.say(GI.name, [...GI_TALK.food.hint]);
        return;
      }
      await this.say(GI.name, [...GI.lines]);
      const choice = await this.choose(
        [
          ...GI_TALK.topics.map((t) => ({ id: t.id, label: t.label })),
          { id: 'leave', label: GI_TALK.leave },
        ],
        { title: GI_TALK.title },
      );
      const topic = GI_TALK.topics.find((t) => t.id === choice);
      if (!topic) return;
      await this.say('Luís', topic.luis);
      if (topic.id === 'comida') {
        const food = GI_TALK.food;
        await this.say(GI.name, this.carbonaraFound() ? food.found : [...food.hint]);
        await this.say('', food.after);
        await this.say('Luís', GI_TALK.retry);
        return;
      }
      if (topic.id !== 'musica') {
        await this.say('', [...topic.reply]);
        await this.say('Luís', GI_TALK.retry);
        return;
      }
      await this.giWonOver(gi);
    } finally {
      gi.release(4000);
    }
  }

  /** The carbonara card (Tempietto di Diana) is already Luís's. */
  private carbonaraFound(): boolean {
    return Boolean(this.save.data.restaurant.recipes['carbonara']?.pageRecovered);
  }

  /**
   * twenty one pilots: Gi quizzes Luís (three of the owner's questions, at random). Two right
   * answers win her over; backing out of a question ends the try.
   */
  private async giWonOver(gi: Resident): Promise<void> {
    const m = GI_TALK.music;
    const q = m.quiz;
    const stopNotes = this.fx.notes(() => ({ x: gi.sprite.x, y: gi.sprite.y - 26 }), 600);
    try {
      await this.say('', m.narration);
      await this.say(GI.name, m.gi);
      await this.say('Luís', m.luis);
      await this.say(GI.name, q.intro);
      const questions = drawGiQuiz();
      let right = 0;
      for (const question of questions) {
        await this.say(GI.name, question.question);
        const pick = await this.choose(
          question.options.map((o) => ({ id: o.id, label: o.label })),
          { title: question.title },
        );
        if (!question.options.some((o) => o.id === pick)) return;
        const ok = pick === question.answer;
        if (ok) right++;
        await this.say(GI.name, ok ? question.right : question.wrong);
      }
      await this.say('', q.score(right, questions.length));
      if (right < q.pass) {
        await this.say('', q.wrong);
        await this.say('Luís', q.retry);
        return;
      }
      await this.say('', m.after);
    } finally {
      stopNotes();
    }
    this.fx.hearts(gi.sprite.x, gi.sprite.y - 20, 3);
    let done = false;
    this.save.update(
      (d) => {
        completeEvent(d, GI_QUEST.events.won);
        completeObjective(d, GI_QUEST.id, 'conversa', null);
        done = completeQuest(d, GI_QUEST.id);
      },
      { priority: 'important', reason: 'quest_completed' },
    );
    await this.say('', m.won);
    // No toast of its own: the chapter's "Objetivo concluído" announces it.
    if (done) this.emitEvent({ type: 'quest_completed', id: GI_QUEST.id });
  }

  protected override async catIntro(cat: Cat): Promise<void> {
    if (cat !== this.sirius || this.siriusMet) return;
    this.siriusMet = true;
    await this.say('Sirius', SIRIUS_ASSESS);
  }

  // Princess Babi at home (her routine) or accompanying Luís.
  protected override babiSpots(): readonly NpcSpot[] {
    return this.ownSpots;
  }

  protected override createIndependentBabi(at: Point | null): Companionable | null {
    const placement = this.babiPlacement;
    if (!placement || !BABI_AT_HOME) return null;
    const babi = new Resident(this, { ...placement, ...(at ?? {}) }, this.nav, this.ownSpots);
    babi.sprite.depthBase = this.characterDepth;
    return babi;
  }

  /** A meal shared here ends with a hug on the sofa. */
  protected override get mealAtHome(): boolean {
    return true;
  }

  protected override babiTalkLine(): BabiHomeLine | null {
    return BABI_TALK[this.talkIndex++ % BABI_TALK.length] ?? BABI_TALK[0] ?? null;
  }

  protected override babiActivityHandlers(): Readonly<Record<string, BabiActivityHandler>> {
    return {
      listen_music: () => this.listenTogether(),
      dance_together_golden_park: () => this.danceRhythm(true),
      shared_meal: (babi) => {
        babi.release(0);
        return this.sitOnSofa(false, true);
      },
      keep_company: (babi) => this.keepCompany(babi, BABI_COMPANY),
      lie_together: () => this.lieTogether('babi_bed'),
    };
  }

  protected override async interact(interaction: Interaction): Promise<void> {
    const handler = this.handlers[interaction.id];
    if (handler) await handler(interaction);
    else await super.interact(interaction);
  }

  protected override updateContent(delta: number): void {
    this.privacyCooldown = Math.max(0, this.privacyCooldown - delta);
  }

  protected override onLeave(): void {
    this.stopRecord();
    this.audio.stop();
    this.fan?.destroy();
    this.cover?.destroy();
    this.editor?.close();
    super.onLeave();
  }

  // --- setup -----------------------------------------------------------------------------

  /** Gi's rooms: closed doors (configurable in babi/content.ts ROOM_ACCESS). */
  private createPrivacy(): void {
    this.privateRooms = parsePrivateRooms(this.tiled.objects(BABI_LAYERS.privacy));
    const open = new Set<string>();
    for (const room of this.privateRooms) {
      if (!isRoomPrivate(room.id)) {
        open.add(room.id);
        continue;
      }
      const blocker = this.add.zone(
        room.x + room.width / 2,
        room.y + room.height / 2,
        room.width,
        room.height,
      );
      this.physics.add.existing(blocker, true);
      this.physics.add.collider(this.hero, blocker, () => this.bumpPrivacy(room));
      for (let x = room.x; x < room.x + room.width; x += TILE) {
        for (let y = room.y; y < room.y + room.height; y += TILE) {
          this.blockedTiles.add(`${Math.floor(x / TILE)},${Math.floor(y / TILE)}`);
        }
      }
    }
    // An open room needs no "respect the privacy" door.
    const doorOf = (id: string) => `${id}_door`;
    this.world = {
      ...this.world,
      interactions: this.world.interactions.filter(
        (i) => ![...open].some((id) => i.id === doorOf(id)),
      ),
    };
  }

  private bumpPrivacy(room: PrivateRoom): void {
    if (this.isBusy || this.privacyCooldown > 0) return;
    this.privacyCooldown = 4000;
    this.run(async () => {
      const back = this.tileFeet(room.back.tx, room.back.ty);
      this.hero.setPosition(back.x, back.y);
      await this.say(room.name, PRIVACY_LINE);
    });
  }

  private createCharacters(): void {
    const placements = parseNpcObjects(this.tiled.objects(NPC_LAYER));
    const spots = parseNpcSpots(this.tiled.objects(BABI_LAYERS.npcSpots));
    for (const placement of placements) {
      if (placement.characterId === 'sirius') {
        this.sirius = this.spawnCat(placement, SIRIUS_MEOWS).useNav(this.nav);
      } else if (placement.characterId === 'siena') {
        // Gi's cat: lives here too, the calmest of them all.
        this.spawnCat(placement, CAT_MEOWS.siena).useNav(this.nav);
      } else if (placement.characterId === 'babi') {
        // The CompanionManager decides whether she is home (never twice).
        this.babiPlacement = placement;
      }
    }
    this.ownSpots = spots.filter((s) => s.characterId === 'babi');
    // Gi walks between the shared rooms (the nav grid keeps her out of the private ones).
    const giSpots: NpcSpot[] = GI.spots.map((s) => {
      const tile = this.nav.nearestWalkable({ tx: s.tile.x, ty: s.tile.y });
      const feet = tile ? this.nav.feetOf(tile) : this.tileFeet(s.tile.x, s.tile.y);
      return { ...feet, id: s.id, characterId: 'gi', facing: s.facing, pose: 'stand', near: '' };
    });
    const start = giSpots[0] ?? this.tileFeet(GI.tile.x, GI.tile.y);
    this.gi = new Resident(
      this,
      {
        characterId: 'gi',
        x: start.x,
        y: start.y,
        facing: GI.facing,
        behavior: 'idle',
        wanderRadius: 0,
      },
      this.nav,
      giSpots,
      [...GI.dwell],
    );
    this.gi.sprite.depthBase = this.characterDepth;
    this.physics.add.collider(this.hero, this.gi.sprite);
    this.actors = [...this.cats, this.gi];
  }

  private createRecordPlayer(): void {
    const zone = this.zone('babi_record_player');
    if (!zone) return;
    const b = shapeBounds(zone.shape);
    const depth = this.characterDepth - 1;
    this.vinyl = this.add
      .sprite(
        b.x + PLATTER_OFFSET.x,
        b.y + PLATTER_OFFSET.y,
        BABI_SHEETS.fx.key,
        babiFxFrame('vinyl0'),
      )
      .setDepth(depth)
      .setVisible(false);
    this.arm = this.add
      .sprite(b.x + ARM_OFFSET.x, b.y + ARM_OFFSET.y, BABI_SHEETS.fx.key, babiFxFrame('arm_up'))
      .setDepth(depth + 0.5)
      .setVisible(false);
  }

  private createBowl(): void {
    const bowl = this.zone('sirius_food_bowl');
    if (!bowl) return;
    const c = this.zoneCenter('sirius_food_bowl');
    this.kibble = this.fx.icon('kibble', c.x, c.y, this.characterDepth - 1).setVisible(false);
    if (this.save.data.babiApartment.bowlFull) {
      this.kibble.setVisible(true);
      this.time.delayedCall(2500, () => this.siriusToBowl());
    }
  }

  /** At night both balconies get darker, with a few stars over the private one. */
  private createBalconyNight(): void {
    if (timeOfDay(new Date()) === 'day') return;
    for (const id of ['sacada_sala', 'sacada_quarto']) {
      const room = this.world.locations.find((l) => l.id === id);
      if (!room) continue;
      const b = shapeBounds(room.shape);
      this.add
        .rectangle(b.x - TILE, b.y - TILE, b.width + TILE * 2, b.height + TILE * 2, 0x1b2050, 0.3)
        .setOrigin(0)
        .setDepth(this.characterDepth + 40);
    }
  }

  // --- Sirius ----------------------------------------------------------------------------

  private siriusToBowl(): Promise<void> {
    const cat = this.sirius;
    const spot = spotsNear(this.catSpots, 'bowl', 'eat')[0];
    if (!cat || !spot) return Promise.resolve();
    return new Promise((resolve) => {
      const timeout = this.time.delayedCall(9000, () => resolve());
      cat.goTo({ ...spot, facing: 'right' }, 'eat', 5000, () => {
        this.fx.hearts(cat.sprite.x, cat.sprite.y - 12, 2);
        this.time.delayedCall(4800, () => {
          this.fx.hearts(cat.sprite.x, cat.sprite.y - 14, 3);
          this.kibble?.setVisible(false);
          this.save.update((d) => {
            d.babiApartment.bowlFull = false;
          });
        });
        timeout.remove();
        resolve();
      });
    });
  }

  private async foodBowl(): Promise<void> {
    if (this.save.data.babiApartment.bowlFull) {
      await this.say('Pote do Sirius', SIRIUS_BOWL.full);
      return;
    }
    const choice = await this.choose(
      [
        { id: 'fill', label: 'Encher o pote' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Pote do Sirius' },
    );
    if (choice !== 'fill') return;
    await this.pourKibble(this.zoneCenter('sirius_food_bowl'));
    this.kibble?.setVisible(true);
    this.save.update((d) => {
      d.babiApartment.bowlFull = true;
    });
    const arrived = this.siriusToBowl();
    await this.say('Luís', SIRIUS_BOWL.done);
    await arrived;
    await this.say('Sirius', SIRIUS_APPROVAL);
  }

  private async litterBox(): Promise<void> {
    const choice = await this.choose(
      [
        { id: 'clean', label: 'Limpar a caixa' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Caixa de areia' },
    );
    if (choice !== 'clean') return;
    await this.scoopLitter(this.zoneCenter('sirius_litter_box'));
    this.save.update((d) => {
      d.babiApartment.litterCleaned += 1;
    });
    await this.say('Caixa de areia', LITTER_LINE);
    // The warrior who cleaned both territories' boxes (Luís's and Sirius's).
    if (this.save.data.apartment.litterCleaned > 0) {
      this.celebrateAchievement('litter_boxes_guardian');
    }
    const cat = this.sirius;
    if (cat && Math.hypot(cat.sprite.x - this.hero.x, cat.sprite.y - this.hero.y) < TILE * 8) {
      this.fx.speech(cat.sprite, 'Mrr.');
    }
  }

  // --- Babi ------------------------------------------------------------------------------

  /** "Ouvir música juntos": a record on, then the sofa together. */
  private async listenTogether(): Promise<void> {
    if (this.playerState !== 'playing') {
      await this.loadRecord(this.record ?? recordById('cabaret') ?? RECORDS[0] ?? null);
      await this.startPlaying();
    }
    await this.sitOnSofa(true);
  }

  // --- record player ---------------------------------------------------------------------

  /**
   * The record player: the Coleção de Discos (listening and dancing are in there), and
   * "Parar música" while a record spins on the platter (the Cabaret record, or "Ouvir música
   * juntos" with Babi).
   */
  private async recordPlayer(): Promise<void> {
    const playing = this.playerState === 'playing' || this.playerState === 'paused';
    const choice = await this.choose(
      [
        { id: 'collection', label: RECORD_LINES.collection },
        ...(playing ? [{ id: 'off', label: RECORD_LINES.stop }] : []),
      ],
      { title: playing && this.record ? this.record.title : 'Toca-discos' },
    );
    if (choice === 'collection') {
      await this.recordCollection();
    } else if (choice === 'off') {
      this.stopRecord();
      await this.say('Toca-discos', RECORD_LINES.off);
    }
  }

  /**
   * The Coleção de Discos: listen to a record, or dance to it, alone or, with Babi around,
   * "Dançar com a Babi": that is the shared "Dançando na sala" (a chapter objective counts it).
   */
  private async recordCollection(): Promise<void> {
    const result = await this.startRhythm({
      venueId: 'golden_park_record_player',
      mode: 'collection',
      recordId: this.record?.id,
      withBabi: true,
    });
    // "Ouvir com a Babi no sofá": that record on the platter, then the sofa together (the
    // shared "Ouvir música juntos", one of the ways to complete Chapter II's objective).
    const toListen = result.value?.listenWithBabi;
    const listen = activityById('listen_music');
    if (toListen && listen && this.babi) {
      await this.loadRecord(recordById(toListen) ?? null);
      await this.runBabiActivity(listen);
    }
    const activity = activityById('dance_together_golden_park');
    if (result.value?.danced && activity && this.babi) {
      const companionId = this.companions.definition.id;
      this.save.update((d) => void completeActivity(d, companionId, activity), {
        priority: 'important',
        reason: 'shared_activity',
      });
      this.emitEvent({ type: 'companion.activityCompleted', companionId, activityId: activity.id });
    }
    await this.announceRecords();
  }

  /**
   * The record is playing and Babi is around (home or along): Luís can call her to the sofa.
   * That is the shared "Ouvir música juntos" activity, the same as asking her directly, so the
   * Chapter II objective completes from the record player too.
   */
  private async offerListenTogether(): Promise<void> {
    const activity = activityById('listen_music');
    if (!this.babi || !activity || this.playerState !== 'playing') return;
    const pick = await this.choose(
      [
        { id: 'babi', label: RECORD_LINES.withBabi },
        { id: 'alone', label: RECORD_LINES.alone },
      ],
      { title: RECORD_LINES.withWhom },
    );
    if (pick === 'babi') await this.runBabiActivity(activity);
  }

  /** "Dançando na sala": the rhythm minigame, starting with the record on the platter. */
  private async danceRhythm(withBabi: boolean): Promise<void> {
    await this.startRhythm({
      venueId: 'golden_park_record_player',
      mode: 'select',
      recordId: this.record?.id,
      withBabi,
    });
    await this.announceRecords();
  }

  /** The record pauses while the rhythm game plays its own song, then goes on. */
  protected override suspendAmbience(): void {
    this.resumeAfterMinigame = this.playerState === 'playing';
    this.pauseRecord();
  }

  protected override restoreAmbience(): void {
    if (this.resumeAfterMinigame) this.resumeRecord();
    this.resumeAfterMinigame = false;
  }

  /** Puts a record on the platter (not spinning yet). */
  private async loadRecord(rec: RecordDefinition | null): Promise<void> {
    if (!rec) return;
    if (this.record?.id === rec.id && this.playerState !== 'empty') return;
    this.stopRecord();
    this.record = rec;
    this.playerState = 'loaded';
    this.vinyl?.setVisible(true).setFrame(babiFxFrame('vinyl0'));
    this.arm?.setVisible(true).setFrame(babiFxFrame('arm_up'));
    await this.wait(200);
  }

  /** Needle down; the record spins with notes, and its sound plays. */
  private async startPlaying(): Promise<void> {
    const rec = this.record;
    if (!rec) return;
    if (this.playerState === 'paused') {
      this.resumeRecord();
      await this.say('Toca-discos', RECORD_LINES.playing(rec.title));
      return;
    }
    if (this.playerState === 'playing') return;
    this.arm?.setFrame(babiFxFrame('arm_down'));
    this.gameAudio.playEffect(BABI_AUDIO.needle.key, 0.7);
    this.vinyl?.play(VINYL_ANIM);
    this.playerState = 'playing';
    this.startNotes();
    let silent = true;
    const track = trackById(rec.tracks[0]);
    if (track?.audio.personal) {
      // The owner's own recording (if it is there).
      const result = await this.audio.play(track.audio.url, this.gameAudio.recordingVolume);
      if (result === 'playing' && this.record === rec) {
        silent = false;
        this.releaseFocus = this.gameAudio.claimFocus();
        void this.audio.ended().then(() => {
          if (this.record === rec && this.playerState === 'playing') this.finishRecord();
        });
      }
    } else if (track) {
      // One of the game's original songs (loaded only when it is played).
      silent = !(await this.playGameTrack(rec, track.audio.key, track.audio.url));
    }
    // No (authorised) recording: the original vinyl crackle, not music.
    if (silent && this.record === rec)
      this.crackle = this.gameAudio.loop(BABI_AUDIO.crackle.key, 0.5);
    this.watchForMissingNote(rec);
    await this.say(
      'Toca-discos',
      silent
        ? [RECORD_LINES.playing(rec.title), RECORD_LINES.silent]
        : RECORD_LINES.playing(rec.title),
    );
  }

  /** Plays an original song once through Phaser (music volume, mute and master apply). */
  private async playGameTrack(rec: RecordDefinition, key: string, url: string): Promise<boolean> {
    if (!this.cache.audio.exists(key)) {
      await new Promise<void>((resolve) => {
        this.load.audio(key, url);
        this.load.once(Phaser.Loader.Events.COMPLETE, () => resolve());
        this.load.start();
      });
    }
    if (!this.cache.audio.exists(key) || this.record !== rec || this.playerState !== 'playing')
      return false;
    try {
      const sound = this.sound.add(key, { volume: 0.7 * this.settings.data.musicVolume });
      sound.once(Phaser.Sound.Events.COMPLETE, () => {
        if (this.recordSound === sound && this.playerState === 'playing') this.finishRecord();
      });
      sound.play();
      this.recordSound = sound;
      this.releaseFocus = this.gameAudio.claimFocus();
      return true;
    } catch {
      return false;
    }
  }

  private startNotes(): void {
    this.stopNotes?.();
    const v = this.vinyl;
    if (!v) return;
    this.stopNotes = this.fx.notes(() => ({ x: v.x, y: v.y - 6 }), 520);
  }

  /**
   * Anomalias Cartográficas, Chapter II (anomalies/): a while into a record, when nothing else
   * is happening, the sound goes missing for a fraction of a second. The record keeps
   * spinning; the file, the beatmaps and the rhythm game are never touched (a minigame pauses
   * the record, and then this never fires). Gives up when the record stops.
   */
  private watchForMissingNote(rec: RecordDefinition): void {
    const firstCheckMs = 8000;
    const everyMs = 3000;
    const tries = 12;
    let left = tries;
    const check = () => {
      if (!this.scene.isActive() || this.record !== rec || this.playerState !== 'playing') return;
      const a = this.quietMoment
        ? dueAnomaly(this.save.data, { kind: 'record_playing' }, this.anomalyContext())
        : null;
      if (a) {
        this.presentAnomaly(a);
        this.run(() => this.missingNote(rec, a.durationMs, a.intensity));
        return;
      }
      if (--left > 0) this.time.delayedCall(everyMs, check);
    };
    this.time.delayedCall(firstCheckMs, check);
  }

  private async missingNote(rec: RecordDefinition, ms: number, intensity: number): Promise<void> {
    if (this.record !== rec || this.playerState !== 'playing') return;
    // A short silence: the sound pauses and resumes where it was; the vinyl keeps turning.
    this.stopNotes?.();
    this.stopNotes = undefined;
    this.audio.pause();
    this.recordSound?.pause();
    this.crackle?.pause();
    const v = this.vinyl;
    if (v) {
      const cam = this.cameras.main;
      fragments(this, (v.x - cam.scrollX) * cam.zoom, (v.y - 8 - cam.scrollY) * cam.zoom, {
        intensity,
        reduced: this.settings.data.reducedMotion,
        spread: 16,
      });
    }
    await this.wait(ms);
    if (this.record === rec && this.playerState === 'playing') {
      this.audio.resume();
      this.recordSound?.resume();
      this.crackle?.resume();
      this.startNotes();
    }
    await this.wait(900);
    await this.bmoSay(ANOMALY_TEXT.note.lines);
    await this.wait(700);
    await this.bmoSay(ANOMALY_TEXT.note.after);
  }

  private pauseRecord(): void {
    if (this.playerState !== 'playing') return;
    this.playerState = 'paused';
    this.vinyl?.anims.pause();
    this.arm?.setFrame(babiFxFrame('arm_up'));
    this.stopNotes?.();
    this.stopNotes = undefined;
    this.audio.pause();
    this.recordSound?.pause();
    this.crackle?.pause();
  }

  private resumeRecord(): void {
    if (this.playerState !== 'paused') return;
    this.playerState = 'playing';
    this.vinyl?.anims.resume();
    this.arm?.setFrame(babiFxFrame('arm_down'));
    this.startNotes();
    this.audio.resume();
    this.recordSound?.resume();
    this.crackle?.resume();
  }

  /** The recording ended on its own. */
  private finishRecord(): void {
    this.stopRecord(true);
    if (!this.isBusy) this.run(() => this.say('Toca-discos', RECORD_LINES.ended));
  }

  /** Stops everything; `keepRecord` leaves the record on the platter. */
  private stopRecord(keepRecord = false): void {
    this.stopNotes?.();
    this.stopNotes = undefined;
    this.audio.stop();
    this.recordSound?.stop();
    this.recordSound?.destroy();
    this.recordSound = null;
    this.releaseFocus?.();
    this.releaseFocus = undefined;
    this.crackle?.stop();
    this.crackle = null;
    // On game teardown the sprites may already be gone (their anims state is destroyed).
    const vinyl = this.vinyl?.active ? this.vinyl : null;
    const arm = this.arm?.active ? this.arm : null;
    vinyl?.stop();
    if (keepRecord && this.record) {
      this.playerState = 'loaded';
      arm?.setFrame(babiFxFrame('arm_up'));
    } else {
      this.playerState = 'empty';
      this.record = null;
      vinyl?.setVisible(false);
      arm?.setVisible(false);
    }
  }

  // --- memories: Klimt fan and Cabaret record -------------------------------------------

  private async klimtFan(): Promise<void> {
    await this.say('Leque', FAN_LINE);
    const choice = await this.choose(
      [
        { id: 'look', label: 'Olhar mais de perto' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Leque' },
    );
    if (choice !== 'look') return;
    const [photo] = await Promise.all([
      loadImage(PERSONAL_MEDIA.klimtFan),
      this.zoomInto(this.zoneCenter('babi_klimt_fan')),
    ]);
    await this.fan.open(photo);
    if (photo) {
      this.celebrateMemory('klimt_fan');
      await this.say('Leque', FAN_MESSAGE);
    } else {
      await this.say('Leque', [FAN_PLACEHOLDER, FAN_MESSAGE]);
    }
    await this.waitForButton(['a', 'b', 'start'], 'A: voltar');
    await this.fan.close();
    this.followHero();
  }

  private async cabaretVinyl(): Promise<void> {
    await this.say('Disco', CABARET_LINE);
    const choice = await this.choose(
      [
        { id: 'cover', label: 'Examinar a capa' },
        { id: 'play', label: 'Colocar no toca-discos' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Cabaret' },
    );
    if (choice === 'cover') {
      const [photo] = await Promise.all([
        loadImage(PERSONAL_MEDIA.cabaretVinyl),
        this.zoomInto(this.zoneCenter('babi_cabaret_vinyl')),
      ]);
      await this.cover.open(photo);
      if (photo) {
        this.celebrateMemory('cabaret_vinyl');
        await this.say('Cabaret', CABARET_MESSAGE);
      } else {
        await this.say('Cabaret', [CABARET_PLACEHOLDER, CABARET_MESSAGE]);
      }
      await this.waitForButton(['a', 'b', 'start'], 'A: voltar');
      await this.cover.close();
      this.followHero();
    } else if (choice === 'play') {
      await this.placeCabaret();
      await this.offerListenTogether();
    }
  }

  /** Luís carries the record to the player, puts it on and drops the needle. */
  private async placeCabaret(): Promise<void> {
    const from = this.zoneCenter('babi_cabaret_vinyl');
    const zone = this.zone('babi_record_player');
    if (!zone) return;
    const b = shapeBounds(zone.shape);
    const to = { x: b.x + PLATTER_OFFSET.x, y: b.y + PLATTER_OFFSET.y };
    const icon = this.add
      .sprite(from.x, from.y - 6, BABI_SHEETS.fx.key, babiFxFrame('record'))
      .setDepth(this.characterDepth + 200);
    await new Promise<void>((resolve) => {
      this.tweens.addCounter({
        from: 0,
        to: 1,
        duration: 900,
        ease: 'Sine.InOut',
        onUpdate: (tw) => {
          const t = tw.getValue() ?? 0;
          icon.setPosition(
            Phaser.Math.Linear(from.x, to.x, t),
            Phaser.Math.Linear(from.y - 6, to.y, t) - Math.sin(t * Math.PI) * 30,
          );
        },
        onComplete: () => resolve(),
      });
    });
    icon.destroy();
    // Luís is now standing in front of the record player.
    const spot: Seat = {
      ...this.tileFeet(28, 2),
      id: 'record_player',
      facing: 'up',
      pose: 'stand',
      occupant: 'luis',
      interactionId: 'babi_record_player',
    };
    await this.seat(this.hero, spot);
    await this.say('Luís', RECORD_LINES.placeCabaret);
    const cabaret = recordById('cabaret');
    await this.loadRecord(cabaret ?? null);
    await this.startPlaying();
  }

  // --- living room ------------------------------------------------------------------------

  private async bookshelf(): Promise<void> {
    let cursor = 0;
    for (;;) {
      // Something the Catedex led to (docs/discoveries.md, Cadeia D: Sirius's hideout).
      const found = this.discoveryOption(SPOTS.babiBookshelf);
      const pick = await this.choose(
        [
          ...BOOKSHELF.map((b) => ({ id: b.id, label: b.label })),
          ...(found ? [{ id: 'discovery', label: found.label ?? found.id }] : []),
          { id: 'leave', label: 'Sair' },
        ],
        { title: 'Estante', cursor },
      );
      if (pick === 'discovery') {
        this.hero.stopAndFace('up');
        await this.discoveryAt(SPOTS.babiBookshelf, { names: { place: 'Estante' } });
        continue;
      }
      const item = BOOKSHELF.find((b) => b.id === pick);
      if (!item) return;
      cursor = BOOKSHELF.indexOf(item);
      await this.say('Estante', item.text);
    }
  }

  private async sofa(): Promise<void> {
    await this.sitOnSofa(false);
  }

  /** Luís sits on the sofa; Babi (if home) sits beside him, Sirius comes over. The record
   * keeps playing. `together`: Babi was invited to listen to music; `dinner`: to share a meal
   * ("Quer jantar comigo?"), served on the sofa between them. */
  private async sitOnSofa(together: boolean, dinner = false): Promise<void> {
    const seat = seatFor(this.seats, 'babi_sofa', 'luis');
    if (!seat) return;
    const back = this.tileFeet(28, 16);
    await this.seat(this.hero, seat);
    const babi = this.babi;
    const babiSeat = seatFor(this.seats, 'babi_sofa', 'babi');
    let babiBack: Point | null = null;
    if (babi && babiSeat) {
      babi.hold();
      if (babi.sprite.pose === 'stand') babiBack = { x: babi.sprite.x, y: babi.sprite.y };
      else babiBack = this.tileFeet(29, 16);
      await this.seat(babi.sprite, babiSeat);
    }
    const spot = spotsNear(this.catSpots, 'sofa').find((s) => s.onFurniture);
    if (this.sirius && spot && Math.random() < 0.7) {
      this.sirius.goTo({ ...spot, facing: 'left' }, 'rest', 15000, () =>
        this.fx.hearts(spot.x, spot.y - 12, 1),
      );
    }
    const seated = Boolean(babi && babiSeat);
    const share = () => {
      const x = babiSeat ? (seat.x + babiSeat.x) / 2 : seat.x;
      return this.shareMealWithBabi(() => [
        this.fx.icon('plate', x - 5, seat.y + 10),
        this.fx.icon('plate', x + 5, seat.y + 10),
      ]);
    };
    if (dinner && seated) await share();
    else
      await this.say(
        'Luís',
        together && babi
          ? BABI_MUSIC
          : this.playerState === 'playing'
            ? 'Ahh... um sofá macio e um disco girando.'
            : 'Ahh... esse sofá laranja é um abraço.',
      );
    for (;;) {
      const button = await this.waitForButton(['a', 'b', 'start'], 'A: opções  B: levantar');
      if (button !== 'a') break;
      const choice = await this.choose(
        [
          ...(seated && preparedMeals(this.save.data).length
            ? [{ id: 'share', label: SHARED_MEAL.invite }]
            : []),
          // What to talk about, or nothing (expression/content.ts sofa_conversa).
          ...(seated ? [{ id: 'talk', label: 'Conversar' }] : []),
          { id: 'music', label: 'Toca-discos' },
          { id: 'up', label: 'Levantar' },
        ],
        { title: 'Sofá' },
      );
      if (choice === 'up') break;
      if (choice === 'talk') await this.expressive('sofa_conversa');
      else if (choice === 'music') await this.recordPlayer();
      else if (choice === 'share') await share();
    }
    if (babi && babiBack) {
      await this.standUp(babi.sprite, babiBack, 'down');
      babi.release();
    }
    await this.standUp(this.hero, back, 'down');
  }

  private async livingBalcony(): Promise<void> {
    const when = timeOfDay(new Date());
    const choice = await this.choose(
      [
        { id: 'sky', label: 'Olhar o céu' },
        { id: 'plants', label: 'Cuidar das plantas' },
        // Only while a record plays: otherwise there is nothing to hear.
        ...(this.playerState === 'playing' ? [{ id: 'music', label: 'Ouvir a música' }] : []),
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Sacada' },
    );
    this.hero.stopAndFace('up');
    if (choice === 'sky') {
      this.skyFx(when, { x: this.hero.x, y: this.hero.y - 40 });
      await this.wait(700);
      await this.say('Sacada', LIVING_BALCONY_LINES[when].sky);
    } else if (choice === 'plants') {
      const p = this.zoneCenter('babi_living_room_balcony');
      const stop = this.fx.shower('drop', { x: p.x - 36, y: p.y, width: 30, height: 20 }, 110);
      await this.wait(1400);
      stop();
      await this.say('Sacada', BALCONY_PLANTS);
    } else if (choice === 'music') {
      const stop = this.fx.notes(() => ({ x: this.hero.x, y: this.hero.y - 26 }), 600);
      await this.waitForButtonOr(2500, ['a', 'b']);
      stop();
      await this.say('Sacada', BALCONY_MUSIC);
    }
  }

  private skyFx(when: 'day' | 'night', p: Point): void {
    if (when === 'day') {
      this.fx.float('sun', p.x, p.y, { rise: 10, duration: 2200 });
      return;
    }
    this.fx.float('moon', p.x, p.y, { rise: 10, duration: 2200 });
    for (let i = 0; i < 5; i++) {
      this.fx.float('star', p.x + Phaser.Math.Between(-48, 48), p.y + Phaser.Math.Between(-8, 10), {
        rise: 4,
        duration: 1800,
        delay: i * 180,
      });
    }
  }

  // --- office ----------------------------------------------------------------------------

  private async computer(): Promise<void> {
    const choice = await this.choose(
      [
        { id: 'examine', label: 'Examinar computador' },
        { id: 'project', label: 'Ver projeto' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Computador' },
    );
    if (choice === 'examine') {
      await this.say('Computador', COMPUTER_LINES.examine);
    } else if (choice === 'project') {
      this.editor.open();
      await this.waitForButtonOr(6000, ['a', 'b', 'start'], 'A: voltar');
      this.editor.close();
      await this.say('Luís', COMPUTER_LINES.project);
    }
  }

  // --- bedroom ---------------------------------------------------------------------------

  private async bed(): Promise<void> {
    const choice = await this.choose(
      [
        { id: 'examine', label: 'Examinar' },
        { id: 'sit', label: 'Sentar' },
        { id: 'rest', label: 'Descansar' },
        ...(this.babi ? [{ id: 'together', label: LIE_TOGETHER.bedOption }] : []),
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Cama' },
    );
    if (choice === 'together') {
      await this.lieTogether('babi_bed');
      return;
    }
    if (choice === 'examine') {
      await this.say('Cama', BED_LINES.examine);
      return;
    }
    if (choice !== 'sit' && choice !== 'rest') return;
    const back = { x: this.hero.x, y: this.hero.y };
    const facing = this.hero.facing;
    const seat: Seat | undefined =
      choice === 'rest'
        ? seatFor(this.seats, 'babi_bed', 'luis')
        : {
            ...this.tileFeet(32, 23),
            id: 'bed_edge',
            facing: 'down',
            pose: 'sit',
            occupant: 'luis',
            interactionId: 'babi_bed',
          };
    if (!seat) return;
    await this.seat(this.hero, seat);
    // Sirius sometimes hops onto the bed too.
    const spot = spotsNear(this.catSpots, 'bed').find((s) => s.onFurniture);
    if (this.sirius && spot && Math.random() < 0.6) {
      this.sirius.goTo({ ...spot, facing: 'left' }, 'sleep', 16000);
    }
    if (choice === 'sit') {
      await this.say('Luís', BED_LINES.sit);
      await this.waitForButton(['a', 'b', 'start'], 'A: levantar');
    } else {
      const stopZ = this.fx.zzz(() => ({ x: this.hero.x, y: this.hero.y - 12 }), 1200);
      await this.waitForButtonOr(3500, ['a', 'b'], 'A: levantar');
      stopZ();
      await this.say('Luís', BED_LINES.rest);
    }
    await this.standUp(this.hero, back, facing);
    if (choice === 'rest') await this.say('Luís', BED_LINES.up);
  }

  private async wardrobe(): Promise<void> {
    await this.say('Guarda-roupa', WARDROBE_LINE);
    while (await this.dressPrincess()) {
      // Stays open until "Sair" (or B).
    }
  }

  /**
   * Luís chooses the princess's outfit and crown; she wears them everywhere (save).
   * False when he leaves the wardrobe.
   */
  private async dressPrincess(): Promise<boolean> {
    const style = this.save.data.babiStyle;
    const talks = this.save.data.npcs.babi?.conversations ?? [];
    const outfits = BABI_STYLE.outfits.filter(
      (o) => !('unlockedBy' in o) || talks.includes(o.unlockedBy) || o.id === style.outfit,
    );
    const pick = await this.choose(
      [
        ...outfits.map((o) => ({
          id: o.id,
          label: o.id === style.outfit ? `${o.label} ${BABI_STYLE.worn}` : o.label,
        })),
        { id: 'crown', label: style.crown ? BABI_STYLE.crownOff : BABI_STYLE.crownOn },
        { id: 'back', label: 'Sair' },
      ],
      {
        title: BABI_STYLE.title,
        cursor: Math.max(
          0,
          outfits.findIndex((o) => o.id === style.outfit),
        ),
      },
    );
    const outfit = outfits.find((o) => o.id === pick);
    if (outfit) {
      if (outfit.id !== style.outfit) {
        this.save.update((d) => {
          d.babiStyle.outfit = outfit.id;
        });
        this.sparkleBabi();
      }
      await this.say('Guarda-roupa', BABI_STYLE.changed(outfit.label));
    } else if (pick === 'crown') {
      const crown = !style.crown;
      this.save.update((d) => {
        d.babiStyle.crown = crown;
      });
      this.sparkleBabi();
      await this.say('Guarda-roupa', crown ? BABI_STYLE.crownPut : BABI_STYLE.crownStored);
    } else {
      return false;
    }
    return true;
  }

  /** A little sparkle over the princess when her clothes change (if she is here). */
  private sparkleBabi(): void {
    const sprite = this.babi?.sprite;
    if (!sprite) return;
    const { x, y } = sprite.feet;
    for (let k = 0; k < 6; k++) {
      const star = this.add
        .rectangle(x - 8 + Math.random() * 16, y - 26 + Math.random() * 22, 2, 2, 0xfff1a8)
        .setDepth(sprite.depth + 1);
      this.tweens.add({
        targets: star,
        alpha: { from: 1, to: 0 },
        y: star.y - 6,
        delay: k * 60,
        duration: 600,
        onComplete: () => star.destroy(),
      });
    }
  }

  private async privateBalcony(): Promise<void> {
    const when = timeOfDay(new Date());
    const choice = await this.choose(
      [
        { id: 'stars', label: 'Observar as estrelas' },
        { id: 'talk', label: 'Conversar' },
        { id: 'sirius', label: 'Chamar o Sirius' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Sacada do quarto' },
    );
    if (choice === 'stars') {
      this.hero.stopAndFace('down');
      if (when === 'night') {
        await this.starryNight();
        await this.say('Sacada', PRIVATE_BALCONY_LINES.starsNight);
      } else {
        await this.say('Sacada', PRIVATE_BALCONY_LINES.starsDay);
      }
    } else if (choice === 'talk') {
      const babi = this.babi;
      if (!babi) {
        await this.say('Sacada', PRIVATE_BALCONY_LINES.talkAway);
        return;
      }
      await new Promise<void>((resolve) => {
        const timeout = this.time.delayedCall(9000, () => resolve());
        if (
          !babi.goToId('private_balcony', () => {
            timeout.remove();
            resolve();
          })
        ) {
          resolve();
        }
      });
      babi.hold(this.hero);
      this.fx.hearts(babi.sprite.x, babi.sprite.y - 20, 2);
      await this.say(BABI_NAME, PRIVATE_BALCONY_LINES.talk);
      babi.release();
    } else if (choice === 'sirius') {
      const spot = spotsNear(this.catSpots, 'private_balcony')[0];
      if (this.sirius && spot) this.sirius.goTo(spot, 'sleep', 15000);
      await this.say('Luís', 'Psss psss, Sirius!');
      await this.say('Sacada', PRIVATE_BALCONY_LINES.sirius);
    }
  }

  /** A full sky of twinkling stars over the screen, and a shooting star. */
  private async starryNight(): Promise<void> {
    const { width, height } = this.scale;
    const sky = this.add
      .rectangle(0, 0, width, height, 0x0d1030, 1)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(640)
      .setAlpha(0);
    this.tweens.add({ targets: sky, alpha: 0.75, duration: 600 });
    const stars: Phaser.GameObjects.GameObject[] = [];
    for (let i = 0; i < 28; i++) {
      const s = this.fx
        .icon(
          i % 4 === 0 ? 'star' : 'sparkle',
          Phaser.Math.Between(8, width - 8),
          Phaser.Math.Between(8, height - 70),
          641,
        )
        .setScrollFactor(0)
        .setScale(i % 4 === 0 ? 1 : 0.6)
        .setTint(0xfff4c8)
        .setAlpha(0);
      this.tweens.add({
        targets: s,
        alpha: { from: 0, to: Phaser.Math.FloatBetween(0.5, 1) },
        duration: 500,
        delay: i * 40,
        yoyo: true,
        repeat: -1,
        repeatDelay: Phaser.Math.Between(200, 1200),
      });
      stars.push(s);
    }
    const shooting = this.add
      .rectangle(width * 0.2, 24, 10, 1, 0xfff4c8)
      .setScrollFactor(0)
      .setDepth(642)
      .setAlpha(0)
      .setAngle(18);
    this.tweens.add({
      targets: shooting,
      x: width * 0.7,
      y: 70,
      alpha: { from: 1, to: 0 },
      delay: 1500,
      duration: 700,
    });
    await this.waitForButtonOr(4000, ['a', 'b']);
    this.tweens.add({
      targets: [sky, shooting, ...stars],
      alpha: 0,
      duration: 500,
      onComplete: () => [sky, shooting, ...stars].forEach((o) => o.destroy()),
    });
  }

  // --- kitchen ---------------------------------------------------------------------------

  private async openFridge(): Promise<void> {
    this.fridge.open();
    await this.modalView((button) => {
      const result = this.fridge.press(button);
      if (result === 'select' && this.fridge.current === 'cat_food') {
        this.sirius?.follow(this.hero, 5000);
      }
      return result !== 'close';
    });
    this.fridge.close();
    await this.takeKitchenIngredients('babi_apartment', 'Geladeira');
  }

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
        kitchenId: 'babi_apartment',
        mode: choice === 'cook' ? 'cook' : 'browse',
      });
    }
  }

  private async coffee(): Promise<void> {
    const choice = await this.choose(
      [
        { id: 'prepare', label: 'Preparar café' },
        { id: 'serve', label: 'Servir café' },
        { id: 'offer', label: 'Oferecer café à princesa' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: 'Cafeteira' },
    );
    const c = this.zoneCenter('babi_coffee');
    if (choice === 'prepare') {
      const stop = this.fx.loop(220, () =>
        this.fx.float('steam', c.x + Phaser.Math.Between(-3, 3), c.y - 8, { rise: 16 }),
      );
      await this.waitForButtonOr(2200, ['a', 'b']);
      stop();
      this.coffeeReady = true;
      await this.say('Cafeteira', COFFEE_LINES.prepare);
    } else if (choice === 'serve') {
      if (!this.coffeeReady) {
        await this.say('Cafeteira', COFFEE_LINES.needCoffee);
        return;
      }
      const cup = this.add
        .sprite(this.hero.x + 10, this.hero.y - 18, BABI_SHEETS.fx.key, babiFxFrame('cup'))
        .setDepth(this.characterDepth + 200);
      const stop = this.fx.loop(300, () =>
        this.fx.float('steam', cup.x, cup.y - 6, { rise: 10, duration: 900 }),
      );
      await this.say('Luís', COFFEE_LINES.serve);
      stop();
      cup.destroy();
    } else if (choice === 'offer') {
      if (!this.coffeeReady) {
        await this.say('Cafeteira', COFFEE_LINES.needCoffee);
        return;
      }
      const babi = this.babi;
      if (!babi) {
        await this.say('Cafeteira', COFFEE_LINES.offerAway);
        return;
      }
      // She comes to stand beside Luís (a free tile next to him, never on top of him).
      const spot = this.besideHero();
      await new Promise<void>((resolve) => {
        const timeout = this.time.delayedCall(10000, () => resolve());
        const done = () => {
          timeout.remove();
          resolve();
        };
        if (spot) babi.goTo(spot, done);
        else if (!babi.goToId('kitchen', done)) resolve();
      });
      babi.hold(this.hero);
      const cup = this.add
        .sprite(babi.sprite.x + 8, babi.sprite.y - 16, BABI_SHEETS.fx.key, babiFxFrame('cup'))
        .setDepth(this.characterDepth + 200);
      this.fx.hearts(babi.sprite.x, babi.sprite.y - 24, 3);
      await this.say(BABI_NAME, COFFEE_LINES.offer);
      cup.destroy();
      this.coffeeReady = false;
      babi.release();
    }
  }
  /** A free standing spot next to Luís, facing him (for Babi to come over). */
  private besideHero(): NpcSpot | null {
    const here = this.nav.tileAt(this.hero.feet);
    const options: [number, number, Direction][] = [
      [-1, 0, 'right'],
      [0, 1, 'up'],
      [1, 0, 'left'],
      [0, -1, 'down'],
    ];
    for (const [dx, dy, facing] of options) {
      const tx = here.tx + dx;
      const ty = here.ty + dy;
      if (!this.nav.walkable(tx, ty) || this.blockedTiles.has(`${tx},${ty}`)) continue;
      return {
        ...this.nav.feetOf({ tx, ty }),
        id: 'beside_hero',
        characterId: 'babi',
        facing,
        pose: 'stand',
        near: '',
      };
    }
    return null;
  }
}
