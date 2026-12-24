import Phaser from 'phaser';
import { RECORD_SHOW, SPOTS } from '../discoveries/content';
import {
  createCharacterAnimations,
  preloadCharacters,
  unloadCharacters,
} from '../characters/assets';
import { Patron } from '../entities/Patron';
import { UI_DEPTH } from '../overworld/ui';
import type { Interaction } from '../overworld/world';
import { cycleLine, parsePatrons, parseRoutes, tableSeats } from '../uba/model';
import {
  DUNGEON_PATH,
  DUNGEON_PATH_TEXT,
  ENCHIRIDION_TEXT,
  ARCHIVE,
  CATALOG,
  LIBRARIAN_LINES,
  LIBRARY_AUDIO,
  LIBRARY_CAST_IDS,
  LIBRARY_EXTRAS,
  LIBRARY_LAYERS,
  LIBRARY_LOCATION_ID,
  LIBRARY_MAP,
  LIBRARY_MAP_ID,
  LIBRARY_NAME,
  LIBRARY_NAMES,
  LIBRARY_ROLES,
  LIBRARY_SUBTITLE,
  LIBRARY_TINT,
  LIBRARY_VOLUMES,
  LIGHT_KINDS,
  MYSTERIOUS_BOOK,
  NOTICEBOARD,
  READING_NOOK,
  RECEPTION,
  RETURN_COUNTER,
  RULES,
  SECRET_SHELF,
  SHELF_MENU,
  SHELVES,
  STUDENT_LINES,
  STUDY_TABLE,
  UNESP_IMAGES,
  UNESP_LIGHT,
  UNESP_SHEETS,
  unespFxFrame,
  type LibraryRole,
} from '../unesp/content';
import { noticeLibraryStrangeness } from '../unesp/dungeon';
import {
  canRelate,
  enchiridionStep,
  librarianHint,
  registerIllustration,
  relationRecords,
  restoreDrawing,
  showIllustration,
} from '../unesp/enchiridion';
import { isEventDone } from '../state/actions';
import {
  booksOnShelf,
  catalogSearch,
  doorOpen,
  doorTiles,
  parseLockedDoors,
  parseUnespLights,
  type LockedDoor,
} from '../unesp/model';
import { BookView, TomeView, type TomeState } from '../unesp/views';
import type { AmbientLoop } from '../worldmap/audio';
import type { Actor } from './ExplorationScene';
import { sceneInUse } from '../core/sceneStatus';
import { HomeScene, TILE } from './HomeScene';
import { ENDING_TEXT, aftermathLines, completeAftermath, endingStage } from '../ending/ending';
import { BABI_NAME } from '../babi/content';
import { Character } from '../entities/Character';
import { CALLBACKS, GOETHE_BOOK_ID } from '../expression/content';
import { isMomentSeen } from '../expression/model';

const TINT_DEPTH = 100;
const LIGHT_DEPTH = 110;

/**
 * Biblioteca da UNESP (`unesp_library`): an ordinary university library — reception, reading
 * room, collections and a restricted archive — whose suspicious shelf hides the passage to
 * the dungeon (`unesp_library_dungeon`). The passage stays closed until a future quest sets
 * `library.dungeonUnlocked`; nothing here is mandatory.
 *
 * Every `Interactive` object has a handler below, keyed by `interactionId`. Static lighting
 * (a tint plus baked additive glows), five fictional NPCs, assets loaded on entry and freed
 * on exit.
 */

/** The Enchiridion's close-up: its cover and the two states of the sheet in its back cover. */
const TOME_IMAGES = [UNESP_IMAGES.tome, UNESP_IMAGES.tomeSheetErased, UNESP_IMAGES.tomeSheet];

export class UnespLibraryScene extends HomeScene {
  private cast: Patron<LibraryRole>[] = [];
  private ambient: AmbientLoop[] = [];
  private stoppers: (() => void)[] = [];
  private doors: LockedDoor[] = [];
  private bookView!: BookView;
  private tomeView!: TomeView;
  private talks = new Map<string, number>();
  /** The ending is tried once per visit (never loops if something fails). */
  private endingTried = false;

