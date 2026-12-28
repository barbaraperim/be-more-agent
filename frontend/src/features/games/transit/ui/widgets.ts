import { at } from '../network';
import type Phaser from 'phaser';
import { LINE_COLORS } from '../content';
import { C, DEPTH, SCREEN, fit, panel, text, textWidth, type AppContext } from './kit';

/**
 * Async widgets for the BMO Transit app, all driven by the D-pad, A and B:
 * menus, confirmations, BMO's lines, a colour picker and an on-screen keyboard. Each draws
 * into the overlay layer, awaits buttons and cleans up after itself.
 */

export interface MenuItem {
  id: string;
  label: string;
  /** Shown under the list for the focused item. */
  hint?: string;
  disabled?: boolean;
  /** A colour chip before the label. */
  color?: number;
}

const ROW = 13;

/** A popup list. Resolves with the chosen id, or null (B). Disabled items show their hint. */
export async function menu(
  ctx: AppContext,
  title: string,
  items: readonly MenuItem[],
  options: { cursor?: number; legend?: string } = {},
): Promise<string | null> {
  const { scene, overlay } = ctx;
  const maxRows = 9;
  const widest = Math.max(
    textWidth(scene, title),
    ...items.map((i) => textWidth(scene, i.label) + (i.color !== undefined ? 12 : 0)),
  );
  const w = Math.min(300, Math.max(150, widest + 28));
  const rows = Math.min(maxRows, items.length);
  const hasHints = items.some((i) => i.hint);
  const h = 22 + rows * ROW + (hasHints ? 26 : 6);
  const x = Math.round((SCREEN.w - w) / 2);
  const y = Math.round((SCREEN.h - h) / 2);
  let cursor = Math.min(Math.max(0, options.cursor ?? 0), items.length - 1);
  let top = 0;
  const box = ctx.scene.add.container(0, 0);
  overlay.add(box);
  ctx.legend(options.legend ?? 'A: escolher   B: voltar');
  const draw = () => {
    box.removeAll(true);
    const veil = scene.add.graphics();
    veil.fillStyle(0x000000, 0.35);
    veil.fillRect(0, 0, SCREEN.w, SCREEN.h);
    panel(veil, x, y, w, h);
    veil.fillStyle(C.night, 1);
    veil.fillRoundedRect(x + 1, y + 1, w - 2, 16, { tl: 3, tr: 3, bl: 0, br: 0 });
    box.add(veil);
    box.add(text(scene, x + 8, y + 3, fit(scene, title, w - 16), C.cream));
    if (cursor < top) top = cursor;
    if (cursor >= top + rows) top = cursor - rows + 1;
    items.slice(top, top + rows).forEach((item, k) => {
      const i = top + k;
      const ry = y + 20 + k * ROW;
      if (i === cursor) {
        const sel = scene.add.graphics();
        sel.fillStyle(C.focus, 1);
        sel.fillRoundedRect(x + 4, ry - 1, w - 8, ROW, 2);
        box.add(sel);
      }
      let tx = x + 10;
      if (item.color !== undefined) {
        const chip = scene.add.graphics();
        chip.fillStyle(C.ink, 1);
        chip.fillRect(tx - 1, ry + 2, 9, 9);
        chip.fillStyle(item.color, 1);
        chip.fillRect(tx, ry + 3, 7, 7);
        box.add(chip);
        tx += 12;
      }
      box.add(
        text(
          scene,
          tx,
          ry,
          fit(scene, item.label, x + w - tx - 8),
          item.disabled ? C.disabled : C.ink,
        ),
      );
    });
    if (items.length > rows) {
      if (top > 0) box.add(text(scene, x + w - 14, y + 18, '▲', C.muted));
      if (top + rows < items.length)
        box.add(text(scene, x + w - 14, y + 20 + (rows - 1) * ROW, '▼', C.muted));
    }
    const hint = items[cursor]?.hint;
    if (hasHints && hint) {
      const t = text(scene, x + 8, y + h - 26, '', C.muted);
      t.setMaxWidth(w - 16).setText(hint);
      box.add(t);
    }
  };
  draw();
  try {
    for (;;) {
      const b = await ctx.input.next();
      if (b === 'up') cursor = (cursor - 1 + items.length) % items.length;
      else if (b === 'down') cursor = (cursor + 1) % items.length;
      else if (b === 'a') {
        const item = items[cursor];
        if (item && !item.disabled) return item.id;
      } else if (b === 'b' || b === 'start') return null;
      draw();
    }
  } finally {
    box.destroy(true);
  }
}

export async function confirm(
  ctx: AppContext,
  title: string,
  yes = 'Sim',
  no = 'Não',
): Promise<boolean> {
  return (
    (await menu(ctx, title, [
      { id: 'no', label: no },
      { id: 'yes', label: yes },
    ])) === 'yes'
  );
}

