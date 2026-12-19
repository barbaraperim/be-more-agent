import { at } from '../network';
import Phaser from 'phaser';
import type { ButtonName } from '../../../../protocol/events';
import { HORNS, TRANSIT_TEXT } from '../content';
import { markPartsAnnounced, newParts, PART_KIND_NAMES } from '../model';
import { boardTab } from './boardTab';
import { fleetTab } from './fleetTab';
import {
  ButtonQueue,
  C,
  DEPTH,
  SCREEN,
  clear,
  layer,
  text,
  textWidth,
  type AppContext,
  type TransitHost,
} from './kit';
import { networkTab } from './networkTab';
import { TAB, type TabOutcome } from './tabs';
import { bmoFace, say } from './widgets';
import { workshopTab } from './workshopTab';

/** What the app ends with: closed, or Luís boards a train from `from` to `to`. */
export type TransitResult = { kind: 'close' } | { kind: 'board'; from: string; to: string };

const TABS = [networkTab, workshopTab, fleetTab, boardTab] as const;

/** Sounds the app and the journey use (assets/games/audio/transit/, see transit_sounds.py). */
export const TRANSIT_SOUNDS = [
  ...HORNS.map((h) => h.sound),
  'chime',
  'rails',
  'depart',
  'brake',
] as const;

export function transitSoundKey(name: string): string {
  return `transit-${name}`;
}

/** Loads the transit sounds on demand (a few small files; missing ones are just silent). */
export function loadTransitSounds(scene: Phaser.Scene): void {
  let queued = false;
  for (const name of new Set(TRANSIT_SOUNDS)) {
    const key = transitSoundKey(name);
    if (scene.cache.audio.exists(key)) continue;
    scene.load.audio(key, `assets/games/audio/transit/${name}.wav`);
    queued = true;
  }
  if (queued && !scene.load.isLoading()) scene.load.start();
}

/**
 * The BMO Transit app, opened from BMO's menu. A teal BMO header with the four tabs (Minha
 * Rede, Oficina, Minha Frota, Embarcar), the tab's screen, and a legend of the controls at
 * the bottom. Every screen is async code awaiting buttons (no drag and drop anywhere):
 * the scene forwards its buttons to `press` and awaits `run`.
 */
export class TransitApp {
  private readonly input = new ButtonQueue();
  private readonly root: Phaser.GameObjects.Container;
  private readonly chrome: Phaser.GameObjects.Container;
  private readonly content: Phaser.GameObjects.Container;
  private readonly overlay: Phaser.GameObjects.Container;
  private readonly legendText: Phaser.GameObjects.BitmapText;
  private readonly frames = new Set<(dt: number, t: number) => void>();
  private readonly onUpdate: (time: number, delta: number) => void;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly host: TransitHost,
  ) {
    loadTransitSounds(scene);
    this.root = layer(scene, DEPTH);
    this.content = scene.add.container(0, 0);
    this.chrome = scene.add.container(0, 0);
    this.overlay = scene.add.container(0, 0);
    // An opaque backdrop: the map underneath never shows through the app.
    const backdrop = scene.add.graphics();
    backdrop.fillStyle(C.night, 1);
    backdrop.fillRect(0, 0, SCREEN.w, SCREEN.h);
    this.root.add([backdrop, this.content, this.chrome, this.overlay]);
    const g = scene.add.graphics();
    g.fillStyle(C.night, 1);
    g.fillRect(0, SCREEN.h - SCREEN.footer, SCREEN.w, SCREEN.footer);
    this.root.add(g);
    this.legendText = text(scene, 6, SCREEN.h - SCREEN.footer + 1, '', C.cream);
    this.root.add(this.legendText);
    this.onUpdate = (time, delta) => {
      for (const cb of [...this.frames]) cb(Math.min(delta, 100), time);
    };
    scene.events.on(Phaser.Scenes.Events.UPDATE, this.onUpdate);
  }

  press(button: ButtonName): void {
    this.input.push(button);
  }

  private context(): AppContext {
    return {
      scene: this.scene,
      host: this.host,
      input: this.input,
      content: this.content,
      overlay: this.overlay,
      legend: (value) => this.legendText.setText(value),
      data: () => this.host.data(),
      update: (change, reason, important) => this.host.update(change, reason, important),
      onFrame: (cb) => {
        this.frames.add(cb);
        return () => this.frames.delete(cb);
      },
    };
  }

  async run(initialTab: number = TAB.network): Promise<TransitResult> {
    const ctx = this.context();
    let tab = initialTab;
    try {
      this.drawChrome(tab);
      await this.announceParts(ctx);
      for (;;) {
        this.drawChrome(tab);
        clear(this.content);
        const outcome: TabOutcome = await at(TABS, tab)(ctx);
        clear(this.content);
        clear(this.overlay);
        if (outcome.kind === 'close') return { kind: 'close' };
        if (outcome.kind === 'board') return { kind: 'board', from: outcome.from, to: outcome.to };
        tab =
          outcome.kind === 'goto' ? outcome.tab : (tab + outcome.delta + TABS.length) % TABS.length;
      }
    } finally {
      this.destroy();
    }
  }

  /** "Nova peça na Oficina": parts unlocked by exploring since the last visit. */
  private async announceParts(ctx: AppContext): Promise<void> {
    const parts = newParts(ctx.data());
    if (!parts.length) return;
    ctx.update((d) => void markPartsAnnounced(d, parts), 'transit_parts_announced');
    const names = parts
      .slice(0, 3)
      .map((p) => `${p.name} (${PART_KIND_NAMES[p.kind].toLowerCase()})`);
    const more = parts.length > 3 ? ` e mais ${parts.length - 3}` : '';
    await say(ctx, 'BMO', [`${TRANSIT_TEXT.partFound}: ${names.join(', ')}${more}.`]);
  }

  private drawChrome(active: number): void {
    const { scene } = this;
    clear(this.chrome);
    const g = scene.add.graphics();
    g.fillStyle(C.bmo, 1);
    g.fillRect(0, 0, SCREEN.w, SCREEN.header);
    g.fillStyle(C.bmoDark, 1);
    g.fillRect(0, SCREEN.header - 2, SCREEN.w, 2);
    bmoFace(g, 4, 2, 0.75);
    this.chrome.add(g);
    this.chrome.add(text(scene, 26, 4, 'Transit', C.ink));
    let x = 74;
    TRANSIT_TEXT.tabs.forEach((label, i) => {
      const w = textWidth(scene, label) + 12;
      const tab = scene.add.graphics();
      if (i === active) {
        tab.fillStyle(C.ink, 1);
        tab.fillRoundedRect(x - 1, 2, w + 2, 17, { tl: 4, tr: 4, bl: 0, br: 0 });
        tab.fillStyle(C.night, 1);
        tab.fillRoundedRect(x, 3, w, 17, { tl: 3, tr: 3, bl: 0, br: 0 });
      } else {
        tab.fillStyle(C.bmoDark, 1);
        tab.fillRoundedRect(x, 4, w, 14, 3);
      }
      this.chrome.add(tab);
      this.chrome.add(text(scene, x + 6, 5, label, i === active ? C.focus : C.bmoScreen));
      x += w + 4;
    });
  }

  private destroy(): void {
    this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.onUpdate);
    this.frames.clear();
    this.root.destroy(true);
  }
}
