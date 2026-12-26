import { markMemoryNotified } from '../state/actions';
import Phaser from 'phaser';
import { SPOTS } from '../discoveries/content';
import { APARTMENT_SHEETS, CAT_LINES, MEMORIES } from '../apartment/content';
import { catMemoryFor } from '../state/memories';
import { Fx } from '../apartment/fx';
import {
  APARTMENT_LAYERS,
  parseCatSpots,
  parseSeats,
  seatFor,
  type CatSpot,
  type Seat,
} from '../apartment/model';
import { LIE_TOGETHER } from '../affection/content';
import { NavGrid } from '../apartment/nav';
import type { NpcPlacement } from '../characters/npcs';
import { Cat, STATE_OF, type CatTarget } from '../entities/Cat';
import type { Character } from '../entities/Character';
import { shapeCenter, type Direction, type Interaction, type Point } from '../overworld/world';
import type { AchievementId, MemoryId, SaveData } from '../state/save';
import { catStateLine, catById, catLivesIn, isCatId } from '../cats/definitions';
import {
  avoidedNear,
  decideCatBehavior,
  isShy,
  profileById,
  scratches,
  type CatBehaviorProfile,
} from '../cats/profiles';
import {
  CAT_ACTION_LABELS,
  catActions,
  isRegistered,
  observeBehavior,
  recordInteraction,
  unlockKnowledge,
} from '../catedex/model';
import { ExplorationScene, type Actor, type SceneEntry } from './ExplorationScene';
import { CALLBACKS } from '../expression/content';

/** Between two treats for the same cat (a cooldown: cats never get hungry). */
const TREAT_COOLDOWN_MS = 120000;

export const TILE = 16;
/** Depth of the little effects (hearts, notes...): above characters and furniture. */
const FX_DEPTH = 700;

/**
 * Shared base for homes (Luís's apartment, Princess Babi's apartment): the effects layer,
 * seats and cat spots from Tiled, a navigation grid, resident cats, and the helpers every
 * home interaction uses (sit/stand, memories and achievements, pouring food, cleaning the
 * litter box, a modal for close-up views).
 */
export abstract class HomeScene extends ExplorationScene {
  protected fx!: Fx;
  protected cats: Cat[] = [];
  protected seats: Seat[] = [];
  protected catSpots: CatSpot[] = [];
  protected nav!: NavGrid;
  /** `nav` belongs to this visit (scenes are reused: the last visit's grid is stale). */
  private navReady = false;
  /** Per-cat decision timers (CatBrain): only for the active map, never saved. */
  private readonly brainTimers = new Map<Cat, number>();
  private readonly treatAt = new Map<string, number>();
  /** When a cat last moved away from one it avoids (Tocheco ← Virgílio). Not saved. */
  private readonly avoidedAt = new Map<Cat, number>();
  private avoidCheck = 0;

  /** Call first in createContent(). */
  protected setupHome(): void {
    this.fx = new Fx(this, FX_DEPTH);
    this.cats = [];
    this.brainTimers.clear();
    this.treatAt.clear();
    this.avoidedAt.clear();
    this.seats = parseSeats(this.tiled.objects(APARTMENT_LAYERS.seats));
    this.catSpots = parseCatSpots(this.tiled.objects(APARTMENT_LAYERS.catSpots));
    const layer = this.collisionLayer;
    const { width, height } = this.tiled.map;
    this.blockedTiles.clear();
    this.navReady = true;
    this.nav = new NavGrid(
      width,
      height,
      (tx, ty) => Boolean(layer?.getTileAt(tx, ty)) || this.blockedTiles.has(`${tx},${ty}`),
    );
  }

  /** Extra tiles ("tx,ty") characters must not path through (e.g. closed private rooms). */
  protected readonly blockedTiles = new Set<string>();

  protected override onLeave(): void {
    this.cats.forEach((c) => c.destroy());
    this.cats = [];
    this.brainTimers.clear();
  }

  override init(data?: SceneEntry): void {
    super.init(data);
    this.navReady = false;
  }

  protected override companionNav(): NavGrid {
    return this.navReady ? this.nav : super.companionNav();
  }

  protected override catsPresent(): string[] {
    return this.cats.map((c) => c.id);
  }

  override update(time: number, delta: number): void {
    super.update(time, delta);
    if (this.hero && this.cats.length) this.updateCatBrains(delta);
  }

