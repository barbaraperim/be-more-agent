import Phaser from 'phaser';
import type { OutfitId } from '../characters/types';
import type { Character } from '../entities/Character';
import { UI_FONT, PALETTE } from '../overworld/config';
import { drawPanel } from '../overworld/ui';
import { BAT_ANIM, WORLDMAP_ASSETS, uiFrame, type UiFrame } from './assets';

/**
 * TeleportAnimationRegistry: the cosmetic part of fast travel, chosen by the current outfit.
 * The travel itself (validation, fade, map change, arrival point) is the same for everyone;
 * these only decide what Luís looks like leaving and arriving. No outfit is faster.
 *
 * `depart` runs on the old map before the fade; `arrive` on the new map after it.
 * If the effect sprites are missing, `fadeTeleport` (just a soft fade) is used.
 */
export interface TeleportContext {
  scene: Phaser.Scene;
  hero: Character;
  /** Depth above the characters for the effects. */
  depth: number;
}

export interface TeleportAnimation {
  id: string;
  depart(ctx: TeleportContext): Promise<void>;
  arrive(ctx: TeleportContext): Promise<void>;
}

const GOLD = 0xffd75e;
const BLUE = 0x6cc4ff;
const PURPLE = 0x9b6fd6;
const DARK_PURPLE = 0x5a3a86;

function delay(scene: Phaser.Scene, ms: number): Promise<void> {
  return new Promise((resolve) => scene.time.delayedCall(ms, () => resolve()));
}

function tween(scene: Phaser.Scene, config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
  return new Promise((resolve) => {
    scene.tweens.add({ ...config, onComplete: () => resolve() });
  });
}

function fxSprite(ctx: TeleportContext, frame: UiFrame, x: number, y: number) {
  return ctx.scene.add
    .sprite(Math.round(x), Math.round(y), WORLDMAP_ASSETS.ui.key, uiFrame(frame))
    .setDepth(ctx.depth);
}

/** Sparkles that swirl in towards (or burst out of) the hero. */
function sparkles(
  ctx: TeleportContext,
  inward: boolean,
  colors: number[],
  count: number,
  ms: number,
) {
  const cx = ctx.hero.x;
  const cy = ctx.hero.y - 12;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + Math.random() * 0.6;
    const r = Phaser.Math.Between(14, 22);
    const far = { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
    const from = inward ? far : { x: cx, y: cy };
    const to = inward ? { x: cx, y: cy } : far;
    const s = fxSprite(ctx, i % 3 === 0 ? 'sparkle' : 'sparkle_small', from.x, from.y)
      .setTint(colors[i % colors.length] ?? GOLD)
      .setAlpha(0);
    ctx.scene.tweens.add({
      targets: s,
      x: to.x,
      y: to.y,
      alpha: { from: 1, to: inward ? 0.2 : 0 },
      delay: (i * ms) / count / 2,
      duration: ms / 2,
      ease: inward ? 'Sine.In' : 'Quad.Out',
      onComplete: () => s.destroy(),
    });
  }
}

function flash(ctx: TeleportContext, tint: number, scale = 3): Promise<void> {
  const f = fxSprite(ctx, 'flash', ctx.hero.x, ctx.hero.y - 12)
    .setTint(tint)
    .setScale(0.4);
  return tween(ctx.scene, {
    targets: f,
    scale,
    alpha: { from: 1, to: 0 },
    duration: 320,
    ease: 'Quad.Out',
  }).then(() => {
    f.destroy();
  });
}

function puff(ctx: TeleportContext, x: number, y: number, tint: number, count = 6): void {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const frame = (['smoke0', 'smoke1', 'smoke2'] as const)[i % 3] ?? 'smoke0';
    const s = fxSprite(ctx, frame, x, y)
      .setTint(i % 2 ? tint : DARK_PURPLE)
      .setAlpha(0.9);
    ctx.scene.tweens.add({
      targets: s,
      x: x + Math.cos(a) * 12,
      y: y + Math.sin(a) * 8 - 4,
      alpha: 0,
      scale: { from: 0.7, to: 1.3 },
      duration: 480,
      ease: 'Quad.Out',
      onComplete: () => s.destroy(),
    });
  }
}

function hasArt(scene: Phaser.Scene): boolean {
  return scene.textures.exists(WORLDMAP_ASSETS.ui.key);
}

// --- fallback: a simple fade ---------------------------------------------------------------

export const fadeTeleport: TeleportAnimation = {
  id: 'fade',
  depart: (ctx) => tween(ctx.scene, { targets: ctx.hero, alpha: 0, duration: 250 }),
  arrive: async (ctx) => {
    ctx.hero.setAlpha(0);
    await tween(ctx.scene, { targets: ctx.hero, alpha: 1, duration: 250 });
  },
};

// --- Guerreiro Aventureiro (Finn-inspired): heroic golden/blue magic -------------------------

