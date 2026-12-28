import Phaser from 'phaser';
import { preloadPortraits } from '../portraits/assets';
import { createCharacterAnimations, preloadCharacters } from '../characters/assets';
import type { CharacterId } from '../characters/types';
import { getBridge } from '../core/createGame';
import type { MinigameLaunch, MinigameResult } from '../core/minigame';
import { Character } from '../entities/Character';
import {
  IMPOSTOR_INTRO,
  IMPOSTOR_TEXT,
  LUIS_LINES,
  LinePicker,
  PLAYER_NAMES,
  SEAT_LABELS,
} from '../impostor/dialogues';
import { completeDiscovery } from '../discoveries/model';
import { ImpostorMatch } from '../impostor/engine';
import { PLAYER_CHARACTERS, chooseGuests } from '../impostor/guests';
import { IMPOSTOR_SCENE, type ImpostorInput, type ImpostorOutcome } from '../impostor/launch';
import { IMPOSTOR_REWARDS, commitMatch } from '../impostor/quest';
import { Rng, randomSeed } from '../impostor/rng';
import {
  DEFAULT_GUESTS,
  seatPlayers,
  type Guests,
  type Clue,
  type MatchSummary,
  type NpcId,
  type PlayerId,
  type RoundSummary,
  must,
} from '../impostor/types';
import { availableWords } from '../impostor/wordBank';
import { PALETTE, UI_FONT } from '../overworld/config';
import {
  ChoiceMenu,
  DialogueBox,
  UI_DEPTH,
  bitmapText,
  drawPanel,
  type ChoiceItem,
} from '../overworld/ui';
import type { SaveStore } from '../state/save';
import { TEXT_SPEEDS } from '../state/settings';
import { getSave, getSettings } from './ExplorationScene';

type Button = 'up' | 'down' | 'left' | 'right' | 'a' | 'b' | 'start' | 'select';
type Handler = (button: Button) => void;

const W = 400;
/** Speakers of Lestat's entrance (impostor/launch.ts `LestatEntrance`). */
const ENTRANCE_NAMES: Readonly<Record<string, string>> = {
  lestat: PLAYER_NAMES.lestat,
  bmo: 'BMO',
  luis: PLAYER_NAMES.luis,
};
const BACK_DEPTH = 0;
const TOP_ROW_DEPTH = 10;
const TABLE_DEPTH = 20;
const FRONT_DEPTH = 30;
const PANEL_DEPTH = 40;
const FX_DEPTH = 60;
const CARD_DEPTH = 80;
const HUD_DEPTH = 90;

const PANEL_W = 104;
const PANEL_H = 41;

interface SeatSpot {
  x: number;
  y: number;
  facing: 'up' | 'down' | 'left' | 'right';
  depth: number;
  card: { x: number; y: number };
  panel: { x: number; y: number };
}

/**
 * The five chairs (feet, at 2x), in seat order (types.ts `seatPlayers`): Luís at the bottom,
 * a guest on the left, Babi top left, a guest top right, a guest on the right. Each has its
 * card on the table and its panel of clues.
 */
const SEAT_SPOTS: readonly SeatSpot[] = [
  {
    x: 200,
    y: 178,
    facing: 'up',
    depth: FRONT_DEPTH,
    card: { x: 200, y: 120 },
    panel: { x: 4, y: 116 },
  },
  {
    x: 128,
    y: 124,
    facing: 'right',
    depth: FRONT_DEPTH,
    card: { x: 160, y: 106 },
    panel: { x: 4, y: 68 },
  },
  {
    x: 176,
    y: 92,
    facing: 'down',
    depth: TOP_ROW_DEPTH,
    card: { x: 180, y: 94 },
    panel: { x: 4, y: 20 },
  },
  {
    x: 224,
    y: 92,
    facing: 'down',
    depth: TOP_ROW_DEPTH,
    card: { x: 220, y: 94 },
    panel: { x: W - 4 - PANEL_W, y: 20 },
  },
  {
    x: 272,
    y: 124,
    facing: 'left',
    depth: FRONT_DEPTH,
    card: { x: 240, y: 106 },
    panel: { x: W - 4 - PANEL_W, y: 68 },
  },
];

const TABLE = { x: 146, y: 82, w: 108, h: 46 };
const COLORS = {
  night: 0x1d1b2c,
  wall: 0x2a2640,
  floor: 0x3a2f3a,
  wood: 0x8a5a3c,
  woodDark: 0x5e3b28,
  woodLight: 0xa8714a,
  cardBack: PALETTE.accent,
  bulb: 0xffd98a,
  dim: 0x000000,
} as const;

interface SeatView {
  character: Character;
  panel: Phaser.GameObjects.Graphics;
  label: Phaser.GameObjects.BitmapText;
  votes: Phaser.GameObjects.BitmapText;
  clues: Phaser.GameObjects.BitmapText[];
  card: Phaser.GameObjects.Container;
}

/**
 * O Impostor do UBA (docs/impostor.md): the card game at the UBA's table, as a minigame over
 * the paused tavern. The rules are in impostor/engine.ts (pure, tested); this scene only draws
 * the table and asks Luís. D-pad, A and B only; START quits (nothing of an unfinished match is
 * saved). Every finished match is committed once, at its end (impostor/quest.ts).
 */
