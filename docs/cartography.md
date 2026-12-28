# Projeto Cartografia: the narrative system

The story layer of Be More Affection: BMO's **Projeto Cartografia**, the prologue, and the
sheet of nodes and connections that grows as Luís plays. The story itself is in
[narrative-bible.md](narrative-bible.md); the ending (spoiler) is in
[narrative-ending.md](narrative-ending.md).

Code lives in `frontend/src/features/games/cartography/`:

| File                   | What                                                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `chapters.ts`          | Chapters II–V: what starts each one, objectives (derived from progress), BMO's lines                                              |
| `stories.ts`           | The story scenes from real stories: wine stand, Goethe, 67%, "Vai lá, Lui", carbonara                                             |
| `content.ts`           | Every line and definition: story event ids, the main quest, prologue script, nodes, connections, BMO observations, interface text |
| `model.ts`             | Pure logic: what is discovered, visible connections, stage, announcements, navigation                                             |
| `hypothesisContent.ts` | Hipóteses Cartográficas: the four moments, BMO's readings of pairs, the neutral lines, interface text                             |
| `hypotheses.ts`        | Hipóteses Cartográficas, pure rules: Luís's connections (stored pairs), validation, which moment is waiting, readings             |
| `CartographyView.ts`   | The screen (adventure menu → "Projeto Cartografia")                                                                               |
| `cartography.test.ts`  | Content checks (ids, layout spacing, font glyphs, no spoiler) and the model                                                       |

Story beats run from `scenes/ExplorationScene.ts` (section "story: Projeto Cartografia") and
`scenes/LuisApartmentScene.ts` (waking up, the first phenomenon, observations). The small
"bugs" in BMO's records along the way (the prologue's record card, gaps on the sheet) are the
Anomalias Cartográficas, in `anomalies/` ([lich.md](lich.md) §7).

## How it works

- **Nodes are derived, never stored.** A node is discovered when its `unlock` condition holds
  in the save: a memory found, a cat in the Catedex, a place on the Mapa de Aventuras, a
  recipe learned, a record collected, or a narrative event completed. Older saves therefore
  show what they already found, with no migration.
- **Connections** appear when both of their nodes are discovered (plus an optional extra
  condition).
- **The save keeps only** `affectionNetwork.announced` (what was already notified, so nothing
  is announced twice), `affectionNetwork.viewedEntries` (what was opened, for "(novo)") and
  `affectionNetwork.connections` (the lines Luís drew himself, see "Hipóteses Cartográficas").
- **Nothing shows before the project is activated** (`narrative.completed.cartografia_ativada`).
  At activation, what the player already had joins the sheet silently.
- **Story beats** are checked after every interaction, on arrival, after minigames and after a
  place is discovered, and only when nothing else is open. Each beat marks itself done in
  `narrative.completed`, so it never repeats. If the game closes in the middle of one, it plays
  again next time.
- **Stages:** 1 isolated records ("Registro 01"…), 2 dashed connections, 3 solid lines (milestone
  `cartografia_interdependencia`), 4 the final name (milestone `rede_de_afetos`, the ending).
  The final name is only in `CARTOGRAPHY_TEXT.finalTitle`; a test fails if it leaks into any
  earlier text.

## The prologue as implemented

1. **New game** (`TitleScene`) starts in Luís's apartment at the `bedroom` spawn with
   `wakeUp: true`: he lies in bed, BMO says "Luís! Luís! Acorde!", he gets up.
2. BMO's problem, two choices (saved in `narrative.decisions`), the activation screen, the
   quest "Uma cartografia incompleta" with "Investigue algo incomum em seu apartamento."
   (Saves from before the story get the same scene wherever they are, opening with "Luís!
   Luís!".) Until the first phenomenon the front door and fast travel do not let Luís out
   (BMO: "Espera! BMO quer procurar um rastro aqui no apartamento primeiro."): the bible's
   "opening the door closes the prologue". Only at home: an older save that left before it
   can always walk back.
3. **First phenomenon**: sitting on the sofa when a cat comes, or petting a cat. The cat is
   registered in the Catedex; the node "Fenômeno 001" appears. Objective: "Veja o Projeto
   Cartografia no menu do BMO (▲)." Until then the front door and fast travel do not let Luís out (BMO:
   "Espera! Antes de sair, olha o Projeto Cartografia."). Closing the Cartografia from BMO's
   menu completes it; BMO: "Viu? É ali que BMO guarda tudo." Objective: "Saia e explore a
   cidade."
