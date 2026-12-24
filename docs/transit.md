# BMO Transit

BMO's railway app, an extension of the **Projeto Cartografia**. Luís builds his own metro
network between the places he has really been to, designs trains in a workshop, and rides
them. It is contemplative: there is no money, no demand, no passengers to serve and no way to
lose. It is optional for the campaign and stays after the ending.

BMO offers it once (the intro dialogue, `TRANSIT_TEXT.intro`) when two or more stations
exist (`INTRO_MIN_STATIONS`), on the overworld or in Luís's apartment, after the chapter's own
story beat. After "Sim", it lives in BMO's menu (SELECT) as **Transit**, with a news dot when
there are new stations or new parts.

| What                                | Where (`frontend/src/features/games/`)                                           |
| ----------------------------------- | -------------------------------------------------------------------------------- |
| Content (data only)                 | `transit/content.ts`: stations, colours, models, parts, events, all text         |
| Save section                        | `transit/save.ts` (`TransitSave`, `emptyTransit`, `parseTransit`)                |
| Rules (pure)                        | `transit/model.ts`: unlocks, lines, trains, collectibles, anomaly                |
| Graph, map geometry, simulation     | `transit/network.ts`                                                             |
| Journey planning                    | `transit/journey.ts` (`planJourney`, `recordJourney`)                            |
| Train sprites (modular, procedural) | `transit/trainArt.ts`                                                            |
| Carriage interiors and scenery      | `transit/journeyArt.ts`                                                          |
| Ways and trains seen from above     | `transit/trackArt.ts` (viaduct, X-ray, carriage), `outsideView.ts`               |
| Ways along the town's streets       | `transit/streets.ts` (pure: grid from the overworld map, A\*, centring)          |
| Trem lines on the overworld         | `transit/mapLines.ts` (pure), `transit/overworldTrains.ts`                       |
| The app (four tabs)                 | `transit/ui/TransitApp.ts`, `networkTab`, `workshopTab`, `fleetTab`, `boardTab`  |
| UI kit, widgets, map                | `transit/ui/kit.ts`, `widgets.ts`, `NetworkMap.ts`, `trainStage.ts`              |
| The journey scene                   | `scenes/TransitJourneyScene.ts` (minigame key `transit_journey`)                 |
| Hooks in the map                    | `scenes/ExplorationScene.ts` (`transitIntro`, `openTransit`, `rideTransit`)      |
| Sounds                              | `game-design/generator/transit_sounds.py` → `public/assets/games/audio/transit/` |
| Tests                               | `transit/transit.test.ts`                                                        |

## The four tabs

◀ ▶ on the D-pad switch tabs (on list screens). B leaves the app (or goes back one step). The bottom
line always shows the controls for the current screen.

- **Minha Rede**: the metro map over a pale drawing of the town (streets, the Villa's heart,
  the lake, the bosque, the campus: `CITY` in `content.ts`). Each station sits where its place
  really is on the overworld (`STATIONS` x/y are overworld tiles; the town is squashed
  vertically by `CITY.squashY` to fit the wide screen). Octilinear lines, lines that share a
  stretch drawn side by side, transfer stations bigger, new stations with a red dot. The sidebar: _Observar
  rede_ (full-screen map; ◀ ▶ highlights each line), _+ Nova linha_ and the lines.
  - New line: colour → name (on-screen keyboard, with _Sugerir_) → type (_Metrô_ or _Trem_,
    `LINE_KINDS`) → stations → route → train → preview (_Inaugurar_ / _Voltar ao percurso_ /
    _Descartar_). A metro runs under the town; a trem runs on an elevated track over it. Lines
    from before this choice are metros.
  - Choosing stations: the D-pad jumps to the nearest station in that direction, A adds it (or
    opens _Concluir / Fechar circuito / Abrir circuito / Desfazer / Remover / Continuar_), B
    undoes, START finishes.
  - A line's menu: edit the path, reorder stations, rename, colour, type (metro or trem), route type (_Ida e volta_,
    _Circular_, _Circular dupla_), train, pause/resume, delete (with confirmation). Nothing
    costs anything.
  - Trains glide along every active line, stop at each station and turn back or loop.