export class ImpostorScene extends Phaser.Scene {
  private launchData!: MinigameLaunch<ImpostorInput>;
  private input0!: ImpostorInput;
  private store!: SaveStore;
  private dialogue!: DialogueBox;
  private menu!: ChoiceMenu;
  private modal: Handler[] = [];
  private finished = false;
  private quitOpen = false;
  private seats = new Map<PlayerId, SeatView>();
  /** This match's table, in seat order (the guests change every match). */
  private players: readonly PlayerId[] = [];
  private guestRng!: Rng;
  private guests: Guests = DEFAULT_GUESTS;
  private hud!: {
    round: Phaser.GameObjects.BitmapText;
    card: Phaser.GameObjects.BitmapText;
    score: Phaser.GameObjects.BitmapText;
  };
  private pointer!: Phaser.GameObjects.BitmapText;
  private selection!: Phaser.GameObjects.Graphics;
  private dimmer!: Phaser.GameObjects.Rectangle;
  private transient: Phaser.GameObjects.GameObject[] = [];
  private outcome: ImpostorOutcome = { matches: [], rewarded: false };

  constructor() {
    super(IMPOSTOR_SCENE);
  }

  init(data: MinigameLaunch<ImpostorInput>): void {
    this.launchData = data;
    this.finished = false;
    this.quitOpen = false;
    this.modal = [];
    this.seats = new Map();
    this.players = [];
    this.transient = [];
    this.outcome = { matches: [], rewarded: false };
  }

  preload(): void {
    if (!this.cache.bitmapFont.exists(UI_FONT.key))
      this.load.bitmapFont(UI_FONT.key, UI_FONT.png, UI_FONT.xml);
    // Every possible guest: the table changes between matches without leaving the scene.
    preloadCharacters(this, this.characterIds());
    preloadPortraits(this);
  }