4. Optional observations, as small notifications: the wardrobe, the cat bowl, the balcony sky.
5. **Leaving home** (first time in the overworld after the phenomenon): BMO's hint, then "A
   Princesa Babi está chamando" with "Eu ia te chamar agora mesmo!" / "Atender" / "Sei lá, ai.".
   Milestone `prologo`. Objective: "Visite a Princesa Babi no Golden Park."
6. Entering Golden Park: BMO says it is investigating "fenômenos não classificados" and Babi
   answers "Hmmm, não gosto muito de fenomenologia, mas gosto de classificar!" [real]. This
   completes the objective and Chapter I.

## Chapters

`chapters.ts` holds Chapters II–V; the logic is `nextChapterStep` in `model.ts`, played by
`ExplorationScene.chapterStep` whenever the story is checked. One step at a time:

1. **Start**, when `startsWhen` holds: a title card ("Capítulo II" / title), BMO's intro, "Nova
   missão!". Objectives the player already met count at once, silently.
2. **Objective**, when its condition (a `NodeUnlock`, like the nodes) holds: "Objetivo
   concluído" and the next mission.
3. **End**, only when every objective is met: BMO's outro, the chapter's milestones. With
   `anyOrder` (Chapter II) all objectives are listed at once and can be done in any order;
   otherwise only the next one shows.

| Chapter                                | Starts               | Objectives                                                                                                                                                                                                                                                                                                                                  | Closes with                                                                    |
| -------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| I: Uma cartografia incompleta          | Prologue             | (main quest)                                                                                                                                                                                                                                                                                                                                | arriving at Golden Park: `capitulo_1`                                          |
| II: As pequenas coisas extraordinárias | `visita_golden_park` | all 3, any order: a record, a Golden Park cat, a dance                                                                                                                                                                                                                                                                                      | `capitulo_2`                                                                   |
| III: Uma cidade dentro de outra        | `capitulo_2`         | Villa Borghese, the wine stand, Goethe ("Consumir com cautela")                                                                                                                                                                                                                                                                             | `capitulo_3` + `cartografia_interdependencia` (solid lines)                    |
| IV: Uma receita para dois              | `capitulo_3`         | the date (`encontro_peruano`: Luís and Babi sit at the Peruvian date table), a recipe learned from the chef, a meal cooked and shared with Babi (`shared_meal_first`)                                                                                                                                                                       | `capitulo_encontro`                                                            |
| V: Uma mesa de suspeitos               | `capitulo_encontro`  | in order: a whole match of O Impostor do UBA, a match won (2 of 3 rounds), then a beer with Babi at a UBA table; [impostor.md](impostor.md)                                                                                                                                                                                                 | `capitulo_impostor`                                                            |
| VI: Os conhecimentos proibidos         | `capitulo_impostor`  | in order: the UNESP, something strange in the library (`biblioteca_estranha`), the Enchiridion's sheet (`enchiridion_ilustracao`), shown to the librarian (`enchiridion_ilustracao_mostrada`, or straight to the mural), the 40s mural recorded (`mural_registrado`), back to the Enchiridion to relate them (`passagem_secreta`), the Lich | `capitulo_4` (id kept from before Chapter IV existed), after the final message |

Chapter IV is required before the dungeon: the Lich's library asks for a recipe Luís knows
(`lich/memories.ts`), and recipes only come from the Peruvian chef. That is also why the shared
meal left Chapter II (beta-test feedback). A meal shared earlier still counts, silently, when
Chapter IV starts.

The mission shown in the Cartografia is the prologue's objective, else the chapter's, else the
wine quest's. To add a chapter: append a `ChapterDefinition` (an empty `outro` keeps it open).

## Story scenes (real stories, bible §8–§9)

All lines are in `stories.ts`.