  /** Default: a cat opens the cat menu (subclasses keep their own actors first). */
  protected override async interactWithActor(actor: Actor): Promise<void> {
    const cat = this.cats.find((c) => c === actor);
    if (cat) await this.catMenu(cat);
  }

  // --- cats ------------------------------------------------------------------------------

  /** Creates a resident cat with the shared hooks (z's while sleeping, meow bubbles). */
  protected spawnCat(placement: NpcPlacement, meows: readonly string[]): Cat {
    const restSpots = () =>
      this.catSpots
        .filter((s) => s.kind !== 'eat')
        .map((s) => ({ x: s.x, y: s.y, onFurniture: s.onFurniture, near: s.near }));
    const def = catById(placement.characterId);
    const cat = new Cat(
      this,
      placement,
      {
        sleepFx: (c) => this.fx.zzz(() => ({ x: c.sprite.x, y: c.sprite.y - 12 }), 1300),
        meow: (c) => {
          if (this.cameras.main.worldView.contains(c.sprite.x, c.sprite.y)) {
            this.fx.speech(c.sprite, Phaser.Utils.Array.GetRandom([...meows]) as string);
          }
        },
        animationFor: (_c, activity) => def?.animations?.[STATE_OF[activity]],
      },
      restSpots,
    );
    // Cats with a Catedex definition get a behaviour profile (CatBrain below).
    if (def) {
      cat.autonomous = false;
      this.brainTimers.set(cat, Phaser.Math.Between(3000, 7000));
    }
    cat.sprite.depthBase = this.characterDepth;
    if (this.collisionLayer) this.physics.add.collider(cat.sprite, this.collisionLayer);
    this.cats.push(cat);
    return cat;
  }

  // --- CatBrain: profile-driven routines (only the active map is simulated) ------------

  private updateCatBrains(delta: number): void {
    this.avoidCheck -= delta;
    if (this.avoidCheck <= 0) {
      this.avoidCheck = 600;
      this.keepDistances();
    }
    for (const cat of this.cats) {
      const timer = this.brainTimers.get(cat);
      if (timer === undefined) continue;
      if (!cat.isIdle) continue;
      const left = timer - delta;
      if (left > 0 || this.isBusy) {
        this.brainTimers.set(cat, Math.max(0, left));
        continue;
      }
      const def = catById(cat.id);
      const profile = profileById(def?.profileId ?? cat.id);
      const [a, b] = profile.decideEveryMs;
      this.brainTimers.set(cat, Phaser.Math.Between(a, b));
      this.decideFor(cat, profile);
    }
  }

  private decideFor(cat: Cat, p: CatBehaviorProfile): void {
    const heroNear = Math.hypot(cat.sprite.x - this.hero.x, cat.sprite.y - this.hero.y) < TILE * 9;
    const babi = this.babi && !this.babi.isHeld ? this.babi : null;
    const justWoke = cat.justWoke;
    cat.justWoke = false;
    const friend = this.cats.find((c) => c !== cat && p.temperament?.seeks?.includes(c.id));
    const d = decideCatBehavior(
      p,
      {
        heroNear,
        babiPresent: Boolean(babi),
        justWoke,
        shy: isShy(p, this.knownAbout(cat.id)),
        friendNear: Boolean(friend),
      },
      Math.random(),
    );
    const between = (r: [number, number]) => Phaser.Math.Between(r[0], r[1]);
    switch (d) {
      case 'nap':
      case 'rest': {
        const spot = this.restSpotFor(p, d === 'nap' ? 'sleep' : 'rest');
        if (spot) cat.goTo(spot, d === 'nap' ? 'sleep' : 'rest', between(p.durations[d]));
        return;
      }
      case 'groom':
        return cat.doHere('groom', between(p.durations.groom));
      case 'stretch':
        return cat.doHere('stretch', between(p.durations.stretch));
      case 'play':
        return cat.doHere('play', between(p.durations.play));
      case 'observe':
        return this.catObserve(cat, between(p.durations.observe));
      case 'approach': {
        const tile = this.nav.nearestWalkable(this.nav.tileAt(this.hero), 2);
        if (!tile) return;
        const at = this.nav.feetOf(tile);
        cat.goTo(
          at,
          'rest',
          1500,
          () => {
            if (Math.random() < p.followChance) cat.follow(this.hero, between(p.durations.follow));
          },
          'approaching',
        );
        return;
      }
      case 'follow_babi':
        if (babi) cat.follow(babi.sprite, between(p.durations.follow));
        return;
      case 'seek_friend': {
        // Goes to lie down right next to the cat he likes (Virgílio → Tocheco).
        const tile = friend && this.nav.nearestWalkable(this.nav.tileAt(friend.sprite.feet), 2);
        if (tile)
          cat.goTo(
            this.nav.feetOf(tile),
            'rest',
            between(p.durations.rest),
            undefined,
            'approaching',
          );
        return;
      }
      default:
        return;
    }
  }

