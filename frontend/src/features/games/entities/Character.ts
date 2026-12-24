import Phaser from 'phaser';
import { CHARACTERS, getOutfit } from '../characters/registry';
import { animationKey } from '../characters/spritesheet';
import type {
  AccessoryDefinition,
  AccessoryId,
  AnimationName,
  CharacterDefinition,
  CharacterId,
  Direction,
  OutfitDefinition,
  OutfitId,
  Pose,
} from '../characters/types';
import { DIRECTION_VECTORS } from '../overworld/world';

export interface CharacterOptions {
  outfit?: OutfitId;
  facing?: Direction;
}

/**
 * Four-directional walking character, used for the player and for NPCs.
 *
 * - The origin sits on the feet and the physics body only covers the feet, so heads can
 *   overlap things "behind" them, as in GBA RPGs.
 * - Depth follows the feet (`depthBase` + y), so characters sort among each other.
 * - The body comes from the character definition, never from the outfit: switching outfits
 *   keeps position, velocity, facing, the running animation and its frame.
 * - Accessories (cap, sunglasses, crown) are overlay sprites that copy the current frame.
 * - Poses reuse the walk sheet: sitting hides the legs (the seat covers them), lying down
 *   shows only the head on the pillow (the blanket covers the rest).
 */
/** Rows of a human frame that are the head (and hat or hair). */
const HEAD_ROWS = 13;