- **Oficina**: _+ Novo trem_ (model first), _Coleção de peças_ (everything, locked parts as
  `???` with a hint that never names a secret place), and the trains. The editor rows: name,
  model, three paints, number of cars, each car's type, decoration, effect, horn, Salvar /
  Descartar. ◀ ▶ cycle the unlocked options; the preview updates live.
- **Minha Frota**: each train's card (model, cars, line, km, trips) and a remark from BMO.
  Menu: Editar, Associar a uma linha, Observar (it passes by at sunset), Tocar buzina,
  Duplicar, Excluir.
- **Embarcar**: where Luís is, the destinations (reachable first), the route (legs, transfers)
  and the train. A boards. Fast travel by the map is untouched; this is another way.

## Station entrances

Once BMO Transit exists, every discovered station has an entrance in the town
(`STATION_ENTRANCES` in `content.ts`, art in `transit/entranceArt.ts`). Its look follows the
active lines through the station (`entranceKind`):

- **metro** (only metro lines, or none yet): a sign post with the teal BMO Transit roundel and a
  stairway going down behind a railing.
- **trem**: a stairway going up between two coral-capped walls, its top under the round
  platform of the viaduct (the map draws the platform right above the stairs, `platformPoint`;
  the journey's view from outside uses the same point), and the coral trem roundel.
- **both**: the trem's stairway, both roundels on the post.

The texture changes as soon as the app closes (a line built, changed, paused). A in front of it opens
the app straight on **Embarcar** with that station as "Você está em". Arriving by train, Luís
comes up the stairs of the destination's entrance (`SceneEntry.station`), facing the street;
the entrance's `spawn` becomes the checkpoint.

- Each entrance takes a 3×2 block (post + stairs), made solid by putting collision tiles at
  runtime (`ExplorationScene.syncStationEntrances`), with a free row in front. They appear on
  arrival and as soon as BMO Transit is unlocked or a place is discovered, never before (the
  secret theatre's stays hidden until found).
- The spots are on the grass beside each place, never inside its patio, courtyard or campus,
  and never on a path: the Peruano's east of the restaurant (outside the hedged patio), the
  UBA's west of the bar by the sidewalk, the UNESP's just outside the campus fence. The
  library's is across the street (its side has no room). `entrances.test.ts` checks every spot
  against the real map: no wall, building, tree or decoration, no spawn covered.
- Moving one: change its `tile` and run the tests.

## Rules

- **Stations** are the discovered places with a scene (`STATIONS`, one per location id, no
  duplicates). A secret place appears only once discovered. A big place can have more than
  one: a station with `place` belongs to that place (`placeOf`) and has its own `name`. The
  **Villa Borghese** has two, _Villa Borghese Sul_ (`villa_borghese`, by the south gate, the
  fast-travel arrival) and _Villa Borghese Norte_ (`villa_borghese_norte`, on the lawn just
  inside the park's north edge, by the Rua do Norte, spawn `villa_borghese_north`); the
  Villa's discovery opens both. Boarding from BMO's menu picks the station of the place whose
  entrance is closest to Luís (`boardingStation(scene, location, pos)`).
- **Lines**: up to 12 (`MAX_LINES`), 2 to 12 stations (3 for a circuit), no station twice (a circuit closes by
  the route type, not by repeating the first station). A train serves one line at a time; a
  line without a train runs a "Trem reserva".
- **Routing** (`findRoute`): Dijkstra over (station, line); a stop costs 1, a transfer 100, so
  the fewest transfers win. One-way circuits are respected. Paused lines are not used. No path:
  BMO's friendly message (`TRANSIT_TEXT.noPath`).
- **Boarding** follows the fast-travel rules (`canTravel` / `checkTravel`): not during a
  dialogue or another transition, and never into or out of the theatre while it is busy.
- **Only outside.** Trains run on the outside map only (`isOutdoors` / `boardingStation`). Inside
  a place (the apartments, the Peruvian restaurant, the vampire theatre, the UBA taverna, the
  library and its dungeon) the app lets Luís look at the network but not board; A on
  _Embarcar_ says `TRANSIT_TEXT.indoors` (leave and find the station entrance). Every station
  entrance, and so every arrival, is on the overworld.
- **The journey** (5–24 s, B or START skips; each stretch takes `msPerStop` or `msPerTile` per tile of
  track, whichever is longer, so long stretches take longer): Luís by the window in an interior that matches the
  train (classic wood, metro, bullet, library car, restaurant car, gothic, music, cats, BMO...),
  parallax scenery from the station (city, fields, forest, campus, Europe, gothic, tunnels), the
  device's clock for day/sunset/night, rain sometimes, chimes and announcements at each stop
  and transfer, a progress bar with the stations. Babi sits across when she is with him.
  Arrival is a normal fast-travel arrival (fade) at the station's place.
- **The ways follow the streets** (`transit/streets.ts`): on the overworld (the trem lines on
  the map, the journey's views from outside and the street, the journey's length and km) a
  stretch runs along the town's streets, never across houses, squares or parks. The overworld
  map's `Roads` layer is where it runs; `Buildings` and `Collisions` are never crossed; grass
  and paving only on the way out of a station to the nearest street. The search (weighted A\*
  over tile and heading) prefers long straights, then each straight piece is moved to the
  middle of its street (unless that would put it over a wall). Paths are cached (the town never
  changes). The grid is read from the overworld map once it is loaded (`loadStreetGrid`); until
  then (tests) everything falls back to the octilinear shape. **Minha Rede stays schematic**
  (octilinear, like a real metro map).
- **The journey's views** (SELECT, the triangle tap, cycles _inside → outside → street_).
- **The view from outside** (`transit/outsideView.ts`): the
  real overworld, the camera following the train along the line's way through the streets,
  station discs with their names. A **trem** stretch
  is a viaduct (shadow, pillars, a grey deck with sleepers and rails, edges in the line's
  colour) and the train, seen from above in its own paints, casts a shadow. A **metro** stretch
  is BMO's X-ray: the town dims and the route glows in the line's colour, with little pulses
  running along it, the train glowing through. Both views follow one clock (`progressAt`,
  `arrivalTime`), so switching mid-way keeps the announcements in step. The overworld's layers
  are built the first time the view is shown; the view last chosen is remembered
  (`transit.journeyView`: `inside`, `outside` or `street`).
- **The street view** (same class, `show('street')`): the same map seen simply. No viaduct, no
  X-ray: two thin rails in the line's colour along the streets and, instead of the train,
  Luís's head (the `head` pose of `Character`: the top 13 rows of his sprite, in his outfit and
  accessories) on a little cart in the line's colour with two turning wheels; Babi's head on a
  second cart behind him when she travels with him. They face the way they go and bob a little
  while moving (not with reduced motion).
- **Trem lines on the map** (`transit/overworldTrains.ts`, `mapLines.ts`): while Luís walks the
  outside map, every active trem line is there, a viaduct over the town's streets (above the roofs,
  below the prompts) with a round platform at each station, lines sharing a stretch side by
  side. Its train goes round on its own (`MAP_TRAIN`: speed, the stop at each station), in the
  train's paints (the line's colour with none assigned), on the device's clock, each line out
  of step with the others. When Luís walks under a track it turns see-through. Metro lines run
  under the town, so the map shows nothing of them. The map redraws when the app closes
  (`mapKey` tells when something shown changed). Each stretch is its own Graphics, hidden off
  camera, and trains far from the camera are not drawn.
