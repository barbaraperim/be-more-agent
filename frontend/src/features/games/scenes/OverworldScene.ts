import Phaser from 'phaser';
import { SPOTS } from '../discoveries/content';
import { DEFAULT_NPCS, NPC_LAYER, parseNpcObjects, placeAnchoredNpcs } from '../characters/npcs';
import { ENCHIRIDION_TEXT, SHUTTER_SOUND } from '../unesp/content';
import { canRecordMural, muralRecognized, recordMural } from '../unesp/enchiridion';
import { LocalAudio } from '../apartment/media';
import { Npc } from '../entities/Npc';
import { sceneMaySpawnNpc } from '../companions/state';
import { DEFAULT_SPAWN_ID, OVERWORLD_MAP, TILE_LAYERS, UI_FONT } from '../overworld/config';
import { ICE_CREAM } from '../overworld/iceCream';
import { OBJECT_LAYERS, shapeBounds, type Interaction } from '../overworld/world';
import { photoMemoryFor } from '../state/memories';
import { BMO, CARTOGRAPHY_TEXT, FRIEND_EVENTS } from '../cartography/content';
import { isActive } from '../cartography/model';
import { GOETHE_NIGHT, WINE_QUEST, WINE_STAND } from '../cartography/stories';
import type { CharacterId } from '../characters/types';
import {
  completeEvent,
  completeObjective,
  completeQuest,
  isEventDone,
  startQuest,
} from '../state/actions';
import type { Companionable } from '../entities/Companionable';
import { bellyLines, FORTIES, FORTIES_FRIENDS, MURAL } from '../unesp/content';
import { THEATRE_DOOR, THEATRE_SITE } from '../theatre/content';
import { hasTicket } from '../theatre/model';
import { MuralView } from '../unesp/views';
import { DAYLIGHT_WASH, type Daylight } from '../core/daylight';
import { UI_DEPTH } from '../overworld/ui';
import { ExplorationScene, type Actor } from './ExplorationScene';

/**
 * Be More Affection — the explorable town. Walk with the D-pad, talk/enter with A,
 * START opens the pause menu, SELECT opens BMO's menu (missions, the map), B exits.
 * Doors whose interior exists (e.g. Residencial Up Club) lead into it.
 */
/** Belly's talks so far this session (unesp/content.ts BELLY_TALKS): a new one each visit. */
let bellyVisits = 0;

export class OverworldScene extends ExplorationScene {
  private muralView: MuralView | null = null;
  /** The ice cream song (only ever played at the cart). */
  private readonly iceCreamAudio = new LocalAudio();
  private iceCreamSpot: { x: number; y: number } | null = null;
  /** The flocos cone in Luís's hand after buying one (null when he has none). */
  private cone: Phaser.GameObjects.Image | null = null;
  private coneTimer: Phaser.Time.TimerEvent | null = null;
  /** Lover at Goethe's feet: keeps playing while Luís stays around, fades when he leaves. */
  private readonly goetheAudio = new LocalAudio();
  private goetheSpot: { x: number; y: number } | null = null;
  /** The town's light by the device's clock (core/daylight.ts): a wash over the world. */
  private sky: {
    phase: Daylight;
    wash: Phaser.GameObjects.Rectangle;
    fade: Phaser.Tweens.Tween | null;
  } | null = null;

  constructor() {
    super({
      key: 'overworld',
      map: OVERWORLD_MAP,
      layers: { collisions: TILE_LAYERS.collisions, belowPlayer: TILE_LAYERS.belowPlayer },
      objectLayers: OBJECT_LAYERS,
      defaultSpawn: DEFAULT_SPAWN_ID,
      bigBanners: true,
      landmarks: true,
      fogOfWar: true,
    });
  }

  protected override async interact(interaction: Interaction): Promise<void> {
    await this.interactHere(interaction);
    // Goethe in paper, then in stone (docs/discoveries.md, Cadeia E).
    if (interaction.id === GOETHE_NIGHT.interactionId) await this.discoveryAt(SPOTS.goethe);
  }

