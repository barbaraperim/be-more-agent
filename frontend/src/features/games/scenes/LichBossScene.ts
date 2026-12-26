import Phaser from 'phaser';
import { preloadPortraits } from '../portraits/assets';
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
import { MEANING_TEXT, isMeaningSolved } from '../unesp/meaning';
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
import {
  MEMORY_TEXT,
  checkPick,
  corrupt,
  createCorruption,
  markRestored,
  pickHint,
  restoredNodes,
  shouldHint,
  stepSequence,
  type Arrow,
  type ChallengeInstance,
  type CorruptionState,
  type PickOption,
} from '../lich/memories';
import { MemoryCardView } from '../lich/memoryView';
import { ANOMALY_SOUND, fragments } from '../anomalies/fx';
import { CHAMBER_TEXT } from '../anomalies/content';
import { chamberRecognition } from '../anomalies/model';
import {
  NETWORK_TEXT,
  calmTuning,
  createNetwork,
  edgesOf,
  hasAuthoredLinks,
  discoveryChain,
  discoveryLines,
  isComplete,
  nodeNear,
  stepNetwork,
  wakeNode,
  warmth,
  type NetworkState,
} from '../lich/network';
import { ArenaNetworkView, NetworkRevealView } from '../lich/networkView';
import {
  BABI_FAR,
  BABI_TITLE,
  FINALE,
  FINALE_TEXT,
  finalCommandIndex,
  finaleTuning,
  markLichDefeated,
} from '../lich/finale';
import { FinaleView } from '../lich/finaleView';
import { discoveredNodes } from '../cartography/model';
import { CHARACTERS, sheetsOf } from '../characters/registry';
import { frameIndex } from '../characters/spritesheet';
import type { CharacterId } from '../characters/types';
import { getSave, getSettings } from './ExplorationScene';

type Handler = (button: ButtonName) => void;

/** Cats shown as silhouettes in Phase II (small sheets). */
const CAT_SPRITES: readonly CharacterId[] = ['sirius', 'tocheco', 'virgilio', 'siena'];
const ARROW_BUTTONS: readonly string[] = ['up', 'right', 'down', 'left'];

const LICH_AUDIO = 'assets/games/audio/lich';

/**
 * Sound effects: the fight's own (game-design/generator/lich_sounds.py) and the dungeon's
 * (keys of their own so nothing collides).
 */
const SFX = {
  drone: { key: 'lich-drone', url: 'assets/games/audio/unesp/dungeon.wav' },
  mystery: { key: 'lich-mystery', url: 'assets/games/audio/unesp/mystery.wav' },
  rumble: { key: 'lich-rumble', url: 'assets/games/audio/unesp/rumble.wav' },
  flame: { key: 'lich-flame-sfx', url: 'assets/games/audio/unesp/flame.wav' },
  page: { key: 'lich-page', url: 'assets/games/audio/unesp/page.wav' },
  stamp: { key: 'lich-stamp', url: 'assets/games/audio/unesp/stamp.wav' },
  swing: { key: 'lich-swing', url: `${LICH_AUDIO}/swing.wav` },
  hit: { key: 'lich-hit', url: `${LICH_AUDIO}/hit.wav` },
  deflect: { key: 'lich-deflect', url: `${LICH_AUDIO}/deflect.wav` },
  hurt: { key: 'lich-hurt', url: `${LICH_AUDIO}/hurt.wav` },
  dodge: { key: 'lich-dodge', url: `${LICH_AUDIO}/dodge.wav` },
  window: { key: 'lich-window', url: `${LICH_AUDIO}/window.wav` },
  restore: { key: 'lich-restore', url: `${LICH_AUDIO}/restore.wav` },
  strike: { key: 'lich-strike', url: `${LICH_AUDIO}/strike.wav` },
  /** The Anomalias Cartográficas' signature (anomalies/fx.ts), here in full. */
  anomaly: ANOMALY_SOUND,
} as const;

/**
 * The music of each phase (lich_sounds.py, loops): the battle (Phases I and IV), the memories
 * (Phase II), the network waking up (Phase III). The dungeon's drone plays under the intro.
 */
const MUSIC = {
  battle: { key: 'lich-music-battle', url: `${LICH_AUDIO}/battle.wav`, volume: 0.55 },
  memories: { key: 'lich-music-memories', url: `${LICH_AUDIO}/memories.wav`, volume: 0.45 },
  network: { key: 'lich-music-network', url: `${LICH_AUDIO}/network.wav`, volume: 0.45 },
  drone: { key: SFX.drone.key, url: SFX.drone.url, volume: 0.4 },
} as const;
type MusicId = keyof typeof MUSIC;

