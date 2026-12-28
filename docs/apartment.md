# Luís's apartment (`luis_apartment_interior`)

![Apartment preview](images/apartment-preview.png)

The first interior. Enter it through the **Residencial Up Club** door in the overworld; leave
through the front door (bottom-left). Outfit, accessories, memories and household state are
saved locally and survive map changes and reloads.

## Layout

Based on the hand-drawn floor plan (sketch below is approximate), 32×20 tiles of 16 px (same scale as the overworld).
The real apartment has 45 m²: on 2026-12-01 the map lost three rows of empty floor (dining room
and kitchen) to come closer to that, without moving any furniture. The generator's `PLAN` still
has the first, larger version, so `build_interior.py --force` would bring it back; edit the
`.tmx` in Tiled instead.

```
 ┌──────── sacada (balcony, full width of the living room) ────────┐
 │ litter box   sofa   rug   TV │ wardrobe   quarto   bed │ banheiro │
 │ mirror                       │                         │ shower   │
 │ bowl     dining table        │ fridge  sink  stove     │ toilet   │
 │ front door ▼                 │        cozinha    washer │          │
 └──────────────────────────────┴─────────────────────────┴──────────┘
```

Rooms (`Rooms` layer, `locationId`): `sacada`, `sala`, `jantar`, `quarto`, `cozinha`,
`banheiro`. Every interaction is reachable from the entrance (checked by the generator and by
`apartment/apartment.test.ts`).

## Interactions

| id                     | What happens                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `luis_wardrobe`        | Outfit menu with a large walking preview.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `luis_mirror`          | Greeting by outfit, "Olhar mais de perto" zooms into the round mirror and reveals the real photo with hearts and sparkles. Vampire epilogue. Discovers the memory `mirror_photo`.                                                                                                                                                                                                                                                                                                                                        |
| `luis_television`      | 4 options, screen glow, animated programs. Vampire outfit + "Entrevista com o Vampiro" has an exclusive line. "Videoclipes" plays the owner's `eu-acho-que-te-amo.mp3` (Baby Internet) while the TV stays on that channel (`TV_MUSIC_SONG`).                                                                                                                                                                                                                                                                             |
| `luis_sofa`            | Sit; cats come closer; A for options, B stands up. Babi sits beside him during a visit.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `luis_bed`             | Descansar / Dormir / Levantar, Z's, a cat curls up. He sleeps in his brown sleeping bag (also in the prologue).                                                                                                                                                                                                                                                                                                                                                                                                          |
| `luis_shower`          | Tomar banho / Cantar no chuveiro / Sair. He takes his clothes off inside (hidden `shower` outfit, pixel mosaic over the hips) and dresses again on the way out. Singing plays the real recording and discovers `shower_song`.                                                                                                                                                                                                                                                                                            |
| `luis_guitar`          | The guitar by the bookshelf. Tocar e cantar / Sair: plays the real recording ("All Gummed Up Inside") and discovers `shower_song`, whose map interaction is now the guitar.                                                                                                                                                                                                                                                                                                                                              |
| `luis_fridge`          | Inventory-style grid (8 items, descriptions, no items taken yet).                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `luis_stove`           | Placeholder cooking; future recipes listed as locked.                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `luis_dining_table`    | Sit, eat, drink. Babi sits opposite during a visit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `cat_food_bowl`        | Refill; both cats run to eat; hearts; full/empty state is saved.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `cat_litter_box`       | Clean; title "Guardião da Caixa de Areia".                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `luis_washing_machine` | On/off with a spin animation (saved).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `luis_sink`            | Wash dishes; title "Guerreiro das Tarefas Domésticas" (ten washes: "Lorde da Pia").                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `luis_toilet`          | Humorous, non-graphic.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `luis_balcony`         | Sky, call the cats, smoke a cigarette. Day/night follows the device clock (`core/daylight.ts`: night from 19h to 6h). "Fumar um cigarro": Luís takes the case with O Beijo (Klimt); the first time it opens the memory **O Beijo com gosto de tabaco** (`beijo_tabaco`, photo `personal/memories/beijo-tabaco.jpg`), then the smoke rises. With Babi visiting, she lights it with the Venice lighter. "Sentar no cantinho do Tocheco" once the Catedex knows he rests on the balcony ([discoveries.md](discoveries.md)). |

