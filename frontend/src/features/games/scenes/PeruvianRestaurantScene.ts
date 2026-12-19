import Phaser from 'phaser';
import { SPOTS } from '../discoveries/content';
import { parseNpcSpots, type NpcSpot } from '../babi/model';
import {
  createCharacterAnimations,
  preloadCharacters,
  unloadCharacters,
} from '../characters/assets';
import type { NpcPlacement } from '../characters/npcs';
import { Patron } from '../entities/Patron';
import { Resident } from '../entities/Resident';
import type { Companionable } from '../entities/Companionable';
import { UI_DEPTH, bitmapText } from '../overworld/ui';
import { shapeBounds, shapeCenter, type Interaction, type Point } from '../overworld/world';
import {
  BABI_AT_RESTAURANT,
  BABI_LINES,
  BABI_NAME,
  BOTTLES,
  CHATTER,
  CHEF_LINES,
  CHEF_QUEST_HOOKS,
  CITY_PANORAMA,
  CUSTOMER_LINES,
  DATE_MEMORY,
  DATE_MEMORY_ID,
  DATE_TABLE,
  DATE_TABLE_ID,
  EVENING,
  KITCHEN_DOOR,
  LIGHT_KINDS,
  LLAMA,
  MACHU_PICCHU,
  PERU_AUDIO,
  PERU_CAST_IDS,
  PERU_IMAGES,
  PERU_LAYERS,
  PERU_LIGHT,
  PERU_LOCATION_ID,
  PERU_MAP,
  PERU_MAP_ID,
  PERU_NAME,
  PERU_NAMES,
  PERU_ROLES,
  PERU_SHEETS,
  PERU_SUBTITLE,
  PERU_VOLUMES,
  SERVICE_WINDOW,
  STATION_LINES,
  TEXTILES,
  TV,
  VINICUNCA,
  WAITER_LINES,
  WELCOME_SIGN,
  peruFxFrame,
  type PeruFxFrame,
  type PeruRole,
} from '../peru/content';
import { babiRestaurantSpots, parsePeruLights, pickRestaurantSpot } from '../peru/model';
import {
  COOKING_STATIONS,
  discoverRecipe,
  isCookingStationId,
  itemName,
  learnRecipe,
  pagesToReturn,
  recipeById,
  type RecipeDefinition,
} from '../peru/recipes';
import { MenuView, PaintingView, SlideshowView } from '../peru/views';
import { LostRecipeBook } from '../cooking/book';
import { PAGE_TEXT } from '../cooking/pages';
import { CHEF_COOKING, COOKING_TEXT, SHARED_MEAL } from '../cooking/content';
import { KITCHENS, learnedRecipes } from '../cooking/kitchens';
import type { CookingOutcome } from '../cooking/launch';
import {
  FIRST_RECIPE,
  chefTeachesFirstRecipe,
  cookingIntroDone,
  preparedMeals,
  takeFromSource,
} from '../cooking/service';
import { DATE_NIGHT } from '../cartography/stories';
import { completeEvent, removeItem } from '../state/actions';
import { babiPresent, cycleLine, parsePatrons, parseRoutes, tableSeats } from '../uba/model';
import type { AmbientLoop } from '../worldmap/audio';
import type { Actor, BabiActivityHandler } from './ExplorationScene';
import { HomeScene, TILE } from './HomeScene';

const EVENING_DEPTH = 100;
const LIGHT_DEPTH = 110;
const FADE_DEPTH = UI_DEPTH + 35;
/** The kitchen is the rows above the dining room's north wall. */
const KITCHEN_BOTTOM = 9 * TILE;
const DOOR_TILES = ['14,10', '15,10'];

/**
 * Restaurante Peruano (`peruvian_restaurant`). One scene: the kitchen (north, closed by a
 * cord until Luís talks to the chef), the dining room with six tables (one is the date table
 * for Luís and Babi), the wall decorations and the covered entrance with the black gate.
 *
 * Every `Interactive` object has a handler below, keyed by `interactionId`. Recipes and
 * cooking are data (peru/recipes.ts): this scene never holds recipe logic. Static lighting:
 * a warm wash and baked additive glows. Assets are loaded on entry and freed on exit.
 */
export class PeruvianRestaurantScene extends HomeScene {
  private cast: Patron<PeruRole>[] = [];
  private ambient: AmbientLoop[] = [];
  private kitchenLoop: AmbientLoop | null = null;
  private stoppers: (() => void)[] = [];
  private rope: Phaser.Physics.Arcade.Image | null = null;
  private hintSparkle: Phaser.Time.TimerEvent | null = null;
  private menuView!: MenuView;
  private bookView!: LostRecipeBook;
  private slideshow!: SlideshowView;
  private painting!: PaintingView;
  private onTable: Phaser.GameObjects.GameObject[] = [];
  private babiTalks = 0;
  private chefTalks = 0;
  private waiterTalks = 0;