  create(): void {
    this.input0 = this.launchData?.input ?? {
      outfit: 'finn',
      vampire: false,
      firstTime: false,
      postgame: false,
    };
    this.store = getSave(this);
    const settings = getSettings(this);
    createCharacterAnimations(this, this.characterIds());
    this.drawRoom();
    this.pointer = bitmapText(this, 0, 0, '▼')
      .setTint(PALETTE.accent)
      .setDepth(FX_DEPTH + 2);
    this.pointer.setOrigin(0.5, 1).setVisible(false);
    this.tweens.add({ targets: this.pointer, y: '+=2', yoyo: true, repeat: -1, duration: 300 });
    this.selection = this.add.graphics().setDepth(FX_DEPTH + 1);
    const seed = this.input0.seed ?? randomSeed();
    this.guestRng = new Rng(seed ^ 0x2545f491);
    this.guests = this.nextGuests();
    this.createSeats(seatPlayers(this.guests));
    this.createHud();
    this.dialogue = new DialogueBox(this);
    this.dialogue.luisOutfit = () => this.input0.outfit ?? null;
    this.dialogue.charsPerSecond = TEXT_SPEEDS[settings.data.textSpeed];
    this.menu = new ChoiceMenu(this, UI_DEPTH + 2);
    this.quitChoice = new ChoiceMenu(this, UI_DEPTH + 10);

    const unsubscribe = getBridge(this).input.subscribe((button, action) => {
      if (action === 'press') this.onPress(button as Button);
    });
    const cleanup = () => {
      unsubscribe();
      this.seats.forEach((s) => s.character.destroy());
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    this.events.once(Phaser.Scenes.Events.DESTROY, cleanup);
    this.cameras.main.fadeIn(200, 0, 0, 0);
    void this.run().catch((err: unknown) => {
      console.error('[impostor] failed', err);
      this.end({ status: 'error', error: String(err), value: this.outcome });
    });
  }

  update(_time: number, delta: number): void {
    this.dialogue?.update(delta);
  }

  private characterIds(): CharacterId[] {
    return Object.values(PLAYER_CHARACTERS);
  }

  /** The next match's three guests: forced in dev, otherwise a fresh mix. */
  private nextGuests(): Guests {
    return this.input0.guests ?? chooseGuests(this.guestRng, { vampire: this.input0.vampire });
  }

  private spot(p: PlayerId): SeatSpot {
    return must(SEAT_SPOTS[this.players.indexOf(p)], `seat of ${p}`);
  }

  // --- drawing ---------------------------------------------------------------------------------

  /** The UBA at night, close up: a wall with string lights, the floor and the plastic table. */
  private drawRoom(): void {
    const g = this.add.graphics().setDepth(BACK_DEPTH);
    g.fillStyle(COLORS.night, 1).fillRect(0, 0, W, 240);
    g.fillStyle(COLORS.wall, 1).fillRect(0, 16, W, 50);
    g.fillStyle(COLORS.floor, 1).fillRect(0, 66, W, 174);
    for (let x = 0; x < W; x += 20) g.fillStyle(0x433644, 1).fillRect(x, 66, 1, 174);
    // String lights.
    for (let x = 8; x < W; x += 24) {
      const y = 22 + Math.round(4 * Math.sin(x / 30));
      g.fillStyle(0x4a4458, 1).fillRect(x, y - 1, 24, 1);
      const bulb = this.add.circle(x + 12, y + 2, 2, COLORS.bulb).setDepth(BACK_DEPTH + 1);
      this.tweens.add({
        targets: bulb,
        alpha: 0.5,
        yoyo: true,
        repeat: -1,
        duration: 900 + ((x * 37) % 700),
      });
    }
    const t = this.add.graphics().setDepth(TABLE_DEPTH);
    const { x, y, w, h } = TABLE;
    t.fillStyle(COLORS.woodDark, 1).fillRect(x, y + 4, w, h);
    t.fillStyle(COLORS.wood, 1).fillRect(x, y, w, h - 2);
    t.fillStyle(COLORS.woodLight, 1).fillRect(x + 2, y + 2, w - 4, 2);
    // Drinks on the table (it is still a tavern).
    t.fillStyle(0xf2c14e, 1)
      .fillRect(x + 8, y + 6, 4, 6)
      .fillRect(x + w - 12, y + 6, 4, 6);
    t.fillStyle(0xffffff, 1)
      .fillRect(x + 8, y + 5, 4, 1)
      .fillRect(x + w - 12, y + 5, 4, 1);

    this.dimmer = this.add
      .rectangle(0, 0, W, 240, COLORS.dim, 0.55)
      .setOrigin(0, 0)
      .setDepth(CARD_DEPTH - 1)
      .setVisible(false);
  }

  /** Seats this match's players (replacing the last match's guests). */
  private createSeats(players: readonly PlayerId[]): void {
    for (const view of this.seats.values()) {
      view.character.destroy();
      view.panel.destroy();
      view.label.destroy();
      view.votes.destroy();
      view.clues.forEach((c) => c.destroy());
      view.card.destroy();
    }
    this.seats.clear();
    this.players = players;
    for (const p of players) {
      const s = this.spot(p);
      const outfit =
        p === 'luis' ? this.input0.outfit : p === 'babi' ? this.input0.babiOutfit : undefined;
      const character = new Character(this, s.x, s.y, PLAYER_CHARACTERS[p], {
        outfit,
        facing: s.facing,
      });
      character.setScale(2).setDepth(s.depth);
      (character.body as Phaser.Physics.Arcade.Body).enable = false;
      const panel = this.add.graphics().setDepth(PANEL_DEPTH);
      const label = bitmapText(this, s.panel.x + 6, s.panel.y + 4, SEAT_LABELS[p])
        .setDepth(PANEL_DEPTH + 1)
        .setTint(PALETTE.accent);
      const votes = bitmapText(this, s.panel.x + PANEL_W - 6, s.panel.y + 4, '')
        .setOrigin(1, 0)
        .setDepth(PANEL_DEPTH + 1)
        .setTint(PALETTE.muted);
      const clues = [0, 1].map((i) =>
        bitmapText(this, s.panel.x + 6, s.panel.y + 4 + (i + 1) * UI_FONT.lineHeight, '')
          .setDepth(PANEL_DEPTH + 1)
          .setMaxWidth(PANEL_W - 10),
      );
      const card = this.makeCard(s.card.x, s.card.y);
      this.seats.set(p, { character, panel, label, votes, clues, card });
      this.drawSeatPanel(p, false);
    }
  }

  private seat(p: PlayerId): SeatView {
    return must(this.seats.get(p), `seat ${p}`);
  }

  private drawSeatPanel(p: PlayerId, active: boolean): void {
    const view = this.seat(p);
    const { x, y } = this.spot(p).panel;
    view.panel.clear();
    if (active)
      view.panel.fillStyle(PALETTE.accent, 1).fillRect(x - 1, y - 1, PANEL_W + 2, PANEL_H + 2);
    drawPanel(view.panel, x, y, PANEL_W, PANEL_H);
  }

  /** A small face-down card. */
  private makeCard(x: number, y: number): Phaser.GameObjects.Container {
    const g = this.add.graphics();
    g.fillStyle(PALETTE.paper, 1).fillRect(-5, -7, 10, 14);
    g.fillStyle(COLORS.cardBack, 1).fillRect(-4, -6, 8, 12);
    g.fillStyle(PALETTE.paper, 1).fillRect(-1, -2, 2, 4);
    return this.add
      .container(x, y, [g])
      .setDepth(TABLE_DEPTH + 1)
      .setVisible(false);
  }

  private createHud(): void {
    const g = this.add.graphics().setDepth(HUD_DEPTH);
    g.fillStyle(PALETTE.ink, 1).fillRect(0, 0, W, 16);
    g.fillStyle(PALETTE.accent, 1).fillRect(0, 16, W, 1);
    this.hud = {
      round: bitmapText(this, 6, 2, '')
        .setTint(PALETTE.paper)
        .setDepth(HUD_DEPTH + 1),
      card: bitmapText(this, W / 2, 2, '')
        .setOrigin(0.5, 0)
        .setTint(0xf2c14e)
        .setDepth(HUD_DEPTH + 1),
      score: bitmapText(this, W - 6, 2, '')
        .setOrigin(1, 0)
        .setTint(PALETTE.paper)
        .setDepth(HUD_DEPTH + 1),
    };
    this.hud.round.setText(IMPOSTOR_TEXT.title);
  }

  private headOf(p: PlayerId): { x: number; y: number } {
    const s = this.spot(p);
    return { x: s.x, y: s.y - 46 };
  }

  private pointAt(p: PlayerId | null): void {
    for (const id of this.players) this.drawSeatPanel(id, id === p);
    if (!p) {
      this.pointer.setVisible(false);
      return;
    }
    const head = this.headOf(p);
    this.pointer.setPosition(head.x, head.y - 2).setVisible(true);
  }

  private clearRound(): void {
    for (const [p, view] of this.seats) {
      view.clues.forEach((c) => c.setText(''));
      view.votes.setText('');
      // A fresh face-down card (the last round's impostor card was turned face up).
      view.card.destroy();
      const spot = this.spot(p);
      view.card = this.makeCard(spot.card.x, spot.card.y);
      view.character.setAlpha(1);
    }
    this.pointAt(null);
    this.selection.clear();
    this.clearTransient();
  }

  private clearTransient(): void {
    this.transient.forEach((o) => o.destroy());
    this.transient = [];
  }

  /** A speech bubble over someone's head, for a moment. */
  private bubble(p: PlayerId, text: string, accent = false): Phaser.GameObjects.Container {
    const head = this.headOf(p);
    const t = bitmapText(this, 0, 0, text).setTint(accent ? PALETTE.accent : PALETTE.ink);
    const w = Math.max(24, Math.ceil(t.width) + 10);
    const h = 16;
    const x = Phaser.Math.Clamp(head.x - w / 2, 2, W - w - 2);
    const y = Math.max(18, head.y - h - 8);
    const g = this.add.graphics();
    drawPanel(g, 0, 0, w, h);
    g.fillStyle(PALETTE.ink, 1).fillRect(head.x - x - 2, h - 1, 4, 3);
    g.fillStyle(PALETTE.paper, 1).fillRect(head.x - x - 1, h - 2, 2, 2);
    t.setPosition(5, 3);
    const c = this.add
      .container(x, y, [g, t])
      .setDepth(FX_DEPTH + 3)
      .setScale(0.6);
    this.tweens.add({ targets: c, scale: 1, duration: 120, ease: 'Back.Out' });
    this.transient.push(c);
    return c;
  }

  private setHud(match: ImpostorMatch): void {
    const r = match.rounds.length;
    this.hud.round.setText(IMPOSTOR_TEXT.round(Math.max(1, r), match.totalRounds));
    this.hud.score.setText(IMPOSTOR_TEXT.score(match.luisWins));
    if (r === 0) {
      this.hud.card.setText('');
      return;
    }
    const card = match.card('luis');
    this.hud.card.setText(
      card.role === 'impostor'
        ? IMPOSTOR_TEXT.card.shortImpostor
        : IMPOSTOR_TEXT.card.shortInvestigator(match.word.word),
    );
  }

  // --- input -----------------------------------------------------------------------------------

  private onPress(button: Button): void {
    if (this.finished) return;
    if (button === 'start' && !this.quitOpen) {
      void this.quitMenu();
      return;
    }
    this.modal[this.modal.length - 1]?.(button);
  }

  private pop(handler: Handler): void {
    this.modal = this.modal.filter((h) => h !== handler);
  }

  private say(title: string, pages: string | readonly string[]): Promise<void> {
    return new Promise((resolve) => {
      this.dialogue.open(title, typeof pages === 'string' ? [pages] : [...pages]);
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
    options: { cancellable?: boolean; placement?: 'center' | 'dialogue' } = {},
  ): Promise<string | null> {
    return new Promise((resolve) => {
      this.menu.open(items, { title, placement: options.placement ?? 'center' });
      const handler: Handler = (button) => {
        const r = this.menu.press(button);
        if (r.type === 'cancel' && !options.cancellable) return;
        if (r.type === 'select' || r.type === 'cancel') {
          this.menu.close();
          this.pop(handler);
          resolve(r.type === 'select' ? r.item.id : null);
        }
      };
      this.modal.push(handler);
    });
  }

  /** Waits for A (or B). */
  private waitForA(): Promise<void> {
    return new Promise((resolve) => {
      const handler: Handler = (b) => {
        if (b !== 'a' && b !== 'b') return;
        this.pop(handler);
        resolve();
      };
      this.modal.push(handler);
    });
  }

  /** Waits `ms`, or less if A is pressed. */
  private beat(ms: number): Promise<void> {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        timer.remove();
        this.pop(handler);
        resolve();
      };
      const handler: Handler = (b) => {
        if (b === 'a') finish();
      };
      const timer = this.time.delayedCall(ms, finish);
      this.modal.push(handler);
    });
  }

