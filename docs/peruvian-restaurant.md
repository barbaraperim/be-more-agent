# Restaurante Peruano (`peruvian_restaurant`)

A cozy Peruvian restaurant at the edge of town, location `peruvian_restaurant`. It is reached
through its door in the overworld or by fast travel. Its architecture follows the brief and
the floor-plan sketch: wooden beams, terracotta roof, orange brick and white plaster, grey
irregular stone floor, Andean tablecloths, hanging plants, lanterns, red and white ribbons and
a black metal gate. The reference photos are of a different (modern) restaurant: they are used
only for the memory, not for the scenery.

![Preview](images/peruvian-restaurant-preview.png)

## Layout

One scene of 30×28 tiles of 16 px:

- **South, entrance:**
  - the black metal gate under an eave with two hanging plants;
  - the welcome sign ("¡Bienvenidos!");
  - the spawn `entrance`, facing the dining room.
- **Centre, dining room:**
  - five tables with orange, beige and red Andean tablecloths, flowers and dark wooden
    folding chairs;
  - the special table `mesa_date` (red cloth, a candle, two chairs facing each other);
  - beams with hanging pothos, wall fans and lanterns.
- **West wall:**
  - bottle shelves;
  - the llama, the TV and the Andean textiles;
  - the service counter (pass to the kitchen), the menu stand.
- **East wall:** the Machu Picchu, Vinicunca and city panorama paintings, a second textile.
- **North, kitchen:**
  - stove with steam, fridge, pantry, sink, prep and mixing counters, plating station;
  - a work table, a pot shelf, sacks, chili garlands and an orders board;
  - the chef's recipe notebook (`chef_recipe_book`).

  The doorway is closed by a rope until Luís has talked to the chef.

## Interactions

All text is in pt-BR, in `peru/content.ts`. Interaction ids are stable (`Interactive` layer →
`interactionId`).

