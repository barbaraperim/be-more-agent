# Mapa de Aventuras — world map, discovery and fast travel

![World map art](images/worldmap-preview.png)

A parchment adventure journal that fills in as Warrior Luís explores the town. It shows only
the places he has found, lets him revisit them by fast travel, and marks where he found
personal memories. Everything works offline and with BMO's physical buttons.

## Playing

| Button (keyboard)                  |                                                                                     |
| ---------------------------------- | ----------------------------------------------------------------------------------- |
| SELECT (Q / M)                     | BMO's menu (Missões, Mapa de Aventuras); SELECT again opens the map; closes it      |
| D-pad                              | Choose a discovered place (moves to the nearest one in that direction)              |
| A                                  | Options of the selected place: **Viajar para este local**, **Memórias encontradas** |
| B                                  | Back (options → map → close)                                                        |
| A / B while a place is being drawn | Skip the reveal animation                                                           |

A little BMO in the top-right corner is always visible while exploring. SELECT, or a tap / click
on it, opens BMO's menu: **Missões** (see below), **Mapa de Aventuras**, the **Projeto Cartografia** (once it exists),
**Memórias**, the **Catedex**, the **Títulos** (see [titles.md](titles.md)) and **BMO Transit**
(once BMO has offered it, see [transit.md](transit.md)). These are only here, not in the pause menu.

The menu is drawn as BMO himself (`overworld/bmoMenu.ts`): a teal console whose screen shows
one pixel icon per item (12 × 12 grids in `overworld/bmoMenuData.ts`, drawn at 2x, no image
files), with his D-pad and buttons below. Always three columns and two rows on screen; with more
items the screen scrolls with the cursor (a scroll bar and ▲ ▼ on its right edge). The arrows move
around the grid (down from the last row wraps to the top), A opens, B or START
close, and an icon can be tapped or clicked. A red dot on an icon means something new inside. Pressing
SELECT again in that menu goes straight to the map. BMO glows when a place is discovered and
shows a bouncing badge while the map has something new (a reveal or a new memory star); the
badge disappears once the map is opened.