export const adventureTeleport: TeleportAnimation = {
  id: 'adventure',
  async depart(ctx) {
    const { scene, hero } = ctx;
    hero.stopAndFace('down');
    // Heroic pose: a little jump and a confident landing.
    await tween(scene, {
      targets: hero,
      y: hero.y - 4,
      duration: 140,
      yoyo: true,
      ease: 'Quad.Out',
    });
    sparkles(ctx, true, [GOLD, BLUE], 14, 700);
    await delay(scene, 520);
    void flash(ctx, 0xfff4c8, 3.2);
    await tween(scene, { targets: hero, alpha: 0, duration: 160 });
    await delay(scene, 180);
  },
  async arrive(ctx) {
    const { scene, hero } = ctx;
    hero.setAlpha(0);
    hero.stopAndFace('down');
    await delay(scene, 120);
    void flash(ctx, 0xfff4c8, 3);
    sparkles(ctx, false, [GOLD, BLUE], 14, 700);
    await tween(scene, { targets: hero, alpha: 1, duration: 180 });
    await tween(scene, {
      targets: hero,
      y: hero.y - 3,
      duration: 120,
      yoyo: true,
      ease: 'Quad.Out',
    });
  },
};

// --- Guerreiro Vampiro Russo: fangs, smoke and a tiny tracksuit bat -------------------------

function grin(ctx: TeleportContext, ms: number): void {
  const { scene, hero } = ctx;
  // Fangs on the face (sprite origin is at the feet; the mouth sits ~15 px above them).
  const fangs = fxSprite(ctx, 'fangs', hero.x, hero.y - 15);
  const glint = fxSprite(ctx, 'sparkle_small', hero.x + 9, hero.y - 21);
  // "Hehe~" bubble.
  const text = scene.add
    .bitmapText(0, 0, UI_FONT.key, 'Hehehe...', UI_FONT.size)
    .setTint(PALETTE.ink);
  const panel = scene.add.graphics();
  drawPanel(panel, 0, 0, text.width + 8, 14);
  text.setPosition(4, 1);
  const bubble = scene.add
    .container(Math.round(hero.x - (text.width + 8) / 2), Math.round(hero.y - 44), [panel, text])
    .setDepth(ctx.depth + 1);
  scene.time.delayedCall(ms, () => {
    fangs.destroy();
    glint.destroy();
    bubble.destroy();
  });
}

function bat(ctx: TeleportContext, x: number, y: number) {
  const s = fxSprite(ctx, 'bat0', x, y);
  if (ctx.scene.anims.exists(BAT_ANIM)) s.play(BAT_ANIM);
  return s;
}

export const batTeleport: TeleportAnimation = {
  id: 'bat',
  async depart(ctx) {
    const { scene, hero } = ctx;
    hero.stopAndFace('down');
    grin(ctx, 650);
    await delay(scene, 650);
    const x = hero.x;
    const y = hero.y - 12;
    puff(ctx, x, y, PURPLE, 8);
    await delay(scene, 90);
    hero.setAlpha(0);
    const b = bat(ctx, x, y);
    // Flutters in place, then flies away in a little arc.
    await tween(scene, { targets: b, y: y - 4, duration: 160, yoyo: true, repeat: 1 });
    await tween(scene, {
      targets: b,
      x: x + 70,
      y: y - 60,
      duration: 560,
      ease: 'Sine.In',
    });
    b.destroy();
  },
  async arrive(ctx) {
    const { scene, hero } = ctx;
    hero.setAlpha(0);
    hero.stopAndFace('down');
    const x = hero.x;
    const y = hero.y - 12;
    const b = bat(ctx, x - 70, y - 56).setFlipX(true);
    await tween(scene, { targets: b, x, y, duration: 600, ease: 'Sine.Out' });
    await tween(scene, { targets: b, y: y - 3, duration: 120, yoyo: true });
    puff(ctx, x, y, PURPLE, 8);
    await delay(scene, 80);
    b.destroy();
    hero.setAlpha(1);
    await delay(scene, 220);
  },
};

const REGISTRY: Partial<Record<OutfitId, TeleportAnimation>> = {
  finn: adventureTeleport,
  russian: batTeleport,
};

/** The animation for an outfit (fade if the outfit has none or the art is missing). */
export function teleportFor(scene: Phaser.Scene, outfit: OutfitId): TeleportAnimation {
  return (hasArt(scene) && REGISTRY[outfit]) || fadeTeleport;
}

/** Looks up an animation by id (used on arrival, after the map changed). */
export function teleportById(scene: Phaser.Scene, id: string | undefined): TeleportAnimation {
  const all = [adventureTeleport, batTeleport, fadeTeleport];
  const found = all.find((t) => t.id === id);
  return found && (found === fadeTeleport || hasArt(scene)) ? found : fadeTeleport;
}
