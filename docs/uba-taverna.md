# UBA Taverna (`uba_taverna`)

The university tavern next to UNESP, location `bar_uba` (it was called "Bar UBA" before; the
id did not change, so saved discoveries are kept). It is reached through the tavern's door in
the overworld or by fast travel. It is a pixel-art reimagining of a real bar: an adaptation
of the photos and the floor-plan sketch, not a floor plan.

![Preview (roof hidden)](images/uba-taverna-preview.png)

## Layout

One scene of 46×34 tiles of 16 px, mixing covered, enclosed and open-air areas:

- **North, service building:**
  - two service windows with half-open red metal shutters;
  - a food display (salgados) and a drinks counter;
  - fridges, shelves, a chalk menu (no prices) and bottle crates;
  - the bartender behind the counters.
- **West, pool corner:**
  - pool table with green felt, a dark base and pockets;
  - cue rack;
  - white wall with "UBAIANO" in purple, and posters.
- **Centre, covered veranda:**
  - grey and white patterned ceramic floor;
  - red columns and exposed wooden beams with hanging lamps;
  - round tables with plastic chairs and students;
  - the portable speaker with LEDs.

  Its outer sides are open.

- **East, social area:** concrete floor, more tables, and the quieter `mesa_quieta` for Luís
  and Babi.
- **South, courtyard:**
  - uneven concrete with plastic tables and yellow, red and black chairs;
  - big shade trees (lit green at night) and a bench under them;
  - street lamps along the sidewalk;
  - the street, open as the exit (and a dirt path to the west).

The low clay roof with the "UBA Taverna" sign covers the building and the veranda. It fades
out while Luís walks under it (`RoofZones`).

## Interactions

All text is in pt-BR, in `uba/content.ts`. Interaction ids are stable (`Interactive` layer →
`interactionId`). Several zones share one id and differ by `variant`.

