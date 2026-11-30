import type { TileLayer } from '../core/tiled';
import type { Direction, Point, SpawnPoint } from '../overworld/world';
import type { GameplayEvent } from '../state/actions';
import type { SaveStore } from '../state/save';
import { CompanionController, type CompanionHost } from './CompanionController';
import { BABI_COMPANION, type CompanionDefinition } from './definitions';
import { arrivalPoint } from './follow';
import {
  advanceRoutine,
  dismissCompanion,
  independentScene,
  inviteCompanion,
  isRoutineStop,
  presenceIn,
  resumeCompanion,
  transitionOutcome,
  waitHere,
  type Presence,
} from './state';

export interface CompanionManagerHost extends CompanionHost {
  /** Scene key of this map. */
  key: string;
  save: SaveStore;
  spawns: readonly SpawnPoint[];
  characterDepth: number;
  collisionLayer?: TileLayer;
  /** A visit is forced (`?visit=babi`, dev). */
  visiting: boolean;
  emit(e: GameplayEvent): void;
}

/** Result of leaving this map with a companion. */
export type LeaveOutcome = { kind: 'comes' } | { kind: 'waits'; line: string } | { kind: 'none' };

/**
 * One per map (created by ExplorationScene): decides from the save whether Princess Babi is
 * here and how (following, waiting, or living her routine), spawns her controller at the
 * Tiled companion spawn (`<spawn>_companion`) or beside Luís, and turns menu choices into
 * save changes (one atomic, idempotent update each) plus events. Only the active scene is
 * simulated: a companion on another map is just an assignment in the save.
 */
export class CompanionManager {
  readonly definition: CompanionDefinition;
  private controller: CompanionController | null = null;

  constructor(
    private readonly host: CompanionManagerHost,
    definition: CompanionDefinition = BABI_COMPANION,
  ) {
    this.definition = definition;
  }

  get companion(): CompanionController | null {
    return this.controller;
  }

  presence(): Presence {
    return presenceIn(this.host.save.data, this.definition, this.host.key, {
      visiting: this.host.visiting,
    });
  }

  /** She lives her own routine on this map (the scene places its Resident). */
  independentHere(): boolean {
    return this.presence().kind === 'independent';
  }

  isAccompanying(): boolean {
    const d = this.host.save.data;
    return d.companions.active === this.definition.id;
  }

  /**
   * Spawns her if she follows Luís or waits on this map. `spawnId` is the spawn Luís
   * entered by; `hidden` keeps her invisible until `reveal()` (fast-travel arrival).
   */
  spawn(spawnId: string | null, hidden: boolean): CompanionController | null {
    this.controller?.destroy();
    this.controller = null;
    const presence = this.presence();
    const hero = this.host.hero;
    const nav = this.host.nav();
    const isOpen = (p: Point) => {
      const t = nav.tileAt(p);
      return nav.walkable(t.tx, t.ty);
    };
    let at: Point;
    let facing: Direction = hero.facing;
    if (presence.kind === 'following') {
      const own = spawnId ? this.host.spawns.find((s) => s.id === `${spawnId}_companion`) : null;
      at = arrivalPoint(
        { x: hero.x, y: hero.y },
        hero.facing,
        nav.tileSize,
        isOpen,
        own ? { x: own.x, y: own.y + 4 } : null,
      );
    } else if (presence.kind === 'waiting') {
      const tile = nav.nearestWalkable({ tx: presence.tx, ty: presence.ty }, 6);
      at = tile ? nav.feetOf(tile) : { x: hero.x, y: hero.y };
      facing = 'down';
    } else {
      return null;
    }
    const c = new CompanionController(
      this.host,
      this.definition,
      at,
      facing,
      presence.kind === 'waiting' ? 'wait' : 'follow',
    );
    c.sprite.depthBase = this.host.characterDepth;
    if (this.host.collisionLayer) {
      this.host.scene.physics.add.collider(c.sprite, this.host.collisionLayer);
    }
    if (hidden) c.hide();
    this.controller = c;
    if (presence.kind === 'following') {
      this.host.emit({
        type: 'companion.arrived',
        companionId: this.definition.id,
        scene: this.host.key,
      });
    }
    return c;
  }

