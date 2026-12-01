import Phaser from 'phaser';
import { getBridge } from '../core/createGame';
import type { GameBridge } from '../core/types';
import type { MinigameLaunch, MinigameResult } from '../core/minigame';
import type { ButtonName } from '../cooking/types';
import { createCharacterAnimations, preloadCharacters } from '../characters/assets';
import { Character } from '../entities/Character';
import type { OutfitId } from '../characters/types';
import { UI_FONT } from '../overworld/config';
import { ChoiceMenu, DialogueBox, UI_DEPTH, type ChoiceItem } from '../overworld/ui';
import type { SaveStore } from '../state/save';
import type { SettingsStore } from '../state/settings';
import { GameAudio, type AmbientLoop } from '../worldmap/audio';
import { createFight, stepFight, type FightEvent, type FightState } from '../lich/combat';
import {
  ASSIST_AFTER_DEFEATS,
  BMO_NAME,
  LICH_NAME,
  LICH_SCENE,
  LICH_TEXT,
  TUNING,
} from '../lich/content';
import {
  entryPhase,
  isAssistOn,
  markStarted,
  saveCheckpoint,
  setAssist,
  type LichEncounterPhase,
  type LichInput,
  type LichOutcome,
} from '../lich/encounter';
import { LichArenaView } from '../lich/views';
import { getSave, getSettings } from './ExplorationScene';

type Handler = (button: ButtonName) => void;

/** Sound effects: existing files, reused (keys of their own so nothing collides). */
const SFX = {
  drone: { key: 'lich-drone', url: 'assets/games/audio/unesp/dungeon.wav' },
  mystery: { key: 'lich-mystery', url: 'assets/games/audio/unesp/mystery.wav' },
  rumble: { key: 'lich-rumble', url: 'assets/games/audio/unesp/rumble.wav' },
  flame: { key: 'lich-flame-sfx', url: 'assets/games/audio/unesp/flame.wav' },
  page: { key: 'lich-page', url: 'assets/games/audio/unesp/page.wav' },
  stamp: { key: 'lich-stamp', url: 'assets/games/audio/unesp/stamp.wav' },
  swing: { key: 'lich-swing', url: 'assets/games/audio/cooking/cut.wav' },
  hit: { key: 'lich-hit', url: 'assets/games/audio/peru/chop.wav' },
  hurt: { key: 'lich-hurt', url: 'assets/games/audio/cooking/soft.wav' },
  dodge: { key: 'lich-dodge', url: 'assets/games/audio/cooking/flip.wav' },
  window: { key: 'lich-window', url: 'assets/games/audio/cooking/ding.wav' },
} as const;

const EVENT_SOUND: Partial<Record<FightEvent, { key: string; volume: number }>> = {
  swing: { key: SFX.swing.key, volume: 0.35 },
  hit: { key: SFX.hit.key, volume: 0.6 },
  deflect: { key: SFX.stamp.key, volume: 0.4 },
  hurt: { key: SFX.hurt.key, volume: 0.7 },
  dodge: { key: SFX.dodge.key, volume: 0.3 },
  volley: { key: SFX.flame.key, volume: 0.5 },
  wave: { key: SFX.rumble.key, volume: 0.5 },
  books: { key: SFX.page.key, volume: 0.6 },
  command: { key: SFX.rumble.key, volume: 0.8 },
  window: { key: SFX.window.key, volume: 0.3 },
  book_down: { key: SFX.page.key, volume: 0.4 },
};

/**
 * Câmara do Vazio: the final encounter with the Lich (docs/lich.md), run as a minigame on top
 * of the dungeon (the dungeon is paused underneath and resumes afterwards).
 *
 * This build has the intro and Phase I (Milestone 1). The scene only orchestrates: the fight is
 * lich/combat.ts (pure), the phases and checkpoints lich/encounter.ts, the drawing
 * lich/views.ts. Physical buttons only: arrows, A (sword), B (dodge), START (pause).
 */
