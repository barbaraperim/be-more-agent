import type Phaser from 'phaser';
import { PERU_IMAGES, PERU_SHEETS } from '../peru/content';
import type { GameAudio } from '../worldmap/audio';
import type { TechniqueEventKind } from './techniques';

/**
 * Cooking assets: loaded on demand by the cooking scene and released when it closes (only the
 * ones it loaded itself: the restaurant's own sheets stay with the restaurant). The art is a
 * generated temporary pass (game-design/generator/cooking_fx.py): frames are looked up by name
 * in ingredients.json, so redrawn art never needs code changes, and a missing frame or texture
 * falls back to a neutral placeholder instead of breaking the scene.
 */

const SPRITES = 'assets/games/sprites/cooking';
const AUDIO = 'assets/games/audio/cooking';

export const COOKING_IMAGES = {
  counterRestaurant: {
    key: 'cooking-counter-restaurant',
    url: `${SPRITES}/counter-restaurant.png`,
  },
  counterHome: { key: 'cooking-counter-home', url: `${SPRITES}/counter-home.png` },
  counterBabi: { key: 'cooking-counter-babi', url: `${SPRITES}/counter-babi.png` },
  board: { key: 'cooking-board', url: `${SPRITES}/board.png` },
  stove: { key: 'cooking-stove', url: `${SPRITES}/stove.png` },
  grill: { key: 'cooking-grill', url: `${SPRITES}/grill.png` },
} as const;

export const COOKING_SHEETS = {
  props: { key: 'cooking-props', url: `${SPRITES}/props.png`, frameWidth: 64, frameHeight: 64 },
  icons: {
    key: 'cooking-icons',
    url: `${SPRITES}/ingredients.png`,
    frameWidth: 32,
    frameHeight: 32,
  },
  board: {
    key: 'cooking-board-items',
    url: `${SPRITES}/board-items.png`,
    frameWidth: 128,
    frameHeight: 64,
  },
} as const;

export const COOKING_MANIFEST = {
  key: 'cooking-manifest',
  url: `${SPRITES}/ingredients.json`,
} as const;

export const COOKING_SOUNDS = [
  'cut',
  'pick',
  'soft',
  'squeeze',
  'stir',
  'shake',
  'sizzle',
  'boil',
  'ding',
  'step',
  'fanfare',
  'flip',
  'mash',
  'pour',
] as const;
export type CookingSound = (typeof COOKING_SOUNDS)[number];

export const soundKey = (s: CookingSound) => `cooking-${s}`;

/** Shared with the restaurant: the dish illustrations and the notebook's background. */
const SHARED = { dishes: PERU_SHEETS.dishes, book: PERU_IMAGES.book } as const;

export interface CookingManifest {
  props: Record<string, number>;
  icons: Record<string, number>;
  board: Record<string, number>;
}

export type ManifestSheet = keyof CookingManifest;

/** Frame of `name` in a sheet, or `fallback` (missing art never breaks the game). */
export function resolveFrame(
  manifest: Partial<CookingManifest> | null | undefined,
  sheet: ManifestSheet,
  name: string,
  fallback: number | null = 0,
): number | null {
  const frame = manifest?.[sheet]?.[name];
  return typeof frame === 'number' ? frame : fallback;
}

/** Board frame for an ingredient at a cut stage, trying the stage then the whole ingredient. */
export function boardFrameName(
  ingredient: string,
  stage: 'whole' | 'strips' | 'cubes' | 'pieces' | 'fine',
): string[] {
  return stage === 'whole' ? [ingredient] : [`${ingredient}_${stage}`, ingredient];
}

/** Loads whatever is missing; returns the keys this call queued (to release them later). */
export function preloadCooking(scene: Phaser.Scene): string[] {
  const loaded: string[] = [];
  const tex = scene.textures;
  for (const img of [...Object.values(COOKING_IMAGES), SHARED.book]) {
    if (!tex.exists(img.key)) {
      scene.load.image(img.key, img.url);
      loaded.push(img.key);
    }
  }
  for (const s of [...Object.values(COOKING_SHEETS), SHARED.dishes]) {
    if (!tex.exists(s.key)) {
      scene.load.spritesheet(s.key, s.url, {
        frameWidth: s.frameWidth,
        frameHeight: s.frameHeight,
      });
      loaded.push(s.key);
    }
  }
  if (!scene.cache.json.exists(COOKING_MANIFEST.key))
    scene.load.json(COOKING_MANIFEST.key, COOKING_MANIFEST.url);
  for (const s of COOKING_SOUNDS) {
    if (!scene.cache.audio.exists(soundKey(s))) {
      scene.load.audio(soundKey(s), `${AUDIO}/${s}.wav`);
      loaded.push(`audio:${soundKey(s)}`);
    }
  }
  return loaded;
}

