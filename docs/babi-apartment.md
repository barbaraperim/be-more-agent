# Princess Babi's apartment (`babi_apartment_interior`)

Babi's home in Golden Park, reached through the Golden Park door in the overworld (location
`babi_apartment`). Walking right through the front door goes back to the overworld spawn
`babi_apartment`. The layout follows Babi's floor plan, and the plan is the source of truth for the
rooms and doors.

![Preview](images/babi-apartment-preview.png)

## Layout

43×37 tiles of 16 px. The real apartment has 110 m²; on 2026-12-01 the rooms were brought closer to
real proportions without moving any furniture: the living room lost two columns and two rows of
empty floor, and Gi's and Babi's bedrooms gained two rows each. The generator's `PLAN` still has
the first version, so `build_babi_interior.py --force` would bring it back; edit the `.tmx` in
Tiled instead.

- **Living room** (centre, large):
  - record console and vinyl crate on the top wall;
  - grey rug with an orange border;
  - orange sofa just above Babi's bedroom;
  - tall bookshelf with the Cabaret record facing out;
  - small dining table by the entrance.
- **Shared balcony** (top left): terracotta floor with railings. Its glass door is on the living room
  wall.
- **Gi's bedroom, Gi's bathroom, office** (left). Gi's rooms are furnished neutrally, with no
  personal objects, and are closed by default (see "Privacy").
- **Babi's bathroom** (bottom centre): checkerboard floor with Sirius's covered litter box.
- **Babi's bedroom** (bottom right of the living room):
  - herringbone floor and plum walls;
  - bed, wardrobe and Sirius's star bowl;
  - Klimt fan on the wall above the bed area.
- **Private balcony** (bottom): reached from Babi's bedroom, with a telescope and planters.
- **Kitchen** (right): retro fridge, counters, coffee machine, stove and a small table.

## Interactions

All interaction ids are stable (`Interactive` layer → `interactionId`). All text is in pt-BR,
in `babi/content.ts`.

