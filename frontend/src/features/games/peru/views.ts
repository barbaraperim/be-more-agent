import Phaser from 'phaser';
import type { RecipeProgressSave } from '../state/save';
import { UI_DEPTH, bitmapText } from '../overworld/ui';
import {
  LANDSCAPES,
  MENU,
  PERU_IMAGES,
  PERU_SHEETS,
  landscapeFrame,
  type LandscapeId,
} from './content';
import { wrapIndex } from './model';
import { DIFFICULTY_NAMES } from '../cooking/types';
import {
  MENU_RECIPES,
  ingredientById,
  recipeView,
  type Inventory,
  type RecipeDefinition,
} from './recipes';

const DEPTH = UI_DEPTH - 5;
const INK = 0x4a2e20;
const MUTED = 0x8a6a52;
const RED = 0xa8322c;
const GOLD = 0xc8902c;
const SILHOUETTE = 0x3a2a22;

/** Base for the restaurant's full-screen views: everything fixed to the camera. */
export abstract class PeruView {
  protected objects: Phaser.GameObjects.GameObject[] = [];

  constructor(protected readonly scene: Phaser.Scene) {}

  get isOpen(): boolean {
    return this.objects.length > 0;
  }

  close(): void {
    this.objects.forEach((o) => o.destroy());
    this.objects = [];
  }

  protected add<T extends Phaser.GameObjects.GameObject>(o: T, depth = DEPTH): T {
    const c = o as unknown as Phaser.GameObjects.Components.ScrollFactor &
      Phaser.GameObjects.Components.Depth;
    c.setScrollFactor(0);
    c.setDepth(depth);
    this.objects.push(o);
    return o;
  }

  protected text(x: number, y: number, s: string, tint = INK, maxWidth = 0) {
    const t = this.add(bitmapText(this.scene, x, y, s).setTint(tint), DEPTH + 2);
    if (maxWidth) t.setMaxWidth(maxWidth);
    return t;
  }

  protected veil(alpha = 0.6): void {
    const { width, height } = this.scene.scale;
    this.add(
      this.scene.add.rectangle(0, 0, width, height, 0x1a1014, alpha).setOrigin(0),
      DEPTH - 1,
    );
  }
}

// --- the menu ----------------------------------------------------------------------------

/**
 * The menu card: nine dishes in a 3x3 grid on the left, the selected dish on the right.
 * Every dish name is on the menu, but its picture stays a silhouette until Luís inspects it
 * (A). Inspecting discovers the dish; it never teaches the recipe.
 */
export class MenuView extends PeruView {
  private cursor = 0;
  private dynamic: Phaser.GameObjects.GameObject[] = [];

  constructor(
    scene: Phaser.Scene,
    private readonly state: () => {
      recipes: Readonly<Record<string, RecipeProgressSave>>;
      inventory: Inventory;
    },
    private readonly onInspect: (recipe: RecipeDefinition) => void,
  ) {
    super(scene);
  }

  open(): void {
    this.close();
    this.veil();
    this.add(this.scene.add.image(200, 116, PERU_IMAGES.menu.key));
    this.text(40, 24, MENU.title, RED);
    this.text(200, 224, MENU.hint, 0xf3e6cc).setOrigin(0.5, 0);
    this.render();
  }

  override close(): void {
    this.dynamic = [];
    super.close();
  }

  /** Returns 'close' on B, otherwise keeps the menu open. */
  press(button: string): 'close' | 'none' {
    if (button === 'b' || button === 'start') return 'close';
    const col = this.cursor % 3;
    const row = Math.floor(this.cursor / 3);
    if (button === 'left') this.cursor = row * 3 + wrapIndex(col - 1, 3);
    else if (button === 'right') this.cursor = row * 3 + wrapIndex(col + 1, 3);
    else if (button === 'up') this.cursor = wrapIndex(row - 1, 3) * 3 + col;
    else if (button === 'down') this.cursor = wrapIndex(row + 1, 3) * 3 + col;
    else if (button === 'a') {
      const recipe = MENU_RECIPES[this.cursor];
      if (recipe) this.onInspect(recipe);
    }
    this.render();
    return 'none';
  }

  get selected(): RecipeDefinition | undefined {
    return MENU_RECIPES[this.cursor];
  }

