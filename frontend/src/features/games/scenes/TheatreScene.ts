import Phaser from 'phaser';
import {
  createCharacterAnimations,
  preloadCharacters,
  unloadCharacters,
} from '../characters/assets';
import type { CharacterId } from '../characters/types';
import { Patron } from '../entities/Patron';
import type { Direction, Interaction, Point } from '../overworld/world';
import type { TravelCheck } from '../worldmap/model';
import {
  AUDIENCE_CLAP,
  AUDIENCE_LOOKS,
  DARK,
  ITEM_ICONS,
  LIGHT_KINDS,
  LIGHT_SIZE,
  THEATRE_AUDIO,
  THEATRE_CAST_IDS,
  THEATRE_IMAGES,
  THEATRE_LAYERS,
  THEATRE_MAP,
  THEATRE_SHEETS,
} from '../theatre/assets';
import { DISCOVERIES, SPOTS } from '../discoveries/content';
import { pickAt, type DiscoveryDefinition } from '../discoveries/model';
import { recordShowDiscoveries } from '../discoveries/theatre';
import {
  BLUFF,
  END_CARD,
  ENDINGS,
  EVIDENCE,
  HERO_NAMES,
  IDENTITY,
  MIRROR,
  MISSION_TITLE,
  MY_NAME,
  PROPS,
  REBELLION,
  SPEAKER_NAMES,
  STAGE,
  TALKS,
  TALK_GIVES,
  THEATRE_SCENE,
  TRAGEDY,
  TRIAL_OPENING,
  TRIAL_ROUNDS,
  TRIAL_UI,
  type Beat,
  type Cue,
  type EndingId,
  type EvidenceId,
  type Speaker,
  type TrialRound,
} from '../theatre/content';
import {
  Trial,
  BLUFF_ROUND,
  collectEvidence,
  endingFor,
  ensureAttempt,
  finishShow,
  hasEvidence,
  menace,
  nextTalk,
  type IdentityOption,
  type TheatreReturn,
} from '../theatre/model';
import {
  CaseFileView,
  Nameplate,
  contradictionBurst,
  endCard,
  itemCard,
  portraitView,
  titleCard,
} from '../theatre/views';
import { UI_DEPTH } from '../overworld/ui';
import type { ButtonName } from '../cooking/types';
import { getProperty } from '../core/tiled';
import type { Actor } from './ExplorationScene';
import { HomeScene, TILE } from './HomeScene';
import { KISS_LESTAT } from '../affection/content';
import { cycleLine } from '../uba/model';
import { LESTAT_TALK, MOMENTS } from '../expression/content';
import { allTagged, type MomentOption } from '../expression/model';

type CastId = 'claudia' | 'madeleine' | 'santiago' | 'armand' | 'lestat';
const CAST_IDS: readonly CastId[] = ['claudia', 'madeleine', 'santiago', 'armand', 'lestat'];
type Mode = 'explore' | 'trial' | 'escape' | 'walkout' | 'done';
/** What the trial's menus return when ▲ is held (their pause). */
const TRIAL_PAUSE = 'pause';

interface StagePoint extends Point {
  facing: Direction;
}

interface Glow {
  image: Phaser.GameObjects.Image;
  alpha: number;
  stage: boolean;
}

/** Above the map, characters and roof; under the prompt and the UI. */
const DARK_DEPTH = 100;
const GLOW_DEPTH = 110;
const SPOT_DEPTH = 115;
const CURTAIN_DEPTH = 90;
const BUBBLE_DEPTH = 130;
function hurryLine(): string {
  const b = REBELLION.hurry[0];
  return b && 'text' in b ? (b.text ?? '') : '';
}

/** Where the show sends Luís back when it does not know where he came from (a dev link). */
const FALLBACK_RETURN = { scene: 'uba_taverna', spawn: 'courtyard' } as const;

/**
 * The Théâtre des Vampires (`theatre_vampires`), the secret mission "Entrevista com Luís, o
 * Vampiro" (docs/theatre.md). One map: the dressing rooms, the backstage, the stage and the
 * stalls. Luís is Louis here (sprite and name); the evidence of this visit is in the save
 * (theatre/model.ts), and the trial, the escape and the walk out are staged on the same map.
 * Nothing of the visit is kept except the ending and the rewards.
 */
export class TheatreScene extends HomeScene {
  private cast = new Map<CastId, Patron<CastId>>();
  /** Kisses for Lestat this visit (his answers take turns, affection/content.ts). */
  private lestatKisses = 0;
  private points = new Map<string, StagePoint>();
  private glows: Glow[] = [];
  private dark!: Phaser.GameObjects.Rectangle;
  private spot: Phaser.GameObjects.Image | null = null;
  private spectators: Phaser.GameObjects.Sprite[] = [];
  private music: Phaser.Sound.BaseSound | null = null;
  private nameplate: Nameplate | null = null;
  private curtains: Phaser.GameObjects.Image[] = [];
  private heroName: string = HERO_NAMES.role;
  private mode: Mode = 'explore';
  private trial: Trial | null = null;
  /** Where the hero walked (for followers in the escape and the walk out). */
  private trail: Point[] = [];
  private followers: { patron: Patron<CastId>; gap: number }[] = [];
  private timers: Phaser.Time.TimerEvent[] = [];
  private walkout = { startY: 0, endY: 0, line: 0, hinted: 0, frozen: new Set<string>() };
  private colliders: Phaser.Physics.Arcade.Collider[] = [];

  constructor() {
    super({
      key: THEATRE_SCENE,
      map: THEATRE_MAP,
      layers: { collisions: 'Collisions', belowPlayer: 'Decorations' },
      objectLayers: {
        locations: 'Areas',
        interactive: 'Interactive',
        entrances: 'Entrances',
        transitions: 'Transitions',
        spawns: 'Spawns',
      },
      defaultSpawn: 'entrance',
      bigBanners: false,
      landmarks: false,
    });
  }