- **Events** (`TRANSIT_EVENTS`): about 4 journeys in 10 have one, never blocking (subtitles
  only). Some happen once; two leave a collectible (`sparkles`, the BMO sticker).
- **The railway anomaly** (optional): after the anomalies have started and while the Lich is
  around, once in a while (`SPACING_MS`), opening Minha Rede shows a stretch of a line greyed
  and dashed, a station name eroding, and BMO a bit confused. It lasts until the tab is left.
  It never changes the save beyond `anomalySeen`. It is never named.

## Collectibles

All in `content.ts`, each with a `PartUnlock`:

| Kind       | Unlock                                                          |
| ---------- | --------------------------------------------------------------- |
| `start`    | From the beginning                                              |
| `location` | A place discovered (`NodeUnlock`, like the Cartografia's nodes) |
| `memory`   | A memory found                                                  |
| `trips`    | N journeys taken                                                |
| `lines`    | N lines built                                                   |
| `cats`     | N cats in the Catedex                                           |
| `found`    | Left by a journey event (`reward`)                              |

To add a part, add an entry to `CARS`, `PALETTES`/`PAINTS`, `DECORATIONS`, `EFFECTS`, `HORNS`
or `TRAIN_MODELS`. A new car style or decoration look also needs its drawing in
`trainArt.ts`; a new interior needs a palette in `journeyArt.ts` (`INTERIORS`). New parts are
announced once ("Nova peça na Oficina") when the app opens.

## Save

`SaveData.transit` (see [save-system.md](save-system.md)). Only the player's creations and
progress: lines, trains, parts found and announced, stations seen, events seen, totals. Which
parts are unlocked and which stations exist are **derived** (from locations, memories, cats,
trips). Old saves load with an empty section. `parseTransit` repairs dangling train ids,
duplicate line numbers and a train on two lines. Each line has a `kind` (`metro` for lines
saved before the choice existed), and `journeyView` remembers the journey's view (`inside` by
default).

