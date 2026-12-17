import Phaser from 'phaser';
import { PALETTE, UI_FONT } from '../overworld/config';
import { UI_DEPTH, bitmapText, drawPanel } from '../overworld/ui';
import { MISSIONS_TEXT, currentPhaseIndex, type MissionPhase } from './missions';

const DONE = 0x3f9a5a;
const LABEL = 0x7a4fb8;
const MARGIN = 8;
const PAD = 10;
/** Room for the checkbox (or the cursor) before a row. */
const STEP_INDENT = 14;

interface Row {
  text: Phaser.GameObjects.BitmapText;
  /** Content y (before scrolling). */
  y: number;
  box?: 'done' | 'todo';
}

/**
 * The "Missões" screen opened from BMO's menu, in two steps:
 *
 * - **Fases**: the phases unlocked so far (Capítulo I, II...), each "em andamento" or
 *   "concluída". Up/down choose, A opens; B closes. It opens with the current phase selected.
 * - **One phase**: its objectives (a ticked box when done), then only its own side quests
 *   (going, to do with where they begin, finished). Left/right go to the previous/next phase,
 *   up/down scroll when it is long, B goes back to the list.
 *
 * START or SELECT close it from anywhere.
 */
export class MissionsView {
  private readonly scene: Phaser.Scene;
  private readonly container: Phaser.GameObjects.Container;
  private readonly title: Phaser.GameObjects.BitmapText;
  private readonly marks: Phaser.GameObjects.Graphics;
  private readonly hint: Phaser.GameObjects.BitmapText;
  private readonly view: { top: number; bottom: number; left: number; width: number };
  private readonly right: number;
  private rows: Row[] = [];
  private mode: 'list' | 'phase' = 'list';
  private cursor: number;
  private scroll = 0;
  private maxScroll = 0;

  constructor(
    scene: Phaser.Scene,
    private readonly phases: readonly MissionPhase[],
  ) {
    this.scene = scene;
    const { width, height } = scene.scale;
    const w = width - MARGIN * 2;
    const h = height - MARGIN * 2;
    const panel = scene.add.graphics();
    drawPanel(panel, MARGIN, MARGIN, w, h);
    this.title = bitmapText(scene, MARGIN + PAD, MARGIN + 6, MISSIONS_TEXT.title).setTint(
      PALETTE.accent,
    );
    this.marks = scene.add.graphics();
    this.hint = bitmapText(scene, 0, MARGIN + h - 16).setTint(PALETTE.muted);
    this.view = {
      top: MARGIN + 22,
      bottom: MARGIN + h - 18,
      left: MARGIN + PAD,
      width: w - PAD * 2,
    };
    this.right = MARGIN + w - PAD;
    this.cursor = currentPhaseIndex(phases);
    this.container = scene.add
      .container(0, 0, [panel, this.title, this.marks, this.hint])
      .setScrollFactor(0)
      .setDepth(UI_DEPTH + 6);
    this.render();
  }

  /** True while it stays open. */
  press(button: string): boolean {
    if (button === 'start' || button === 'select') return false;
    if (this.mode === 'list') {
      if (button === 'b' || this.phases.length === 0) return false;
      if (button === 'up' || button === 'down') {
        const n = this.phases.length;
        this.cursor = (this.cursor + (button === 'down' ? 1 : -1) + n) % n;
        this.render();
      } else if (button === 'a') {
        this.mode = 'phase';
        this.scroll = 0;
        this.render();
      }
      return true;
    }
    if (button === 'b') {
      this.mode = 'list';
      this.render();
    } else if (button === 'left' || button === 'right') {
      const next = this.cursor + (button === 'right' ? 1 : -1);
      if (next >= 0 && next < this.phases.length) {
        this.cursor = next;
        this.scroll = 0;
        this.render();
      }
    } else if (button === 'up' || button === 'down') {
      const next = Phaser.Math.Clamp(
        this.scroll + (button === 'down' ? UI_FONT.lineHeight * 2 : -UI_FONT.lineHeight * 2),
        0,
        this.maxScroll,
      );
      if (next !== this.scroll) {
        this.scroll = next;
        this.layout();
      }
    }
    return true;
  }

  destroy(): void {
    this.container.destroy();
  }

  // --- content -------------------------------------------------------------------------------