  protected override preloadExtra(): void {
    this.loadFxSheet();
    preloadCharacters(this, THEATRE_CAST_IDS);
    const { audience } = THEATRE_SHEETS;
    if (!this.textures.exists(audience.key)) {
      this.load.spritesheet(audience.key, audience.url, {
        frameWidth: audience.frameWidth,
        frameHeight: audience.frameHeight,
      });
    }
    for (const image of Object.values(THEATRE_IMAGES)) {
      if (!this.textures.exists(image.key)) this.load.image(image.key, image.url);
    }
    for (const sound of Object.values(THEATRE_AUDIO)) {
      if (!this.cache.audio.exists(sound.key)) this.load.audio(sound.key, sound.url);
    }
  }

  protected override createContent(): void {
    this.setupHome();
    this.resetState();
    createCharacterAnimations(this, THEATRE_CAST_IDS);
    const now = new Date().toISOString();
    this.save.update((d) => void ensureAttempt(d, now), { reason: 'theatre_visit' });
    this.devEvidence();

    // Luís is Louis in here: the sprite and the name. Never saved (persistPlayer is off).
    this.hero.setOutfit('louis');
    this.nameplate = new Nameplate(this, this.heroName);

    for (const o of this.tiled.objects(THEATRE_LAYERS.stage)) {
      const facing = getProperty(o, 'facing');
      this.points.set(o.name, {
        x: o.x ?? 0,
        y: o.y ?? 0,
        facing: (typeof facing === 'string' ? facing : 'down') as Direction,
      });
    }
    this.createLighting();
    this.createCast();
    this.actors = [...this.cast.values()] as Actor[];
    this.startMusic(0.35);
    this.applyMenace();

    if (this.entry.curtain) this.run(() => this.opening());
    else this.showBanner('Théâtre des Vampires', 'Camarim', false);
  }

  private resetState(): void {
    this.cast = new Map();
    this.points = new Map();
    this.glows = [];
    this.spot = null;
    this.spectators = [];
    this.music = null;
    this.curtains = [];
    this.heroName = HERO_NAMES.role;
    this.mode = 'explore';
    this.trial = null;
    this.trail = [];
    this.followers = [];
    this.timers = [];
    this.walkout = { startY: 0, endY: 0, line: 0, hinted: 0, frozen: new Set() };
    this.colliders = [];
  }

  /** Dev (`?map=theatre_vampires&evidence=all` or `evidence=roteiro,chave_emergencia`). */
  private devEvidence(): void {
    if (!import.meta.env.DEV) return;
    const raw = new URLSearchParams(window.location.search).get('evidence');
    if (!raw) return;
    const ids = (raw === 'all' ? Object.keys(EVIDENCE) : raw.split(',')).filter(
      (id): id is EvidenceId => id in EVIDENCE,
    );
    this.save.update((d) => ids.forEach((id) => collectEvidence(d, id)), { reason: 'dev' });
  }

  // --- the house --------------------------------------------------------------------------------