| id                  | What happens                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `uba_counter`       | Two zones: `comida` and `bebidas`. The bartender walks over and greets Luís ("Boa noite, guerreiro! Sobreviveu a mais um dia na UNESP?"). Menu: Pedir uma cerveja / Pedir um refrigerante / Pedir uma porção / Conversar / Sair. The order is served with a small animation and sound.                                                                                                                                                                                                |
| `uba_pool_table`    | Jogar sinuca / Observar a partida / Sair. A short shot animation (cue, balls, pocket, sound). The pool player stops to watch.                                                                                                                                                                                                                                                                                                                                                         |
| `uba_speaker`       | Escolher música (three original loops, plus the owner's funk and forró when their files exist: `OWNER_SONGS`; choosing one also turns the speaker on) / Dançar (with Babi there, then "Com quem?": Com a Babi / Sozinho) / Alterar volume (Baixo, Médio, Alto) / Desligar música (only while playing). The rhythm challenges have no entry of their own: any song danced completes the ones it meets. LED animation and notes while it plays. The rhythm game: [rhythm.md](rhythm.md) |
| `uba_seating`       | One zone per table, `variant` = table id. Luís sits down. If Babi is here, she sits beside or across. Drinks appear on the table and the music keeps playing. A: Conversar / Pedir uma bebida / Levantar; B: stand up.                                                                                                                                                                                                                                                                |
| `uba_posters`       | Six fictional posters (`variant`: `guerreiro`, `festa`, `cultural`, `assembleia`, `banda`, `gato`), e.g. "Procura-se guerreiro para sobreviver ao último semestre."                                                                                                                                                                                                                                                                                                                   |
| `uba_outdoor_trees` | "Sob as árvores": a bench under the big trees (just its line). The UBA night photo opens with "Cerveja com a Babi" instead.                                                                                                                                                                                                                                                                                                                                                           |

Sitting reuses the apartments' system (`Seats` layer, `HomeScene.seat` / `standUp`). Each
table has `<table>:luis` and `<table>:babi` seats. Chairs already taken by a patron are never
offered to Luís.

## Princess Babi

`BABI_AT_TAVERN` in `uba/content.ts` controls her:

- `presence`: `present`, `absent` or `random`;
- `spot`: where she starts, one of the `NpcSpots`, or `random`. The spots are:
  - `mesa_quieta`: at a table;
  - `balcao`: at the counter;
  - `sinuca`: watching pool;
  - `conversa`: talking with the students;
  - `patio`: in the courtyard.

She moves between those spots now and then (`entities/Resident.ts`). The first time Luís
talks to her she says "Guerreiro Luís! Que surpresa encontrar você por aqui.".

Her menu is Conversar / Sentar juntos / Pedir uma bebida / Jogar sinuca / Dançar / Fazer
companhia / Sair. Her lines (`BABI_TALK`, `BABI_LINES`) were reviewed by the owner
([dialogue-to-write.md](dialogue-to-write.md) §2.3). There are no
relationship scores, affection points, jealousy mechanics or mandatory activities.

## Students

Nine fictional archetypes (`uba/content.ts` `PATRON_LINES`, sheets generated by
`uba_cast.py`):

- the bartender;
- philosophy, psychology, art (with a sketchbook) and engineering students;
- the alternative musician;
- the competitive pool player;
- the sleepy student;
- the vampire enthusiast.

They are not based on the people in the reference photos. Each has a short pool of lines. They
give no quests. The first talk of a visit may be about Luís instead: the Impostor title he
wears, the theatre (the vampire fan), or his outfit (`OUTFIT_REACTIONS`, with lines for the
Louis outfit too). See [discoveries.md](discoveries.md). The musician, the art student and the vampire fan can be shown a
record after a talk ("Mostrar um disco"). Seated at a table with students and carrying a
prepared meal, Luís can serve it to the table ("Servir uma refeição").

- **Seated patrons** stay on their chairs. Speech bubbles and an occasional laugh or clink
  come from the tables.
- **The bartender, the musician and the pool player** follow predefined straight routes
  (`NpcRoutes` layer). The tavern does no runtime pathfinding for them.

Decorative patrons (seated silhouettes) are part of the map art and never move.

**Outfit easter eggs** (`OUTFIT_REACTIONS`), said the first time a patron talks to Luís in
that outfit. They give no advantage:

- **Russian vampire:**
  - the vampire fan says "Finalmente alguém vestido adequadamente para a eternidade.";
  - the philosophy and psychology students say "Você é um vampiro ou só faz humanas?".
- **Finn:** the bartender, the pool player and the engineer say "Um aventureiro! Você aceita
  missões ou veio só pela cerveja?".

## Annie

Annie is a friend of Luís and Babi, added at the owner's request. She stands on the patio, to
the right of the yellow table (tile 24,19, `ANNIE` in `uba/content.ts`). The scene places her,
not the map, and snaps the tile to the nearest walkable one. Pressing A by her makes her turn to
Luís and say her one line, which is the owner's: "Luís, queridoo! Vamos rachar um litrão com a
Babi!".

Her sprite (`cast.ANNIE`, `characters/annie/walk.png`) follows a photo the owner shared:

- dark curly hair in a messy updo, with lighter streaks and curly bangs;
- green eyeshadow and dark lips;
- silver hoops and a black choker;
- a yellow-green lace top over black;
- a denim mini skirt;
- a can in her hand.

Like the patrons, she loads only inside the tavern (`UBA_PATRON_IDS`). Nothing else about her
is invented.

## Lestat de Lioncourt

Lestat is a guest the owner asked for. He is **always** at the tavern, whatever Luís wears. He waits on the right side of
the social area, under the string lights (tile 43,10, `LESTAT` in `uba/content.ts`). The scene places him, not the
map, and snaps the tile to the nearest walkable one.

Pressing A by him makes him turn to Luís. What he says depends on the outfit Luís wears now:

- **A vampire outfit** (`traits.vampire` in `characters/registry.ts`: "Vampiro russo", and
  "Louis de Pointe du Lac" once unlocked): he takes Luís for Louis and invites him to the
  Théâtre des Vampires, with **Aceitar o convite / Perguntar sobre o espetáculo / Recusar**.
  Accepting gives the ticket and the way: the theatre is in the bosque, across the avenue. With
  the ticket he only reminds Luís where it is (after the first show: "Voltou, mon cher? O palco
  sente sua falta."). Later talks in the same visit start with one of `LESTAT.lines`. See
  [theatre.md](theatre.md).
- **Any other outfit**: "Perdoe-me, monsieur. Confundi você com alguém que conheço."

`LESTAT.greeting` (his old introduction) is kept in `uba/content.ts` for the owner; the
invitation replaced it. With the ticket, his first talk of a visit may add one thing he
remembers ([discoveries.md](discoveries.md)): the Carta's question in the trial, Luís's titles,
or his word on the title Luís wears (`LESTAT.aboutTitle`, once per title). His lines are
original, never quotes from the books or the series.

His sprite (`uba/lestat/walk.png`, `lestat()` in `game-design/generator/uba_cast.py`) follows
the owner's reference:

- wavy blond hair and pale skin;
- a white jabot;
- a navy coat with red trim and white braid;
- a red sash;
- coat tails over dark trousers and boots.

Like the patrons, he loads only inside the tavern (`UBA_PATRON_IDS`, id `uba_lestat`).

## Night, lights and audio

- **Static night.** The town follows the clock ([overworld.md](overworld.md#daylight)), but the
  UBA is a night place: the tavern is always at night. The
  scene draws:
  - a dark blue-purple tint over the map;
  - additive glows from the `Lighting` points (`LIGHT_KINDS`: warm lamps, windows, bulbs,
    string lights, green tree lights, the speaker's LEDs, street lamps), all from one
    generated texture;
  - a few fireflies.

  Lights under the roof dim while the roof is shown. Nothing is computed per pixel.

- **Audio.** All of it is original, generated by `uba_fx.py` and played through the shared
  `GameAudio`:
  - a crowd murmur loop (unintelligible: no words) and a cricket loop, at low volume;
  - effects: clink, laugh, pool balls, serving;
  - three short original music loops for the speaker, independent of BMO's Spotify
    integration.

  Nothing is sampled, downloaded or recognisable. The discovery sound (glass clink plus a
  playful chime) lives in `audio/discovery/bar_uba.wav`.

- **Phaser audio is now enabled.** `core/createGame.ts` had `audio: { noAudio: true }`, which
  silenced every Phaser sound (discovery jingles, the vinyl crackle). It is now
  `noAudio: false`.

## Memories and future minigames

- **Memory hooks.** `UBA_MEMORY_HOOKS` lists the places where memories will plug in: `table`,
  `counter_drink`, `courtyard`, `babi_conversation`, `song` and `pool_match`. All of them are
  `memoryId: null`, so nothing is recorded: the game does not invent shared memories. To add
  one:
  1. add its id to `MEMORY_IDS` (`state/save.ts`);
  2. add the memory to `state/memories.ts` with `locationId: 'bar_uba'`;
  3. set its id on the hook.

  The Mapa de Aventuras and the future Rede de Afetos then pick it up.

- **Minigames.** No other UBA minigames are planned (owner decision, 2026-12-17): the bar has
  the rhythm minigame and O Impostor. `uba/minigames.ts` still has `registerUbaMinigame('pool' | 'dance' |
'conversations' | 'rumors', launcher)`. When a pool minigame is registered, "Jogar sinuca"
  starts it, with Babi or alone, instead of the short animation. Dancing is the rhythm
  minigame ([rhythm.md](rhythm.md)); none of them is mandatory.
- **Cerveja com a Babi** (a required objective of Capítulo V, its last, `cartography/chapters.ts`;
  the owner's lines, `BEER_WITH_BABI`; during the chapter Babi leaves the game table to sit with Luís):
  sitting at a table with Babi, "Pedir uma bebida" the first time plays Babi: "Você não achou
  que aqui seria diferente, né?" / Luís: "Aqui talvez eu consiga gostar de cerveja!" / Babi:
  "Continue tentando, guerreiro, mas sempre vou pegar uma bebida docinha pra você." The event
  `cerveja_com_babi` completes it (the chapter announces the objective; outside the chapter, a
  "Missão concluída" toast). Right after the lines, the memory "Uma
  noite no UBA" (the cheek-to-cheek photo) opens; later visits are from the memories collection.
- **Funk no pátio** (side quest of Capítulo V, `uba/funk.ts`): 80.000 points dancing "Ela É
  Profissional" or "Bolhas Makiavélicas" (any difficulty; Tranquilo tops out around 60–70 mil,
  so it takes Animado or Insano). Derived from the rhythm bests, never stored; "Missão
  concluída" shows when Luís comes back from the dance floor with it. The two songs are the
  owner's local files: without them, the quest cannot be done.
- **O Impostor do UBA.** The philosophy table (`uba_seating`, variant `mesa_filosofia`) is the
  card game's table once it opens (after the date). Babi sits there during Chapter V, and the
  vampire fan takes the fifth chair. See [impostor.md](impostor.md).
- **Rumors.** `UBA_RUMORS` is empty, and `pickRumor` returns null for it. Nothing uses them
  now: the trees' menu has only the memory.

## Raspberry Pi

- **Lazy loading.** The patrons are `lazy` characters (`characters/registry.ts`): only the
  tavern loads them. The tavern's tiles, effects, light texture, sounds and map are loaded on
  entry. They are freed one frame after leaving (`unloadAssets`).
- **Cost per frame:**
  - 9 active NPCs plus Babi;
  - about 40 static light sprites, 7 fireflies and one tint rectangle;
  - straight-line routes;
  - no particles beyond the shared small effects.
- **Measured** at 60 FPS in headless Chrome on a desktop. The target on the Pi is 30 FPS.
- **No new dependencies.** It works offline, with the keyboard or BMO's buttons.

## Editing

- **Tiled source:**
  - map: `frontend/game-design/tiled/maps/uba_taverna.tmx`;
  - tileset: `uba-taverna-tiles.tsx`;
  - export: `frontend/public/assets/games/tilemaps/uba_taverna.json`.
- **Tile layers:**
  - `Ground`;
  - `Pattern` (the ceramic);
  - `Walls`;
  - `Furniture`;
  - `Vegetation`;
  - `Decorations`;
  - `Overhead` (beams, lamps, canopies, column tops);
  - `Roof`;
  - `Collisions`.
- **Object layers:**
  - `Areas`, `Interactive`, `Entrances`, `Transitions`, `Spawns`;
  - `NPCs` (`characterId`, `role`, `pose`, `route`);
  - `NpcRoutes` (`routeId`, `order`, `waitMs`);
  - `Seats`;
  - `NpcSpots`;
  - `RoofZones`;
  - `Lighting` (`kind`).
- **Spawns:** `entrance` (from the overworld door) and `courtyard` (fast-travel arrival).
  Both are on open courtyard tiles, away from furniture and patrons.
- **Exits:** the street row (south) and the west path. Both lead to the overworld spawn
  `bar_uba`.
- **Regenerating:** `make uba-taverna` runs `game-design/generator/build_uba_taverna.py`,
  which uses:
  - `interior_uba.py`: plan, furniture, objects;
  - `uba_fx.py`: effects, light texture, sounds;
  - `uba_cast.py`: the patrons.

  It writes:
  - the tileset and the map;
  - `assets/games/sprites/uba/`;
  - `assets/games/audio/uba/`;
  - `assets/games/sprites/characters/uba/`;
  - `docs/images/uba-taverna-preview.png`.

  It refuses to overwrite a map edited by hand since the last generation. Use `--force` to
  overwrite anyway.

- **The overworld building and courtyard** are in `world.py` (`bar_uba`) and `sprites.py`
  (`uba_taverna`, `uba_round_table`, `big_shade_tree`, `plastic_chair`). Regenerate them with
  `make map`. The Mapa de Aventuras miniature is in `worldmap_art.py`; regenerate it with
  `make worldmap`.

## Code

- `scenes/UbaTavernaScene.ts`:
  - the handlers;
  - night and lights;
  - roof fade;
  - patrons, Babi and the speaker;
  - unloading.
- `uba/content.ts`: texts, configuration and asset paths.
- `uba/model.ts`: parsing of `NPCs`, `NpcRoutes`, `Lighting` and `RoofZones`; seats per
  table; Babi's spot; roof fade.
- `uba/minigames.ts`: hooks for the future minigames.
- `entities/Patron.ts`: a seated or route-following patron.
- `uba/uba.test.ts`: tests for:
  - the map: layers, reachability of every interaction, safe spawns, seats, routes, roof and
    lights;
  - content and outfit reactions;
  - empty memory hooks;
  - minigame hooks;
  - asset sizes.