/** Frees what `preloadCooking` loaded (textures and sounds; the small manifest stays cached). */
export function releaseCooking(game: Phaser.Game, keys: readonly string[]): void {
  for (const key of keys) {
    if (key.startsWith('audio:')) {
      const k = key.slice(6);
      game.sound.removeByKey(k);
      game.cache.audio.remove(k);
    } else if (game.textures.exists(key)) {
      // Never remove a texture another active scene now uses (the restaurant reloads its own).
      game.textures.remove(key);
    }
  }
}

/** Frame lookups by name, with fallbacks. */
export class CookingArt {
  readonly manifest: Partial<CookingManifest>;

  constructor(private readonly scene: Phaser.Scene) {
    this.manifest =
      (scene.cache.json.get(COOKING_MANIFEST.key) as Partial<CookingManifest> | undefined) ?? {};
  }

  has(sheet: keyof typeof COOKING_SHEETS): boolean {
    return this.scene.textures.exists(COOKING_SHEETS[sheet].key);
  }

  /** An ingredient / prepared item icon (32x32); unknown names show the "?" frame. */
  icon(x: number, y: number, name: string, scale = 1): Phaser.GameObjects.Image {
    const frame = resolveFrame(this.manifest, 'icons', name, 0) ?? 0;
    return this.image(COOKING_SHEETS.icons.key, x, y, frame, scale);
  }

  prop(x: number, y: number, name: string, scale = 1): Phaser.GameObjects.Image {
    const frame = resolveFrame(this.manifest, 'props', name, 0) ?? 0;
    return this.image(COOKING_SHEETS.props.key, x, y, frame, scale);
  }

  /** The ingredient on the board (first existing name), or a pixel-doubled icon. */
  boardItem(x: number, y: number, names: readonly string[]): Phaser.GameObjects.Image {
    for (const n of names) {
      const f = resolveFrame(this.manifest, 'board', n, null);
      if (f !== null) return this.image(COOKING_SHEETS.board.key, x, y, f, 1);
    }
    return this.icon(x, y, names[names.length - 1] ?? 'unknown', 2);
  }

  setBoardFrame(img: Phaser.GameObjects.Image, names: readonly string[]): void {
    for (const n of names) {
      const f = resolveFrame(this.manifest, 'board', n, null);
      if (f !== null && img.texture.key === COOKING_SHEETS.board.key) {
        img.setFrame(f);
        return;
      }
    }
  }

  dish(x: number, y: number, frame: number, scale = 3): Phaser.GameObjects.Image {
    return this.image(SHARED.dishes.key, x, y, frame, scale);
  }

  private image(
    key: string,
    x: number,
    y: number,
    frame: number,
    scale: number,
  ): Phaser.GameObjects.Image {
    if (!this.scene.textures.exists(key)) {
      // Missing texture: Phaser's own "missing" image, tinted, so the step still works.
      return this.scene.add.image(x, y, '__MISSING').setScale(scale).setTint(0xc9b48e);
    }
    return this.scene.add.image(x, y, key, frame).setScale(scale);
  }
}

/** Which sound each technique event plays. */
const EVENT_SOUNDS: Partial<Record<TechniqueEventKind, CookingSound>> = {
  pick: 'pick',
  wrong: 'soft',
  enough: 'soft',
  cut: 'cut',
  perfect: 'ding',
  squeeze: 'squeeze',
  next_half: 'pick',
  stir: 'stir',
  shake: 'shake',
  pour: 'pour',
  sizzle: 'sizzle',
  too_hot: 'soft',
  flip: 'flip',
  mash: 'mash',
  place: 'pick',
  pass: 'step',
};

/**
 * Lightweight effects on top of GameAudio (which applies the volume settings): each sound has
 * a short cooldown and at most three effects start within a quarter second, so rapid inputs
 * never pile up into noise.
 */
export class CookingAudio {
  private readonly last = new Map<string, number>();
  private recent: number[] = [];

  constructor(
    private readonly audio: GameAudio,
    private readonly now: () => number = () => performance.now(),
  ) {}

  play(sound: CookingSound, volume = 0.6): boolean {
    const t = this.now();
    if (t - (this.last.get(sound) ?? -Infinity) < 90) return false;
    this.recent = this.recent.filter((x) => t - x < 250);
    if (this.recent.length >= 3) return false;
    this.last.set(sound, t);
    this.recent.push(t);
    this.audio.playEffect(soundKey(sound), volume);
    return true;
  }

  event(kind: TechniqueEventKind): void {
    const s = EVENT_SOUNDS[kind];
    if (s) this.play(s, kind === 'perfect' ? 0.45 : 0.6);
  }
}