- **"Consumir com cautela"** (`OverworldScene`): a wine stand drawn at runtime in the middle
  of the Piazza di Siena, the empty sand oval inside the Villa Borghese (tiles 69–71 × 101–102,
  made solid; its
  interaction `tenda_vinho` is added to the map's). The vendor, "Moço da tenda", is an NPC
  (`vinheiro`, `town_cast.py`) behind the counter; talking to him or to the stand is the same. Alone, the vendor's line (and the quest starts
  after Babi's call). With Babi near: the song (Luís picks how he joins in, Babi does not know
  it), the toast, the incident off-screen (shake, green, dark), Luís's reaction as a choice,
  "Que nojoooo, Luís!", "Tá tudo bem.", BMO, "Vem, vamos sentar lá no Goethe." Then at
  `goethe_statue` with Babi: they sit, Lover plays (local file, fades when Luís walks away), the
  memory "Aos pés de Goethe" opens and the quest completes. Afterwards: "Sentar com a Babi" at
  Goethe (no BMO, no memory), the vendor's callback, and the fridge wine's new description.
  "With Babi" (stand and Goethe) means following Luís, at any distance, or standing within 4
  tiles of him if she is not following.
- **67%** (`UbaTavernaScene`): after "Pedir uma bebida", once per visit. Then "Quão bêbada você
  está?" joins Babi's menu at the UBA.
- **"Vai lá, Lui"** (`UbaTavernaScene`): in Babi's menu while she follows Luís at the UBA; she
  goes independent there (`letBabiStay`).
- **Carbonara** (`ExplorationScene`): after cooking it at home, "Colocar bacon. Muito bacon." /
  "Só o guanciale" (the minigame itself is unchanged). Sharing it: "Eu que fiz!", Luís's choice,
  "Obrigada! Ficou muito bom."
- Scenes add options to Babi's menu with `babiMenuExtras` / `babiMenuExtra`.

Nodes: "Uma música sem nome", "O vinho da tenda", "67%", "A carbonara do Luís". Observations:
`obs_67`, `obs_vai_la_lui`, `obs_carbonara`.

## Hipóteses Cartográficas

BMO registers things but does not understand why some of them seem related, so it asks Luís to
draw the connection himself. Code: `hypothesisContent.ts` (lines), `hypotheses.ts` (rules, pure),
`CartographyView.ts` (picking, drawing), `ExplorationScene` (`openCartography`,
`offerHypothesis`, `drawConnection`).

**Two kinds of connection.** The discovered ones (`CONNECTIONS`) are derived from progress,
never stored and never removable. Luís's own ("Hipótese de Luís") are stored as a normalized
pair id (`a__b`, ids sorted, so the order never makes a duplicate) in
`affectionNetwork.connections`, a field the save already had and never used: no schema change,
older saves simply have none. A pair is drawn only while both records are on the sheet. He may
draw over a discovered connection: his line adds to it, never replaces it.

**The moments.** Four, one per stage of the story, each available from its chapter on:

| Hypothesis                          | Available from                        | Records it highlights (first discovered of each slot)                                  | Lines   |
| ----------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------- | ------- |
| I: Coisas que não combinam          | Chapter II started                    | a record, a cat, the dance, an apartment, Babi                                         | 1       |
| II: Uma coisa dentro de outra       | Chapter III closed                    | Villa Borghese, Goethe, the wine, a song, a picture (map sign, Klimt fan)              | 1       |
| III: O que acontece entre as coisas | Chapter IV closed                     | a recipe, a shared meal, the restaurant, music, the date, an apartment                 | 1       |
| IV: Uma rede sem centro             | Chapter V closed (before the dungeon) | Luís, BMO, a cat, the friends at the UBA, the library, the theatre, the UBA (not Babi) | up to 3 |

- **3 to 5 records**, the first discovered of each slot; a slot with nothing discovered is
  skipped, so a missing optional record never blocks a moment (fewer than 3 only delays it).
- **One at a time.** Only the oldest available moment waits; a save far into the story gets
  them one by one. BMO announces it once, with a small notification ("BMO tem uma hipótese"),
  only when nothing else is happening (never during a minigame, a dialogue or a cutscene), and
  the Cartografia's entry in BMO's menu shows "(novo)".