  private wait(ms: number): Promise<void> {
    return new Promise((r) => this.time.delayedCall(ms, r));
  }

  private tween(config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
    return new Promise((resolve) => this.tweens.add({ ...config, onComplete: () => resolve() }));
  }

  /** START: leave the table. An unfinished match is not saved (finished ones already are). */
  private async quitMenu(): Promise<void> {
    this.quitOpen = true;
    this.time.paused = true;
    this.tweens.pauseAll();
    const quitMenu = this.quitChoice;
    const pick = await new Promise<string | null>((resolve) => {
      quitMenu.open(
        [
          { id: 'stay', label: IMPOSTOR_TEXT.quit.stay },
          { id: 'leave', label: `${IMPOSTOR_TEXT.quit.leave} (${IMPOSTOR_TEXT.quit.hint})` },
        ],
        { title: IMPOSTOR_TEXT.quit.title, placement: 'center' },
      );
      const handler: Handler = (button) => {
        const r = quitMenu.press(button);
        if (r.type === 'select') resolve(r.item.id);
        else if (r.type === 'cancel') resolve('stay');
      };
      this.modal.push(handler);
      this.quitHandler = handler;
    });
    if (this.quitHandler) this.pop(this.quitHandler);
    this.quitHandler = null;
    quitMenu.close();
    this.time.paused = false;
    this.tweens.resumeAll();
    this.quitOpen = false;
    if (pick === 'leave') this.end({ status: 'cancelled', value: this.outcome });
  }

