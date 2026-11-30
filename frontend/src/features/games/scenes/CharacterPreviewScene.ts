import Phaser from 'phaser';
import type { ButtonName } from '../../../protocol/events';
import { createCharacterAnimations, preloadCharacters } from '../characters/assets';
import { CORE_CHARACTER_IDS as CHARACTER_IDS } from '../characters/registry';
import { getBridge } from '../core/createGame';
import { Character } from '../entities/Character';
import { PALETTE, UI_FONT } from '../overworld/config';
import { isDirection } from '../overworld/directions';
import { OutfitMenu } from '../overworld/ui';
import type { Direction } from '../overworld/world';

const SCALE = 3;

/**
 * Dev-only sprite viewer: every character side by side, enlarged with nearest-neighbour scaling.
 *
 * D-pad: facing. A: walk/idle. SELECT: next character. START: outfit menu for the selected
 * character. B: exit (GameHost).
 */
export class CharacterPreviewScene extends Phaser.Scene {
  private characters: Character[] = [];
  private labels: Phaser.GameObjects.BitmapText[] = [];
  private selected = 0;
  private facing: Direction = 'down';
  private walking = false;
  private menu: OutfitMenu | null = null;
  private readonly menus = new Map<Character, OutfitMenu>();
  private status!: Phaser.GameObjects.BitmapText;
  private pending: ButtonName[] = [];

  constructor() {
    super('character-preview');
  }

  preload(): void {
    preloadCharacters(this);
    this.load.bitmapFont(UI_FONT.key, UI_FONT.png, UI_FONT.xml);
  }

  create(): void {
    this.menus.clear();
    this.menu = null;
    createCharacterAnimations(this);
    this.cameras.main.setBackgroundColor(PALETTE.paper);
    const { width, height } = this.scale;
    const step = width / CHARACTER_IDS.length;
    const feetY = Math.round(height * 0.62);

    this.characters = CHARACTER_IDS.map((id, i) => {
      const c = new Character(this, Math.round(step * (i + 0.5)), feetY, id);
      c.setScale(SCALE);
      (c.body as Phaser.Physics.Arcade.Body).setEnable(false);
      return c;
    });
    this.labels = this.characters.map((c) =>
      this.add
        .bitmapText(c.x, feetY + 8, UI_FONT.key, c.definition.name, UI_FONT.size)
        .setOrigin(0.5, 0),
    );
    this.status = this.add
      .bitmapText(8, height - 2 * UI_FONT.lineHeight - 6, UI_FONT.key, '', UI_FONT.size)
      .setTint(PALETTE.ink);
    this.refresh();

    const bridge = getBridge(this);
    const unsubscribe = bridge.input.subscribe((button, action) => {
      if (action === 'press') this.pending.push(button);
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, unsubscribe);
    this.events.once(Phaser.Scenes.Events.DESTROY, unsubscribe);
  }

  update(): void {
    for (const button of this.pending.splice(0)) this.onButton(button);
  }

  private onButton(button: ButtonName): void {
    if (this.menu?.isOpen) {
      if (!this.menu.press(button)) this.menu = null;
      this.refresh();
      return;
    }
    if (isDirection(button)) {
      this.facing = button;
    } else if (button === 'a') {
      this.walking = !this.walking;
    } else if (button === 'select') {
      this.selected = (this.selected + 1) % this.characters.length;
    } else if (button === 'start') {
      const c = this.characters[this.selected];
      if (c) {
        if (!this.menus.has(c)) this.menus.set(c, new OutfitMenu(this, c));
        this.menu = this.menus.get(c) ?? null;
        this.menu?.open();
      }
    }
    this.refresh();
  }

  private refresh(): void {
    for (const c of this.characters) c.playInPlace(this.walking ? 'walk' : 'idle', this.facing);
    this.labels.forEach((label, i) =>
      label.setTint(i === this.selected ? PALETTE.accent : PALETTE.ink),
    );
    const c = this.characters[this.selected];
    if (!c) return;
    const extras = c.accessories
      .filter((a) => c.isAccessoryVisible(a.id))
      .map((a) => a.label)
      .join(', ');
    this.status.setText(
      [
        `${c.definition.name}: ${c.outfit.label}${extras ? ` + ${extras}` : ''} - ${this.facing} - ${this.walking ? 'walk' : 'idle'}`,
        'Setas: direção  A: andar  SELECT: próximo  START: roupas',
      ].join('\n'),
    );
  }
}
