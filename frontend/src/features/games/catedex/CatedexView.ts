import Phaser from 'phaser';
import { loadImage } from '../apartment/media';
import { CHARACTERS } from '../characters/registry';
import { catById, type CatDefinition, type CatId } from '../cats/definitions';
import { bitmapText, UI_DEPTH } from '../overworld/ui';
import type { SaveData } from '../state/save';
import {
  CATEDEX_TEXT,
  PROFILE_SECTIONS,
  catedexCounter,
  catedexEntry,
  catedexList,
  formatNumber,
  profileSection,
  type CatedexListEntry,
} from './model';

const DEPTH = UI_DEPTH + 20;
/** Where the right page's text must end (the book's cream page ends at 222). */
const PAGE_BOTTOM = 218;
const INK = 0x4a2e20;
const MUTED = 0x8a6a52;
const BROWN = 0x6b4a2e;
const CREAM = 0xf3e6c8;
const CREAM_SHADE = 0xe6d5b0;
const PAW = 0xe0cda4;
const GREEN = 0x4a7a3a;
const SILHOUETTE = 0x3a2a22;
const TAB_COLORS = [0xc8902c, 0x6f8a5a, 0xa8322c, 0x5a7aa8, 0x8a5aa8, 0xd0708a];
const ROWS = 3;

/** Photos already looked for this session: texture key, or null when missing. */
const photoCache = new Map<string, string | null>();

function photoKey(id: string): string {
  return `catedex-photo:${id}`;
}

/** Loads an owner-supplied local photo on demand. Resolves to a texture key, or null. */
export async function loadCatPhoto(
  scene: Phaser.Scene,
  def: CatDefinition,
): Promise<string | null> {
  if (!def.photo) return null;
  const key = photoKey(def.id);
  if (photoCache.has(key)) return photoCache.get(key) ?? null;
  if (scene.textures.exists(key)) {
    photoCache.set(key, key);
    return key;
  }
  const img = await loadImage(def.photo.url);
  if (!img || !scene.sys.isActive()) {
    photoCache.set(key, null);
    return null;
  }
  if (!scene.textures.exists(key)) scene.textures.addImage(key, img);
  photoCache.set(key, key);
  return key;
}

/** Little paw prints walking across (notifications, decorations). Fire-and-forget. */
export function pawTrail(scene: Phaser.Scene, x: number, y: number, depth = UI_DEPTH + 4): void {
  for (let i = 0; i < 4; i++) {
    const g = scene.add.graphics().setScrollFactor(0).setDepth(depth).setAlpha(0);
    drawPaw(g, x + i * 12, y + (i % 2 === 0 ? 0 : -5), 0xc89a6a);
    scene.tweens.add({
      targets: g,
      alpha: { from: 0, to: 1 },
      delay: i * 180,
      duration: 160,
      yoyo: true,
      hold: 500,
      onComplete: () => g.destroy(),
    });
  }
}

function drawPaw(g: Phaser.GameObjects.Graphics, x: number, y: number, color: number): void {
  g.fillStyle(color, 1);
  g.fillRect(x - 2, y, 5, 4);
  g.fillRect(x - 1, y - 1, 3, 1);
  g.fillRect(x - 3, y - 3, 2, 2);
  g.fillRect(x - 1, y - 4, 2, 2);
  g.fillRect(x + 1, y - 4, 2, 2);
  g.fillRect(x + 3, y - 3, 2, 2);
}

type Mode = { kind: 'list'; cursor: number } | { kind: 'profile'; id: CatId; section: number };

export interface CatedexCallbacks {
  /** The profile of a cat was opened (save `viewed`, `catedex.profileViewed`). */
  onProfileViewed(id: CatId): void;
}

/**
 * The Catedex: a cream notebook with brown borders and paw prints. List: number, pixel
 * portrait (a silhouette until met), name, habitat and status; the selected cat is shown
 * large on the right page. Profile: portrait (or the owner's local photo) on the left, one
 * section per page on the right (Identificação, Habitat, Personalidade, Comportamentos
 * observados, Memórias), with tabs and a page-turn. Buttons only:
 * D-pad moves, A opens / switches photo, B returns.
 */