  private quitHandler: Handler | null = null;
  private quitChoice!: ChoiceMenu;

  // --- flow ------------------------------------------------------------------------------------

  private async run(): Promise<void> {
    const babi = PLAYER_NAMES.babi;
    if (this.input0.firstTime) {
      await this.say(babi, IMPOSTOR_INTRO.invite);
      await this.say(PLAYER_NAMES.luis, IMPOSTOR_INTRO.luisAsks);
      await this.say(babi, IMPOSTOR_INTRO.explains);
    } else {
      await this.say(babi, IMPOSTOR_INTRO.again);
    }
    for (;;) {
      const pick = await this.choose(
        [
          { id: 'play', label: IMPOSTOR_INTRO.options.play },
          { id: 'rules', label: IMPOSTOR_INTRO.options.rules },
          { id: 'later', label: IMPOSTOR_INTRO.options.later },
        ],
        IMPOSTOR_TEXT.title,
        { cancellable: true },
      );
      if (pick === 'rules') {
        await this.say(babi, IMPOSTOR_INTRO.rules);
        continue;
      }
      if (pick !== 'play') {
        await this.say(babi, IMPOSTOR_INTRO.later);
        this.end({ status: 'cancelled', value: this.outcome });
        return;
      }
      break;
    }

    let seed = this.input0.seed ?? randomSeed();
    for (;;) {
      const summary = await this.playMatch(seed);
      this.outcome.matches.push(summary);
      await this.commit(summary);
      const again = await this.choose(
        [
          { id: 'again', label: IMPOSTOR_TEXT.result.again },
          { id: 'leave', label: IMPOSTOR_TEXT.result.leave },
        ],
        IMPOSTOR_TEXT.title,
        { cancellable: true },
      );
      if (again !== 'again') break;
      seed = randomSeed();
      // A new match, a new mix of guests at the table.
      this.guests = this.nextGuests();
      this.createSeats(seatPlayers(this.guests));
    }
    this.end({ status: 'completed', value: this.outcome });
  }