const EVENT_SOUND: Partial<Record<FightEvent, { key: string; volume: number }>> = {
  swing: { key: SFX.swing.key, volume: 0.35 },
  hit: { key: SFX.hit.key, volume: 0.6 },
  deflect: { key: SFX.deflect.key, volume: 0.45 },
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
  private card: MemoryCardView | null = null;
  /** Phase II's corruption, for this visit only (never saved). Phase III reads what came back. */
  private corruption: CorruptionState | null = null;
  /** Phase III: the network on the arena floor (this visit only, never saved). */
  private network: NetworkState | null = null;
  private networkView: ArenaNetworkView | null = null;
  private reveal: NetworkRevealView | null = null;
  /** What A does while moving: the sword (Phases I and IV) or waking nodes (Phase III). */
  private mode: 'sword' | 'network' | 'final' = 'sword';
  /** Phase IV: the last command, then his protection held down, then the strike. */
  private finalStage: 'command' | 'held' | 'strike' | 'struck' | null = null;
  private finaleView: FinaleView | null = null;
  private babi: Character | null = null;
  /** Babi's hypothesis comes once, halfway through the network. */
  private hypothesisSaid = false;
  private nudgeShownAt = -10000;
  private hero: Character | null = null;
  private music: AmbientLoop | null = null;
  private musicId: MusicId | null = null;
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
    this.corruption = null;
    this.network = null;
    this.mode = 'sword';
    this.finalStage = null;
    this.hypothesisSaid = false;
    this.pressed = { attack: false, dodge: false };
  }

  preload(): void {
    if (!this.cache.bitmapFont.exists(UI_FONT.key)) {
      this.load.bitmapFont(UI_FONT.key, UI_FONT.png, UI_FONT.xml);
    }
    preloadCharacters(this, ['luis', 'babi', ...CAT_SPRITES]);
    preloadPortraits(this);
    for (const s of [...Object.values(SFX), ...Object.values(MUSIC)]) {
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
    createCharacterAnimations(this, ['luis', 'babi']);
    const reduced = this.settings.data.reducedMotion;
    this.view = new LichArenaView(this, reduced, this.launchData?.input?.leafSword === true);
    this.dialogue = new DialogueBox(this);
    this.dialogue.luisOutfit = () => this.hero?.outfit.id ?? null;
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
      this.music?.stop();
      this.music = null;
      this.musicId = null;
      this.view?.destroy();
      this.view = null;
      this.card?.destroy();
      this.card = null;
      this.networkView?.destroy();
      this.networkView = null;
      this.reveal?.destroy();
      this.reveal = null;
      this.finaleView?.destroy();
      this.finaleView = null;
      this.babi = null;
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
    const net = this.network;
    const networkMode = this.mode === 'network' && net !== null;
    if (this.fighting && this.modal.length === 0) {
      const input = this.bridge.input;
      const move = {
        x: (input.isDown('right') ? 1 : 0) - (input.isDown('left') ? 1 : 0),
        y: (input.isDown('down') ? 1 : 0) - (input.isDown('up') ? 1 : 0),
      };
      // Phase III: A wakes nodes; the sword no longer reaches him.
      if (networkMode && this.pressed.attack) this.wakeNearby(net);
      // Phase IV: Babi holds his protection down until Luís strikes.
      if (this.mode === 'final' && this.finalStage === 'strike') {
        fight.lich.mode = 'window';
        fight.lich.timerMs = 60000;
      }
      const events = stepFight(
        fight,
        { move, attack: networkMode ? false : this.pressed.attack, dodge: this.pressed.dodge },
        delta,
        Math.random,
      );
      this.pressed = { attack: false, dodge: false };
      for (const e of events) this.onFightEvent(e);
      if (networkMode) {
        const dimmed = stepNetwork(net, delta, Math.random);
        if (dimmed) {
          this.audio.playEffect(SFX.stamp.key, 0.5);
          this.view.showHint(NETWORK_TEXT.dimmed(dimmed.title), 2200);
          fight.tuning = calmTuning(this.tuning(), warmth(net));
        }
        if (!this.hypothesisSaid && warmth(net) >= 0.5) {
          // Babi, still on the other side, works out the barrier (the fight waits for her).
          this.hypothesisSaid = true;
          void this.say(BABI_FAR, FINALE_TEXT.hypothesis);
        }
      }
    }
    if (this.mode === 'final' && this.finalStage === 'command') {
      this.finaleView?.showSafe(fight, fight.timeMs);
    }
    this.finaleView?.update(this.time.now);
    this.view.render(fight);
    this.placeHero(fight);
    if (net && this.networkView) {
      const focus = this.fighting && networkMode ? nodeNear(net, fight.player) : null;
      this.networkView.render(net, fight.timeMs, delta, focus);
    }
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

  /** The phase's music: the previous one fades out (the same one keeps playing). */
  private playMusic(id: MusicId): void {
    if (this.musicId === id && this.music) return;
    this.stopMusic(600);
    const m = MUSIC[id];
    this.music = this.audio.loop(m.key, m.volume);
    this.musicId = id;
  }

  private stopMusic(fadeMs = 800): void {
    this.music?.fadeOut(fadeMs);
    this.music = null;
    this.musicId = null;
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
      this.playMusic('drone');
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
    if (this.phase === 'memory_corruption') {
      const result = await this.memoryCorruption();
      if (result === 'left') return this.leave();
      this.phase = 'network_restoration';
      this.save((d) => void saveCheckpoint(d, 'network_restoration'), 'lich_checkpoint');
    }
    if (this.phase === 'network_restoration') {
      const result = await this.networkRestoration();
      if (result === 'left') return this.leave();
      this.phase = 'final_strike';
      this.save((d) => void saveCheckpoint(d, 'final_strike'), 'lich_checkpoint');
    }
    if (this.phase === 'final_strike') {
      const result = await this.finalStrike();
      if (result === 'left') return this.leave();
      this.phase = 'aftermath';
      // One atomic, idempotent change: the boss defeated and the safe point after it.
      this.save((d) => void markLichDefeated(d), 'lich_defeated');
    }
    // The aftermath and the ending play in the library (ending/ending.ts).
    this.cameras.main.fadeOut(this.settings.data.reducedMotion ? 0 : 1200, 0, 0, 0);
    await this.wait(this.settings.data.reducedMotion ? 100 : 1300);
    this.end({ status: 'completed', value: { reached: this.phase, left: false } });
  }

  private tuning() {
    return isAssistOn(this.store.data) ? TUNING.assist : TUNING.normal;
  }

  /** Phase I until the Lich is at half health ('done'), or Luís leaves ('left'). */
  private async physicalCombat(): Promise<'done' | 'left'> {
    this.playMusic('battle');
    for (;;) {
      this.fight = createFight(this.tuning());
      this.view?.showHint(LICH_TEXT.controls, 5000);
      this.fighting = true;
      const over = await this.until(() => this.fight?.over ?? null);
      this.fighting = false;
      if (over === 'left') return 'left';
      if (over === 'phase_end') {
        this.stopMusic(500);
        await this.wait(700);
        await this.say(LICH_NAME, LICH_TEXT.phaseOneEnd.lich);
        return 'done';
      }
      // Luís fell: never a game over. Try again from the start of the phase.
      if ((await this.afterDefeat()) === 'left') return 'left';
    }
  }

  /** After a fall: the words, BMO's help (once), then try again or leave. */
  private async afterDefeat(): Promise<'retry' | 'left'> {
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
    return again === 'leave' ? 'left' : 'retry';
  }

  // --- Phase II: the memories ------------------------------------------------------------

  /**
   * The Lich erases what Luís found; Luís restores it, one challenge at a time. The corruption
   * lives only here (lich/memories.ts): nothing is removed from the save.
   */
  private async memoryCorruption(): Promise<'done' | 'left'> {
    const fight = this.fight;
    // Resuming at this checkpoint: he is still at half of his health.
    if (fight) fight.lich.hp = Math.min(fight.lich.hp, fight.phaseEndHp);
    const corruption = createCorruption(this.store.data);
    this.corruption = corruption;
    const card = new MemoryCardView(this, this.settings.data.reducedMotion);
    this.card = card;
    this.audio.playEffect(SFX.rumble.key, 0.6);
    if (!this.settings.data.reducedMotion) this.cameras.main.shake(400, 0.004);
    this.playMusic('memories');
    await card.darken();
    await this.say(BMO_NAME, MEMORY_TEXT.intro.bmo);
    await this.say(LICH_NAME, MEMORY_TEXT.intro.lich);
    // His way of reading the world, and the signature of everything that went missing before
    // (anomalies/): BMO recognizes it, naming only what this save really showed.
    await this.say(LICH_NAME, CHAMBER_TEXT.lichReduces);
    this.anomalySignature();
    await this.say(BMO_NAME, chamberRecognition(this.store.data));
    // O Significado Perdido, if Luís solved it: a short echo, never the solution. The Lich's
    // reductions were just said (CHAMBER_TEXT.lichReduces), so only BMO answers here.
    if (isMeaningSolved(this.store.data)) {
      await this.say(BMO_NAME, MEANING_TEXT.lich.bmo);
    }
    const total = corruption.challenges.length;
    for (const [i, challenge] of corruption.challenges.entries()) {
      card.show(challenge.title, MEMORY_TEXT.progress(corruption.restored.length, total));
      const result = await this.playChallenge(challenge, card);
      if (result === 'left') return 'left';
      markRestored(corruption, challenge.id);
      card.setProgress(MEMORY_TEXT.progress(corruption.restored.length, total));
      this.audio.playEffect(SFX.restore.key, 0.6);
      await this.say(BMO_NAME, this.restoredLines(challenge));
      // Babi, on the other side of the barrier, investigating it on her own.
      if (i === 0) await this.say(BABI_FAR, FINALE_TEXT.voiceFirst);
      if (i === total - 2 || total === 1) await this.say(BABI_FAR, FINALE_TEXT.voiceSecond);
    }
    card.hide();
    this.stopMusic(1200);
    await this.say(LICH_NAME, MEMORY_TEXT.end.lich);
    await this.say(BMO_NAME, MEMORY_TEXT.end.bmo);
    // BMO once read the world the way he does; it changed its hypothesis, he never will.
    await this.say(LICH_NAME, CHAMBER_TEXT.lichInvented);
    await this.say(BMO_NAME, CHAMBER_TEXT.bmoUsedTo);
    await this.say(LICH_NAME, CHAMBER_TEXT.lichThenYou);
    await this.say(BMO_NAME, CHAMBER_TEXT.bmoLess);
    await this.say(LICH_NAME, CHAMBER_TEXT.lichTruth);
    await this.say(BMO_NAME, CHAMBER_TEXT.bmoProblem);
    return 'done';
  }

  /**
   * The Anomalias Cartográficas' look and sound in full (anomalies/fx.ts): the same small
   * skip and green fragments of the early chapters, now over the whole chamber.
   */
  private anomalySignature(): void {
    const reduced = this.settings.data.reducedMotion;
    this.audio.playEffect(SFX.anomaly.key, 0.8);
    const { width, height } = this.scale;
    fragments(this, width / 2, height / 2, { intensity: 1, reduced, spread: 160 });
    fragments(this, width / 2, height / 2 - 20, { intensity: 0.6, reduced, spread: 90 });
  }

  /** Nodes whose memories came back in this visit (Phase III lights them up). */
  get restoredMemories(): string[] {
    return this.corruption ? restoredNodes(this.corruption) : [];
  }

  private restoredLines(c: ChallengeInstance): string[] {
    const lines: string[] = [...MEMORY_TEXT.challenges[c.id].restored];
    if (c.puzzle.kind === 'reconnect' && c.puzzle.restored.length > 0) {
      lines.push(MEMORY_TEXT.relinked(c.puzzle.restored));
    }
    return lines;
  }

  private async playChallenge(
    c: ChallengeInstance,
    card: MemoryCardView,
  ): Promise<'done' | 'left'> {
    const text = MEMORY_TEXT.challenges[c.id];
    const p = c.puzzle;
    if (p.kind === 'identify_cat') {
      const felinos = MEMORY_TEXT.challenges.felinos;
      await this.say(BMO_NAME, felinos.corrupted);
      for (const cat of p.cats) {
        const sheet = sheetsOf(CHARACTERS[cat.characterId])[0];
        if (sheet) card.showCat(sheet.key, frameIndex('down', 0), true);
        card.setSubject(cat.clue);
        let mistakes = 0;
        for (;;) {
          const pick = await this.chooseWithPrompt(
            p.names.map((n) => ({ id: n, label: n })),
            felinos.menu,
            felinos.prompt,
          );
          if (pick === null) {
            if (await this.askLeave()) return 'left';
            continue;
          }
          if (pick === cat.name) break;
          mistakes += 1;
          this.audio.playEffect(SFX.hurt.key, 0.3);
          await this.say(BMO_NAME, felinos.wrong);
          if (shouldHint(mistakes)) await this.say(MEMORY_TEXT.hintTitle, [cat.hint]);
        }
        card.restorePortrait();
        card.setSubject(cat.name, true);
        this.audio.playEffect(SFX.restore.key, 0.45);
        await this.say(BMO_NAME, [felinos.restoredOne(cat.name)]);
      }
      return 'done';
    }
    card.setSubject(corrupt(c.subject));
    await this.say(BMO_NAME, text.corrupted);
    if (p.kind === 'sequence') {
      const seq = c.id === 'disco' ? MEMORY_TEXT.challenges.disco : MEMORY_TEXT.challenges.eco;
      const r = await this.playSequence(p.steps, card, seq.prompt, seq.wrong);
      if (r === 'done') card.setSubject(c.subject, true);
      return r;
    }
    const prompt =
      p.kind === 'reconnect'
        ? (c.id === 'leque' ? MEMORY_TEXT.challenges.leque : MEMORY_TEXT.challenges.roma).prompt
        : MEMORY_TEXT.challenges.livro.prompt(corrupt(p.recipe));
    const menuTitle =
      p.kind === 'reconnect' ? MEMORY_TEXT.challenges.roma.menu : MEMORY_TEXT.challenges.livro.menu;
    const selected = new Set<string>();
    let mistakes = 0;
    for (;;) {
      const done = await this.pickMany(p.options, selected, menuTitle, prompt);
      if (!done) {
        if (await this.askLeave()) return 'left';
        continue;
      }
      const verdict = checkPick(p.options, selected);
      if (verdict === 'restored') break;
      mistakes += 1;
      this.audio.playEffect(SFX.hurt.key, 0.3);
      await this.say(
        BMO_NAME,
        verdict === 'extra' ? MEMORY_TEXT.wrongExtra : MEMORY_TEXT.wrongMissing,
      );
      if (shouldHint(mistakes)) {
        await this.say(MEMORY_TEXT.hintTitle, [pickHint(p.options, selected)]);
      }
    }
    card.setSubject(c.subject, true);
    return 'done';
  }

  /** A menu with the question kept open in the dialogue box above it. */
  private async chooseWithPrompt(
    items: ChoiceItem[],
    title: string,
    prompt: string,
  ): Promise<string | null> {
    this.dialogue.open(BMO_NAME, [prompt]);
    const pick = await new Promise<string | null>((resolve) => {
      this.menu.open(items, { title, placement: 'dialogue' });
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
    this.dialogue.close();
    return pick;
  }

  /**
   * Options marked with A ("* "), then "Restaurar". Marks stay between tries. False when the
   * player pressed B or START (the pause).
   */
  private async pickMany(
    options: readonly PickOption[],
    selected: Set<string>,
    title: string,
    prompt: string,
  ): Promise<boolean> {
    const RESTORE = '__restore';
    const items = (): ChoiceItem[] => [
      ...options.map((o) => ({
        id: o.id,
        label: `${selected.has(o.id) ? MEMORY_TEXT.marked : MEMORY_TEXT.unmarked}${o.label}`,
      })),
      { id: RESTORE, label: MEMORY_TEXT.restoreLabel },
    ];
    this.dialogue.open(BMO_NAME, [`${prompt} ${MEMORY_TEXT.toggleHint}`]);
    const result = await new Promise<boolean>((resolve) => {
      this.menu.open(items(), { title, placement: 'dialogue' });
      const handler: Handler = (button) => {
        const r = this.menu.press(button);
        if (r.type === 'select') {
          if (r.item.id === RESTORE) {
            this.menu.close();
            this.pop(handler);
            resolve(true);
            return;
          }
          if (selected.has(r.item.id)) selected.delete(r.item.id);
          else selected.add(r.item.id);
          this.audio.playEffect(SFX.page.key, 0.3);
          this.menu.setItems(items());
        } else if (r.type === 'cancel') {
          this.menu.close();
          this.pop(handler);
          resolve(false);
        }
      };
      this.modal.push(handler);
    });
    this.dialogue.close();
    return result;
  }

  /** Repeat the notes with the arrows. A wrong note starts over, gently; never a failure. */
  private playSequence(
    steps: readonly Arrow[],
    card: MemoryCardView,
    prompt: string,
    wrong: readonly string[],
  ): Promise<'done' | 'left'> {
    let index = 0;
    card.showArrows(steps, index);
    this.dialogue.open(BMO_NAME, [prompt]);
    return new Promise((resolve) => {
      const handler: Handler = (button) => {
        if (button === 'b' || button === 'start') {
          this.dialogue.close();
          void this.askLeave().then((leave) => {
            if (leave) {
              this.pop(handler);
              resolve('left');
            } else {
              this.dialogue.open(BMO_NAME, [prompt]);
            }
          });
          return;
        }
        if (!ARROW_BUTTONS.includes(button)) return;
        const r = stepSequence(steps, index, button as Arrow);
        index = r.index;
        card.showArrows(steps, index);
        if (r.result === 'next') {
          this.audio.playEffect(SFX.window.key, 0.25);
        } else if (r.result === 'wrong') {
          this.audio.playEffect(SFX.hurt.key, 0.3);
          this.dialogue.close();
          void this.say(BMO_NAME, wrong).then(() => this.dialogue.open(BMO_NAME, [prompt]));
        } else {
          this.pop(handler);
          this.dialogue.close();
          card.clearArrows();
          resolve('done');
        }
      };
      this.modal.push(handler);
    });
  }

  /** B or START during a challenge: continue, or leave the chamber (confirmed). */
  private async askLeave(): Promise<boolean> {
    const pick = await this.choose(
      [
        { id: 'resume', label: LICH_TEXT.pause.resume },
        { id: 'leave', label: LICH_TEXT.pause.leave },
      ],
      LICH_TEXT.pause.title,
    );
    if (pick !== 'leave') return false;
    const sure = await this.choose(
      [
        { id: 'no', label: LICH_TEXT.pause.no },
        { id: 'yes', label: LICH_TEXT.pause.yes },
      ],
      LICH_TEXT.pause.leaveConfirm,
    );
    return sure === 'yes';
  }

  // --- Phase III: the network ------------------------------------------------------------

  /**
   * BMO finds that the Projeto Cartografia is a network (the reveal), the sword stops working,
   * and Luís wakes the glowing nodes on the floor while the Lich keeps attacking. Falling keeps
   * the nodes already awake. Nothing is saved but the checkpoint after it.
   */
  private async networkRestoration(): Promise<'done' | 'left'> {
    const reduced = this.settings.data.reducedMotion;
    this.card?.destroy();
    this.card = null;
    const restored = this.restoredMemories;
    const fight = this.fight;
    if (fight) fight.lich.hp = Math.min(fight.lich.hp, fight.phaseEndHp);
    this.networkView = new ArenaNetworkView(this, reduced);
    this.playMusic('network');
    await this.revealNetwork(restored, reduced);
    const net = createNetwork(this.store.data, restored);
    await this.say(LICH_NAME, NETWORK_TEXT.lichImmune);
    // Lines Luís drew himself are on the floor: the Lich denies them, BMO recognizes them.
    if (hasAuthoredLinks(net)) {
      await this.say(LICH_NAME, NETWORK_TEXT.lichHypotheses);
      await this.say(BMO_NAME, NETWORK_TEXT.bmoHypotheses);
      await this.say(LICH_NAME, NETWORK_TEXT.lichInventions);
      await this.say(BMO_NAME, NETWORK_TEXT.bmoNotInexistent);
      // Luís may answer him, or not: nothing depends on it (B is the same as the last one).
      const answers = NETWORK_TEXT.luisAnswers;
      const pick = await this.choose(
        answers.map((a) => ({ id: a.id, label: a.label })),
        NETWORK_TEXT.luisTitle,
      );
      const answer = answers.find((a) => a.id === pick) ?? answers[answers.length - 1];
      if (answer) await this.say(BMO_NAME, answer.reply);
      await this.say(BMO_NAME, NETWORK_TEXT.bmoRemember);
    }
    await this.say(BMO_NAME, NETWORK_TEXT.bmoPlan);
    this.network = net;
    const lichHp = this.fight?.lich.hp ?? 0;
    for (;;) {
      const f = createFight(calmTuning(this.tuning(), warmth(net)), lichHp);
      // No end by health in this phase: it ends when the network is awake.
      f.phaseEndHp = -1;
      this.fight = f;
      this.mode = 'network';
      this.view?.showHint(NETWORK_TEXT.controls, 5000);
      this.fighting = true;
      const over = await this.until<'complete' | 'defeat' | 'phase_end'>(() =>
        isComplete(net) ? 'complete' : (this.fight?.over ?? null),
      );
      this.fighting = false;
      if (over === 'left') return 'left';
      if (over === 'complete' || over === 'phase_end') break;
      if ((await this.afterDefeat()) === 'left') return 'left';
    }
    this.mode = 'sword';
    this.stopMusic(1500);
    this.audio.playEffect(SFX.mystery.key, 0.6);
    await this.wait(600);
    await this.say(BMO_NAME, NETWORK_TEXT.allAwake);
    const f = this.fight;
    // His influence fades: the health bar drops (the last strike is Phase IV).
    if (f) f.lich.hp = Math.min(f.lich.hp, Math.ceil(f.phaseEndHp * 0.4));
    if (!reduced) this.cameras.main.shake(300, 0.004);
    await this.say(LICH_NAME, NETWORK_TEXT.lichWeak);
    await this.say(BMO_NAME, NETWORK_TEXT.bmoAfter);
    return 'done';
  }

  /** The Projeto Cartografia, as saved, becomes the Rede de Afetos (brief §14). */
  private async revealNetwork(restored: readonly string[], reduced: boolean): Promise<void> {
    const d = this.store.data;
    const nodes = discoveredNodes(d);
    const index = new Map(nodes.map((n, i) => [n.id, i]));
    // The discovered connections and Luís's own (Hipóteses Cartográficas), his in his colour.
    const edges = edgesOf(d).filter((e) => index.has(e.a) && index.has(e.b));
    const links = edges.map((e): [number, number] => [index.get(e.a) ?? 0, index.get(e.b) ?? 0]);
    const authored = new Set(edges.flatMap((e, i) => (e.authored ? [i] : [])));
    const chain = discoveryChain(d, restored);
    if (nodes.length < 2) {
      await this.say(BMO_NAME, discoveryLines(chain));
      await this.say(BMO_NAME, NETWORK_TEXT.reveal);
      return;
    }
    const view = new NetworkRevealView(
      this,
      reduced,
      nodes.map((n) => ({ id: n.id, category: n.category, at: n.at })),
      links,
      NETWORK_TEXT.oldTitle,
      authored,
    );
    this.reveal = view;
    this.audio.playEffect(SFX.page.key, 0.5);
    await view.open();
    view.highlight(chain);
    await this.say(BMO_NAME, discoveryLines(chain));
    await view.connect((i) => {
      if (i % 4 === 1) this.audio.playEffect(SFX.page.key, 0.25);
    });
    await view.dissolve();
    this.audio.playEffect(SFX.restore.key, 0.6);
    await view.rename(NETWORK_TEXT.newTitle);
    await this.say(BMO_NAME, NETWORK_TEXT.reveal);
    await view.close();
    this.reveal = null;
  }

  /** A in Phase III: wake the node within reach (or a nudge towards one). */
  private wakeNearby(net: NetworkState): void {
    const fight = this.fight;
    if (!fight) return;
    const near = nodeNear(net, fight.player);
    if (!near) {
      if (fight.timeMs - this.nudgeShownAt > 3000) {
        this.nudgeShownAt = fight.timeMs;
        this.view?.showHint(NETWORK_TEXT.nudge, 1600);
      }
      return;
    }
    const r = wakeNode(net, near.id);
    if (r.kind === 'none') return;
    this.networkView?.burst(r.node);
    if (r.kind === 'repaired') {
      this.audio.playEffect(SFX.restore.key, 0.45);
      this.view?.showHint(NETWORK_TEXT.repaired(r.node.title), 2000);
    } else {
      this.audio.playEffect(SFX.restore.key, 0.55);
      if (r.links.length > 0) this.audio.playEffect(SFX.flame.key, 0.25);
      const link = r.links[0];
      const other =
        link && net.nodes.find((n) => n.id === (link.a === r.node.id ? link.b : link.a));
      this.view?.showHint(
        link && other
          ? NETWORK_TEXT.linked(r.node.title, other.title, link.label)
          : NETWORK_TEXT.awake(r.node.title),
        2400,
      );
    }
    fight.tuning = calmTuning(this.tuning(), warmth(net));
  }

  // --- Phase IV: the last strike -----------------------------------------------------------

  /**
   * Babi breaks the barrier and comes back; the three of them answer the Lich; Babi reads the
   * runes of his last command and shows where to stand; then she holds his protection down,
   * BMO lights the network, and Luís strikes. Falling retries the command only.
   */
  private async finalStrike(): Promise<'done' | 'left'> {
    const reduced = this.settings.data.reducedMotion;
    this.card?.destroy();
    this.card = null;
    // Resuming here: the network is already awake.
    if (!this.network) {
      const net = createNetwork(this.store.data, this.restoredMemories);
      net.nodes.forEach((n) => (n.state = 'awake'));
      this.network = net;
    }
    this.networkView ??= new ArenaNetworkView(this, reduced);
    const fight = this.fight;
    const lichHp = Math.max(1, Math.ceil((fight?.phaseEndHp ?? 15) * 0.4));
    if (fight) fight.lich.hp = Math.min(fight.lich.hp, lichHp);
    this.mode = 'final';
    this.finalStage = null;
    const finale = new FinaleView(this, reduced);
    this.finaleView = finale;

    // Babi comes back through the barrier.
    await this.say(BABI_FAR, FINALE_TEXT.barrierBreaks);
    this.audio.playEffect(SFX.rumble.key, 0.7);
    if (!reduced) this.cameras.main.shake(350, 0.005);
    await finale.openPortal();
    this.audio.playEffect(SFX.restore.key, 0.5);
    this.spawnBabi();
    await this.walkBabi(FINALE.babiSpot);
    this.babi?.stopAndFace('up');
    await this.say(BABI_TITLE, FINALE_TEXT.babiReturns);
    await this.say(BMO_NAME, FINALE_TEXT.bmoWelcome);
    void finale.closePortal();
    await this.say(LICH_NAME, FINALE_TEXT.lichEnd);
    await this.say(BABI_TITLE, FINALE_TEXT.babiEnd);
    await this.say(BMO_NAME, FINALE_TEXT.bmoEnd);
    await this.say(BABI_TITLE, FINALE_TEXT.babiRunes);

    // His last command, with Babi showing the safe circles.
    this.playMusic('battle');
    for (;;) {
      const f = createFight(finaleTuning(this.tuning()), lichHp);
      f.phaseEndHp = -1;
      f.lich.patternIndex = finalCommandIndex();
      f.lich.timerMs = FINALE.commandDelayMs;
      this.fight = f;
      this.finalStage = 'command';
      this.fighting = true;
      const over = await this.until<'held' | 'defeat' | 'phase_end'>(() =>
        this.finalStage === 'held' ? 'held' : (this.fight?.over ?? null),
      );
      this.fighting = false;
      finale.clearSafe();
      if (over === 'left') return 'left';
      if (over !== 'defeat') break;
      this.finalStage = null;
      if ((await this.afterDefeat()) === 'left') return 'left';
    }

    // Babi takes his protection down; BMO lights the network; Luís strikes.
    this.finalStage = 'strike';
    await this.say(BABI_TITLE, FINALE_TEXT.babiDisables);
    this.audio.playEffect(SFX.stamp.key, 0.6);
    await this.say(BMO_NAME, FINALE_TEXT.bmoLights);
    if (this.networkView) this.networkView.bright = true;
    this.audio.playEffect(SFX.restore.key, 0.7);
    this.view?.showHint(FINALE_TEXT.strikeHint);
    this.fighting = true;
    const struck = await this.until<'struck' | 'defeat' | 'phase_end'>(() =>
      this.finalStage === 'struck' ? 'struck' : (this.fight?.over ?? null),
    );
    this.fighting = false;
    if (struck === 'left') return 'left';
    this.view?.showHint('');
    await this.defeatCinematic(reduced);
    return 'done';
  }

  /** The strike lands; his flames flicker out; the books go home; he fades; quiet. */
  private async defeatCinematic(reduced: boolean): Promise<void> {
    const fight = this.fight;
    // The battle stops at the blow; the chord rings out alone.
    this.stopMusic(250);
    this.audio.playEffect(SFX.strike.key, 0.9);
    if (!reduced) {
      this.cameras.main.flash(250, 255, 255, 255);
      this.cameras.main.shake(400, 0.008);
    }
    this.view?.setUnstable(true);
    this.audio.playEffect(SFX.flame.key, 0.6);
    await this.wait(1200);
    if (fight) fight.lich.hp = 0;
    this.audio.playEffect(SFX.rumble.key, 0.5);
    const fade = reduced
      ? this.wait(800).then(() => this.view?.setLichAlpha(0))
      : new Promise<void>((resolve) => {
          this.tweens.addCounter({
            from: 1,
            to: 0,
            duration: 2200,
            onUpdate: (tw) => this.view?.setLichAlpha(tw.getValue() ?? 0),
            onComplete: () => resolve(),
          });
        });
    await Promise.all([fade, this.finaleView?.booksReturn() ?? Promise.resolve()]);
    this.view?.setUnstable(false);
    this.view?.setLichAlpha(0);
    // The arena goes quiet.
    await this.wait(1600);
    this.babi?.stopAndFace('up');
    await this.say(BABI_TITLE, FINALE_TEXT.babiAfter);
    await this.say(BMO_NAME, FINALE_TEXT.bmoAfter);
  }

  /** Babi, dressed as Luís last chose at her wardrobe, at the opening. */
  private spawnBabi(): void {
    if (this.babi) return;
    const style = this.store.data.babiStyle;
    const babi = new Character(this, 0, 0, 'babi', { outfit: style.outfit, facing: 'right' });
    (babi.body as Phaser.Physics.Arcade.Body).enable = false;
    babi.depthBase = 10;
    if (babi.isAccessoryVisible('crown') !== style.crown)
      babi.setAccessoryVisible('crown', style.crown);
    this.babi = babi;
    this.placeFeet(babi, FINALE.portal.x, FINALE.portal.y + 8);
  }

  private walkBabi(to: { x: number; y: number }): Promise<void> {
    const babi = this.babi;
    if (!babi) return Promise.resolve();
    const def = babi.definition;
    const from = { x: babi.x, y: babi.y - (def.footY - def.body.offsetY - def.body.height / 2) };
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    babi.walk(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
    return new Promise((resolve) => {
      this.tweens.addCounter({
        from: 0,
        to: 1,
        duration: Math.max(300, Math.hypot(dx, dy) * 18),
        onUpdate: (tw) => {
          const t = tw.getValue() ?? 1;
          this.placeFeet(babi, from.x + dx * t, from.y + dy * t);
        },
        onComplete: () => {
          babi.stopAndFace('up');
          resolve();
        },
      });
    });
  }

  /** Places a character by its feet (like Luís's sprite follows the simulated feet). */
  private placeFeet(c: Character, x: number, y: number): void {
    const def = c.definition;
    c.setPosition(
      Math.round(x),
      Math.round(y + def.footY - def.body.offsetY - def.body.height / 2),
    );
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
        const net = this.network;
        const t =
          this.mode === 'network' && net ? calmTuning(this.tuning(), warmth(net)) : this.tuning();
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
    if (this.mode === 'final') {
      if (e === 'telegraph' && this.finalStage === 'command') {
        this.view?.showHint(FINALE_TEXT.babiPoint, 3500);
      } else if (e === 'window' && this.finalStage === 'command') {
        this.finalStage = 'held';
      } else if (e === 'hit' && this.finalStage === 'strike') {
        this.finalStage = 'struck';
      }
      if (e === 'hurt' && !reduced) this.cameras.main.shake(120, 0.004);
      return;
    }
    if (e === 'deflect') this.view?.showHint(LICH_TEXT.deflected, 1600);
    else if (e === 'window' && this.mode === 'sword')
      this.view?.showHint(LICH_TEXT.vulnerable, 1200);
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