| id                             | What happens                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `restaurant_menu`              | The menu card: nine dishes in a 3×3 grid, each with its picture, description and ingredients (no "Prato descoberto!": every dish of the chef is known). Seeing a dish never teaches the recipe: that takes its page and the chef.                                                                                                                                                                                                                                                                                       |
| `peruvian_date_table`          | Mesa especial: Sentar / Examinar o cardápio / Relembrar um momento / Sair. If Babi is here (following Luís or in the room), she sits across from him at once, and the date is recorded (`encontro_peruano`, Chapter IV). On a later visit, BMO notices it is the same table, once ([discoveries.md](discoveries.md)). Seated: Ver o cardápio e pedir (the menu card; A on a dish orders it and the waiter brings it), Quer jantar comigo? (with Babi and a dish Luís cooked), Conversar, Acessar uma memória, Levantar. |
| `machu_picchu_painting`        | The painting in close-up with its description; "Saber mais" shows a short text.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `llama_wall`                   | The llama.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `peruvian_tv`                  | A slideshow of five original landscapes (Machu Picchu, Vinicunca, Cusco, Lima, the Andes); left/right changes slide.                                                                                                                                                                                                                                                                                                                                                                                                    |
| `andean_textiles`              | Two textiles (`variant`: `oeste`, `leste`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `bottle_shelf`, `welcome_sign` | Short descriptions.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `service_window`               | Luís rings the bell; the chef walks to the pass and talks to him. The first conversation opens the kitchen (`restaurant.kitchenUnlocked` is saved). Later, he may first remark on Luís's title or outfit, and his "Conversar" remembers the carbonara once it was cooked ([discoveries.md](discoveries.md)).                                                                                                                                                                                                            |
| `kitchen_door`                 | Says the kitchen is closed (or open).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `chef_recipe_book`             | The recipe notebook (see below).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `cooking_station`              | Ten stations (`variant` = station id): cook, ingredient sources, serving counter and scenery. See [cooking.md](cooking.md).                                                                                                                                                                                                                                                                                                                                                                                             |

## People

- **Chef** (in the kitchen). The first time: the cooking introduction (`CHEF_COOKING.intro`:
  his greeting and the lost pages, said once), then the kitchen opens and he teaches the ceviche.
  Afterwards: Conversar / Páginas perdidas (or Entregar uma página) / Ver o caderno de
  receitas / Sair. `CHEF_QUEST_HOOKS` configures the hooks; the quest itself is not
  implemented.
- **Waiter.** Walks a route through the dining room, greets Luís and serves orders.
- **Four customers,** seated, each with a short pool of lines. They are fictional and give no
  quests.
- **Princess Babi.** `BABI_AT_RESTAURANT` controls her presence (`present` / `absent` /
  `random`) and spot: `mesa_date`, `cardapio`, `decoracao`, `entrada` or `cozinha` (the
  kitchen spot only once it is open). Her lines in `BABI_LINES` are the owner's
  ([dialogue-to-write.md](dialogue-to-write.md) §1.5, §2.4). There are no scores and nothing romantic is mandatory.

The chef and the waiter follow routes (`NpcRoutes`, with a `facing` per point). For errands
(walking to the pass or to a table) `Patron.walkTo` uses pathfinding, and `release()` brings
them back to their route.

## Memory: "Visão de um date com o Luís"

Memory `date_with_luis_pov` (`state/memories.ts`, category and `media`):

1. At the special table, **Relembrar um momento** (or, seated, **Acessar uma memória**).
2. Movement stops, the world fades out, and the configurable line in `DATE_MEMORY.intro`
   appears.
3. The photo appears in a framed view (`memories/MemoryViewer.ts`) with a warm glow, golden
   sparkles, a soft sound, the title and "Pelo olhar da princesa Babi".
4. Only the first time: the "Nova memória descoberta!" banner.

Controls: left/right change photo (three photos), START/SELECT enlarges it, A or B returns.
The photo is a DOM element with `background-size: contain`, so it is never cropped or
stretched, whatever its aspect ratio. A golden sparkle near the table hints at the memory
until it is discovered (`DATE_MEMORY.hint`).

It can be revisited any time from the table, and from the Mapa de Aventuras: **Memórias
encontradas** → select the title → A (see [worldmap.md](worldmap.md)).

**Private photos.** The photos live in `frontend/public/personal/memories/date-with-luis-{1,2,3}.jpg`.
They are version-controlled by the owner's choice; see
`frontend/public/personal/README.md`. Without them the viewer shows a
placeholder. Everything is loaded on demand and works offline.

## Receitas Perdidas and cooking

The cooking minigame, the Livro de Receitas Perdidas, recipe pages, kitchens and shared meals
are documented in [cooking.md](cooking.md). In this restaurant:

- **Chef.** After the kitchen opens, he teaches the Ceviche Peruano and gives its ingredients
  (once). He then offers "Cozinhar com o chef" (the tutorial the first time), "Entregar uma
  página", "Servir ao chef" when a meal is in the inventory, and recognises the recipes Luís
  learned and cooked.
- **Stations** (`cooking_station`, `variant` = id), by role:
  - prep counter, mixing table, stove and plating open the book to cook;
  - fridge, pantry, vegetable crate and spice shelf give the missing ingredients of learned
    recipes;
  - the service counter lets the chef taste a dish;
  - the sink is scenery.
- **Progress** (`save.restaurant.recipes[id]`): `discovered`, `pageRecovered`, `learned`,
  `timesCooked` and `bestResult`. Ingredient availability is derived from the inventory.
- **Hidden pages:** behind the llama painting (Lomo Saltado) and among the bottles (Chicha
  Morada), configured in `cooking/pages.ts`.
- **Babi:** with a prepared meal, "Quer jantar comigo?" seats both at the special table and
  shares it (no score, no meter; the owner's lines, `SHARED_MEAL`).

## Lights and audio

- **Evening.** A light warm tint plus additive glows from the `Lighting` points (lanterns,
  candle, pendants, kitchen, window, TV); the candle flickers. All from one generated texture.
- **Audio.** Original sounds, generated by `peru_fx.py` and played through the shared
  `GameAudio`:
  - a dining-room murmur (no words) and an Andean-inspired instrumental loop;
  - a kitchen loop that plays only while Luís is in the kitchen;
  - effects: cutlery, sizzle, chop, bell, page, serving.

  Nothing is sampled or downloaded.

## Raspberry Pi

- **Lazy loading.** The cast are `lazy` characters (`characters/registry.ts`). The tiles,
  effects, dishes, landscapes, sounds and map load on entry and are freed after leaving
  (`unloadAssets`). The memory photos load only when the memory opens.
- **Cost per frame:** six NPCs plus Babi, about 17 static light sprites, steam puffs and one
  tint rectangle.
- **Measured** at 60 FPS in headless Chrome on a desktop. The target on the Pi is 30 FPS.
- **No new dependencies.**

## Editing

- **Tiled:**
  - map `frontend/game-design/tiled/maps/peruvian_restaurant.tmx`;
  - tileset `peruvian-restaurant-tiles.tsx`;
  - export `frontend/public/assets/games/tilemaps/peruvian_restaurant.json`.
- **Tile layers:** `Ground`, `StoneFloor`, `Walls`, `Furniture`, `Kitchen`, `Decorations`,
  `Plants`, `Overhead` (beams, hanging plants, eave), `Collisions`.
- **Object layers:** `Areas`, `Interactive`, `Entrances`, `Transitions`, `Spawns`, `NPCs`,
  `NpcRoutes`, `Seats`, `NpcSpots`, `CookingStations` (`stationId`), `Lighting` (`kind`).
- **Exit:** the gate row (south) leads to the overworld spawn `peruvian_restaurant`, which was
  moved in front of the restaurant's door. Fast travel arrives there too.
- **Regenerating:** `make peru-restaurant` runs `build_peru_restaurant.py`, which uses:
  - `interior_peru.py`: plan, furniture, objects;
  - `peru_fx.py`: effects, dishes, landscapes, book and menu art, light texture, sounds, and
    the shared memory frame and sound;
  - `peru_cast.py`: chef, waiter and customers.

  It also writes `docs/images/peruvian-restaurant-preview.png`. It refuses to overwrite a map
  edited by hand since the last generation; use `--force` to overwrite anyway.

- **Overworld:** the building is in `sprites.py` (`peruvian_restaurant`) and `world.py`, which
  `make map` regenerates. The Mapa de Aventuras icon is in `worldmap_art.py`, which
  `make worldmap` regenerates.
- **Font:** `font.py` gained ñ, Ñ, ¡, ¿ and ·.

## Code

- `scenes/PeruvianRestaurantScene.ts`: handlers, lights, kitchen door, cast, Babi, audio,
  memory, unloading.
- `peru/content.ts`: texts, configuration and asset paths.
- `peru/recipes.ts`: ingredients, stations, recipes and progress.
- `cooking/`: the cooking minigame (see [cooking.md](cooking.md)).
- `peru/model.ts`: parsers for stations and lights, Babi's spots.
- `peru/views.ts`: menu, slideshow and painting views.
- `memories/MemoryViewer.ts`: the shared memory viewer.
- Tests: `peru/peru.test.ts`.