  private restSpotFor(p: CatBehaviorProfile, kind: 'sleep' | 'rest'): CatTarget | null {
    const spots = this.catSpots.filter(
      (s) => s.kind !== 'eat' && (!p.restingSpots.length || p.restingSpots.includes(s.near)),
    );
    const preferred = spots.filter((s) => s.kind === kind);
    const pool = preferred.length ? preferred : spots;
    const s = pool.length
      ? (Phaser.Utils.Array.GetRandom([...pool]) as (typeof pool)[number])
      : null;
    return s ? { x: s.x, y: s.y, onFurniture: s.onFurniture, near: s.near } : null;
  }

  /** The cat sits about three tiles away, looking at Luís. */
  protected catObserve(cat: Cat, ms: number): void {
    const h = this.hero;
    const dx = cat.sprite.x - h.x;
    const dy = cat.sprite.y - h.y;
    const d = Math.max(1, Math.hypot(dx, dy));
    const want = { x: h.x + (dx / d) * 48, y: h.y + (dy / d) * 48 };
    const tile = this.nav.nearestWalkable(this.nav.tileAt(want));
    if (!tile) return;
    const at = this.nav.feetOf(tile);
    const fx = h.x - at.x;
    const fy = h.y - at.y;
    const facing: Direction =
      Math.abs(fx) > Math.abs(fy) ? (fx > 0 ? 'right' : 'left') : fy > 0 ? 'down' : 'up';
    cat.goTo({ ...at, facing }, 'observe', ms, undefined, 'approaching');
  }

  // --- cat interactions ----------------------------------------------------------------

  /** Said the first time a cat is approached on this visit (e.g. Sirius sizing Luís up). */
  protected async catIntro(cat: Cat): Promise<void> {
    void cat;
  }