| id                                    | What happens                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `babi_klimt_fan`                      | Close-up of the fan (local photo) → memory **O Beijo** (`klimt_fan`)                                                                                                                                                                                                                                                                                |
| `babi_cabaret_vinyl`                  | Examine the cover (local photo → memory **Life is a Cabaret**, `cabaret_vinyl`) or put it on                                                                                                                                                                                                                                                        |
| `babi_record_player`                  | Ver coleção de discos (listening and dancing are inside it; with Babi around, a record also offers "Dançar com a Babi", which counts as "Dançando na sala", and "Ouvir com a Babi no sofá", which plays it and sits them on the sofa: "Ouvir música juntos", Chapter II's "um disco") / Parar música, while a record spins ([rhythm.md](rhythm.md)) |
| `babi_bookshelf`                      | Browse books and records; "Olhar embaixo da estante" once BMO noticed Sirius keeps going back there ([discoveries.md](discoveries.md))                                                                                                                                                                                                              |
| `babi_sofa`                           | Sit (A: options, B: stand up). With Babi: she sits too and leans on Luís                                                                                                                                                                                                                                                                            |
| `babi_computer`                       | Examine, or "Ver projeto": a pixel editor with abstract coloured bars (no real code)                                                                                                                                                                                                                                                                |
| `babi_office_notes`                   | Generic notes. Nothing clinical or private                                                                                                                                                                                                                                                                                                          |
| `babi_bed`, `babi_wardrobe`           | Examine, sit or rest; wardrobe: Luís chooses the princess's outfit (everyday / pink gala gown / frost-majesty costume) and puts on or stores her crown (`babiStyle`)                                                                                                                                                                                |
| `sirius_food_bowl`                    | Fill the star bowl; Sirius comes to eat                                                                                                                                                                                                                                                                                                             |
| `sirius_litter_box`                   | Scoop. Together with Luís's box: title **Guardião das Caixas de Areia**                                                                                                                                                                                                                                                                             |
| `babi_fridge`                         | Fridge overlay (coffee, Coca Zero, leftovers, ceviche, sweet potato, cat food)                                                                                                                                                                                                                                                                      |
| `babi_stove`, `babi_coffee`           | Cook; prepare / serve coffee / offer coffee (Babi walks over and takes the cup)                                                                                                                                                                                                                                                                     |
| `babi_counter`                        | Counter line                                                                                                                                                                                                                                                                                                                                        |
| `babi_living_room_balcony`            | Look at the sky (day or night), water the plants; "Ouvir a música" only while a record plays                                                                                                                                                                                                                                                        |
| `babi_private_balcony`                | Telescope and starry night                                                                                                                                                                                                                                                                                                                          |
| `gi_bedroom_door`, `gi_bathroom_door` | Privacy line (see below)                                                                                                                                                                                                                                                                                                                            |

## Siena

Siena, Gi's cat, also lives here (`NPCs` layer, tile 36,8 in the living room; Catedex #004).
She is the calmest cat in the game: long naps, no scratches, and a menu action of her own,
**Virar de ponta-cabeça**. Her sprite is a calico drawn from the owner's photo
(`cast.SIENA`). Her Catedex profile shows only that pixel-art portrait, with no photo (the
owner's choice). Nothing else about Gi is described.

## Babi and Sirius

- **Babi** (`NPCs` → `behavior: resident`, `entities/Resident.ts`) walks between her favourite
  spots (`NpcSpots` layer: sofa, bookshelf, record player, office desk, bedroom, private
  balcony, kitchen, living room). She sits on spots with `pose: sit`. Her menu is:
  - **Conversar**: rotating lines;
  - **Ouvir música juntos**: puts a record on, then both sit on the sofa. Putting the Cabaret
    record on (from its sleeve) with Babi around offers the same thing ("Ouvir com a Babi
    (sofá)"), so
    the Chapter II objective "Toque um disco na vitrola da Princesa Babi e ouça com ela."
    completes from either place;
  - **Fazer companhia**: hearts;
  - **Sair**.

  While she talks she stops and faces Luís. `BABI_AT_HOME` in `babi/content.ts` leaves her
  out of the scene when it is false.

- **Sirius** (`behavior: cat`) uses the shared cat behaviour with tile pathfinding
  (`apartment/nav.ts` + `entities/PathWalker.ts`), so he goes through doorways.
  - He observes and sometimes follows Luís.
  - The first pet gives "Sirius está avaliando sua presença neste território."
  - After that he may accept: hearts and "Você recebeu a aprovação temporária de Sirius.". He
    accepts more often right after being fed.
  - If he refuses, he walks away to a far spot.

## Privacy (Gi's rooms)

`ROOM_ACCESS` in `babi/content.ts` controls the two rooms. A room marked `private: true` (the
default) has an invisible barrier (`Privacy` layer, with `backX/backY`). Walking into it, or
interacting with its door, pushes Luís back one tile and shows "Melhor respeitar a privacidade
deste quarto.". Set `private: false` to open a room.

**Gi** walks between the shared rooms (`GI.spots` in `babi/content.ts`: living room, by the
sofa, hallway, kitchen), staying 6–14 s at each spot. She is a `Resident` like Babi, and the
nav grid keeps her out of the private rooms. Each spot tile is snapped to the nearest walkable
tile. Her sprite (`cast.GI`, `characters/gi/walk.png`) follows a photo the owner shared: dark
brown hair with curtain bangs, a black halter crop top, dark wide jeans and red shoes.

### "Conquistar a Gi" (Capítulo II objective)

The quest (`GI_QUEST`, id `conquistar_a_gi`) was the owner's idea. Since 2026-12-24 it is a
required objective of Capítulo II ("Conquiste a Gi, que divide o apartamento com a Princesa
Babi.", `cartography/chapters.ts`), met by the event `gi_conquistada`; it is no longer a side
quest. The quest itself still starts, silently, the first time Luís enters the apartment.

1. Pressing A by Gi makes her stop and turn to Luís, then shows the narration `GI.lines` and a
   "Puxar assunto" menu (`GI_TALK.topics`): "Falar sobre o tempo", "Falar sobre comida",
   "Falar sobre música", "Falar sobre o trânsito" or "Deixar para depois".
2. The weather or traffic topic gets a polite reply ("A conversa não engrena."). The quest never
   fails, and Luís can try again.
3. Food (`GI_TALK.food`) is the carbonara hint: "Dizem que tem uma receita escondida na Villa
   Borghese, num templozinho redondo entre os pinheiros." (the card is in the Tempietto di
   Diana, `cooking/pages.ts`). Once the card is found she says "agora é só cozinhar!" instead.
   It does not win her over ("ainda falta alguma coisa").
4. The music topic takes them to twenty one pilots: notes float, Gi asks "Você também curte
   twenty one pilots?!", then "Então vou te testar. Três perguntas!" and asks three of the
   owner's seven questions, drawn at random (`GI_TALK.music.quiz`, `drawGiQuiz`): the best
   album (Vessel), her favourite live performance (The Line, at The Game Awards), their worst
   song (The Craving, "mas ela é linda"), the one she listened to most (Snap Back), and three
   true-or-false ones (two coworkers who love the band: true; two tattoos: false, only one;
   she made Babi stand at the barrier at Rock in Rio: false). The right answers are the
   owner's; the wrong options are the band's real albums, songs and TV performances. Gi
   answers each one, then the score shows ("2 de 3."). Two right answers: hearts appear and
   "Gi foi conquistada!" shows, completing the event `gi_conquistada` (and so the chapter's
   "Objetivo concluído"). Fewer: "A conversa esfria um pouco.", and he can try again with
   another draw.
5. After that, A by Gi shows `GI_TALK.afterWon`, and the carbonara hint while the card is still
   missing.

No score: winning her over is one moment, not a meter. Her only line is the one the owner's
idea implies. Every other text is narration or Luís speaking.
Her rooms only contain neutral furniture.

## Records and audio

`RECORDS` in `babi/content.ts`:

- **Cabaret** plays `personal/music/maybe-this-time.mp3` if that file exists locally.

When there is no file, the record spins with an original vinyl crackle loop
(`assets/games/audio/babi/vinyl-crackle.wav`) and a needle-drop click. Both sounds are
synthesised by `babi_fx.py`. The game never downloads, generates or substitutes the
musical's soundtrack. The personal track goes through the audio focus, so jingles wait while it
plays.

## Personal media

| File                                                                                                   | Used by                                        |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| `frontend/public/personal/memories/klimt-fan.jpg`                                                      | `babi_klimt_fan` close-up → `klimt_fan`        |
| `frontend/public/personal/memories/cabaret-vinyl.jpg`                                                  | `babi_cabaret_vinyl` cover → `cabaret_vinyl`   |
| `frontend/public/personal/music/maybe-this-time.mp3` (optional)                                        | Cabaret (Maybe This Time) on the record player |
| `frontend/public/personal/music/lover-you-shouldve-come-over.mp3` (optional)                           | Jeff Buckley record                            |
| `frontend/public/personal/music/{youll-be-back,lithium,science-fiction-double-feature}.mp3` (optional) | Hamilton, Nirvana and Rocky Horror records     |

- The photos are version-controlled. The songs in `music/` are commercial recordings: they stay
  local (git-ignored) and are never published.
- Photos are shown as they are, inside a pixel frame, and are not converted to pixel art.
- When a photo is missing, the game shows a generic placeholder (the cover is a generic
  record) and does not record the memory. When the mp3 is missing, the crackle plays instead.
- A local `npm run build` copies `public/` into `dist/`. Do not publish a build that
  contains these files.

## Editing

- **Tiled source:**
  - map: `frontend/game-design/tiled/maps/babi_apartment_interior.tmx`;
  - tileset: `babi-interior-tiles.tsx`;
  - export: `frontend/public/assets/games/tilemaps/babi_apartment_interior.json`.
- **Tile layers:** the same as Luís's apartment (`Floor`, `Rugs`, `Walls`, `Furniture`,
  `Decorations`, `AbovePlayer`, `Collisions`).
- **Object layers:**
  - `Rooms`, `Interactive`, `Entrances`, `Transitions`, `Spawns`;
  - `NPCs`, `Seats`, `CatSpots`;
  - `NpcSpots` (Babi's spots: `characterId`, `facing`, `pose`, `near`);
  - `Privacy` (`roomId`, `backX`, `backY`).
- **Regenerating:** `make babi-interior` runs `game-design/generator/build_babi_interior.py`,
  which uses `interior_babi.py` (plan and furniture) and `babi_fx.py` (effect sprites, frames
  and sounds). It writes:
  - the tileset;
  - the map;
  - the sprites in `assets/games/sprites/babi/`;
  - the sounds;
  - `docs/images/babi-apartment-preview.png`.

  It refuses to overwrite a map edited by hand since the last generation. Use `--force` to
  overwrite anyway.

## Code

- `scenes/HomeScene.ts`: base shared by both homes. It provides:
  - cats and the nav grid;
  - seats;
  - zoom into a close-up;
  - kibble and litter effects;
  - memory and achievement celebrations.
- `scenes/BabiApartmentScene.ts`: the handlers, the record player state machine (`empty`,
  `loaded`, `playing`, `paused`), privacy, Babi and Sirius.
- `babi/content.ts`: texts, records and configuration (`BABI_AT_HOME`, `ROOM_ACCESS`).
- `babi/model.ts`: `NpcSpots`, `Privacy` and the next spot.
- `babi/views.ts`: the code editor view.
- `entities/Resident.ts`: Babi's routine.
- `entities/PathWalker.ts`, `apartment/nav.ts`: pathfinding.
- `babi/babi.test.ts`: tests for:
  - the map and reachability of every interaction;
  - the door, seats and spots;
  - privacy;
  - memories, save and records;
  - content and asset sizes;
  - the nav grid.