  private async interactHere(interaction: Interaction): Promise<void> {
    if (interaction.id === ICE_CREAM.cartInteraction) return this.iceCream(this.nearestVendor());
    if (interaction.id === WINE_STAND.interactionId) return this.wineStand();
    if (interaction.id === GOETHE_NIGHT.interactionId) {
      const babi = this.babiNear(WINE_STAND.togetherPx);
      if (babi && this.wineObjective() === 'goethe') return this.goetheNight(babi, true);
      if (babi && isEventDone(this.save.data, WINE_QUEST.events.goethe)) {
        await super.interact(interaction);
        const choice = await this.choose(
          [
            { id: 'sit', label: GOETHE_NIGHT.option },
            { id: 'remember', label: 'Relembrar um momento' },
            { id: 'leave', label: 'Sair' },
          ],
          { title: interaction.name },
        );
        if (choice === 'sit') await this.goetheNight(babi, false);
        else if (choice === 'remember') await this.rememberMoment(GOETHE_NIGHT.memoryId);
        return;
      }
    }
    if (interaction.id === MURAL.id) return this.mural();
    if (interaction.id === THEATRE_SITE.door) return this.theatreDoor();
    if (interaction.id === 'unesp_40s_sign') return this.say(FORTIES.sign.title, FORTIES.sign.text);
    if (interaction.id === 'unesp_40s_classroom') {
      return this.say(FORTIES.classroom.title, [...FORTIES.classroom.text]);
    }
    // Places that hold one of the owner's photo memories (Goethe, the park map sign...).
    const memory = interaction.kind === 'interactable' ? photoMemoryFor(interaction.id) : null;
    if (memory) {
      await super.interact(interaction);
      const choice = await this.choose(
        [
          { id: 'remember', label: 'Relembrar um momento' },
          { id: 'leave', label: 'Sair' },
        ],
        { title: interaction.name },
      );
      if (choice === 'remember') await this.rememberMoment(memory);
      return;
    }
    return super.interact(interaction);
  }

  protected override interactiveActors(): Actor[] {
    const vendors: readonly CharacterId[] = [
      ICE_CREAM.vendorId,
      WINE_STAND.vendorId,
      ...FORTIES_FRIENDS.map((f) => f.id),
    ];
    return this.actors.filter((a) => vendors.includes(a.sprite.definition.id));
  }

  protected override async interactWithActor(actor: Actor): Promise<void> {
    if (actor.sprite.definition.id === ICE_CREAM.vendorId) await this.iceCream(actor);
    else if (actor.sprite.definition.id === WINE_STAND.vendorId) await this.wineStand();
    else {
      const friend = FORTIES_FRIENDS.find((f) => f.id === actor.sprite.definition.id);
      if (friend) await this.talkToFriend(actor, friend);
    }
  }

  protected override updateContent(): void {
    this.updateCone();
    const g = this.goetheSpot;
    if (g && this.goetheAudio.playing) {
      const f = this.hero.feet;
      if (Math.hypot(f.x - g.x, f.y - g.y) > ICE_CREAM.hearingPx) {
        this.goetheSpot = null;
        this.goetheAudio.fadeOut(ICE_CREAM.fadeMs);
      }
    }
    // The ice cream song fades out once Luís walks away from the cart.
    const spot = this.iceCreamSpot;
    if (!spot || !this.iceCreamAudio.playing) return;
    const f = this.hero.feet;
    if (Math.hypot(f.x - spot.x, f.y - spot.y) > ICE_CREAM.hearingPx) {
      this.iceCreamSpot = null;
      this.iceCreamAudio.fadeOut(ICE_CREAM.fadeMs);
    }
  }

  private nearestVendor(): Actor | null {
    const f = this.hero.feet;
    const dist = (a: Actor) => Math.hypot(a.sprite.feet.x - f.x, a.sprite.feet.y - f.y);
    return this.interactiveActors().sort((a, b) => dist(a) - dist(b))[0] ?? null;
  }

  /**
   * An ice cream vendor: his question, and with Babi along, her line and their song. Either
   * way Luís leaves with a flocos cone in his hand.
   */
  private async iceCream(vendor: Actor | null): Promise<void> {
    vendor?.sprite.stopAndFace(this.facingToward(vendor.sprite.feet, this.hero.feet));
    try {
      await this.iceCreamTalk();
    } finally {
      this.giveCone();
    }
  }

  private async iceCreamTalk(): Promise<void> {
    const babi = this.babi;
    const f = this.hero.feet;
    const together =
      babi !== null &&
      babi.sprite.visible &&
      Math.hypot(babi.sprite.feet.x - f.x, babi.sprite.feet.y - f.y) <= ICE_CREAM.togetherPx;
    if (!together) {
      await this.say(ICE_CREAM.vendorName, ICE_CREAM.greeting);
      return;
    }
    babi.hold(this.hero.feet);
    try {
      await this.say(ICE_CREAM.vendorName, [ICE_CREAM.greeting, ICE_CREAM.withBabi]);
      this.floatHearts([babi.sprite.feet, this.hero.feet]);
      if (this.iceCreamAudio.playing) return; // already playing: let it go on
      const result = await this.iceCreamAudio.play(
        ICE_CREAM.song.url,
        this.gameAudio.recordingVolume,
      );
      if (result !== 'playing') return; // no local file (e.g. the public site): no music
      this.iceCreamSpot = { ...this.hero.feet };
      await this.say(ICE_CREAM.nowPlaying, `${ICE_CREAM.song.title}\n${ICE_CREAM.song.artist}`);
    } finally {
      babi.release();
    }
  }

