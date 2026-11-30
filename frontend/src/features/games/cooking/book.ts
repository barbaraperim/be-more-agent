import Phaser from 'phaser';
import { PERU_IMAGES, PERU_SHEETS } from '../peru/content';
import { wrapIndex } from '../peru/model';
import type { Inventory, RecipeDefinition } from '../peru/recipes';
import { PeruView } from '../peru/views';
import type { RecipeProgressSave } from '../state/save';
import { availabilityLine, bookEntry, bookRecipes } from './bookModel';
import { COOKING_TEXT } from './content';
import type { KitchenDefinition } from './kitchens';

const INK = 0x4a2e20;
const MUTED = 0x8a6a52;
const RED = 0xa8322c;
const GOLD = 0xc8902c;
const GREEN = 0x4a7a3a;
const SILHOUETTE = 0x3a2a22;

export interface BookState {
  recipes: Readonly<Record<string, RecipeProgressSave>>;
  inventory: Inventory;
  /** The kitchen when cooking ("A: cozinhar"); null when just reading. */
  kitchen: KitchenDefinition | null;
}

export type BookPress =
  | { type: 'none' }
  | { type: 'turn' }
  | { type: 'close' }
  | { type: 'select'; recipe: RecipeDefinition }
  | { type: 'blocked'; reason: string };

/**
 * "Livro de Receitas Perdidas": a worn notebook, one recipe per spread. Left page: the dish
 * (silhouette while unknown), difficulty, description, techniques and equipment. Right page:
 * ingredients with quantities (and whether they are at hand, in words), accompaniments, how
 * many times it was prepared, the best result, and whether it can be cooked here. Lost pages
 * show a torn edge. Buttons only: < > turn the pages, A selects (in a kitchen), B returns.
 *
 * Needs the restaurant's `peru-book` and `peru-dishes` textures (the restaurant and the
 * cooking scene load them).
 */
export class LostRecipeBook extends PeruView {
  private page = 0;
  private dynamic: Phaser.GameObjects.GameObject[] = [];

  constructor(
    scene: Phaser.Scene,
    private readonly state: () => BookState,
  ) {
    super(scene);
  }

  get current(): RecipeDefinition | undefined {
    return bookRecipes(this.state().recipes)[this.page];
  }

  open(recipeId?: string): void {
    this.close();
    const recipes = bookRecipes(this.state().recipes);
    if (recipeId)
      this.page = Math.max(
        0,
        recipes.findIndex((r) => r.id === recipeId),
      );
    this.veil(0.55);
    this.add(this.scene.add.image(200, 116, PERU_IMAGES.book.key));
    this.drawDecorations();
    this.render();
  }

  override close(): void {
    this.dynamic = [];
    super.close();
  }

  press(button: string): BookPress {
    const n = bookRecipes(this.state().recipes).length;
    if (button === 'b' || button === 'start') return { type: 'close' };
    if (button === 'left' || button === 'up' || button === 'right' || button === 'down') {
      this.page = wrapIndex(this.page + (button === 'left' || button === 'up' ? -1 : 1), n);
      this.render();
      return { type: 'turn' };
    }
    if (button === 'a') {
      const { kitchen } = this.state();
      if (!kitchen) return { type: 'close' };
      const recipe = this.current;
      if (!recipe) return { type: 'none' };
      const s = this.state();
      const entry = bookEntry(recipe, s.recipes, s.inventory, kitchen);
      if (entry.availability?.status === 'ready') return { type: 'select', recipe };
      return { type: 'blocked', reason: availabilityLine(entry.availability) ?? '' };
    }
    return { type: 'none' };
  }

  /** Small Andean-style marks on the corners (static, drawn once). */
  private drawDecorations(): void {
    const g = this.add(this.scene.add.graphics());
    const colors = [0xa8322c, 0xe8c15a, 0x6f8a5a];
    for (let i = 0; i < 12; i++) {
      g.fillStyle(colors[i % 3] as number, 1);
      g.fillRect(36 + i * 6, 206, 4, 2);
      g.fillRect(260 + i * 6, 206, 4, 2);
    }
  }

  /**
   * Page restoration: torn pieces drift together on the right page and glow. Resolves when
   * done (the caller then shows "Nova receita recuperada!").
   */
  async playRestoration(): Promise<void> {
    const pieces: Phaser.GameObjects.Rectangle[] = [];
    const cx = 288;
    const cy = 110;
    for (let i = 0; i < 9; i++) {
      const tx = cx - 40 + (i % 3) * 40;
      const ty = cy - 40 + Math.floor(i / 3) * 40;
      const piece = this.add(
        this.scene.add
          .rectangle(
            tx + Phaser.Math.Between(-60, 60),
            ty + Phaser.Math.Between(-50, 50),
            38,
            38,
            0xf6ecd6,
          )
          .setStrokeStyle(1, 0xc9b48e)
          .setAngle(Phaser.Math.Between(-40, 40))
          .setAlpha(0),
      );
      pieces.push(piece);
      this.scene.tweens.add({
        targets: piece,
        x: tx,
        y: ty,
        angle: 0,
        alpha: 1,
        duration: 900,
        delay: i * 70,
        ease: 'Sine.Out',
      });
    }
    await new Promise((r) => this.scene.time.delayedCall(1600, r));
    const glow = this.add(this.scene.add.rectangle(cx, cy, 124, 124, 0xfff0b0, 0.0));
    await new Promise<void>((resolve) =>
      this.scene.tweens.add({
        targets: glow,
        fillAlpha: 0.8,
        duration: 260,
        yoyo: true,
        onComplete: () => resolve(),
      }),
    );
    pieces.forEach((p) => p.destroy());
    glow.destroy();
    this.objects = this.objects.filter((o) => o.active);
    this.render();
  }