## Sounds

`python3 frontend/game-design/generator/transit_sounds.py` writes eight original, synthesised
WAVs (no samples): `horn_piui`, `horn_metro`, `horn_bmo`, `horn_miau`, `chime`, `rails`
(loop), `depart`, `brake`. Replace any file with your own (same name).

## Placeholder art to produce later

Everything is drawn with Graphics today, so the feature works with no new images. Sprites that
would make it nicer (the drawing functions are the spec for size and layout):

- **Trains** (`trainArt.ts`, side view, 16 px tall at 1x, modular): a locomotive per model
  (classic steam with chimney, metro, high speed, BMO's face locomotive), car bodies per type
  (passenger, metro, bullet, panoramic, library, restaurant, gothic, music, cats), recoloured
  by three paints (primary, secondary, detail) — ideally as greyscale layers to tint.
- **Decorations**: stripe, stars, hearts, cats, notes, leaves, BMO's face sticker (overlays).
- **Effects**: smoke puffs, sparkles, bubbles (small particle frames).
- **Interiors** (`journeyArt.ts`, 400×240 with the window at 116,28 168×92): one per interior
  (classic, metro, bullet, panoramic, library, restaurant, gothic, music, cats, BMO).
- **Scenery** (`drawLayer`, 336 px wide loops, three layers far/mid/near): city, fields, forest,
  campus, Europe, gothic, tunnel; each with day/sunset/night variants (or a tint).
- **Luís and Babi seated** facing sideways at 3x (today the `sit` pose of the map sprites).
- **Event props**: the cat on the bench, the mysterious passenger, the forgotten note.
- **The station entrances** (`entranceArt.ts`, 48×48 each): the metro's (post, roundel, stairway
  down with its railing and name board), the trem's (stairs up between two walls, the coral
  roundel) and the one with both roundels.
- **Map icons** for stations (today a coloured ring with a white centre) and the BMO menu's
  `transit` icon (12×12 in `overworld/bmoMenuData.ts`).
