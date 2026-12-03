import Phaser from 'phaser';
import type { ButtonName } from '../../../protocol/events';
import type { OutfitId } from '../characters/types';
import { PALETTE } from '../overworld/config';
import { UI_DEPTH, bitmapText, drawPanel } from '../overworld/ui';
import { shapeBounds, type Direction, type Point } from '../overworld/world';
import { MEMORIES } from '../state/memories';
import type { MemoryId } from '../state/save';
import { MINIMAP_SCALE, WORLDMAP_ASSETS, landmarkFrame, uiFrame, type UiFrame } from './assets';
import type { DiscoveryService } from './discovery';
import { childLocations, getLocation, topLocationId, type LocationDefinition } from './locations';
import {
  landmarkAnchor,
  pickNeighbour,
  type FogGrid,
  type TravelCheck,
  type WorldMapData,
} from './model';

/**
 * WorldMapOverlay — the "Mapa de Aventuras".
 *
 * A parchment journal over the game: on the left a window onto the miniature town (it pans to
 * the selected place), on the right an info panel. Only discovered places are drawn; the rest
 * hides under a soft fog. Places discovered since the last visit are drawn in with the
 * MapRevealAnimation (fog dissolves, golden sparkles, ink sketch, colour, name, sparkle).
 *
 * Buttons: D-pad chooses a place, A opens its options (Viajar / Memórias), B goes back,
 * SELECT (the map button) closes. Everything works with BMO's physical buttons.
 */
export interface WorldMapContext {
  data: WorldMapData;
  discovery: DiscoveryService;
  fog: FogGrid;
  /** Player position on the overworld (world px), or null inside a building. */
  player: Point | null;
  currentLocationId: string | null;
  outfit: OutfitId;
  canTravel: (location: LocationDefinition) => TravelCheck;
  /** The button that opens/closes the map. */
  mapButton: ButtonName;
}

/** Travel somewhere, or open a memory again (memories with photos can be revisited). */
export type WorldMapResult = { travelTo: LocationDefinition } | { revisit: MemoryId } | null;

type Mode = 'opening' | 'revealing' | 'browse' | 'options' | 'memories' | 'confirm' | 'closing';
type OptionId = 'travel' | 'memories';

const VIEW = { x: 10, y: 24, w: 232, h: 192 };
const PANEL = { x: 248, y: 24, w: 142, h: 192 };
const DEPTH = UI_DEPTH + 30;

const PARCH = 0xf3e6c4;
const PARCH_DARK = 0xe4d3a8;
const INK = 0x3b2b22;
const GOLD = 0xf2c14e;
const GOLD_DARK = 0xc8902c;
const FOG = 0xeadfc6;
const FOG_SHADE = 0xd9c9a4;
const SECRET = 0xb58cf0;

const DIRS: readonly Direction[] = ['up', 'down', 'left', 'right'];

export class WorldMapOverlay {
  private mode: Mode = 'opening';
  private resolve: ((r: WorldMapResult) => void) | null = null;

  private readonly veil: Phaser.GameObjects.Rectangle;
  private readonly world: Phaser.GameObjects.Container;
  private readonly chrome: Phaser.GameObjects.Container;
  private readonly wash: Phaser.GameObjects.Graphics;
  private readonly fogGfx: Phaser.GameObjects.Graphics;
  private readonly highlight: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.Container;
  private readonly labelText: Phaser.GameObjects.BitmapText;
  private readonly labelPanel: Phaser.GameObjects.Graphics;
  private readonly marker: Phaser.GameObjects.Sprite;
  private readonly panelArt: Phaser.GameObjects.Sprite;
  private readonly panelName: Phaser.GameObjects.BitmapText;
  private readonly panelStatus: Phaser.GameObjects.BitmapText;
  private readonly panelOptions: Phaser.GameObjects.BitmapText[] = [];
  private readonly panelHint: Phaser.GameObjects.BitmapText;
  private readonly footer: Phaser.GameObjects.BitmapText;
  private readonly counter: Phaser.GameObjects.BitmapText;
  /** "3/9 memórias descobertas", over the side panel (the places counter is over the map). */
  private readonly memoryCounter: Phaser.GameObjects.BitmapText;
  private readonly memoryList: Phaser.GameObjects.Container;
  private confirmBox: Phaser.GameObjects.Container | null = null;

  /** Places drawn on the map (discovered and revealed). */
  private readonly revealed = new Set<string>();
  private landmarkObjects = new Map<string, Phaser.GameObjects.Sprite>();
  private starObjects = new Map<string, Phaser.GameObjects.Sprite>();
  private transient: Phaser.GameObjects.GameObject[] = [];
  private running: Phaser.Tweens.Tween[] = [];
  private markerStep = 0;
  private timers: Phaser.Time.TimerEvent[] = [];
  private skipping = false;
  private skipReveal: (() => void) | null = null;

