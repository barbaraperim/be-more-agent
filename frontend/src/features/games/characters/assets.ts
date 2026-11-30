import Phaser from 'phaser';
import { CHARACTERS, CORE_CHARACTER_IDS, sheetsOf } from './registry';
import { SHEET_ROWS, animationKey, frameIndex } from './spritesheet';
import type { AnimationName, CharacterDefinition, CharacterId } from './types';

/** Call from `preload()`: queues the sheets (outfits + accessory overlays) of `ids`, by
 * default every non-lazy character. Sheets already in the texture cache are skipped. */
export function preloadCharacters(
  scene: Phaser.Scene,
  ids: readonly CharacterId[] = CORE_CHARACTER_IDS,
): void {
  for (const id of ids) {
    const character = CHARACTERS[id];
    for (const sheet of sheetsOf(character)) {
      if (scene.textures.exists(sheet.key)) continue;
      scene.load.spritesheet(sheet.key, sheet.url, {
        frameWidth: character.frameWidth,
        frameHeight: character.frameHeight,
      });
    }
  }
}

/** Call from `create()`. Animations are global in Phaser, so repeated calls are no-ops. */
export function createCharacterAnimations(
  scene: Phaser.Scene,
  ids: readonly CharacterId[] = CORE_CHARACTER_IDS,
): void {
  for (const id of ids) {
    const character = CHARACTERS[id];
    for (const sheet of sheetsOf(character)) {
      if (scene.textures.exists(sheet.key)) createSheetAnimations(scene, character, sheet.key);
    }
  }
}

/** Frees the textures and animations of lazy characters (the tavern unloads its patrons). */
export function unloadCharacters(scene: Phaser.Scene, ids: readonly CharacterId[]): void {
  for (const id of ids) {
    const character = CHARACTERS[id];
    for (const sheet of sheetsOf(character)) {
      for (const name of Object.keys(character.animations) as AnimationName[]) {
        for (const direction of SHEET_ROWS)
          scene.anims.remove(animationKey(sheet.key, name, direction));
      }
      if (scene.textures.exists(sheet.key)) scene.textures.remove(sheet.key);
    }
  }
}

function createSheetAnimations(
  scene: Phaser.Scene,
  character: CharacterDefinition,
  sheetKey: string,
): void {
  for (const name of Object.keys(character.animations) as AnimationName[]) {
    const timing = character.animations[name];
    for (const direction of SHEET_ROWS) {
      const key = animationKey(sheetKey, name, direction);
      if (scene.anims.exists(key)) continue;
      scene.anims.create({
        key,
        frames: timing.frames.map((column) => ({
          key: sheetKey,
          frame: frameIndex(direction, column),
        })),
        frameRate: timing.frameRate,
        repeat: -1,
      });
    }
  }
}
