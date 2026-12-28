import Phaser from 'phaser';
import { preloadPortraits } from '../portraits/assets';
import {
  CookingArt,
  CookingAudio,
  COOKING_IMAGES,
  preloadCooking,
  releaseCooking,
} from '../cooking/assets';
import { LostRecipeBook } from '../cooking/book';
import { CHEF_COOKING, COOKING_TEXT } from '../cooking/content';
import { kitchenById, type KitchenDefinition } from '../cooking/kitchens';
import { buildCommit, commitAndPersist } from '../cooking/service';
import { CookingSession, tierLabel } from '../cooking/session';
import {
  TECHNIQUES,
  createTechnique,
  type CookingTechnique,
  type TechniqueEvent,
} from '../cooking/techniques';
import type { ButtonName, RecipeStep, ResultTier, TechniqueId } from '../cooking/types';
import { createView, type TechniqueView } from '../cooking/views';
import { getBridge, getSession } from '../core/createGame';
import type { MinigameLaunch, MinigameResult } from '../core/minigame';
import type { GameBridge } from '../core/types';
import { PALETTE, UI_FONT } from '../overworld/config';
import {
  ChoiceMenu,
  DialogueBox,
  UI_DEPTH,
  bitmapText,
  drawPanel,
  type ChoiceItem,
} from '../overworld/ui';
import { PERU_NAMES } from '../peru/content';
import { itemName, missingIngredients, recipeById, type RecipeDefinition } from '../peru/recipes';
import type { SaveStore } from '../state/save';
import type { SettingsStore } from '../state/settings';
import { GameAudio } from '../worldmap/audio';
import { getSave, getSettings } from './ExplorationScene';
import { COOKING_SCENE, type CookingInput, type CookingOutcome } from '../cooking/launch';

type Handler = (button: ButtonName) => void;

/** A technique's controls, plus how to pause (START is a long press: nothing else says so). */
function withPauseHint(controls: string): string {
  return controls ? `${controls}   ${COOKING_TEXT.pauseHint}` : COOKING_TEXT.pauseHint;
}

/**
 * The cooking minigame: a close-up of the kitchen counter. One scene for every recipe and
 * every kitchen: the recipe (data) chooses the techniques (reusable modules), the kitchen
 * chooses the background, equipment and serving options. Launched by the MinigameManager on
 * top of the paused kitchen scene, which resumes exactly where it was afterwards.
 *
 * Nothing here is saved until the very end: a cancelled or interrupted session leaves the
 * ingredients and progress untouched; a finished one is committed once (by session id).
 */
export class CookingScene extends Phaser.Scene {
  private launchData!: MinigameLaunch<CookingInput>;
  private bridge!: GameBridge;
  private store!: SaveStore;
  private settings!: SettingsStore;
  private kitchen!: KitchenDefinition;
  private art!: CookingArt;
  private sfx!: CookingAudio;
  private dialogue!: DialogueBox;
  private menu!: ChoiceMenu;
  private book!: LostRecipeBook;
  private loaded: string[] = [];
  private modal: Handler[] = [];
  private session: CookingSession | null = null;
  private technique: CookingTechnique | null = null;
  private view: TechniqueView | null = null;
  private stepToken = 0;
  private finished = false;
  private hud!: {
    panel: Phaser.GameObjects.Graphics;
    recipe: Phaser.GameObjects.BitmapText;
    step: Phaser.GameObjects.BitmapText;
    instruction: Phaser.GameObjects.BitmapText;
    controls: Phaser.GameObjects.BitmapText;
    controlsPanel: Phaser.GameObjects.Graphics;
    feedback: Phaser.GameObjects.BitmapText;
  };
  private feedbackTimer: Phaser.Time.TimerEvent | null = null;
  private explained = new Set<string>();

  constructor() {
    super(COOKING_SCENE);
  }

  init(data: MinigameLaunch<CookingInput>): void {
    this.launchData = data;
    this.finished = false;
    this.modal = [];
    this.session = null;
    this.technique = null;
    this.view = null;
    this.explained = new Set();
  }