export class Character extends Phaser.Physics.Arcade.Sprite {
  readonly definition: CharacterDefinition;
  facing: Direction;
  /** Depth band for characters (e.g. just above the map's Decorations layer). */
  depthBase = 0;
  private outfitDef: OutfitDefinition;
  private animation: AnimationName = 'idle';
  private currentPose: Pose = 'stand';
  /** Visible height while posed (null = whole frame). */
  private cropHeight: number | null = null;
  private readonly accessoryVisible = new Map<AccessoryId, boolean>();
  private readonly overlays = new Map<AccessoryId, Phaser.GameObjects.Sprite>();

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    id: CharacterId,
    options: CharacterOptions = {},
  ) {
    const definition = CHARACTERS[id];
    const outfit = getOutfit(definition, options.outfit ?? definition.defaultOutfit);
    super(scene, x, y, outfit.sheet.key, 0);
    this.definition = definition;
    this.outfitDef = outfit;
    this.facing = options.facing ?? 'down';

    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setCollideWorldBounds(true);
    this.applyFrameSetup();
    this.rebuildOverlays();
    this.refreshAnimation();
    this.syncAttachments();

    scene.events.on(Phaser.Scenes.Events.POST_UPDATE, this.syncAttachments, this);
    this.once(Phaser.GameObjects.Events.DESTROY, () => {
      scene.events.off(Phaser.Scenes.Events.POST_UPDATE, this.syncAttachments, this);
      this.overlays.forEach((o) => o.destroy());
      this.overlays.clear();
    });
  }

  get outfit(): OutfitDefinition {
    return this.outfitDef;
  }

  get isWalking(): boolean {
    return this.animation === 'walk';
  }

  /** Centre of the feet (the physics body), used for interactions and zones. */
  get feet(): { x: number; y: number } {
    const body = this.body as Phaser.Physics.Arcade.Body;
    // A seated or lying character has no active body (its centre is stale): use the sprite.
    if (!body.enable) {
      const { height, offsetY } = this.definition.body;
      return { x: this.x, y: this.y - this.definition.footY + offsetY + height / 2 };
    }
    return { x: body.center.x, y: body.center.y };
  }

  /** Walk in a direction, or stop (idle, keeping the facing) when `direction` is null. */
  walk(direction: Direction | null, speed = this.definition.speed): void {
    if (!direction) {
      this.setVelocity(0, 0);
      this.animation = 'idle';
    } else {
      const v = DIRECTION_VECTORS[direction];
      this.setVelocity(v.x * speed, v.y * speed);
      this.facing = direction;
      this.animation = 'walk';
    }
    this.refreshAnimation();
  }

  get pose(): Pose {
    return this.currentPose;
  }

  /**
   * Sit or lie down where the character stands (call `setPosition` first), or stand up.
   * Posed characters have no physics body, so they never block anyone.
   */
  setPose(pose: Pose, facing: Direction = this.facing): void {
    this.currentPose = pose;
    this.facing = pose === 'lie' ? 'down' : facing;
    const human = this.definition.kind === 'human';
    this.cropHeight =
      !human || pose === 'stand'
        ? null
        : pose === 'sit'
          ? this.definition.frameHeight - 5
          : pose === 'head'
            ? HEAD_ROWS
            : 12;
    if (this.cropHeight === null) this.setCrop();
    else this.setCrop(0, 0, this.definition.frameWidth, this.cropHeight);
    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setVelocity(0, 0);
    body.enable = pose === 'stand';
    this.walk(null);
    this.syncAttachments();
  }

  stopAndFace(direction: Direction): void {
    this.facing = direction;
    this.walk(null);
  }

  /** Plays an animation in place (used by the character preview). */
  playInPlace(animation: AnimationName, direction: Direction = this.facing): void {
    this.setVelocity(0, 0);
    this.facing = direction;
    this.animation = animation;
    this.refreshAnimation();
  }

  setOutfit(outfitId: OutfitId): void {
    if (outfitId === this.outfitDef.id) return;
    const startFrame = Math.max(0, (this.anims.currentFrame?.index ?? 1) - 1);
    this.outfitDef = getOutfit(this.definition, outfitId);
    this.setTexture(this.outfitDef.sheet.key);
    this.applyFrameSetup();
    this.rebuildOverlays();
    this.refreshAnimation(startFrame);
    this.syncAttachments();
  }

  /** Accessories available with the current outfit. */
  get accessories(): readonly AccessoryDefinition[] {
    return this.outfitDef.accessories;
  }

  isAccessoryVisible(id: AccessoryId): boolean {
    return this.overlays.has(id) && (this.accessoryVisible.get(id) ?? false);
  }

  /** The choice is remembered, so it comes back when the outfit is worn again. */
  setAccessoryVisible(id: AccessoryId, visible: boolean): void {
    this.accessoryVisible.set(id, visible);
    this.syncAttachments();
  }

  toggleAccessory(id: AccessoryId): boolean {
    const visible = !this.isAccessoryVisible(id);
    this.setAccessoryVisible(id, visible);
    return visible;
  }

  private applyFrameSetup(): void {
    const { frameWidth, frameHeight, footY, body } = this.definition;
    this.setOrigin(0.5, footY / frameHeight);
    const physics = this.body as Phaser.Physics.Arcade.Body;
    physics.setSize(body.width, body.height, false);
    physics.setOffset(body.offsetX, body.offsetY);
    if (this.frame.width !== frameWidth || this.frame.height !== frameHeight) {
      console.warn(
        `[characters] ${this.outfitDef.sheet.key}: frame ${this.frame.width}x${this.frame.height}, expected ${frameWidth}x${frameHeight}`,
      );
    }
  }

  private refreshAnimation(startFrame = 0): void {
    const key = animationKey(this.outfitDef.sheet.key, this.animation, this.facing);
    if (this.anims.currentAnim?.key === key && startFrame === 0 && this.anims.isPlaying) return;
    this.anims.play({ key, startFrame }, true);
  }

  private rebuildOverlays(): void {
    this.overlays.forEach((o) => o.destroy());
    this.overlays.clear();
    for (const accessory of this.outfitDef.accessories) {
      if (!this.accessoryVisible.has(accessory.id)) {
        this.accessoryVisible.set(accessory.id, accessory.visibleByDefault);
      }
      const overlay = this.scene.add.sprite(this.x, this.y, accessory.sheet.key, 0);
      overlay.setOrigin(this.originX, this.originY);
      this.overlays.set(accessory.id, overlay);
    }
  }

  /** After physics: depth by feet, and overlays follow position, frame and scale. */
  private syncAttachments(): void {
    if (!this.active) return;
    this.setDepth(this.depthBase + this.y / 100_000);
    let layer = 1;
    for (const [id, overlay] of this.overlays) {
      overlay
        .setPosition(this.x, this.y)
        .setFrame(this.frame.name)
        .setScale(this.scaleX, this.scaleY)
        .setDepth(this.depth + layer++ / 1_000_000)
        .setVisible(this.visible && (this.accessoryVisible.get(id) ?? false))
        .setAlpha(this.alpha);
      if (this.cropHeight === null) overlay.setCrop();
      else overlay.setCrop(0, 0, this.definition.frameWidth, this.cropHeight);
    }
  }
}
