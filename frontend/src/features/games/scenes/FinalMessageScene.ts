import Phaser from 'phaser';
import { getBridge } from '../core/createGame';
import type { MinigameLaunch, MinigameResult } from '../core/minigame';
import { UI_FONT } from '../overworld/config';
import { balancedBreak } from '../ending/balance';
import { FINAL_MESSAGE_SCENE, markMessageViewed, type FinalMessageInput } from '../ending/ending';
import type { FinalMessage } from '../ending/finalMessage';
import type { SettingsStore } from '../state/settings';
import { GameAudio, type AmbientLoop } from '../worldmap/audio';
import { getSave, getSettings } from './ExplorationScene';

const SCREEN = 0xbfeedd;
const SCREEN_EDGE = 0x9fdcc8;
const FACE = 0x1e3b33;
const MOUTH = 0x2d6b4f;
const TEXT = 0x1e3b33;
const QUESTION = 0x9b3d6b;
const HEART = 0xe0567f;
const MUTED = 0x5f8f80;

const CUE_KEY = 'final-message-cue';
const MUSIC_KEY = 'final-message-music';

/**
 * The epilogue (docs/narrative-ending.md, brief §19): the game leaves the RPG and BMO's face
 * fills the screen, as if BMO were talking to the person holding it. The owner's message
 * appears line by line, then, alone, the question. No Yes/No: the answer belongs to the real
 * world. The screen stays as long as wanted; after a while a discreet "A: continuar" appears.
 *
 * The text lives in ending/finalMessage.ts, imported only here and only now.
 */
export class FinalMessageScene extends Phaser.Scene {
  private launchData!: MinigameLaunch<FinalMessageInput>;
  private settings!: SettingsStore;
  private audio!: GameAudio;
  private face!: Phaser.GameObjects.Container;
  private eyes: Phaser.GameObjects.Ellipse[] = [];
  private music: AmbientLoop | null = null;
  private waiting: ((button: string) => void) | null = null;
  private finished = false;

  constructor() {
    super(FINAL_MESSAGE_SCENE);
  }

  init(data: MinigameLaunch<FinalMessageInput>): void {
    this.launchData = data;
    this.eyes = [];
    this.waiting = null;
    this.finished = false;
  }

  preload(): void {
    if (!this.cache.bitmapFont.exists(UI_FONT.key)) {
      this.load.bitmapFont(UI_FONT.key, UI_FONT.png, UI_FONT.xml);
    }
  }