  /** "Vamos passear?": she accompanies Luís from where she stands. */
  invite(at: Point, facing: Direction): CompanionController | null {
    let ok = false;
    this.host.save.update(
      (d) => {
        ok = inviteCompanion(d, this.definition.id);
      },
      { priority: 'important', reason: 'companion_invited' },
    );
    if (!ok) return null;
    this.host.emit({ type: 'companion.invited', companionId: this.definition.id });
    this.controller?.destroy();
    const c = new CompanionController(this.host, this.definition, at, facing, 'follow');
    c.sprite.depthBase = this.host.characterDepth;
    if (this.host.collisionLayer) {
      this.host.scene.physics.add.collider(c.sprite, this.host.collisionLayer);
    }
    this.controller = c;
    return c;
  }

  /** "Esperar aqui". */
  wait(): void {
    const c = this.controller;
    if (!c) return;
    const nav = this.host.nav();
    const t = nav.tileAt(c.sprite);
    let ok = false;
    this.host.save.update(
      (d) => {
        ok = waitHere(d, this.definition.id, { scene: this.host.key, tx: t.tx, ty: t.ty });
      },
      { priority: 'important', reason: 'companion_waiting' },
    );
    c.wait();
    if (ok) {
      this.host.emit({
        type: 'companion.waiting',
        companionId: this.definition.id,
        scene: this.host.key,
      });
    }
  }

  /** "Continuar juntos" while she waits. */
  resume(): void {
    let ok = false;
    this.host.save.update(
      (d) => {
        ok = resumeCompanion(d, this.definition.id);
      },
      { priority: 'important', reason: 'companion_resumed' },
    );
    this.controller?.follow();
    if (ok) this.host.emit({ type: 'companion.resumed', companionId: this.definition.id });
  }

  /**
   * "Nos vemos depois!". On one of her routine maps she simply stays (returns the point
   * where the scene should place her independent self); elsewhere she walks away home.
   */
  async dismiss(): Promise<Point | null> {
    const c = this.controller;
    const stays = isRoutineStop(this.definition, this.host.key);
    this.host.save.update(
      (d) => void dismissCompanion(d, this.definition, stays ? this.host.key : null),
      { priority: 'important', reason: 'companion_dismissed' },
    );
    this.host.emit({ type: 'companion.dismissed', companionId: this.definition.id });
    this.controller = null;
    if (!c) return null;
    const at = { x: c.sprite.x, y: c.sprite.y };
    if (stays && independentScene(this.host.save.data, this.definition) === this.host.key) {
      c.destroy();
      return at;
    }
    await c.leave(null);
    c.destroy();
    return null;
  }

  /**
   * Called just before Luís leaves this map for `target`. A following companion comes
   * along, or waits here when the target does not allow her (she says so). Otherwise her
   * independent routine may move on.
   */
  beforeLeave(target: string, rolls: [number, number] = [Math.random(), Math.random()]) {
    const outcome = transitionOutcome(this.host.save.data, this.definition, target);
    if (outcome === 'waits_outside') {
      this.wait();
      return { kind: 'waits', line: this.definition.lines.waitsOutside } satisfies LeaveOutcome;
    }
    if (outcome === 'not_following' && !this.isAccompanying()) {
      this.host.save.update((d) => void advanceRoutine(d, this.definition, target, rolls), {
        priority: 'normal',
        reason: 'companion_routine',
      });
      return { kind: 'none' } satisfies LeaveOutcome;
    }
    return outcome === 'not_following'
      ? ({ kind: 'none' } satisfies LeaveOutcome)
      : ({ kind: 'comes' } satisfies LeaveOutcome);
  }

  update(delta: number): void {
    this.controller?.update(delta);
  }

  destroy(): void {
    this.controller?.destroy();
    this.controller = null;
  }
}