export class LichBossScene extends Phaser.Scene {
  private launchData!: MinigameLaunch<LichInput>;
  private bridge!: GameBridge;
  private store!: SaveStore;
  private settings!: SettingsStore;
  private audio!: GameAudio;
  private dialogue!: DialogueBox;
  private menu!: ChoiceMenu;
  private view: LichArenaView | null = null;
  private hero: Character | null = null;
  private drone: AmbientLoop | null = null;
  private modal: Handler[] = [];
  private fight: FightState | null = null;
  private fighting = false;
  private pressed = { attack: false, dodge: false };
  private defeats = 0;
  private assistOffered = false;
  private finished = false;
  private phase: LichEncounterPhase = 'intro';

  constructor() {
    super(LICH_SCENE);
  }

  init(data: MinigameLaunch<LichInput>): void {
    this.launchData = data;
    this.modal = [];
    this.fight = null;
    this.fighting = false;
    this.defeats = 0;
    this.assistOffered = false;
    this.finished = false;
    this.pressed = { attack: false, dodge: false };
  }

  preload(): void {
    if (!this.cache.bitmapFont.exists(UI_FONT.key)) {
      this.load.bitmapFont(UI_FONT.key, UI_FONT.png, UI_FONT.xml);
    }
    preloadCharacters(this, ['luis']);
    for (const s of Object.values(SFX)) {
      if (!this.cache.audio.exists(s.key)) this.load.audio(s.key, s.url);
    }
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => {
      console.warn('[lich] missing asset', file.key);
    });
  }

  create(): void {
    this.bridge = getBridge(this);
    this.store = getSave(this);
    this.settings = getSettings(this);
    this.audio = GameAudio.get(this, this.settings);
    this.audio.attach(this);
    createCharacterAnimations(this, ['luis']);
    const reduced = this.settings.data.reducedMotion;
    this.view = new LichArenaView(this, reduced);
    this.dialogue = new DialogueBox(this);
    this.menu = new ChoiceMenu(this, UI_DEPTH + 2);
    const outfit = (this.launchData?.input?.outfit ?? 'default') as OutfitId;
    this.hero = new Character(this, 200, 200, 'luis', { outfit, facing: 'up' });
    (this.hero.body as Phaser.Physics.Arcade.Body).enable = false;
    this.hero.depthBase = 10;

    const unsubscribe = this.bridge.input.subscribe((button, action) => {
      if (action !== 'press') return;
      this.onPress(button as ButtonName);
    });
    const cleanup = () => {
      unsubscribe();
      this.drone?.stop();
      this.drone = null;
      this.view?.destroy();
      this.view = null;
      this.hero = null;
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    this.events.once(Phaser.Scenes.Events.DESTROY, cleanup);
    this.cameras.main.fadeIn(400, 0, 0, 0);
    void this.run().catch((err: unknown) => {
      console.error('[lich] failed', err);
      this.end({ status: 'error', error: String(err) });
    });
  }

  update(_time: number, delta: number): void {
    this.dialogue?.update(delta);
    const fight = this.fight;
    if (!fight || !this.view) return;
    if (this.fighting && this.modal.length === 0) {
      const input = this.bridge.input;
      const move = {
        x: (input.isDown('right') ? 1 : 0) - (input.isDown('left') ? 1 : 0),
        y: (input.isDown('down') ? 1 : 0) - (input.isDown('up') ? 1 : 0),
      };
      const events = stepFight(
        fight,
        { move, attack: this.pressed.attack, dodge: this.pressed.dodge },
        delta,
        Math.random,
      );
      this.pressed = { attack: false, dodge: false };
      for (const e of events) this.onFightEvent(e);
    }
    this.view.render(fight);
    this.placeHero(fight);
  }

  // --- input ---------------------------------------------------------------------------

  private onPress(button: ButtonName): void {
    const top = this.modal[this.modal.length - 1];
    if (top) {
      top(button);
      return;
    }
    if (!this.fighting) return;
    if (button === 'a') this.pressed.attack = true;
    else if (button === 'b') this.pressed.dodge = true;
    else if (button === 'start') void this.pauseMenu();
  }

  private pop(handler: Handler): void {
    this.modal = this.modal.filter((h) => h !== handler);
  }

  private say(title: string, pages: readonly string[]): Promise<void> {
    return new Promise((resolve) => {
      this.dialogue.open(title, [...pages]);
      const handler: Handler = (button) => {
        if (button !== 'a' && button !== 'b') return;
        if (!this.dialogue.advance()) {
          this.pop(handler);
          resolve();
        }
      };
      this.modal.push(handler);
    });
  }

  private choose(items: ChoiceItem[], title: string): Promise<string | null> {
    return new Promise((resolve) => {
      this.menu.open(items, { title, placement: 'center' });
      const handler: Handler = (button) => {
        const r = this.menu.press(button);
        if (r.type === 'select' || r.type === 'cancel') {
          this.menu.close();
          this.pop(handler);
          resolve(r.type === 'select' ? r.item.id : null);
        }
      };
      this.modal.push(handler);
    });
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => this.time.delayedCall(ms, resolve));
  }

  private save(change: (d: SaveStore['data']) => void, reason: string): void {
    this.store.update(change, { priority: 'important', reason });
  }

  // --- the encounter -------------------------------------------------------------------

  private async run(): Promise<void> {
    this.phase = entryPhase(this.store.data);
    this.fight = createFight(this.tuning());
    if (this.phase === 'intro') {
      await this.wait(500);
      this.audio.playEffect(SFX.mystery.key, 0.6);
      await this.say(LICH_NAME, LICH_TEXT.intro.lich);
      await this.say(BMO_NAME, LICH_TEXT.intro.bmo);
      await this.say(LICH_NAME, LICH_TEXT.intro.lichEnd);
      this.phase = 'physical_combat';
      this.save((d) => {
        markStarted(d);
        saveCheckpoint(d, 'physical_combat');
      }, 'lich_started');
    }
    if (this.phase === 'physical_combat') {
      const result = await this.physicalCombat();
      if (result === 'left') return this.leave();
      this.phase = 'memory_corruption';
      this.save((d) => void saveCheckpoint(d, 'memory_corruption'), 'lich_checkpoint');
    }
    // Milestones 2–5 continue from here.
    await this.say(BMO_NAME, LICH_TEXT.toBeContinued);
    this.end({ status: 'completed', value: { reached: this.phase, left: false } });
  }

  private tuning() {
    return isAssistOn(this.store.data) ? TUNING.assist : TUNING.normal;
  }

  /** Phase I until the Lich is at half health ('done'), or Luís leaves ('left'). */
  private async physicalCombat(): Promise<'done' | 'left'> {
    this.drone ??= this.audio.loop(SFX.drone.key, 0.45);
    for (;;) {
      this.fight = createFight(this.tuning());
      this.view?.showHint(LICH_TEXT.controls, 5000);
      this.fighting = true;
      const over = await this.until(() => this.fight?.over ?? null);
      this.fighting = false;
      if (over === 'left') return 'left';
      if (over === 'phase_end') {
        this.drone?.stop();
        this.drone = null;
        await this.wait(700);
        await this.say(LICH_NAME, LICH_TEXT.phaseOneEnd.lich);
        return 'done';
      }
      // Luís fell: never a game over. Try again from the start of the phase.
      this.defeats += 1;
      await this.wait(600);
      await this.say(LICH_TEXT.defeat.title, LICH_TEXT.defeat.lines);
      if (
        !this.assistOffered &&
        !isAssistOn(this.store.data) &&
        this.defeats >= ASSIST_AFTER_DEFEATS
      ) {
        this.assistOffered = true;
        await this.say(BMO_NAME, LICH_TEXT.assist.offer);
        const pick = await this.choose(
          [
            { id: 'yes', label: LICH_TEXT.assist.accept },
            { id: 'no', label: LICH_TEXT.assist.decline },
          ],
          BMO_NAME,
        );
        if (pick === 'yes') {
          this.save((d) => void setAssist(d, true), 'lich_assist');
          await this.say(BMO_NAME, [LICH_TEXT.assist.thanks]);
        }
      }
      const again = await this.choose(
        [
          { id: 'retry', label: LICH_TEXT.defeat.retry },
          { id: 'leave', label: LICH_TEXT.defeat.leave },
        ],
        LICH_TEXT.defeat.title,
      );
      if (again === 'leave') return 'left';
    }
  }

  /** Resolves with the first non-null value of `check`, polled every frame. */
  private until<T>(check: () => T | null | 'left'): Promise<T | 'left'> {
    return new Promise((resolve) => {
      const tick = () => {
        if (this.finished) return resolve('left');
        const v = check();
        if (v !== null) {
          this.events.off(Phaser.Scenes.Events.POST_UPDATE, tick);
          resolve(v);
        }
      };
      this.leaveRequested = () => {
        this.events.off(Phaser.Scenes.Events.POST_UPDATE, tick);
        resolve('left');
      };
      this.events.on(Phaser.Scenes.Events.POST_UPDATE, tick);
    });
  }

  private leaveRequested: (() => void) | null = null;

  private async pauseMenu(): Promise<void> {
    this.fighting = false;
    const assist = isAssistOn(this.store.data);
    const pick = await this.choose(
      [
        { id: 'resume', label: LICH_TEXT.pause.resume },
        { id: 'assist', label: assist ? LICH_TEXT.pause.assistOff : LICH_TEXT.pause.assistOn },
        { id: 'leave', label: LICH_TEXT.pause.leave },
      ],
      LICH_TEXT.pause.title,
    );
    if (pick === 'assist') {
      this.save((d) => void setAssist(d, !assist), 'lich_assist');
      const fight = this.fight;
      // Applies at once: the tuning only changes speeds, windows and damage, never the story.
      if (fight) {
        const t = this.tuning();
        const lostHalves = fight.tuning.maxHalves - fight.player.halves;
        fight.tuning = t;
        fight.player.halves = Math.max(1, t.maxHalves - lostHalves);
      }
      this.view?.showHint(assist ? LICH_TEXT.assist.off : LICH_TEXT.assist.on, 2000);
    } else if (pick === 'leave') {
      const sure = await this.choose(
        [
          { id: 'no', label: LICH_TEXT.pause.no },
          { id: 'yes', label: LICH_TEXT.pause.yes },
        ],
        LICH_TEXT.pause.leaveConfirm,
      );
      if (sure === 'yes') {
        this.leaveRequested?.();
        return;
      }
    }
    this.fighting = true;
  }

  private onFightEvent(e: FightEvent): void {
    const sound = EVENT_SOUND[e];
    if (sound) this.audio.playEffect(sound.key, sound.volume);
    const reduced = this.settings.data.reducedMotion;
    if (e === 'deflect') this.view?.showHint(LICH_TEXT.deflected, 1600);
    else if (e === 'window') this.view?.showHint(LICH_TEXT.vulnerable, 1200);
    else if (e === 'hurt' && !reduced) this.cameras.main.shake(120, 0.004);
    else if (e === 'command' && !reduced) this.cameras.main.shake(300, 0.006);
  }

  /** Luís's sprite follows the simulated feet; his walk animation follows the movement. */
  private placeHero(f: FightState): void {
    const hero = this.hero;
    const view = this.view;
    if (!hero || !view) return;
    const def = hero.definition;
    const p = f.player;
    hero.setPosition(
      Math.round(p.x),
      Math.round(p.y + def.footY - def.body.offsetY - def.body.height / 2),
    );
    if (p.moving) hero.walk(p.facing);
    else hero.stopAndFace(p.facing);
    hero.setAlpha(view.playerAlpha(f));
  }

  private leave(): void {
    this.end({ status: 'completed', value: { reached: this.phase, left: true } });
  }

  private end(result: MinigameResult<LichOutcome>): void {
    if (this.finished) return;
    this.finished = true;
    this.fighting = false;
    const finish = this.launchData?.finish;
    if (finish) finish(result);
    else this.scene.stop();
  }
}