  /**
   * A cat: Fazer carinho, Brincar, Observar, Oferecer petisco, Ver no Catedex (only what is
   * valid now). The first interaction registers it in the Catedex. No meters, no hunger.
   */
  protected async catMenu(cat: Cat): Promise<void> {
    cat.face(this.hero.feet);
    await this.catIntro(cat);
    if (isCatId(cat.id)) this.registerCatEncounter(cat.id, 'interact');
    const name = cat.sprite.definition.name;
    const treatReady = this.time.now - (this.treatAt.get(cat.id) ?? -Infinity) > TREAT_COOLDOWN_MS;
    const profile = profileById(catById(cat.id)?.profileId ?? cat.id);
    const actions = catActions({
      state: cat.state,
      registered: isRegistered(this.save.data, cat.id),
      inHabitat: catLivesIn(cat.id, this.config.key),
      treatReady,
      flippable: profile.temperament?.flippable === true,
    });
    const choice = await this.choose(
      actions.map((a) => ({ id: a, label: CAT_ACTION_LABELS[a] })),
      { title: name },
    );
    if (!choice || choice === 'leave') return;
    this.emitEvent({ type: 'cat.interacted', catId: cat.id, action: choice });
    const shy = isShy(profile, this.knownAbout(cat.id));
    // A memory with this cat (state/memories.ts CAT_MEMORIES): where it rests, before it moves.
    const where = {
      scene: this.config.key,
      near: cat.restingAt?.near ?? null,
      state: cat.state as string,
    };
    // The same, for the cross-system discoveries (the cat is `npc`).
    const catSpot = { npc: cat.id, near: where.near ?? undefined, names: { npc: name } };
    const memoryFor = (action: 'play' | 'pet' | 'observe') =>
      catMemoryFor(cat.id, action, where, (id) => this.save.isMemoryDiscovered(id));
    if ((choice === 'pet' || choice === 'play') && shy) {
      await this.scareCat(cat, profile);
    } else if (choice === 'pet') {
      const memory = memoryFor('pet');
      await this.petCat(cat);
      this.learnFromCat(cat.id, (d) => recordInteraction(d, cat.id, 'pet'));
      if (memory) await this.rememberMoment(memory);
      // Something lived with this cat (docs/discoveries.md: Virgílio stays), else maybe a scratch.
      else if (await this.discoveryAt(SPOTS.catPet, catSpot)) return;
      else if (scratches(profile, Math.random())) await this.scratchLuis(cat, profile);
    } else if (choice === 'flip') {
      await this.flipCat(cat, profile);
    } else if (choice === 'play') {
      cat.doHere('play', 2400);
      this.fx.hearts(cat.sprite.x, cat.sprite.y - 14, 2);
      await this.say(name, `Luís balança um barbante. ${name} entra na brincadeira!`);
      this.learnFromCat(cat.id, (d) => recordInteraction(d, cat.id, 'play'));
      // The first time with Sirius: his memory (no scratch then).
      const memory = memoryFor('play');
      if (memory) await this.rememberMoment(memory);
      else if (scratches(profile, Math.random())) await this.scratchLuis(cat, profile);
    } else if (choice === 'observe') {
      const state = cat.state;
      const memory = memoryFor('observe');
      await this.say(name, `${name} ${catStateLine(state, catById(cat.id)?.feminine)}`);
      if (memory) await this.rememberMoment(memory);
      this.emitEvent({ type: 'cat.behaviorObserved', catId: cat.id, behavior: state });
      this.learnFromCat(cat.id, (d) =>
        observeBehavior(d, cat.id, state, cat.restingAt?.near ?? null),
      );
      // BMO notices something (docs/discoveries.md: Sirius and the bookshelf, a vampire...).
      await this.discoveryAt(SPOTS.catObserve, catSpot);
      // Just moved away from a cat he can't stand: Luís notices why.
      const t = profile.temperament;
      if (t?.avoidTrait && this.time.now - (this.avoidedAt.get(cat) ?? -Infinity) < 10000) {
        if (t.lines?.avoid) await this.say(name, t.lines.avoid);
        const trait = t.avoidTrait;
        this.learnFromCat(cat.id, (d) => (unlockKnowledge(d, cat.id, trait) ? [trait] : []));
      }
    } else if (choice === 'treat' && shy) {
      await this.winOver(cat, profile);
    } else if (choice === 'treat') {
      this.treatAt.set(cat.id, this.time.now);
      cat.doHere('eat', 2200);
      this.fx.hearts(cat.sprite.x, cat.sprite.y - 12, 3);
      await this.say(name, `${name} aceita o petisco com toda a dignidade.`);
      this.learnFromCat(cat.id, (d) => recordInteraction(d, cat.id, 'treat'));
    } else if (choice === 'catedex' && isCatId(cat.id)) {
      await this.openCatedex(cat.id);
    }
  }

  /** "Fazer carinho" (subclasses give a cat its own reactions, e.g. Sirius). */
  protected async petCat(cat: Cat): Promise<void> {
    this.fx.hearts(cat.sprite.x, cat.sprite.y - 14, 3);
    const lines = CAT_LINES[cat.id as keyof typeof CAT_LINES] ?? CAT_LINES.tocheco;
    await this.say(cat.sprite.definition.name, Phaser.Utils.Array.GetRandom([...lines]) as string);
    cat.follow(this.hero, 6000);
  }

  /** "Virar de ponta-cabeça": a cat calm enough lets Luís turn her belly up (Siena). */
  private async flipCat(cat: Cat, p: CatBehaviorProfile): Promise<void> {
    const t = p.temperament;
    const name = cat.sprite.definition.name;
    cat.doHere('rest', 3200);
    cat.sprite.setFlipY(true);
    this.fx.hearts(cat.sprite.x, cat.sprite.y - 14, 4);
    const line = t?.lines?.flip?.length
      ? (Phaser.Utils.Array.GetRandom([...t.lines.flip]) as string)
      : `${name} deixa Luís virar de ponta-cabeça.`;
    try {
      await this.say(name, line);
    } finally {
      cat.sprite.setFlipY(false);
    }
    const trait = t?.flipTrait;
    if (trait) this.learnFromCat(cat.id, (d) => (unlockKnowledge(d, cat.id, trait) ? [trait] : []));
  }

  /** Knowledge ids already unlocked for a cat (its Catedex entry). */
  private knownAbout(catId: string): readonly string[] {
    return this.save.data.catedex.cats[catId]?.knowledge ?? [];
  }