export class CatedexView {
  private statics: Phaser.GameObjects.GameObject[] = [];
  private dynamic: Phaser.GameObjects.GameObject[] = [];
  private mode: Mode = { kind: 'list', cursor: 0 };
  private showPhoto = true;
  private photoReady: string | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly data: () => Readonly<SaveData>,
    private readonly callbacks: CatedexCallbacks,
  ) {}

  get isOpen(): boolean {
    return this.statics.length > 0;
  }

  open(catId?: CatId): void {
    this.close();
    this.drawBook();
    const list = catedexList(this.data());
    const index = catId ? list.findIndex((e) => e.id === catId) : -1;
    if (catId && index >= 0 && list[index]?.registered) this.openProfile(catId);
    else {
      this.mode = { kind: 'list', cursor: Math.max(0, index) };
      this.render();
    }
  }

  close(): void {
    [...this.statics, ...this.dynamic].forEach((o) => o.destroy());
    this.statics = [];
    this.dynamic = [];
  }

  /** False when the Catedex closed. */
  press(button: string): boolean {
    const m = this.mode;
    const list = catedexList(this.data());
    if (m.kind === 'list') {
      if (button === 'b' || button === 'start') {
        this.close();
        return false;
      }
      if (button === 'up' || button === 'down' || button === 'left' || button === 'right') {
        const step = button === 'up' || button === 'left' ? -1 : 1;
        m.cursor = (m.cursor + step + list.length) % Math.max(1, list.length);
        this.render();
      } else if (button === 'a') {
        const e = list[m.cursor];
        if (e?.registered) this.openProfile(e.id);
      }
      return true;
    }
    if (button === 'b' || button === 'start') {
      const cursor = Math.max(
        0,
        list.findIndex((e) => e.id === m.id),
      );
      this.mode = { kind: 'list', cursor };
      this.render();
      return true;
    }
    if (button === 'left' || button === 'right') {
      const n = PROFILE_SECTIONS.length;
      m.section = (m.section + (button === 'left' ? -1 : 1) + n) % n;
      this.turnPage(button === 'left' ? -1 : 1);
    } else if (button === 'up' || button === 'down') {
      const known = list.filter((e) => e.registered);
      const i = known.findIndex((e) => e.id === m.id);
      const next = known[(i + (button === 'up' ? -1 : 1) + known.length) % known.length];
      if (next && next.id !== m.id) this.openProfile(next.id, m.section);
    } else if (button === 'a') {
      this.showPhoto = !this.showPhoto;
      this.render();
    }
    return true;
  }

  // --- drawing ---------------------------------------------------------------------------

  private add<T extends Phaser.GameObjects.GameObject>(o: T, dynamic: boolean, depth = DEPTH): T {
    const c = o as unknown as Phaser.GameObjects.Components.ScrollFactor &
      Phaser.GameObjects.Components.Depth;
    c.setScrollFactor(0);
    c.setDepth(depth);
    (dynamic ? this.dynamic : this.statics).push(o);
    return o;
  }

  private text(x: number, y: number, s: string, tint = INK, maxWidth = 0) {
    const t = this.add(bitmapText(this.scene, x, y, s).setTint(tint), true, DEPTH + 2);
    if (maxWidth) t.setMaxWidth(maxWidth);
    return t;
  }

  private drawBook(): void {
    const { width, height } = this.scene.scale;
    this.add(this.scene.add.rectangle(0, 0, width, height, 0x1a1014, 0.6).setOrigin(0), false);
    const g = this.add(this.scene.add.graphics(), false);
    g.fillStyle(BROWN, 1).fillRect(18, 12, 364, 216);
    g.fillStyle(0x4d3420, 1).fillRect(18, 224, 364, 4);
    g.fillStyle(CREAM, 1).fillRect(24, 16, 172, 206).fillRect(204, 16, 172, 206);
    g.fillStyle(CREAM_SHADE, 1).fillRect(194, 16, 2, 206).fillRect(204, 16, 2, 206);
    g.fillStyle(0x4d3420, 1).fillRect(196, 14, 8, 210);
    // Faint paw prints in the corners.
    for (const [x, y] of [
      [40, 206],
      [52, 200],
      [348, 206],
      [360, 200],
      [178, 24],
      [222, 24],
    ] as const) {
      drawPaw(g, x, y, PAW);
    }
  }

  private render(): void {
    this.dynamic.forEach((o) => o.destroy());
    this.dynamic = [];
    if (this.mode.kind === 'list') this.renderList(this.mode.cursor);
    else this.renderProfile(this.mode.id, this.mode.section);
  }

  private portrait(id: CatId, x: number, y: number, scale: number, known: boolean): void {
    const def = catById(id);
    if (!def) return;
    const sheet = CHARACTERS[def.characterId].outfits[0]?.sheet.key;
    if (!sheet || !this.scene.textures.exists(sheet)) return;
    const img = this.add(this.scene.add.image(x, y, sheet, 0).setScale(scale), true, DEPTH + 1);
    if (!known) img.setTint(SILHOUETTE).setTintMode(Phaser.TintModes.FILL).setAlpha(0.8);
  }

  private renderList(cursor: number): void {
    const d = this.data();
    const list = catedexList(d);
    this.text(32, 22, CATEDEX_TEXT.title, BROWN);
    this.text(32, 34, CATEDEX_TEXT.subtitle, MUTED);
    this.text(188, 22, catedexCounter(d), MUTED).setOrigin(1, 0);
    if (!list.length) {
      this.text(32, 60, CATEDEX_TEXT.empty, MUTED, 156);
      return;
    }
    const page = Math.floor(cursor / ROWS);
    list.slice(page * ROWS, page * ROWS + ROWS).forEach((e, i) => {
      const y = 52 + i * 50;
      const selected = page * ROWS + i === cursor;
      const g = this.add(this.scene.add.graphics(), true, DEPTH + 0.5);
      if (selected) g.fillStyle(CREAM_SHADE, 1).fillRect(28, y - 3, 164, 46);
      g.fillStyle(BROWN, 1).fillRect(32, y, 38, 38);
      g.fillStyle(0xfbf3df, 1).fillRect(33, y + 1, 36, 36);
      this.portrait(e.id, 51, y + 19, 2, e.registered);
      this.row(e, 76, y);
    });
    const pages = Math.ceil(list.length / ROWS);
    if (pages > 1) this.text(110, 204, `${page + 1}/${pages}`, MUTED).setOrigin(0.5, 0);
    const sel = list[cursor];
    if (sel) this.preview(sel);
    this.text(200, 229, CATEDEX_TEXT.listHint, 0xf3e6c8).setOrigin(0.5, 0);
  }

  private row(e: CatedexListEntry, x: number, y: number): void {
    this.text(x, y, e.number, MUTED);
    this.text(188, y, e.status, e.registered ? GREEN : MUTED).setOrigin(1, 0);
    this.text(x, y + 12, e.name, INK);
    this.text(x, y + 24, e.habitat, MUTED, 112);
  }

  private preview(e: CatedexListEntry): void {
    const g = this.add(this.scene.add.graphics(), true, DEPTH + 0.5);
    g.fillStyle(BROWN, 1).fillRect(249, 40, 82, 82);
    g.fillStyle(0xfbf3df, 1).fillRect(251, 42, 78, 78);
    this.portrait(e.id, 290, 81, 4, e.registered);
    this.text(290, 132, `${e.number} ${e.name}`, INK).setOrigin(0.5, 0);
    this.text(290, 146, e.habitat, MUTED).setOrigin(0.5, 0);
    this.text(290, 160, e.status, e.registered ? GREEN : MUTED).setOrigin(0.5, 0);
    if (e.registered) this.text(290, 196, CATEDEX_TEXT.open, BROWN).setOrigin(0.5, 0);
    else this.text(214, 176, CATEDEX_TEXT.lockedHint, MUTED, 152);
  }

  private openProfile(id: CatId, section = 0): void {
    this.mode = { kind: 'profile', id, section };
    this.photoReady = null;
    this.showPhoto = true;
    this.callbacks.onProfileViewed(id);
    this.render();
    const def = catById(id);
    if (!def?.photo) return;
    void loadCatPhoto(this.scene, def).then((key) => {
      const m = this.mode;
      if (!key || !this.isOpen || m.kind !== 'profile' || m.id !== id) return;
      this.photoReady = key;
      this.render();
    });
  }

  private renderProfile(id: CatId, section: number): void {
    const def = catById(id);
    if (!def) return;
    const d = this.data();
    // Left page: who it is.
    this.text(32, 22, formatNumber(def.number), MUTED);
    this.text(32, 34, def.name, BROWN);
    const g = this.add(this.scene.add.graphics(), true, DEPTH + 0.5);
    g.fillStyle(BROWN, 1).fillRect(36, 52, 148, 108);
    g.fillStyle(0xfbf3df, 1).fillRect(38, 54, 144, 104);
    const photo = this.showPhoto ? this.photoReady : null;
    if (photo) {
      const img = this.add(this.scene.add.image(110, 106, photo), true, DEPTH + 1);
      // Whole photo, aspect ratio kept (never cropped or stretched).
      const s = Math.min(140 / img.width, 100 / img.height);
      img.setScale(s);
    } else {
      this.portrait(id, 110, 112, 5, true);
    }
    this.text(32, 166, def.habitat.label, MUTED, 156);
    const at = catedexEntry(d, id)?.at;
    if (at) {
      const day = new Date(at);
      const stamp = `${String(day.getDate()).padStart(2, '0')}/${String(day.getMonth() + 1).padStart(2, '0')}/${day.getFullYear()}`;
      this.text(32, 180, `${def?.feminine ? 'Registrada' : 'Registrado'} em ${stamp}`, MUTED, 156);
    }
    // Right page: one section.
    this.renderSection(def, section);
    // Tabs on the right edge.
    const tabs = this.add(this.scene.add.graphics(), true, DEPTH + 0.5);
    PROFILE_SECTIONS.forEach((_, i) => {
      const color = TAB_COLORS[i % TAB_COLORS.length] as number;
      const w = i === section ? 7 : 4;
      tabs.fillStyle(color, 1).fillRect(382, 24 + i * 30, w, 22);
    });
    const hint = def.photo ? CATEDEX_TEXT.profileHint : CATEDEX_TEXT.profileHintNoPhoto;
    this.text(200, 229, hint, 0xf3e6c8).setOrigin(0.5, 0);
  }

  private renderSection(def: CatDefinition, section: number): void {
    const info = PROFILE_SECTIONS[section];
    if (!info) return;
    const title = this.text(212, 22, info.title, BROWN, 136);
    this.text(370, 22, `${section + 1}/${PROFILE_SECTIONS.length}`, MUTED).setOrigin(1, 0);
    // Long titles wrap ("Comportamentos observados"): the body starts below them.
    const top = Math.max(46, 22 + title.height + 10);
    const made = profileSection(this.data(), def, info.id).map((line) =>
      this.text(214, top, line.text, line.locked ? MUTED : INK, 154),
    );
    const place = (gap: number): number => {
      let y = top;
      for (const t of made) {
        t.setY(y);
        y += t.height + gap;
      }
      return y - gap;
    };
    // The page ends at 218: a long section (Sirius has eight behaviours) packs its lines
    // closer instead of leaving the last ones out.
    if (place(6) > PAGE_BOTTOM && place(3) > PAGE_BOTTOM) place(1);
    for (const t of made) t.setVisible(t.y + t.height <= PAGE_BOTTOM + 2);
  }

  /** The right page turns: a cream leaf folds over, the new section appears. */
  private turnPage(direction: number): void {
    this.render();
    const leaf = this.add(
      this.scene.add
        .rectangle(direction > 0 ? 204 : 376, 16, 172, 206, CREAM)
        .setOrigin(direction > 0 ? 0 : 1, 0),
      true,
      DEPTH + 5,
    );
    const shade = this.add(
      this.scene.add.rectangle(leaf.x, 16, 2, 206, CREAM_SHADE).setOrigin(leaf.originX, 0),
      true,
      DEPTH + 5,
    );
    this.scene.tweens.add({
      targets: [leaf, shade],
      scaleX: 0,
      duration: 200,
      ease: 'Sine.In',
      onComplete: () => {
        leaf.destroy();
        shade.destroy();
      },
    });
  }
}