  private render(): void {
    this.dynamic.forEach((o) => {
      o.destroy();
      this.objects = this.objects.filter((x) => x !== o);
    });
    this.dynamic = [];
    const keep = <T extends Phaser.GameObjects.GameObject>(o: T): T => {
      this.dynamic.push(o);
      return o;
    };
    const { recipes, inventory } = this.state();
    MENU_RECIPES.forEach((recipe, i) => {
      const view = recipeView(recipe, recipes, inventory);
      const x = 52 + (i % 3) * 44;
      const y = 60 + Math.floor(i / 3) * 46;
      if (i === this.cursor) {
        const g = keep(this.add(this.scene.add.graphics(), DEPTH + 1));
        g.lineStyle(1, RED, 1).strokeRect(x - 19.5, y - 19.5, 39, 39);
      }
      const img = keep(
        this.add(this.scene.add.image(x, y, PERU_SHEETS.dishes.key, recipe.frame), DEPTH + 2),
      );
      if (!view.progress.discovered)
        img.setTint(SILHOUETTE).setTintMode(Phaser.TintModes.FILL).setAlpha(0.75);
    });
    const recipe = MENU_RECIPES[this.cursor];
    if (!recipe) return;
    const view = recipeView(recipe, recipes, inventory);
    const x = 184;
    keep(this.text(x, 40, recipe.name, RED));
    keep(
      this.text(
        x,
        52,
        `${recipe.kind === 'bebida' ? 'Bebida' : 'Prato'} · ${DIFFICULTY_NAMES[recipe.difficulty]}`,
        GOLD,
      ),
    );
    if (view.progress.discovered) {
      keep(this.text(x, 66, recipe.description, INK, 168));
      const names = recipe.ingredients.map((i) => ingredientById(i.id)?.name ?? i.id).join(', ');
      keep(this.text(x, 120, `Ingredientes: ${names}`, MUTED, 168));
      keep(
        this.text(
          x,
          184,
          view.progress.learned ? 'Receita aprendida' : 'Receita: ainda não aprendida',
          view.progress.learned ? GOLD : MUTED,
        ),
      );
    } else {
      keep(this.text(x, 70, 'A: ver o prato', MUTED));
    }
  }
}

// --- the recipe book ---------------------------------------------------------------------

// --- TV slideshow and painting close-ups ---------------------------------------------------------

/** The TV's slideshow of Peruvian landscapes (pixel art, no video): auto-advances. */
export class SlideshowView extends PeruView {
  private index = 0;
  private image?: Phaser.GameObjects.Image;
  private caption?: Phaser.GameObjects.BitmapText;
  private timer?: Phaser.Time.TimerEvent;

  open(hint: string): void {
    this.close();
    this.veil(0.7);
    const g = this.add(this.scene.add.graphics());
    g.fillStyle(0x1c1c22, 1).fillRect(96, 36, 208, 144);
    g.fillStyle(0x2c2c34, 1).fillRect(98, 38, 204, 140);
    g.fillStyle(0xd6453a, 1).fillRect(290, 172, 3, 2);
    this.image = this.add(
      this.scene.add.image(200, 106, PERU_SHEETS.landscapes.key, 0).setScale(2),
      DEPTH + 1,
    );
    this.caption = this.text(200, 186, '', 0xf3e6cc).setOrigin(0.5, 0);
    this.text(200, 222, hint, 0xc9b48e).setOrigin(0.5, 0);
    this.show(0);
    this.timer = this.scene.time.addEvent({
      delay: 3800,
      loop: true,
      callback: () => this.show(this.index + 1),
    });
  }

  override close(): void {
    this.timer?.remove();
    this.timer = undefined;
    super.close();
  }

  press(button: string): 'close' | 'none' {
    if (button === 'a' || button === 'b' || button === 'start') return 'close';
    if (button === 'left' || button === 'right') {
      this.show(this.index + (button === 'left' ? -1 : 1));
      this.timer?.reset({ delay: 3800, loop: true, callback: () => this.show(this.index + 1) });
    }
    return 'none';
  }

  private show(index: number): void {
    this.index = wrapIndex(index, LANDSCAPES.length);
    const slide = LANDSCAPES[this.index];
    if (!slide || !this.image) return;
    const image = this.image;
    this.scene.tweens.add({
      targets: image,
      alpha: 0.2,
      duration: 160,
      yoyo: true,
      onYoyo: () => image.setFrame(landscapeFrame(slide.id)),
    });
    this.caption?.setText(slide.title);
  }
}

/** A larger view of a framed landscape (Machu Picchu, Vinicunca). */
export class PaintingView extends PeruView {
  open(id: LandscapeId, title: string): void {
    this.close();
    this.veil(0.75);
    const g = this.add(this.scene.add.graphics());
    g.fillStyle(0x2e2a33, 1).fillRect(52, 6, 296, 204);
    g.fillStyle(0x6b4530, 1).fillRect(54, 8, 292, 200);
    g.fillStyle(0x8c5e40, 1).fillRect(54, 8, 292, 3);
    g.fillStyle(0xf3e6cc, 1).fillRect(60, 14, 280, 188);
    this.add(
      this.scene.add.image(200, 108, PERU_SHEETS.landscapes.key, landscapeFrame(id)).setScale(2.75),
      DEPTH + 1,
    );
    this.text(200, 214, title, 0xf2c14e).setOrigin(0.5, 0);
  }
}