  private farthestRestSpot(from: Point): CatTarget | null {
    const s = [...this.catSpots]
      .filter((c) => c.kind !== 'eat')
      .sort(
        (a, b) => Math.hypot(b.x - from.x, b.y - from.y) - Math.hypot(a.x - from.x, a.y - from.y),
      )[0];
    return s ? { x: s.x, y: s.y, onFurniture: s.onFurniture, near: s.near } : null;
  }

  /** A shy cat (Virgílio before he is won over) runs and hides from Luís's hand. */
  private async scareCat(cat: Cat, p: CatBehaviorProfile): Promise<void> {
    const t = p.temperament;
    this.fx.speech(cat.sprite, '!');
    const spot = this.farthestRestSpot(this.hero);
    if (spot) cat.goTo(spot, 'rest', Phaser.Math.Between(8000, 14000), undefined, 'hiding');
    const line = t?.lines?.scared?.length
      ? (Phaser.Utils.Array.GetRandom([...t.lines.scared]) as string)
      : `${cat.sprite.definition.name} se assusta e foge.`;
    await this.say(cat.sprite.definition.name, line);
    const trait = t?.shyTrait;
    if (trait) this.learnFromCat(cat.id, (d) => (unlockKnowledge(d, cat.id, trait) ? [trait] : []));
  }

  /** A treat offered calmly wins a shy cat over, once and for good. */
  private async winOver(cat: Cat, p: CatBehaviorProfile): Promise<void> {
    const t = p.temperament;
    this.treatAt.set(cat.id, this.time.now);
    cat.doHere('eat', 2200);
    this.fx.hearts(cat.sprite.x, cat.sprite.y - 12, 5);
    const name = cat.sprite.definition.name;
    await this.say(name, t?.lines?.wonOver ?? `${name} aceita o petisco. Conquistado!`);
    const until = t?.shyUntil;
    this.learnFromCat(cat.id, (d) => [
      ...(until && unlockKnowledge(d, cat.id, until) ? [until] : []),
      ...recordInteraction(d, cat.id, 'treat'),
    ]);
    cat.follow(this.hero, 8000);
  }

  /** The game got rough: a scratch (a little shake, an "Ai!"), and he zooms off. */
  private async scratchLuis(cat: Cat, p: CatBehaviorProfile): Promise<void> {
    const t = p.temperament;
    this.cameras.main.shake(140, 0.004);
    this.fx.speech(this.hero, 'Ai!');
    const lines = t?.lines?.scratch ?? [];
    const name = cat.sprite.definition.name;
    await this.say(
      name,
      lines.length ? (Phaser.Utils.Array.GetRandom([...lines]) as string) : `${name} arranha Luís!`,
    );
    const trait = t?.scratchTrait;
    if (trait) this.learnFromCat(cat.id, (d) => (unlockKnowledge(d, cat.id, trait) ? [trait] : []));
    const spot = this.farthestRestSpot(this.hero);
    if (spot) cat.goTo(spot, 'play', Phaser.Math.Between(2000, 3500), undefined, 'exploring');
    // Luís once told BMO that Sirius was innocent (expression/content.ts).
    if (cat.id === 'sirius') await this.playCallback(CALLBACKS.sirius_flagrante);
  }

  /** Cats that can't stand another one move off when it comes close (Tocheco ← Virgílio). */
  private keepDistances(): void {
    if (this.isBusy) return;
    const positions = this.cats.map((c) => ({ id: c.id, cat: c, ...c.sprite.feet }));
    for (const cat of this.cats) {
      if (cat.state === 'hiding' || cat.state === 'following') continue;
      const p = profileById(catById(cat.id)?.profileId ?? cat.id);
      const near = avoidedNear(
        p,
        cat.sprite.feet,
        positions.filter((o) => o.cat !== cat),
        TILE * 1.6,
      );
      if (!near) continue;
      const spot = this.farthestRestSpot(near);
      if (!spot) continue;
      this.avoidedAt.set(cat, this.time.now);
      if (this.cameras.main.worldView.contains(cat.sprite.x, cat.sprite.y)) {
        this.fx.speech(cat.sprite, '...');
      }
      cat.goTo(spot, 'rest', Phaser.Math.Between(8000, 16000), undefined, 'hiding');
    }
  }