  preload(): void {
    preloadPortraits(this);
    if (!this.cache.bitmapFont.exists(UI_FONT.key)) {
      this.load.bitmapFont(UI_FONT.key, UI_FONT.png, UI_FONT.xml);
    }
    this.loaded = preloadCooking(this);
    // A missing file must never block cooking: placeholders take over (see CookingArt).
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => {
      console.warn('[cooking] missing asset', file.key);
    });
  }

  create(): void {
    this.bridge = getBridge(this);
    this.store = getSave(this);
    this.settings = getSettings(this);
    const kitchen = kitchenById(this.launchData?.input?.kitchenId ?? '');
    if (!kitchen) {
      this.end({ status: 'error', error: 'unknown kitchen' });
      return;
    }
    this.kitchen = kitchen;
    this.art = new CookingArt(this);
    this.sfx = new CookingAudio(GameAudio.get(this, this.settings));
    for (const s of this.store.data.cooking.techniques) this.explained.add(s);

    const counter = {
      restaurant: COOKING_IMAGES.counterRestaurant,
      home: COOKING_IMAGES.counterHome,
      babi: COOKING_IMAGES.counterBabi,
    }[kitchen.theme];
    if (this.textures.exists(counter.key)) this.add.image(0, 0, counter.key).setOrigin(0);
    else this.cameras.main.setBackgroundColor('#9c8062');
    this.createHud();
    this.dialogue = new DialogueBox(this);
    this.menu = new ChoiceMenu(this, UI_DEPTH + 2);
    this.book = new LostRecipeBook(this, () => ({
      recipes: this.store.data.restaurant.recipes,
      inventory: this.store.data.inventory.ingredients,
      kitchen: this.launchData.input.mode === 'cook' ? this.kitchen : null,
    }));

    const unsubscribe = this.bridge.input.subscribe((button, action) => {
      if (action === 'press') this.onPress(button as ButtonName);
      else this.technique?.release(button as ButtonName);
    });
    const cleanup = () => {
      unsubscribe();
      this.view?.destroy();
      this.technique?.dispose();
      this.feedbackTimer?.remove();
      this.book.close();
      const game = this.game;
      const keys = this.loaded;
      this.loaded = [];
      // Free what this scene loaded once it is really gone (Pi memory).
      game.events.once(Phaser.Core.Events.POST_STEP, () => releaseCooking(game, keys));
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    this.events.once(Phaser.Scenes.Events.DESTROY, cleanup);
    this.cameras.main.fadeIn(200, 0, 0, 0);
    void this.run().catch((err: unknown) => {
      console.error('[cooking] failed', err);
      this.end({ status: 'error', error: String(err) });
    });
  }

  update(_time: number, delta: number): void {
    this.dialogue?.update(delta);
    const t = this.technique;
    if (!t || !this.session || this.session.isPaused || this.modal.length > 0) return;
    t.update(delta, (b) => this.bridge.input.isDown(b));
    for (const e of t.drain()) this.onTechniqueEvent(e);
    this.view?.update(delta);
    this.hud.controls.setText(withPauseHint(t.controls));
    this.hud.instruction.setText(t.instructions);
  }

  // --- input ----------------------------------------------------------------------------------

  private onPress(button: ButtonName): void {
    const top = this.modal[this.modal.length - 1];
    if (top) {
      top(button);
      return;
    }
    const t = this.technique;
    if (!t || !this.session || this.session.isPaused) return;
    if (button === 'start') {
      void this.pauseMenu();
      return;
    }
    // B: back. Plating uses B to put an item back; elsewhere it asks before leaving.
    if (
      button === 'b' &&
      !(t.id === 'plate' && (t as unknown as { holding: string | null }).holding)
    ) {
      void this.confirmQuit();
      return;
    }
    t.press(button);
  }

  private say(title: string, pages: string | string[]): Promise<void> {
    return new Promise((resolve) => {
      this.dialogue.open(title, Array.isArray(pages) ? pages : [pages]);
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

  private choose(
    items: ChoiceItem[],
    title: string,
    placement: 'center' | 'dialogue' = 'center',
  ): Promise<string | null> {
    return new Promise((resolve) => {
      this.menu.open(items, { title, placement });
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

  private waitFor(buttons: readonly ButtonName[]): Promise<ButtonName> {
    return new Promise((resolve) => {
      const handler: Handler = (button) => {
        if (!buttons.includes(button)) return;
        this.pop(handler);
        resolve(button);
      };
      this.modal.push(handler);
    });
  }

  private pop(handler: Handler): void {
    this.modal = this.modal.filter((h) => h !== handler);
  }

  private wait(ms: number): Promise<void> {
    return new Promise((r) => this.time.delayedCall(ms, r));
  }

  // --- HUD ------------------------------------------------------------------------------------

  private createHud(): void {
    const { width, height } = this.scale;
    const panel = this.add.graphics().setDepth(UI_DEPTH - 10);
    const controlsPanel = this.add.graphics().setDepth(UI_DEPTH - 10);
    this.hud = {
      panel,
      controlsPanel,
      recipe: bitmapText(this, 8, 3, '')
        .setTint(PALETTE.paper)
        .setDepth(UI_DEPTH - 9),
      step: bitmapText(this, width - 8, 3, '')
        .setOrigin(1, 0)
        .setTint(0xf2c14e)
        .setDepth(UI_DEPTH - 9),
      instruction: bitmapText(this, 8, 16, '')
        .setTint(PALETTE.paper)
        .setDepth(UI_DEPTH - 9),
      controls: bitmapText(this, width / 2, height - 14, '')
        .setOrigin(0.5, 0)
        .setDepth(UI_DEPTH - 9),
      feedback: bitmapText(this, width / 2, 42, '')
        .setOrigin(0.5, 0)
        .setTint(0xfff0b0)
        .setDepth(UI_DEPTH - 8),
    };
    this.drawHud();
  }

  private drawHud(): void {
    const { width, height } = this.scale;
    const g = this.hud.panel.clear();
    g.fillStyle(0x2a1a14, 0.82).fillRect(0, 0, width, 30);
    // overall progress (one pip per step: filled = done, outlined = to do)
    const s = this.session;
    const steps = s?.recipe?.steps.length ?? 0;
    for (let i = 0; i < steps; i++) {
      const x = width - 8 - (steps - i) * 9;
      const done = i < (s?.stepResults.length ?? 0);
      const current = i === s?.stepIndex && !done;
      g.fillStyle(done ? 0xf2c14e : current ? 0xfbf6ea : 0x6a5444, 1).fillRect(
        x,
        19,
        6,
        current ? 6 : 4,
      );
    }
    const c = this.hud.controlsPanel.clear();
    c.fillStyle(0xf3e6cc, 0.92).fillRect(0, height - 16, width, 16);
    c.fillStyle(0x795234, 1).fillRect(0, height - 16, width, 1);
  }

  private setHud(recipe: string, step: string, instruction: string, controls: string): void {
    this.hud.recipe.setText(recipe);
    this.hud.step.setText(step);
    this.hud.instruction.setText(instruction);
    this.hud.controls.setText(controls);
    this.drawHud();
  }

  private flash(message: string, ms = 1300): void {
    this.hud.feedback.setText(message);
    const { width } = this.scale;
    this.hud.feedback.setX(width / 2);
    this.feedbackTimer?.remove();
    this.feedbackTimer = this.time.delayedCall(ms, () => this.hud.feedback.setText(''));
  }

  // --- the flow -------------------------------------------------------------------------------

  private async run(): Promise<void> {
    const input = this.launchData.input;
    if (input.mode === 'browse') {
      await this.readBook();
      this.end({ status: 'cancelled' });
      return;
    }
    let recipe = input.recipeId ? (recipeById(input.recipeId) ?? null) : null;
    let tutorial = Boolean(input.tutorial);
    for (;;) {
      const session = new CookingSession({ kitchenId: this.kitchen.id });
      this.session = session;
      if (!recipe) {
        session.openBook();
        recipe = await this.pickRecipe();
        if (!recipe) {
          session.cancel();
          this.end({ status: 'cancelled' });
          return;
        }
      }
      session.selectRecipe(recipe);
      const missing = missingIngredients(recipe, this.store.data.inventory.ingredients);
      if (!session.validate(missing)) {
        await this.say(this.kitchen.name, [
          `${COOKING_TEXT.missingIngredients} ${missing.map(itemName).join(', ')}.`,
          this.kitchen.sources.length ? COOKING_TEXT.takeFromSources : COOKING_TEXT.noSources,
        ]);
        recipe = null;
        if (input.recipeId) {
          session.cancel();
          this.end({ status: 'cancelled' });
          return;
        }
        continue;
      }
      if (!(await this.overview(recipe))) {
        session.cancel();
        recipe = null;
        continue;
      }
      const outcome = await this.cook(session, recipe, tutorial);
      tutorial = false; // "Cozinhar novamente" skips the explanations
      if (!outcome) return; // cancelled (already ended)
      if (outcome === 'again') {
        continue; // same recipe, a new session id
      }
      this.end({ status: 'completed', value: outcome });
      return;
    }
  }

  private async readBook(): Promise<void> {
    this.setHud(COOKING_TEXT.bookTitle, '', '', COOKING_TEXT.bookReadControls);
    this.book.open();
    for (;;) {
      const r = this.book.press(
        await this.waitFor(['up', 'down', 'left', 'right', 'a', 'b', 'start']),
      );
      if (r.type === 'turn') this.sfx.play('pick', 0.3);
      if (r.type === 'close') break;
    }
    this.book.close();
  }

  private async pickRecipe(): Promise<RecipeDefinition | null> {
    this.setHud(this.kitchen.name, '', '', COOKING_TEXT.bookControls);
    const cookable = this.store.data.restaurant.recipes;
    if (!Object.values(cookable).some((p) => p.learned)) {
      await this.say(this.kitchen.name, this.kitchen.dialogue.noRecipes);
      return null;
    }
    this.book.open();
    try {
      for (;;) {
        const r = this.book.press(
          await this.waitFor(['up', 'down', 'left', 'right', 'a', 'b', 'start']),
        );
        if (r.type === 'turn') this.sfx.play('pick', 0.3);
        else if (r.type === 'close') return null;
        else if (r.type === 'select') {
          this.sfx.play('step', 0.5);
          return r.recipe;
        } else if (r.type === 'blocked' && r.reason) {
          this.sfx.play('soft', 0.4);
          this.book.close();
          await this.say(COOKING_TEXT.bookTitle, r.reason);
          this.book.open(this.book.current?.id);
        }
      }
    } finally {
      this.book.close();
    }
  }

  /** The preparation overview: the steps ahead. A starts, B returns to the book. */
  private async overview(recipe: RecipeDefinition): Promise<boolean> {
    const objects: Phaser.GameObjects.GameObject[] = [];
    const g = this.add.graphics().setDepth(50);
    drawPanel(g, 40, 38, 320, 170, 0xf6ecd6);
    objects.push(g);
    objects.push(this.art.dish(84, 90, recipe.frame, 2).setDepth(51));
    objects.push(bitmapText(this, 124, 48, recipe.name).setTint(0xa8322c).setDepth(51));
    objects.push(
      bitmapText(this, 124, 62, COOKING_TEXT.overviewTitle).setTint(0x8a6a52).setDepth(51),
    );
    // One column, stacked by the real text height (up to ten short steps fit the panel).
    let y = 78;
    recipe.steps.forEach((s, i) => {
      const line = bitmapText(this, 124, y, `${i + 1}. ${s.label}`)
        .setMaxWidth(228)
        .setTint(0x4a2e20)
        .setDepth(51);
      objects.push(line);
      y += line.height;
    });
    this.setHud(
      recipe.name,
      COOKING_TEXT.stepOf(0, recipe.steps.length),
      '',
      COOKING_TEXT.overviewControls,
    );
    const b = await this.waitFor(['a', 'b']);
    objects.forEach((o) => o.destroy());
    if (b === 'b') return false; // back to the book (a fresh session)
    this.session?.begin();
    return true;
  }

  /** Plays every step, commits the result and shows it. */
  private async cook(
    session: CookingSession,
    recipe: RecipeDefinition,
    tutorial: boolean,
  ): Promise<CookingOutcome | 'again' | null> {
    const guide = this.kitchen.guide === 'chef' ? PERU_NAMES.chef : null;
    if (tutorial && guide) await this.say(guide, CHEF_COOKING.tutorialStart);
    const explainedNow: string[] = [];
    while (session.state === 'showing_instructions') {
      const step = session.step;
      if (!step) break;
      const index = session.stepIndex;
      const technique = step.config.technique;
      this.setHud(recipe.name, COOKING_TEXT.stepOf(index + 1, recipe.steps.length), step.label, '');
      // Short instructions before a new technique (always in the tutorial).
      const first = !this.explained.has(technique);
      const lines = [
        ...(tutorial || first ? [step.chef ?? null] : []),
        ...(first ? [TECHNIQUES[technique].intro] : []),
      ].filter((l): l is string => Boolean(l));
      if (lines.length) await this.say(guide ?? step.label, lines);
      if (first) {
        this.explained.add(technique);
        explainedNow.push(technique);
      }
      if (session.isOver) return null;
      session.startStep();
      const result = await this.playStep(session, index);
      if (result === 'cancelled') return null;
      this.sfx.play('step', 0.5);
      this.flash(result);
      await this.wait(900);
      session.next();
    }
    // --- the final evaluation and the commit (once, by session id)
    const result = session.result();
    const commit = buildCommit(recipe, result, { tutorial, techniques: explainedNow });
    this.setHud(recipe.name, '', COOKING_TEXT.saving, '');
    for (;;) {
      session.beginCommit();
      const gameSession = getSession(this);
      const persist = gameSession ? () => gameSession.scheduler.flush('cooking') : undefined;
      const report = await commitAndPersist(this.store, commit, persist);
      if (report.outcome.status === 'missing') {
        session.commitFailed('missing');
        await this.say(
          this.kitchen.name,
          `${COOKING_TEXT.missingIngredients} ${report.outcome.missing.map(itemName).join(', ')}.`,
        );
        session.cancel();
        this.end({ status: 'cancelled' });
        return null;
      }
      if (report.persisted) {
        session.commitSucceeded();
        const firstTime = report.outcome.status === 'committed' && report.outcome.firstTime;
        const newBest = report.outcome.status === 'committed' && report.outcome.newBest;
        return this.results(recipe, result.tier, firstTime, newBest, tutorial && guide !== null);
      }
      session.commitFailed(COOKING_TEXT.saveFailed);
      const choice = await this.choose(
        [
          { id: 'retry', label: COOKING_TEXT.retry },
          { id: 'later', label: COOKING_TEXT.continueLater },
        ],
        COOKING_TEXT.saveFailed,
      );
      if (choice === 'later') {
        // The dish is in the game (and in the local journal); the autosave keeps retrying.
        // No success message is shown for it.
        this.end({
          status: 'completed',
          value: {
            recipeId: recipe.id,
            committed: true,
            tier: result.tier,
            firstTime: false,
            serve: false,
          },
        });
        return null;
      }
    }
  }

  private assist(): number {
    return this.settings.data.cookingAssist === 'extra' ? 1.6 : 1;
  }

  /** Creates the step's technique and its view (also used to restart a step). */
  private mountStep(step: RecipeStep): void {
    this.clearStep();
    const technique = createTechnique(step.config, {
      assist: this.assist(),
      name: itemName,
      random: Math.random,
    });
    this.technique = technique;
    this.view = createView(
      {
        scene: this,
        art: this.art,
        name: itemName,
        reducedMotion: this.settings.data.reducedMotion,
        held: (b) => this.bridge.input.isDown(b),
      },
      technique,
    );
    this.hud.controls.setText(withPauseHint(technique.controls));
    this.hud.instruction.setText(technique.instructions);
  }

  /** Runs one technique until it completes; returns its feedback line, or 'cancelled'. */
  private playStep(session: CookingSession, index: number): Promise<string | 'cancelled'> {
    const step = session.step;
    if (!step) return Promise.resolve('cancelled');
    const token = ++this.stepToken;
    this.mountStep(step);
    return new Promise((resolve) => {
      const check = this.time.addEvent({
        delay: 50,
        loop: true,
        callback: () => {
          if (token !== this.stepToken) {
            check.remove();
            resolve('cancelled');
            return;
          }
          const technique = this.technique;
          if (!technique?.complete || this.modal.length > 0) return;
          check.remove();
          // flush the last events (e.g. the final cut's sound) before tearing down
          for (const e of technique.drain()) this.onTechniqueEvent(e);
          this.view?.update(0);
          const result = technique.result(step.id);
          const recorded = session.completeStep(index, result);
          this.time.delayedCall(450, () => {
            this.clearStep();
            resolve(recorded ? result.feedback : COOKING_TEXT.stepDone);
          });
        },
      });
    });
  }

  private clearStep(): void {
    this.view?.destroy();
    this.view = null;
    this.technique?.dispose();
    this.technique = null;
  }

  private onTechniqueEvent(e: TechniqueEvent): void {
    this.sfx.event(e.kind);
    this.view?.onEvent(e);
    if (e.message) this.flash(e.message);
  }

  // --- pause / quit -----------------------------------------------------------------------------

  private async pauseMenu(): Promise<void> {
    const session = this.session;
    if (!session?.pause()) return;
    for (;;) {
      const choice = await this.choose(
        [
          { id: 'resume', label: COOKING_TEXT.pauseItems.resume },
          { id: 'instructions', label: COOKING_TEXT.pauseItems.instructions },
          { id: 'restart', label: COOKING_TEXT.pauseItems.restart },
          { id: 'quit', label: COOKING_TEXT.pauseItems.quit },
        ],
        COOKING_TEXT.pause,
      );
      if (choice === 'instructions') {
        const step = session.step;
        if (step) {
          await this.say(this.kitchen.guide === 'chef' ? PERU_NAMES.chef : step.label, [
            ...(step.chef ? [step.chef] : []),
            TECHNIQUES[step.config.technique as TechniqueId].intro,
          ]);
        }
        continue;
      }
      if (choice === 'restart') {
        session.resume();
        this.restartStep();
        return;
      }
      if (choice === 'quit') {
        session.resume();
        await this.confirmQuit();
        return;
      }
      session.resume();
      return;
    }
  }

  /** Throws the current attempt away and starts the same step fresh. */
  private restartStep(): void {
    const step = this.session?.step;
    if (step && this.technique) this.mountStep(step);
  }

  private async confirmQuit(): Promise<void> {
    const session = this.session;
    if (!session) return;
    const paused = session.pause();
    const choice = await this.choose(
      [
        { id: 'no', label: COOKING_TEXT.quitNo },
        { id: 'yes', label: COOKING_TEXT.quitYes },
      ],
      COOKING_TEXT.quitConfirm.split('?')[0] + '?',
    );
    if (paused) session.resume();
    if (choice !== 'yes') return;
    // Discard everything temporary: nothing was consumed or granted.
    this.stepToken++;
    session.cancel();
    this.clearStep();
    this.end({ status: 'cancelled' });
  }

  // --- results ----------------------------------------------------------------------------------

  private async results(
    recipe: RecipeDefinition,
    tier: ResultTier,
    firstTime: boolean,
    newBest: boolean,
    tutorialWithChef: boolean,
  ): Promise<CookingOutcome | 'again'> {
    const objects: Phaser.GameObjects.GameObject[] = [];
    const { width } = this.scale;
    const g = this.add.graphics().setDepth(50);
    drawPanel(g, 20, 34, width - 40, 176, 0xf6ecd6);
    objects.push(g);
    objects.push(this.art.prop(110, 128, 'plate', 2).setDepth(51));
    const dish = this.art.dish(110, 118, recipe.frame, 3).setDepth(52);
    objects.push(dish);
    if (!this.settings.data.reducedMotion) {
      dish.setScale(0.5);
      this.tweens.add({ targets: dish, scale: 3, duration: 450, ease: 'Back.Out' });
    }
    const sparkle = this.art.prop(150, 80, 'sparkle').setDepth(53);
    objects.push(sparkle);
    const title = recipe.kind === 'bebida' ? COOKING_TEXT.drinkTitle : COOKING_TEXT.resultTitle;
    objects.push(bitmapText(this, 196, 44, title).setTint(0x8a6a52).setDepth(51));
    objects.push(bitmapText(this, 196, 58, recipe.name).setTint(0xa8322c).setScale(1).setDepth(51));
    objects.push(bitmapText(this, 196, 74, tierLabel(tier)).setTint(0xc8902c).setDepth(51));
    let y = 92;
    if (firstTime) {
      objects.push(bitmapText(this, 196, y, COOKING_TEXT.firstTime).setTint(0x4a7a3a).setDepth(51));
      y += 14;
    } else if (newBest) {
      objects.push(bitmapText(this, 196, y, COOKING_TEXT.newBest).setTint(0x4a7a3a).setDepth(51));
      y += 14;
    }
    // Step feedback, compact (the action menu needs the lower right): how many steps were
    // spot on, then the gentlest tip for the step that can still improve, if it fits.
    const results = this.session?.stepResults ?? [];
    const spotOn = results.filter((r) => r.score >= 0.9).length;
    objects.push(
      bitmapText(this, 196, y, COOKING_TEXT.stepsSpotOn(spotOn, results.length))
        .setTint(0x4a2e20)
        .setDepth(51),
    );
    y += 14;
    const weakest = [...results].sort((p, q) => p.score - q.score)[0];
    if (weakest && weakest.score < 0.9) {
      const label = recipe.steps.find((st) => st.id === weakest.stepId)?.label ?? '';
      const tip = bitmapText(this, 196, y, `${label}: ${weakest.feedback}`)
        .setMaxWidth(176)
        .setTint(0x8a6a52)
        .setDepth(51);
      if (tip.height > 12) tip.setText(weakest.feedback);
      objects.push(tip);
    }
    this.sfx.play('fanfare', 0.6);
    this.setHud(recipe.name, '', '', 'A: escolher');
    if (tutorialWithChef && firstTime) await this.say(PERU_NAMES.chef, CHEF_COOKING.tutorialEnd);

    const canAgain = missingIngredients(recipe, this.store.data.inventory.ingredients).length === 0;
    const items: ChoiceItem[] = [
      { id: 'store', label: COOKING_TEXT.actions.store },
      ...(this.kitchen.serving.includes('chef')
        ? [{ id: 'serve', label: COOKING_TEXT.actions.serve }]
        : []),
      ...(canAgain ? [{ id: 'again', label: COOKING_TEXT.actions.again }] : []),
    ];
    const choice = (await this.choose(items, COOKING_TEXT.resultTitle, 'dialogue')) ?? 'store';
    objects.forEach((o) => o.destroy());
    if (choice === 'again') return 'again';
    return { recipeId: recipe.id, committed: true, tier, firstTime, serve: choice === 'serve' };
  }

  // --- end ----------------------------------------------------------------------------------------

  private end(result: MinigameResult<CookingOutcome>): void {
    if (this.finished) return;
    this.finished = true;
    this.stepToken++;
    this.clearStep();
    const finish = this.launchData?.finish;
    if (finish) finish(result);
    else this.scene.stop();
  }
}
