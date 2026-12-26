import { at } from '../transit/network';
import Phaser from 'phaser';
import type { AccessoryId, OutfitId } from '../characters/types';
import { getBridge } from '../core/createGame';
import type { MinigameLaunch } from '../core/minigame';
import { Character } from '../entities/Character';
import { UI_FONT } from '../overworld/config';
import { HORNS, TRANSIT_TEXT } from '../transit/content';
import { interiorOf } from '../transit/model';
import { arrivalTime, chatterTime, progressAt, type JourneyPlan } from '../transit/journey';
import { StreetView, preloadStreetView } from '../transit/streetView';
import type { JourneyView } from '../transit/save';
import {
  FLOOR_Y,
  LAYER_W,
  WINDOW,
  drawCat,
  drawInterior,
  drawLayer,
  drawPassenger,
  drawRain,
  drawSky,
} from '../transit/journeyArt';
import { drawTrain } from '../transit/trainArt';
import { loadTransitSounds, transitSoundKey } from '../transit/ui/TransitApp';
import { GameAudio, type AmbientLoop } from '../worldmap/audio';
import { getSettings } from './ExplorationScene';

export const TRANSIT_JOURNEY_SCENE = 'transit_journey';

export interface JourneyInput {
  plan: JourneyPlan;
  outfit: OutfitId;
  accessories: AccessoryId[];
  /** What Babi wears (her wardrobe in the save). */
  babiStyle: { outfit: OutfitId; crown: boolean };
  /** Babi travels with Luís: she sits across from him. */
  babiWithLuis: boolean;
  /** The view it starts in (the last one chosen). */
  view: JourneyView;
}

export interface JourneyOutcome {
  skipped: boolean;
  /** The view it ended in (remembered for the next journey). */
  view: JourneyView;
}

const INK = 0x2e2a33;
const CREAM = 0xf6f0e2;
const SCALE = 3;
/** Where Luís and Babi sit (their feet on the bench seat, drawn by drawInterior). */
const SEAT_Y = 188;
/** Pixels per ms of the near layer at full speed (far and mid are slower). */
const SPEED = 0.32;

/**
 * The journey (docs/transit.md): inside the carriage of the chosen train, Luís sits by the
 * window while the landscape slides by in parallax layers (city, fields, forest, Rome-like
 * hills, campus, a gothic night...), day, sunset or night by the device's clock, sometimes
 * with rain. The speaker announces each stop and transfer; a progress bar shows the way; a
 * little event may happen without ever asking for anything. Short, and B/START skip it.
 * A plays the train's horn. SELECT switches between the two views: inside, and the street
 * (transit/streetView.ts: Luís's head on a little cart, Babi's behind him, rolling down the
 * real town's streets). The street view is for trem legs only: a metro runs under the town,
 * so on a metro leg the journey stays inside (and goes back out after a transfer to a trem,
 * if that is the view the player chose).
 *
 * Runs on top of the paused map (MinigameManager), which changes map once it finishes.
 */
export class TransitJourneyScene extends Phaser.Scene {
  private launch!: MinigameLaunch<JourneyInput>;
  private plan!: JourneyPlan;
  private audio!: GameAudio;
  private rails: AmbientLoop | null = null;
  private layers: { c: Phaser.GameObjects.Graphics; factor: number }[] = [];
  private interior!: Phaser.GameObjects.Graphics;
  private fx!: Phaser.GameObjects.Graphics;
  private hud!: Phaser.GameObjects.Container;
  private subtitle!: Phaser.GameObjects.Container;
  private elapsed = 0;
  private offset = 0;
  private legIndex = 0;
  private stopIndex = 0;
  private finished = false;
  private eventAt = 0;
  private eventStarted = false;
  private chatterAt = Infinity;
  private raining = false;
  private tunnelUntil = 0;
  private visual: { kind: string; until: number } | null = null;
  private interiorId!: ReturnType<typeof interiorOf>;
  private luis: Character | null = null;
  private babi: Character | null = null;
  private reduced = false;
  private eventFx: Phaser.GameObjects.Graphics | null = null;
  private babiVisited = false;
  private outside: StreetView | null = null;
  /** The view the player chose (SELECT): the street one only shows on trem legs. */
  private wantStreet = false;
  /** What only the view from inside shows (hidden in the street view). */
  private insideObjects: Phaser.GameObjects.GameObject[] = [];

  constructor() {
    super(TRANSIT_JOURNEY_SCENE);
  }

