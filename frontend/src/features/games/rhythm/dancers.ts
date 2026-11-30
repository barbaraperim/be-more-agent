import type Phaser from 'phaser';
import type { Direction } from '../characters/types';
import type { Character } from '../entities/Character';
import type { RhythmEffects } from '../state/settings';
import { moveFor, type DanceHook, type DanceMove, type DancerStyle } from './dance';
import type { RhythmLane } from './types';

/**
 * Applies dance moves to a character (Phaser side of dance.ts). Moves are built from facings,
 * the walk cycle and small hops, so any character with the standard sheet can dance. A move
 * in progress is not interrupted by the next beat. Effects "reduced" halves every hop;
 * "off" keeps only the facing changes (no motion at all).
 */
export class Dancer {
  private busyUntil = 0;
  private readonly baseY: number;
  private readonly baseX: number;
  private tweens: Phaser.Tweens.Tween[] = [];
  private timers: Phaser.Time.TimerEvent[] = [];
  private flip = false;

  constructor(
    private readonly scene: Phaser.Scene,
    readonly sprite: Character,
    readonly style: DancerStyle,
    private readonly effects: () => RhythmEffects,
    private readonly onCheer?: (x: number, y: number) => void,
  ) {
    this.baseY = sprite.y;
    this.baseX = sprite.x;
  }

  hook(hook: DanceHook): void {
    const move = moveFor(hook, this.style);
    if (!move) return;
    const lane = hook.type === 'hit' ? hook.lane : null;
    // Small beat moves wait for bigger ones to finish; reactions always play.
    const small = move === 'bob' || move === 'sway';
    if (small && this.scene.time.now < this.busyUntil) return;
    this.play(move, lane);
  }

  play(move: DanceMove, lane: RhythmLane | null = null): void {
    const fx = this.effects();
    const amp = fx === 'full' ? 1 : fx === 'reduced' ? 0.5 : 0;
    const s = this.sprite;
    const hop = (px: number, ms: number) => {
      if (amp === 0) return;
      this.stopTweens();
      s.y = this.baseY;
      this.tweens.push(
        this.scene.tweens.add({
          targets: s,
          y: this.baseY - Math.max(1, Math.round(px * amp)),
          duration: ms,
          yoyo: true,
          ease: 'Sine.Out',
          onComplete: () => {
            s.y = this.baseY;
          },
        }),
      );
    };
    const facings = (list: readonly Direction[], ms: number) => {
      this.clearTimers();
      list.forEach((d, i) => {
        this.timers.push(this.scene.time.delayedCall(i * ms, () => s.active && s.stopAndFace(d)));
      });
      this.busyUntil = this.scene.time.now + list.length * ms;
    };
    switch (move) {
      case 'bob':
        hop(3, 90);
        break;
      case 'sway':
        this.flip = !this.flip;
        s.stopAndFace(this.flip ? 'left' : 'right');
        break;
      case 'step': {
        const dir: Direction = lane ?? 'down';
        s.playInPlace('walk', dir);
        this.clearTimers();
        this.timers.push(
          this.scene.time.delayedCall(
            180,
            () => s.active && s.stopAndFace(dir === 'up' ? 'down' : dir),
          ),
        );
        this.busyUntil = this.scene.time.now + 180;
        hop(2, 80);
        break;
      }
      case 'spin':
        facings(['down', 'right', 'up', 'left', 'down'], 70);
        hop(5, 160);
        break;
      case 'cape_swirl':
        facings(['down', 'left', 'up', 'right', 'down'], 120);
        hop(4, 260);
        break;
      case 'jump':
        hop(8, 160);
        this.busyUntil = this.scene.time.now + 320;
        break;
      case 'stumble': {
        if (amp === 0) break;
        this.stopTweens();
        s.x = this.baseX;
        this.tweens.push(
          this.scene.tweens.add({
            targets: s,
            x: this.baseX + 2 * amp,
            duration: 50,
            yoyo: true,
            repeat: 2,
            onComplete: () => {
              s.x = this.baseX;
            },
          }),
        );
        this.busyUntil = this.scene.time.now + 300;
        break;
      }
      case 'pose':
        this.clearTimers();
        s.stopAndFace('down');
        break;
      case 'dramatic_lean':
        facings(['left', 'left', 'down'], 220);
        hop(2, 300);
        break;
      case 'clap':
        facings(['left', 'right', 'left', 'down'], 90);
        break;
      case 'cheer':
        hop(6, 150);
        this.onCheer?.(s.x, s.y - s.displayHeight - 2);
        this.busyUntil = this.scene.time.now + 300;
        break;
    }
  }

  destroy(): void {
    this.stopTweens();
    this.clearTimers();
  }

  private stopTweens(): void {
    for (const t of this.tweens) t.stop();
    this.tweens = [];
  }

  private clearTimers(): void {
    for (const t of this.timers) t.remove();
    this.timers = [];
  }
}