/** BMO's mini face, for its lines. */
export function bmoFace(g: Phaser.GameObjects.Graphics, x: number, y: number, s = 1): void {
  g.fillStyle(C.ink, 1);
  g.fillRoundedRect(x - s, y - s, 22 * s + 2 * s, 18 * s + 2 * s, 3);
  g.fillStyle(C.bmo, 1);
  g.fillRoundedRect(x, y, 22 * s, 18 * s, 3);
  g.fillStyle(C.bmoScreen, 1);
  g.fillRect(x + 3 * s, y + 3 * s, 16 * s, 10 * s);
  g.fillStyle(C.ink, 1);
  g.fillRect(x + 7 * s, y + 6 * s, 2 * s, 2 * s);
  g.fillRect(x + 13 * s, y + 6 * s, 2 * s, 2 * s);
  g.fillRect(x + 8 * s, y + 10 * s, 6 * s, 1 * s);
}

/** Lines in a box at the bottom; A or B advances. */
export async function say(
  ctx: AppContext,
  speaker: string,
  pages: readonly string[],
): Promise<void> {
  const { scene, overlay } = ctx;
  const box = scene.add.container(0, 0);
  overlay.add(box);
  ctx.legend('A: continuar');
  const isBmo = speaker.startsWith('BMO');
  const tx = isBmo ? 44 : 14;
  // Long lines become several pages of at most three lines each.
  const wrapped = pages.flatMap((p) => splitPage(scene, p, SCREEN.w - tx - 16, 3));
  try {
    for (const page of wrapped) {
      box.removeAll(true);
      const g = scene.add.graphics();
      const h = speaker ? 54 : 44;
      const y = SCREEN.h - SCREEN.footer - h - 4;
      panel(g, 6, y, SCREEN.w - 12, h);
      if (isBmo) bmoFace(g, 14, y + 8);
      box.add(g);
      if (speaker) box.add(text(scene, tx, y + 4, speaker, C.bmoDark));
      const body = text(scene, tx, y + (speaker ? 17 : 6), '', C.ink);
      body.setMaxWidth(SCREEN.w - tx - 16).setText(page);
      box.add(body);
      box.add(text(scene, SCREEN.w - 20, y + h - 14, '▼', C.muted));
      for (;;) {
        const b = await ctx.input.next();
        if (b === 'a' || b === 'b' || b === 'start') break;
      }
    }
  } finally {
    box.destroy(true);
  }
}

/** Splits a text into pages of at most `lines` wrapped lines of `width` px. */
export function splitPage(
  scene: Phaser.Scene,
  value: string,
  width: number,
  lines: number,
): string[] {
  const words = value.split(' ');
  const out: string[] = [];
  let page: string[] = [];
  let line = '';
  const flushLine = () => {
    page.push(line);
    line = '';
    if (page.length === lines) {
      out.push(page.join(' '));
      page = [];
    }
  };
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (line && textWidth(scene, next) > width) {
      flushLine();
      line = w;
    } else line = next;
  }
  if (line) flushLine();
  if (page.length) out.push(page.join(' '));
  return out.length ? out : [value];
}

/** A row of swatches (line colours). Resolves with a colour id, or null. */
export async function pickLineColor(
  ctx: AppContext,
  current: string,
  taken: ReadonlySet<string>,
): Promise<string | null> {
  return menu(
    ctx,
    'Cor da linha',
    LINE_COLORS.map((c) => ({
      id: c.id,
      label: `${c.name}${taken.has(c.id) && c.id !== current ? ' (já usada)' : ''}`,
      color: c.hex,
    })),
    {
      cursor: Math.max(
        0,
        LINE_COLORS.findIndex((c) => c.id === current),
      ),
    },
  );
}

// --- on-screen keyboard ---------------------------------------------------------------------------

const KEYS_UPPER = ['ABCDEFGHIJ', 'KLMNOPQRST', 'UVWXYZÇ-.!', 'ÁÉÍÓÚÃÕÂÊÔ', '0123456789'];
const KEYS_LOWER = ['abcdefghij', 'klmnopqrst', 'uvwxyzç-.!', 'áéíóúãõâêô', '0123456789'];
const ACTIONS = ['aA', 'Espaço', 'Apagar', 'Sugerir', 'OK'] as const;

/**
 * Types a name with the D-pad: letters (upper/lower case, Portuguese accents, digits) and the
 * actions aA, Espaço, Apagar, Sugerir (BMO's ideas, cycling), OK. B erases a letter (or
 * cancels when empty); START confirms. Resolves with the text, or null when cancelled.
 */
