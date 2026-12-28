import Phaser from 'phaser';
import { preloadPortraits } from '../portraits/assets';
import type { RhythmEffects } from '../state/settings';
import { createCharacterAnimations, preloadCharacters } from '../characters/assets';
import { CHARACTERS } from '../characters/registry';
import type { CharacterId } from '../characters/types';
import { getBridge, getSession } from '../core/createGame';
import type { MinigameLaunch, MinigameResult } from '../core/minigame';
import type { GameBridge } from '../core/types';
import { Character } from '../entities/Character';
import { UI_FONT } from '../overworld/config';
import { ChoiceMenu, DialogueBox, UI_DEPTH, type ChoiceItem } from '../overworld/ui';
import {
  ART,
  COVER,
  createCover,
  createRhythmArt,
  drawLivingRoom,
  drawUbaCourtyard,
  releaseRhythmArt,
} from '../rhythm/art';
import {
  CALIBRATION_BEATS,
  CALIBRATION_BPM,
  CALIBRATION_WARMUP,
  OFFSET_STEP_MS,
  beatInterval,
  calibrate,
  clampOffset,
  formatOffset,
} from '../rhythm/calibration';
import { SongClock, type ClockContext } from '../rhythm/clock';
import { DIFFICULTY_LABELS, LANE_COLORS, RHYTHM_COLORS, RHYTHM_TEXT } from '../rhythm/content';
import { Dancer } from '../rhythm/dancers';
import { JUDGMENT_LABELS, classLabel } from '../rhythm/judge';
import {
  LANES_TOP,
  LANES_X,
  LANE_GAP,
  LANE_W,
  RECEPTOR_Y,
  laneX,
  noteY,
  visibleWindow,
} from '../rhythm/layout';
import { RHYTHM_SCENE, type RhythmInput, type RhythmOutcome } from '../rhythm/launch';
import {
  COUNTDOWN_MS,
  RESUME_LEAD_MS,
  RhythmPerformance,
  prepareTrack,
} from '../rhythm/performance';
import {
  commitRhythm,
  discoverTrack,
  hearVenue,
  type RhythmCommitOutcome,
} from '../rhythm/progress';
import {
  RECORDS,
  announceRecord,
  pendingAnnouncements,
  recordById,
  recordStatus,
  sleeveFor,
} from '../rhythm/records';
import {
  RHYTHM_SOUNDS,
  TRACKS,
  formatDuration,
  trackById,
  trackDifficulties,
} from '../rhythm/tracks';
import {
  LANES,
  type RecordDefinition,
  type RhythmBeatmap,
  type RhythmDifficulty,
  type RhythmLane,
  type RhythmResult,
  type RhythmTrackDefinition,
  type RhythmVenueDefinition,
} from '../rhythm/types';
import {
  challengeById,
  challengesAt,
  venueById,
  type RhythmChallengeDefinition,
} from '../rhythm/venues';
import type { GameplayEvent } from '../state/actions';
import type { SaveData, SaveStore } from '../state/save';
import type { SettingsStore } from '../state/settings';
import { knownAudio, loadImage, probeAudio } from '../apartment/media';
import { GameAudio } from '../worldmap/audio';
import { getSave, getSettings } from './ExplorationScene';

type Button = 'up' | 'down' | 'left' | 'right' | 'a' | 'b' | 'start' | 'select';
type Handler = (button: Button) => void;

interface SongEntry {
  track: RhythmTrackDefinition;
  record: RecordDefinition | null;
  audio: boolean;
  playable: boolean;
}

type ResultAction = 'again' | 'other' | 'listen' | 'back';

interface LoadedTrack {
  beatmap: RhythmBeatmap;
  durationMs: number;
}

const W = 400;
const H = 240;
const STAGE_DEPTH = 0;
const DANCER_DEPTH = 10;
const LANE_DEPTH = 20;
const HUD_DEPTH = 40;
const SCREEN_DEPTH = 60;
const DIAG_DEPTH = UI_DEPTH + 50;
const POOL = 40;

const isLane = (b: string): b is RhythmLane => (LANES as readonly string[]).includes(b);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const fmtScore = (n: number) => n.toLocaleString('pt-BR');
const step = (v: number, min = 0) =>
  v >= 0.99 ? min : Math.min(1, Math.round((v + 0.2) * 10) / 10);

async function probeJson(url: string): Promise<unknown> {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    return (await r.json()) as unknown;
  } catch {
    return null;
  }
}

/**
 * The rhythm minigame: ONE scene for every venue (Babi's record player in Golden Park, the
 * UBA's speaker). The venue (data) chooses the stage, the songs and the audience; the engine
 * (rhythm/: judge, clock, performance) is the same. Launched by the MinigameManager on top of
 * the paused venue, which resumes exactly where it was afterwards.
 *
 * Upper half: the stage and the dancers. Lower half: the four lanes (← ↓ ↑ →), receptors at
 * the top, notes rising towards them; score and combo on the left, the song on the right.
 *
 * Nothing is saved while a song plays: a finished performance is committed once (session id);
 * quitting, restarting or closing the game commits nothing.
 */
export class RhythmScene extends Phaser.Scene {
  private launchData!: MinigameLaunch<RhythmInput>;
  private input0!: RhythmInput;
  /**
   * Babi dances along in the songs played now. From the venue (`input.withBabi`), except in the
   * Coleção de Discos, where it is the record's choice: "Dançar" or "Dançar com a Babi".
   */
  private withBabi = false;
  private bridge!: GameBridge;
  private store!: SaveStore;
  private settings!: SettingsStore;
  private gameAudio!: GameAudio;
  private venue!: RhythmVenueDefinition;
  private dialogue!: DialogueBox;
  private menu!: ChoiceMenu;
  private modal: Handler[] = [];
  private finished = false;
  private artKeys: string[] = [];
  private loadedAudio = new Set<string>();
  private loadedJson = new Set<string>();
  private screen: Phaser.GameObjects.GameObject[] = [];
  private dancers: Dancer[] = [];
  /** Luís and Babi on the stage (rebuilt when the Coleção switches who dances). */
  private couple: Dancer[] = [];
  private stageFx: {
    effects: () => RhythmEffects;
    cheer: (x: number, y: number) => void;
  } | null = null;
  private perf: RhythmPerformance | null = null;
  private clock: SongClock | null = null;
  private preview: SongClock | null = null;
  private listening: { clock: SongClock; bpm: number; lastBeat: number } | null = null;
  private done: ((r: 'finished' | 'quit') => void) | null = null;
  private pausing = false;
  private resumeUntil = -Infinity;
  private beatmapAvailable = new Map<string, boolean>();
  private difficulty: RhythmDifficulty = 'tranquilo';
  private outcome: RhythmOutcome = {
    completed: false,
    trackId: null,
    withBabi: false,
    danced: false,
  };
  private releaseFocus: (() => void) | null = null;
  private onVisibility: (() => void) | null = null;
  // Gameplay view (pooled).
  private view: {
    objects: Phaser.GameObjects.GameObject[];
    receptors: Map<RhythmLane, Phaser.GameObjects.Image>;
    heads: Phaser.GameObjects.Image[];
    tails: Phaser.GameObjects.Rectangle[];
    sparks: Phaser.GameObjects.Image[];
    score: Phaser.GameObjects.BitmapText;
    combo: Phaser.GameObjects.BitmapText;
    judgment: Phaser.GameObjects.BitmapText;
    accuracy: Phaser.GameObjects.BitmapText;
    progress: Phaser.GameObjects.Rectangle;
    countdown: Phaser.GameObjects.BitmapText;
    firstVisible: number;
    active: number;
  } | null = null;
  private diag: {
    text: Phaser.GameObjects.BitmapText;
    lastDelta: number | null;
    on: boolean;
  } | null = null;

  constructor() {
    super(RHYTHM_SCENE);
  }

  init(data: MinigameLaunch<RhythmInput>): void {
    this.launchData = data;
    this.finished = false;
    this.modal = [];
    this.screen = [];
    this.dancers = [];
    this.couple = [];
    this.perf = null;
    this.clock = null;
    this.preview = null;
    this.listening = null;
    this.done = null;
    this.pausing = false;
    this.resumeUntil = -Infinity;
    this.view = null;
    this.diag = null;
    this.loadedAudio = new Set();
    this.loadedJson = new Set();
    this.outcome = {
      completed: false,
      trackId: null,
      withBabi: data?.input?.withBabi ?? false,
      danced: false,
    };
  }

