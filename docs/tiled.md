# Making maps with Tiled

Games use maps made in [Tiled](https://www.mapeditor.org/) (1.10 or newer), exported to
JSON and loaded by Phaser through `frontend/src/features/games/core/tiled.ts`.

The town map has its own conventions (layers, object classes, location ids, the Tiled
project file and the generator). See **[overworld.md](overworld.md)**. This page covers the
general workflow.

## Where things live

```text
frontend/
├── game-design/tiled/          ← sources you edit in Tiled (not shipped)
│   ├── maps/demo.tmx
│   └── tilesets/demo-tiles.tsx
└── public/assets/games/        ← what the game loads (bundled, works offline)
    ├── tilemaps/demo.json      ← exported from maps/demo.tmx
    ├── tilesets/demo-tiles.png ← the only copy of the image; .tsx points here
    ├── sprites/
    └── audio/
```

## Conventions

| Thing                   | Convention                                                                                                              |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Tile size               | 16×16 px                                                                                                                |
| Screen                  | 400×240 game pixels = 25×15 tiles (scaled 2× on an 800×480 display). Bigger maps scroll; the camera follows the player. |
| Tile layers             | Any names. Created in Tiled's order (bottom to top).                                                                    |
| Collision (per tile)    | In the **tileset**, select tiles → add custom bool property `collides = true`.                                          |
| Collision (whole layer) | On a **tile layer**, add bool property `collides = true`.                                                               |
| Objects                 | One object layer named `Objects`. Each object's **Class** (Tiled 1.9+, exported as `type`) says what it is.             |
| Spawn                   | Point object, Class `spawn`, Name `player`.                                                                             |
| Collectibles            | Point object, Class `collectible`.                                                                                      |
| NPCs                    | Point object, Class `npc`, optional string property `message`.                                                          |
| Interactive things      | Any Class you invent, read with `objectType(obj)` and `getProperty(obj, 'name')`.                                       |

Use **point** or **rectangle** objects; `objectCenter()` returns the centre of either.

## Create a new map

1. **Tileset image**: draw a PNG of 16×16 tiles (no spacing/margin is simplest) and put it in
   `public/assets/games/tilesets/`.
2. **Tileset**: in Tiled, _File → New → New Tileset…_, "Based on Tileset Image", pick the PNG,
   save the `.tsx` in `game-design/tiled/tilesets/`. Set `collides` on solid tiles.
3. **Map**: _File → New → New Map…_, Orthogonal, tile size 16×16, fixed size (e.g. 25×15).
   Save as `.tmx` in `game-design/tiled/maps/`.
4. Paint tile layers, add an `Objects` layer with at least a `spawn` point.

## Export (important)

Phaser can't read external `.tsx` tilesets, so tilesets must be **embedded** in the JSON:

1. _Edit → Preferences → General → Export Options_ → tick **Embed tilesets**
   (and optionally **Resolve object types and properties**).
2. _File → Export As…_ → `JSON map files (*.tmj *.json)` → save to
   `public/assets/games/tilemaps/<name>.json`.
3. Next time, _File → Export_ (Ctrl+E) repeats the same export. The demo map already
   has its export target set.

From the command line (CI or scripts):

```bash
tiled --embed-tilesets --export-map json \
  frontend/game-design/tiled/maps/demo.tmx frontend/public/assets/games/tilemaps/demo.json
```

The JSON keeps an `image` path to the tileset, but Phaser ignores it. Images are loaded
by URL in code (next step).

## Use it in a scene

```ts
const MAP: TiledMapAsset = {
  key: 'forest-map',
  url: 'assets/games/tilemaps/forest.json',
  // `name` must match the tileset name in Tiled
  tilesets: [{ name: 'forest-tiles', key: 'forest-tiles', url: 'assets/games/tilesets/forest-tiles.png' }],
};

preload() { preloadTiledMap(this, MAP); }

create() {
  const tiled = createTiledMap(this, MAP);              // all layers + collision
  const objects = tiled.objects('Objects');
  const spawn = objects.find((o) => objectType(o) === 'spawn');
  // ... create the player at objectCenter(spawn), then:
  for (const layer of tiled.collisionLayers) this.physics.add.collider(player, layer);
}
```

See `scenes/DemoScene.ts` for a complete example.

## Pixel-art tips

- The game runs with `pixelArt: true` (nearest-neighbour filtering) and `roundPixels: true`.
- If you see thin lines between tiles when the camera scrolls, extrude the tileset
  (e.g. with `tile-extruder`) and set margin/spacing accordingly in Tiled.
- Keep sprites on the 16 px grid and use integer positions where possible.
