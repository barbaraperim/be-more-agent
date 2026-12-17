# Projeto Cartografia: the narrative system

The story layer of Be More Affection: BMO's **Projeto Cartografia**, the prologue, and the
sheet of nodes and connections that grows as Luís plays. The story itself is in
[narrative-bible.md](narrative-bible.md); the ending (spoiler) is in
[narrative-ending.md](narrative-ending.md).

Code lives in `frontend/src/features/games/cartography/`:

| File                  | What                                                                                                                              |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `chapters.ts`         | Chapters II–V: what starts each one, objectives (derived from progress), BMO's lines                                              |
| `stories.ts`          | The story scenes from real stories: wine stand, Goethe, 67%, "Vai lá, Lui", carbonara                                             |
| `content.ts`          | Every line and definition: story event ids, the main quest, prologue script, nodes, connections, BMO observations, interface text |
| `model.ts`            | Pure logic: what is discovered, visible connections, stage, announcements, navigation                                             |
| `CartographyView.ts`  | The screen (adventure menu → "Projeto Cartografia")                                                                               |
| `cartography.test.ts` | Content checks (ids, layout spacing, font glyphs, no spoiler) and the model                                                       |

Story beats run from `scenes/ExplorationScene.ts` (section "story: Projeto Cartografia") and
`scenes/LuisApartmentScene.ts` (waking up, the first phenomenon, observations).

## How it works

- **Nodes are derived, never stored.** A node is discovered when its `unlock` condition holds
  in the save: a memory found, a cat in the Catedex, a place on the Mapa de Aventuras, a
  recipe learned, a record collected, or a narrative event completed. Older saves therefore
  show what they already found, with no migration.
- **Connections** appear when both of their nodes are discovered (plus an optional extra
  condition).
- **The save keeps only** `affectionNetwork.announced` (what was already notified, so nothing
  is announced twice) and `affectionNetwork.viewedEntries` (what was opened, for "(novo)").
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
   Luís!".)
3. **First phenomenon**: sitting on the sofa when a cat comes, or petting a cat. The cat is
   registered in the Catedex; the node "Fenômeno 001" appears. Objective: "Veja o Projeto
   Cartografia no menu do BMO (SELECT)." Until then the front door does not let Luís out (BMO:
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

| Chapter                                | Starts               | Objectives                                                                                                                                                                           | Closes with                                                 |
| -------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| I: Uma cartografia incompleta          | Prologue             | (main quest)                                                                                                                                                                         | arriving at Golden Park: `capitulo_1`                       |
| II: As pequenas coisas extraordinárias | `visita_golden_park` | all 3, any order: a record, a Golden Park cat, a dance                                                                                                                               | `capitulo_2`                                                |
| III: Uma cidade dentro de outra        | `capitulo_2`         | Villa Borghese, the wine stand, Goethe ("Consumir com cautela")                                                                                                                      | `capitulo_3` + `cartografia_interdependencia` (solid lines) |
| IV: Uma receita para dois              | `capitulo_3`         | the date (`encontro_peruano`: Luís and Babi sit at the Peruvian date table), a recipe learned from the chef, a meal cooked and shared with Babi (`shared_meal_first`)                | `capitulo_encontro`                                         |
| V: Os conhecimentos proibidos          | `capitulo_encontro`  | in order: the UNESP, something strange in the library (`biblioteca_estranha`), the 40s mural after it (`mural_ligado`, the librarian hints), the book (`passagem_secreta`), the Lich | `capitulo_4` (id kept from before Chapter IV existed)       |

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

## From the dungeon: O Significado Perdido

Optional. Solving the riddle in the dungeon's gallery ([unesp-library.md](unesp-library.md))
completes the event `significado_perdido`: the node "O livro sem a última página" (an object,
linked to UNESP as "Uma descoberta"). Reading the old librarian's page adds BMO's hypothesis
`obs_significado`. The free "Hipóteses Cartográficas" (the player linking any two nodes, with no
right answer) are not built yet; that riddle's ending is where they would start.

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