  private facingToward(from: { x: number; y: number }, to: { x: number; y: number }) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? ('left' as const) : ('right' as const);
    return dy < 0 ? ('up' as const) : ('down' as const);
  }

  /** Vic and Belly, chatting outside As 40s. */
  private createFortiesFriends(): Npc[] {
    const tile = this.tiled.map.tileWidth;
    return FORTIES_FRIENDS.map(
      (f) =>
        new Npc(this, {
          characterId: f.id,
          x: f.tile.x * tile + tile / 2,
          y: (f.tile.y + 1) * tile - 2,
          facing: f.facing,
          behavior: 'idle',
          wanderRadius: 0,
        }),
    );
  }

  /** A friend turns to Luís, says her line and goes back to the conversation. */
  private async talkToFriend(
    actor: Actor,
    friend: (typeof FORTIES_FRIENDS)[number],
  ): Promise<void> {
    const dx = this.hero.x - actor.sprite.x;
    const dy = this.hero.y - actor.sprite.y;
    actor.sprite.stopAndFace(
      Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up',
    );
    if (friend.id === 'belly') await this.sayLines(friend.name, bellyLines(bellyVisits++));
    else await this.say(friend.name, [...friend.line]);
    actor.sprite.stopAndFace(friend.facing);
    // Their nodes in the Rede de Afetos (cartography/content.ts FRIEND_EVENTS).
    const event = FRIEND_EVENTS[friend.id];
    this.save.update((d) => void completeEvent(d, event), { reason: 'friend_met' });
  }

  /** A vendor beside every cart: on its right, or its left when that tile is blocked. */
  private createVendors(isSolid: (tx: number, ty: number) => boolean): Npc[] {
    const tile = this.tiled.map.tileWidth;
    return ICE_CREAM.carts.flatMap((cart) => {
      const ty = cart.y + 1; // the cart's bottom row
      const tx = [cart.x + 2, cart.x - 1].find((x) => !isSolid(x, ty));
      if (tx === undefined) return [];
      return [
        new Npc(this, {
          characterId: ICE_CREAM.vendorId,
          x: tx * tile + tile / 2,
          y: (ty + 1) * tile - 2,
          facing: 'down',
          behavior: 'idle',
          wanderRadius: 0,
        }),
      ];
    });
  }

  /** A flocos cone: vanilla with chocolate chips on a wafer cone (drawn once). */
  private coneTexture(): string {
    const key = 'ice-cream-cone';
    if (this.textures.exists(key)) return key;
    const rows = ['.WW.', 'WcWW', 'WWcW', 'TtTt', '.tT.', '.Tt.', '..t.'];
    const colors: Record<string, number> = {
      W: 0xfbf3df,
      c: 0x4a2c20,
      T: 0xd9a25a,
      t: 0xb3793a,
    };
    const g = this.make.graphics({ x: 0, y: 0 }, false);
    rows.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        const color = colors[ch];
        if (color !== undefined) g.fillStyle(color, 1).fillRect(x, y, 1, 1);
      }),
    );
    g.generateTexture(key, 4, rows.length);
    g.destroy();
    return key;
  }

  private giveCone(): void {
    this.coneTimer?.remove();
    this.cone ??= this.add.image(0, 0, this.coneTexture()).setOrigin(0.5, 1);
    this.cone.setAlpha(1);
    this.updateCone();
    this.coneTimer = this.time.delayedCall(ICE_CREAM.coneMs, () => {
      const cone = this.cone;
      this.cone = null;
      this.coneTimer = null;
      if (cone)
        this.tweens.add({
          targets: cone,
          alpha: 0,
          duration: 600,
          onComplete: () => cone.destroy(),
        });
    });
  }

  /** The cone follows Luís's hand: right hand, in front; behind him when he faces away. */
  private updateCone(): void {
    const cone = this.cone;
    if (!cone) return;
    const f = this.hero.feet;
    const facing = this.hero.facing;
    const dx = facing === 'left' ? -6 : facing === 'right' ? 6 : facing === 'up' ? -6 : 6;
    cone.setPosition(Math.round(f.x + dx), Math.round(f.y - 4));
    cone.setVisible(this.hero.visible && this.hero.pose === 'stand');
    const depth = this.hero.depth;
    cone.setDepth(facing === 'up' ? depth - 0.001 : depth + 0.001);
  }

  /** A few hearts rising over Luís and Babi. */
  private floatHearts(points: readonly { x: number; y: number }[]): void {
    points.forEach((p, i) => {
      for (let k = 0; k < 3; k++) {
        const heart = this.add
          .bitmapText(p.x - 4 + k * 4, p.y - 28, UI_FONT.key, '♥', UI_FONT.size)
          .setTint(0xf49ac2)
          .setDepth(this.characterDepth + 10)
          .setAlpha(0);
        this.tweens.add({
          targets: heart,
          y: heart.y - 18,
          alpha: { from: 1, to: 0 },
          delay: i * 150 + k * 250,
          duration: 1400,
          onComplete: () => heart.destroy(),
        });
      }
    });
  }

  protected override onLeave(): void {
    this.iceCreamAudio.stop();
    this.goetheAudio.stop();
    this.goetheSpot = null;
    this.iceCreamSpot = null;
    this.coneTimer?.remove();
    this.coneTimer = null;
    this.cone = null;
    this.muralView?.close();
    this.muralView = null;
    super.onLeave();
  }

  /**
   * The 40s mural: Luís's drawing, signed @aragaios. Optional, except in Chapter VI once the
   * Enchiridion's erased drawing was found: then Luís recognises it and BMO can record it in
   * the Cartografia (unesp/enchiridion.ts). Looking at it before changes nothing.
   */
  private async mural(): Promise<void> {
    const canRecord = canRecordMural(this.save.data);
    const choice = await this.choose(
      [
        { id: 'look', label: MURAL.options.look },
        { id: 'signature', label: MURAL.options.signature },
        ...(canRecord ? [{ id: 'record', label: ENCHIRIDION_TEXT.mural.option }] : []),
        { id: 'leave', label: MURAL.options.leave },
      ],
      { title: MURAL.title },
    );
    if (choice === 'look') {
      this.save.update(
        (d) => {
          d.library.muralSeen = true;
        },
        { reason: 'mural', priority: 'important' },
      );
      await this.say(MURAL.title, MURAL.look);
      this.muralView ??= new MuralView(this);
      const view = this.muralView;
      await view.open();
      for (;;) {
        const button = await this.waitForButton(['a', 'b', 'select', 'start']);
        if (!view.press(button)) break;
      }
      view.close();
      await this.say(MURAL.title, MURAL.context);
      if (!canRecord) {
        if (MURAL.thought && !muralRecognized(this.save.data))
          await this.say('Luís', MURAL.thought);
        return;
      }
      // Chapter VI, the Enchiridion's sheet in mind: the same creature.
      const t = ENCHIRIDION_TEXT.mural;
      await this.say('Luís', t.luis);
      await this.bmoSay(t.bmo);
      await this.say('Luís', t.luis2);
      await this.bmoSay([t.bmo2]);
      const next = await this.choose(
        [
          { id: 'record', label: t.option },
          { id: 'leave', label: MURAL.options.leave },
        ],
        { title: MURAL.title },
      );
      if (next === 'record') await this.recordMuralPhoto();
    } else if (choice === 'signature') {
      this.save.update((d) => {
        d.library.signatureSeen = true;
      });
      await this.say(MURAL.title, [`${MURAL.signatureIntro}\n${MURAL.signature}`]);
    } else if (choice === 'record') {
      await this.recordMuralPhoto();
    }
  }

  /** "Registrar na Cartografia": BMO takes a picture (a flash and a click); nothing magic. */
  private async recordMuralPhoto(): Promise<void> {
    if (!canRecordMural(this.save.data)) return;
    await this.loadShutter();
    this.gameAudio.playEffect(SHUTTER_SOUND.key, 0.6);
    if (!this.settings.data.reducedMotion) this.cameras.main.flash(220, 255, 255, 255);
    this.save.update((d) => void recordMural(d), {
      reason: 'mural_recorded',
      priority: 'important',
    });
    await this.wait(350);
    await this.bmoSay(ENCHIRIDION_TEXT.mural.recorded);
  }

  /** BMO's shutter, loaded the first time it is needed (offline: a local file). */
  private loadShutter(): Promise<void> {
    if (this.cache.audio.exists(SHUTTER_SOUND.key)) return Promise.resolve();
    return new Promise((resolve) => {
      this.load.audio(SHUTTER_SOUND.key, SHUTTER_SOUND.url);
      this.load.once(Phaser.Loader.Events.COMPLETE, () => resolve());
      this.load.start();
    });
  }

  /**
   * Day, sunset or night over the town, by the device's clock: a full-screen MULTIPLY wash
   * (one rectangle: cheap on the Pi) above the world and below the UI and the brightness veil.
   * Checked once a minute; a change of phase fades in over a few seconds.
   */
  private startDaylight(): void {
    const { width, height } = this.scale;
    const wash = this.add
      .rectangle(0, 0, width, height, 0xffffff, 1)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(UI_DEPTH - 60)
      .setBlendMode(Phaser.BlendModes.MULTIPLY);
    const phase = this.daylight;
    this.sky = { phase, wash, fade: null };
    this.paintDaylight(phase, 0);
    // the clock (once a minute) or BMO's "Luz do dia" (at once, a shorter fade)
    const refresh = (ms: number) => {
      const now = this.daylight;
      if (!this.sky || now === this.sky.phase) return;
      this.sky.phase = now;
      this.paintDaylight(now, ms);
    };
    this.time.addEvent({ delay: 60_000, loop: true, callback: () => refresh(4000) });
    const off = this.settings.subscribe(() => refresh(800));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, off);
  }

  private paintDaylight(phase: Daylight, ms: number): void {
    const light = this.sky;
    if (!light) return;
    const { wash } = light;
    const to = DAYLIGHT_WASH[phase] ?? 0xffffff;
    light.fade?.stop();
    light.fade = null;
    if (ms <= 0) {
      wash.setFillStyle(to).setVisible(to !== 0xffffff);
      return;
    }
    const from = Phaser.Display.Color.ValueToColor(wash.visible ? wash.fillColor : 0xffffff);
    const target = Phaser.Display.Color.ValueToColor(to);
    wash.setVisible(true);
    light.fade = this.tweens.addCounter({
      from: 0,
      to: 100,
      duration: ms,
      onUpdate: (tw) => {
        const c = Phaser.Display.Color.Interpolate.ColorWithColor(
          from,
          target,
          100,
          tw.getValue() ?? 0,
        );
        wash.setFillStyle(Phaser.Display.Color.GetColor(c.r, c.g, c.b));
      },
      onComplete: () => wash.setVisible(to !== 0xffffff),
    });
  }

  protected override preloadExtra(): void {
    this.load.image(THEATRE_SITE.facade.key, THEATRE_SITE.facade.url);
  }

  protected override createContent(): void {
    this.startDaylight();
    this.drawParkMapSign();
    this.drawTheatre();
    const wineVendor = this.createWineStand();
    // NPCs: from the optional Tiled `NPCs` layer, else the defaults anchored to spawns.
    const map = this.tiled.map;
    const fromMap = parseNpcObjects(this.tiled.objects(NPC_LAYER)).filter((n) => !n.visitOnly);
    const isSolid = (tx: number, ty: number): boolean =>
      tx < 0 ||
      ty < 0 ||
      tx >= map.width ||
      ty >= map.height ||
      Boolean(this.collisionLayer?.getTileAt(tx, ty));
    // Babi and the cats are owned by their own systems: the CompanionManager places Babi
    // (her routine, or following Luís) and each cat lives only on its habitat map, so
    // neither ever appears twice (e.g. at the Golden Park door AND inside).
    const placements = (
      fromMap.length > 0
        ? fromMap
        : placeAnchoredNpcs(DEFAULT_NPCS, this.world.spawns, isSolid, map.tileWidth)
    ).filter((p) => sceneMaySpawnNpc(p.characterId, this.config.key));
    const npcs = placements.map((placement) => {
      const npc = new Npc(this, placement);
      npc.sprite.depthBase = this.characterDepth;
      return npc;
    });
    npcs.push(...this.createVendors(isSolid), ...this.createFortiesFriends());
    npcs.forEach((n) => (n.sprite.depthBase = this.characterDepth));
    this.actors = npcs;
    const sprites = npcs.map((n) => n.sprite);
    if (sprites.length > 0) {
      this.physics.add.collider(this.hero, sprites);
      if (this.collisionLayer) this.physics.add.collider(sprites, this.collisionLayer);
    }
    // Behind the (solid) counter: kept out of the colliders so the tiles never push him out.
    this.actors.push(wineVendor);
  }

  /**
   * The Villa Borghese map sign at the gate: no tile for it in the tileset, so it is drawn
   * (two posts, a white board with a green heart-shaped park). Pure decoration over its
   * Tiled `Interactive` zone; the interaction itself comes from the map.
   */
  private drawParkMapSign(): void {
    const sign = this.world.interactions.find((i) => i.id === 'villa_borghese_map_sign');
    if (!sign) return;
    const b = shapeBounds(sign.shape);
    const x = Math.round(b.x + b.width / 2);
    const foot = Math.round(b.y + b.height);
    const g = this.add.graphics().setDepth(this.characterDepth + foot / 100_000);
    g.fillStyle(0x000000, 0.18).fillEllipse(x, foot, 30, 5);
    g.fillStyle(0x2c2c30, 1)
      .fillRect(x - 13, foot - 22, 2, 22)
      .fillRect(x + 11, foot - 22, 2, 22);
    g.fillStyle(0x2c2c30, 1).fillRect(x - 15, foot - 36, 30, 18);
    g.fillStyle(0xf6f1e4, 1).fillRect(x - 14, foot - 35, 28, 16);
    g.fillStyle(0x3f8a46, 1)
      .fillRect(x - 13, foot - 34, 26, 1)
      .fillRect(x - 13, foot - 21, 26, 1);
    // The park, drawn as a little green heart.
    g.fillStyle(0x7cbf4a, 1)
      .fillCircle(x - 1, foot - 29, 3)
      .fillCircle(x + 4, foot - 29, 3)
      .fillTriangle(x - 4, foot - 28, x + 7, foot - 28, x + 1.5, foot - 22);
    g.fillStyle(0x9b5b3a, 1)
      .fillRect(x - 11, foot - 31, 3, 1)
      .fillRect(x - 11, foot - 28, 4, 1);
    g.fillStyle(0x9b5b3a, 1).fillRect(x - 11, foot - 25, 3, 1);
  }

  // --- the Théâtre des Vampires, in the bosque (docs/theatre.md) -------------------------

  /**
   * Its façade, over the site place_theatre.py cleared and made solid: sorted with the
   * characters by its foot, so Luís walks behind it and in front of its door.
   */
  private drawTheatre(): void {
    const { tile, height, facade } = THEATRE_SITE;
    if (!this.textures.exists(facade.key)) return;
    const ts = this.tiled.map.tileWidth;
    const foot = (tile.y + height) * ts;
    this.add
      .image(tile.x * ts, foot, facade.key)
      .setOrigin(0, 1)
      .setDepth(this.characterDepth + foot / 100_000);
  }

  /** Its door: locked without Lestat's ticket; with it, the show. */
  private async theatreDoor(): Promise<void> {
    if (!hasTicket(this.save.data)) {
      await this.say(THEATRE_DOOR.name, [...THEATRE_DOOR.locked]);
      return;
    }
    // The poster remembers how the last show ended (docs/discoveries.md; the ticket stays).
    await this.discoveryAt(SPOTS.theatreDoor, { names: { place: 'Cartaz' } });
    const pick = await this.choose(
      [
        { id: 'enter', label: THEATRE_DOOR.options.enter },
        { id: 'leave', label: THEATRE_DOOR.options.leave },
      ],
      { title: THEATRE_DOOR.name },
    );
    if (pick === 'enter') await this.enterTheatre();
  }

  // --- "Consumir com cautela" (docs/narrative-bible.md §8) -------------------------------

  /**
   * Babi with Luís: following him (at any distance: she trails a few tiles behind, so a
   * distance check alone made the first interaction miss her) or, if not following, within
   * `px`; null otherwise.
   */
  private babiNear(px: number): Companionable | null {
    const babi = this.babi;
    if (!babi || !babi.sprite.visible) return null;
    if (this.companions.presence().kind === 'following') return babi;
    const f = this.hero.feet;
    const b = babi.sprite.feet;
    return Math.hypot(b.x - f.x, b.y - f.y) <= px ? babi : null;
  }

  private wineObjective(): string | null {
    return this.save.data.quests[WINE_QUEST.id]?.currentObjective ?? null;
  }

  /**
   * The wine stand in the middle of the Villa Borghese (Piazza di Siena): no tile for it, so it is
   * drawn (striped awning, counter, bottles). Its tiles become solid and its interaction joins
   * the map's. The vendor (town/vinheiro) stands behind the counter: the counter is drawn in
   * front of his legs and the awning over his head. Returns him, to join the actors.
   */
  private createWineStand(): Npc {
    const ts = this.tiled.map.tileWidth;
    const { tile, width, height } = WINE_STAND;
    const layer = this.collisionLayer;
    const solid = layer?.findTile((t) => t.index >= 0);
    if (layer && solid) {
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          layer.putTileAt(solid.index, tile.x + x, tile.y + y).setCollision(true);
        }
      }
    }
    const left = tile.x * ts;
    const top = tile.y * ts;
    const w = width * ts;
    const foot = top + height * ts;
    this.world.interactions.push({
      id: WINE_STAND.interactionId,
      kind: 'interactable',
      name: WINE_STAND.name,
      pages: [],
      landmark: false,
      shape: { kind: 'rect', x: left, y: top, width: w, height: height * ts },
    });
    const g = this.add.graphics().setDepth(this.characterDepth + foot / 100_000);
    g.fillStyle(0x000000, 0.18).fillEllipse(left + w / 2, foot - 1, w + 4, 6);
    // Poles.
    g.fillStyle(0x5a3a28, 1)
      .fillRect(left + 2, top + 4, 2, height * ts - 4)
      .fillRect(left + w - 4, top + 4, 2, height * ts - 4);
    // The vendor: feet hidden behind the counter, so only his head and shoulders show.
    const vendor = new Npc(this, {
      characterId: WINE_STAND.vendorId,
      x: left + w / 2,
      y: top + 31,
      facing: 'down',
      behavior: 'idle',
      wanderRadius: 0,
    });
    vendor.sprite.depthBase = this.characterDepth;
    vendor.sprite.setImmovable(true);
    // Counter with bottles and two glasses.
    g.fillStyle(0x7a4a2c, 1).fillRect(left + 1, top + 19, w - 2, 13);
    g.fillStyle(0x93603a, 1).fillRect(left + 1, top + 19, w - 2, 2);
    g.fillStyle(0x5e3620, 1).fillRect(left + 4, top + 24, w - 8, 1);
    for (const [i, x] of [6, 10, 36, 40].entries()) {
      g.fillStyle(i % 2 ? 0x2f5a34 : 0x6b1e2c, 1).fillRect(left + x, top + 13, 3, 6);
      g.fillStyle(0x1f1a1a, 1).fillRect(left + x + 1, top + 11, 1, 2);
    }
    g.fillStyle(0xe8e2d4, 0.9)
      .fillRect(left + 15, top + 15, 2, 4)
      .fillRect(left + 30, top + 15, 2, 4);
    g.fillStyle(0x8c1f33, 1)
      .fillRect(left + 15, top + 16, 2, 2)
      .fillRect(left + 30, top + 16, 2, 2);
    // Striped awning with a scalloped edge, over the vendor's head.
    const awning = this.add.graphics().setDepth(this.characterDepth + (foot + 1) / 100_000);
    const stripe = 6;
    for (let x = 0; x < w; x += stripe) {
      awning
        .fillStyle((x / stripe) % 2 ? 0xf1e6d2 : 0x8c1f33, 1)
        .fillRect(left + x, top - 4, Math.min(stripe, w - x), 9);
      awning.fillCircle(left + x + stripe / 2, top + 5, stripe / 2);
    }
    awning.fillStyle(0x5a1424, 1).fillRect(left, top - 5, w, 1);
    return vendor;
  }

  /** The stand: alone, its line; with Babi, the night (once); afterwards, one callback. */
  private async wineStand(): Promise<void> {
    const d = this.save.data;
    const v = WINE_STAND.vendorName;
    if (isEventDone(d, WINE_QUEST.events.wine)) {
      await this.say(v, WINE_STAND.after);
      await this.scriptChoice(WINE_STAND.afterChoice, v);
      return;
    }
    const babi = this.babiNear(WINE_STAND.togetherPx);
    if (!babi) {
      await this.say(v, [...WINE_STAND.alone]);
      if (!isActive(d) || !isEventDone(d, 'chamado_babi')) return;
      let started = false;
      this.save.update(
        (draft) => {
          started = startQuest(draft, WINE_QUEST.id, 'tenda');
        },
        { priority: 'important', reason: 'quest_started' },
      );
      if (started) {
        this.emitEvent({ type: 'quest_started', id: WINE_QUEST.id });
        this.toast.show(CARTOGRAPHY_TEXT.newMission, WINE_QUEST.title);
      }
      return;
    }
    await this.wineNight(babi);
  }

  private async wineNight(babi: Companionable): Promise<void> {
    const v = WINE_STAND.vendorName;
    const babiName = this.companions.definition.name;
    const active = isActive(this.save.data);
    babi.hold(this.hero.feet);
    try {
      await this.say(v, WINE_STAND.greeting);
      await this.say(v, [...WINE_STAND.hearsPortuguese]);
      await this.say('', WINE_STAND.humming);
      this.floatNotes(this.standCenter());
      await this.scriptChoice(WINE_STAND.luisKnows);
      await this.say(v, WINE_STAND.vendorDelighted);
      await this.say(babiName, [...WINE_STAND.babiDoesNotKnow]);
      this.save.update(
        (d) => {
          startQuest(d, WINE_QUEST.id, 'tenda');
          completeEvent(d, WINE_QUEST.events.song);
        },
        { priority: 'important', reason: 'wine_song' },
      );
      if (active) await this.say(BMO, [...WINE_STAND.bmoSong]);

      await this.say(v, WINE_STAND.pour);
      await this.scriptChoice(WINE_STAND.toast);
      await this.say(babiName, WINE_STAND.babiToast);
      this.floatHearts([babi.sprite.feet, this.hero.feet]);
      await this.wait(900);

      await this.incident();
      await this.scriptChoice(WINE_STAND.reaction);
      await this.say(babiName, WINE_STAND.babiNojo);
      await this.wait(1100);
      await this.say(babiName, [...WINE_STAND.babiOk]);
      this.save.update(
        (d) => {
          completeEvent(d, WINE_QUEST.events.wine);
          completeObjective(d, WINE_QUEST.id, 'tenda', 'goethe');
        },
        { priority: 'important', reason: 'wine_night' },
      );
      if (active) await this.say(BMO, [...WINE_STAND.bmoIncident]);
      await this.say(babiName, WINE_STAND.babiGoethe);
      this.toast.show(CARTOGRAPHY_TEXT.mission, WINE_QUEST.objectives.goethe);
    } finally {
      babi.release();
    }
  }

  /** Never graphic: the world wobbles, turns a little green, fades; a line; it comes back. */
  private async incident(): Promise<void> {
    const { width, height } = this.scale;
    const veil = (color: number) =>
      this.add
        .rectangle(0, 0, width, height, color, 1)
        .setOrigin(0)
        .setScrollFactor(0)
        .setDepth(this.characterDepth + 500)
        .setAlpha(0);
    const tween = (target: Phaser.GameObjects.GameObject, alpha: number, duration: number) =>
      new Promise<void>((resolve) => {
        this.tweens.add({ targets: target, alpha, duration, onComplete: () => resolve() });
      });
    await this.say('', WINE_STAND.later);
    const green = veil(0x6f9a3a);
    const dark = veil(0x0d0c10);
    this.cameras.main.shake(900, 0.006);
    await tween(green, 0.35, 700);
    await this.wait(500);
    await tween(dark, 1, 600);
    await this.say('', WINE_STAND.incident);
    green.destroy();
    await tween(dark, 0, 600);
    dark.destroy();
  }

  private standCenter(): { x: number; y: number } {
    const ts = this.tiled.map.tileWidth;
    return {
      x: (WINE_STAND.tile.x + WINE_STAND.width / 2) * ts,
      y: (WINE_STAND.tile.y + WINE_STAND.height) * ts,
    };
  }

  /** A few small notes rising from the stand (the song nobody can name). */
  private floatNotes(at: { x: number; y: number }): void {
    for (let k = 0; k < 4; k++) {
      const note = this.add
        .graphics()
        .setDepth(this.characterDepth + 10)
        .setAlpha(0);
      note.fillStyle(0xf2d58a, 1).fillCircle(0, 0, 1.5).fillRect(1, -6, 1, 6).fillRect(1, -6, 3, 1);
      note.setPosition(at.x - 10 + k * 7, at.y - 30);
      this.tweens.add({
        targets: note,
        y: note.y - 16,
        alpha: { from: 1, to: 0 },
        delay: k * 300,
        duration: 1500,
        onComplete: () => note.destroy(),
      });
    }
  }

  /**
   * Sitting at Goethe's feet with Babi while Lover plays. `first`: the end of the quest (the
   * memory "Aos pés de Goethe" opens); later visits are just the sitting and the song.
   */
  private async goetheNight(babi: Companionable, first: boolean): Promise<void> {
    const ts = this.tiled.map.tileWidth;
    const hero = this.hero;
    const f = hero.feet;
    const free = (x: number) =>
      !this.collisionLayer?.getTileAt(Math.floor(x / ts), Math.floor((f.y - 2) / ts));
    const side = free(hero.x + ts) ? ts : -ts;
    babi.hold(f);
    hero.setPose('sit', 'down');
    babi.sprite.setPosition(hero.x + side, hero.y);
    babi.sprite.setPose('sit', 'down');
    try {
      await this.say('', GOETHE_NIGHT.sit);
      await this.say(this.companions.definition.name, GOETHE_NIGHT.babi);
      if (!this.goetheAudio.playing) {
        const result = await this.goetheAudio.play(
          GOETHE_NIGHT.song.url,
          this.gameAudio.recordingVolume,
        );
        if (result === 'playing') {
          this.goetheSpot = { ...f };
          await this.say(
            GOETHE_NIGHT.nowPlaying,
            `${GOETHE_NIGHT.song.title}\n${GOETHE_NIGHT.song.artist}`,
          );
        }
      }
      this.floatHearts([babi.sprite.feet, hero.feet]);
      await this.say('', [...GOETHE_NIGHT.narration]);
      if (first) {
        if (isActive(this.save.data)) await this.say(BMO, [...GOETHE_NIGHT.bmo]);
        await this.rememberMoment(GOETHE_NIGHT.memoryId);
        let done = false;
        this.save.update(
          (d) => {
            completeEvent(d, WINE_QUEST.events.goethe);
            completeObjective(d, WINE_QUEST.id, 'goethe', null);
            done = completeQuest(d, WINE_QUEST.id);
          },
          { priority: 'important', reason: 'quest_completed' },
        );
        if (done) {
          this.emitEvent({ type: 'quest_completed', id: WINE_QUEST.id });
          this.toast.show(GOETHE_NIGHT.done, WINE_QUEST.title);
        }
      }
      await this.waitForButton(['a', 'b']);
    } finally {
      hero.setPose('stand', 'down');
      babi.sprite.setPose('stand', 'down');
      babi.release();
    }
  }
}