Menus and dialogue pause movement. A confirms, B cancels/goes back; B with nothing open goes
back to BMO's face.

## Cats

Tocheco and Virgílio live here (`NPCs` layer, behaviour `cat`). They wander, nap in their
spots (`CatSpots` layer), meow, show hearts when petted (A while facing them), follow Luís for
a few seconds and run to the bowl when it is filled. Cats have no collision with the player,
so they can never block a passage. Sirius is not a resident.

## Babi's visit (prepared)

Babi has a `visitOnly` NPC and her own seats (`Seats` layer, `occupant: babi`). She appears
only when `save.visits.babi` is true (a future story event) or with `?visit=babi` in dev.

## Memories

`state/save.ts` keeps memories, achievements and apartment state in `localStorage`
(`bmo:be-more-affection:save`). The first discovery shows "Memória descoberta!" with a
celebration. There is no relationship score.
Memory definitions (title, place) live in `state/memories.ts`, shared with the Mapa de
Aventuras, where a golden star marks Residencial Up Club once a memory is found (see
[worldmap.md](worldmap.md)). While the shower recording plays, discovery jingles wait.

## Personal media

| File                                                         | Used by                                                                    |
| ------------------------------------------------------------ | -------------------------------------------------------------------------- |
| `frontend/public/personal/memories/mirror-photo.jpg`         | `luis_mirror` close-up (shown at full resolution, cropped to a circle)     |
| `frontend/public/personal/memories/all-gummed-up-inside.mp3` | `luis_guitar` → "Tocar e cantar", and `luis_shower` → "Cantar no chuveiro" |

- `frontend/public/personal/` is version-controlled by the owner's choice, except `music/`
  (commercial recordings, git-ignored). See `frontend/public/personal/README.md`.
- To replace one, overwrite the file with the same name. No code changes.
- Missing files are fine: the mirror shows a placeholder and the shower says the recording is
  not there yet. The game never substitutes a generated voice or another recording.
- `npm run build` copies `public/` into `dist/`. The GitHub Pages build runs in CI from the
  repository, so it never contains `music/`. Do not publish a local build: it would.

## Editing

The Tiled source is `frontend/game-design/tiled/maps/luis_apartment_interior.tmx` (tileset
`interior-tiles.tsx`); export to `frontend/public/assets/games/tilemaps/luis_apartment_interior.json`
as described in [tiled.md](tiled.md). Tile layers: `Floor`, `Rugs`, `Walls`, `Furniture`,
`Decorations`, `AbovePlayer`, `Collisions`. Object layers: `Rooms`, `Interactive`,
`Entrances`, `Transitions`, `Spawns`, `NPCs`, `Seats`, `CatSpots`.

`make interior` regenerates the tileset, map and effect sprites from
`game-design/generator/interior.py`. Like `make map`, it refuses to overwrite a map that was
edited by hand since the last generation.

## Code

- `scenes/ExplorationScene.ts`: shared base (walking, focus, dialogue, menus, doors, save).
- `scenes/HomeScene.ts`: base for both homes (cats with pathfinding, seats, close-up zoom,
  kibble/litter effects, memory and achievement celebrations). Princess Babi's apartment
  uses it too: see [babi-apartment.md](babi-apartment.md).
- `scenes/LuisApartmentScene.ts`: the interaction handlers.
- `apartment/content.ts`: all texts (pt-BR), frames, items. `apartment/model.ts`: seats and
  cat spots. `apartment/views.ts`: mirror, TV and fridge overlays. `apartment/fx.ts`: hearts,
  notes, Z's, bubbles. `apartment/media.ts`: safe loading of the personal files.
- `entities/Cat.ts`: cat behaviour (tile pathfinding through doorways with `apartment/nav.ts`
  and `entities/PathWalker.ts` when the scene gives it a nav grid).

Cleaning this litter box and Sirius's (in Babi's apartment) also raises the title to
"Guardião das Caixas de Areia" (`litter_boxes_guardian`, see [titles.md](titles.md)).