  private createLighting(): void {
    const { widthInPixels: w, heightInPixels: h } = this.tiled.map;
    this.dark = this.add
      .rectangle(0, 0, w, h, DARK.color, DARK.calm)
      .setOrigin(0)
      .setDepth(DARK_DEPTH);
    for (const o of this.tiled.objects(THEATRE_LAYERS.lighting)) {
      const kind = getProperty(o, 'kind');
      const style = LIGHT_KINDS[typeof kind === 'string' ? kind : ''];
      if (!style) continue;
      const image = this.add
        .image(o.x ?? 0, o.y ?? 0, THEATRE_IMAGES.light.key)
        .setScale((style.radius * 2) / LIGHT_SIZE)
        .setTint(style.color)
        .setAlpha(style.alpha)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(GLOW_DEPTH);
      this.glows.push({ image, alpha: style.alpha, stage: style.stage === true });
      // Candles breathe a little.
      if (!style.stage) {
        this.tweens.add({
          targets: image,
          alpha: style.alpha * 0.75,
          duration: Phaser.Math.Between(500, 900),
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
      }
    }
  }

  /** The theatre darkens and reddens as Luís finds out what is going on. */
  private applyMenace(): void {
    const m = menace(this.save.data.theatre.attempt?.evidence ?? []);
    const alpha = DARK.calm + (DARK.menacing - DARK.calm) * m;
    this.tweens.add({ targets: this.dark, fillAlpha: alpha, duration: 900 });
    this.dark.setFillStyle(m > 0.6 ? 0x1c040a : DARK.color, this.dark.fillAlpha);
  }

  private createCast(): void {
    for (const o of this.tiled.objects(THEATRE_LAYERS.npcs)) {
      const id = o.name as CastId;
      if (!CAST_IDS.includes(id)) continue;
      const prop = (name: string) => getProperty(o, name);
      const patron = new Patron<CastId>(
        this,
        {
          id,
          characterId: prop('characterId') as CharacterId,
          role: id,
          facing: (prop('facing') as Direction | undefined) ?? 'down',
          pose: 'stand',
          route: '',
          x: o.x ?? 0,
          y: o.y ?? 0,
        },
        this.nav,
      );
      patron.sprite.depthBase = this.characterDepth;
      this.colliders.push(this.physics.add.collider(this.hero, patron.sprite));
      this.cast.set(id, patron);
    }
  }

  private member(id: CastId): Patron<CastId> {
    const p = this.cast.get(id);
    if (!p) throw new Error(`theatre: no ${id} on the map`);
    return p;
  }

  private point(name: string): StagePoint {
    const p = this.points.get(name);
    if (!p) throw new Error(`theatre: no stage point ${name}`);
    return p;
  }

  private startMusic(volume: number): void {
    if (!this.cache.audio.exists(THEATRE_AUDIO.music.key)) return;
    try {
      this.music = this.sound.add(THEATRE_AUDIO.music.key, {
        loop: true,
        volume: volume * this.settings.data.musicVolume,
      });
      this.music.play();
    } catch {
      this.music = null;
    }
  }

  private setMusic(volume: number, rate = 1): void {
    const m = this.music as
      (Phaser.Sound.BaseSound & { setVolume?(v: number): void; setRate?(r: number): void }) | null;
    m?.setVolume?.(volume * this.settings.data.musicVolume);
    m?.setRate?.(rate);
  }

  private sfx(key: keyof typeof THEATRE_AUDIO, volume = 0.8): void {
    this.gameAudio.playEffect(THEATRE_AUDIO[key].key, volume);
  }

  // --- base-class hooks -------------------------------------------------------------------------

  /** Louis's coat is the show's, not Luís's: nothing about the player is saved in here. */
  protected override persistPlayer(): void {}

  /** No chapters, calls or epilogues inside the show. */
  protected override storyBeat(): (() => Promise<void>) | null {
    return null;
  }

  /** No fast travel out of the theatre: the doors open after the final. */
  /** Titles wait for the way out (finishShow's reward cards come first, on the map). */
  protected override celebratesTitles(): boolean {
    return false;
  }

  /** Louis carries no leaf sword: hidden here, and BMO → Itens cannot equip it. */
  protected override carriesLeafSword(): boolean {
    return false;
  }

  protected override canTravel(): TravelCheck {
    return { ok: false, reason: 'busy' };
  }

  protected override onLeave(): void {
    this.timers.forEach((t) => t.remove());
    this.timers = [];
    this.music?.stop();
    this.music?.destroy();
    this.music = null;
    this.nameplate?.destroy();
    this.nameplate = null;
    this.cast.forEach((p) => p.destroy());
    this.cast = new Map();
    super.onLeave();
    this.unloadAssets();
  }

  private unloadAssets(): void {
    const game = this.game;
    game.events.once(Phaser.Core.Events.POST_STEP, () => {
      if (this.scene.isActive()) return;
      unloadCharacters(
        this,
        THEATRE_CAST_IDS.filter((id) => id !== 'uba_lestat'),
      );
      const keys = [
        THEATRE_SHEETS.audience.key,
        ...Object.values(THEATRE_IMAGES).map((i) => i.key),
        ...THEATRE_MAP.tilesets.map((t) => t.key),
      ];
      for (const key of keys) if (game.textures.exists(key)) game.textures.remove(key);
      for (const { key } of Object.values(THEATRE_AUDIO)) {
        game.sound.removeByKey(key);
        game.cache.audio.remove(key);
      }
    });
  }

  override update(time: number, delta: number): void {
    super.update(time, delta);
    if (!this.hero) return;
    if (this.mode === 'escape' || this.mode === 'walkout') this.updateFollowers();
    if (this.mode === 'escape' && !this.isBusy) this.checkEscape();
    if (this.mode === 'walkout' && !this.isBusy) this.updateWalkout();
  }

  // --- talking -----------------------------------------------------------------------------------

  private nameOf(who: Speaker): string {
    return who === 'luis' ? this.heroName : SPEAKER_NAMES[who];
  }

  private castOf(who: Speaker): Patron<CastId> | null {
    return who === 'luis' || who === 'babi' || who === 'narrator' || who === 'bmo'
      ? null
      : (this.cast.get(who) ?? null);
  }

  /** Plays a script: lines (with the spotlight on the speaker during the trial) and cues. */
  private async play(beats: readonly Beat[]): Promise<void> {
    for (const beat of beats) {
      if ('cue' in beat) {
        await this.playCue(beat.cue, beat.text);
        continue;
      }
      if (this.mode === 'trial') this.spotOn(beat.who);
      await this.say(this.nameOf(beat.who), beat.text);
    }
  }

  private async playCue(cue: Cue, text?: string): Promise<void> {
    switch (cue) {
      case 'laugh':
        this.sfx('laugh', 0.7);
        this.audienceBounce(2, 70);
        break;
      case 'boo':
        this.sfx('boo', 0.7);
        this.audienceBounce(1, 160);
        break;
      case 'murmur':
        this.sfx('murmur', 0.5);
        break;
      case 'applause':
        this.sfx('applause', 0.7);
        this.audienceClap(2400);
        break;
      case 'silence':
        this.setMusic(0.05);
        await this.wait(1200);
        break;
      case 'clap_one': {
        this.sfx('clap', 0.8);
        const one = this.spectators[Math.floor(this.spectators.length / 2)];
        if (one) this.clapOne(one, 1500);
        break;
      }
      case 'hold_hands': {
        const c = this.cast.get('claudia');
        const m = this.cast.get('madeleine');
        if (c && m) {
          c.sprite.stopAndFace(m.sprite.x < c.sprite.x ? 'left' : 'right');
          m.sprite.stopAndFace(c.sprite.x < m.sprite.x ? 'left' : 'right');
          this.fx.float('heart', (c.sprite.x + m.sprite.x) / 2, c.sprite.y - 26, { rise: 10 });
        }
        break;
      }
      case 'lights_flicker':
        await this.flicker(900);
        break;
    }
    if (text) await this.say(SPEAKER_NAMES.narrator, text);
    else await this.wait(700);
    if (cue === 'silence') this.setMusic(0.3);
  }

  /** The cast, so A in front of one of them talks (`this.actors` only moves them). */
  protected override interactiveActors(): Actor[] {
    return this.mode === 'explore' ? ([...this.cast.values()] as Actor[]) : [];
  }

  protected override async interactWithActor(actor: Actor): Promise<void> {
    if (this.mode !== 'explore') return;
    const entry = [...this.cast.entries()].find(([, p]) => p === actor);
    if (!entry) return;
    const [id, patron] = entry;
    patron.hold(this.hero);
    const talks = TALKS[id];
    let n = 0;
    const raw = this.save.data.theatre.attempt?.talks[id] ?? 0;
    this.save.update((d) => void (n = nextTalk(d, id, talks.length)), { reason: 'theatre_talk' });
    // Madeleine's first talk gives her letter. If the game closed during it (the talk was
    // already counted), that talk plays again and the letter is given, not lost for the visit.
    const gift = TALK_GIVES[id];
    const owesGift = gift !== undefined && !hasEvidence(this.save.data, gift);
    if (id === 'lestat' && raw === LESTAT_TALK.talkIndex) await this.lestatConversation();
    else await this.play(talks[owesGift ? 0 : n] ?? []);
    if (gift && owesGift) await this.collect(gift);
    if (id === 'lestat') await this.offerKiss(patron);
    patron.release();
    const home = this.tiled.objects(THEATRE_LAYERS.npcs).find((o) => o.name === id);
    const facing = home ? getProperty(home, 'facing') : undefined;
    if (typeof facing === 'string') patron.sprite.stopAndFace(facing as Direction);
  }

  /** After a talk with Lestat: "Beijar" (docs/affection.md) or goodbye, as at the UBA. */
  private async offerKiss(lestat: Patron<CastId>): Promise<void> {
    const pick = await this.choose(
      [
        { id: 'kiss', label: KISS_LESTAT.option },
        { id: 'bye', label: KISS_LESTAT.later },
      ],
      { title: SPEAKER_NAMES.lestat },
    );
    if (pick !== 'kiss') return;
    await this.kiss(lestat.sprite);
    this.fx.float('sparkle', lestat.sprite.x + 8, lestat.sprite.y - 14, { rise: 8 });
    await this.say(SPEAKER_NAMES.narrator, KISS_LESTAT.narration);
    await this.say(SPEAKER_NAMES.lestat, cycleLine(KISS_LESTAT.lines, this.lestatKisses++));
  }

  /**
   * The third talk with Lestat in a visit (after the owner's two): how Louis answers is the
   * player's. Only if both answers of this talk were dramatic, Lestat remarks on it. Nothing
   * is saved and nothing reaches the trial.
   */
  private async lestatConversation(): Promise<void> {
    const picks: (MomentOption | null)[] = [];
    for (const id of LESTAT_TALK.moments) {
      const moment = MOMENTS[id];
      if (moment) picks.push(await this.expressive(moment));
    }
    if (allTagged(picks, LESTAT_TALK.tag)) {
      await this.say(SPEAKER_NAMES.lestat, [...LESTAT_TALK.callback]);
    }
  }

  // --- exploring -------------------------------------------------------------------------------

  protected override async interact(interaction: Interaction): Promise<void> {
    if (this.mode !== 'explore') return;
    const v = interaction.variant ?? '';
    switch (interaction.id) {
      case 'theatre_mirror':
        return this.mirror();
      case 'theatre_evidence':
        if (v in EVIDENCE) {
          const id = v as EvidenceId;
          if (hasEvidence(this.save.data, id)) {
            await this.say(interaction.name, interaction.pages[0] ?? '');
            return;
          }
          // The letter is Madeleine's to give.
          if (id === 'carta_madeleine') return;
          return this.collect(id);
        }
        return;
      case 'theatre_prop':
        return this.play(PROPS[v] ?? []);
      case 'theatre_emergency':
        return this.play(
          hasEvidence(this.save.data, 'chave_emergencia')
            ? (PROPS.emergency_key ?? [])
            : (PROPS.emergency_locked ?? []),
        );
      case 'theatre_main_doors':
        return this.play(PROPS.main_doors ?? []);
      case 'theatre_stage':
        return this.stage();
      default:
        return super.interact(interaction);
    }
  }

  /** The curtain rises on Luís in the dressing room (Lestat's invitation at the UBA). */
  private async opening(): Promise<void> {
    const cam = this.cameras.main;
    const black = this.add
      .rectangle(0, 0, 400, 240, 0x000000, 1)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(UI_DEPTH - 1);
    this.sfx('applause', 0.6);
    await this.wait(900);
    this.sfx('curtain', 0.8);
    this.tweens.add({ targets: black, alpha: 0, duration: 1600, ease: 'Sine.easeInOut' });
    await this.wait(1700);
    black.destroy();
    cam.flash(120, 40, 10, 16);
    this.showBanner('Théâtre des Vampires', 'Camarim', false);
  }

  private async mirror(): Promise<void> {
    const attempt = this.save.data.theatre.attempt;
    if (attempt?.mirror) {
      await this.play(MIRROR.again);
      await this.mirrorDiscovery();
      return;
    }
    this.hero.stopAndFace('up');
    await this.play(MIRROR.lines);
    this.save.update(
      (d) => {
        if (d.theatre.attempt) d.theatre.attempt.mirror = true;
      },
      { reason: 'theatre_mirror' },
    );
    this.sfx('sting', 0.4);
    const card = titleCard(this, MISSION_TITLE.title, MISSION_TITLE.subtitle);
    await this.wait(1200);
    await this.waitForButton(['a', 'b'] as ButtonName[]);
    this.tweens.add({ targets: card, alpha: 0, duration: 400, onComplete: () => card.destroy() });
    await this.wait(400);
    await this.mirrorDiscovery();
  }

  /** A book read at the UNESP library changes what Luís sees here (docs/discoveries.md). */
  private async mirrorDiscovery(): Promise<void> {
    await this.discoveryAt(SPOTS.theatreMirror, {
      names: { luis: this.heroName, bmo: SPEAKER_NAMES.bmo },
    });
  }

  /** Finds a piece of evidence: the card, the text, Luís's comment, the theatre darkens. */
  private async collect(id: EvidenceId): Promise<void> {
    const e = EVIDENCE[id];
    this.save.update((d) => void collectEvidence(d, id), {
      priority: 'important',
      reason: 'theatre_evidence',
    });
    this.sfx('clap', 0.25);
    this.fx.float('sparkle', this.hero.x, this.hero.y - 28, { rise: 10 });
    if (id === 'retrato_louis') {
      const view = portraitView(this);
      await this.wait(500);
      await this.waitForButton(['a', 'b'] as ButtonName[]);
      view.destroy();
    }
    const card = itemCard(
      this,
      e.optional ? 'Objeto encontrado' : 'Evidência encontrada',
      e.icon,
      e.name,
      e.description,
    );
    await this.wait(300);
    await this.waitForButton(['a', 'b'] as ButtonName[]);
    card.destroy();
    if (e.reading) await this.say(e.name, e.reading);
    await this.play(e.found);
    this.applyMenace();
  }

  // --- the trial -------------------------------------------------------------------------------

  private async stage(): Promise<void> {
    await this.say(SPEAKER_NAMES.narrator, STAGE.confirm);
    const pick = await this.choose(
      [
        { id: 'explore', label: STAGE.keepExploring },
        { id: 'begin', label: STAGE.begin },
      ],
      { title: 'Palco' },
    );
    if (pick !== 'begin') return;
    await this.runTrial();
  }

  private async runTrial(): Promise<void> {
    const evidence = [...(this.save.data.theatre.attempt?.evidence ?? [])];
    const trial = new Trial(evidence);
    this.trial = trial;
    await this.setTheStage();
    this.mode = 'trial';
    await this.play(TRIAL_OPENING);
    for (const [i, round] of TRIAL_ROUNDS.entries()) await this.trialRound(trial, round, i + 1);
    await this.identity(trial);
  }

  /** Curtains closed, lights down, everyone to their marks, the house fills, curtains open. */
  private async setTheStage(): Promise<void> {
    const cam = this.cameras.main;
    this.hero.walk(null);
    await this.fadeBlack(500);
    this.colliders.forEach((c) => (c.active = false));
    const marks: [CastId, string][] = [
      ['claudia', 'trial_claudia'],
      ['madeleine', 'trial_madeleine'],
      ['santiago', 'trial_santiago'],
      ['lestat', 'trial_lestat'],
      ['armand', 'trial_armand'],
    ];
    for (const [id, mark] of marks) this.placeAt(this.member(id), this.point(mark));
    const luis = this.point('trial_luis');
    this.hero.setPosition(luis.x, luis.y);
    this.hero.stopAndFace(luis.facing);
    this.fillAudience();
    cam.stopFollow();
    const centre = this.point('curtain_centre');
    // The stage and the first rows of the audience.
    cam.centerOn(centre.x, centre.y + 40);
    this.createCurtains(true);
    this.setMusic(0.25);
    this.tweens.add({ targets: this.dark, fillAlpha: 0.72, duration: 400 });
    for (const g of this.glows) g.image.setAlpha(g.stage ? g.alpha * 1.4 : g.alpha * 0.4);
    this.spot = this.add
      .image(luis.x, luis.y - 10, THEATRE_IMAGES.light.key)
      .setScale(1.1)
      .setTint(0xfff2d0)
      .setAlpha(0.55)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(SPOT_DEPTH);
    await this.fadeIn(500);
    await this.wait(400);
    await this.moveCurtains(false);
  }

  private placeAt(p: Patron<CastId>, at: StagePoint): void {
    p.hold();
    p.sprite.setPosition(at.x, at.y);
    p.sprite.stopAndFace(at.facing);
  }

  /** Moves the spotlight onto whoever speaks. */
  private spotOn(who: Speaker): void {
    if (!this.spot) return;
    const p = who === 'luis' ? this.hero : this.castOf(who)?.sprite;
    if (!p) return;
    this.tweens.add({
      targets: this.spot,
      x: p.x,
      y: p.y - 10,
      duration: 220,
      ease: 'Sine.easeOut',
    });
  }

  /**
   * Holding ▲ at the trial's menus: a pause (Continuar, Configurações, Voltar ao menu
   * principal). The trial is not saved mid-way: leaving asks first, and "Continuar" on the
   * title brings Luís back to the theatre before the show, with the evidence he found (as
   * when the game closes mid-trial). B still replays the testimony.
   */
  private async trialPause(): Promise<void> {
    const left = await this.pauseMenu({ midScene: { confirm: TRIAL_UI.leaveConfirm } });
    // The scene is closing: the trial stops here, nothing after this line runs.
    if (left) await new Promise<never>(() => {});
  }

  private async trialRound(trial: Trial, round: TrialRound, n: number): Promise<void> {
    this.showBanner(round.title, TRIAL_UI.round(n), false);
    await this.wait(600);
    await this.play(round.testimony);
    let cursor = 0;
    for (;;) {
      // An extra question another system opened (the Carta da Desconfiança), once per trial.
      const extra = round.id === BLUFF_ROUND && !trial.bluffRecognized ? this.bluffOption() : null;
      const items = [
        { id: 'present', label: TRIAL_UI.present },
        { id: 'question', label: TRIAL_UI.question },
        ...(extra ? [{ id: 'bluff', label: extra.label ?? extra.id }] : []),
        { id: 'again', label: TRIAL_UI.testimony },
        { id: 'silent', label: TRIAL_UI.silent },
      ];
      const pick = await this.choose(items, {
        title: TRIAL_UI.round(n),
        cursor,
        startId: TRIAL_PAUSE,
      });
      if (pick === TRIAL_PAUSE) {
        await this.trialPause();
        continue;
      }
      cursor = Math.max(
        0,
        items.findIndex((i) => i.id === pick),
      );
      if (pick === 'question') {
        trial.press(round);
        await this.play(round.press);
        continue;
      }
      if (pick === 'bluff' && extra) {
        trial.recognizeBluff(round);
        await this.play(extra.lines.map((l) => ({ who: l.who as Speaker, text: l.text })));
        await this.play(trial.caseFile.includes(round.answer) ? BLUFF.withList : BLUFF.withoutList);
        // The option leaves the menu: the cursor stays on a real one.
        cursor = 0;
        continue;
      }
      if (pick === 'again' || pick === null) {
        await this.play(round.testimony);
        continue;
      }
      if (pick === 'silent') {
        trial.present(round, null);
        await this.play(round.silent);
        return;
      }
      const view = new CaseFileView(this, trial.caseFile);
      const id = await view.choose((buttons) => this.waitForButton(buttons as ButtonName[]));
      if (!id) continue;
      this.spotOn('luis');
      const result = trial.present(round, id);
      if (result === 'correct') {
        this.sfx('sting', 0.8);
        await contradictionBurst(this);
        await this.play(round.correct);
      } else {
        await this.play(round.wrong);
      }
      return;
    }
  }

  /** The Carta da Desconfiança's question in round 2, when Luís carries the Carta. */
  private bluffOption(): DiscoveryDefinition | null {
    return pickAt(DISCOVERIES, this.save.data, SPOTS.theatreArmand, {
      scene: THEATRE_SCENE,
      outfit: 'louis',
    });
  }

  /** Round 5: Lestat comes closer. Who is Luís? */
  private async identity(trial: Trial): Promise<void> {
    const lestat = this.member('lestat');
    const close = this.point('lestat_close');
    this.spotOn('lestat');
    await lestat.walkTo(close, close.facing);
    this.spotOn('lestat');
    this.setMusic(0.15);
    await this.play(IDENTITY.opening);
    if (trial.bluffRecognized) await this.play(BLUFF.identity);
    // After a portrait, a page or a hesitation the menu comes back with the cursor where it
    // was (not on "Aceitar", which ends the play at once).
    let cursor = 0;
    for (;;) {
      const options = trial.identityOptions();
      const pick = (await this.choose(
        options.map((o) => ({ id: o, label: IDENTITY.options[o] })),
        {
          title: IDENTITY.title,
          cursor: Math.min(cursor, options.length - 1),
          startId: TRIAL_PAUSE,
        },
      )) as IdentityOption | typeof TRIAL_PAUSE | null;
      if (pick === TRIAL_PAUSE) {
        await this.trialPause();
        continue;
      }
      if (!pick) continue;
      cursor = options.indexOf(pick);
      const outcome = trial.choose(pick);
      if (pick === 'portrait') {
        const view = portraitView(this);
        await this.wait(400);
        await this.waitForButton(['a', 'b'] as ButtonName[]);
        view.destroy();
        await this.play(IDENTITY.portrait);
        continue;
      }
      if (pick === 'page') {
        await this.play(IDENTITY.page);
        continue;
      }
      if (outcome === 'unsure') {
        await this.play(IDENTITY.leaveUnsure);
        continue;
      }
      if (pick === 'accept') {
        await this.play(IDENTITY.accept);
        await this.tragedy();
        return;
      }
      if (pick === 'leave') {
        await this.myName();
        return;
      }
      await this.defend(trial);
      return;
    }
  }

  private async defend(trial: Trial): Promise<void> {
    const defense = trial.defense();
    if (defense === 'no_support') {
      await this.play(TRAGEDY.noSupport);
      await this.tragedy();
      return;
    }
    await this.play(REBELLION.uprising);
    const items = [
      ...(defense === 'key' ? [{ id: 'key', label: REBELLION.options.key }] : []),
      { id: 'none', label: REBELLION.options.none },
    ];
    let pick: string | null;
    while (
      (pick = await this.choose(items, { title: SPEAKER_NAMES.claudia, startId: TRIAL_PAUSE })) ===
      TRIAL_PAUSE
    )
      await this.trialPause();
    trial.decisions.push(`plano:${pick ?? 'none'}`);
    if (endingFor(trial, 'defend', pick === 'key') === 'rebeliao') {
      await this.play(REBELLION.key);
      await this.rebellion();
      return;
    }
    await this.play(TRAGEDY.noPlan);
    await this.tragedy();
  }

  // --- Final I: the tragedy ---------------------------------------------------------------------

  private async tragedy(): Promise<void> {
    await this.play(TRAGEDY.scene);
    // The curtains close on the sentence; Luís and Lestat stay out front.
    const lestat = this.member('lestat');
    const front = this.point('tragedy_lestat');
    this.spot?.setVisible(false);
    await this.moveCurtains(true);
    const apronY = 19 * TILE + TILE - 2;
    this.hero.setPosition(this.point('trial_luis').x, apronY);
    this.hero.stopAndFace('right');
    lestat.sprite.setPosition(front.x + 8, apronY);
    lestat.sprite.stopAndFace('left');
    this.hero.depthBase = CURTAIN_DEPTH + 1;
    lestat.sprite.depthBase = CURTAIN_DEPTH + 1;
    this.setMusic(0.12, 0.85);
    await this.wait(600);
    this.mode = 'done';
    await this.play(TRAGEDY.after);
    await this.finish('tragedia');
  }

  // --- Final II: the rebellion -------------------------------------------------------------------

  private async rebellion(): Promise<void> {
    this.spot?.destroy();
    this.spot = null;
    this.clearCurtains();
    this.audienceStand();
    await this.play(REBELLION.run);
    // Claudia and Madeleine run behind Luís; Santiago and Armand pace; lights flicker.
    this.trail = [];
    this.followers = [
      { patron: this.member('claudia'), gap: 14 },
      { patron: this.member('madeleine'), gap: 26 },
    ];
    this.cameras.main.startFollow(this.hero, true, 0.2, 0.2);
    this.mode = 'escape';
    this.timers.push(
      this.time.addEvent({ delay: 260, loop: true, callback: () => this.flickerOnce() }),
      this.time.addEvent({
        delay: 1800,
        loop: true,
        callback: () => {
          const s = this.member('santiago');
          const lines = REBELLION.shouts;
          this.bubble(
            s.sprite.x,
            s.sprite.y - 30,
            lines[Phaser.Math.Between(0, lines.length - 1)] ?? '',
          );
          for (const id of ['santiago', 'armand'] as const) {
            const p = this.member(id);
            const to = this.points.get(
              Phaser.Utils.Array.GetRandom([
                'trial_luis',
                'trial_claudia',
                'trial_lestat',
                'curtain_centre',
              ]),
            );
            if (to) void p.walkTo({ x: to.x + Phaser.Math.Between(-20, 20), y: to.y });
          }
        },
      }),
    );
  }

  private checkEscape(): void {
    const door = this.point('escape_door');
    if (Math.hypot(this.hero.x - door.x, this.hero.y - door.y) < 22) {
      this.mode = 'done';
      this.run(() => this.escapeEnd());
      return;
    }
    // Into the stalls: Claudia calls him back (a bubble, never a stop).
    if (this.hero.y > 21 * TILE && this.time.now - this.walkout.hinted > 5000) {
      this.walkout.hinted = this.time.now;
      const c = this.member('claudia');
      this.bubble(c.sprite.x, c.sprite.y - 30, hurryLine());
    }
  }

  private async escapeEnd(): Promise<void> {
    this.hero.walk(null);
    this.followers = [];
    this.timers.forEach((t) => t.remove());
    this.timers = [];
    this.tweens.add({ targets: this.dark, fillAlpha: 0.6, duration: 300 });
    const c = this.member('claudia');
    const m = this.member('madeleine');
    const l = this.member('lestat');
    this.placeAt(c, this.point('escape_claudia'));
    this.placeAt(m, this.point('escape_madeleine'));
    c.sprite.stopAndFace('left');
    m.sprite.stopAndFace('left');
    this.hero.stopAndFace('left');
    this.sfx('clap', 0.3);
    await this.play(REBELLION.exit);
    const at = this.point('escape_lestat');
    l.sprite.setPosition(at.x, at.y).setAlpha(0);
    l.sprite.stopAndFace('right');
    this.tweens.add({ targets: l.sprite, alpha: 1, duration: 500 });
    this.hero.stopAndFace('left');
    await this.wait(500);
    await this.play(REBELLION.lestat);
    // The door opens; the two leave together.
    this.sfx('curtain', 0.4);
    this.cameras.main.flash(200, 200, 230, 255);
    for (const p of [c, m]) {
      this.tweens.add({ targets: p.sprite, x: p.sprite.x + 18, alpha: 0, duration: 900 });
    }
    await this.wait(900);
    await this.play(REBELLION.leave);
    await this.finish('rebeliao');
  }

  // --- Final III: Meu nome é Luís ----------------------------------------------------------------

  private async myName(): Promise<void> {
    await this.play(MY_NAME.refusal);
    this.spot?.destroy();
    this.spot = null;
    this.clearCurtains();
    // Everyone keeps "acting" for a while, then stops; Lestat follows Luís.
    const exit = this.point('exit_doors');
    this.walkout = { startY: this.hero.y, endY: exit.y, line: 0, hinted: 0, frozen: new Set() };
    this.trail = [];
    this.followers = [{ patron: this.member('lestat'), gap: 22 }];
    this.cameras.main.startFollow(this.hero, true, 0.2, 0.2);
    for (const s of this.spectators) {
      this.tweens.add({
        targets: s,
        y: s.y - 1,
        duration: Phaser.Math.Between(300, 600),
        yoyo: true,
        repeat: -1,
      });
    }
    this.mode = 'walkout';
    this.timers.push(
      this.time.addEvent({
        delay: 1500,
        loop: true,
        callback: () => {
          const s = this.member('santiago');
          const lines = MY_NAME.broken;
          const k = Math.min(lines.length - 1, this.walkout.line);
          this.bubble(s.sprite.x, s.sprite.y - 30, lines[k] ?? '');
        },
      }),
    );
  }

  /** As Luís walks out, the theatre winds down like a broken music box. Only Lestat moves. */
  private updateWalkout(): void {
    const w = this.walkout;
    const p = Phaser.Math.Clamp((this.hero.y - w.startY) / Math.max(1, w.endY - w.startY), 0, 1);
    w.line = Math.floor(p * (MY_NAME.broken.length + 1));
    this.setMusic(0.3 * (1 - p * 0.5), Math.max(0.35, 1 - p * 0.65));
    for (const g of this.glows) if (g.stage) g.image.setAlpha(g.alpha * (1 - p));
    this.dark.setFillStyle(DARK.color, 0.6 + 0.25 * p);
    const freeze = (key: string, at: number, act: () => void) => {
      if (p >= at && !w.frozen.has(key)) {
        w.frozen.add(key);
        act();
      }
    };
    freeze('armand', 0.15, () => this.member('armand').sprite.anims.pause());
    freeze('audience', 0.3, () => this.tweens.killTweensOf(this.spectators));
    freeze('claudia', 0.4, () => this.member('claudia').sprite.anims.pause());
    freeze('madeleine', 0.45, () => this.member('madeleine').sprite.anims.pause());
    freeze('santiago', 0.85, () => this.member('santiago').sprite.anims.pause());
    // Back towards the stage: Lestat points the way.
    if (this.hero.y < w.startY - 40 && this.time.now - w.hinted > 6000) {
      w.hinted = this.time.now;
      const l = this.member('lestat');
      const line = MY_NAME.wrongWay[0];
      if (line && 'text' in line) this.bubble(l.sprite.x, l.sprite.y - 30, line.text ?? '');
    }
    const exit = this.point('exit_doors');
    if (this.hero.y >= exit.y - 6 && Math.abs(this.hero.x - exit.x) < 40) {
      this.mode = 'done';
      this.run(() => this.walkoutEnd());
    }
  }

  private async walkoutEnd(): Promise<void> {
    this.hero.walk(null);
    this.followers = [];
    this.timers.forEach((t) => t.remove());
    this.timers = [];
    const l = this.member('lestat');
    this.placeAt(l, this.point('exit_lestat'));
    this.hero.stopAndFace('right');
    // The doors are at the map's edge: let the camera go past it, so the dialogue box does not
    // cover the two of them.
    const cam = this.cameras.main;
    cam.stopFollow();
    cam.removeBounds();
    cam.setBackgroundColor(0x000000);
    cam.pan(this.hero.x + 12, this.hero.y + 28, 700, 'Sine.easeInOut');
    this.setMusic(0.08, 0.35);
    await this.play(MY_NAME.exit);
    await this.play(MY_NAME.bow);
    this.tweens.add({ targets: l.sprite, scaleY: 0.85, duration: 250, yoyo: true });
    await this.wait(600);
    await this.play(MY_NAME.farewell);
    // The name comes back before he leaves; the coat stays on a moment longer.
    this.heroName = HERO_NAMES.real;
    this.nameplate?.set(this.heroName, true);
    this.fx.float('sparkle', this.hero.x, this.hero.y - 30, { rise: 12 });
    await this.wait(1200);
    this.hero.stopAndFace('down');
    await this.finish('meu_nome');
  }

  // --- followers, effects ---------------------------------------------------------------------

  private updateFollowers(): void {
    const last = this.trail[this.trail.length - 1];
    if (!last || Math.hypot(last.x - this.hero.x, last.y - this.hero.y) >= 2) {
      this.trail.push({ x: this.hero.x, y: this.hero.y });
      if (this.trail.length > 120) this.trail.shift();
    }
    for (const f of this.followers) {
      const target = this.trail[Math.max(0, this.trail.length - 1 - f.gap)];
      const s = f.patron.sprite;
      if (!target) continue;
      const dx = target.x - s.x;
      const dy = target.y - s.y;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
        if (s.isWalking) s.stopAndFace(s.facing);
        continue;
      }
      const dir: Direction =
        Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
      s.setPosition(target.x, target.y);
      s.playInPlace('walk', dir);
    }
  }

  private flickerOnce(): void {
    const a = Phaser.Math.FloatBetween(0.45, 0.85);
    this.dark.setFillStyle(0x1c040a, a);
  }

  private async flicker(ms: number): Promise<void> {
    const end = this.time.now + ms;
    while (this.time.now < end) {
      this.flickerOnce();
      await this.wait(90);
    }
    this.applyMenace();
  }

  /** A small speech bubble that rises and fades (the escape's shouts, the broken script). */
  private bubble(x: number, y: number, text: string): void {
    if (!text) return;
    const t = this.add
      .bitmapText(x, y, 'bmo-pixel', text, 11)
      .setOrigin(0.5, 1)
      .setTint(0x2e2a33)
      .setDepth(BUBBLE_DEPTH + 1);
    const g = this.add.graphics().setDepth(BUBBLE_DEPTH);
    g.fillStyle(0xfbf6ea, 1).fillRect(
      t.x - t.width / 2 - 4,
      t.y - t.height - 3,
      t.width + 8,
      t.height + 4,
    );
    this.tweens.add({
      targets: [t, g],
      y: '-=10',
      alpha: 0,
      delay: 900,
      duration: 700,
      onComplete: () => {
        t.destroy();
        g.destroy();
      },
    });
  }

  private fillAudience(): void {
    if (this.spectators.length) return;
    const rng = new Phaser.Math.RandomDataGenerator(['theatre-audience']);
    for (const o of this.tiled.objects(THEATRE_LAYERS.audience)) {
      if (rng.frac() > 0.72) continue;
      const x = (o.x ?? 0) as number;
      const y = (o.y ?? 0) as number;
      const s = this.add
        .sprite(x, y - 6, THEATRE_SHEETS.audience.key, rng.between(0, AUDIENCE_LOOKS - 1))
        .setDepth(this.characterDepth + y / 100_000);
      this.spectators.push(s);
    }
    this.sfx('murmur', 0.4);
  }

  private audienceBounce(times: number, ms: number): void {
    for (const s of this.spectators) {
      this.tweens.add({
        targets: s,
        y: s.y - 2,
        duration: ms,
        yoyo: true,
        repeat: times - 1,
        delay: Phaser.Math.Between(0, 200),
      });
    }
  }

  private audienceClap(ms: number): void {
    for (const s of this.spectators) this.clapOne(s, ms);
  }

  private clapOne(s: Phaser.GameObjects.Sprite, ms: number): void {
    const look = Number(s.frame.name);
    let k = 0;
    const ev = this.time.addEvent({
      delay: 140,
      repeat: Math.floor(ms / 140),
      callback: () => {
        k++;
        s.setFrame(AUDIENCE_CLAP[k % 2] ?? 6);
        if (ev.getRepeatCount() === 0) s.setFrame(look);
      },
    });
  }

  /** The audience rises: a murmur and everyone a little taller. */
  private audienceStand(): void {
    this.sfx('murmur', 0.6);
    for (const s of this.spectators) this.tweens.add({ targets: s, y: s.y - 4, duration: 300 });
  }

  // --- curtains and fades ------------------------------------------------------------------------

  private createCurtains(closed: boolean): void {
    this.curtains.forEach((c) => c.destroy());
    const centre = this.point('curtain_centre').x;
    const top = 10 * TILE + 4;
    const left = this.add
      .image(0, top, THEATRE_IMAGES.curtain.key)
      .setOrigin(1, 0)
      .setDepth(CURTAIN_DEPTH);
    const right = this.add
      .image(0, top, THEATRE_IMAGES.curtain.key)
      .setOrigin(0, 0)
      .setFlipX(true)
      .setDepth(CURTAIN_DEPTH);
    this.curtains = [left, right];
    this.placeCurtains(closed, centre);
  }

  private placeCurtains(closed: boolean, centre: number): void {
    const [left, right] = this.curtains;
    const open = 13 * TILE;
    left?.setX(closed ? centre + 4 : centre - open + 4);
    right?.setX(closed ? centre - 4 : centre + open - 4);
  }

  private moveCurtains(closed: boolean): Promise<void> {
    if (this.curtains.length === 0) this.createCurtains(!closed);
    const centre = this.point('curtain_centre').x;
    const open = 13 * TILE;
    this.sfx('curtain', 0.7);
    const [left, right] = this.curtains;
    this.tweens.add({
      targets: left,
      x: closed ? centre + 4 : centre - open + 4,
      duration: 1300,
      ease: 'Sine.easeInOut',
    });
    this.tweens.add({
      targets: right,
      x: closed ? centre - 4 : centre + open - 4,
      duration: 1300,
      ease: 'Sine.easeInOut',
    });
    return this.wait(1350);
  }

  /** Free movement (the escape, the walk out): the gathered curtains would hide the wings. */
  private clearCurtains(): void {
    const curtains = this.curtains;
    this.curtains = [];
    this.tweens.add({
      targets: curtains,
      alpha: 0,
      duration: 600,
      onComplete: () => curtains.forEach((c) => c.destroy()),
    });
  }

  private fadeBlack(ms: number): Promise<void> {
    return new Promise((resolve) => {
      this.cameras.main.fadeOut(ms, 0, 0, 0);
      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => resolve());
    });
  }