**Missões** (`cartography/missions.ts`, `cartography/MissionsView.ts`) opens on a list of
**phases**: Capítulo I (the prologue's main quest) and each chapter, only once it has started
(locked phases are never listed), each marked "(em andamento)" or "(concluída)". The cursor
starts on the phase being played. Up/down choose, A opens, B closes. Inside a phase: its
objectives with a ticked box when done (an ordered chapter lists done steps and the next one,
never later ones; a finished chapter shows all of them ticked), then "Missões extras desta
fase": only the side quests tagged with that phase in `SIDE_QUESTS` (going, "Por fazer" with
where each one begins, "Concluídas"). Left/right go to the previous/next unlocked phase,
up/down scroll a long one, B goes back to the list. START or SELECT close it anywhere.
Today: "Receita perdida: Spaghetti alla Carbonara" belongs to Capítulo II ("Conquistar a Gi"
is one of that chapter's objectives), "Consumir com cautela" to Capítulo III, "Funk no pátio" to
Capítulo V ("Cerveja com a Babi" is one of that chapter's objectives) (`uba/funk.ts`:
80.000 points on one of the UBA's two funk songs, derived from the rhythm bests; the step shows
the best so far), and the six other "Receita perdida: …" quests (the
chef's dishes) to Capítulo IV. The lost recipes are `RECIPE_QUESTS`, derived from the save: to
do while the page is missing, with its clue; going once found, "Leve a página ao chef do
Restaurante Peruano."; done once the chef taught it (the carbonara, a complete card, is done as
soon as it is found). The clues are the `clue` of each page in `cooking/pages.ts`, vague on
purpose (the dungeon is never named; the carbonara's sends Luís to Gi, who has the hint).

The button is configurable: `ACTION_BUTTONS.worldMap` in
`frontend/src/features/games/overworld/config.ts`. SELECT used to toggle the debug view, which
now lives on F3 (dev builds or `?debug=1`).

## How it works

- **Discovery.** Walking into a `Discovery` zone (Tiled, overworld) discovers its place the
  first time: a "Novo local descoberto!" card with the landmark miniature and golden sparkles
  slides in for ~3 s (queued if several happen together), the place's jingle plays and the
  HUD icon glows. Walking never stops. Zones sit at entrances and just inside the park gates,
  so walking past on the street does nothing.
- **Starting place.** A new game knows Residencial Up Club; its reveal plays the first time the
  map opens.
- **Fog of war.** The town is hidden under soft parchment fog. Whatever the camera has shown
  clears it (cells of 4×4 tiles). Undiscovered places stay fogged even if you walked past them,
  so their names and look are never revealed. Explored areas far from any discovered place
  stay faded; around discovered places the map is in full colour, so it gets more colourful as
  Luís explores.
- **Magical reveal.** The next time the map opens after a discovery, the place is drawn in:
  the fog dissolves, golden particles gather, an ink sketch appears, colour fills it from the
  bottom up, the name appears and a sparkle finishes it (~1.6 s each, in discovery order,
  skippable). It plays once per place; the save remembers it.
- **Fast travel.** Free and unlimited. Choose a place, _Viajar para este local_, confirm
  ("Viajar para Villa Borghese?" → Viajar / Cancelar). Luís arrives at the place's arrival
  point outside the entrance (the Portaria for UNESP; for Villa Borghese, in the middle of
  the park, in front of the wine stand in the Piazza di Siena). It
  is disabled for the place where Luís already is (inside its zone, at its arrival point, or
  in its interior) and impossible during dialogue, menus, memories or another transition
  (the map can only open when nothing else is running).
- **Teleport animations** (cosmetic, same timing and rules for both outfits):
  - _Guerreiro Aventureiro_: a heroic hop, golden and blue sparkles swirl in, a flash, gone;
    on arrival sparkles burst out and he hops in. (There is no sword sprite yet, so no sword
    raise.)
  - _Guerreiro Vampiro Russo_: "Hehehe..." with fangs, a puff of purple smoke, and he becomes a
    tiny black bat (with three white stripes on a wing) that flutters and flies away; on
    arrival the bat flies in, smoke, and he is back in his tracksuit.
  - Without the effect sprites the travel falls back to a simple fade.
- **Memories.** A golden star next to a place means at least one memory was found there. The
  info panel lists the titles of found memories only (never hidden ones, never how many are
  left). A star twinkles once the first time the map shows it. Discovering a place never
  discovers its memories; the original interactions stay the way to find and revisit them.
  A memory with photos (`media` in `state/memories.ts`, e.g. `date_with_luis_pov`) can also be
  revisited from here: in **Memórias encontradas**, up/down selects a title and A ("A: rever")
  closes the map and opens it in the shared `memories/MemoryViewer.ts`, from any scene. Only
  memories already found are listed.
- **Counter.** "3/6 locais descobertos" counts the six public places only.
- **Memories counter.** "3/9 memórias descobertas" (`memoryProgress` in `state/memories.ts`),
  over the side panel. It counts every defined memory, wherever it lives. The same count titles
  the pause menu's "Memórias" list and shows on the title screen ("Memórias descobertas: 3/9").

## Places

| id                    | Name                                                | Arrival spawn               | Sound                       |
| --------------------- | --------------------------------------------------- | --------------------------- | --------------------------- |
| `luis_apartment`      | Residencial Up Club — Apartamento do Guerreiro Luís | `luis_apartment`            | warm cozy chime             |
| `babi_apartment`      | Golden Park — Apartamento da Princesa Babi          | `babi_apartment`            | delicate magical bell       |
| `villa_borghese`      | Villa Borghese                                      | `villa_borghese_wine`       | birds, fountain, soft chime |
| `peruvian_restaurant` | Restaurante Peruano                                 | `peruvian_restaurant`       | festive acoustic percussion |
| `bar_uba`             | UBA Taverna                                         | `uba_taverna` → `courtyard` | glass clink + playful chime |
| `unesp`               | Universidade UNESP                                  | `unesp`                     | short adventurous fanfare   |

Three places have an interior (`interiors` in `worldmap/locations.ts`):
`luis_apartment_interior`, `babi_apartment_interior` ([babi-apartment.md](babi-apartment.md))
and `uba_taverna` ([uba-taverna.md](uba-taverna.md)). Inside them the map shows the building
as "Você está aqui".

One secret place has its own landmark: the **Théâtre des Vampires** (`theatre_vampires`), in the
bosque. It stays hidden until Luís walks onto the little square in front of its door, is not
counted in "x/6", and afterwards has fast travel to that square. Inside the theatre the map
shows it as "Você está aqui". See [theatre.md](theatre.md).

The UBA Taverna was called "Bar UBA" before. Its id is still `bar_uba`, so saves that had
discovered it keep it. It is the only place whose fast-travel arrival is inside its own
scene: Luís lands in the tavern's courtyard, near the entrance from the street.

## Sub-places

A place can name a `parent` in `worldmap/locations.ts`. A sub-place:

- has no landmark of its own and is not counted in the "x/6" counter;
- is drawn in as soon as it is discovered;
- is listed in its parent's info panel:
  - "Ir: <name>" travels to its own arrival point;
  - "Secreto: <name>" marks a place without fast travel.

Inside a sub-place the map shows the parent as "Você está aqui". The UNESP has two:

- `unesp_library` (Biblioteca da UNESP): public, with fast travel to the library door;
- `unesp_library_dungeon` (Biblioteca dos Conhecimentos Proibidos): secret. It is not shown
  until discovered ("Local secreto descoberto!") and has no fast travel.

See [unesp-library.md](unesp-library.md).

## Adding a place (and secret places)

1. Register it (`worldmap/locations.ts`): add it to `BUILTIN_LOCATIONS` or call
   `registerLocation({ id, name, shortName, secret, fastTravel, arrival, ... })` at startup.
2. In Tiled (overworld): a `location` zone with its `locationId` (positions the landmark on
   the map), one or more `discovery` zones, and a `spawn` for the arrival point.
3. Optional: art (`worldmap_art.py`, `LANDMARK_ART` in `worldmap/assets.ts`) and a sound
   (`assets/games/audio/discovery/<id>.wav`).

Secret places (`secret: true`) are completely invisible until found: no fog hole, no marker,
not in the counter. They can be discovered by a `discovery` zone (optionally only with
`requiresOutfit`, e.g. a vampire-only hideout) or from code with
`this.discoverLocation('id')` in any scene (NPC talks, objects, story events, quests). They
get "Local secreto descoberto!", purple sparkles, the mysterious jingle and their own reveal,
and become fast-travel destinations if `fastTravel` is true. None are implemented yet.

## Memories and the future Rede de Afetos

`state/memories.ts` is the shared registry: each memory has a stable id, a title and the
`locationId` where it happens (e.g. `mirror_photo` and `shower_song` → `luis_apartment`;
`klimt_fan` and `cabaret_vinyl` → `babi_apartment`). The
map only reads it; the Rede de Afetos can use the same ids later. To prepare future Villa
Borghese memories (the Goethe statue, the first date in Rome, the wine incident...), add their
ids to `MEMORY_IDS` and entries with `locationId: 'villa_borghese'`; they will show up on the
map automatically once found.

## Sounds

Original jingles synthesised by `game-design/generator/worldmap_sounds.py` (no samples, no
existing melodies). To use your own, replace `frontend/public/assets/games/audio/discovery/<id>.wav`
(keep it 1–3 s). Missing files fall back to `default.wav` (`secret.wav` for secret places),
then to silence. They go through the small audio manager (`worldmap/audio.ts`): volume and
mute are saved in `settings`, and jingles wait while a personal recording (the shower song) is
playing and never overlap each other.

## Save

Everything is in the existing local save (`localStorage`, key `bmo:be-more-affection:save`):

- `exploration.locations[id] = { at, order, revealed }`: discovered places (public and secret),
  discovery order, and whether the map reveal was already shown;
- `exploration.explored`: the fog of war (hex bitset);
- `exploration.mapMemoriesSeen`: memory stars already shown;
- `position`: the scene and position to continue from;
- `settings`: `{ volume, muted }`;
- plus the existing outfit, memories and apartment state.

It survives reloads, restarts, map changes, outfit changes and fast travel.

## Files

- `frontend/src/features/games/worldmap/`
  - `locations.ts`: LocationRegistry;
  - `model.ts`: Tiled zones, fog grid, navigation, safe tiles, fast-travel rules (pure, tested);
  - `discovery.ts`: DiscoveryService;
  - `WorldMapOverlay.ts`: the map UI and the reveal animation;
  - `hud.ts`: MapHudIcon and DiscoveryNotification;
  - `teleport.ts`: TeleportAnimationRegistry;
  - `audio.ts`: GameAudio (LocationAudioRegistry, settings, focus);
  - `assets.ts`: asset keys and frame orders.
- `scenes/ExplorationScene.ts`: wires it into every map (button, discovery, fog, travel,
  arrival, saved position).
- Art: `make worldmap` (`game-design/generator/build_worldmap.py`) renders the miniature town
  from the _exported_ overworld JSON (so Tiled edits are picked up), the landmark
  illustrations, HUD/teleport sprites, the compass and the sounds into
  `frontend/public/assets/games/worldmap/` and `.../audio/discovery/`. Re-run it after editing
  the overworld.