  create(): void {
    this.settings = getSettings(this);
    this.audio = GameAudio.get(this, this.settings);
    this.audio.attach(this);
    const { width, height } = this.scale;
    this.cameras.main.setBackgroundColor(0x000000);
    this.add.rectangle(0, 0, width, height, SCREEN).setOrigin(0);
    this.add.rectangle(0, height - 6, width, 6, SCREEN_EDGE).setOrigin(0);
    this.face = this.drawFace(width / 2, height / 2 - 6);

    const unsubscribe = getBridge(this).input.subscribe((button, action) => {
      if (action === 'press') this.waiting?.(button);
    });
    const cleanup = () => {
      unsubscribe();
      this.music?.stop();
      this.music = null;
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    this.events.once(Phaser.Scenes.Events.DESTROY, cleanup);

    void this.run().catch((err: unknown) => {
      console.error('[final message] failed', err);
      this.end({ status: 'error', error: String(err) });
    });
  }

  private get reduced(): boolean {
    return this.settings.data.reducedMotion;
  }

  private async run(): Promise<void> {
    const { FINAL_MESSAGE } = await import('../ending/finalMessage');
    await this.loadSounds(FINAL_MESSAGE);
    this.cameras.main.fadeIn(this.reduced ? 0 : 1800, 0, 0, 0);
    if (!this.reduced) this.blinkForever();
    if (this.cache.audio.exists(MUSIC_KEY)) this.music = this.audio.loop(MUSIC_KEY, 0.35);
    // BMO looks at you for a moment.
    await this.wait(3200);

    // BMO moves up; the message appears below, line by line (A shows the next one sooner).
    await this.tweenTo(this.face, { y: 46, scale: 0.5 }, 1200);
    const { width } = this.scale;
    let y = 92;
    const shown: Phaser.GameObjects.BitmapText[] = [];
    for (const line of FINAL_MESSAGE.lines) {
      const t = this.add
        .bitmapText(width / 2, y, UI_FONT.key, line, UI_FONT.size)
        .setMaxWidth(340)
        .setCenterAlign()
        .setOrigin(0.5, 0)
        .setTint(TEXT)
        .setAlpha(0);
      shown.push(t);
      await this.tweenTo(t, { alpha: 1 }, 900);
      y += t.height + 7;
      await this.pause(1600 + line.length * 45);
    }
    await this.wait(2200);

    // Alone, the question.
    await Promise.all(shown.map((t) => this.tweenTo(t, { alpha: 0 }, 1200)));
    shown.forEach((t) => t.destroy());
    await this.tweenTo(this.face, { y: 70, scale: 0.6 }, 900);
    await this.wait(1500);
    const size = UI_FONT.size * 2;
    const measure = this.add.bitmapText(0, 0, UI_FONT.key, '', size).setVisible(false);
    const question = balancedBreak(FINAL_MESSAGE.question, 360, (s) => measure.setText(s).width);
    measure.destroy();
    const q = this.add
      .bitmapText(width / 2, 140, UI_FONT.key, question, size)
      .setMaxWidth(360)
      .setCenterAlign()
      .setOrigin(0.5, 0)
      .setTint(QUESTION)
      .setAlpha(0);
    if (this.cache.audio.exists(CUE_KEY)) this.audio.playEffect(CUE_KEY, 0.6);
    await this.tweenTo(q, { alpha: 1 }, 1600);
    // Shown: from now on the ending counts as seen (and can be replayed from BMO's menu).
    if (!this.launchData?.input?.replay) {
      getSave(this).update((d) => void markMessageViewed(d), {
        priority: 'important',
        reason: 'final_message',
      });
    }
    if (!this.reduced) this.heartsForever();

    // It stays. Only after a while a way back appears; any button before it does nothing.
    await this.wait(9000);
    const hint = this.add
      .bitmapText(
        this.scale.width - 8,
        this.scale.height - 16,
        UI_FONT.key,
        FINAL_MESSAGE.continueHint,
        UI_FONT.size,
      )
      .setOrigin(1, 0)
      .setTint(MUTED)
      .setAlpha(0);
    await this.tweenTo(hint, { alpha: 1 }, 1500);
    await this.waitForButton(['a', 'b', 'start']);
    this.cameras.main.fadeOut(this.reduced ? 0 : 1200, 0, 0, 0);
    await this.wait(this.reduced ? 100 : 1300);
    this.end({ status: 'completed', value: { viewed: true } });
  }

  // --- BMO's face ------------------------------------------------------------------------

  private drawFace(x: number, y: number): Phaser.GameObjects.Container {
    const left = this.add.ellipse(-46, -14, 12, 22, FACE);
    const right = this.add.ellipse(46, -14, 12, 22, FACE);
    this.eyes = [left, right];
    const mouth = this.add.graphics();
    // A wide, open smile with a tongue (BMO's happy face).
    mouth.fillStyle(MOUTH, 1).slice(0, 18, 26, 0, Math.PI, false).fillPath();
    mouth.fillStyle(0x8fd3a8, 1).fillEllipse(0, 34, 22, 10);
    mouth.lineStyle(2, FACE, 1).beginPath().arc(0, 18, 26, 0, Math.PI, false).strokePath();
    mouth.lineStyle(2, FACE, 1).lineBetween(-26, 18, 26, 18);
    return this.add.container(x, y, [left, right, mouth]);
  }

  private blinkForever(): void {
    const blink = () => {
      if (this.finished) return;
      this.tweens.add({
        targets: this.eyes,
        scaleY: 0.1,
        duration: 80,
        yoyo: true,
        onComplete: () => this.time.delayedCall(2600 + Math.random() * 2400, blink),
      });
    };
    this.time.delayedCall(1800, blink);
  }

  /** Little hearts rise slowly around the question. */
  private heartsForever(): void {
    const { width, height } = this.scale;
    this.time.addEvent({
      delay: 900,
      loop: true,
      callback: () => {
        const x = 30 + Math.random() * (width - 60);
        const g = this.add.graphics({ x, y: height - 10 }).setAlpha(0);
        g.fillStyle(HEART, 1)
          .fillCircle(-2, 0, 3)
          .fillCircle(2, 0, 3)
          .fillTriangle(-5, 1, 5, 1, 0, 7);
        this.tweens.add({
          targets: g,
          y: height - 70 - Math.random() * 40,
          alpha: { from: 0.8, to: 0 },
          duration: 4200,
          onComplete: () => g.destroy(),
        });
      },
    });
  }

  // --- helpers ---------------------------------------------------------------------------

  private loadSounds(m: FinalMessage): Promise<void> {
    const queue: [string, string][] = [];
    if (!this.cache.audio.exists(CUE_KEY)) queue.push([CUE_KEY, m.cue]);
    if (m.music && !this.cache.audio.exists(MUSIC_KEY)) queue.push([MUSIC_KEY, m.music]);
    if (queue.length === 0) return Promise.resolve();
    return new Promise((resolve) => {
      for (const [key, url] of queue) this.load.audio(key, url);
      this.load.once(Phaser.Loader.Events.COMPLETE, () => resolve());
      this.load.start();
    });
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => this.time.delayedCall(ms, resolve));
  }

  /** Waits `ms`, or less if a button is pressed. */
  private pause(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = this.time.delayedCall(ms, () => {
        this.waiting = null;
        resolve();
      });
      this.waiting = (button) => {
        if (button !== 'a') return;
        timer.remove();
        this.waiting = null;
        resolve();
      };
    });
  }

  private waitForButton(buttons: readonly string[]): Promise<void> {
    return new Promise((resolve) => {
      this.waiting = (button) => {
        if (!buttons.includes(button)) return;
        this.waiting = null;
        resolve();
      };
    });
  }

  private tweenTo(target: object, props: Record<string, number>, ms: number): Promise<void> {
    if (this.reduced) {
      Object.assign(target, props);
      const t = target as { setScale?: (s: number) => void; scale?: number };
      if (props.scale !== undefined) t.setScale?.(props.scale);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.tweens.add({
        targets: target,
        ...props,
        duration: ms,
        ease: 'Sine.InOut',
        onComplete: () => resolve(),
      });
    });
  }

  private end(result: MinigameResult<{ viewed: boolean }>): void {
    if (this.finished) return;
    this.finished = true;
    const finish = this.launchData?.finish;
    if (finish) finish(result);
    else this.scene.stop();
  }
}