export async function keyboard(
  ctx: AppContext,
  title: string,
  initial: string,
  suggestions: readonly string[],
  maxLength: number,
): Promise<string | null> {
  const { scene, overlay } = ctx;
  let value = initial;
  let upper = false;
  let row = 0;
  let col = 0;
  let suggestion = Math.max(0, suggestions.indexOf(initial) + 1);
  const box = scene.add.container(0, 0).setDepth(DEPTH);
  overlay.add(box);
  ctx.legend('A: tecla   B: apagar   segure ▲: OK');
  const x0 = 50;
  const y0 = 40;
  const kw = 30;
  const kh = 22;
  const rows = () => (upper ? KEYS_UPPER : KEYS_LOWER);
  const rowCount = KEYS_UPPER.length + 1;
  const colsIn = (r: number) => (r === KEYS_UPPER.length ? ACTIONS.length : 10);
  const draw = () => {
    box.removeAll(true);
    const g = scene.add.graphics();
    g.fillStyle(0x000000, 0.45);
    g.fillRect(0, 0, SCREEN.w, SCREEN.h);
    panel(g, 40, 4, 320, 216);
    g.fillStyle(C.night, 1);
    g.fillRoundedRect(41, 5, 318, 16, { tl: 3, tr: 3, bl: 0, br: 0 });
    // the field
    g.fillStyle(0xffffff, 1);
    g.fillRect(x0, 24, 300, 14);
    g.lineStyle(1, C.ink, 1);
    g.strokeRect(x0, 24, 300, 14);
    rows().forEach((keys, r) => {
      [...keys].forEach((_k, c) => {
        const kx = x0 + c * kw;
        const ky = y0 + 4 + r * kh;
        const focused = r === row && c === col;
        g.fillStyle(focused ? C.focus : C.panelShade, 1);
        g.fillRoundedRect(kx + 1, ky + 1, kw - 2, kh - 2, 3);
        if (focused) {
          g.lineStyle(1, C.ink, 1);
          g.strokeRoundedRect(kx + 1, ky + 1, kw - 2, kh - 2, 3);
        }
      });
    });
    const ay = y0 + 4 + KEYS_UPPER.length * kh;
    const aw = 300 / ACTIONS.length;
    ACTIONS.forEach((_a, c) => {
      const focused = row === KEYS_UPPER.length && col === c;
      g.fillStyle(focused ? C.focus : c === ACTIONS.length - 1 ? C.bmo : C.panelShade, 1);
      g.fillRoundedRect(x0 + c * aw + 1, ay + 1, aw - 2, kh - 2, 3);
    });
    box.add(g);
    box.add(text(scene, 48, 7, title, C.cream));
    const shown = fit(scene, value, 280);
    box.add(text(scene, x0 + 4, 25, shown, C.ink));
    box.add(text(scene, x0 + 6 + textWidth(scene, shown), 25, '_', C.red));
    box.add(text(scene, x0 + 300 - 30, 7, `${[...value].length}/${maxLength}`, C.cream));
    rows().forEach((keys, r) => {
      [...keys].forEach((k, c) => {
        box.add(
          text(scene, x0 + c * kw + kw / 2 - textWidth(scene, k) / 2, y0 + 4 + r * kh + 5, k),
        );
      });
    });
    ACTIONS.forEach((a, c) => {
      box.add(text(scene, x0 + c * aw + aw / 2 - textWidth(scene, a) / 2, ay + 5, a));
    });
  };
  const type = (s: string) => {
    if ([...value].length < maxLength) value += s;
  };
  draw();
  try {
    for (;;) {
      const b = await ctx.input.next();
      if (b === 'up') row = (row - 1 + rowCount) % rowCount;
      else if (b === 'down') row = (row + 1) % rowCount;
      else if (b === 'left') col = (col - 1 + colsIn(row)) % colsIn(row);
      else if (b === 'right') col = (col + 1) % colsIn(row);
      else if (b === 'b') {
        if (!value) return null;
        value = [...value].slice(0, -1).join('');
      } else if (b === 'start') {
        if (value.trim()) return value.trim();
      } else if (b === 'a') {
        if (row < KEYS_UPPER.length) {
          type(at([...at(rows(), row)], col));
        } else {
          const action = at(ACTIONS, col);
          if (action === 'aA') upper = !upper;
          else if (action === 'Espaço') type(' ');
          else if (action === 'Apagar') value = [...value].slice(0, -1).join('');
          else if (action === 'Sugerir' && suggestions.length) {
            value = at(suggestions, suggestion % suggestions.length);
            suggestion++;
          } else if (action === 'OK' && value.trim()) return value.trim();
        }
      }
      col = Math.min(col, colsIn(row) - 1);
      draw();
    }
  } finally {
    box.destroy(true);
  }
}