  private fadeIn(ms: number): Promise<void> {
    return new Promise((resolve) => {
      this.cameras.main.fadeIn(ms, 0, 0, 0);
      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_IN_COMPLETE, () => resolve());
    });
  }

  // --- the end of the show -----------------------------------------------------------------------

  /** "FIM DO ESPETÁCULO", then the save (ending, rewards) and back to where Luís came from. */
  private async finish(ending: EndingId): Promise<void> {
    this.mode = 'done';
    this.sfx('curtain', 0.7);
    await this.fadeBlack(900);
    this.cameras.main.resetFX();
    const e = ENDINGS[ending];
    // "Meu nome é Luís —" / "um personagem que...": the script's own line, over two.
    const card = endCard(this, END_CARD, `${e.name} —`, e.caption);
    this.sfx('applause', 0.5);
    await this.wait(2200);
    await this.waitForButton(['a', 'b'] as ButtonName[]);
    const record = (this.trial ?? new Trial([])).record(ending);
    let to: TheatreReturn | null = null;
    this.save.update(
      (d) => {
        const at = new Date().toISOString();
        to = finishShow(d, record, at).returnTo;
        recordShowDiscoveries(d, record, at);
      },
      { priority: 'important', reason: 'theatre_ending' },
    );
    card.setDepth(UI_DEPTH + 40);
    const back = to as TheatreReturn | null;
    if (back && this.sceneExists(back.scene))
      this.goToScene(back.scene, undefined, { resume: true });
    else this.goToScene(FALLBACK_RETURN.scene, FALLBACK_RETURN.spawn);
  }
}

export { ITEM_ICONS };
