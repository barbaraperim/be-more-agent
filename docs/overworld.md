# Overworld — the town of Be More Affection

The first playable map: a small town that mixes **Bauru** (Brazil) with **Villa Borghese**
(Rome). Walk around as Warrior Luís, read the landmarks and knock on the doors of the six
places that future quests and memories will use.

![Overworld preview (half scale)](images/overworld-preview.png)

## Layout

The relative positions follow the hand-drawn placement draft, with wider gaps between places
(streets, trees, benches and a few small houses in between):

```text
 ┌───────────────────────────── Rua do Norte ──────────────────────────────┐
 │ Restaurante Peruano      houses          houses        houses            │
 │                                                                          │
 │ Residencial Up Club  │      ♥ Villa Borghese ♥       │  pracinha         │
 │ (Luís, spawn)        │  lake + Tempio di Esculapio   │                   │
 │                      │  Galleria Borghese, parterre  │  Golden Park      │
 │ praça + coreto       │  Piazza di Siena              │  (Babi)           │
 │                      │  Goethe monument              │                   │
 │                      │  Fontana dei Cavalli Marini   │                   │
 ├──────────────────────┴──────── Rua do Bar ────────────┴───────────────────┤
 │                     UBA Taverna (concrete courtyard)                     │
 ├─────────────── Av. Eng. Luiz Edmundo Carrijo Coube ──────────(rotatória)─┤
 │ bosque (dirt trail, the theatre)     │ UNESP Câmpus Bauru (Portaria 1,  │
 │                                      │ sectors A–E, library square,      │
 │                                      │ roundabout, football pitch)       │
 └──────────────────────────────────────────────────────────────────────────┘
```

- **Villa Borghese** is the big central green space, an elongated **heart** (lobes north,
  tip south) bounded by a clipped hedge with gates where paths cross it. Inside: umbrella
  pines, cypresses, gravel paths, marble busts, the _Laghetto_ with the Temple of Aesculapius
  on its island (seen from a little pier), the Galleria Borghese with an Italian parterre,
  the sandy Piazza di Siena ringed by pines, the Tempietto di Diana, the Goethe monument
  (special landmark) and the seahorse fountain.
- **UNESP** is a condensed version of the campus map: Portaria 1 canopy over the entry road,
  a roundabout, an internal avenue, long single-storey classroom blocks (white walls, blue
  pillars, murals) staggered in echelons like the real diagonal layout, roofs colour-coded by
  sector (A purple, B yellow, C tan, D orange, E green), the library square with trees, and
  the sports field. Tiles are orthogonal, so the angled buildings are approximated with
  staggered rows. The middle Setor D block, past the library, is **As 40s**: a "40s" sign,
  posters, room plates and an original mural signed `@aragaios` (`unesp_lich_mural`). Vic and
  Belly, friends of Luís, chat on the path outside (`FORTIES_FRIENDS` in `unesp/content.ts`;
  sprites `town/vic` and `town/belly` from `town_cast.py`). The library door
  (`unesp_library_door`) leads to the explorable Biblioteca da UNESP
  ([unesp-library.md](unesp-library.md)).