  preload(): void {
    if (!this.cache.bitmapFont.exists(UI_FONT.key))
      this.load.bitmapFont(UI_FONT.key, UI_FONT.png, UI_FONT.xml);
    for (const s of Object.values(RHYTHM_SOUNDS))
      if (!this.cache.audio.exists(s.key)) this.load.audio(s.key, s.url);
    preloadCharacters(this, this.characterIds());
    preloadPortraits(this);
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => {
      console.warn('[rhythm] missing asset', file.key);
    });
  }

  create(): void {
    this.bridge = getBridge(this);
    this.store = getSave(this);
    this.settings = getSettings(this);
    this.gameAudio = GameAudio.get(this, this.settings);
    const venue = venueById(this.launchData?.input?.venueId);
    if (!venue) {
      this.end({ status: 'error', error: 'unknown venue' });
      return;
    }
    this.venue = venue;
    this.input0 = this.launchData.input;
    this.withBabi = this.input0.withBabi;
    this.difficulty = this.input0.difficulty ?? 'tranquilo';
    this.cameras.main.setBackgroundColor(RHYTHM_COLORS.background);
    this.artKeys = createRhythmArt(this);
    createCharacterAnimations(this, this.characterIds());
    this.createStage();
    this.dialogue = new DialogueBox(this);
    this.dialogue.luisOutfit = () => this.input0.outfit ?? null;
    this.dialogue.charsPerSecond = 80;
    this.menu = new ChoiceMenu(this, UI_DEPTH + 2);
    // Discovery jingles wait until the music is over (no two sounds on top of each other),
    // and Spotify on BMO pauses for the song, coming back when the minigame closes.
    this.releaseFocus = this.gameAudio.claimFocus('rhythm');

    const unsubscribe = this.bridge.input.subscribe((button, action) => {
      if (action === 'press') this.onPress(button as Button);
      else if (isLane(button)) this.perf?.release(button);
    });
    // Interruptions: the window loses focus or the screen goes off → pause.
    this.onVisibility = () => {
      if (typeof document !== 'undefined' && document.hidden) void this.pauseMenu();
    };
    if (typeof document !== 'undefined')
      document.addEventListener('visibilitychange', this.onVisibility);
    if (import.meta.env.DEV) this.createDiagnostics();

    const cleanup = () => {
      unsubscribe();
      if (this.onVisibility && typeof document !== 'undefined')
        document.removeEventListener('visibilitychange', this.onVisibility);
      this.onVisibility = null;
      this.stopAllAudio();
      this.releaseFocus?.();
      this.releaseFocus = null;
      this.dancers.forEach((d) => d.destroy());
      const game = this.game;
      const audio = [...this.loadedAudio];
      const json = [...this.loadedJson];
      const art = this.artKeys;
      this.artKeys = [];
      // Free what this scene loaded once it is really gone (Pi memory).
      game.events.once(Phaser.Core.Events.POST_STEP, () => {
        for (const k of audio) game.cache.audio.remove(k);
        for (const k of json) game.cache.json.remove(k);
        releaseRhythmArt(this, art);
      });
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    this.events.once(Phaser.Scenes.Events.DESTROY, cleanup);
    this.cameras.main.fadeIn(200, 0, 0, 0);
    void this.run().catch((err: unknown) => {
      console.error('[rhythm] failed', err);
      this.end({ status: 'error', error: String(err) });
    });
  }

  update(_time: number, delta: number): void {
    this.dialogue?.update(delta);
    const perf = this.perf;
    if (perf && !this.pausing && (perf.state === 'playing' || perf.state === 'countdown')) {
      perf.tick();
      for (const e of perf.drainJudgments()) this.onJudgeEvent(e);
      for (const h of perf.drainHooks()) this.dancers.forEach((d) => d.hook(h));
      this.renderLanes();
      const after: string = perf.state;
      if (after === 'finished') this.done?.('finished');
    }
    if (this.listening) this.tickListening();
    if (this.diag?.on) this.updateDiagnostics(delta);
  }

  // --- input --------------------------------------------------------------------------------

  private onPress(button: Button): void {
    if (button === 'select' && this.diag) {
      this.diag.on = !this.diag.on;
      this.diag.text.setVisible(this.diag.on);
      return;
    }
    const top = this.modal[this.modal.length - 1];
    if (top) {
      top(button);
      return;
    }
    const perf = this.perf;
    if (!perf || this.pausing) return;
    if (perf.state !== 'playing' && perf.state !== 'countdown') return;
    if (isLane(button)) {
      perf.press(button);
      this.view?.receptors.get(button)?.setTexture(ART.receptorLit(button));
      return;
    }
    if (button === 'b' || button === 'start') void this.pauseMenu();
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
    cursor = 0,
    placement: 'center' | 'top-right' = 'center',
  ): Promise<string | null> {
    return new Promise((resolve) => {
      this.menu.open(items, { title, placement, cursor });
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

  /** A full-screen list driven by the D-pad (song select, collection). */
  private browse(
    count: number,
    cursor: number,
    render: (cursor: number) => void,
    extra: Partial<Record<Button, (cursor: number) => void>> = {},
  ): Promise<{ cursor: number; button: 'a' | 'b' }> {
    return new Promise((resolve) => {
      let c = Math.max(0, Math.min(count - 1, cursor));
      render(c);
      const handler: Handler = (button) => {
        if ((button === 'up' || button === 'down') && count > 0) {
          c = (c + (button === 'up' ? -1 : 1) + count) % count;
          render(c);
        } else if (button === 'a' || button === 'b') {
          this.pop(handler);
          resolve({ cursor: c, button });
        } else extra[button]?.(c);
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

  // --- flow ---------------------------------------------------------------------------------------

  private async run(): Promise<void> {
    await this.probeOwnerFiles();
    // Opening the venue's music: songs become known; the UBA's record can be discovered.
    this.save((d) => {
      if (this.venue.source === 'playlist') hearVenue(d, this.venue.id);
      for (const e of this.songs()) discoverTrack(d, e.track.id);
    }, 'rhythm_discover');
    await this.announceRecords();
    const mode = this.input0.mode;
    if (mode === 'calibrate') await this.calibration();
    else if (mode === 'collection') await this.collection();
    else if (mode === 'challenge') await this.challenges();
    else await this.selectLoop(this.input0.trackId ?? null);
    this.end({ status: 'completed', value: this.outcome });
  }

  /** Song select ⇄ play, until "Voltar". */
  private async selectLoop(
    preselect: string | null,
    challenge: RhythmChallengeDefinition | null = null,
  ): Promise<void> {
    let cursorTrack = preselect;
    for (;;) {
      const pick = await this.songSelect(cursorTrack, challenge);
      if (!pick) return;
      cursorTrack = pick.track.id;
      const next = await this.playLoop(pick.track, challenge);
      if (next === 'back') return;
    }
  }

  /** Plays a song (again and again); returns when the player leaves its results. */
  private async playLoop(
    track: RhythmTrackDefinition,
    challenge: RhythmChallengeDefinition | null,
  ): Promise<'select' | 'back'> {
    for (;;) {
      const difficulty = challenge?.difficulty ?? this.difficulty;
      const prepared = await this.loadTrack(track, difficulty);
      if (!prepared) return 'select';
      const end = await this.perform(
        track,
        prepared.beatmap,
        prepared.durationMs,
        difficulty,
        challenge,
      );
      if (end === 'quit') return 'select';
      const action = await this.results(track, difficulty, challenge);
      if (action === 'again') continue;
      if (action === 'listen') {
        await this.listen(track);
        return 'select';
      }
      return action === 'back' ? 'back' : 'select';
    }
  }

  // --- song select -------------------------------------------------------------------------------

  /** Songs here: the collection's (record player) or the venue's playlist (UBA). */
  private songs(): SongEntry[] {
    const d = this.store.data;
    const entries: SongEntry[] = [];
    const audioOk = (t: RhythmTrackDefinition) => !t.audio.personal || knownAudio(t.audio.url);
    const playable = (t: RhythmTrackDefinition) =>
      audioOk(t) &&
      trackDifficulties(t).length > 0 &&
      (t.origin === 'original' || this.beatmapAvailable.get(t.id) === true);
    if (this.venue.source === 'collection') {
      for (const rec of RECORDS) {
        if (!recordStatus(d, rec).collected) continue;
        for (const id of rec.tracks) {
          const t = trackById(id);
          if (t) entries.push({ track: t, record: rec, audio: audioOk(t), playable: playable(t) });
        }
      }
      const first = this.input0.recordId;
      if (first)
        entries.sort((a, b) => Number(b.record?.id === first) - Number(a.record?.id === first));
    } else {
      for (const id of this.venue.playlist ?? []) {
        const t = trackById(id);
        const rec = RECORDS.find((r) => r.tracks.includes(id)) ?? null;
        if (t) entries.push({ track: t, record: rec, audio: audioOk(t), playable: playable(t) });
      }
    }
    return entries;
  }

  private async songSelect(
    preselect: string | null,
    challenge: RhythmChallengeDefinition | null,
  ): Promise<SongEntry | null> {
    let entries = this.songs();
    if (challenge?.trackId) entries = entries.filter((e) => e.track.id === challenge.trackId);
    if (challenge) entries = entries.filter((e) => e.playable);
    if (entries.length === 0) {
      await this.say(this.venue.title, RHYTHM_TEXT.noSongs);
      return null;
    }
    let cursor = Math.max(
      0,
      entries.findIndex((e) => e.track.id === preselect),
    );
    // The preview keeps playing when the list is drawn again on the same song (right after
    // "Ouvir prévia"); moving to another song or difficulty stops it.
    let drawnAt: string | null = null;
    for (;;) {
      const fixedDifficulty = challenge?.difficulty ?? null;
      const changeDifficulty = (c: number, dir: 1 | -1) => {
        const e = entries[c];
        if (!e?.playable || fixedDifficulty) return;
        const list = trackDifficulties(e.track);
        const i = list.indexOf(this.difficulty);
        this.difficulty = list[(i + dir + list.length) % list.length] ?? this.difficulty;
        draw(c);
      };
      const draw = (c: number) => {
        const at = `${c}:${this.difficulty}`;
        if (at !== drawnAt) this.stopPreview();
        drawnAt = at;
        this.drawSongSelect(entries, c, challenge);
      };
      const r = await this.browse(entries.length, cursor, draw, {
        left: (c) => changeDifficulty(c, -1),
        right: (c) => changeDifficulty(c, 1),
      });
      cursor = r.cursor;
      if (r.button === 'b') {
        this.stopPreview();
        this.clearScreen();
        return null;
      }
      const e = entries[cursor];
      if (!e) continue;
      const items: ChoiceItem[] = [];
      if (e.playable) items.push({ id: 'play', label: RHYTHM_TEXT.actions.play });
      if (e.audio && e.track.preview)
        items.push({ id: 'preview', label: RHYTHM_TEXT.actions.preview });
      if (e.audio && !e.playable) items.push({ id: 'listen', label: RHYTHM_TEXT.actions.listen });
      if (e.playable && !fixedDifficulty && trackDifficulties(e.track).length > 1)
        items.push({ id: 'difficulty', label: RHYTHM_TEXT.actions.difficulty });
      items.push({ id: 'settings', label: RHYTHM_TEXT.actions.settings });
      items.push({ id: 'back', label: RHYTHM_TEXT.actions.back });
      const choice = await this.choose(items, e.track.title);
      if (choice === 'play') {
        this.stopPreview();
        this.clearScreen();
        return e;
      }
      if (choice === 'preview') await this.playPreview(e.track);
      else if (choice === 'listen') {
        this.clearScreen();
        await this.listen(e.track);
      } else if (choice === 'difficulty') {
        const list = trackDifficulties(e.track);
        const pick = await this.choose(
          list.map((d) => ({ id: d, label: DIFFICULTY_LABELS[d] })),
          RHYTHM_TEXT.actions.difficulty,
          Math.max(0, list.indexOf(this.difficulty)),
        );
        if (pick) this.difficulty = pick as RhythmDifficulty;
      } else if (choice === 'settings') {
        this.clearScreen();
        await this.rhythmSettings();
      }
    }
  }

  private drawSongSelect(
    entries: SongEntry[],
    cursor: number,
    challenge: RhythmChallengeDefinition | null,
  ): void {
    this.clearScreen();
    const panel = this.addScreen(this.add.graphics());
    panel.fillStyle(RHYTHM_COLORS.background, 0.94).fillRect(0, 0, W, H);
    panel.fillStyle(RHYTHM_COLORS.laneA, 1).fillRect(0, 0, W, 22);
    const sub = challenge
      ? challenge.title
      : this.venue.source === 'collection'
        ? RHYTHM_TEXT.collectionTitle
        : 'Playlist do UBA';
    this.text(8, 6, this.venue.title, RHYTHM_COLORS.text);
    this.text(W - 8, 6, sub, RHYTHM_COLORS.muted).setOrigin(1, 0);
    // The list (left).
    const visible = 8;
    const first = Math.max(0, Math.min(cursor - 3, entries.length - visible));
    entries.slice(first, first + visible).forEach((e, i) => {
      const index = first + i;
      const y = 30 + i * 22;
      const selected = index === cursor;
      if (selected) {
        panel.fillStyle(RHYTHM_COLORS.laneA, 1).fillRect(6, y - 2, 176, 20);
        panel.fillStyle(LANE_COLORS.up, 1).fillRect(6, y - 2, 3, 20);
      }
      this.text(14, y, e.track.title, selected ? RHYTHM_COLORS.text : RHYTHM_COLORS.muted, 166);
      const tag = e.playable
        ? RHYTHM_TEXT.modes.rhythm
        : e.audio
          ? RHYTHM_TEXT.listenOnly
          : RHYTHM_TEXT.noAudioTag;
      const second = this.text(
        14,
        y + 10,
        e.record && e.record.title !== e.track.title ? `${e.record.title} · ${tag}` : tag,
        RHYTHM_COLORS.muted,
        166,
      );
      // One line only: a long record title gives way to the tag.
      if (second.getTextBounds().lines.lengths.length > 1) second.setText(tag);
    });
    if (first + visible < entries.length) this.text(92, 206, '▼', RHYTHM_COLORS.muted);
    // Details (right): the record, the song, the difficulty and the personal best.
    const e = entries[cursor];
    if (!e) return;
    panel.fillStyle(RHYTHM_COLORS.laneB, 1).fillRect(190, 28, 204, 182);
    this.showCover(e.record ?? sleeveFor(e.track.id), 200, 36);
    const x = 272;
    // Stacked: long titles and artists take two lines and push the rest down.
    const below = (t: Phaser.GameObjects.BitmapText, gap = 2) => t.y + t.height + gap;
    const title = this.text(x, 36, e.track.title, RHYTHM_COLORS.text, 118, 2);
    const artist = this.text(x, below(title, 4), e.track.artist, RHYTHM_COLORS.muted, 118, 2);
    const modes = [
      formatDuration(e.track.durationMs || this.durationOf(e.track)),
      e.audio ? RHYTHM_TEXT.modes.listen : RHYTHM_TEXT.missingAudio,
      e.playable ? RHYTHM_TEXT.modes.rhythm : null,
    ]
      .filter(Boolean)
      .join(' · ');
    const info = this.text(x, below(artist), modes, RHYTHM_COLORS.muted, 118, 2);
    if (e.record) {
      this.text(200, Math.max(108, below(info, 6)), e.record.description, RHYTHM_COLORS.muted, 186);
    }
    if (e.playable) {
      const diff = challenge?.difficulty ?? this.difficulty;
      const best = this.store.data.rhythm.tracks[e.track.id]?.best[diff];
      const label = challenge?.difficulty
        ? DIFFICULTY_LABELS[diff]
        : `< ${DIFFICULTY_LABELS[diff]} >`;
      this.text(200, 150, label, LANE_COLORS.up).setScale(2);
      this.text(
        200,
        178,
        best
          ? RHYTHM_TEXT.personalBest(fmtScore(best.score), pct(best.accuracy))
          : RHYTHM_TEXT.noBest,
        RHYTHM_COLORS.text,
        186,
      );
      if (best) this.text(200, 190, classLabel(best.className), RHYTHM_COLORS.muted, 186);
    }
    this.text(
      8,
      H - 16,
      'A: escolher   B: voltar' +
        (e.playable && !challenge?.difficulty ? '   < >: dificuldade' : ''),
      RHYTHM_COLORS.muted,
    );
  }

  private durationOf(t: RhythmTrackDefinition): number {
    const buf = this.cache.audio.get(t.audio.key) as AudioBuffer | undefined;
    return buf?.duration ? buf.duration * 1000 : 0;
  }

  // --- loading ---------------------------------------------------------------------------------

  private async probeOwnerFiles(): Promise<void> {
    await Promise.all(
      TRACKS.filter((t) => t.origin === 'owner').map(async (t) => {
        const audio = await probeAudio(t.audio.url);
        if (!audio || trackDifficulties(t).length === 0) {
          this.beatmapAvailable.set(t.id, false);
          return;
        }
        const first = Object.values(t.beatmaps)[0];
        this.beatmapAvailable.set(t.id, first ? (await probeJson(first)) !== null : false);
      }),
    );
  }

  /** Loads the song's audio (and a beatmap); null = shown an error, back to the list. */
  private async loadTrack(
    track: RhythmTrackDefinition,
    difficulty: RhythmDifficulty | null,
  ): Promise<LoadedTrack | null> {
    this.clearScreen();
    const loading = this.addScreen(
      this.text(W / 2, 180, RHYTHM_TEXT.loading, RHYTHM_COLORS.text).setOrigin(0.5),
    );
    const mapUrl = difficulty ? track.beatmaps[difficulty] : undefined;
    const mapKey = difficulty ? `rhythm-map-${track.id}-${difficulty}` : '';
    await new Promise<void>((resolve) => {
      let queued = false;
      if (!this.cache.audio.exists(track.audio.key)) {
        this.load.audio(track.audio.key, track.audio.url);
        this.loadedAudio.add(track.audio.key);
        queued = true;
      }
      if (mapUrl && !this.cache.json.exists(mapKey)) {
        this.load.json(mapKey, mapUrl);
        this.loadedJson.add(mapKey);
        queued = true;
      }
      if (!queued) {
        resolve();
        return;
      }
      this.load.once(Phaser.Loader.Events.COMPLETE, () => resolve());
      this.load.start();
    });
    loading.destroy();
    const buffer = this.cache.audio.get(track.audio.key) as AudioBuffer | undefined;
    const audioDurationMs =
      buffer && typeof buffer.duration === 'number' ? buffer.duration * 1000 : null;
    if (!difficulty) {
      if (!audioDurationMs) {
        await this.say(track.title, RHYTHM_TEXT.loadFailed);
        return null;
      }
      return {
        beatmap: { version: 1, trackId: track.id, difficulty: 'tranquilo', offsetMs: 0, notes: [] },
        durationMs: audioDurationMs,
      };
    }
    const prepared = prepareTrack(track, difficulty, {
      audioDurationMs,
      beatmapJson: mapKey && this.cache.json.exists(mapKey) ? this.cache.json.get(mapKey) : null,
    });
    if (!prepared.ok) {
      console.warn('[rhythm]', track.id, difficulty, prepared.details);
      await this.say(
        track.title,
        prepared.reason === 'audio' ? RHYTHM_TEXT.loadFailed : RHYTHM_TEXT.badBeatmap,
      );
      return null;
    }
    return prepared;
  }

  /** The Web Audio context and the sound manager's destination (mute and master volume apply). */
  private audioOut(): {
    ctx: ClockContext & {
      createBuffer?: (c: number, l: number, r: number) => AudioBuffer;
      resume?: () => Promise<void>;
    };
    destination: unknown;
  } | null {
    const sound = this.sound as Phaser.Sound.WebAudioSoundManager;
    const ctx = (sound as unknown as { context?: AudioContext }).context;
    const destination = (sound as unknown as { destination?: AudioNode }).destination;
    if (!ctx || !destination) return null;
    void ctx.resume?.().catch(() => undefined);
    return { ctx: ctx as unknown as ClockContext, destination };
  }

  private musicVolume(): number {
    return this.settings.data.musicVolume;
  }

  // --- performance --------------------------------------------------------------------------------

  private perform(
    track: RhythmTrackDefinition,
    beatmap: RhythmBeatmap,
    durationMs: number,
    difficulty: RhythmDifficulty,
    challenge: RhythmChallengeDefinition | null,
  ): Promise<'finished' | 'quit'> {
    const out = this.audioOut();
    const buffer = this.cache.audio.get(track.audio.key);
    if (!out || !buffer)
      return this.say(track.title, RHYTHM_TEXT.loadFailed).then(() => 'quit' as const);
    this.clock?.dispose();
    this.clock = new SongClock(out.ctx, {
      destination: out.destination,
      buffer,
      durationMs,
      volume: this.musicVolume(),
    });
    this.perf = new RhythmPerformance({
      track,
      beatmap,
      difficulty,
      venueId: this.venue.id,
      clock: this.clock,
      inputOffsetMs: this.settings.data.rhythmOffsetMs,
      withBabi: this.withBabi,
      challengeId: challenge?.id ?? null,
    });
    this.outcome.trackId = track.id;
    this.createLanes(track, difficulty);
    this.startPerformance();
    return new Promise((resolve) => {
      this.done = (r) => {
        this.done = null;
        resolve(r);
      };
    });
  }

  private startPerformance(): void {
    const perf = this.perf;
    if (!perf) return;
    if (perf.state === 'ready') perf.start();
    else perf.restart();
    // Dancing with Babi is the shared activity, finished or not (her own "Dançar" counts the
    // same way): leaving mid-song still completes "Dance com a Princesa Babi".
    if (this.withBabi) this.outcome.danced = true;
    this.notify({
      type: 'rhythm.sessionStarted',
      sessionId: perf.id,
      trackId: perf.info.trackId,
      difficulty: perf.info.difficulty,
      venueId: perf.info.venueId,
    });
    this.scheduleCountdown(-COUNTDOWN_MS);
    if (this.view) this.view.firstVisible = 0;
  }

  /** Ticks on the audio timeline for the countdown (from song time `from` to 0). */
  private scheduleCountdown(from: number): void {
    const clock = this.clock;
    if (!clock) return;
    const tick = this.cache.audio.get(RHYTHM_SOUNDS.tick.key);
    const accent = this.cache.audio.get(RHYTHM_SOUNDS.accent.key);
    const fx = this.settings.data.sfxVolume * 0.6;
    const beat = COUNTDOWN_MS / 4;
    for (let k = 4; k >= 1; k--) {
      const at = -k * beat;
      if (at < from) continue;
      const buf = k === 1 ? accent : tick;
      if (buf) clock.schedule(buf, at, fx);
    }
  }

  private async pauseMenu(): Promise<void> {
    const perf = this.perf;
    if (!perf || this.pausing || (perf.state !== 'playing' && perf.state !== 'countdown')) return;
    this.pausing = true;
    perf.pause();
    for (const lane of LANES) this.view?.receptors.get(lane)?.setTexture(ART.receptor(lane));
    for (;;) {
      const choice = await this.choose(
        [
          { id: 'resume', label: RHYTHM_TEXT.pause.resume },
          { id: 'restart', label: RHYTHM_TEXT.pause.restart },
          { id: 'settings', label: RHYTHM_TEXT.pause.settings },
          { id: 'quit', label: RHYTHM_TEXT.pause.quit },
        ],
        RHYTHM_TEXT.pause.title,
      );
      if (choice === 'settings') {
        await this.rhythmSettings(true);
        continue;
      }
      if (choice === 'restart') {
        this.pausing = false;
        this.startPerformance();
        return;
      }
      if (choice === 'quit') {
        const sure = await this.choose(
          [
            { id: 'yes', label: 'Sair' },
            { id: 'no', label: 'Continuar dançando' },
          ],
          RHYTHM_TEXT.quitConfirm,
        );
        if (sure !== 'yes') continue;
        perf.cancel();
        this.pausing = false;
        this.destroyLanes();
        this.done?.('quit');
        return;
      }
      // Resume (also B on the menu): a lead-in so the notes scroll back in.
      this.pausing = false;
      perf.resume();
      this.resumeUntil = perf.songTime + RESUME_LEAD_MS;
      if (perf.songTime < 0) this.scheduleCountdown(perf.songTime);
      return;
    }
  }

  private onJudgeEvent(e: ReturnType<RhythmPerformance['drainJudgments']>[number]): void {
    const v = this.view;
    if (!v) return;
    if (e.type === 'judgment') {
      if (this.diag) this.diag.lastDelta = e.deltaMs;
      v.judgment
        .setText(JUDGMENT_LABELS[e.judgment])
        .setTint(e.judgment === 'errou' ? RHYTHM_COLORS.muted : LANE_COLORS[e.lane]);
      if (e.judgment !== 'errou') this.receptorPulse(e.lane, e.judgment === 'perfeito');
    } else if (e.type === 'hold_complete') this.receptorPulse(e.lane, true);
  }

  /** A short pulse on the receptor (never a full-screen flash). */
  private receptorPulse(lane: RhythmLane, sparks: boolean): void {
    const fx = this.settings.data.rhythmEffects;
    const r = this.view?.receptors.get(lane);
    if (!r || fx === 'off') return;
    r.setScale(fx === 'full' ? 1.12 : 1.05);
    this.tweens.add({ targets: r, scale: 1, duration: 120 });
    if (!sparks || fx !== 'full' || !this.view) return;
    const free = this.view.sparks.filter((s) => !s.visible).slice(0, 4);
    free.forEach((s, i) => {
      const angle = (Math.PI / 2) * i + Math.PI / 4;
      s.setPosition(r.x, r.y).setVisible(true).setAlpha(1).setTint(LANE_COLORS[lane]);
      this.tweens.add({
        targets: s,
        x: r.x + Math.cos(angle) * 16,
        y: r.y + Math.sin(angle) * 12,
        alpha: 0,
        duration: 260,
        onComplete: () => s.setVisible(false),
      });
    });
  }

  // --- lanes (pooled) --------------------------------------------------------------------------

  private createLanes(track: RhythmTrackDefinition, difficulty: RhythmDifficulty): void {
    this.destroyLanes();
    const objects: Phaser.GameObjects.GameObject[] = [];
    const g = this.add.graphics().setDepth(LANE_DEPTH);
    objects.push(g);
    g.fillStyle(RHYTHM_COLORS.background, 1).fillRect(0, LANES_TOP, W, H - LANES_TOP);
    LANES.forEach((_lane, i) => {
      g.fillStyle(i % 2 ? RHYTHM_COLORS.laneB : RHYTHM_COLORS.laneA, 1).fillRect(
        LANES_X + i * (LANE_W + LANE_GAP),
        LANES_TOP,
        LANE_W,
        H - LANES_TOP,
      );
    });
    const receptors = new Map<RhythmLane, Phaser.GameObjects.Image>();
    for (const lane of LANES) {
      const r = this.add
        .image(laneX(lane), RECEPTOR_Y, ART.receptor(lane))
        .setDepth(LANE_DEPTH + 2);
      receptors.set(lane, r);
      objects.push(r);
    }
    const tails: Phaser.GameObjects.Rectangle[] = [];
    const heads: Phaser.GameObjects.Image[] = [];
    for (let i = 0; i < POOL; i++) {
      const tail = this.add
        .rectangle(0, 0, 10, 10, 0xffffff, 0.55)
        .setOrigin(0.5, 0)
        .setVisible(false)
        .setDepth(LANE_DEPTH + 3);
      const head = this.add
        .image(0, 0, ART.note('left'))
        .setVisible(false)
        .setDepth(LANE_DEPTH + 4);
      tails.push(tail);
      heads.push(head);
      objects.push(tail, head);
    }
    const sparks: Phaser.GameObjects.Image[] = [];
    for (let i = 0; i < 16; i++) {
      const s = this.add
        .image(0, 0, ART.spark)
        .setVisible(false)
        .setDepth(LANE_DEPTH + 5);
      sparks.push(s);
      objects.push(s);
    }
    // HUD: score and combo (left), the song (right).
    const hud = this.add.graphics().setDepth(HUD_DEPTH);
    objects.push(hud);
    hud.fillStyle(RHYTHM_COLORS.laneB, 1).fillRect(6, LANES_TOP + 4, 108, H - LANES_TOP - 10);
    hud.fillStyle(RHYTHM_COLORS.laneB, 1).fillRect(W - 114, LANES_TOP + 4, 108, H - LANES_TOP - 10);
    const t = (x: number, y: number, s: string, c: number, max?: number, lines?: number) => {
      const o = this.text(x, y, s, c, max, lines).setDepth(HUD_DEPTH + 1);
      objects.push(o);
      return o;
    };
    t(12, 126, 'PONTOS', RHYTHM_COLORS.muted);
    const score = t(12, 138, '0', RHYTHM_COLORS.text).setScale(2);
    t(12, 164, 'COMBO', RHYTHM_COLORS.muted);
    const combo = t(12, 176, '0', RHYTHM_COLORS.text).setScale(2);
    const judgment = t(12, 206, '', RHYTHM_COLORS.text).setScale(2);
    const rx = W - 108;
    t(rx, 126, track.title, RHYTHM_COLORS.text, 96, 2);
    t(rx, 150, DIFFICULTY_LABELS[difficulty], LANE_COLORS.up);
    const accuracy = t(rx, 164, '100%', RHYTHM_COLORS.text);
    hud.fillStyle(RHYTHM_COLORS.receptor, 1).fillRect(rx, 186, 96, 6);
    const progress = this.add
      .rectangle(rx, 186, 1, 6, RHYTHM_COLORS.playhead)
      .setOrigin(0, 0)
      .setDepth(HUD_DEPTH + 1);
    objects.push(progress);
    t(rx, 214, 'B: pausa', RHYTHM_COLORS.muted);
    const countdown = t(200, 186, '', RHYTHM_COLORS.text)
      .setOrigin(0.5)
      .setScale(3)
      .setDepth(HUD_DEPTH + 4);
    this.view = {
      objects,
      receptors,
      heads,
      tails,
      sparks,
      score,
      combo,
      judgment,
      accuracy,
      progress,
      countdown,
      firstVisible: 0,
      active: 0,
    };
  }

  private destroyLanes(): void {
    this.view?.objects.forEach((o) => o.destroy());
    this.view = null;
  }

  private renderLanes(): void {
    const perf = this.perf;
    const v = this.view;
    if (!perf || !v) return;
    const t = perf.songTime;
    const speed = this.settings.data.noteSpeed;
    const win = visibleWindow(t, speed);
    const notes = perf.notes;
    let used = 0;
    while (
      v.firstVisible < notes.length &&
      (notes[v.firstVisible]?.end ?? Infinity) < win.from - 200
    )
      v.firstVisible++;
    for (let i = v.firstVisible; i < notes.length && used < POOL; i++) {
      const n = notes[i];
      if (!n) continue;
      if (n.at > win.to) break;
      if (n.end < win.from) continue;
      const judged = perf.judgmentOf(i);
      const holding = perf.isHolding(i);
      const hit = judged !== null && judged !== 'errou';
      if (hit && n.type === 'tap') continue;
      if (hit && n.type === 'hold' && !holding && t >= n.end - 60) continue;
      const head = v.heads[used];
      const tail = v.tails[used];
      if (!head || !tail) break;
      used++;
      const x = laneX(n.lane);
      let y = noteY(n.at, t, speed);
      if (holding) y = RECEPTOR_Y; // kept at the receptor while held
      const dim = judged === 'errou' || (hit && !holding);
      head
        .setTexture(ART.note(n.lane))
        .setPosition(x, y)
        .setVisible(true)
        .setAlpha(dim ? 0.35 : 1);
      if (n.type === 'hold') {
        const endY = noteY(n.end, t, speed);
        tail
          .setPosition(x, y)
          .setSize(10, Math.max(0, endY - y))
          .setFillStyle(LANE_COLORS[n.lane], dim ? 0.2 : holding ? 0.85 : 0.55)
          .setVisible(endY > y);
      } else tail.setVisible(false);
    }
    for (let i = used; i < v.active; i++) {
      v.heads[i]?.setVisible(false);
      v.tails[i]?.setVisible(false);
    }
    v.active = used;
    // Receptors: lit while their button is down.
    for (const lane of LANES) {
      const down = this.bridge.input.isDown(lane);
      v.receptors.get(lane)?.setTexture(down ? ART.receptorLit(lane) : ART.receptor(lane));
    }
    const totals = perf.totals;
    v.score.setText(fmtScore(totals.score));
    v.combo.setText(String(totals.combo));
    v.accuracy.setText(`Precisão ${pct(totals.judged ? totals.accuracy : 1)}`);
    v.progress.setSize(Math.max(1, Math.round(96 * perf.progress)), 6);
    // Countdown (start) / lead-in after a pause.
    if (t < 0) {
      const k = Math.ceil(-t / (COUNTDOWN_MS / 4));
      v.countdown.setText(
        k >= 4
          ? (RHYTHM_TEXT.countdown[0] ?? '')
          : k === 3
            ? '2'
            : k === 2
              ? '1'
              : (RHYTHM_TEXT.countdown[3] ?? ''),
      );
      v.countdown.setY(RECEPTOR_Y + 54).setVisible(true);
    } else if (t < this.resumeUntil) {
      v.countdown.setText(String(Math.ceil((this.resumeUntil - t) / 500))).setVisible(true);
    } else v.countdown.setVisible(false);
  }

  // --- results -------------------------------------------------------------------------------------

  private async results(
    track: RhythmTrackDefinition,
    difficulty: RhythmDifficulty,
    challenge: RhythmChallengeDefinition | null,
  ): Promise<ResultAction> {
    const perf = this.perf;
    if (!perf) return 'other';
    const result = perf.result();
    this.destroyLanes();
    const commit = await this.commit(result);
    if (result.completed) {
      this.outcome.completed = true;
    }
    this.drawResults(track, difficulty, result, commit, challenge);
    // "Novo disco descoberto!" (idempotent: each record once).
    await this.wait(400);
    await this.announceRecords();
    const items: ChoiceItem[] = [
      { id: 'again', label: RHYTHM_TEXT.results.again },
      { id: 'other', label: RHYTHM_TEXT.results.other },
      { id: 'listen', label: RHYTHM_TEXT.results.keepListening },
      { id: 'back', label: RHYTHM_TEXT.results.back },
    ];
    const choice = (await this.choose(items, RHYTHM_TEXT.results.title, 0, 'top-right')) ?? 'other';
    this.clearScreen();
    return choice as ResultAction;
  }

  private async commit(result: RhythmResult): Promise<RhythmCommitOutcome> {
    let outcome: RhythmCommitOutcome = { status: 'duplicate' };
    this.store.update(
      (d) => {
        outcome = commitRhythm(d, result);
      },
      { priority: 'important', reason: 'rhythm_result' },
    );
    const session = getSession(this);
    if (session) {
      try {
        await session.scheduler.flush('rhythm');
      } catch {
        // The autosave keeps retrying; the result is already in the game.
      }
    }
    const o = outcome as RhythmCommitOutcome;
    if (o.status === 'committed') {
      this.notify({
        type: 'rhythm.trackCompleted',
        sessionId: result.sessionId,
        trackId: result.trackId,
        difficulty: result.difficulty,
        venueId: result.venueId,
        firstTime: o.firstCompletion,
      });
      if (o.personalBest)
        this.notify({
          type: 'rhythm.personalBestAchieved',
          trackId: result.trackId,
          difficulty: result.difficulty,
          score: result.score,
        });
      for (const id of o.challenges)
        this.notify({ type: 'rhythm.challengeCompleted', challengeId: id });
      for (const id of o.recordsCollected) this.notify({ type: 'record.collected', recordId: id });
      for (const id of o.recordsDiscovered)
        this.notify({ type: 'record.discovered', recordId: id });
      if (result.withBabi)
        this.notify({
          type: 'rhythm.sharedDanceCompleted',
          companionId: 'babi',
          venueId: result.venueId,
          firstTime: o.firstSharedDance,
        });
    }
    return o;
  }

  private drawResults(
    track: RhythmTrackDefinition,
    difficulty: RhythmDifficulty,
    r: RhythmResult,
    commit: RhythmCommitOutcome,
    challenge: RhythmChallengeDefinition | null,
  ): void {
    this.clearScreen();
    const g = this.addScreen(this.add.graphics());
    g.fillStyle(RHYTHM_COLORS.background, 0.94).fillRect(0, LANES_TOP - 6, W, H - LANES_TOP + 6);
    const rec = RECORDS.find((x) => x.tracks.includes(track.id)) ?? sleeveFor(track.id);
    this.showCover(rec, 10, LANES_TOP);
    this.text(82, LANES_TOP, track.title, RHYTHM_COLORS.text, 120, 2);
    this.text(82, LANES_TOP + 24, DIFFICULTY_LABELS[difficulty], LANE_COLORS.up);
    this.text(82, LANES_TOP + 38, classLabel(r.className), RHYTHM_COLORS.text, 120);
    const x = 214;
    this.text(x, LANES_TOP, `Pontos: ${fmtScore(r.score)}`, RHYTHM_COLORS.text);
    this.text(x, LANES_TOP + 12, `Precisão: ${pct(r.accuracy)}`, RHYTHM_COLORS.text);
    this.text(x, LANES_TOP + 24, `Maior combo: ${r.maxCombo}`, RHYTHM_COLORS.text);
    const c = r.counts;
    this.text(x, LANES_TOP + 40, `Perfeito ${c.perfeito}   Ótimo ${c.otimo}`, RHYTHM_COLORS.muted);
    this.text(x, LANES_TOP + 52, `Bom ${c.bom}   Errou ${c.errou}`, RHYTHM_COLORS.muted);
    if (r.holds.total > 0)
      this.text(
        x,
        LANES_TOP + 64,
        `Notas longas: ${r.holds.completed}/${r.holds.total}`,
        RHYTHM_COLORS.muted,
      );
    // Babi's line under the rating (left column), so the footer keeps room for the rest.
    if (r.withBabi)
      this.text(82, LANES_TOP + 52, `Babi: ${RHYTHM_TEXT.results.babi}`, LANE_COLORS.left, 126, 2);
    // At most three lines below the numbers (a record and the challenges, which share one
    // wrapped line): the screen ends at 240.
    let y = LANES_TOP + (r.holds.total > 0 ? 78 : 66);
    const line = (s: string, color: number, maxLines: number) => {
      const t = this.text(10, y, s, color, 380, maxLines);
      y += t.height + 1;
    };
    if (commit.status === 'committed' && commit.personalBest)
      line(RHYTHM_TEXT.results.newBest, LANE_COLORS.up, 1);
    if (commit.status === 'committed' && commit.challenges.length > 0)
      line(
        RHYTHM_TEXT.results.challenges(
          commit.challenges.map((id) => challengeById(id)?.title ?? id),
        ),
        LANE_COLORS.down,
        2,
      );
    void challenge;
  }

  private async announceRecords(): Promise<void> {
    for (const id of pendingAnnouncements(this.store.data)) {
      const rec = recordById(id);
      if (!rec) continue;
      let first = false;
      this.save((d) => {
        first = announceRecord(d, id);
      }, 'record_discovered');
      if (!first) continue;
      const collected = Boolean(this.store.data.rhythm.records.collected[id]);
      await this.say(
        RHYTHM_TEXT.newRecord,
        collected ? [rec.title, RHYTHM_TEXT.collected] : rec.title,
      );
    }
  }

  // --- listening (no notes) -------------------------------------------------------------------------

  private async listen(track: RhythmTrackDefinition): Promise<void> {
    const loaded = await this.loadTrack(track, null);
    const out = this.audioOut();
    const buffer = this.cache.audio.get(track.audio.key);
    if (!loaded || !out || !buffer) return;
    this.clearScreen();
    const clock = new SongClock(out.ctx, {
      destination: out.destination,
      buffer,
      durationMs: loaded.durationMs,
      volume: this.musicVolume(),
    });
    clock.start(0);
    this.listening = { clock, bpm: track.bpm ?? 90, lastBeat: -1 };
    this.outcome.trackId = track.id;
    this.save((d) => void discoverTrack(d, track.id), 'rhythm_listen');
    const g = this.addScreen(this.add.graphics());
    g.fillStyle(RHYTHM_COLORS.background, 0.94).fillRect(0, LANES_TOP, W, H - LANES_TOP);
    const rec = RECORDS.find((r) => r.tracks.includes(track.id)) ?? sleeveFor(track.id);
    this.showCover(rec, 16, LANES_TOP + 12);
    this.text(
      92,
      LANES_TOP + 14,
      `${RHYTHM_TEXT.listening}: ${track.title}`,
      RHYTHM_COLORS.text,
      290,
    );
    this.text(92, LANES_TOP + 38, track.artist, RHYTHM_COLORS.muted, 290);
    g.fillStyle(RHYTHM_COLORS.receptor, 1).fillRect(92, LANES_TOP + 62, 280, 6);
    const bar = this.addScreen(
      this.add.rectangle(92, LANES_TOP + 62, 1, 6, RHYTHM_COLORS.playhead).setOrigin(0),
    );
    const time = this.addScreen(this.text(92, LANES_TOP + 74, '', RHYTHM_COLORS.muted));
    this.text(92, H - 16, RHYTHM_TEXT.stopListening, RHYTHM_COLORS.muted);
    const update = this.time.addEvent({
      delay: 250,
      loop: true,
      callback: () => {
        const p = Math.max(0, clock.now());
        bar.setSize(Math.max(1, Math.round((280 * p) / loaded.durationMs)), 6);
        time.setText(`${formatDuration(p)} / ${formatDuration(loaded.durationMs)}`);
      },
    });
    await new Promise<void>((resolve) => {
      const handler: Handler = (b) => {
        if (b === 'b' || b === 'a' || b === 'start') finish();
      };
      const finish = () => {
        this.pop(handler);
        resolve();
      };
      clock.onEnded(finish);
      this.modal.push(handler);
    });
    update.remove();
    clock.dispose();
    this.listening = null;
    this.dancers.forEach((d) => d.play('pose'));
    this.clearScreen();
  }

  private tickListening(): void {
    const l = this.listening;
    if (!l) return;
    const t = l.clock.now();
    const beat = Math.floor(t / (60000 / l.bpm));
    if (t >= 0 && beat > l.lastBeat) {
      l.lastBeat = beat;
      this.dancers.forEach((d) => {
        d.hook({ type: 'beat', beat });
        if (beat % 4 === 0) d.hook({ type: 'phrase', phrase: beat / 4 });
      });
    }
  }

  private async playPreview(track: RhythmTrackDefinition): Promise<void> {
    const p = track.preview;
    if (!p) return;
    const loaded = await this.loadTrack(track, null);
    const out = this.audioOut();
    const buffer = this.cache.audio.get(track.audio.key);
    if (!loaded || !out || !buffer) return;
    this.stopPreview();
    const preview = new SongClock(out.ctx, {
      destination: out.destination,
      buffer,
      durationMs: loaded.durationMs,
      volume: this.musicVolume(),
    });
    preview.startFrom(p.startMs);
    this.preview = preview;
    this.time.delayedCall(p.durationMs, () => {
      if (this.preview === preview) this.stopPreview();
    });
  }

  private stopPreview(): void {
    this.preview?.dispose();
    this.preview = null;
  }

  // --- collection ----------------------------------------------------------------------------------

  private async collection(): Promise<void> {
    let cursor = 0;
    for (;;) {
      const d = this.store.data;
      const list = RECORDS.filter((r) => recordStatus(d, r).discovered);
      const status = (r: RecordDefinition) =>
        recordStatus(d, r, {
          audioAvailable: (url) => knownAudio(url),
          beatmapAvailable: (id) =>
            this.beatmapAvailable.get(id) ?? trackById(id)?.origin === 'original',
        });
      const r = await this.browse(list.length, cursor, (c) => this.drawCollection(list, c, status));
      cursor = r.cursor;
      if (r.button === 'b') {
        this.clearScreen();
        return;
      }
      const rec = list[cursor];
      if (!rec) continue;
      const st = status(rec);
      const items: ChoiceItem[] = [];
      for (const id of rec.tracks) {
        const t = trackById(id);
        if (t && (!t.audio.personal || knownAudio(t.audio.url)))
          items.push({ id: `listen:${id}`, label: `Ouvir: ${t.title}` });
      }
      // On the record player itself, next to the sofa: only at home, with her there.
      if (st.collected && this.input0.withBabi && this.venue.source === 'collection')
        items.push({ id: 'sofa', label: RHYTHM_TEXT.actions.listenWithBabi });
      if (st.collected && st.rhythmPlayable && this.venue.source === 'collection') {
        items.push({ id: 'dance', label: RHYTHM_TEXT.actions.dance });
        // Only when she is here with Luís (the venue says so).
        if (this.input0.withBabi)
          items.push({ id: 'dance_babi', label: RHYTHM_TEXT.actions.danceWithBabi });
      }
      items.push({ id: 'back', label: RHYTHM_TEXT.actions.back });
      const choice = await this.choose(items, rec.title);
      if (choice === 'sofa') {
        this.outcome.listenWithBabi = rec.id;
        this.clearScreen();
        return;
      }
      if (choice?.startsWith('listen:')) {
        const t = trackById(choice.slice(7));
        this.clearScreen();
        if (t) await this.listen(t);
      } else if (choice === 'dance' || choice === 'dance_babi') {
        this.withBabi = choice === 'dance_babi';
        this.placeCouple();
        this.clearScreen();
        const first = rec.tracks.find(
          (id) => trackById(id)?.origin === 'original' || this.beatmapAvailable.get(id),
        );
        await this.selectLoop(first ?? null);
      }
    }
  }

  private drawCollection(
    list: RecordDefinition[],
    cursor: number,
    status: (r: RecordDefinition) => ReturnType<typeof recordStatus>,
  ): void {
    this.clearScreen();
    const g = this.addScreen(this.add.graphics());
    g.fillStyle(RHYTHM_COLORS.background, 0.96).fillRect(0, 0, W, H);
    g.fillStyle(RHYTHM_COLORS.laneA, 1).fillRect(0, 0, W, 22);
    this.text(8, 6, RHYTHM_TEXT.collectionTitle, RHYTHM_COLORS.text);
    const owned = list.filter((r) => status(r).collected).length;
    this.text(W - 8, 6, `${owned} na coleção`, RHYTHM_COLORS.muted).setOrigin(1, 0);
    // A shelf of sleeves (left), the record (right).
    list.forEach((rec, i) => {
      const y = 30 + i * 22;
      const sel = i === cursor;
      if (sel) {
        g.fillStyle(RHYTHM_COLORS.laneA, 1).fillRect(6, y - 2, 176, 20);
        g.fillStyle(LANE_COLORS.left, 1).fillRect(6, y - 2, 3, 20);
      }
      const st = status(rec);
      this.text(14, y, rec.title, sel ? RHYTHM_COLORS.text : RHYTHM_COLORS.muted, 166);
      this.text(
        14,
        y + 10,
        st.collected ? rec.artist : 'Ainda não está na coleção',
        RHYTHM_COLORS.muted,
        166,
      );
    });
    const rec = list[cursor];
    if (!rec) return;
    const st = status(rec);
    g.fillStyle(RHYTHM_COLORS.laneB, 1).fillRect(190, 28, 204, 182);
    this.showCover(rec, 200, 36);
    this.text(272, 36, rec.title, RHYTHM_COLORS.text, 118);
    this.text(272, 60, rec.artist, RHYTHM_COLORS.muted, 118);
    this.text(200, 108, rec.description, RHYTHM_COLORS.muted, 186);
    const badges = [
      st.collected ? 'Na coleção' : 'Descoberto',
      st.listenable
        ? 'Ouvir'
        : rec.tracks.length
          ? RHYTHM_TEXT.missingAudio
          : 'Só o chiado do vinil',
      st.rhythmPlayable ? 'Ritmo' : null,
      st.played ? 'Já dançado' : null,
    ].filter(Boolean);
    this.text(200, 150, badges.join(' · '), LANE_COLORS.down, 186);
    const tracks = rec.tracks.map((id) => trackById(id)?.title).filter(Boolean);
    if (tracks.length) this.text(200, 176, tracks.join(', '), RHYTHM_COLORS.muted, 186);
    this.text(8, H - 16, 'A: escolher   B: voltar', RHYTHM_COLORS.muted);
  }

  // --- challenges ----------------------------------------------------------------------------------

  private async challenges(): Promise<void> {
    const list = challengesAt(this.venue.id);
    let cursor = Math.max(
      0,
      list.findIndex((c) => c.id === this.input0.challengeId),
    );
    for (;;) {
      const done = this.store.data.rhythm.challenges;
      const pick = await this.choose(
        [
          ...list.map((c) => ({
            id: c.id,
            label: `${c.title}${done[c.id] ? ` ${RHYTHM_TEXT.challenge.done}` : ''}`,
          })),
          { id: 'back', label: RHYTHM_TEXT.actions.back },
        ],
        RHYTHM_TEXT.challenge.title,
        cursor,
      );
      const c = challengeById(pick);
      if (!c) return;
      cursor = list.indexOf(c);
      await this.say(c.title, c.description);
      await this.selectLoop(c.trackId, c);
    }
  }

  // --- settings and calibration ----------------------------------------------------------------------

  private async rhythmSettings(paused = false): Promise<void> {
    const T = RHYTHM_TEXT.settings;
    let cursor = 0;
    for (;;) {
      const s = this.settings.data;
      const items: ChoiceItem[] = [
        { id: 'offset', label: T.offset(formatOffset(s.rhythmOffsetMs)) },
        ...(paused ? [] : [{ id: 'calibrate', label: T.calibrate }]),
        { id: 'speed', label: T.speed(s.noteSpeed) },
        { id: 'effects', label: T.effects(T.effectNames[s.rhythmEffects]) },
        { id: 'music', label: T.music(pct(s.musicVolume)) },
        { id: 'sfx', label: T.sfx(pct(s.sfxVolume)) },
        { id: 'back', label: T.back },
      ];
      const choice = await this.choose(items, T.title, cursor);
      cursor = Math.max(
        0,
        items.findIndex((i) => i.id === choice),
      );
      if (!choice || choice === 'back') return;
      if (choice === 'offset') await this.adjustOffset();
      else if (choice === 'calibrate') await this.calibration();
      else if (choice === 'speed') this.settings.update({ noteSpeed: (s.noteSpeed % 5) + 1 });
      else if (choice === 'effects') {
        const order = ['full', 'reduced', 'off'] as const;
        this.settings.update({
          rhythmEffects: order[(order.indexOf(s.rhythmEffects) + 1) % 3] ?? 'full',
        });
      } else if (choice === 'music') {
        this.settings.update({ musicVolume: step(s.musicVolume) });
        this.clock?.setVolume(this.musicVolume());
      } else if (choice === 'sfx') this.settings.update({ sfxVolume: step(s.sfxVolume) });
    }
  }

  /** "Ajuste de sincronização": < > in steps of 10 ms, A to confirm. */
  private async adjustOffset(): Promise<void> {
    const g = this.add.graphics().setDepth(UI_DEPTH + 10);
    g.fillStyle(RHYTHM_COLORS.background, 0.95).fillRect(80, 80, 240, 70);
    g.fillStyle(LANE_COLORS.up, 1).fillRect(80, 80, 240, 2);
    const title = this.text(200, 88, RHYTHM_TEXT.settings.offset(''), RHYTHM_COLORS.muted)
      .setOrigin(0.5, 0)
      .setDepth(UI_DEPTH + 11);
    const value = this.text(200, 104, '', RHYTHM_COLORS.text)
      .setOrigin(0.5, 0)
      .setScale(2)
      .setDepth(UI_DEPTH + 11);
    const hint = this.text(200, 134, RHYTHM_TEXT.settings.adjustHint, RHYTHM_COLORS.muted)
      .setOrigin(0.5, 0)
      .setDepth(UI_DEPTH + 11);
    let v = this.settings.data.rhythmOffsetMs;
    const draw = () => value.setText(formatOffset(v));
    draw();
    await new Promise<void>((resolve) => {
      const handler: Handler = (b) => {
        if (b === 'left' || b === 'right') {
          v = clampOffset(v + (b === 'left' ? -OFFSET_STEP_MS : OFFSET_STEP_MS));
          draw();
        } else if (b === 'a' || b === 'b') {
          this.pop(handler);
          resolve();
        }
      };
      this.modal.push(handler);
    });
    this.settings.update({ rhythmOffsetMs: v });
    [g, title, value, hint].forEach((o) => o.destroy());
  }

  /** "Calibrar ritmo": a metronome; A on each beat; the median offset. */
  private async calibration(): Promise<void> {
    const T = RHYTHM_TEXT.calibration;
    const out = this.audioOut();
    const tick = this.cache.audio.get(RHYTHM_SOUNDS.tick.key);
    const accent = this.cache.audio.get(RHYTHM_SOUNDS.accent.key);
    if (!out || !tick || !accent || !out.ctx.createBuffer) {
      await this.say(T.title, RHYTHM_TEXT.loadFailed);
      return;
    }
    await this.say(T.title, [...T.intro]);
    for (;;) {
      const interval = beatInterval(CALIBRATION_BPM);
      const beats = CALIBRATION_WARMUP + CALIBRATION_BEATS;
      const durationMs = (beats + 1) * interval;
      const silent = out.ctx.createBuffer(1, Math.ceil((durationMs / 1000) * 22050), 22050);
      const clock = new SongClock(out.ctx, {
        destination: out.destination,
        buffer: silent,
        durationMs,
        volume: 0,
      });
      clock.start(1000);
      const fx = Math.max(0.3, this.settings.data.sfxVolume);
      for (let k = 0; k < beats; k++) clock.schedule(k % 4 === 0 ? accent : tick, k * interval, fx);
      this.clearScreen();
      const g = this.addScreen(this.add.graphics());
      g.fillStyle(RHYTHM_COLORS.background, 0.95).fillRect(0, LANES_TOP, W, H - LANES_TOP);
      this.text(200, LANES_TOP + 10, T.press, RHYTHM_COLORS.text).setOrigin(0.5, 0);
      const pulse = this.addScreen(this.add.circle(200, LANES_TOP + 60, 14, LANE_COLORS.up));
      const counter = this.addScreen(
        this.text(200, LANES_TOP + 90, '', RHYTHM_COLORS.muted).setOrigin(0.5, 0),
      );
      const presses: number[] = [];
      const fxOn = this.settings.data.rhythmEffects !== 'off';
      let lastBeat = -1;
      const timer = this.time.addEvent({
        delay: 16,
        loop: true,
        callback: () => {
          const t = clock.now();
          const beat = Math.floor(t / interval);
          if (t >= 0 && beat > lastBeat && beat < beats) {
            lastBeat = beat;
            if (fxOn) {
              pulse.setScale(1.3);
              this.tweens.add({ targets: pulse, scale: 1, duration: 140 });
            }
            counter.setText(
              beat < CALIBRATION_WARMUP
                ? `Escute... ${CALIBRATION_WARMUP - beat}`
                : `${beat - CALIBRATION_WARMUP + 1} / ${CALIBRATION_BEATS}`,
            );
          }
        },
      });
      await new Promise<void>((resolve) => {
        const handler: Handler = (b) => {
          if (b === 'a') presses.push(clock.now());
          else if (b === 'b') finish();
        };
        const finish = () => {
          this.pop(handler);
          resolve();
        };
        this.modal.push(handler);
        this.time.delayedCall(1000 + beats * interval + 300, finish);
      });
      timer.remove();
      clock.dispose();
      this.clearScreen();
      const offset = calibrate(presses, interval, CALIBRATION_WARMUP);
      if (offset === null) {
        const again = await this.choose(
          [
            { id: 'retry', label: T.retry },
            { id: 'back', label: T.back },
          ],
          T.tooFew,
        );
        if (again === 'retry') continue;
        return;
      }
      const choice = await this.choose(
        [
          { id: 'save', label: T.save },
          { id: 'retry', label: T.retry },
          { id: 'manual', label: T.manual },
          { id: 'back', label: T.back },
        ],
        T.result(formatOffset(offset)),
      );
      if (choice === 'retry') continue;
      if (choice === 'save') {
        this.settings.update({ rhythmOffsetMs: offset });
        await this.say(T.title, T.saved);
      } else if (choice === 'manual') {
        this.settings.update({ rhythmOffsetMs: offset });
        await this.adjustOffset();
      }
      return;
    }
  }

  // --- stage and dancers ----------------------------------------------------------------------------

  private characterIds(): CharacterId[] {
    const venue = venueById(this.launchData?.input?.venueId);
    const ids: CharacterId[] = ['luis', 'babi'];
    if (venue?.stage === 'living_room') ids.push('sirius');
    for (const id of venue?.audience ?? []) if (id in CHARACTERS) ids.push(id as CharacterId);
    return ids;
  }

  private createStage(): void {
    const g = this.add.graphics().setDepth(STAGE_DEPTH);
    const effects = () => this.settings.data.rhythmEffects;
    const cheer = (x: number, y: number) => {
      if (effects() === 'off') return;
      const n = this.text(x, y, '♥', LANE_COLORS.left)
        .setOrigin(0.5)
        .setDepth(DANCER_DEPTH + 5);
      this.tweens.add({
        targets: n,
        y: y - 12,
        alpha: 0,
        duration: 700,
        onComplete: () => n.destroy(),
      });
    };
    if (this.venue.stage === 'living_room') {
      const spots = drawLivingRoom(g, W, LANES_TOP);
      // The record spins on the player.
      const vinyl = this.add
        .graphics({ x: spots.player.x, y: spots.player.y })
        .setDepth(STAGE_DEPTH + 1);
      vinyl
        .fillStyle(0x111014, 1)
        .fillCircle(0, 0, 8)
        .fillStyle(LANE_COLORS.up, 1)
        .fillCircle(0, 0, 3)
        .fillStyle(0xffffff, 0.4)
        .fillRect(2, -6, 2, 2);
      if (effects() !== 'off')
        this.tweens.add({ targets: vinyl, angle: 360, duration: 1800, repeat: -1 });
      // Sirius naps on the sofa (just atmosphere).
      if (this.textures.exists(CHARACTERS.sirius.outfits[0]?.sheet.key ?? '')) {
        const cat = new Character(this, spots.sofa.x, spots.sofa.y, 'sirius', { facing: 'left' });
        cat.setDepth(STAGE_DEPTH + 2);
        (cat.body as Phaser.Physics.Arcade.Body).enable = false;
        const z = this.text(spots.sofa.x + 6, spots.sofa.y - 16, 'z', RHYTHM_COLORS.ink).setDepth(
          STAGE_DEPTH + 3,
        );
        if (effects() !== 'off')
          this.tweens.add({ targets: z, y: z.y - 6, alpha: 0, duration: 1600, repeat: -1 });
      }
    } else {
      const spots = drawUbaCourtyard(g, W, LANES_TOP);
      // String lights: a slow, gentle twinkle (never a flash).
      for (const l of spots.lights) {
        const dot = this.add.rectangle(l.x, l.y, 2, 2, l.color).setDepth(STAGE_DEPTH + 1);
        if (effects() === 'full')
          this.tweens.add({
            targets: dot,
            alpha: 0.5,
            duration: 1200 + ((l.x * 7) % 900),
            yoyo: true,
            repeat: -1,
          });
      }
      // A few patrons dance, clap or cheer at the back (existing sprites, simple loops).
      const spotsX = [56, 86, 312, 344, 250];
      (this.venue.audience ?? []).forEach((id, i) => {
        const x = spotsX[i];
        if (x === undefined || !(id in CHARACTERS)) return;
        const def = CHARACTERS[id as CharacterId];
        if (!this.textures.exists(def.outfits[0]?.sheet.key ?? '')) return;
        const p = new Character(this, x, 94 + (i % 2) * 4, id as CharacterId, { facing: 'down' });
        p.setDepth(DANCER_DEPTH);
        (p.body as Phaser.Physics.Arcade.Body).enable = false;
        this.dancers.push(new Dancer(this, p, { role: 'audience' }, effects, cheer));
      });
    }
    this.stageFx = { effects, cheer };
    this.placeCouple();
  }

  /**
   * Luís in the middle, at 2x; Babi beside him when she dances along. When she is here but
   * Luís dances alone ("Dançar" in the Coleção), she watches from the side and cheers.
   */
  private placeCouple(): void {
    const fx = this.stageFx;
    if (!fx) return;
    const { effects, cheer } = fx;
    for (const d of this.couple) {
      d.destroy();
      d.sprite.destroy();
    }
    this.dancers = this.dancers.filter((d) => !this.couple.includes(d));
    this.couple = [];
    const babiHere =
      this.input0.withBabi && this.textures.exists(CHARACTERS.babi.outfits[0]?.sheet.key ?? '');
    const withBabi = babiHere && this.withBabi;
    const lx = withBabi ? 178 : 200;
    const luis = new Character(this, lx, 112, 'luis', {
      outfit: this.input0.outfit,
      facing: 'down',
    });
    luis.setScale(2).setDepth(DANCER_DEPTH + 2);
    for (const a of luis.accessories)
      luis.setAccessoryVisible(a.id, this.input0.accessories.includes(a.id));
    (luis.body as Phaser.Physics.Arcade.Body).enable = false;
    const vampire = Boolean((luis.outfit as { traits?: { vampire?: boolean } }).traits?.vampire);
    this.couple.push(new Dancer(this, luis, { role: 'player', vampire }, effects, cheer));
    if (babiHere) {
      const babi = new Character(this, withBabi ? 222 : 300, withBabi ? 112 : 106, 'babi', {
        outfit: this.input0.babiOutfit,
        facing: withBabi ? 'down' : 'left',
      });
      babi.setScale(2).setDepth(DANCER_DEPTH + (withBabi ? 2 : 1));
      (babi.body as Phaser.Physics.Arcade.Body).enable = false;
      const role = withBabi ? 'partner' : 'audience';
      this.couple.push(new Dancer(this, babi, { role }, effects, cheer));
    }
    this.dancers.push(...this.couple);
  }

  // --- helpers ---------------------------------------------------------------------------------------

  private text(
    x: number,
    y: number,
    s: string,
    color: number,
    maxWidth?: number,
    maxLines?: number,
  ): Phaser.GameObjects.BitmapText {
    const t = this.add
      .bitmapText(x, y, UI_FONT.key, s, UI_FONT.size)
      .setTint(color)
      .setDepth(SCREEN_DEPTH + 1);
    if (maxWidth) t.setMaxWidth(maxWidth);
    if (maxWidth && maxLines) fitLines(t, s, maxLines);
    this.screen.push(t);
    return t;
  }

  private addScreen<T extends Phaser.GameObjects.GameObject>(o: T): T {
    (o as unknown as { setDepth?: (d: number) => void }).setDepth?.(SCREEN_DEPTH);
    this.screen.push(o);
    return o;
  }

  private clearScreen(): void {
    // HUD texts are owned by the lanes view; everything else on screen is disposable.
    const keep = new Set(this.view?.objects ?? []);
    this.screen = this.screen.filter((o) => {
      if (keep.has(o)) return true;
      o.destroy();
      return false;
    });
  }

  private showCover(rec: RecordDefinition, x: number, y: number): void {
    const key = createCover(this, rec);
    const img = this.addScreen(this.add.image(x, y, key).setOrigin(0));
    img.setDepth(SCREEN_DEPTH + 1);
    if (rec.cover.kind !== 'photo') return;
    const photoKey = ART.coverPhoto(rec.id);
    const place = () => {
      if (!img.active || !this.textures.exists(photoKey)) return;
      const src = this.textures.get(photoKey).getSourceImage() as HTMLImageElement;
      const scale = Math.min(COVER / src.width, COVER / src.height);
      img
        .setTexture(photoKey)
        .setScale(scale)
        .setPosition(x + (COVER - src.width * scale) / 2, y + (COVER - src.height * scale) / 2);
    };
    if (this.textures.exists(photoKey)) place();
    else
      void loadImage(rec.cover.url).then((photo) => {
        if (!photo || !this.sys.isActive()) return;
        if (!this.textures.exists(photoKey)) {
          this.textures.addImage(photoKey, photo);
          this.artKeys.push(photoKey);
        }
        place();
      });
  }

  private save(fn: (d: SaveData) => void, reason: string): void {
    this.store.update((d) => fn(d), { priority: 'important', reason });
  }

  private notify(e: GameplayEvent): void {
    getSession(this)?.gameState.notify(e);
  }

  private stopAllAudio(): void {
    this.perf?.cancel();
    this.clock?.dispose();
    this.clock = null;
    this.stopPreview();
    this.listening?.clock.dispose();
    this.listening = null;
  }

  private createDiagnostics(): void {
    const text = this.add
      .bitmapText(2, 2, UI_FONT.key, '', UI_FONT.size)
      .setTint(0x9cff9c)
      .setDepth(DIAG_DEPTH)
      .setVisible(false);
    this.diag = { text, lastDelta: null, on: false };
  }

  private updateDiagnostics(delta: number): void {
    const d = this.diag;
    if (!d) return;
    const t = this.perf?.songTime ?? this.listening?.clock.now() ?? 0;
    d.text.setText(
      [
        `FPS ${Math.round(this.game.loop.actualFps)}  frame ${delta.toFixed(1)} ms`,
        `áudio ${Math.round(t)} ms  notas ${this.view?.active ?? 0}`,
        `ajuste ${formatOffset(this.settings.data.rhythmOffsetMs)}  último ${d.lastDelta === null ? '-' : `${Math.round(d.lastDelta)} ms`}`,
      ].join('\n'),
    );
  }

  private end(result: MinigameResult<RhythmOutcome>): void {
    if (this.finished) return;
    this.finished = true;
    this.stopAllAudio();
    this.destroyLanes();
    const finish = this.launchData?.finish;
    if (finish) finish(result);
    else this.scene.stop();
  }
}

/** Shortens a wrapped text to `lines` lines, ending it with "..." (long song titles). */
function fitLines(t: Phaser.GameObjects.BitmapText, s: string, lines: number): void {
  const count = () => t.getTextBounds().lines.lengths.length;
  if (count() <= lines) return;
  const words = s.split(' ');
  while (words.length > 1) {
    words.pop();
    t.setText(`${words.join(' ')}...`);
    if (count() <= lines) return;
  }
}
