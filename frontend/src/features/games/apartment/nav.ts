import type { Point } from '../overworld/world';

/**
 * Tile pathfinding for characters walking around a home (Babi between her favourite spots,
 * Sirius going to his bowl through doorways). Pure: built from a "is this tile solid?"
 * function, so it is unit-tested without Phaser.
 */
export interface Tile {
  tx: number;
  ty: number;
}

export class NavGrid {
  constructor(
    private readonly width: number,
    private readonly height: number,
    private readonly isSolid: (tx: number, ty: number) => boolean,
    readonly tileSize = 16,
  ) {}

  walkable(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < this.width && ty < this.height && !this.isSolid(tx, ty);
  }

  tileAt(p: Point): Tile {
    // Feet sit just above the bottom of a tile: test a couple of pixels higher.
    return { tx: Math.floor(p.x / this.tileSize), ty: Math.floor((p.y - 2) / this.tileSize) };
  }

  /** Where the feet go on a tile (bottom-centre, like Tiled points). */
  feetOf(t: Tile): Point {
    return {
      x: t.tx * this.tileSize + this.tileSize / 2,
      y: t.ty * this.tileSize + this.tileSize - 2,
    };
  }

  /** The walkable tile nearest to `t` (itself if walkable), searching in rings. */
  nearestWalkable(t: Tile, maxRadius = 4): Tile | null {
    for (let r = 0; r <= maxRadius; r++) {
      for (let oy = -r; oy <= r; oy++) {
        for (let ox = -r; ox <= r; ox++) {
          if (Math.max(Math.abs(ox), Math.abs(oy)) !== r) continue;
          if (this.walkable(t.tx + ox, t.ty + oy)) return { tx: t.tx + ox, ty: t.ty + oy };
        }
      }
    }
    return null;
  }

  /**
   * Shortest 4-directional path from `from` to `to` (both included), or null if `to` cannot
   * be reached. Start/goal on a solid tile snap to the nearest walkable one.
   */
  path(from: Tile, to: Tile): Tile[] | null {
    const start = this.nearestWalkable(from);
    const goal = this.nearestWalkable(to);
    if (!start || !goal) return null;
    const key = (t: Tile) => t.ty * this.width + t.tx;
    const came = new Map<number, number>([[key(start), -1]]);
    const queue: Tile[] = [start];
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i] as Tile;
      if (cur.tx === goal.tx && cur.ty === goal.ty) {
        const out: Tile[] = [];
        let k = key(cur);
        while (k !== -1) {
          out.push({ tx: k % this.width, ty: Math.floor(k / this.width) });
          k = came.get(k) ?? -1;
        }
        return out.reverse();
      }
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const n = { tx: cur.tx + dx, ty: cur.ty + dy };
        if (!this.walkable(n.tx, n.ty) || came.has(key(n))) continue;
        came.set(key(n), key(cur));
        queue.push(n);
      }
    }
    return null;
  }

  /** A path as feet positions, keeping only the corners (straight runs collapse). */
  waypoints(from: Point, to: Point): Point[] | null {
    const tiles = this.path(this.tileAt(from), this.tileAt(to));
    if (!tiles) return null;
    const corners = tiles.filter((t, i) => {
      const prev = tiles[i - 1];
      const next = tiles[i + 1];
      if (!prev || !next) return i > 0; // drop the start tile, keep the goal
      return prev.tx - t.tx !== t.tx - next.tx || prev.ty - t.ty !== t.ty - next.ty;
    });
    return corners.map((t) => this.feetOf(t));
  }
}