  private selected: string | null = null;
  /** `target`: the place a travel option goes to (a sub-place, or the selected place). */
  private options: { id: OptionId; label: string; enabled: boolean; target?: string }[] = [];
  private travelTarget: string | null = null;
  private cursor = 0;
  private memoryCursor = 0;
  private confirmCursor = 0;
  private markerTimer: Phaser.Time.TimerEvent | null = null;
  private statusTimer: Phaser.Time.TimerEvent | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly ctx: WorldMapContext,
  ) {
    const { width, height } = scene.scale;
    this.veil = scene.add
      .rectangle(0, 0, width, height, 0x000000, 0.55)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(DEPTH - 1)
      .setAlpha(0);

    // --- the miniature town (inside the window) -----------------------------------------
    const minimap = scene.add.image(0, 0, WORLDMAP_ASSETS.minimap.key).setOrigin(0);
    this.wash = scene.add.graphics();
    this.fogGfx = scene.add.graphics();
    this.highlight = scene.add.graphics();
    this.labelPanel = scene.add.graphics();
    this.labelText = bitmapText(scene, 0, 0);
    this.label = scene.add.container(0, 0, [this.labelPanel, this.labelText]).setVisible(false);
    this.marker = scene.add.sprite(0, 0, WORLDMAP_ASSETS.ui.key, uiFrame(this.markerFrame(0)));
    this.world = scene.add
      .container(VIEW.x, VIEW.y, [
        minimap,
        this.wash,
        this.fogGfx,
        this.highlight,
        this.label,
        this.marker,
      ])
      .setScrollFactor(0)
      .setDepth(DEPTH)
      .setAlpha(0);

    // --- parchment frame, header, panel (drawn over the window's overflow) --------------
    const frame = scene.add.graphics();
    this.drawFrame(frame);
    const title = bitmapText(scene, 14, 8, 'Mapa de Aventuras').setTint(PALETTE.accent);
    this.counter = bitmapText(scene, 0, 8).setTint(PALETTE.muted);
    this.memoryCounter = bitmapText(scene, 0, 8).setTint(PALETTE.muted);
    const compass = scene.add
      .image(VIEW.x + VIEW.w - 19, VIEW.y + 19, WORLDMAP_ASSETS.compass.key)
      .setAlpha(0.92);
    const artFrame = scene.add.graphics();
    drawPanel(artFrame, PANEL.x + (PANEL.w - 72) / 2, PANEL.y + 5, 72, 56, PARCH);
    this.panelArt = scene.add.sprite(
      PANEL.x + PANEL.w / 2,
      PANEL.y + 32,
      WORLDMAP_ASSETS.landmarks.key,
      0,
    );
    this.panelName = bitmapText(scene, PANEL.x + 6, PANEL.y + 66).setMaxWidth(PANEL.w - 12);
    this.panelStatus = bitmapText(scene, PANEL.x + 6, PANEL.y + 98).setTint(GOLD_DARK);
    for (let i = 0; i < 3; i++) {
      this.panelOptions.push(bitmapText(scene, PANEL.x + 6, PANEL.y + 120 + i * 16));
    }
    this.panelHint = bitmapText(scene, PANEL.x + 6, PANEL.y + PANEL.h - 16).setTint(PALETTE.muted);
    this.footer = bitmapText(scene, 14, VIEW.y + VIEW.h + 5).setTint(PALETTE.muted);
    this.memoryList = scene.add.container(0, 0).setVisible(false);
    this.chrome = scene.add
      .container(0, 0, [
        frame,
        title,
        this.counter,
        this.memoryCounter,
        compass,
        artFrame,
        this.panelArt,
        this.panelName,
        this.panelStatus,
        ...this.panelOptions,
        this.panelHint,
        this.footer,
        this.memoryList,
      ])
      .setScrollFactor(0)
      .setDepth(DEPTH + 5)
      .setAlpha(0);

    for (const l of ctx.discovery.discovered()) {
      if (ctx.discovery.isRevealed(l.id)) this.revealed.add(l.id);
    }
  }

  /** Opens the map; resolves when it closes (with a destination if the player travels). */
  open(): Promise<WorldMapResult> {
    const { found, total } = this.ctx.discovery.progress();
    this.counter.setText(`${found}/${total} locais descobertos`);
    this.counter.setX(VIEW.x + VIEW.w - this.counter.width - 2);
    this.memoryCounter.setText(this.ctx.discovery.memoryLabel());
    this.memoryCounter.setX(PANEL.x + PANEL.w - this.memoryCounter.width - 2);
    this.redrawFog();
    this.rebuildLandmarks();
    this.placeMarker();
    const start = this.initialSelection();
    this.select(start, false);
    if (!start && this.ctx.player) this.panTo(this.toMap(this.ctx.player), false);

    this.scene.tweens.add({ targets: this.veil, alpha: 1, duration: 180 });
    this.scene.tweens.add({ targets: [this.world, this.chrome], alpha: 1, duration: 220 });
    this.markerTimer = this.scene.time.addEvent({
      delay: 380,
      loop: true,
      callback: () => {
        this.markerStep = 1 - this.markerStep;
        this.marker.setFrame(uiFrame(this.markerFrame(this.markerStep)));
      },
    });

    return new Promise((resolve) => {
      this.resolve = resolve;
      this.scene.time.delayedCall(240, () => void this.runReveals());
    });
  }

  press(button: ButtonName): void {
    switch (this.mode) {
      case 'revealing':
        if (button === 'a' || button === 'b' || button === this.ctx.mapButton) this.skip();
        return;
      case 'browse':
        if (DIRS.includes(button as Direction)) this.move(button as Direction);
        else if (button === 'a') this.openOptions();
        else if (button === 'b' || button === this.ctx.mapButton) this.close(null);
        return;
      case 'options':
        if (button === 'up' || button === 'down') {
          this.cursor =
            (this.cursor + (button === 'up' ? -1 : 1) + this.options.length) % this.options.length;
          this.renderPanel();
        } else if (button === 'a') this.chooseOption();
        else if (button === 'b') this.setMode('browse');
        else if (button === this.ctx.mapButton) this.close(null);
        return;
      case 'memories': {
        const found = this.selected ? this.ctx.discovery.memoriesFound(this.selected) : [];
        if ((button === 'up' || button === 'down') && found.length > 1) {
          this.memoryCursor =
            (this.memoryCursor + (button === 'up' ? -1 : 1) + found.length) % found.length;
          this.renderMemories();
          this.renderPanel();
        } else if (button === 'a') {
          const id = found[this.memoryCursor];
          if (id && MEMORIES[id].media) this.close({ revisit: id });
          else this.setMode('options');
        } else if (button === 'b') this.setMode('options');
        else if (button === this.ctx.mapButton) this.close(null);
        return;
      }
      case 'confirm':
        if (button === 'up' || button === 'down') {
          this.confirmCursor = 1 - this.confirmCursor;
          this.renderConfirm();
        } else if (button === 'a') {
          const location = this.travelTarget ? getLocation(this.travelTarget) : undefined;
          if (this.confirmCursor === 0 && location) this.close({ travelTo: location });
          else this.setMode('options');
        } else if (button === 'b') this.setMode('options');
        return;
      default:
        return;
    }
  }

  destroy(): void {
    this.markerTimer?.remove();
    this.statusTimer?.remove();
    this.clearTransient();
    this.confirmBox?.destroy();
    this.veil.destroy();
    this.world.destroy();
    this.chrome.destroy();
  }

  // --- reveal (MapRevealAnimation) -------------------------------------------------------

  private async runReveals(): Promise<void> {
    const pending = this.ctx.discovery.pendingReveals().filter((l) => this.anchorOf(l.id));
    if (pending.length > 0) {
      this.setMode('revealing');
      for (const location of pending) {
        if (this.skipping) break;
        this.select(location.id, true, { quiet: true });
        await this.wait(320);
        if (this.skipping) break;
        await this.revealOne(location);
      }
      // Skipped (or done): everything pending is drawn, and never animated again.
      for (const location of pending) {
        this.ctx.discovery.markRevealed(location.id);
        this.revealed.add(location.id);
      }
      this.clearTransient();
      this.redrawFog();
      this.rebuildLandmarks();
    }
    await this.twinkleNewMemories();
    if (this.mode === 'closing') return;
    const sel =
      this.selected && this.revealed.has(this.selected) ? this.selected : this.initialSelection();
    this.select(sel, true);
    this.setMode('browse');
  }

  private revealOne(location: LocationDefinition): Promise<void> {
    const anchor = this.anchorOf(location.id);
    if (!anchor) return Promise.resolve();
    const m = this.toMap(anchor);
    const secret = location.animation === 'secret';
    const tint = secret ? SECRET : GOLD;

    // 1. The fog over the place (and the nearby paths) dissolves.
    const before = this.clearCells();
    this.revealed.add(location.id);
    const after = this.clearCells();
    const dissolve = this.scene.add.graphics();
    for (let i = 0; i < this.ctx.fog.size; i++) {
      if (after[i] && !before[i]) this.drawFogCell(dissolve, i, false);
    }
    this.world.add(dissolve);
    this.transient.push(dissolve);
    this.redrawFog();
    this.track(
      this.scene.tweens.add({ targets: dissolve, alpha: 0, duration: 750, ease: 'Sine.In' }),
    );

    // 2. Golden particles gather around the place.
    this.timers.push(
      this.scene.time.addEvent({
        delay: 60,
        repeat: 14,
        callback: () => this.particle(m, tint),
      }),
    );

    // 3. The ink sketch appears, 4. colours fill it in from the bottom up.
    const sketch = this.scene.add
      .sprite(m.x, m.y, WORLDMAP_ASSETS.landmarks.key, landmarkFrame(location.art, true))
      .setAlpha(0);
    const colour = this.scene.add
      .sprite(m.x, m.y, WORLDMAP_ASSETS.landmarks.key, landmarkFrame(location.art))
      .setCrop(0, 48, 64, 0);
    this.world.add([sketch, colour]);
    this.world.bringToTop(this.highlight);
    this.world.bringToTop(this.label);
    this.world.bringToTop(this.marker);
    this.transient.push(sketch, colour);
    this.track(this.scene.tweens.add({ targets: sketch, alpha: 1, delay: 150, duration: 420 }));
    this.track(
      this.scene.tweens.addCounter({
        from: 0,
        to: 48,
        delay: 600,
        duration: 600,
        ease: 'Sine.InOut',
        onUpdate: (tw) => {
          const h = Math.round(tw.getValue() ?? 0);
          colour.setCrop(0, 48 - h, 64, h);
        },
      }),
    );
    this.track(this.scene.tweens.add({ targets: sketch, alpha: 0, delay: 1150, duration: 250 }));

    // 6. The name appears, 7. a sparkle marks the finished drawing.
    this.timers.push(
      this.scene.time.delayedCall(1150, () => {
        this.showLabel(location, m);
        this.label.setAlpha(0);
        this.track(this.scene.tweens.add({ targets: this.label, alpha: 1, duration: 200 }));
      }),
      this.scene.time.delayedCall(1380, () => this.burst(m, tint)),
    );

    return new Promise((resolve) => {
      const done = this.scene.time.delayedCall(1650, () => {
        this.skipReveal = null;
        this.ctx.discovery.markRevealed(location.id);
        resolve();
      });
      this.timers.push(done);
      this.skipReveal = () => {
        this.skipReveal = null;
        resolve();
      };
    });
  }

  private skip(): void {
    if (this.skipping) return;
    this.skipping = true;
    this.clearTransient();
    this.skipReveal?.();
  }

  private async twinkleNewMemories(): Promise<void> {
    const fresh = this.ctx.discovery.newMapMemories();
    if (fresh.length === 0) return;
    const locations = new Set(fresh.map((m) => topLocationId(MEMORIES[m].locationId)));
    for (const id of locations) {
      const star = this.starObjects.get(id);
      if (!star || this.skipping) continue;
      this.scene.tweens.add({
        targets: star,
        scale: { from: 2.2, to: 1 },
        angle: { from: -40, to: 0 },
        duration: 520,
        ease: 'Back.Out',
      });
      this.burst({ x: star.x, y: star.y }, GOLD);
    }
    this.ctx.discovery.markMapMemoriesSeen(fresh);
    if (!this.skipping) await this.wait(450);
  }

  private particle(at: Point, tint: number): void {
    const a = Math.random() * Math.PI * 2;
    const r = Phaser.Math.Between(10, 30);
    const s = this.scene.add
      .sprite(
        at.x + Math.cos(a) * r,
        at.y + Math.sin(a) * r * 0.7,
        WORLDMAP_ASSETS.ui.key,
        uiFrame('sparkle_small'),
      )
      .setTint(tint);
    this.world.add(s);
    this.transient.push(s);
    this.track(
      this.scene.tweens.add({
        targets: s,
        y: s.y - 10,
        alpha: { from: 1, to: 0 },
        duration: 600,
        onComplete: () => s.destroy(),
      }),
    );
  }

  private burst(at: Point, tint: number): void {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const s = this.scene.add
        .sprite(at.x, at.y, WORLDMAP_ASSETS.ui.key, uiFrame(i % 2 ? 'sparkle_small' : 'sparkle'))
        .setTint(tint);
      this.world.add(s);
      this.scene.tweens.add({
        targets: s,
        x: at.x + Math.cos(a) * 22,
        y: at.y + Math.sin(a) * 16,
        alpha: { from: 1, to: 0 },
        duration: 560,
        ease: 'Quad.Out',
        onComplete: () => s.destroy(),
      });
    }
  }

  private track(t: Phaser.Tweens.Tween): void {
    this.running.push(t);
  }

  private clearTransient(): void {
    this.running.forEach((t) => t.stop());
    this.running = [];
    for (const item of this.transient) {
      this.scene.tweens.killTweensOf(item);
      item.destroy();
    }
    this.transient = [];
    this.timers.forEach((t) => t.remove());
    this.timers = [];
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const t = this.scene.time.delayedCall(ms, () => resolve());
      if (this.skipping) {
        t.remove();
        resolve();
      }
    });
  }

  // --- map contents ------------------------------------------------------------------------

  private anchorOf(id: string): Point | null {
    const a = landmarkAnchor(this.ctx.data, id);
    if (a) return a;
    // Secret places without a Locations zone: the centre of their discovery zone.
    const zone = this.ctx.data.discovery.find((z) => z.locationId === id);
    if (!zone) return null;
    const b = shapeBounds(zone.shape);
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }

  private toMap(p: Point): Point {
    return { x: Math.round(p.x * MINIMAP_SCALE), y: Math.round(p.y * MINIMAP_SCALE) };
  }

  /** Which fog cells are clear, given what is explored and what is revealed. */
  private clearCells(): boolean[] {
    const { fog, data } = this.ctx;
    const clear: boolean[] = [];
    const forced = new Set<number>();
    const conceal = new Set<number>();
    const vivid = new Set<number>();
    for (const [id, shape] of data.zones) {
      const location = getLocation(id);
      if (!location || location.secret) continue;
      if (this.revealed.has(id)) fog.cellsIn(shape, 1).forEach((c) => forced.add(c));
      else fog.cellsIn(shape).forEach((c) => conceal.add(c));
    }
    for (const id of this.revealed) {
      const shape = data.zones.get(id);
      if (shape) fog.cellsIn(shape, 2).forEach((c) => vivid.add(c));
    }
    this.vivid = vivid;
    for (let i = 0; i < fog.size; i++) {
      const c = i % fog.cols;
      const r = (i - c) / fog.cols;
      clear.push((fog.isExplored(c, r) || forced.has(i)) && !conceal.has(i));
    }
    return clear;
  }

  private vivid = new Set<number>();

  private redrawFog(): void {
    const clear = this.clearCells();
    const { fog } = this.ctx;
    this.fogGfx.clear();
    this.wash.clear();
    for (let i = 0; i < fog.size; i++) {
      if (!clear[i]) {
        const c = i % fog.cols;
        const r = (i - c) / fog.cols;
        const edge = [
          [c + 1, r],
          [c - 1, r],
          [c, r + 1],
          [c, r - 1],
        ].some(
          ([cc = -1, rr = -1]) => clear[rr * fog.cols + cc] === true && cc >= 0 && cc < fog.cols,
        );
        this.drawFogCell(this.fogGfx, i, edge);
      } else if (!this.vivid.has(i)) {
        // Explored but far from any discovered place: still a faded sketch.
        const { x, y, s } = this.cellRect(i);
        this.wash.fillStyle(PARCH, 0.42).fillRect(x, y, s, s);
      }
    }
  }

  private cellRect(i: number): { x: number; y: number; s: number } {
    const { fog } = this.ctx;
    const s = fog.cellPx * MINIMAP_SCALE;
    const c = i % fog.cols;
    const r = (i - c) / fog.cols;
    return { x: c * s, y: r * s, s };
  }

  private drawFogCell(g: Phaser.GameObjects.Graphics, i: number, edge: boolean): void {
    const { x, y, s } = this.cellRect(i);
    const h = s / 2;
    if (edge) {
      // Soft, dithered border so the fog looks like clouds, not squares.
      g.fillStyle(FOG, 0.72).fillRect(x, y, s, s);
      g.fillStyle(FOG, 1)
        .fillRect(x, y, h, h)
        .fillRect(x + h, y + h, h, h);
    } else {
      g.fillStyle(FOG, 1).fillRect(x, y, s, s);
    }
    const hash = (i * 2654435761) >>> 0;
    if (hash % 5 === 0)
      g.fillStyle(FOG_SHADE, 0.8).fillRect(x + (hash % 6), y + ((hash >> 3) % 6), 2, 1);
    if (hash % 7 === 0)
      g.fillStyle(0xffffff, 0.5).fillRect(x + ((hash >> 5) % 6), y + ((hash >> 7) % 6), 2, 1);
  }

  private rebuildLandmarks(): void {
    this.landmarkObjects.forEach((s) => s.destroy());
    this.starObjects.forEach((s) => s.destroy());
    this.landmarkObjects = new Map();
    this.starObjects = new Map();
    const placed = [...this.revealed]
      .map((id) => ({ location: getLocation(id), anchor: this.anchorOf(id) }))
      .filter((e): e is { location: LocationDefinition; anchor: Point } =>
        Boolean(e.location && e.anchor),
      )
      .sort((a, b) => a.anchor.y - b.anchor.y);
    for (const { location, anchor } of placed) {
      const m = this.toMap(anchor);
      const sprite = this.scene.add.sprite(
        m.x,
        m.y,
        WORLDMAP_ASSETS.landmarks.key,
        landmarkFrame(location.art),
      );
      this.world.add(sprite);
      this.landmarkObjects.set(location.id, sprite);
      if (this.ctx.discovery.memoriesFound(location.id).length > 0) {
        const star = this.scene.add.sprite(
          m.x + 27,
          m.y - 19,
          WORLDMAP_ASSETS.ui.key,
          uiFrame('star'),
        );
        this.world.add(star);
        this.starObjects.set(location.id, star);
        this.scene.tweens.add({
          targets: star,
          alpha: 0.65,
          duration: 900,
          yoyo: true,
          repeat: -1,
        });
      }
    }
    this.world.bringToTop(this.highlight);
    this.world.bringToTop(this.label);
    this.world.bringToTop(this.marker);
  }

  private markerFrame(i: number): UiFrame {
    const russian = this.ctx.outfit === 'russian';
    if (i === 0) return russian ? 'marker_russian0' : 'marker_finn0';
    return russian ? 'marker_russian1' : 'marker_finn1';
  }

  private placeMarker(): void {
    let p: Point | null = null;
    if (this.ctx.player) p = this.toMap(this.ctx.player);
    else if (this.ctx.currentLocationId) {
      const a = this.anchorOf(this.ctx.currentLocationId);
      if (a) {
        const m = this.toMap(a);
        p = { x: m.x + 22, y: m.y + 16 };
      }
    }
    if (!p) {
      this.marker.setVisible(false);
      return;
    }
    this.marker.setPosition(p.x, p.y - 6);
  }

  // --- selection -----------------------------------------------------------------------------

  private navigable(): { id: string; x: number; y: number }[] {
    return [...this.revealed]
      .map((id) => ({ id, a: this.anchorOf(id) }))
      .filter((e): e is { id: string; a: Point } => e.a !== null)
      .map(({ id, a }) => ({ id, x: a.x, y: a.y }));
  }

  private initialSelection(): string | null {
    const points = this.navigable();
    if (points.length === 0) return null;
    const current = this.ctx.currentLocationId ? topLocationId(this.ctx.currentLocationId) : null;
    if (current && this.revealed.has(current)) return current;
    const from = this.ctx.player;
    if (!from) return points[0]?.id ?? null;
    let best = points[0];
    for (const p of points) {
      if (
        best &&
        Math.hypot(p.x - from.x, p.y - from.y) < Math.hypot(best.x - from.x, best.y - from.y)
      )
        best = p;
    }
    return best?.id ?? null;
  }

  private move(direction: Direction): void {
    if (!this.selected) return;
    const next = pickNeighbour(this.navigable(), this.selected, direction);
    if (next) this.select(next, true);
  }

  private select(id: string | null, animate: boolean, opts: { quiet?: boolean } = {}): void {
    this.selected = id;
    this.highlight.clear();
    this.scene.tweens.killTweensOf(this.highlight);
    this.label.setVisible(false);
    const location = id ? getLocation(id) : undefined;
    const anchor = id ? this.anchorOf(id) : null;
    if (!location || !anchor) {
      this.renderPanel();
      return;
    }
    const m = this.toMap(anchor);
    this.panTo(m, animate);
    if (opts.quiet) {
      this.renderPanel(location);
      return;
    }
    // Pulsing golden border around the landmark.
    this.highlight
      .lineStyle(2, location.secret ? SECRET : GOLD, 1)
      .strokeRoundedRect(m.x - 35, m.y - 27, 70, 54, 6)
      .lineStyle(1, INK, 0.6)
      .strokeRoundedRect(m.x - 37, m.y - 29, 74, 58, 7);
    this.highlight.setAlpha(1);
    this.scene.tweens.add({
      targets: this.highlight,
      alpha: 0.45,
      duration: 650,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.InOut',
    });
    this.showLabel(location, m);
    this.renderPanel(location);
  }

  private showLabel(location: LocationDefinition, m: Point): void {
    this.labelText.setText(location.shortName);
    const w = this.labelText.width + 8;
    this.labelPanel.clear();
    drawPanel(this.labelPanel, 0, 0, w, 15, PARCH);
    this.labelText.setPosition(4, 1);
    this.label
      .setPosition(
        Phaser.Math.Clamp(Math.round(m.x - w / 2), 2, this.ctx.data.width * MINIMAP_SCALE - w - 2),
        m.y + 25,
      )
      .setVisible(true)
      .setAlpha(1);
  }

  private panTo(m: Point, animate: boolean): void {
    const mapW = this.ctx.data.width * MINIMAP_SCALE;
    const mapH = this.ctx.data.height * MINIMAP_SCALE;
    const px = Phaser.Math.Clamp(m.x - VIEW.w / 2, 0, Math.max(0, mapW - VIEW.w));
    const py = Phaser.Math.Clamp(m.y - VIEW.h / 2, 0, Math.max(0, mapH - VIEW.h));
    const x = Math.round(VIEW.x - px);
    const y = Math.round(VIEW.y - py);
    this.scene.tweens.killTweensOf(this.world);
    if (!animate) {
      this.world.setPosition(x, y);
      return;
    }
    this.scene.tweens.add({ targets: this.world, x, y, duration: 280, ease: 'Sine.Out' });
  }

  // --- panel ---------------------------------------------------------------------------------

  private setMode(mode: Mode): void {
    this.mode = mode;
    this.confirmBox?.destroy();
    this.confirmBox = null;
    this.memoryList.setVisible(mode === 'memories');
    if (mode === 'confirm') this.renderConfirm();
    if (mode === 'memories') this.renderMemories();
    this.renderPanel();
  }

  private openOptions(): void {
    if (!this.selected || this.options.length === 0) return;
    const firstEnabled = this.options.findIndex((o) => o.enabled);
    this.cursor = Math.max(0, firstEnabled);
    this.setMode('options');
  }

  private chooseOption(): void {
    const option = this.options[this.cursor];
    const location = getLocation(option?.target ?? this.selected ?? '');
    if (!option || !location) return;
    if (option.id === 'memories') {
      this.memoryCursor = 0;
      this.setMode('memories');
      return;
    }
    const check = this.ctx.canTravel(location);
    if (check.ok) {
      this.travelTarget = location.id;
      this.confirmCursor = 0;
      this.setMode('confirm');
      return;
    }
    this.flashStatus(
      check.reason === 'here'
        ? 'Você já está aqui.'
        : check.reason === 'busy'
          ? 'Agora não dá.'
          : 'Sem caminho até lá.',
    );
  }

  private flashStatus(text: string): void {
    this.panelStatus.setText(text).setTint(PALETTE.accent);
    this.statusTimer?.remove();
    this.statusTimer = this.scene.time.delayedCall(1300, () => this.renderPanel());
  }

  private renderPanel(location = this.selected ? getLocation(this.selected) : undefined): void {
    const showOptions = this.mode !== 'memories';
    if (!location) {
      this.panelArt.setVisible(false);
      this.panelName.setText('');
      this.panelStatus.setText('');
      this.panelOptions.forEach((t) => t.setText(''));
      return;
    }
    this.panelArt.setVisible(true).setFrame(landmarkFrame(location.art));
    this.panelName.setText(location.name).setTint(PALETTE.ink);
    // Long names wrap: push the status and options below them.
    const nameBottom = this.panelName.y + this.panelName.height;
    this.panelStatus.setY(nameBottom + 4);
    const current = this.ctx.currentLocationId;
    const here =
      current === location.id || (current !== null && topLocationId(current) === location.id);
    this.panelStatus
      .setText(here ? 'Você está aqui' : location.secret ? 'Local secreto' : 'Local descoberto')
      .setTint(location.secret ? 0x7a4fb8 : GOLD_DARK);

    const travel = this.ctx.canTravel(location);
    const memories = this.ctx.discovery.memoriesFound(location.id);
    // Discovered sub-places (the library inside UNESP): travel there if allowed; a secret
    // one is only listed (no fast travel until its rules exist).
    const inside = childLocations(location.id)
      .filter((c) => this.ctx.discovery.isDiscovered(c.id))
      .map((c) => ({
        id: 'travel' as const,
        label: c.fastTravel && c.arrival ? `Ir: ${c.shortName}` : `Secreto: ${c.shortName}`,
        enabled: c.fastTravel && c.arrival !== null && this.ctx.canTravel(c).ok,
        target: c.id,
      }));
    this.options = [
      ...(location.fastTravel && location.arrival
        ? [{ id: 'travel' as const, label: 'Viajar para este local', enabled: travel.ok }]
        : []),
      ...inside,
      ...(memories.length > 0
        ? [{ id: 'memories' as const, label: 'Memórias encontradas', enabled: true }]
        : []),
    ].slice(0, this.panelOptions.length);
    this.panelOptions.forEach((t, i) => {
      const option = this.options[i];
      const y = this.panelStatus.y + 18 + i * 16;
      if (!option || !showOptions) {
        t.setText('');
        return;
      }
      const active = this.mode === 'options' && i === this.cursor;
      t.setY(y)
        .setText(`${active ? '>' : ' '} ${option.label}`)
        .setMaxWidth(PANEL.w - 8)
        .setTint(active ? PALETTE.accent : option.enabled ? PALETTE.ink : 0xa89a86);
    });

    const hints: Record<Mode, string> = {
      opening: '',
      revealing: 'A: pular',
      browse: this.options.length > 0 ? 'A: opções' : '',
      options: 'A: ok  B: voltar',
      memories: this.memoryRevisitable() ? 'A: rever  B: voltar' : 'B: voltar',
      confirm: '',
      closing: '',
    };
    this.panelHint.setText(hints[this.mode]);
    this.footer.setText(
      this.mode === 'revealing'
        ? 'Um novo lugar surge no mapa...'
        : 'Setas: escolher lugar   SELECT/B: fechar',
    );
  }

  private renderMemories(): void {
    this.memoryList.removeAll(true);
    const id = this.selected;
    if (!id) return;
    const found = this.ctx.discovery.memoriesFound(id);
    const top = this.panelStatus.y + 16;
    const title = bitmapText(this.scene, PANEL.x + 6, top, 'Memórias encontradas').setTint(
      GOLD_DARK,
    );
    this.memoryList.add(title);
    found.forEach((m, i) => {
      const y = top + 16 + i * 14;
      const star = this.scene.add.sprite(
        PANEL.x + 12,
        y + 6,
        WORLDMAP_ASSETS.ui.key,
        uiFrame('star'),
      );
      const active = found.length > 1 && i === this.memoryCursor;
      const text = bitmapText(this.scene, PANEL.x + 22, y, MEMORIES[m].title)
        .setMaxWidth(PANEL.w - 26)
        .setTint(active ? PALETTE.accent : PALETTE.ink);
      this.memoryList.add([star, text]);
    });
  }

  /** The highlighted memory has photos, so A opens it again. */
  private memoryRevisitable(): boolean {
    const found = this.selected ? this.ctx.discovery.memoriesFound(this.selected) : [];
    const id = found[this.memoryCursor];
    return Boolean(id && MEMORIES[id].media);
  }

  private renderConfirm(): void {
    this.confirmBox?.destroy();
    const location = this.selected ? getLocation(this.selected) : undefined;
    if (!location) return;
    const target = (this.travelTarget ? getLocation(this.travelTarget) : undefined) ?? location;
    const question = bitmapText(this.scene, 8, 7, `Viajar para ${target.shortName}?`);
    const w = Math.max(150, question.width + 16);
    const h = 54;
    const g = this.scene.add.graphics();
    drawPanel(g, 0, 0, w, h);
    g.lineStyle(1, GOLD, 1).strokeRect(2.5, 2.5, w - 5, h - 5);
    const items = ['Viajar', 'Cancelar'].map((label, i) =>
      bitmapText(
        this.scene,
        14,
        22 + i * 13,
        `${i === this.confirmCursor ? '>' : ' '} ${label}`,
      ).setTint(i === this.confirmCursor ? PALETTE.accent : PALETTE.ink),
    );
    this.confirmBox = this.scene.add
      .container(Math.round(VIEW.x + (VIEW.w - w) / 2), Math.round(VIEW.y + (VIEW.h - h) / 2), [
        g,
        question,
        ...items,
      ])
      .setScrollFactor(0)
      .setDepth(DEPTH + 10);
  }

  private drawFrame(g: Phaser.GameObjects.Graphics): void {
    const { width, height } = this.scene.scale;
    const o = { x: 4, y: 4, w: width - 8, h: height - 8 };
    // Parchment around the window (covers the miniature's overflow).
    g.fillStyle(INK, 1)
      .fillRect(o.x, o.y - 1, o.w, 1)
      .fillRect(o.x, o.y + o.h, o.w, 1)
      .fillRect(o.x - 1, o.y, 1, o.h)
      .fillRect(o.x + o.w, o.y, 1, o.h);
    g.fillStyle(PARCH, 1);
    g.fillRect(o.x, o.y, o.w, VIEW.y - o.y);
    g.fillRect(o.x, VIEW.y + VIEW.h, o.w, o.y + o.h - VIEW.y - VIEW.h);
    g.fillRect(o.x, VIEW.y, VIEW.x - o.x, VIEW.h);
    g.fillRect(VIEW.x + VIEW.w, VIEW.y, o.x + o.w - VIEW.x - VIEW.w, VIEW.h);
    // Decorative gold rule + corner dots.
    g.lineStyle(1, GOLD_DARK, 1).strokeRect(o.x + 2.5, o.y + 2.5, o.w - 5, o.h - 5);
    for (const [cx, cy] of [
      [o.x + 3, o.y + 3],
      [o.x + o.w - 4, o.y + 3],
      [o.x + 3, o.y + o.h - 4],
      [o.x + o.w - 4, o.y + o.h - 4],
    ] as const) {
      g.fillStyle(GOLD, 1).fillRect(cx - 1, cy - 1, 3, 3);
    }
    // Window border.
    g.lineStyle(1, INK, 1).strokeRect(VIEW.x - 0.5, VIEW.y - 0.5, VIEW.w + 1, VIEW.h + 1);
    g.lineStyle(1, PARCH_DARK, 1).strokeRect(VIEW.x - 1.5, VIEW.y - 1.5, VIEW.w + 3, VIEW.h + 3);
    // Info panel.
    drawPanel(g, PANEL.x, PANEL.y, PANEL.w, PANEL.h, PARCH_DARK);
  }

  private close(result: WorldMapResult): void {
    if (this.mode === 'closing') return;
    this.mode = 'closing';
    this.confirmBox?.destroy();
    this.confirmBox = null;
    this.scene.tweens.add({
      targets: [this.veil, this.world, this.chrome],
      alpha: 0,
      duration: 150,
      onComplete: () => {
        this.destroy();
        this.resolve?.(result);
        this.resolve = null;
      },
    });
  }
}