- **Played from the Cartografia.** Opening it with a moment waiting: "Hipótese I: …" with "Ouvir
  o BMO" / "Agora não" (it keeps waiting) / "Não" (`declineHypothesis`: never offered again; the next ones still come). BMO's intro, then the sheet dims the other records,
  the highlighted ones pulse softly (steady with reduced motion), and the question shows at the
  bottom.
- **Picking.** D-pad among the highlighted records, A picks the first (gold ring), A picks the
  second (pink ring; a dashed pink line follows the cursor), A again connects; B undoes the last
  pick, and with nothing picked leaves (nothing is lost: the moment keeps waiting). A record
  cannot be connected to itself, and a pair Luís already drew says "Essa hipótese já está na
  Cartografia.".
- **Connecting.** Saved at once (closing the game now keeps it). The line turns from dashed to
  solid (700 ms, instant with reduced motion), the arena's "reconnect" sound plays
  (`audio/lich/restore.wav`, loaded on demand), and what the two records touch stays lit: two
  parts of the sheet meet there. BMO reads the pair (`interpretation`): the owner's lines for
  the pairs she wrote (`INTERPRETATIONS`, by groups: "a record", "a cat"…), else one of the
  neutral lines, always the same for the same pair. No score, no right answer.
- **Closing.** I–III close with their first line; IV asks "Desenhar outra conexão" / "Por
  enquanto é isso" up to three lines, then BMO's closing lines. Done: event `hipotese_<id>`.
- **Free drawing**, after the first moment (BMO explains it once): every record's page has
  "Desenhar uma conexão", picking among all discovered records. Luís's lines are listed on the
  page ("Hipótese de Luís: X"); opening one shows the pair and BMO's reading, with "Apagar esta
  hipótese" (asked first). Discovered connections cannot be removed.
- **On the sheet** his lines are solid and pink in every stage, and count in the footer's
  connections.
- **Never required.** No chapter, objective, title or ending condition depends on them.

**Anomalias Cartográficas** ([lich.md](lich.md) §7): opening the sheet with no hypothesis
waiting can, rarely and once each, show a line losing its middle for a moment
(`CartographyView.interfere`: painted over and restored, the save untouched). A waiting
hypothesis always comes first.

**In the Lich's chamber** ([lich.md](lich.md) §2.2): his lines join the network in their pink,
are preferred on the arena floor (lines to restore, waking both ends), fade when the Lich dims
an end, and BMO recognizes them ("Nós desenhamos algumas delas juntos."). They give no combat
advantage. **In the ending** (§2.4) BMO mentions them before its last line, and they stay in the
Rede de Afetos; the post-game keeps free drawing.

**Records added for it** (descriptions neutral, no invented memories): "Um disco na vitrola"
(listening to a record with Babi), "Uma dança", "Uma receita do chef" (any recipe from the
chef), "Amigos do UBA" (a whole match of O Impostor do UBA), "BMO" (when BMO notices it is
drawing the wrong kind of map, `cartografia_interdependencia`), "Théâtre des Vampires" and
"Biblioteca da UNESP" (places). BMO, the theatre and the chef's recipe start with no discovered
connection on purpose.