  init(data: MinigameLaunch<JourneyInput>): void {
    this.launch = data;
    this.plan = data.input.plan;
    this.elapsed = 0;
    this.offset = 0;
    this.legIndex = 0;
    this.stopIndex = 0;
    this.finished = false;
    this.eventStarted = false;
    this.raining = data.input.plan.rain && data.input.plan.event?.visual !== 'rain';
    this.tunnelUntil = 0;
    this.visual = null;
    this.layers = [];
    this.luis = null;
    this.babi = null;
    this.eventFx = null;
    this.progress = null;
    this.babiVisited = false;
    this.outside = null;
    this.wantStreet = false;
    this.insideObjects = [];
  }

  preload(): void {
    if (!this.cache.bitmapFont.exists(UI_FONT.key))
      this.load.bitmapFont(UI_FONT.key, UI_FONT.png, UI_FONT.xml);
    loadTransitSounds(this);
    preloadStreetView(this);
  }

  create(): void {
    const settings = getSettings(this);
    this.reduced = settings.data.reducedMotion;
    this.audio = GameAudio.get(this, settings);
    this.audio.attach(this);
    const { width, height } = this.scale;
    this.cameras.main.setBackgroundColor(0x000000).removeBounds().setScroll(0, 0);
    this.eventAt = this.plan.durationMs * 0.3;
    this.chatterAt = this.plan.chatter ? chatterTime(this.plan) : Infinity;

    // the landscape, then the carriage around the window, then people and the HUD
    const sky = this.add.graphics();
    drawSky(sky, this.plan.light);
    for (const [depth, factor] of [
      ['far', 0.15],
      ['mid', 0.45],
      ['near', 1],
    ] as const) {
      const g = this.add.graphics();
      drawLayer(g, depth, this.plan.scenery, this.plan.light);
      this.layers.push({ c: g, factor });
    }
    this.fx = this.add.graphics();
    this.interior = this.add.graphics();
    this.interiorId = this.plan.interior;
    drawInterior(this.interior, this.interiorId, width, height);
    this.seatPeople();
    this.insideObjects = [
      sky,
      ...this.layers.map((l) => l.c),
      this.fx,
      this.interior,
      ...(this.luis ? [this.luis] : []),
      ...(this.babi ? [this.babi] : []),
    ];
    this.hud = this.add.container(0, 0).setDepth(50).setScrollFactor(0);
    this.subtitle = this.add.container(0, 0).setDepth(60).setScrollFactor(0);
    this.drawHud();
    const input = this.launch.input;
    this.outside = new StreetView(this, this.plan, this.reduced, {
      outfit: input.outfit,
      accessories: input.accessories,
      babi: input.babiWithLuis ? input.babiStyle : null,
    });
    this.wantStreet = input.view === 'street';
    this.applyView();

    const unsubscribe = getBridge(this).input.subscribe((button, action) => {
      if (action !== 'press' || this.finished) return;
      if (button === 'b' || button === 'start') this.end(true);
      else if (button === 'a') this.horn();
      else if (button === 'select') this.toggleView();
    });
    const cleanup = () => {
      unsubscribe();
      this.rails?.stop();
      this.rails = null;
      this.outside?.destroy();
      this.outside = null;
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    this.events.once(Phaser.Scenes.Events.DESTROY, cleanup);
    this.cameras.main.fadeIn(350, 0, 0, 0);
    this.rails = this.audio.loop(transitSoundKey('rails'), 0.5);
    this.audio.playEffect(transitSoundKey('depart'), 0.5);
    this.time.delayedCall(1100, () => this.horn());
  }

  /** Luís by the window (and Babi across, when she is with him), seated, three times bigger. */
  private seatPeople(): void {
    const input = this.launch.input;
    try {
      const luis = new Character(this, 104, SEAT_Y, 'luis', {
        outfit: input.outfit,
        facing: 'right',
      });
      for (const a of luis.accessories)
        luis.setAccessoryVisible(a.id, input.accessories.includes(a.id));
      luis.setPose('sit', 'right');
      luis.setScale(SCALE).setDepth(20);
      this.luis = luis;
      if (input.babiWithLuis) {
        const babi = new Character(this, 296, SEAT_Y, 'babi', {
          outfit: input.babiStyle.outfit,
          facing: 'left',
        });
        babi.setAccessoryVisible('crown', input.babiStyle.crown);
        babi.setPose('sit', 'left');
        babi.setScale(SCALE).setDepth(20);
        this.babi = babi;
      }
    } catch (err) {
      // Sprites missing (should not happen: the map loaded them): the journey still plays.
      console.warn('[transit] could not seat the characters', err);
    }
  }

  private get view(): JourneyView {
    return this.outside?.isVisible ? 'street' : 'inside';
  }

  /** The current leg runs under the town (a metro): nothing to see from the street. */
  private get underground(): boolean {
    return this.plan.legs[this.legIndex]?.kind === 'metro';
  }

  /** SELECT: the other view, unless underground (BMO says why). */
  private toggleView(): void {
    if (this.underground) {
      this.say('BMO', TRANSIT_TEXT.undergroundView, 2200);
      return;
    }
    this.wantStreet = !this.wantStreet;
    this.applyView();
  }

  /** The chosen view, if the current leg allows it (the street view is for trem legs). */
  private applyView(): void {
    this.setView(this.wantStreet && !this.underground ? 'street' : 'inside');
  }

  /** Inside the carriage, or the street. A quick blink between them. */
  private setView(view: JourneyView): void {
    if (!this.outside || this.view === view) return;
    const out = view === 'street';
    if (!this.reduced) this.cameras.main.flash(180, 0, 0, 0);
    for (const o of this.insideObjects)
      (o as unknown as Phaser.GameObjects.Components.Visible).setVisible(!out);
    this.eventFx?.setVisible(!out);
    this.outside.setVisible(out);
    this.outside.update(this.elapsed);
  }

  update(_time: number, delta: number): void {
    if (this.finished) return;
    const dt = Math.min(delta, 100);
    this.elapsed += dt;
    const plan = this.plan;
    const stops = plan.stops.length;
    // Slow down into each station and pick up speed after it (the same clock outside).
    const { speed } = progressAt(plan, this.elapsed);
    this.outside?.update(this.elapsed);
    this.offset += dt * SPEED * speed * (this.reduced ? 0.5 : 1);
    for (const l of this.layers) l.c.x = -((this.offset * l.factor) % LAYER_W);
    const shake = this.reduced || speed < 0.2 ? 0 : Math.round(Math.sin(this.elapsed / 90) * 0.6);
    this.interior.y = shake;
    if (this.luis) this.luis.y = SEAT_Y + shake;
    if (this.babi) this.babi.y = SEAT_Y + shake;

    while (this.stopIndex < stops && this.elapsed >= arrivalTime(plan, this.stopIndex))
      this.arrive(this.stopIndex++);
    if (!this.eventStarted && this.elapsed >= this.eventAt) this.startEvent();
    if (this.elapsed >= this.chatterAt) {
      // one line, a subtitle: the train never stops and nothing waits for a button
      this.chatterAt = Infinity;
      const c = this.plan.chatter;
      if (c) this.say(c.speaker, c.text, 3800);
    }
    this.drawFx();
    this.drawProgress();
    if (this.elapsed >= plan.durationMs) this.end(false);
  }

  // --- stops and transfers ---------------------------------------------------------------------

  private arrive(index: number): void {
    const stop = this.plan.stops[index];
    if (!stop) return;
    const last = index === this.plan.stops.length - 1;
    this.audio.playEffect(transitSoundKey(last ? 'brake' : 'chime'), 0.6);
    if (last) {
      this.say('BMO (alto-falante)', `Chegamos! Estação ${stop.name}.`, 2600);
      return;
    }
    if (stop.transferTo !== null) {
      const leg = at(this.plan.legs, stop.transferTo);
      this.say(
        'BMO (alto-falante)',
        `Estação ${stop.name}. Transferência para a linha ${leg.lineNumber}, ${leg.lineName}.`,
        2600,
      );
      this.changeTrain(stop.transferTo);
    } else if (!this.visualActive()) {
      this.say('BMO (alto-falante)', `Estação ${stop.name}.`, 1400);
    }
    this.drawHud();
  }

  /** A transfer: a quick blink and the next train's carriage. */
  private changeTrain(leg: number): void {
    this.legIndex = leg;
    // into the metro the street view goes; back on a trem it comes back
    this.applyView();
    const next = interiorOf(at(this.plan.legs, leg).train);
    if (next === this.interiorId) return;
    this.interiorId = next;
    this.cameras.main.flash(250, 0, 0, 0);
    this.interior.clear();
    drawInterior(this.interior, next, this.scale.width, this.scale.height);
  }

  // --- the little event --------------------------------------------------------------------------

  private startEvent(): void {
    this.eventStarted = true;
    const e = this.plan.event;
    if (!e) return;
    const visualMs = Math.max(4500, e.lines.length * 3400);
    this.visual = { kind: e.visual, until: this.elapsed + visualMs };
    if (e.visual === 'rain') this.raining = true;
    if (e.visual === 'tunnel') this.tunnelUntil = this.elapsed + 1800;
    if (e.visual === 'music') this.audio.playEffect(transitSoundKey('horn_bmo'), 0.4);
    e.lines.forEach((line, i) => {
      this.time.delayedCall(i * 3400, () => {
        if (!this.finished) this.say(line.speaker, line.text, 3200);
      });
    });
  }

  private visualActive(): boolean {
    return this.visual !== null && this.elapsed < this.visual.until;
  }

  private drawFx(): void {
    const g = this.fx;
    g.clear();
    const t = this.elapsed;
    if (this.raining) drawRain(g, t);
    if (this.elapsed < this.tunnelUntil) {
      const W = WINDOW;
      g.fillStyle(0x0b0d12, 1);
      g.fillRect(W.x, W.y, W.w, W.h);
      g.fillStyle(0xffe27a, 0.8);
      const lx = W.x + W.w - ((t * 0.5) % (W.w + 20));
      g.fillRect(lx, W.y + 20, 6, 3);
    }
    // the event's visual sits in the carriage, over the interior
    const v = this.visual;
    this.eventFx ??= this.add.graphics().setDepth(30).setVisible(!this.outside?.isVisible);
    const top = this.eventFx;
    top.clear();
    if (!v || t > v.until) return;
    const fade = Math.min(1, (v.until - t) / 600);
    switch (v.kind) {
      case 'cat':
        drawCat(top, this.babi ? 330 : 296, 168, t);
        break;
      case 'passenger':
        drawPassenger(top, 340, Math.max(0, fade));
        break;
      case 'note':
        top.fillStyle(0xf4f1ea, 1);
        top.fillRect(214, 145, 9, 6);
        if (Math.floor(t / 300) % 2) {
          top.fillStyle(0xfff3a0, 1);
          top.fillRect(222, 142, 2, 2);
        }
        break;
      case 'music':
        for (let i = 0; i < 4; i++) {
          const y = 120 - ((t / 20 + i * 25) % 90);
          top.fillStyle(0xf2c14e, Math.min(1, (y - 30) / 40));
          top.fillRect(150 + i * 30 + Math.sin(t / 300 + i) * 6, y, 3, 2);
          top.fillRect(152 + i * 30 + Math.sin(t / 300 + i) * 6, y - 6, 1, 6);
        }
        break;
      case 'babi':
        if (!this.babi && !this.babiVisited) {
          this.babiVisited = true;
          // she sits across for this stretch, then gets off at the next stop
          try {
            const style = this.launch.input.babiStyle;
            const babi = new Character(this, 296, SEAT_Y, 'babi', {
              outfit: style.outfit,
              facing: 'left',
            });
            babi.setAccessoryVisible('crown', style.crown);
            babi.setPose('sit', 'left');
            babi.setScale(SCALE).setDepth(20);
            babi.setVisible(!this.outside?.isVisible);
            this.insideObjects.push(babi);
            this.babi = babi;
            this.time.delayedCall(Math.max(3000, v.until - t), () => {
              this.tweens.add({
                targets: babi,
                alpha: 0,
                duration: 500,
                onComplete: () => babi.destroy(),
              });
              if (this.babi === babi) this.babi = null;
            });
          } catch {
            // no sprite: the line alone
          }
        }
        break;
    }
  }

  // --- HUD ----------------------------------------------------------------------------------------

  private drawHud(): void {
    const { width } = this.scale;
    this.hud.removeAll(true);
    const leg = at(this.plan.legs, this.legIndex);
    const g = this.add.graphics();
    g.fillStyle(INK, 0.85);
    g.fillRect(0, 0, width, 18);
    g.fillStyle(INK, 1);
    g.fillCircle(11, 9, 7);
    g.fillStyle(leg.color, 1);
    g.fillCircle(11, 9, 6);
    this.hud.add(g);
    const num = this.text(String(leg.lineNumber), 0, 3, 0xffffff);
    num.x = 11 - num.width / 2;
    this.hud.add(num);
    this.hud.add(this.text(`${leg.lineName} · ${leg.train.name}`, 22, 3, CREAM));
    const next = this.plan.stops[this.stopIndex];
    const label = next
      ? `Próxima: ${next.name}`
      : (this.plan.stops[this.plan.stops.length - 1]?.name ?? '');
    const t = this.text(label, 0, 3, 0xf2c14e);
    t.x = width - t.width - 6;
    this.hud.add(t);
    // a tiny side view of the train in the corner
    const mini = this.add.graphics();
    drawTrain(mini, { ...leg.train, cars: leg.train.cars.slice(0, 2) }, 8, FLOOR_Y + 12, 1, {
      tMs: 0,
    });
    mini.setAlpha(0.9);
    this.hud.add(mini);
    const hint = this.underground ? 'A: buzina  B: pular' : 'A: buzina  SELECT: vista  B: pular';
    this.hud.add(this.text(hint, 120, FLOOR_Y + 19, CREAM));
  }

  private progress: Phaser.GameObjects.Graphics | null = null;

  private drawProgress(): void {
    const { width } = this.scale;
    this.progress ??= this.add.graphics().setDepth(55).setScrollFactor(0);
    const g = this.progress;
    g.clear();
    const x0 = 120;
    const x1 = width - 12;
    const y = FLOOR_Y + 10;
    const stops = this.plan.stops.length;
    g.fillStyle(INK, 0.8);
    g.fillRect(x0 - 4, y - 5, x1 - x0 + 8, 9);
    g.fillStyle(0x6a6470, 1);
    g.fillRect(x0, y - 1, x1 - x0, 2);
    const frac = Math.min(1, this.elapsed / this.plan.durationMs);
    g.fillStyle(at(this.plan.legs, this.legIndex).color, 1);
    g.fillRect(x0, y - 1, (x1 - x0) * frac, 2);
    const total = Math.max(1, this.plan.durationMs);
    for (let i = 0; i <= stops; i++) {
      const when = i === 0 ? 0 : arrivalTime(this.plan, i - 1);
      const sx = x0 + (x1 - x0) * Math.min(1, when / total);
      const transfer = i > 0 && this.plan.stops[i - 1]?.transferTo !== null;
      g.fillStyle(INK, 1);
      g.fillCircle(sx, y, transfer ? 4 : 3);
      g.fillStyle(i <= this.stopIndex ? 0xffffff : 0xb3aa9c, 1);
      g.fillCircle(sx, y, transfer ? 3 : 2);
    }
    g.fillStyle(0xf2c14e, 1);
    g.fillRect(x0 + (x1 - x0) * frac - 2, y - 4, 4, 3);
  }

  private say(speaker: string, value: string, ms: number): void {
    const c = this.subtitle;
    c.removeAll(true);
    const { width } = this.scale;
    const body = this.text('', 14, 0, INK);
    body.setMaxWidth(width - 40).setText(value);
    const h = body.height + (speaker ? 16 : 8);
    const y = 22;
    const g = this.add.graphics();
    g.fillStyle(INK, 1);
    g.fillRoundedRect(8, y, width - 16, h, 4);
    g.fillStyle(CREAM, 1);
    g.fillRoundedRect(9, y + 1, width - 18, h - 2, 3);
    c.add(g);
    if (speaker) c.add(this.text(speaker, 14, y + 2, 0x3e9384));
    body.y = y + (speaker ? 14 : 4);
    c.add(body);
    c.setAlpha(1);
    this.tweens.killTweensOf(c);
    this.tweens.add({ targets: c, alpha: 0, delay: ms, duration: 300 });
  }

  private text(value: string, x: number, y: number, color: number): Phaser.GameObjects.BitmapText {
    return this.add
      .bitmapText(Math.round(x), Math.round(y), UI_FONT.key, value, UI_FONT.size)
      .setTint(color);
  }

  private horn(): void {
    const leg = this.plan.legs[this.legIndex];
    const horn = HORNS.find((h) => h.id === leg?.train.horn);
    if (horn) this.audio.playEffect(transitSoundKey(horn.sound), 0.7);
  }

  private end(skipped: boolean): void {
    if (this.finished) return;
    this.finished = true;
    this.rails?.fadeOut(300);
    this.rails = null;
    this.cameras.main.fadeOut(skipped ? 200 : 450, 0, 0, 0);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      // the choice is remembered, even if the journey ended underground
      const view: JourneyView = this.wantStreet ? 'street' : 'inside';
      this.launch.finish({
        status: 'completed',
        value: { skipped, view } satisfies JourneyOutcome,
      });
    });
  }
}