  private render(): void {
    for (const r of this.rows) r.text.destroy();
    this.rows = [];
    if (this.mode === 'list') this.renderList();
    else this.renderPhase();
    this.container.add(this.rows.map((r) => r.text));
    this.hint.setX(Math.round(this.right - this.hint.width));
    this.layout();
  }

  private add(y: number, s: string, indent: number, tint: number, box?: Row['box']): number {
    const text = bitmapText(this.scene, this.view.left + indent, y, s)
      .setMaxWidth(this.view.width - indent)
      .setTint(tint);
    this.rows.push({ text, y, box });
    return y + Math.max(UI_FONT.lineHeight, Math.ceil(text.height) + 2);
  }

  private renderList(): void {
    this.title.setText(`${MISSIONS_TEXT.title}: ${MISSIONS_TEXT.phasesTitle}`);
    let y = this.view.top;
    if (this.phases.length === 0) {
      this.add(y, MISSIONS_TEXT.empty, 0, PALETTE.ink);
      this.hint.setText(MISSIONS_TEXT.closeHint);
      this.maxScroll = 0;
      return;
    }
    this.phases.forEach((p, i) => {
      const selected = i === this.cursor;
      const state = p.status === 'completed' ? MISSIONS_TEXT.phaseDone : MISSIONS_TEXT.phaseActive;
      y = this.add(
        y,
        `${selected ? '> ' : '  '}${p.label} (${state})`,
        0,
        selected ? PALETTE.accent : LABEL,
      );
      y = this.add(y, p.title, STEP_INDENT, selected ? PALETTE.ink : PALETTE.muted);
      y += 4;
    });
    // Keep the selected phase in view.
    const sel = this.rows[this.cursor * 2];
    const bottom = (this.rows[this.cursor * 2 + 1]?.y ?? 0) + UI_FONT.lineHeight;
    this.maxScroll = Math.max(0, y - this.view.bottom);
    this.scroll = Phaser.Math.Clamp(
      Math.max(0, bottom - this.view.bottom, Math.min(this.scroll, (sel?.y ?? 0) - this.view.top)),
      0,
      this.maxScroll,
    );
    this.hint.setText(MISSIONS_TEXT.listHint);
  }

  private renderPhase(): void {
    const p = this.phases[this.cursor];
    if (!p) return;
    const n = this.phases.length;
    this.title.setText(`${MISSIONS_TEXT.title}  (${this.cursor + 1}/${n})`);
    let y = this.view.top;
    y = this.add(y, p.label, 0, LABEL);
    y = this.add(y, p.title, 0, PALETTE.ink);
    for (const step of p.steps) {
      y = this.add(
        y,
        step.text,
        STEP_INDENT,
        step.done ? PALETTE.muted : PALETTE.ink,
        step.done ? 'done' : 'todo',
      );
    }
    y += 6;
    y = this.add(y, MISSIONS_TEXT.sideTitle, 0, LABEL);
    const { active, pending, completed } = p.side;
    if (active.length + pending.length + completed.length === 0) {
      y = this.add(y, MISSIONS_TEXT.noSide, STEP_INDENT, PALETTE.muted);
    }
    for (const m of active) {
      y = this.add(y, m.title, STEP_INDENT, PALETTE.ink);
      for (const step of m.steps) {
        y = this.add(
          y,
          step.text,
          STEP_INDENT * 2,
          step.done ? PALETTE.muted : PALETTE.ink,
          step.done ? 'done' : 'todo',
        );
      }
    }
    if (pending.length > 0) {
      y = this.add(y, MISSIONS_TEXT.pending, STEP_INDENT, PALETTE.muted);
      for (const m of pending) {
        y = this.add(y, m.title, STEP_INDENT * 2, PALETTE.ink, 'todo');
        y = this.add(y, m.hint, STEP_INDENT * 2, PALETTE.muted);
      }
    }
    if (completed.length > 0) {
      y = this.add(y, MISSIONS_TEXT.done, STEP_INDENT, DONE);
      for (const t of completed) y = this.add(y, t, STEP_INDENT * 2, PALETTE.muted, 'done');
    }
    this.maxScroll = Math.max(0, y - this.view.bottom);
    this.scroll = Math.min(this.scroll, this.maxScroll);
    this.hint.setText(this.maxScroll > 0 ? MISSIONS_TEXT.phaseScrollHint : MISSIONS_TEXT.phaseHint);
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