  private async playMatch(seed: number): Promise<MatchSummary> {
    const match = new ImpostorMatch({
      seed,
      guests: this.guests,
      luisRole: this.input0.luisRole,
      wordIds: availableWords(this.input0.postgame).map((w) => w.id),
    });
    const lines = new LinePicker(new Rng(seed ^ 0x5bd1e995));
    for (let r = 0; r < match.totalRounds; r++) {
      this.clearRound();
      const round = match.startRound();
      this.setHud(match);
      this.hud.card.setText('');
      if (r === 0) {
        await this.say(
          IMPOSTOR_TEXT.title,
          IMPOSTOR_TEXT.table(this.guests.map((g) => PLAYER_NAMES[g])),
        );
      }
      await this.say(PLAYER_NAMES.babi, lines.pick('babi', 'roundStart'));
      if (r === 0) {
        // One guest has something to say too: Lestat never misses an entrance.
        const guest = this.guests.includes('lestat') ? 'lestat' : this.guestRng.pick(this.guests);
        const entrance = this.input0.lestatEntrance;
        if (guest === 'lestat' && entrance && !this.outcome.entranceSaid) {
          // He remembers something Luís did elsewhere (docs/discoveries.md), once a sitting.
          for (const l of entrance.lines) await this.say(ENTRANCE_NAMES[l.who] ?? l.who, l.text);
          this.outcome.entranceSaid = true;
        } else {
          await this.say(PLAYER_NAMES[guest], lines.pick(guest, 'roundStart'));
        }
      }
      await this.deal();
      match.showCards();
      await this.showPrivateCard(match);
      this.setHud(match);

      let suspected = false;
      let pass = 0;
      for (let turn = match.nextTurn(); turn; turn = match.nextTurn()) {
        if (turn.pass !== pass) {
          pass = turn.pass;
          await this.banner(IMPOSTOR_TEXT.pass(pass));
        }
        this.pointAt(turn.player);
        const clue =
          turn.player === 'luis'
            ? await this.luisClue(match)
            : await this.npcThinks(match, turn.player);
        match.say(turn.player, clue);
        this.writeClue(turn.player, turn.pass, clue.text);
        this.bubble(turn.player, clue.text);
        await this.beat(turn.player === 'luis' ? 700 : 1500);
        this.clearTransient();
        // Someone at the table starts to wonder about Luís (from what they heard, nothing else).
        if (!suspected && turn.player === 'luis' && turn.pass === 2) {
          suspected = await this.suspicionRemark(match, lines);
        }
      }
      this.pointAt(null);

      match.openVote();
      const target = await this.votePicker();
      match.vote('luis', target);
      await this.showVotes(match);
      const [most, next] = match.votes();
      const accused = match.tally();
      if (!accused) {
        await this.say(IMPOSTOR_TEXT.title, IMPOSTOR_TEXT.reveal.tie);
      } else {
        if (next && most && next.count === most.count)
          await this.say(IMPOSTOR_TEXT.title, IMPOSTOR_TEXT.reveal.tieBroken);
        await this.say(IMPOSTOR_TEXT.title, IMPOSTOR_TEXT.reveal.accused(PLAYER_NAMES[accused]));
        if (accused === 'luis')
          await this.say(
            PLAYER_NAMES.luis,
            LUIS_LINES.accused[r % LUIS_LINES.accused.length] ?? '',
          );
        else await this.say(PLAYER_NAMES[accused], lines.pick(accused, 'accused'));
      }
      await this.revealImpostor(round.impostor);

      if (match.impostorCaught) {
        await this.say(IMPOSTOR_TEXT.title, IMPOSTOR_TEXT.reveal.caught);
        let pickedId: string;
        if (round.impostor === 'luis') {
          const options = match.lastGuessOptions();
          pickedId =
            (await this.choose(
              options.map((w) => ({ id: w.id, label: w.word })),
              IMPOSTOR_TEXT.lastGuess.title,
            )) ?? must(options[0], 'option').id;
        } else {
          const guess = match.npcLastGuess();
          pickedId = guess.id;
          this.bubble(round.impostor, guess.word, true);
          await this.say(
            IMPOSTOR_TEXT.title,
            IMPOSTOR_TEXT.lastGuess.npc(PLAYER_NAMES[round.impostor], guess.word),
          );
          this.clearTransient();
        }
        const right = match.guess(pickedId);
        await this.say(IMPOSTOR_TEXT.title, [
          right ? IMPOSTOR_TEXT.lastGuess.right : IMPOSTOR_TEXT.lastGuess.wrong,
          IMPOSTOR_TEXT.reveal.word(match.word.word),
        ]);
      } else {
        await this.say(IMPOSTOR_TEXT.title, [
          IMPOSTOR_TEXT.reveal.escaped,
          IMPOSTOR_TEXT.reveal.word(match.word.word),
        ]);
      }

      const summary = match.endRound();
      this.setHud(match);
      this.seats.forEach((s) => s.character.setAlpha(1));
      await this.say(IMPOSTOR_TEXT.title, [
        summary.luisWon ? IMPOSTOR_TEXT.result.luisWon : IMPOSTOR_TEXT.result.luisLost,
        summary.winner === 'impostor'
          ? IMPOSTOR_TEXT.result.impostorWon
          : IMPOSTOR_TEXT.result.investigatorsWon,
      ]);
      await this.reactToRound(summary, lines);
    }
    this.clearRound();
    return match.summary();
  }

  /** Cards slide from the middle of the table to each seat. */
  private async deal(): Promise<void> {
    const cx = TABLE.x + TABLE.w / 2;
    const cy = TABLE.y + TABLE.h / 2;
    for (const p of this.players) {
      const card = this.seat(p).card;
      const { x, y } = this.spot(p).card;
      card.setPosition(cx, cy).setVisible(true).setScale(1);
      await this.tween({ targets: card, x, y, duration: 110 });
    }
  }

  /** Luís looks at his card: a big card flips in the middle; only he sees it. */
  private async showPrivateCard(match: ImpostorMatch): Promise<void> {
    const card = match.card('luis');
    const impostor = card.role === 'impostor';
    const lines = impostor
      ? [IMPOSTOR_TEXT.card.impostor, '', IMPOSTOR_TEXT.card.impostorHint]
      : [IMPOSTOR_TEXT.card.investigator, '', IMPOSTOR_TEXT.card.word(match.word.word)];
    await this.bigCard(lines, impostor ? PALETTE.accent : PALETTE.ink, IMPOSTOR_TEXT.card.hint);
  }