  private learnFromCat(catId: string, change: (d: SaveData) => string[]): void {
    let ids: string[] = [];
    this.save.update(
      (d) => {
        ids = change(d);
      },
      { priority: 'important', reason: 'catedex_knowledge' },
    );
    this.noteCatKnowledge(catId, ids);
  }

  protected nearestCats(to: Point, max = Infinity): Cat[] {
    return [...this.cats]
      .filter((c) => Math.hypot(c.sprite.x - to.x, c.sprite.y - to.y) <= max)
      .sort(
        (a, b) =>
          Math.hypot(a.sprite.x - to.x, a.sprite.y - to.y) -
          Math.hypot(b.sprite.x - to.x, b.sprite.y - to.y),
      );
  }

  /** The kibble pouring into a bowl. */
  protected async pourKibble(bowl: Point): Promise<void> {
    const stop = this.fx.loop(70, () => {
      const k = this.fx.icon('kibble', bowl.x + Phaser.Math.Between(-2, 2), bowl.y - 14);
      this.tweens.add({
        targets: k,
        y: bowl.y - 2,
        alpha: 0.3,
        duration: 260,
        onComplete: () => k.destroy(),
      });
    });
    await this.wait(900);
    stop();
  }

  /** Luís scooping the litter box: sparkles and a little effort shake. */
  protected async scoopLitter(box: Point): Promise<void> {
    const stop = this.fx.loop(160, () =>
      this.fx.float('sparkle', box.x + Phaser.Math.Between(-12, 12), box.y - 2, {
        rise: 10,
        duration: 500,
      }),
    );
    const shake = this.tweens.add({
      targets: this.hero,
      x: this.hero.x + 1,
      yoyo: true,
      repeat: 7,
      duration: 90,
    });
    await this.wait(1500);
    stop();
    shake.stop();
  }

  // --- helpers ---------------------------------------------------------------------------

  protected zone(id: string): Interaction | undefined {
    return this.world.interactions.find((i) => i.id === id);
  }

  protected zoneCenter(id: string): Point {
    const z = this.zone(id);
    return z ? shapeCenter(z.shape) : { x: this.hero.x, y: this.hero.y };
  }

  protected get isVampire(): boolean {
    return this.hero.outfit.traits.vampire === true;
  }

  /** "Memória descoberta!" (first time only). */
  protected celebrateMemory(id: MemoryId): void {
    if (!this.save.discoverMemory(id)) return;
    this.toast.show('Memória descoberta!', MEMORIES[id].title, () => {
      this.fx.burst('sparkle', this.hero.x, this.hero.y - 14, 8, 18);
      this.fx.hearts(this.hero.x, this.hero.y - 20, 4);
    });
    // The notification was shown: it will not be repeated after a restart.
    this.save.update((d) => void markMemoryNotified(d, id), { reason: 'memory_notified' });
  }

  /** A new title for Luís ("Novo título!", or "Título melhorado!" for a higher tier). */
  protected celebrateAchievement(id: AchievementId): void {
    if (this.save.unlockAchievement(id)) this.celebrateTitle(id);
  }

  protected override titleSparkle(): void {
    this.fx.burst('star', this.hero.x, this.hero.y - 14, 6, 16);
  }

  /** Puts a character on a seat (sofa, chair, bed) with a little settle animation. */
  /** `whileHidden` runs while the character is faded out, already in place (a change of
   * clothes, a sleeping bag), so the change never pops in view. */
  protected async seat(character: Character, seat: Seat, whileHidden?: () => void): Promise<void> {
    character.walk(null);
    await new Promise<void>((resolve) => {
      this.tweens.add({
        targets: character,
        alpha: 0,
        duration: 140,
        onComplete: () => {
          // Lying down: the head rests on the pillow (only the head is drawn).
          const y = seat.pose === 'lie' ? seat.y + 12 : seat.y;
          character.setPosition(seat.x, y);
          character.setPose(seat.pose, seat.facing);
          whileHidden?.();
          this.tweens.add({ targets: character, alpha: 1, duration: 160 });
          this.tweens.add({
            targets: character,
            y: y + 1,
            yoyo: true,
            duration: 120,
            onComplete: () => resolve(),
          });
        },
      });
    });
  }

  protected override kissHearts(x: number, y: number): void {
    this.fx.hearts(x, y + 8, 4);
  }