  private readonly handlers: Record<string, (i: Interaction) => Promise<void>> = {
    restaurant_menu: async () => {
      await this.openMenu();
    },
    peruvian_date_table: () => this.dateTable(),
    machu_picchu_painting: () => this.machuPicchu(),
    vinicunca_painting: () => this.landscape('vinicunca', VINICUNCA),
    city_painting: () => this.say(CITY_PANORAMA.title, CITY_PANORAMA.description),
    llama_wall: () => this.say(LLAMA.title, LLAMA.text),
    peruvian_tv: () => this.tv(),
    andean_textiles: (i) => this.textile(i.variant ?? ''),
    bottle_shelf: () => this.say(BOTTLES.title, BOTTLES.text),
    welcome_sign: () => this.say(WELCOME_SIGN.title, WELCOME_SIGN.text),
    service_window: () => this.serviceWindow(),
    kitchen_door: () => this.kitchenDoor(),
    chef_recipe_book: () => this.openBook(),
    cooking_station: (i) => this.station(i.variant ?? ''),
  };

  constructor() {
    super({
      key: PERU_MAP_ID,
      map: PERU_MAP,
      layers: { collisions: 'Collisions', belowPlayer: 'Plants' },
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
    preloadCharacters(this, PERU_CAST_IDS);
    for (const sheet of Object.values(PERU_SHEETS)) {
      if (!this.textures.exists(sheet.key)) {
        this.load.spritesheet(sheet.key, sheet.url, {
          frameWidth: sheet.frameWidth,
          frameHeight: sheet.frameHeight,
        });
      }
    }
    for (const image of [...Object.values(PERU_IMAGES), PERU_LIGHT]) {
      if (!this.textures.exists(image.key)) this.load.image(image.key, image.url);
    }
    for (const sound of Object.values(PERU_AUDIO)) {
      if (!this.cache.audio.exists(sound.key)) this.load.audio(sound.key, sound.url);
    }
  }

  protected override createContent(): void {
    this.setupHome();
    this.resetState();
    createCharacterAnimations(this, PERU_CAST_IDS);
    this.menuView = new MenuView(this, () => this.recipeState());
    this.bookView = new LostRecipeBook(this, () => ({ ...this.recipeState(), kitchen: null }));
    this.slideshow = new SlideshowView(this);
    this.painting = new PaintingView(this);

    this.createLighting();
    this.createCast();
    this.actors = [...this.cast];
    this.createKitchenDoor();
    this.createKitchenFx();
    this.createDateHint();
    this.createAmbience();

    this.showBanner(PERU_NAME, PERU_SUBTITLE, true);
    this.discoverLocation(PERU_LOCATION_ID);
  }

  private resetState(): void {
    this.cast = [];
    this.ambient = [];
    this.kitchenLoop = null;
    this.stoppers = [];
    this.rope = null;
    this.hintSparkle = null;
    this.onTable = [];
    this.babiTalks = 0;
    this.chefTalks = 0;
    this.waiterTalks = 0;
  }

  protected override interactiveActors(): Actor[] {
    return [...this.cast];
  }

  protected override async interactWithActor(actor: Actor): Promise<void> {
    if (actor instanceof Patron) await this.talkTo(actor as Patron<PeruRole>);
  }

  protected override async interact(interaction: Interaction): Promise<void> {
    const handler = this.handlers[interaction.id];
    if (handler) await handler(interaction);
    else await super.interact(interaction);
  }

  protected override updateContent(): void {
    // The kitchen's sounds play only while Luís is in the kitchen.
    const inKitchen = this.hero.feet.y < KITCHEN_BOTTOM;
    if (inKitchen && !this.kitchenLoop) {
      this.kitchenLoop = this.gameAudio.loop(PERU_AUDIO.kitchen.key, PERU_VOLUMES.kitchen);
    } else if (!inKitchen && this.kitchenLoop) {
      this.kitchenLoop.stop();
      this.kitchenLoop = null;
    }
  }

  protected override onLeave(): void {
    this.ambient.forEach((a) => a.stop());
    this.ambient = [];
    this.kitchenLoop?.stop();
    this.kitchenLoop = null;
    this.stoppers.forEach((s) => s());
    this.stoppers = [];
    this.hintSparkle?.remove();
    this.menuView.close();
    this.bookView.close();
    this.slideshow.close();
    this.painting.close();
    this.cast.forEach((p) => p.destroy());
    this.cast = [];
    super.onLeave();
    this.unloadAssets();
  }

  /** Frees the restaurant's textures, sounds and map once the scene is gone (Pi memory). */
  private unloadAssets(): void {
    const game = this.game;
    game.events.once(Phaser.Core.Events.POST_STEP, () => {
      if (this.scene.isActive()) return; // re-entered meanwhile: keep everything
      unloadCharacters(this, PERU_CAST_IDS);
      const keys = [
        ...Object.values(PERU_SHEETS).map((s) => s.key),
        ...Object.values(PERU_IMAGES).map((i) => i.key),
        PERU_LIGHT.key,
        ...PERU_MAP.tilesets.map((t) => t.key),
      ];
      for (const key of keys) if (game.textures.exists(key)) game.textures.remove(key);
      for (const { key } of Object.values(PERU_AUDIO)) {
        game.sound.removeByKey(key);
        game.cache.audio.remove(key);
      }
      game.cache.tilemap.remove(PERU_MAP.key);
    });
  }

  // --- setup -----------------------------------------------------------------------------

  private createLighting(): void {
    const { widthInPixels: w, heightInPixels: h } = this.tiled.map;
    this.add
      .rectangle(0, 0, w, h, EVENING.color, EVENING.alpha)
      .setOrigin(0)
      .setDepth(EVENING_DEPTH);
    for (const light of parsePeruLights(this.tiled.objects(PERU_LAYERS.lighting))) {
      const style = LIGHT_KINDS[light.kind];
      const glow = this.add
        .image(light.x, light.y, PERU_LIGHT.key)
        .setScale((style.radius * 2) / PERU_LIGHT.size)
        .setTint(style.color)
        .setAlpha(style.alpha)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(LIGHT_DEPTH);
      if (light.kind === 'candle') {
        // The candle on the date table flickers a little (one tween, no per-pixel work).
        this.tweens.add({
          targets: glow,
          alpha: style.alpha * 0.7,
          duration: 380,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.InOut',
        });
      }
    }
  }

  private createCast(): void {
    const routes = parseRoutes(this.tiled.objects(PERU_LAYERS.routes));
    for (const placement of parsePatrons(this.tiled.objects(PERU_LAYERS.npcs), PERU_ROLES)) {
      const patron = new Patron<PeruRole>(
        this,
        placement,
        this.nav,
        routes.get(placement.route) ?? [],
      );
      patron.sprite.depthBase = this.characterDepth;
      if (placement.role === 'waiter') this.physics.add.collider(this.hero, patron.sprite);
      this.cast.push(patron);
    }
    // Overheard bits from the tables, cutlery now and then.
    const chatter = this.time.addEvent({ delay: 4600, loop: true, callback: () => this.chatter() });
    this.stoppers.push(() => chatter.remove());
  }

  private babiRestaurantSpots(): NpcSpot[] {
    return babiRestaurantSpots(
      parseNpcSpots(this.tiled.objects(PERU_LAYERS.npcSpots)),
      this.save.data.restaurant.kitchenUnlocked,
      BABI_AT_RESTAURANT.kitchenSpots,
    );
  }

  protected override babiSpots(): readonly NpcSpot[] {
    return this.babiRestaurantSpots();
  }

  /** Her routine brings her here (CompanionManager); `at`: she stays after a walk together. */
  protected override createIndependentBabi(at: Point | null): Companionable | null {
    if (!at && !babiPresent(BABI_AT_RESTAURANT.presence, Math.random())) return null;
    const spots = this.babiRestaurantSpots();
    const start = pickRestaurantSpot(spots, BABI_AT_RESTAURANT.spot, Math.random());
    if (!start) return null;
    const placement: NpcPlacement = {
      characterId: 'babi',
      x: at?.x ?? start.x,
      y: at?.y ?? start.y,
      facing: start.facing,
      behavior: 'resident',
      wanderRadius: 0,
    };
    const babi = new Resident(this, placement, this.nav, spots, [45000, 90000]);
    babi.sprite.depthBase = this.characterDepth;
    if (!at) babi.goTo(start);
    return babi;
  }

  protected override babiGreeting(): string | null {
    return this.companions.companion ? null : BABI_LINES.greeting;
  }

  protected override babiTalkLine(): string | null {
    return cycleLine(BABI_LINES.talk, this.babiTalks++);
  }

  protected override babiActivityHandlers(): Readonly<Record<string, BabiActivityHandler>> {
    const sit = (share: boolean) => async (babi: Companionable) => {
      await this.say(BABI_NAME, BABI_LINES.invite);
      babi.release(0);
      await this.sitAtDateTable(share);
    };
    return {
      ...super.babiActivityHandlers(),
      sit_together: sit(false),
      shared_meal: sit(true),
      see_menu: async () => {
        await this.say(BABI_NAME, BABI_LINES.menu);
        await this.openMenu();
      },
    };
  }

  /** The cord across the kitchen door, until the chef says Luís may come in. */
  private createKitchenDoor(): void {
    if (this.save.data.restaurant.kitchenUnlocked) return;
    DOOR_TILES.forEach((t) => this.blockedTiles.add(t));
    this.rope = this.physics.add
      .staticImage(15 * TILE, 10 * TILE + 12, PERU_IMAGES.rope.key)
      .setDepth(this.characterDepth - 1);
    this.physics.add.collider(this.hero, this.rope);
  }

  private async openKitchenDoor(): Promise<void> {
    this.save.update((d) => {
      d.restaurant.kitchenUnlocked = true;
    });
    DOOR_TILES.forEach((t) => this.blockedTiles.delete(t));
    const rope = this.rope;
    this.rope = null;
    if (!rope) return;
    rope.disableBody(true, false);
    await this.tween({ targets: rope, alpha: 0, y: rope.y - 6, duration: 500 });
    rope.destroy();
    this.fx.burst('sparkle', 15 * TILE, 10 * TILE + 8, 6, 14);
  }

  /** Steam over the stove's pot, a sizzle now and then while Luís is in the kitchen. */
  private createKitchenFx(): void {
    const stove = this.stationCenter('stove');
    if (!stove) return;
    const steam = this.peruIcon('steam0', stove.x - 8, stove.y - 14, this.characterDepth + 2);
    steam.setAlpha(0.8);
    let k = 0;
    const timer = this.time.addEvent({
      delay: 450,
      loop: true,
      callback: () => {
        k = 1 - k;
        steam.setFrame(peruFxFrame(k ? 'steam1' : 'steam0'));
        if (k && this.hero.feet.y < KITCHEN_BOTTOM && Math.random() < 0.12) {
          this.gameAudio.playEffect(PERU_AUDIO.sizzle.key, 0.25);
        }
      },
    });
    this.stoppers.push(() => timer.remove());
  }

  /** A golden sparkle near the date table, until its memory is found. */
  private createDateHint(): void {
    if (!DATE_MEMORY.hint || this.save.isMemoryDiscovered(DATE_MEMORY_ID)) return;
    const c = this.zoneCenter('peruvian_date_table');
    this.hintSparkle = this.time.addEvent({
      delay: 1400,
      loop: true,
      callback: () => {
        const s = this.peruIcon(
          Math.random() < 0.5 ? 'sparkle0' : 'sparkle1',
          c.x + Phaser.Math.Between(-18, 18),
          c.y + Phaser.Math.Between(-14, 6),
          this.characterDepth + 3,
        );
        this.tweens.add({
          targets: s,
          y: s.y - 8,
          alpha: { from: 1, to: 0 },
          duration: 1100,
          onComplete: () => s.destroy(),
        });
      },
    });
  }

  private createAmbience(): void {
    for (const [sound, volume] of [
      [PERU_AUDIO.murmur, PERU_VOLUMES.murmur],
      [PERU_AUDIO.music, PERU_VOLUMES.music],
    ] as const) {
      const loop = this.gameAudio.loop(sound.key, volume);
      if (loop) this.ambient.push(loop);
    }
  }

  private chatter(): void {
    if (this.isBusy) return;
    const view = this.cameras.main.worldView;
    const seated = this.cast.filter(
      (p) => p.sprite.pose === 'sit' && view.contains(p.sprite.x, p.sprite.y),
    );
    const p = Phaser.Utils.Array.GetRandom(seated) as Patron<PeruRole> | undefined;
    if (p && Math.random() < 0.55) {
      this.fx.speech(p.sprite, Phaser.Utils.Array.GetRandom([...CHATTER]) as string, 1500);
    }
    if (Math.random() < 0.25) this.gameAudio.playEffect(PERU_AUDIO.cutlery.key, 0.15);
  }

  // --- helpers -------------------------------------------------------------------------------

  private recipeState() {
    const d = this.save.data;
    return { recipes: d.restaurant.recipes, inventory: d.inventory.ingredients };
  }

  private peruIcon(frame: PeruFxFrame, x: number, y: number, depth = 700) {
    return this.add
      .sprite(Math.round(x), Math.round(y), PERU_SHEETS.fx.key, peruFxFrame(frame))
      .setDepth(depth);
  }

  private stationCenter(id: string): Point | null {
    const zone = this.world.interactions.find(
      (i) => i.id === 'cooking_station' && i.variant === id,
    );
    return zone ? shapeCenter(zone.shape) : null;
  }

  private byRole(role: PeruRole): Patron<PeruRole> | undefined {
    return this.cast.find((p) => p.role === role);
  }

  private tween(config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
    return new Promise((resolve) => {
      this.tweens.add({ ...config, onComplete: () => resolve() });
    });
  }

  /** Shows a view and forwards buttons to it until it asks to close. */
  private async runView(press: (button: string) => 'close' | string): Promise<void> {
    await this.modalView((button) => press(button) !== 'close');
  }

  // --- the menu and the recipe book --------------------------------------------------------

  /** The menu card. Seated at the table (`ordering`), A orders a dish: returned, else null. */
  private async openMenu(ordering = false): Promise<RecipeDefinition | null> {
    this.menuView.open(ordering);
    let ordered: RecipeDefinition | null = null;
    await this.runView((b) => {
      const r = this.menuView.press(b);
      if (r === 'order') ordered = this.menuView.selected ?? null;
      return r === 'order' ? 'close' : r;
    });
    this.menuView.close();
    return ordered;
  }

  private async openBook(recipeId?: string): Promise<void> {
    this.gameAudio.playEffect(PERU_AUDIO.page.key, 0.5);
    this.bookView.open(recipeId);
    await this.runBook();
    this.bookView.close();
  }

  /** The book takes buttons until B (page turns rustle). */
  private async runBook(): Promise<void> {
    await this.runView((b) => {
      const r = this.bookView.press(b);
      if (r.type === 'turn') this.gameAudio.playEffect(PERU_AUDIO.page.key, 0.3);
      return r.type === 'close' ? 'close' : r.type;
    });
  }

  // --- the date table and its memory ------------------------------------------------------------

  private async dateTable(): Promise<void> {
    // On a later visit, BMO notices it is the same table (docs/discoveries.md).
    await this.discoveryAt(SPOTS.peruDateTable);
    const choice = await this.choose(
      [
        { id: 'sit', label: 'Sentar' },
        { id: 'menu', label: 'Examinar o cardápio' },
        { id: 'remember', label: 'Relembrar um momento' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: DATE_TABLE.title },
    );
    if (choice === 'sit') await this.sitAtDateTable();
    else if (choice === 'menu') await this.openMenu();
    else if (choice === 'remember') await this.remember();
  }

  /**
   * The memory: movement stops, the world fades out, an optional line, then the photo in
   * its frame with the title and the memory's sound. A or B returns. Revisits are unlimited.
   */
  private async remember(): Promise<void> {
    const first = !this.save.isMemoryDiscovered(DATE_MEMORY_ID);
    const { width, height } = this.scale;
    const dark = this.add
      .rectangle(0, 0, width, height, 0x1a1014, 1)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(FADE_DEPTH)
      .setAlpha(0);
    await this.tween({ targets: dark, alpha: 0.92, duration: 700 });
    if (DATE_MEMORY.intro) {
      const line = bitmapText(this, width / 2, height / 2 - 12, DATE_MEMORY.intro)
        .setOrigin(0.5)
        .setCenterAlign()
        .setMaxWidth(300)
        .setTint(0xf3e6cc)
        .setScrollFactor(0)
        .setDepth(FADE_DEPTH + 1)
        .setAlpha(0);
      await this.tween({ targets: line, alpha: 1, duration: 600 });
      await this.waitForButtonOr(2600, ['a', 'b']);
      await this.tween({ targets: line, alpha: 0, duration: 400 });
      line.destroy();
    }
    if (first) {
      this.save.discoverMemory(DATE_MEMORY_ID);
      this.hintSparkle?.remove();
      this.hintSparkle = null;
    }
    await this.viewMemory(DATE_MEMORY_ID, { announce: first });
    await this.tween({ targets: dark, alpha: 0, duration: 600 });
    dark.destroy();
  }

  /**
   * Luís sits at the date table (south chair). Babi, when she is here (following him or in
   * the room), sits across from him right away: no extra step (beta-test feedback).
   */
  private async sitAtDateTable(share = false): Promise<void> {
    const { luis: seat, babi: babiSeat } = tableSeats(this.seats, DATE_TABLE_ID);
    if (!seat) return;
    const back = { x: this.hero.x, y: this.hero.y };
    const backFacing = this.hero.facing;
    await this.seat(this.hero, seat);
    await this.say('Luís', DATE_TABLE.sit);
    let babiBack: Point | null = null;
    const seatBabi = async () => {
      const babi = this.babi;
      if (!babi || !babiSeat || babiBack) return;
      babi.hold();
      babiBack =
        babi.sprite.pose === 'stand'
          ? { x: babi.sprite.x, y: babi.sprite.y }
          : this.besideSeat(babiSeat);
      await this.seat(babi.sprite, babiSeat);
      await this.say(BABI_NAME, DATE_TABLE.together);
      // Chapter IV's first objective: the date itself (cartography/chapters.ts).
      this.save.update((d) => void completeEvent(d, DATE_NIGHT.event), {
        priority: 'important',
        reason: 'date_night',
      });
    };
    if (this.babi) await seatBabi();
    else await this.say('Luís', DATE_TABLE.alone);
    if (share && babiBack) await this.shareMealHere();

    let dateTalked = false; // the date conversation, once per sitting
    let dateChat = false; // then, once, what Luís says (expression/content.ts peru_mesa)
    for (;;) {
      const button = await this.waitForButton(['a', 'b', 'start'], 'A: opções  B: levantar');
      if (button !== 'a') break;
      const together = Boolean(babiBack);
      const choice = await this.choose(
        [
          { id: 'menu', label: 'Ver o cardápio e pedir' },
          ...(together && preparedMeals(this.save.data).length
            ? [{ id: 'share', label: SHARED_MEAL.invite }]
            : []),
          { id: 'talk', label: 'Conversar' },
          { id: 'memory', label: 'Acessar uma memória' },
          { id: 'up', label: 'Levantar' },
        ],
        { title: DATE_TABLE.title },
      );
      if (choice === 'up') break;
      if (choice === 'menu') {
        const dish = await this.openMenu(true);
        if (dish) await this.orderMeal(dish, together);
      } else if (choice === 'share') await this.shareMealHere();
      else if (choice === 'talk') {
        if (together && !dateTalked) {
          dateTalked = true;
          for (const line of DATE_TABLE.talk) await this.say(line.speaker, line.text);
        } else if (together && !dateChat) {
          // B leaves it for later (nothing recorded); the next "Conversar" offers it again.
          dateChat = (await this.expressive('peru_mesa')) !== null;
        } else if (together) {
          await this.say(BABI_NAME, cycleLine(BABI_LINES.talk, this.babiTalks++));
        } else await this.say('Luís', DATE_TABLE.noBabi);
      } else if (choice === 'memory') await this.remember();
    }
    this.onTable.forEach((o) => o.destroy());
    this.onTable = [];
    const babi = this.babi;
    if (babi && babiBack) {
      await this.standUp(babi.sprite, babiBack, 'down');
      babi.release();
    }
    await this.standUp(this.hero, back, backFacing);
  }

  /** The waiter brings the dish ordered from the menu card to the table. */
  private async orderMeal(recipe: RecipeDefinition, together: boolean): Promise<void> {
    this.save.update((d) => {
      discoverRecipe(d, recipe.id);
    });
    const table = this.zoneCenter('peruvian_date_table');
    const waiter = this.byRole('waiter');
    if (waiter) {
      await waiter.walkTo({ x: table.x - 24, y: table.y + 6 }, 'right');
    }
    this.gameAudio.playEffect(PERU_AUDIO.serve.key, 0.5);
    const frame: PeruFxFrame =
      recipe.id === 'chicha_morada' ? 'chicha' : recipe.id === 'pisco_sour' ? 'pisco' : 'plate';
    for (const dy of together ? [-6, 6] : [6]) {
      const icon = this.peruIcon(frame, table.x, table.y + dy, this.characterDepth - 1);
      this.onTable.push(icon);
      if (frame === 'plate') {
        const steam = this.peruIcon('steam0', table.x, table.y + dy - 10, this.characterDepth + 1);
        steam.setAlpha(0.6);
        this.onTable.push(steam);
        this.tweens.add({ targets: steam, alpha: 0, y: steam.y - 6, duration: 2400, delay: 600 });
      }
    }
    await this.say(PERU_NAMES.waiter, WAITER_LINES.serve);
    waiter?.release();
    if (together && DATE_TABLE.sharedMealHook) await DATE_TABLE.sharedMealHook();
  }

  /**
   * "Quer jantar comigo?": Luís and Babi share a dish he cooked. No score, no meter: one
   * meal leaves the inventory, the first time is recorded as an event, and the lines are the
   * owner's placeholders (SHARED_MEAL). The date memory is not involved.
   */
  private async shareMealHere(): Promise<void> {
    const table = this.zoneCenter('peruvian_date_table');
    await this.shareMealWithBabi((mealId) => {
      const frame: PeruFxFrame = mealId === 'meal_chicha_morada' ? 'chicha' : 'plate';
      const placed = [-6, 6].map((dy) =>
        this.peruIcon(frame, table.x, table.y + dy, this.characterDepth - 1),
      );
      this.onTable.push(...placed);
      this.gameAudio.playEffect(PERU_AUDIO.serve.key, 0.5);
      return placed;
    });
    this.onTable = this.onTable.filter((o) => o.active);
  }

  private besideSeat(seat: Point): Point {
    const tile = this.nav.nearestWalkable(this.nav.tileAt(seat));
    return tile ? this.nav.feetOf(tile) : { x: this.hero.x, y: this.hero.y };
  }

  // --- decorations --------------------------------------------------------------------------------

  private async machuPicchu(): Promise<void> {
    this.painting.open('machu_picchu', MACHU_PICCHU.title);
    await this.say(MACHU_PICCHU.title, MACHU_PICCHU.description);
    const clues = Object.values(MACHU_PICCHU.clues);
    const choice = await this.choose(
      [
        { id: 'info', label: 'Saber mais' },
        ...(clues.length ? [{ id: 'clue', label: 'Procurar pistas' }] : []),
        { id: 'leave', label: 'Sair' },
      ],
      { title: MACHU_PICCHU.title },
    );
    if (choice === 'info') await this.say(MACHU_PICCHU.title, MACHU_PICCHU.info);
    else if (choice === 'clue') await this.say(MACHU_PICCHU.title, clues);
    this.painting.close();
  }

  private async landscape(
    id: 'vinicunca',
    text: { title: string; description: string; info: string },
  ): Promise<void> {
    this.painting.open(id, text.title);
    await this.say(text.title, [text.description, text.info]);
    this.painting.close();
  }

  private async tv(): Promise<void> {
    this.slideshow.open(TV.hint);
    await this.runView((b) => this.slideshow.press(b));
    this.slideshow.close();
  }

  private async textile(variant: string): Promise<void> {
    const t = TEXTILES[variant] ?? TEXTILES.oeste;
    if (!t) return;
    await this.say(t.title, t.text);
    if (!t.note) return;
    const choice = await this.choose(
      [
        { id: 'info', label: 'Saber mais' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: t.title },
    );
    if (choice === 'info') await this.say(t.title, t.note);
  }

  // --- kitchen ------------------------------------------------------------------------------------

  private async kitchenDoor(): Promise<void> {
    await this.say(
      KITCHEN_DOOR.title,
      this.save.data.restaurant.kitchenUnlocked ? KITCHEN_DOOR.open : KITCHEN_DOOR.closed,
    );
  }

  /** Ring the bell at the pass: the chef comes over. */
  private async serviceWindow(): Promise<void> {
    this.gameAudio.playEffect(PERU_AUDIO.bell.key, 0.5);
    this.fx.float('note1', this.hero.x, this.hero.y - 26, { rise: 6 });
    await this.say(SERVICE_WINDOW.title, SERVICE_WINDOW.call);
    const chef = this.byRole('chef');
    if (!chef) return;
    const pass = this.zone('service_window');
    if (pass) {
      const b = shapeBounds(pass.shape);
      const x = Phaser.Math.Clamp(this.hero.x, b.x + 8, b.x + b.width - 8);
      await chef.walkTo({ x, y: b.y - 2 }, 'down');
    }
    await this.talkToChef();
    chef.release();
  }

  private async talkToChef(): Promise<void> {
    const restaurant = this.save.data.restaurant;
    if (!restaurant.kitchenUnlocked) {
      // The first meeting is the cooking introduction itself: its own greeting and the lost
      // pages are said once (they used to be said twice, beta-test feedback).
      await this.say(PERU_NAMES.chef, [...CHEF_COOKING.intro]);
      // How Luís answers the chef is the player's (expression/content.ts).
      await this.expressive('peru_chef');
      await this.openKitchenDoor();
      await this.say(PERU_NAMES.chef, CHEF_LINES.kitchenOpen);
      await this.teachFirstRecipe();
      return;
    }
    // A word on how Luís looks today (a title, an outfit; docs/discoveries.md).
    await this.discoveryAt(SPOTS.peruChef, { names: { npc: PERU_NAMES.chef } });
    const introDone = cookingIntroDone(this.save.data);
    const toReturn = pagesToReturn(restaurant.recipes);
    const meals = preparedMeals(this.save.data);
    const choice = await this.choose(
      [
        { id: 'talk', label: 'Conversar' },
        introDone
          ? { id: 'cook', label: CHEF_COOKING.cookWithChef }
          : { id: 'intro', label: CHEF_COOKING.learnToCook },
        ...(CHEF_QUEST_HOOKS.lostPages.enabled
          ? [{ id: 'pages', label: toReturn.length ? 'Entregar uma página' : 'Páginas perdidas' }]
          : []),
        ...(meals.length ? [{ id: 'serve', label: COOKING_TEXT.actions.serve }] : []),
        { id: 'book', label: 'Ver o livro de receitas' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: PERU_NAMES.chef },
    );
    if (choice === 'talk') {
      // Something he heard about Luís's cooking comes first (docs/discoveries.md).
      if (await this.discoveryAt(SPOTS.peruChefTalk, { names: { npc: PERU_NAMES.chef } })) return;
      await this.say(PERU_NAMES.chef, this.chefSmallTalk());
    } else if (choice === 'intro') {
      await this.cookingIntro();
    } else if (choice === 'cook') {
      await this.cookHere(true);
    } else if (choice === 'pages') {
      const id = toReturn[0];
      const recipe = id ? recipeById(id) : undefined;
      if (!recipe) {
        await this.say(PERU_NAMES.chef, CHEF_LINES.noPages);
        return;
      }
      await this.returnPage(recipe);
    } else if (choice === 'serve') {
      await this.serveToChef();
    } else if (choice === 'book') {
      await this.openBook();
    }
  }

  /** The chef recognises what Luís learned and cooked (no scores, just kind words). */
  private chefSmallTalk(): string {
    const recipes = this.save.data.restaurant.recipes;
    const learned = learnedRecipes(recipes);
    const lines: string[] = [CHEF_LINES.stories, ...CHEF_LINES.busy];
    // The chef only talks about his own recipes (not the ones Luís found elsewhere).
    for (const r of learned.filter((x) => !x.secret)) {
      lines.push(
        (recipes[r.id]?.timesCooked ?? 0) > 0
          ? CHEF_COOKING.prepared(r.name)
          : CHEF_COOKING.learnedNotCooked(r.name),
      );
    }
    return cycleLine(lines, this.chefTalks++);
  }

  /**
   * The cooking introduction (configurable lines): the chef teaches the Ceviche Peruano and
   * gives its ingredients, in one saved change. No other quest is needed.
   */
  private async cookingIntro(): Promise<void> {
    await this.say(PERU_NAMES.chef, [...CHEF_COOKING.intro]);
    await this.teachFirstRecipe();
  }

  /** The Ceviche Peruano and its ingredients, in one saved change. */
  private async teachFirstRecipe(): Promise<void> {
    let gift = false;
    this.save.update(
      (d) => {
        gift = chefTeachesFirstRecipe(d).gift;
      },
      { priority: 'important', reason: 'cooking_intro' },
    );
    await this.say(PERU_NAMES.chef, [...CHEF_COOKING.firstRecipe]);
    const ceviche = recipeById(FIRST_RECIPE);
    if (ceviche) this.toast.show(COOKING_TEXT.learnedRecipe, ceviche.name);
    if (gift) this.toast.show(CHEF_COOKING.giftToast, COOKING_TEXT.giftHint);
  }

  /**
   * Cooking here. `withChef`: from the chef's menu (the Ceviche tutorial the first time).
   * The restaurant stays paused underneath and resumes where it was.
   */
  private async cookHere(withChef: boolean): Promise<void> {
    const d = this.save.data;
    const tutorial = withChef && !d.cooking.tutorials.includes(FIRST_RECIPE);
    const result = await this.startCooking({
      kitchenId: KITCHENS.peruvian_restaurant.id,
      mode: 'cook',
      ...(tutorial ? { recipeId: FIRST_RECIPE, tutorial: true } : {}),
    });
    const outcome = result.value;
    if (result.status === 'completed' && outcome?.serve) await this.serveToChef(outcome);
  }

  /** The chef tastes a prepared dish (it is eaten: one less in the inventory). */
  private async serveToChef(outcome?: CookingOutcome): Promise<void> {
    const meals = preparedMeals(this.save.data);
    let mealId = outcome?.recipeId ? `meal_${outcome.recipeId}` : null;
    if (!mealId || !meals.some(([id]) => id === mealId)) {
      if (meals.length === 0) return;
      const pick = await this.choose(
        [
          ...meals.map(([id, n]) => ({ id, label: `${itemName(id)} (${n})` })),
          { id: 'back', label: 'Voltar' },
        ],
        { title: COOKING_TEXT.actions.serve },
      );
      if (!pick || pick === 'back') return;
      mealId = pick;
    }
    const id = mealId;
    let served = false;
    this.save.update(
      (draft) => {
        served = removeItem(draft, id, 1, 'stack');
      },
      { priority: 'important', reason: 'serve_meal' },
    );
    if (!served) return;
    this.gameAudio.playEffect(PERU_AUDIO.serve.key, 0.5);
    const recipeId = id.replace(/^meal_/, '');
    const best = this.save.data.restaurant.recipes[recipeId]?.bestResult ?? 0;
    const tier = outcome?.tier ?? (['first_try', 'tasty', 'delicious', 'master'][best] as string);
    await this.say(PERU_NAMES.chef, [COOKING_TEXT.served, CHEF_COOKING.tasting[tier] ?? '']);
  }

  /** Luís gives a recovered page back: it is restored into the notebook and learned. */
  private async returnPage(recipe: RecipeDefinition): Promise<void> {
    await this.say(PERU_NAMES.chef, CHEF_LINES.returnPage(recipe.name));
    this.bookView.open(recipe.id);
    this.gameAudio.playEffect(PERU_AUDIO.page.key, 0.6);
    this.save.update((d) => {
      learnRecipe(d, recipe.id);
    });
    await this.bookView.playRestoration();
    this.toast.show(PAGE_TEXT.found, recipe.name, () => {
      const icon = this.add
        .image(this.hero.x, this.hero.y - 30, PERU_SHEETS.dishes.key, recipe.frame)
        .setDepth(UI_DEPTH - 6);
      this.tweens.add({
        targets: icon,
        y: icon.y - 10,
        alpha: { from: 1, to: 0 },
        duration: 1800,
        onComplete: () => icon.destroy(),
      });
      this.fx.burst('sparkle', this.hero.x, this.hero.y - 20, 8, 16);
    });
    await this.runBook();
    this.bookView.close();
    await this.say(PERU_NAMES.chef, CHEF_LINES.learned(recipe.name));
  }

  /**
   * A kitchen station: cook (prep counter, mixing table, stove, plating), take ingredients
   * (fridge, pantry, vegetable crate, spice shelf), serve (the pass) or just look.
   */
  private async station(id: string): Promise<void> {
    if (!isCookingStationId(id)) return;
    const station = COOKING_STATIONS[id];
    const kitchen = KITCHENS.peruvian_restaurant;
    const d = this.save.data;
    const learned = learnedRecipes(d.restaurant.recipes).length > 0;
    if (station.role === 'cook') {
      if (!learned) {
        await this.say(station.name, [station.description, STATION_LINES.later]);
        return;
      }
      await this.cookHere(false);
      return;
    }
    if (station.role === 'source') {
      const source = kitchen.sources.find((s) => s.id === id);
      if (!source || !learned) {
        await this.say(station.name, station.description);
        return;
      }
      let taken: Record<string, number> = {};
      this.save.update(
        (draft) => {
          taken = takeFromSource(draft, source);
        },
        { priority: 'normal', reason: 'take_ingredients' },
      );
      const names = Object.entries(taken).map(([i, n]) => `${n}x ${itemName(i)}`);
      if (names.length) {
        this.gameAudio.playEffect(PERU_AUDIO.cutlery.key, 0.3);
        await this.say(station.name, [`Luís pega: ${names.join(', ')}.`]);
      } else {
        await this.say(station.name, [station.description, 'Você já tem o que precisa daqui.']);
      }
      return;
    }
    if (station.role === 'serve' && preparedMeals(d).length) {
      await this.serveToChef();
      return;
    }
    await this.say(station.name, station.description);
  }

  // --- people ---------------------------------------------------------------------------------------

  private async talkTo(person: Patron<PeruRole>): Promise<void> {
    if (person.role === 'chef') {
      person.hold(this.hero.feet);
      await this.talkToChef();
      person.release();
      return;
    }
    if (person.role === 'waiter') {
      await this.talkToWaiter(person);
      return;
    }
    person.hold(this.hero.feet);
    await this.say(PERU_NAMES[person.role], cycleLine(CUSTOMER_LINES[person.role], person.talks++));
    person.release();
  }

  private async talkToWaiter(waiter: Patron<PeruRole>): Promise<void> {
    waiter.hold(this.hero.feet);
    if (this.waiterTalks === 0) await this.say(PERU_NAMES.waiter, WAITER_LINES.welcome);
    const choice = await this.choose(
      [
        { id: 'menu', label: 'Ver o cardápio' },
        { id: 'order', label: 'Pedir uma refeição' },
        { id: 'talk', label: 'Conversar' },
        { id: 'leave', label: 'Sair' },
      ],
      { title: PERU_NAMES.waiter },
    );
    if (choice === 'menu') {
      await this.say(PERU_NAMES.waiter, WAITER_LINES.menu);
      await this.openMenu();
    } else if (choice === 'order') {
      await this.say(PERU_NAMES.waiter, 'Sente-se na mesa especial, que eu levo até lá!');
    } else if (choice === 'talk') {
      await this.say(PERU_NAMES.waiter, cycleLine(WAITER_LINES.talk, waiter.talks++));
    }
    this.waiterTalks++;
    waiter.release();
  }
}