  private readonly handlers: Record<string, (i: Interaction) => Promise<void>> = {
    library_bookshelf: (i) => this.bookshelf(i.variant ?? ''),
    library_computer: () => this.computer(),
    library_study_table: (i) => this.studyTable(i.variant ?? ''),
    library_reading_nook: () => this.say(READING_NOOK.title, READING_NOOK.text),
    library_reception: () => this.reception(),
    library_return_counter: () => this.returnCounter(),
    library_rules: () => this.say(RULES.title, [...RULES.text]),
    library_noticeboard: () => this.say(NOTICEBOARD.title, [...NOTICEBOARD.text]),
    library_archive_shelf: () => this.archiveShelf(),
    library_archive_door: () => this.archiveDoor(),
    unesp_secret_shelf: () => this.secretShelf(),
    unesp_mysterious_book: () => this.mysteriousBook(),
  };

  constructor() {
    super({
      key: LIBRARY_MAP_ID,
      map: LIBRARY_MAP,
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
    preloadCharacters(this, LIBRARY_CAST_IDS);
    for (const sheet of Object.values(UNESP_SHEETS)) {
      if (!this.textures.exists(sheet.key)) {
        this.load.spritesheet(sheet.key, sheet.url, {
          frameWidth: sheet.frameWidth,
          frameHeight: sheet.frameHeight,
        });
      }
    }
    for (const image of [...TOME_IMAGES, UNESP_LIGHT]) {
      if (!this.textures.exists(image.key)) this.load.image(image.key, image.url);
    }
    for (const sound of Object.values(LIBRARY_AUDIO)) {
      if (!this.cache.audio.exists(sound.key)) this.load.audio(sound.key, sound.url);
    }
  }

  protected override createContent(): void {
    this.setupHome();
    this.cast = [];
    this.ambient = [];
    this.stoppers = [];
    this.talks = new Map();
    this.endingTried = false;
    createCharacterAnimations(this, LIBRARY_CAST_IDS);
    this.bookView = new BookView(this);
    this.tomeView = new TomeView(this);

    this.createLighting();
    this.createCast();
    this.actors = [...this.cast];
    this.doors = parseLockedDoors(this.tiled.objects(LIBRARY_LAYERS.lockedDoors));
    // Closed doors are runtime blockers for NPC paths (the map itself stays open).
    for (const door of this.doors) {
      if (!doorOpen(door, this.save.data))
        doorTiles(door, TILE).forEach((t: string) => this.blockedTiles.add(t));
    }
    const room = this.gameAudio.loop(LIBRARY_AUDIO.room.key, LIBRARY_VOLUMES.room);
    if (room) this.ambient.push(room);

    this.showBanner(LIBRARY_NAME, LIBRARY_SUBTITLE, true);
    this.discoverLocation(LIBRARY_LOCATION_ID);
  }

  protected override storyBeat(): (() => Promise<void>) | null {
    if (!this.endingTried && endingStage(this.save.data) === 'aftermath') {
      this.endingTried = true;
      return () => this.aftermath();
    }
    return super.storyBeat();
  }

  // --- the ending (ending/ending.ts) ----------------------------------------------------

  /**
   * Back from the Câmara do Vazio: the ordinary library, its usual sounds, Luís and Babi
   * together, a quiet moment, then Babi and BMO. The Rede de Afetos becomes permanent.
   */
  private async aftermath(): Promise<void> {
    const babi = this.babi?.sprite ?? this.standInBabi();
    this.hero.stopAndFace('right');
    babi.stopAndFace('left');
    await this.wait(2600);
    await this.say(BABI_NAME, [...ENDING_TEXT.babi]);
    await this.bmoSay(aftermathLines(this.save.data));
    this.save.update((d) => void completeAftermath(d), {
      priority: 'important',
      reason: 'ending_aftermath',
    });
    this.toast.show(ENDING_TEXT.newDiscovery, ENDING_TEXT.networkName);
    await this.wait(2200);
    await this.epilogue();
  }

  /**
   * Babi beside Luís when she was not following him (she came out of the chamber with him).
   * Only for this visit; her usual routines take over on the next map.
   */
  private standInBabi(): Character {
    const style = this.save.data.babiStyle;
    const babi = new Character(this, this.hero.x + 18, this.hero.y, 'babi', {
      outfit: style.outfit,
      facing: 'left',
    });
    (babi.body as Phaser.Physics.Arcade.Body).enable = false;
    if (babi.isAccessoryVisible('crown') !== style.crown)
      babi.setAccessoryVisible('crown', style.crown);
    babi.setDepth(this.hero.depth);
    return babi;
  }

  protected override interactiveActors(): Actor[] {
    return [...this.cast];
  }

  protected override async interactWithActor(actor: Actor): Promise<void> {
    if (actor instanceof Patron) await this.talkTo(actor as Patron<LibraryRole>);
  }

  protected override async interact(interaction: Interaction): Promise<void> {
    const handler = this.handlers[interaction.id];
    if (handler) return handler(interaction);
    const extra = LIBRARY_EXTRAS[interaction.id];
    if (extra) return this.say(extra.title, extra.text);
    return super.interact(interaction);
  }

  protected override onLeave(): void {
    this.ambient.forEach((a) => a.stop());
    this.ambient = [];
    this.stoppers.forEach((s) => s());
    this.stoppers = [];
    this.bookView.close();
    this.tomeView.close();
    this.cast.forEach((p) => p.destroy());
    this.cast = [];
    super.onLeave();
    this.unloadAssets();
  }

  /** Frees the library's textures, sounds and map once the scene is gone (Pi memory). */
  private unloadAssets(): void {
    const game = this.game;
    game.events.once(Phaser.Core.Events.POST_STEP, () => {
      // Still in use: re-entered, or the dungeon (which shares the sheets) is running.
      // (The dungeon may still be loading its own files: "active" is not enough.)
      if (this.scene.isActive() || sceneInUse(game, 'unesp_library_dungeon')) return;
      unloadCharacters(this, LIBRARY_CAST_IDS);
      const keys = [
        ...Object.values(UNESP_SHEETS).map((s) => s.key),
        ...TOME_IMAGES.map((i) => i.key),
        UNESP_LIGHT.key,
        ...LIBRARY_MAP.tilesets.map((t) => t.key),
      ];
      for (const key of keys) if (game.textures.exists(key)) game.textures.remove(key);
      for (const { key } of Object.values(LIBRARY_AUDIO)) {
        game.sound.removeByKey(key);
        game.cache.audio.remove(key);
      }
      game.cache.tilemap.remove(LIBRARY_MAP.key);
    });
  }

  // --- setup -----------------------------------------------------------------------------------

  private createLighting(): void {
    const { widthInPixels: w, heightInPixels: h } = this.tiled.map;
    this.add
      .rectangle(0, 0, w, h, LIBRARY_TINT.color, LIBRARY_TINT.alpha)
      .setOrigin(0)
      .setDepth(TINT_DEPTH);
    for (const light of parseUnespLights(this.tiled.objects(LIBRARY_LAYERS.lighting))) {
      const style = LIGHT_KINDS[light.kind];
      const glow = this.add
        .image(light.x, light.y, UNESP_LIGHT.key)
        .setScale((style.radius * 2) / UNESP_LIGHT.size)
        .setTint(style.color)
        .setAlpha(style.alpha)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(LIGHT_DEPTH);
      if (light.kind === 'eerie') {
        // The light under the suspicious shelf breathes, slowly (one tween).
        this.tweens.add({
          targets: glow,
          alpha: style.alpha * 0.35,
          duration: 2200,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.InOut',
        });
      }
    }
  }

  private createCast(): void {
    const routes = parseRoutes(this.tiled.objects(LIBRARY_LAYERS.routes));
    for (const placement of parsePatrons(this.tiled.objects(LIBRARY_LAYERS.npcs), LIBRARY_ROLES)) {
      const patron = new Patron<LibraryRole>(
        this,
        placement,
        this.nav,
        routes.get(placement.route) ?? [],
      );
      patron.sprite.depthBase = this.characterDepth;
      if (placement.role === 'student_walker') this.physics.add.collider(this.hero, patron.sprite);
      this.cast.push(patron);
    }
    // The sleeper's z's and, now and then, a page turning somewhere.
    const zzz = this.time.addEvent({
      delay: 2600,
      loop: true,
      callback: () => {
        const sleeper = this.cast.find((p) => p.role === 'student_sleeper');
        if (sleeper) this.fx.float('z', sleeper.sprite.x + 6, sleeper.sprite.y - 24, { rise: 10 });
      },
    });
    const page = this.time.addEvent({
      delay: 9000,
      loop: true,
      callback: () => this.gameAudio.playEffect(LIBRARY_AUDIO.page.key, 0.15),
    });
    this.stoppers.push(
      () => zzz.remove(),
      () => page.remove(),
    );
  }

  // --- people --------------------------------------------------------------------------------

  private nextLine(id: string, lines: readonly string[]): string {
    const n = this.talks.get(id) ?? 0;
    this.talks.set(id, n + 1);
    return cycleLine(lines, n);
  }

  private async talkTo(person: Patron<LibraryRole>): Promise<void> {
    if (person.role === 'librarian') return this.reception();
    person.hold?.();
    await this.say(
      LIBRARY_NAMES[person.role],
      this.nextLine(person.role, STUDENT_LINES[person.role]),
    );
    person.release?.();
  }

  private async reception(): Promise<void> {
    if (!this.talks.has('librarian_greeting')) {
      this.talks.set('librarian_greeting', 1);
      await this.say(LIBRARY_NAMES.librarian, LIBRARIAN_LINES.greeting);
    } else {
      await this.say(RECEPTION.title, RECEPTION.bell);
    }
    // A word on how Luís looks today (docs/discoveries.md).
    await this.discoveryAt(SPOTS.libraryLibrarian, {
      names: { npc: LIBRARY_NAMES.librarian },
      npc: 'librarian',
    });
    const m = LIBRARIAN_LINES.menu;
    const strange = isEventDone(this.save.data, DUNGEON_PATH.strangeEvent);
    const hint = librarianHint(this.save.data, strange);
    const choice = await this.choose(
      [
        { id: 'talk', label: m.talk },
        { id: 'rules', label: m.rules },
        hint === 'show'
          ? { id: 'show', label: ENCHIRIDION_TEXT.librarian.option }
          : hint
            ? { id: 'strange', label: LIBRARIAN_LINES.askStrange }
            : { id: 'archive', label: m.archive },
        { id: 'record', label: RECORD_SHOW.option },
        { id: 'leave', label: m.leave },
      ],
      { title: LIBRARY_NAMES.librarian },
    );
    if (choice === 'show') {
      // The Enchiridion's sheet: she knows those strokes (unesp/enchiridion.ts).
      this.save.update((d) => void showIllustration(d), {
        reason: 'enchiridion_shown',
        priority: 'important',
      });
      await this.say(LIBRARY_NAMES.librarian, [...ENCHIRIDION_TEXT.librarian.reply]);
      return;
    }
    if (choice === 'strange' && hint) {
      const lines = LIBRARIAN_LINES.hints[hint];
      await this.say(LIBRARY_NAMES.librarian, typeof lines === 'string' ? lines : [...lines]);
      return;
    }
    if (choice === 'record') return this.showRecord('librarian', LIBRARY_NAMES.librarian);
    if (choice === 'talk')
      await this.say(LIBRARY_NAMES.librarian, this.nextLine('librarian', LIBRARIAN_LINES.talk));
    else if (choice === 'rules') await this.say(LIBRARY_NAMES.librarian, LIBRARIAN_LINES.rules);
    else if (choice === 'archive') await this.say(LIBRARY_NAMES.librarian, LIBRARIAN_LINES.archive);
  }

  // --- books, computers, tables -----------------------------------------------------------------

  private async bookshelf(id: string): Promise<void> {
    const shelf = SHELVES[id];
    if (!shelf) return;
    const books = booksOnShelf(id);
    const choice = await this.choose(
      [
        ...(books.length > 0 ? [{ id: 'read', label: SHELF_MENU.read }] : []),
        { id: 'look', label: SHELF_MENU.look },
        { id: 'leave', label: SHELF_MENU.leave },
      ],
      { title: shelf.title },
    );
    if (choice === 'look') {
      await this.say(shelf.title, [shelf.look, this.nextLine(`shelf_${id}`, shelf.jokes)]);
      return;
    }
    if (choice !== 'read') return;
    const pick =
      books.length === 1
        ? books[0]?.id
        : await this.choose(
            books.map((b) => ({ id: b.id, label: b.title })),
            { title: shelf.title },
          );
    const book = books.find((b) => b.id === pick);
    if (!book) return;
    this.gameAudio.playEffect(LIBRARY_AUDIO.page.key, 0.5);
    this.save.update((d) => {
      if (!d.library.booksRead.includes(book.id)) d.library.booksRead.push(book.id);
    });
    this.bookView.open(book);
    await this.modalView((b) => this.bookView.press(b));
    this.bookView.close();
    // Goethe and the wine, if Luís wondered about it at the Villa (expression/content.ts).
    if (book.id === GOETHE_BOOK_ID) await this.playCallback(CALLBACKS.goethe_vinho);
  }

  /** The old shelf by the archive; the first time, BMO's warning and Luís's answer. */
  private async archiveShelf(): Promise<void> {
    await this.say(ARCHIVE.shelf.title, [...ARCHIVE.shelf.text]);
    if (!isMomentSeen(this.save.data, 'biblioteca_proibidos')) {
      await this.expressive('biblioteca_proibidos');
    }
  }

  private async computer(): Promise<void> {
    this.gameAudio.playEffect(LIBRARY_AUDIO.keys.key, 0.4);
    await this.say(CATALOG.title, CATALOG.boot);
    for (;;) {
      const choice = await this.choose(
        [
          { id: 'browse', label: CATALOG.menu.browse },
          { id: 'search', label: CATALOG.menu.search },
          { id: 'leave', label: CATALOG.menu.leave },
        ],
        { title: CATALOG.title },
      );
      if (choice === 'browse') await this.say(CATALOG.title, [...CATALOG.browse]);
      else if (choice === 'search') {
        const id = await this.choose(
          CATALOG.searches.map((s) => ({ id: s.id, label: s.label })),
          { title: CATALOG.menu.search },
        );
        const search = id ? catalogSearch(id) : undefined;
        if (!search) continue;
        this.gameAudio.playEffect(LIBRARY_AUDIO.keys.key, 0.4);
        this.save.update((d) => {
          if (!d.library.catalogSearches.includes(search.id))
            d.library.catalogSearches.push(search.id);
        });
        await this.say(CATALOG.title, [...search.result]);
      } else return;
    }
  }

  private async studyTable(table: string): Promise<void> {
    const { luis: seat } = tableSeats(this.seats, table);
    if (!seat) {
      await this.say(STUDY_TABLE.title, STUDY_TABLE.taken);
      return;
    }
    const m = STUDY_TABLE.menu;
    const first = await this.choose(
      [
        { id: 'sit', label: m.sit },
        { id: 'leave', label: SHELF_MENU.leave },
      ],
      { title: STUDY_TABLE.title },
    );
    if (first !== 'sit') return;
    const back = { x: this.hero.x, y: this.hero.y };
    const backFacing = this.hero.facing;
    await this.seat(this.hero, seat);
    await this.say('Luís', STUDY_TABLE.sit);
    for (;;) {
      const button = await this.waitForButton(['a', 'b', 'start'], 'A: opções  B: levantar');
      if (button !== 'a') break;
      const choice = await this.choose(
        [
          { id: 'read', label: m.read },
          { id: 'rest', label: m.rest },
          { id: 'talk', label: m.talk },
          { id: 'up', label: m.up },
        ],
        { title: STUDY_TABLE.title },
      );
      if (choice === 'read') {
        this.gameAudio.playEffect(LIBRARY_AUDIO.page.key, 0.4);
        await this.say('Luís', this.nextLine('table_read', STUDY_TABLE.read));
      } else if (choice === 'rest') {
        this.fx.float('z', this.hero.x + 6, this.hero.y - 24, { rise: 10 });
        await this.say('Luís', STUDY_TABLE.rest);
      } else if (choice === 'talk') {
        const near = this.cast.find(
          (p) =>
            p.role !== 'librarian' &&
            Math.hypot(p.sprite.x - seat.x, p.sprite.y - seat.y) < 4 * TILE,
        );
        if (near) await this.talkTo(near);
        else await this.say(STUDY_TABLE.title, STUDY_TABLE.nobody);
      } else break;
    }
    await this.standUp(this.hero, back, backFacing);
  }

  private async returnCounter(): Promise<void> {
    await this.say(RETURN_COUNTER.title, RETURN_COUNTER.text);
    this.gameAudio.playEffect(LIBRARY_AUDIO.stamp.key, 0.6);
    this.fx.float('star', this.hero.x, this.hero.y - 26, { rise: 6 });
    await this.say(RETURN_COUNTER.title, RETURN_COUNTER.stamp);
  }

  // --- the archive -----------------------------------------------------------------------------

  /** The storage room: scenery, nothing behind it to open. */
  private async archiveDoor(): Promise<void> {
    await this.say(ARCHIVE.door.title, ARCHIVE.door.text);
  }

  /** The hidden passage (Area E). Locked until a future quest sets `library.dungeonUnlocked`. */
  private async secretShelf(): Promise<void> {
    this.save.update((d) => {
      d.library.secretShelfExamined = true;
    });
    const door = this.doors.find((d) => d.id === 'dungeon_passage');
    if (!door || !doorOpen(door, this.save.data)) {
      this.fx.float('note1', this.hero.x, this.hero.y - 26, { rise: 4 });
      await this.say(SECRET_SHELF.title, [SECRET_SHELF.locked, SECRET_SHELF.details]);
      await this.strangeFound();
      return;
    }
    this.gameAudio.playEffect(LIBRARY_AUDIO.rumble.key, 0.6);
    this.cameras.main.shake(400, 0.004);
    await this.say(SECRET_SHELF.title, SECRET_SHELF.open);
    const go = await this.choose(
      [
        { id: 'go', label: SECRET_SHELF.enter.go },
        { id: 'stay', label: SECRET_SHELF.enter.stay },
      ],
      { title: SECRET_SHELF.title },
    );
    if (go === 'go') this.goToScene(door.targetScene, door.targetSpawn);
  }

  /**
   * The mysterious book: the Enchiridion (unesp/enchiridion.ts, "O desenho que antecedeu a
   * descoberta"). In Chapter VI its back cover holds an erased drawing; once both records are
   * in the Cartografia, "Investigar a relação" restores it and the book opens the passage.
   */
  private async mysteriousBook(): Promise<void> {
    this.gameAudio.playEffect(LIBRARY_AUDIO.mystery.key, 0.5);
    const first = !this.save.data.library.mysteriousBookSeen;
    this.save.update((d) => {
      d.library.mysteriousBookSeen = true;
    });
    if (first) await this.say(MYSTERIOUS_BOOK.title, MYSTERIOUS_BOOK.description);
    await this.strangeFound();
    const step = enchiridionStep(this.save.data);
    const o = MYSTERIOUS_BOOK.options;
    const choice = await this.choose(
      [
        { id: 'look', label: o.look },
        ...(step === 'relate' ? [{ id: 'relation', label: o.relation }] : []),
        { id: 'open', label: o.open },
        { id: 'leave', label: o.leave },
      ],
      { title: MYSTERIOUS_BOOK.title },
    );
    if (choice === 'look') await this.examineTome();
    else if (choice === 'relation') await this.relateTome();
    else if (choice === 'open') await this.tryOpenTome();
  }

  /** What the close-up shows now. */
  private tomeState(): TomeState {
    const step = enchiridionStep(this.save.data);
    if (step === 'done') {
      return { sheet: 'whole', lit: true, inscription: ENCHIRIDION_TEXT.restored.inscription };
    }
    if (step === 'dormant') return { sheet: 'none', lit: false };
    return { sheet: 'erased', lit: false, inscription: ENCHIRIDION_TEXT.sheet.inscription };
  }

  /** "Examinar": the cover and, in Chapter VI, the erased drawing (a Cartografia record). */
  private async examineTome(): Promise<void> {
    const step = enchiridionStep(this.save.data);
    let found = false;
    if (step === 'examine') {
      this.save.update(
        (d) => {
          found = registerIllustration(d);
        },
        { reason: 'enchiridion_sheet', priority: 'important' },
      );
    }
    this.tomeView.open(this.tomeState(), this.settings.data.reducedMotion);
    const t = ENCHIRIDION_TEXT.sheet;
    if (step === 'done') {
      await this.say(MYSTERIOUS_BOOK.title, [...MYSTERIOUS_BOOK.detailsOpen]);
    } else {
      await this.say(MYSTERIOUS_BOOK.title, [...MYSTERIOUS_BOOK.details]);
      if (step !== 'dormant') {
        await this.say(t.title, [...t.found, `${t.written}\n"${t.inscription}"`]);
      }
    }
    if (found) await this.bmoSay(t.bmo);
    await this.modalView((b) => this.tomeView.press(b));
    this.tomeView.close();
  }

  /** "Tentar abrir": shut until the drawing is restored. */
  private async tryOpenTome(): Promise<void> {
    const step = enchiridionStep(this.save.data);
    if (step === 'done') return this.say(MYSTERIOUS_BOOK.title, MYSTERIOUS_BOOK.open);
    if (step !== 'dormant') {
      await this.say(MYSTERIOUS_BOOK.title, ENCHIRIDION_TEXT.closed);
      if (step === 'relate') await this.bmoSay([ENCHIRIDION_TEXT.closedRelate]);
      return;
    }
    const at = this.zoneCenter(MYSTERIOUS_BOOK.id);
    const spark = this.add
      .image(at.x, at.y - 10, UNESP_SHEETS.fx.key, unespFxFrame('rune'))
      .setDepth(UI_DEPTH - 10);
    this.tweens.add({
      targets: spark,
      alpha: 0,
      y: spark.y - 10,
      duration: 1200,
      onComplete: () => spark.destroy(),
    });
    await this.say(MYSTERIOUS_BOOK.title, MYSTERIOUS_BOOK.closed);
  }

  /**
   * "Investigar a relação": Luís connects the two records on the Cartografia; the relation
   * is saved with the passage (one save), then the drawing restores itself, the stones light,
   * the book opens and the shelf moves. Leaving the sheet changes nothing.
   */
  private async relateTome(): Promise<void> {
    if (!canRelate(this.save.data)) return;
    const t = ENCHIRIDION_TEXT.relation;
    const made = await this.drawRelation({
      records: relationRecords(),
      label: t.label,
      question: t.question,
      intro: t.intro,
      later: t.later,
    });
    if (!made) return;
    let opened = false;
    this.save.update(
      (d) => {
        opened = restoreDrawing(d);
      },
      { reason: 'enchiridion_restored', priority: 'important' },
    );
    const reduced = this.settings.data.reducedMotion;
    this.tomeView.open({ sheet: 'erased', lit: false }, reduced);
    await this.tomeView.restore({
      inscription: ENCHIRIDION_TEXT.restored.inscription,
      play: (cue) =>
        this.gameAudio.playEffect(
          cue === 'chime' ? LIBRARY_AUDIO.mystery.key : LIBRARY_AUDIO.page.key,
          0.5,
        ),
    });
    await this.bmoSay(ENCHIRIDION_TEXT.restored.bmo);
    await this.modalView((b) => this.tomeView.press(b));
    this.tomeView.close();
    if (opened) {
      this.gameAudio.playEffect(LIBRARY_AUDIO.rumble.key, 0.6);
      if (!reduced) this.cameras.main.shake(400, 0.004);
      await this.say(MYSTERIOUS_BOOK.title, DUNGEON_PATH_TEXT.book.rumble);
    }
  }

  /** Chapter VI: the first strange thing found here (the shelf or the book). BMO notices. */
  private async strangeFound(): Promise<void> {
    let found = false;
    this.save.update(
      (d) => {
        found = noticeLibraryStrangeness(d);
      },
      { reason: 'library_strange', priority: 'important' },
    );
    if (found) await this.bmoSay(DUNGEON_PATH_TEXT.strangeFound);
  }
}