  /** A big card in the middle (dims the table), flipped face up; A puts it away. */
  private async bigCard(lines: string[], tint: number, footer: string): Promise<void> {
    const w = 180;
    const h = 96;
    const back = this.add.graphics();
    back.fillStyle(PALETTE.paper, 1).fillRect(-w / 2, -h / 2, w, h);
    back.fillStyle(COLORS.cardBack, 1).fillRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6);
    back.fillStyle(PALETTE.paper, 1).fillRect(-6, -10, 12, 20);
    const front = this.add.graphics().setVisible(false);
    drawPanel(front, -w / 2, -h / 2, w, h);
    const texts = lines.map((s, i) =>
      bitmapText(this, 0, -h / 2 + 12 + i * UI_FONT.lineHeight, s)
        .setOrigin(0.5, 0)
        .setTint(i === 0 ? tint : PALETTE.ink)
        .setVisible(false),
    );
    const foot = bitmapText(
      this,
      0,
      h / 2 - 28,
      `${footer}\n${IMPOSTOR_TEXT.continueHint}   ${IMPOSTOR_TEXT.quitHint}`,
    )
      .setCenterAlign()
      .setOrigin(0.5, 0)
      .setTint(PALETTE.muted)
      .setVisible(false);
    const card = this.add
      .container(W / 2, 100, [back, front, ...texts, foot])
      .setDepth(CARD_DEPTH)
      .setScale(0.2);
    this.dimmer.setVisible(true);
    await this.tween({ targets: card, scale: 1, duration: 200, ease: 'Back.Out' });
    await this.tween({ targets: card, scaleX: 0, duration: 140 });
    back.setVisible(false);
    front.setVisible(true);
    texts.forEach((t) => t.setVisible(true));
    foot.setVisible(true);
    await this.tween({ targets: card, scaleX: 1, duration: 140 });
    await this.waitForA();
    await this.tween({ targets: card, scale: 0, alpha: 0, duration: 160 });
    card.destroy();
    this.dimmer.setVisible(false);
  }

  private async banner(text: string): Promise<void> {
    const t = bitmapText(this, W / 2, 150, text)
      .setOrigin(0.5)
      .setTint(PALETTE.paper)
      .setDepth(FX_DEPTH + 4);
    const g = this.add.graphics().setDepth(FX_DEPTH + 3);
    g.fillStyle(PALETTE.ink, 0.85).fillRect(W / 2 - t.width / 2 - 8, 143, t.width + 16, 15);
    t.setAlpha(0);
    await this.tween({ targets: t, alpha: 1, duration: 150 });
    await this.beat(900);
    t.destroy();
    g.destroy();
  }

  private writeClue(p: PlayerId, pass: number, text: string): void {
    this.seat(p).clues[pass - 1]?.setText(`${pass}. ${text}`);
  }

  /** NPCs take a moment to think (no hurry: the 5" screen should be readable). */
  private async npcThinks(match: ImpostorMatch, npc: NpcId): Promise<Clue> {
    const dots = this.bubble(npc, '...');
    await this.wait(550);
    dots.destroy();
    return match.npcClue(npc);
  }

  private async luisClue(match: ImpostorMatch): Promise<Clue> {
    const options = match.luisOptions();
    const pick = await this.choose(
      options.map((c, i) => ({ id: String(i), label: c.text })),
      IMPOSTOR_TEXT.yourClue,
      { placement: 'center' },
    );
    return options[Number(pick ?? 0)] ?? must(options[0], 'clue option');
  }

  private async suspicionRemark(match: ImpostorMatch, lines: LinePicker): Promise<boolean> {
    // Whoever suspects Luís most, if Luís is really their top suspect.
    let best: { npc: NpcId; s: number } | null = null;
    for (const npc of match.npcs) {
      const table = match.suspicionOf(npc);
      const s = table.luis ?? 0;
      const top = Math.max(...Object.values(table).map((v) => v ?? 0));
      if (s >= top && s > 0.5 && (!best || s > best.s || npc === 'babi')) best = { npc, s };
    }
    if (!best) return false;
    await this.say(PLAYER_NAMES[best.npc], lines.pick(best.npc, 'suspectLuis'));
    return true;
  }

  /** The D-pad picks a player around the table (Luís cannot vote for himself); A, then confirm. */
  private async votePicker(): Promise<PlayerId> {
    // Left guest, Babi, top-right guest, right guest (seat order without Luís).
    const ring = this.players.filter((p) => p !== 'luis');
    let i = 1;
    await this.say(IMPOSTOR_TEXT.title, IMPOSTOR_TEXT.vote.title);
    const hint = bitmapText(this, W / 2, 196, IMPOSTOR_TEXT.vote.hint)
      .setOrigin(0.5, 0)
      .setTint(PALETTE.paper)
      .setDepth(FX_DEPTH + 4);
    const title = bitmapText(this, W / 2, 180, IMPOSTOR_TEXT.vote.title)
      .setOrigin(0.5, 0)
      .setTint(0xf2c14e)
      .setDepth(FX_DEPTH + 4);
    const draw = () => {
      const p = must(ring[i], 'seat');
      const s = this.spot(p);
      this.selection.clear();
      this.selection.lineStyle(2, PALETTE.accent, 1).strokeRect(s.x - 20, s.y - 50, 40, 54);
      this.pointAt(p);
    };
    const pulse = this.tweens.add({
      targets: this.selection,
      alpha: 0.4,
      yoyo: true,
      repeat: -1,
      duration: 350,
    });
    for (;;) {
      draw();
      const button = await new Promise<Button>((resolve) => {
        const handler: Handler = (b) => {
          if (b === 'left' || b === 'right' || b === 'up' || b === 'down' || b === 'a') {
            this.pop(handler);
            resolve(b);
          }
        };
        this.modal.push(handler);
      });
      if (button === 'left') i = (i + ring.length - 1) % ring.length;
      else if (button === 'right') i = (i + 1) % ring.length;
      else if (button === 'up') i = i === 0 ? 1 : i === 3 ? 2 : i;
      else if (button === 'down') i = i === 1 ? 0 : i === 2 ? 3 : i;
      else {
        const target = must(ring[i], 'seat');
        hint.setVisible(false);
        const sure = await this.choose(
          [
            { id: 'yes', label: IMPOSTOR_TEXT.vote.yes },
            { id: 'no', label: IMPOSTOR_TEXT.vote.no },
          ],
          IMPOSTOR_TEXT.vote.confirm(SEAT_LABELS[target]),
          { cancellable: true, placement: 'dialogue' },
        );
        hint.setVisible(true);
        if (sure === 'yes') {
          pulse.remove();
          this.selection.clear().setAlpha(1);
          hint.destroy();
          title.destroy();
          this.pointAt(null);
          return target;
        }
      }
    }
  }

  /** Everyone's vote, one by one, then the counts on the panels. */
  private async showVotes(match: ImpostorMatch): Promise<void> {
    await this.say(IMPOSTOR_TEXT.title, IMPOSTOR_TEXT.vote.counting);
    const counts = new Map<PlayerId, number>();
    for (const voter of match.round.order) {
      const target = match.round.votes[voter];
      if (!target) continue;
      counts.set(target, (counts.get(target) ?? 0) + 1);
      this.bubble(voter, `> ${SEAT_LABELS[target]}`, voter === 'luis');
      const n = counts.get(target) ?? 0;
      this.seat(target)
        .votes.setText(`${n} ${n === 1 ? 'voto' : 'votos'}`)
        .setTint(PALETTE.accent);
      await this.beat(650);
    }
    await this.beat(500);
    this.clearTransient();
  }

  /** Suspense, then the impostor's card flips: everyone else dims. */
  private async revealImpostor(impostor: PlayerId): Promise<void> {
    await this.say(IMPOSTOR_TEXT.title, IMPOSTOR_TEXT.reveal.drum);
    const card = this.seat(impostor).card;
    await this.tween({ targets: card, x: '+=1', yoyo: true, repeat: 5, duration: 50 });
    await this.tween({ targets: card, scaleX: 0, duration: 120 });
    const face = this.add.graphics();
    face.fillStyle(PALETTE.paper, 1).fillRect(-5, -7, 10, 14);
    const mark = bitmapText(this, 0, 0, '?').setOrigin(0.5).setTint(PALETTE.accent);
    card.add([face, mark]);
    await this.tween({ targets: card, scaleX: 2, scaleY: 2, duration: 160 });
    for (const [p, view] of this.seats) view.character.setAlpha(p === impostor ? 1 : 0.45);
    this.pointAt(impostor);
    await this.say(IMPOSTOR_TEXT.title, IMPOSTOR_TEXT.reveal.was(PLAYER_NAMES[impostor]));
    this.pointAt(null);
  }

  /** Babi always has something to say; a student who was the impostor too. */
  private async reactToRound(summary: RoundSummary, lines: LinePicker): Promise<void> {
    const babiKind =
      summary.luisWon && !summary.babiWon ? 'luisWins' : summary.babiWon ? 'win' : 'lose';
    await this.say(PLAYER_NAMES.babi, lines.pick('babi', babiKind));
    const impostor = summary.impostor;
    if (impostor === 'luis' || impostor === 'babi') return;
    const kind = summary.winner === 'impostor' ? 'win' : summary.luisWon ? 'luisWins' : 'lose';
    await this.say(PLAYER_NAMES[impostor], lines.pick(impostor, kind));
  }

  // --- the end -----------------------------------------------------------------------------------

  /** The match is saved here, once; the first win's rewards are shown. */
  private async commit(summary: MatchSummary): Promise<void> {
    let result = { firstMatch: false, rewarded: false };
    this.store.update(
      (d) => {
        result = commitMatch(d, summary);
        // Lestat's one-time entrance counts once a match it opened is really over.
        const entrance = this.input0.lestatEntrance;
        if (entrance?.once && this.outcome.entranceSaid) completeDiscovery(d, entrance.id);
      },
      { priority: 'important', reason: 'impostor_match' },
    );
    const total = summary.rounds.length;
    const lines = summary.rounds.map(
      (r, i) =>
        `${i + 1}. ${r.luisWon ? 'Venceu' : 'Perdeu'} (impostor: ${SEAT_LABELS[r.impostor]})`,
    );
    await this.say(IMPOSTOR_TEXT.title, [
      IMPOSTOR_TEXT.result.match(summary.luisWins, total),
      lines.join('\n'),
      summary.luisWonMatch ? IMPOSTOR_TEXT.result.matchWon : IMPOSTOR_TEXT.result.matchLost,
    ]);
    if (result.rewarded) {
      this.outcome.rewarded = true;
      const { item, achievement } = IMPOSTOR_REWARDS;
      await this.say(IMPOSTOR_TEXT.reward.item, [item.name, item.description]);
      await this.say(IMPOSTOR_TEXT.reward.achievement, [achievement.name, achievement.description]);
    }
  }

  private end(result: MinigameResult<ImpostorOutcome>): void {
    if (this.finished) return;
    this.finished = true;
    const finish = this.launchData?.finish;
    if (finish) finish(result);
    else this.scene.stop();
  }
}
