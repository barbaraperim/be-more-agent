import Phaser from 'phaser';
import { UI_DEPTH, bitmapText } from '../overworld/ui';
import { EDITOR } from './content';

const DEPTH = UI_DEPTH - 5;

/**
 * The princess's computer screen: a little pixel code editor with the `be-more-affection`
 * project. The code is abstract (coloured bars): no real source code, keys or files.
 */
export class CodeEditorView {
  private container: Phaser.GameObjects.Container | null = null;
  private timer?: Phaser.Time.TimerEvent;

  constructor(private readonly scene: Phaser.Scene) {}

  open(): void {
    this.close();
    const { scene } = this;
    const { width } = scene.scale;
    const w = 300;
    const h = 168;
    const x = Math.round((width - w) / 2);
    const y = 12;
    const g = scene.add.graphics();
    // monitor bezel, window, title bar
    g.fillStyle(0x231f25, 1).fillRect(x - 6, y - 6, w + 12, h + 12);
    g.fillStyle(0x1e2633, 1).fillRect(x, y, w, h);
    g.fillStyle(0x2c3546, 1).fillRect(x, y, w, 12);
    for (const [i, c] of [0xe0569a, 0xe3b04b, 0x8a9a72].entries()) {
      g.fillStyle(c, 1).fillRect(x + 5 + i * 7, y + 4, 4, 4);
    }
    // sidebar with the project tree
    g.fillStyle(0x18202b, 1).fillRect(x, y + 12, 86, h - 24);
    // status bar
    g.fillStyle(0x7e2a3e, 1).fillRect(x, y + h - 12, w, 12);
    const title = bitmapText(scene, x + 30, y + 2, `${EDITOR.title} — editor`).setTint(0xf4ead2);
    const tree = EDITOR.tree.map((line, i) =>
      bitmapText(scene, x + 4, y + 16 + i * 11, line).setTint(i === 0 ? 0xf4d27a : 0xa7a3a4),
    );
    const status = bitmapText(scene, x + 4, y + h - 11, EDITOR.tags.join(' · ')).setTint(0xf4ead2);
    const comment = bitmapText(scene, x + 94, y + 16, EDITOR.comment).setTint(0x8a9a72);

    // abstract code: indented coloured bars, typed in one by one
    const code = scene.add.graphics();
    const colours = [0x7fd3c4, 0xeb9655, 0xf4d27a, 0xa3b28a, 0xe0569a, 0xf4ead2];
    const lines = Array.from({ length: 11 }, (_, i) => ({
      indent: [0, 1, 2, 2, 1, 2, 3, 3, 2, 1, 0][i] ?? 0,
      parts: [((i * 7) % 4) + 3, ((i * 5) % 6) + 4, ((i * 3) % 5) + 2],
    }));
    let shown = 0;
    const draw = () => {
      code.clear();
      lines.slice(0, shown).forEach((line, i) => {
        let cx = x + 94 + line.indent * 10;
        const cy = y + 30 + i * 10;
        code.fillStyle(0x4a5568, 1).fillRect(x + 88, cy, 3, 4);
        line.parts.forEach((len, j) => {
          code.fillStyle(colours[(i + j * 2) % colours.length] ?? 0xffffff, 1);
          code.fillRect(cx, cy, len * 4, 4);
          cx += len * 4 + 4;
        });
      });
      // blinking cursor
      if (shown < lines.length || Math.floor(scene.time.now / 400) % 2 === 0) {
        const last = lines[Math.max(0, shown - 1)];
        code
          .fillStyle(0xf4ead2, 1)
          .fillRect(x + 94 + (last?.indent ?? 0) * 10, y + 30 + shown * 10, 2, 6);
      }
    };
    this.timer = scene.time.addEvent({
      delay: 120,
      loop: true,
      callback: () => {
        if (shown < lines.length) shown += 1;
        draw();
      },
    });
    draw();

    // a tiny BMO in the corner, waving from the screen
    const bmo = scene.add.graphics();
    const bx = x + w - 26;
    const by = y + h - 40;
    bmo.fillStyle(0x3f8f8a, 1).fillRect(bx, by, 18, 22);
    bmo.fillStyle(0xbfe8d0, 1).fillRect(bx + 2, by + 2, 14, 10);
    bmo
      .fillStyle(0x231f25, 1)
      .fillRect(bx + 5, by + 5, 2, 2)
      .fillRect(bx + 11, by + 5, 2, 2);
    bmo.fillRect(bx + 7, by + 9, 4, 1);
    bmo.fillStyle(0xe3b04b, 1).fillRect(bx + 3, by + 15, 4, 2);
    bmo.fillStyle(0xd6453a, 1).fillRect(bx + 12, by + 15, 3, 3);

    this.container = scene.add
      .container(0, 0, [g, code, title, ...tree, status, comment, bmo])
      .setScrollFactor(0)
      .setDepth(DEPTH)
      .setAlpha(0);
    scene.tweens.add({ targets: this.container, alpha: 1, duration: 220 });
  }

  close(): void {
    this.timer?.remove();
    this.timer = undefined;
    this.container?.destroy();
    this.container = null;
  }
}
