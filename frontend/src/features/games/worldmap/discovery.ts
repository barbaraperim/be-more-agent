import { memoriesAt, memoryProgressLabel } from '../state/memories';
import type { MemoryId, SaveStore } from '../state/save';
import {
  allLocations,
  childLocations,
  getLocation,
  publicLocations,
  type LocationDefinition,
} from './locations';
import { FOG_CELL_TILES, FogGrid } from './model';

export type DiscoveryResult = { kind: 'new'; location: LocationDefinition } | { kind: 'known' };

/**
 * DiscoveryService: which places Luís found, in which order, which map reveals are still to
 * be shown, the fog of war and the memory stars. Everything goes through the shared SaveStore
 * (localStorage), so it survives reloads, map changes, outfit changes and fast travel.
 * No Phaser here.
 */
export class DiscoveryService {
  private fogGrid: FogGrid | null = null;
  private fogDirty = false;

  constructor(
    private readonly save: SaveStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  isDiscovered(id: string): boolean {
    return this.save.data.exploration.locations[id] !== undefined;
  }

  /** Discovers a place once. Unknown ids are ignored (returns 'known'). */
  discover(id: string): DiscoveryResult {
    const location = getLocation(id);
    if (!location || this.isDiscovered(id)) return { kind: 'known' };
    const order = Object.keys(this.save.data.exploration.locations).length + 1;
    const at = this.now().toISOString();
    // Sub-places have no landmark to draw: nothing waits to be revealed on the map.
    const revealed = location.parent !== undefined;
    this.save.update(
      (d) => {
        d.exploration.locations[id] = { at, order, revealed };
      },
      { priority: 'important', reason: 'discover_location' },
    );
    return { kind: 'new', location };
  }

  /** Discovered places, in discovery order (secret ones only once found). */
  discovered(): LocationDefinition[] {
    const entries = this.save.data.exploration.locations;
    return allLocations()
      .filter((l) => entries[l.id] !== undefined)
      .sort((a, b) => (entries[a.id]?.order ?? 0) - (entries[b.id]?.order ?? 0));
  }

  /** "3/6 locais descobertos": public places only, secret ones never count. */
  progress(): { found: number; total: number } {
    const pub = publicLocations();
    return { found: pub.filter((l) => this.isDiscovered(l.id)).length, total: pub.length };
  }

  /** "3/9 memórias descobertas" (every memory counts, wherever it lives). */
  memoryLabel(): string {
    return memoryProgressLabel(this.save.data.memories);
  }

  isRevealed(id: string): boolean {
    return this.save.data.exploration.locations[id]?.revealed === true;
  }

  /** Discovered but not yet drawn onto the map (the magical reveal plays next time). */
  pendingReveals(): LocationDefinition[] {
    return this.discovered().filter((l) => !this.isRevealed(l.id));
  }

  markRevealed(id: string): void {
    if (!this.isDiscovered(id) || this.isRevealed(id)) return;
    this.save.update((d) => {
      const entry = d.exploration.locations[id];
      if (entry) entry.revealed = true;
    });
  }

  /** Discovered memories of a place (titles may be shown; undiscovered ones never are). */
  memoriesFound(locationId: string): MemoryId[] {
    const here = memoriesAt(locationId);
    // A place also lists the memories found in its discovered sub-places (the library).
    const inside = childLocations(locationId)
      .filter((c) => this.isDiscovered(c.id))
      .flatMap((c) => memoriesAt(c.id));
    return [...here, ...inside].filter((m) => this.save.isMemoryDiscovered(m));
  }

  /** Memories found since the map last showed them (their star twinkles once). */
  newMapMemories(): MemoryId[] {
    const seen = new Set(this.save.data.exploration.mapMemoriesSeen);
    return allLocations()
      .filter((l) => this.isDiscovered(l.id) && !l.parent)
      .flatMap((l) => this.memoriesFound(l.id))
      .filter((m) => !seen.has(m));
  }

  markMapMemoriesSeen(ids: readonly MemoryId[]): void {
    if (ids.length === 0) return;
    this.save.update((d) => {
      d.exploration.mapMemoriesSeen = [...new Set([...d.exploration.mapMemoriesSeen, ...ids])];
    });
  }

  /** Something new waits on the map: show the HUD badge. */
  hasNews(): boolean {
    return this.pendingReveals().length > 0 || this.newMapMemories().length > 0;
  }

  // --- fog -------------------------------------------------------------------------------

  fog(worldWidth: number, worldHeight: number, tileSize: number): FogGrid {
    if (
      !this.fogGrid ||
      this.fogGrid.cellPx !== tileSize * FOG_CELL_TILES ||
      this.fogGrid.cols !== Math.ceil(worldWidth / (tileSize * FOG_CELL_TILES))
    ) {
      this.fogGrid = new FogGrid(
        worldWidth,
        worldHeight,
        tileSize,
        this.save.data.exploration.explored,
      );
    }
    return this.fogGrid;
  }

  /** Marks what the camera shows as explored (persisted by `flushFog`). */
  explore(x: number, y: number, w: number, h: number): void {
    if (this.fogGrid?.markRect(x, y, w, h)) this.fogDirty = true;
  }

  flushFog(): void {
    if (!this.fogDirty || !this.fogGrid) return;
    this.fogDirty = false;
    const hex = this.fogGrid.encode();
    // Passive: fog reaches the disk with the periodic save (never on every step).
    this.save.update(
      (d) => {
        d.exploration.explored = hex;
      },
      { priority: 'passive', reason: 'fog' },
    );
  }
}