- **The bosque** (south-west, across the avenue from the tavern): trees and a loop of dirt
  trail. Inside the loop stands the **Théâtre des Vampires**, a secret place whose door opens
  only with Lestat's ticket. Its site was patched into the hand-edited map by
  `game-design/generator/place_theatre.py`, and its façade is a sprite drawn by the scene (see
  [theatre.md](theatre.md#the-building-on-the-town-map)).
- **UBA Taverna** (location id `bar_uba`) is a wide single-storey building with a low clay
  roof, an open veranda on red columns, white walls with red lower sections, red metal
  shutters and the "UBA Taverna" sign. In front: an uneven concrete courtyard with plastic
  tables, yellow, red and black chairs, big shade trees and string-light posts. Its door
  (`bar_uba_door`) leads to the explorable tavern ([uba-taverna.md](uba-taverna.md)).

## Dimensions (and why they differ from the brief)

| Setting    | Value                                 | Reason                                                                                     |
| ---------- | ------------------------------------- | ------------------------------------------------------------------------------------------ |
| Tile size  | **16 × 16 px**                        | Matches the existing Tiled conventions and GBA-era references.                             |
| Viewport   | **400 × 240** game px (25 × 15 tiles) | Exactly 2× on the 800×480 BMO panel. 480×320 would scale by 1.5× and blur the pixels.      |
| Map        | **160 × 256 tiles** (2560 × 4096 px)  | About 6 × 17 screens; roughly the same world size as the suggested 100×160 tiles of 32 px. |
| Walk speed | 84 px/s                               | A street block takes a few seconds; crossing the town takes about a minute.                |

Sparse layers are loaded with Phaser's `insertNull` so empty cells cost no memory on the Pi.

## Controls

The printed BMO has a yellow D-pad, a big **red** button, a **green** circle and a **blue
triangle**. The game keeps its semantic buttons (A, B, START, SELECT); the physical ones are
translated in one place (`services/input.ts` on the screen, `app/hardware/buttons.py` for
GPIO): red = A, green = B, a **tap** on the triangle = SELECT, **holding** it for 0.6 s =
START.

| Physical button (keyboard)                 | In the overworld                                                                                                     |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| D-pad (arrows / WASD)                      | Walk. Four directions, the most recently pressed one wins                                                            |
| Red = A (Z / Space)                        | Talk, read, open a door; advance dialogue; confirm in menus                                                          |
| Triangle tap = SELECT (Enter / Q / M)      | BMO's menu: missions, map, cartography, memories, Catedex                                                            |
| Triangle held = START (hold Enter / Q / M) | Pause menu (save, settings, title); clothes only at Luís's wardrobe                                                  |
| Green = B (X / Esc)                        | Cancel the open menu or dialogue; with nothing open, "Sair da aventura?" (Continuar / Sair), then back to BMO's face |
| Triangle tap, on the face screen           | Opens the overworld (holding it puts BMO to sleep or wakes him)                                                      |
| Red held, on the face screen               | Talk to BMO (push-to-talk)                                                                                           |

On-screen hints say "▲" for a tap and "segure ▲" for a hold. The map shows "segure ▲: pausa" once per launch (bottom right, a few seconds, at the first quiet moment); the cooking controls bar always ends with it, and the Impostor's cards say "segure ▲: sair". A B within 450 ms of a dialogue or menu closing is ignored (a skip too many).

The GPIO buttons go through the same translation, so nothing changes on the device. Which button does
what is configured in one place: `ACTION_BUTTONS` in `src/features/games/overworld/config.ts`.

**URL options (dev):** `?spawn=bar_uba` starts at another spawn point,
`?map=luis_apartment_interior` starts inside the apartment, `?visit=babi` places Babi there,
`?debug=1` starts with the debug view on (F3 toggles it in dev builds). Without `?map`/`?spawn`
the game continues where Luís was last time. **Debug view:** red tiles = collisions, yellow =
entrances, cyan = interactables, magenta = location zones, orange = scene transitions, gold
outlines = discovery zones, green crosses = spawns, plus physics bodies and a HUD with the
current tile and location.

## Map structure

### Tile layers (bottom → top)

| Layer         | Contents                                                    | Collides                                   |
| ------------- | ----------------------------------------------------------- | ------------------------------------------ |
| `Ground`      | Grass, striped lawns                                        | –                                          |
| `Terrain`     | Gravel paths, water, sand, pavings, flowerbeds, the pitch   | via `Collisions`                           |
| `Roads`       | Asphalt, lane lines, crosswalks, sidewalks, calçadão        | –                                          |
| `Vegetation`  | Hedges, tree trunks, bushes                                 | via `Collisions`                           |
| `Buildings`   | Façades, walls, fences, monuments                           | via `Collisions`                           |
| `Decorations` | Benches, lamps, statues, tables, signs, swans…              | via `Collisions`                           |
| _(player)_    | drawn here                                                  |                                            |
| `AbovePlayer` | Tree crowns, roofs' top rows, lamp heads, the UNESP canopy  | –                                          |
| `Collisions`  | One red tile wherever the player can't walk. Hidden in game | **yes** (layer property `collides = true`) |

Collision is painted explicitly on `Collisions`, so art layers can be swapped or repainted
without touching gameplay.

### Object layers

| Layer             | Class (`type`)                          | Properties                                                                                                                                          |
| ----------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Locations`       | `location` (rect, ellipse or polygon)   | `locationId`, `displayName`, `subtitle`. Entering one shows the name banner                                                                         |
| `Interactive`     | `interactable` (rect)                   | `interactionId`, `displayName`, `dialogue`, `landmark` (bool: show the name when nearby), `locationId`                                              |
| `Entrances`       | `entrance` (rect in front of a door)    | `locationId`, `displayName`, `dialogue`, `targetScene`, `targetSpawn`                                                                               |
| `Transitions`     | `scene_transition` (rect on the door)   | `locationId`, `targetScene`, `targetSpawn`, `enabled` (all `false` for now)                                                                         |
| `Spawns`          | `spawn` (point; _name_ is the spawn id) | `locationId`, `facing`, `default`. Also the fast-travel arrival points (e.g. `villa_borghese_wine`)                                                 |
| `Discovery`       | `discovery` (rect, ellipse or polygon)  | `locationId`, optional `requiresOutfit`. Walking in discovers the place on the Mapa de Aventuras; drawn at entrances and park gates, not on streets |
| `NPCs` (optional) | `npc` (point at the feet)               | `characterId`, `facing`, `behavior` (`idle`/`wander`), `wanderRadius`. Without this layer the defaults in `characters/npcs.ts` are used             |

`dialogue` is one string; separate pages with `|`. Long pages are re-wrapped and split
automatically.

### Stable location ids

`peruvian_restaurant`, `luis_apartment`, `villa_borghese`, `babi_apartment`, `bar_uba`,
`unesp`. They are defined in `src/features/games/overworld/world.ts` (`LOCATION_IDS`) and as
the `LocationId` enum in the Tiled project. Rename them only together.

The default spawn is `DEFAULT_SPAWN_ID` in `src/features/games/overworld/config.ts`
(currently `luis_apartment`, in front of the Up Club lobby).

## Editing the map in Tiled

1. Open `frontend/game-design/tiled/be-more-affection.tiled-project` (_File → Open
   File or Project_). It adds the object classes and enums above, so the properties
   appear as typed fields and the location ids as a dropdown.
2. Open `maps/overworld.tmx`.
3. **Paint terrain** with the _Terrain Brush_ (T): the tileset has Wang sets for **Gravel,
   Water, Hedge, Sand**, so edges and corners are picked automatically. Paint gravel/water/sand
   on `Terrain`, hedges on `Vegetation`.
4. **Place multi-tile art** (trees, buildings) by selecting the block of tiles in the
   tileset and stamping it. Put the top row(s) on `AbovePlayer` so the player walks behind them.
5. **Collisions:** paint the red tile on `Collisions` under anything solid; erase it to
   open a path. Remember water, hedges and building fronts.
6. **Interactions:** draw a rectangle on `Entrances` or `Interactive` in front of the
   thing, set its _Class_ and fill in the properties.
7. **Export:** _File → Export_ (Ctrl+E) writes
   `public/assets/games/tilemaps/overworld.json` (the export target is stored in the map).
   Keep _Embed tilesets_ on (see [tiled.md](tiled.md#export-important)).
8. Run `make test`. The map tests check that every location has a zone and an entrance,
   that all entrances, interactables and spawns are reachable on foot from the start, and
   that the relative layout still matches the draft.

## The generator (bootstrap only)

`frontend/game-design/generator/` drew the first version of the art and laid out the
town:

```bash
pip install pillow   # once
make map             # = python3 frontend/game-design/generator/build_overworld.py
```

It writes the tileset PNG, `overworld-tiles.tsx`, `overworld.tmx`, the exported JSON,
the character spritesheets (`sprites/characters/`, see [characters.md](characters.md)), the pixel font (`fonts/bmo-pixel.{png,xml}`)
and the preview image, then checks reachability.

Once you edit `overworld.tmx` in Tiled, **Tiled is the source of truth.** The generator
refuses to overwrite a hand-edited map (it remembers the hash of what it wrote) unless you
pass `--force`, which throws your edits away. Tile ids are deduplicated per run, so a
regenerated tileset is not compatible with an old hand-edited map either.

| File          | What                                                                       |
| ------------- | -------------------------------------------------------------------------- |
| `pixel.py`    | Canvas helpers, 3×5 sign font                                              |
| `font.py`     | UI pixel font (with Portuguese accents and ñ, ¡, ¿, ·) → BMFont            |
| `tiles.py`    | Terrain tiles: grass, 47-variant blob autotiles, roads, sidewalks, calçada |
| `sprites.py`  | Trees, props, landmarks, buildings                                         |
| `cast.py`     | Character spritesheets (Luís, Babi, the cats) and accessories              |
| `world.py`    | Where everything goes + object layers                                      |
| `tiled_io.py` | Tileset packing (extruded 1 px), .tsx/.tmx/.json writers                   |

## Replacing the art

Art is referenced only by key/URL in `src/features/games/overworld/config.ts`
(`OVERWORLD_MAP`, `PLAYER_CHARACTER`, `UI_FONT`); characters live in
`src/features/games/characters/registry.ts`. To use a hand-drawn tileset, keep the same
tile size, add it to the map in Tiled, repaint, export, and add the tileset to
`OVERWORLD_MAP.tilesets`. Gameplay only reads the `Collisions` layer and the object layers.

## Asset sources

All runtime art (tiles, buildings, trees, the character sprites and the pixel font) is **original**,
drawn procedurally by the generator in this repository. No sprites or tiles were taken from
commercial games. The reference images (hand-drawn layout, UNESP campus map, Villa Borghese
map and photos) were used only as layout and architectural guidance. They are not in the
repository and are not used at runtime.

## The ice cream carts

Every ice cream cart in town (`ICE_CREAM.carts`: near the UBA Taverna and in the Villa
Borghese) has a vendor beside it (`sorveteiro`, a fictional town character:
`game-design/generator/town_cast.py`). Talking to a vendor, or to the UBA cart
(`sorvete_cart`), runs `OverworldScene.iceCream` (`overworld/iceCream.ts`):

- he asks "O sorvete de flocos de sempre, Guerreiro Luís?";
- if Princess Babi is with Luís (within 4 tiles), he adds "Para combinar com as pintinhas do
  rosto dela.", hearts float over them and "Não Trocaria um Sorvete de Flocos Por Você"
  (Soulstripper) plays from `personal/music/sorvete-de-flocos.mp3`. The song exists only
  here. It fades out when Luís walks 10 tiles away and stops when he leaves the map. Without
  the local file (e.g. on the public site) the moment happens without music.
- either way, Luís leaves with a flocos cone in his hand (drawn in code, it follows his hand
  in the four directions) until it is gone after 90 s or he changes map.

## Daylight

The town follows the device's clock (`core/daylight.ts`, the game's one source for the time of
day): **day** 06:00–16:59, **sunset** 17:00–18:59, **night** 19:00–05:59. Day draws the map as
it is; sunset and night lay a full-screen wash over the world (`DAYLIGHT_WASH`: one rectangle
with the MULTIPLY blend, warm peach or moonlit blue), above the map and the characters and
below the UI, dialogue and the brightness veil. It is checked once a minute and a change of
phase fades in over 4 s, so the town gets dark while Luís walks around at 19:00.

The same clock drives the view from the train ([transit.md](transit.md)) and the balconies
([apartment.md](apartment.md): sunset there still counts as day). Interiors keep their own
light, and the UBA stays at night ([uba-taverna.md](uba-taverna.md)).

**Luz do dia** (BMO's menu, sun-and-moon icon): _Seguir o relógio_ (the default) or a fixed
_Dia_, _Entardecer_ or _Noite_ at any hour. It is a game setting (`daylight` in
`state/settings.ts`, kept apart from the adventure), applies at once (a short fade) and drives
the town, the train window and the balconies alike (`effectiveDaylight`; scenes read
`ExplorationScene.daylight`).

## Not yet implemented

Quests, NPC dialogue, relationship systems, schedules and most interiors. Five doors already
open: walking into them (or pressing A) loads `luis_apartment_interior` (see
[apartment.md](apartment.md)), `babi_apartment_interior` (see
[babi-apartment.md](babi-apartment.md)), `uba_taverna` (see
[uba-taverna.md](uba-taverna.md)), `peruvian_restaurant` (see
[peruvian-restaurant.md](peruvian-restaurant.md)) or `unesp_library` (see
[unesp-library.md](unesp-library.md)). Other entrances carry
`targetScene`/`targetSpawn` and a disabled transition (`interior:*`). They stay closed: no
other interiors are planned (owner decision, 2026-12-17). The mechanism still opens one as
soon as a scene with that key is registered.
