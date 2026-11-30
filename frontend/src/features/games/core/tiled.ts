/**
 * Reusable helpers for maps made in Tiled (https://www.mapeditor.org/).
 * See docs/tiled.md for the authoring workflow and conventions.
 *
 * Conventions:
 * - Maps are exported as JSON with tilesets *embedded* (Phaser can't read .tsx).
 * - A tile collides if its tileset tile has a bool property `collides = true`,
 *   or if its whole layer has a bool property `collides = true`.
 * - Objects are identified by their Tiled `type` (called "Class" in the Tiled UI):
 *   `spawn`, `npc`, `collectible`, ... Custom properties are read with `getProperty`.
 */
import type Phaser from 'phaser';

export interface TiledTilesetAsset {
  /** The tileset's name inside Tiled (and in the exported JSON). */
  name: string;
  /** Phaser texture key for the tileset image. */
  key: string;
  url: string;
}

export interface TiledMapAsset {
  key: string;
  url: string;
  tilesets: TiledTilesetAsset[];
}

export type TiledObject = Phaser.Types.Tilemaps.TiledObject;
/** Phaser 4 may return a GPU-optimised layer; both kinds work with arcade physics. */
export type TileLayer = Phaser.Tilemaps.TilemapLayer | Phaser.Tilemaps.TilemapGPULayer;

export interface LoadedTiledMap {
  map: Phaser.Tilemaps.Tilemap;
  layers: Map<string, TileLayer>;
  /** Layers that contain at least one colliding tile: pass these to `physics.add.collider`. */
  collisionLayers: TileLayer[];
  objects(layerName: string): TiledObject[];
}

/** Call from `preload()`. Assets live in `public/assets/games/` and are bundled offline. */
export function preloadTiledMap(scene: Phaser.Scene, asset: TiledMapAsset): void {
  scene.load.tilemapTiledJSON(asset.key, asset.url);
  for (const tileset of asset.tilesets) scene.load.image(tileset.key, tileset.url);
}

export interface CreateTiledMapOptions {
  /**
   * Store empty cells as `null` instead of Tile objects. Saves a lot of memory on big maps
   * with sparse layers (decorations, roofs, collisions), which matters on the Pi.
   */
  insertNull?: boolean;
}

/** Call from `create()`. Creates every tile layer in Tiled's order and sets up collision. */
export function createTiledMap(
  scene: Phaser.Scene,
  asset: TiledMapAsset,
  options: CreateTiledMapOptions = {},
): LoadedTiledMap {
  const map = scene.make.tilemap({ key: asset.key, insertNull: options.insertNull ?? false });

  const tilesets = asset.tilesets.map((t) => {
    const tileset = map.addTilesetImage(t.name, t.key);
    if (!tileset) {
      throw new Error(
        `Tileset "${t.name}" not found in map "${asset.key}". ` +
          'Check the name in Tiled and that tilesets are embedded on export.',
      );
    }
    return tileset;
  });

  const layers = new Map<string, TileLayer>();
  const collisionLayers: TileLayer[] = [];

  for (const data of map.layers) {
    const layer = map.createLayer(data.name, tilesets);
    if (!layer) continue;
    layers.set(data.name, layer);

    if (getProperty(data, 'collides') === true) layer.setCollisionByExclusion([-1]);
    else layer.setCollisionByProperty({ collides: true });

    // With `insertNull`, empty cells are null.
    if (data.data.some((row) => row.some((tile) => tile?.collides))) collisionLayers.push(layer);
  }

  return {
    map,
    layers,
    collisionLayers,
    objects: (layerName) => map.getObjectLayer(layerName)?.objects ?? [],
  };
}

/** The object's class. Tiled 1.9 exported it as `class`, other versions as `type`. */
export function objectType(obj: TiledObject): string {
  return obj.type || (obj as { class?: string }).class || '';
}

/** Read a custom property from a Tiled object or layer. */
export function getProperty(
  source: { properties?: unknown },
  name: string,
): string | number | boolean | undefined {
  const props = source.properties;
  if (!Array.isArray(props)) return undefined;
  const found = (props as { name: string; value: string | number | boolean }[]).find(
    (p) => p.name === name,
  );
  return found?.value;
}

/** World position of an object's centre (works for points, rectangles and tile objects). */
export function objectCenter(obj: TiledObject): { x: number; y: number } {
  const x = obj.x ?? 0;
  const y = obj.y ?? 0;
  const w = obj.width ?? 0;
  const h = obj.height ?? 0;
  // Tile objects (with gid) are anchored bottom-left in Tiled.
  return obj.gid ? { x: x + w / 2, y: y - h / 2 } : { x: x + w / 2, y: y + h / 2 };
}