**Friends** (owner's decision, 2026-12-26): "Gi" and "Annie" are Babi's friends, "Vic" and
"Belly" are Luís's, each unlocked by Luís's first talk with them (`FRIEND_EVENTS`:
`conversou_gi` in Babi's apartment, `conversou_annie` on the UBA patio, `conversou_vic` and
`conversou_belly` outside As 40s). Their lines are "Uma amizade" (`amizade`): Gi and Annie with
Babi, Vic and Belly with Luís and with each other; Gi also with Golden Park and Siena (her cat),
Annie with the UBA, Vic and Belly with the UNESP. The descriptions only use what the game
already says about them.

**Hipótese V: Onde fica o significado** (optional, from the dungeon). Solving O Significado
Perdido ([unesp-library.md](unesp-library.md)) completes the event `significado_perdido`: the
record "O livro sem a última página" (an object, linked to the Biblioteca da UNESP as "Uma
descoberta") and, in its turn, this moment. BMO: "BMO gostaria de testar uma hipótese. Talvez o
significado não esteja escondido dentro das coisas. Talvez apareça quando elas se encontram."; it
highlights the book, the library, a picture, a song, BMO and a place (first discovered of each,
at most five), and Luís draws one connection, any. Unlike the riddle, no pair is right.

**Records from the cross-system discoveries** ([discoveries.md](discoveries.md), Milestone 5):
"Goethe de papel", "O esconderijo do Sirius", "Uma estratégia de blefe" and "Uma música
reconhecida", each unlocked by a discovery event and with **no** discovered connection on
purpose: what they mean is Luís's to draw. BMO has game-written readings for them (after the
owner's, marked for review). A fifth, contextual moment, **"O homem de pedra"** ("Uma
hipótese"), follows the main ones, available after Hipótese I and the Goethe discovery
(`availableWhen` takes `{ kind: 'all', of }` too).

**O desenho que antecedeu a descoberta** (Chapter VI, not optional:
[unesp-library.md](unesp-library.md), "The way to the throne"). Two records, "Enchiridion:
ilustração incompleta" and "Mural das 40s: @aragaios", come from the book and the mural. At the
book, "Investigar a relação" opens this map in pick mode with only those two glowing
(`ExplorationScene.drawRelation`, the same `startPick` as the hypotheses). Connecting them
completes `desenho_antecedeu`, which shows the authored connection "Uma representação"
(`representacao`) and the experience node "O desenho que antecedeu a descoberta". A pink line
Luís drew between them earlier is removed first, so the two lines never overlap.

**To add a moment:** append a `HypothesisDefinition` to `HYPOTHESES` (stable `id`, `label`,
`title`, `question`, `availableWhen`, `intro`, `slots`, `maxConnections`, `outro`). **A
reading:** add an `Interpretation` (`a`, `b`: node ids, either order; `lines`). Lines must not
contain the project's final name (a test checks).

## How to add…

**A narrative milestone.** Add its id to `MILESTONES` in `content.ts` and call
`reachMilestone(d, id)` inside a `save.update` where it happens. Milestones are ids in
`narrative.milestones`.

**A story beat (scene with dialogue).** In `ExplorationScene.storyBeat()` (or a scene's
override, falling back to `super.storyBeat()`), return a function when its conditions hold and
its event is not done. The function plays the lines (`bmoSay`, `say`, `scriptChoice`) and, in
one `save.update`, calls `completeEvent(d, '<event_id>')` plus whatever else changes. Put every
line in `content.ts`.

**A dialogue line or choice.** Add it to `PROLOGUE` (or a new constant) in `content.ts` as a
string array, or as `ScriptChoice[]` (`id`, `label`, `reply`). `scriptChoice(choices, speaker,
decisionId)` records the choice in `narrative.decisions` when given a decision id.

**A BMO observation.** Add `{ id, event, lines }` to `OBSERVATIONS` and call
`this.noteObservation(id)` from the interaction. It shows "BMO fez uma observação" once and is
read in the sheet (SELECT → "Hipóteses de BMO").

**A node.** Add a `NodeDefinition` to `NODES`: id, category, title (empty for memories: the
memory's title is used), description, BMO note, `unlock`, a fixed place `at` on the 480 × 300
sheet (at least 26 px from the others; the test checks), and optionally a `link` to a memory
or a Catedex profile.

**A connection.** Add `c('node_a', 'node_b', 'label')` to `CONNECTIONS`, with an optional extra
condition. Labels are in `CONNECTION_LABELS` ("Um lugar compartilhado", "Uma lembrança"…). No
weights, no numbers.

**A meaningful discovery event.** Prefer existing state: if the system already saves it (a
memory, a recipe, a record, a Catedex entry, a place), unlock the node from that. Otherwise
complete a narrative event where it happens (`completeEvent(d, 'id')`, like `shared_meal_first`
in cooking) and unlock from `{ kind: 'event', id }`. Gameplay code never needs to know about
the cartography.

## Testing in the browser

`?debug=1` (dev server) exposes the current scene as `globalThis.__bmoScene`. Point the dev
server at a backend that is not running (`BMO_BACKEND_URL=http://127.0.0.1:9 npm run dev`) to
test with a throwaway browser save instead of the real one in `data/game/`.