  private render(): void {
    this.dynamic.forEach((o) => o.destroy());
    this.objects = this.objects.filter((o) => o.active);
    this.dynamic = [];
    const keep = <T extends Phaser.GameObjects.GameObject>(o: T): T => {
      this.dynamic.push(o);
      return o;
    };
    const recipe = this.current;
    if (!recipe) return;
    const s = this.state();
    const e = bookEntry(recipe, s.recipes, s.inventory, s.kitchen);
    const total = bookRecipes(this.state().recipes).length;

    // --- left page
    keep(this.text(36, 20, COOKING_TEXT.bookTitle, MUTED));
    // Page counter in the lower corner (long titles never reach the binding).
    keep(this.text(188, 194, `${this.page + 1}/${total}`, MUTED).setOrigin(1, 0));
    const img = keep(
      this.add(this.scene.add.image(68, 64, PERU_SHEETS.dishes.key, recipe.frame).setScale(2)),
    );
    if (e.silhouette) img.setTint(SILHOUETTE).setTintMode(Phaser.TintModes.FILL).setAlpha(0.7);
    keep(this.text(106, 40, e.title, e.silhouette ? MUTED : RED, 86));
    if (e.difficulty) keep(this.text(106, 66, e.difficulty, GOLD));
    // Left page, stacked by the real text heights (long lists never overlap).
    let left = 100;
    if (e.description) left += keep(this.text(36, left, e.description, INK, 156)).height + 4;
    if (e.techniques.length) {
      const line = `${COOKING_TEXT.techniques}: ${e.techniques.join(', ')}`;
      keep(this.text(36, left, line, MUTED, 156));
    }

    keep(
      this.text(
        200,
        224,
        s.kitchen ? COOKING_TEXT.bookControls : COOKING_TEXT.bookReadControls,
        0xf3e6cc,
      ).setOrigin(0.5, 0),
    );

    // --- right page
    if (e.state !== 'learned') {
      const g = keep(this.add(this.scene.add.graphics()));
      g.fillStyle(0xe3d2b0, 1);
      for (let y = 30; y < 196; y += 6) g.fillRect(204 + ((y / 6) % 2) * 3, y, 4, 4);
      keep(this.text(224, 84, COOKING_TEXT.missingPage, RED));
      keep(
        this.text(
          224,
          100,
          e.state === 'page_recovered' ? COOKING_TEXT.notLearned : COOKING_TEXT.missingHint,
          MUTED,
          140,
        ),
      );
      return;
    }
    keep(this.text(212, 20, COOKING_TEXT.ingredients, RED));
    e.ingredients
      .slice(0, 8)
      .forEach((line, i) =>
        keep(
          this.text(
            212,
            34 + i * 12,
            `${line.have ? '+' : '-'} ${line.label}`,
            line.have ? INK : MUTED,
            156,
          ),
        ),
      );
    let y = 34 + Math.min(8, e.ingredients.length) * 12 + 4;
    if (e.accompaniments.length) {
      keep(
        this.text(
          212,
          y,
          `${COOKING_TEXT.accompaniments}: ${e.accompaniments.join(', ')}`,
          MUTED,
          156,
        ),
      );
      y += 24;
    }
    keep(this.text(212, y, e.prepared, INK));
    y += 12;
    if (e.best) y += keep(this.text(212, y, e.best, GOLD, 156)).height;
    if (e.equipment.length) {
      const needs = `${COOKING_TEXT.equipment}: ${e.equipment.join(', ')}`;
      const t = this.text(212, y + 4, needs, MUTED, 156);
      if (y + 4 + t.height <= 174) y += 4 + keep(t).height;
      else t.destroy(); // no room: the ingredient list comes first
    }
    // Missing ingredients are already marked in the list: a short line here.
    const line =
      e.availability?.status === 'missing_ingredients'
        ? COOKING_TEXT.missingIngredientsShort
        : availabilityLine(e.availability);
    if (line) {
      const ready = e.availability?.status === 'ready';
      keep(this.text(212, Math.max(176, y + 6), line, ready ? GREEN : MUTED, 156));
    }
  }
}
