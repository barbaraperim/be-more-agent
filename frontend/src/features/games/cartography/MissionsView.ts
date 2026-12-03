import Phaser from 'phaser';
import { PALETTE, UI_FONT } from '../overworld/config';
import { UI_DEPTH, bitmapText, drawPanel } from '../overworld/ui';
import { MISSIONS_TEXT, type MissionLog } from './missions';

const DONE = 0x3f9a5a;
const LABEL = 0x7a4fb8;
const MARGIN = 8;
const PAD = 10;
/** Room for the checkbox before a step. */
const STEP_INDENT = 14;

interface Row {
  text: Phaser.GameObjects.BitmapText;
  /** Content y (before scrolling). */
  y: number;
  box?: 'done' | 'todo';
}

/**
 * The "Missões" screen opened from BMO's menu: active chapters and quests with their steps
 * (a ticked box when done), the side quests not started yet (with where they begin), then the
 * finished ones. Up/down scroll when it is long; B, A or
 * START close it.
 */
export class MissionsView {
  private readonly container: Phaser.GameObjects.Container;
  private readonly marks: Phaser.GameObjects.Graphics;
  private readonly hint: Phaser.GameObjects.BitmapText;
  private readonly rows: Row[] = [];
  private readonly view: { top: number; bottom: number };
  private scroll = 0;
  private maxScroll = 0;

  constructor(scene: Phaser.Scene, log: MissionLog) {
    const { width, height } = scene.scale;
    const w = width - MARGIN * 2;
    const h = height - MARGIN * 2;
    const panel = scene.add.graphics();
    drawPanel(panel, MARGIN, MARGIN, w, h);
    const title = bitmapText(scene, MARGIN + PAD, MARGIN + 6, MISSIONS_TEXT.title).setTint(
      PALETTE.accent,
    );
    this.marks = scene.add.graphics();
    this.hint = bitmapText(scene, 0, MARGIN + h - 16).setTint(PALETTE.muted);
    this.view = { top: MARGIN + 22, bottom: MARGIN + h - 18 };

    const left = MARGIN + PAD;
    const textWidth = w - PAD * 2;
    let y = this.view.top;
    const add = (s: string, x: number, maxWidth: number, tint: number, box?: Row['box']) => {
      const text = bitmapText(scene, x, y, s).setMaxWidth(maxWidth).setTint(tint);
      this.rows.push({ text, y, box });
      y += Math.max(UI_FONT.lineHeight, Math.ceil(text.height) + 2);
    };

    if (log.active.length === 0) add(MISSIONS_TEXT.empty, left, textWidth, PALETTE.ink);
    for (const m of log.active) {
      add(m.label, left, textWidth, LABEL);
      add(m.title, left, textWidth, PALETTE.ink);
      for (const step of m.steps) {
        add(
          step.text,
          left + STEP_INDENT,
          textWidth - STEP_INDENT,
          step.done ? PALETTE.muted : PALETTE.ink,
          step.done ? 'done' : 'todo',
        );
      }
      y += 6;
    }
    if (log.pending.length > 0) {
      add(MISSIONS_TEXT.pending, left, textWidth, LABEL);
      for (const p of log.pending) {
        add(p.title, left + STEP_INDENT, textWidth - STEP_INDENT, PALETTE.ink, 'todo');
        add(p.hint, left + STEP_INDENT, textWidth - STEP_INDENT, PALETTE.muted);
      }
      y += 6;
    }
    if (log.completed.length > 0) {
      add(MISSIONS_TEXT.done, left, textWidth, DONE);
      for (const t of log.completed)
        add(t, left + STEP_INDENT, textWidth - STEP_INDENT, PALETTE.muted, 'done');
    }

    this.maxScroll = Math.max(0, y - this.view.bottom);
    this.hint.setText(this.maxScroll > 0 ? MISSIONS_TEXT.scrollHint : MISSIONS_TEXT.hint);
    this.hint.setX(Math.round(MARGIN + w - PAD - this.hint.width));

    this.container = scene.add
      .container(0, 0, [panel, title, this.marks, ...this.rows.map((r) => r.text), this.hint])
      .setScrollFactor(0)
      .setDepth(UI_DEPTH + 6);
    this.layout();
  }

  /** True while it stays open. */
  press(button: string): boolean {
    if (button === 'up' || button === 'down') {
      const next = Phaser.Math.Clamp(
        this.scroll + (button === 'down' ? UI_FONT.lineHeight * 2 : -UI_FONT.lineHeight * 2),
        0,
        this.maxScroll,
      );
      if (next !== this.scroll) {
        this.scroll = next;
        this.layout();
      }
      return true;
    }
    return !(button === 'a' || button === 'b' || button === 'start' || button === 'select');
  }

  destroy(): void {
    this.container.destroy();
  }

  /** Rows only show when they fit entirely in the panel (no mask: cheap on the Pi). */
  private layout(): void {
    const g = this.marks.clear();
    for (const row of this.rows) {
      const y = row.y - this.scroll;
      const visible = y >= this.view.top && y + row.text.height <= this.view.bottom + 1;
      row.text.setY(y).setVisible(visible);
      if (!visible || !row.box) continue;
      const bx = row.text.x - STEP_INDENT + 2;
      const by = y + 2;
      g.fillStyle(PALETTE.ink, 1).fillRect(bx, by, 8, 8);
      g.fillStyle(PALETTE.paper, 1).fillRect(bx + 1, by + 1, 6, 6);
      if (row.box === 'done') {
        // A tick, drawn (the pixel font has no check mark).
        g.fillStyle(DONE, 1)
          .fillRect(bx + 1, by + 4, 2, 2)
          .fillRect(bx + 2, by + 5, 2, 2)
          .fillRect(bx + 3, by + 4, 2, 2)
          .fillRect(bx + 4, by + 3, 2, 2)
          .fillRect(bx + 5, by + 2, 2, 2)
          .fillRect(bx + 6, by + 1, 2, 2);
      }
    }
  }
}