  /**
   * "Deitar juntinhos" (affection/content.ts): Luís and Babi on the bed `bedId` (its `Seats`
   * for luis and babi). A: kiss, nap together or get up; B gets up.
   */
  protected async lieTogether(bedId: string): Promise<void> {
    const babi = this.babi;
    const seat = seatFor(this.seats, bedId, 'luis');
    const babiSeat = seatFor(this.seats, bedId, 'babi');
    if (!babi || !seat || !babiSeat) return;
    const back = { x: this.hero.x, y: this.hero.y };
    const facing = this.hero.facing;
    babi.hold();
    const babiBack = { x: babi.sprite.x, y: babi.sprite.y };
    await this.seat(this.hero, seat);
    await this.seat(babi.sprite, babiSeat);
    const midX = (seat.x + babiSeat.x) / 2;
    this.fx.hearts(midX, seat.y, 3);
    await this.say('', LIE_TOGETHER.narration);
    const o = LIE_TOGETHER.options;
    for (;;) {
      const button = await this.waitForButton(['a', 'b', 'start'], LIE_TOGETHER.hint);
      if (button !== 'a') break;
      const choice = await this.choose(
        [
          { id: 'kiss', label: o.kiss },
          { id: 'nap', label: o.nap },
          { id: 'up', label: o.up },
        ],
        { title: LIE_TOGETHER.title },
      );
      if (choice === 'kiss') {
        await this.kissBabi(babi);
      } else if (choice === 'nap') {
        const stopLuis = this.fx.zzz(() => ({ x: this.hero.x, y: this.hero.y - 12 }), 1200);
        const stopBabi = this.fx.zzz(() => ({ x: babi.sprite.x, y: babi.sprite.y - 12 }), 1500);
        await this.waitForButtonOr(3500, ['a', 'b'], 'A: acordar');
        stopLuis();
        stopBabi();
        await this.say('', LIE_TOGETHER.nap);
      } else if (choice === 'up' || choice === null) {
        break;
      }
    }
    await this.standUp(babi.sprite, babiBack, 'down');
    babi.release();
    await this.standUp(this.hero, back, facing);
  }

  protected async standUp(
    character: Character,
    at: Point,
    facing: Character['facing'],
    whileHidden?: () => void,
  ): Promise<void> {
    await new Promise<void>((resolve) => {
      this.tweens.add({
        targets: character,
        alpha: 0,
        duration: 120,
        onComplete: () => {
          whileHidden?.();
          character.setPose('stand', facing);
          character.setPosition(at.x, at.y);
          this.tweens.add({
            targets: character,
            alpha: 1,
            duration: 140,
            onComplete: () => resolve(),
          });
        },
      });
    });
  }

  /** Feet position for the floor tile (tx, ty). */
  protected tileFeet(tx: number, ty: number): Point {
    return { x: tx * TILE + TILE / 2, y: ty * TILE + TILE - 2 };
  }

  /** Runs a view as a modal: it receives buttons until `press` returns false. */
  protected modalView(press: (button: string) => boolean): Promise<void> {
    return new Promise((resolve) => {
      const loop = async (): Promise<void> => {
        const button = await this.waitForButton(['up', 'down', 'left', 'right', 'a', 'b', 'start']);
        if (press(button)) return loop();
        resolve();
      };
      void loop();
    });
  }

  /** Zoom the camera into a spot, dip to dark and come back unzoomed (for close-ups). */
  protected async zoomInto(target: Point): Promise<void> {
    const cam = this.cameras.main;
    cam.stopFollow();
    cam.pan(target.x, target.y, 550, 'Sine.easeInOut');
    cam.zoomTo(2.5, 550, 'Sine.easeInOut');
    await this.wait(560);
    await new Promise<void>((resolve) => {
      cam.fadeOut(220, 26, 20, 32);
      cam.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => resolve());
    });
    cam.setZoom(1);
    cam.centerOn(this.hero.x, this.hero.y);
    cam.fadeIn(350, 26, 20, 32);
  }

  protected followHero(): void {
    this.cameras.main.startFollow(this.hero, true, 0.2, 0.2);
  }

  protected loadFxSheet(): void {
    const { fx } = APARTMENT_SHEETS;
    if (!this.textures.exists(fx.key)) {
      this.load.spritesheet(fx.key, fx.url, {
        frameWidth: fx.frameWidth,
        frameHeight: fx.frameHeight,
      });
    }
  }
}
