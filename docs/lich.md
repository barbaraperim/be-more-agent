# The Lich: Câmara do Vazio

The final encounter of Be More Affection: the Lich, the memory corruption, the transformation
of the Projeto Cartografia into the Rede de Afetos, and the ending. The story is in
[narrative-bible.md](narrative-bible.md) and [narrative-ending.md](narrative-ending.md).

**Status:** Milestones 1–3 are implemented: combat (Phase I), memory corruption (Phase II) and
the Rede de Afetos (Phase III). Phase IV (Babi and the final strike), the aftermath and the
final message are not.

## 1. Architecture assessment

### What the encounter reuses

| Need                           | Existing system                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------------ |
| A scene on top of the dungeon  | `core/minigame.ts` (`MinigameManager`): pauses the dungeon, resumes it after; like cooking |
| Buttons (arrows, A, B, START)  | `bridge.input` (keyboard and BMO's GPIO); no mouse, no touch                               |
| Luís's sprite and outfit       | `entities/Character` and `characters/` (his current outfit is passed in)                   |
| Dialogue, menus                | `DialogueBox`, `ChoiceMenu` (`overworld/ui.ts`)                                            |
| Sounds                         | `GameAudio` (`worldmap/audio.ts`), existing files only                                     |
| Save                           | `dungeon.flags`, `dungeon.bossesDefeated` (already in the schema: no migration)            |
| Reduced motion                 | `settings.reducedMotion` (no shake, no blinking)                                           |
| Way in                         | The throne of books in the dungeon's `camara` room (`dungeon_throne`)                      |
| Story progress                 | Chapter IV (`cartography/chapters.ts`), objective `lich_resolvido`                         |
| Cartography and the final name | `cartography/` (nodes, connections, stage 4 = milestone `rede_de_afetos`)                  |
| Memories, photos, recordings   | `state/memories.ts`, `MemoryViewer` (photos keep their aspect ratio)                       |
| Cooking selection, rhythm      | `cooking/techniques.ts` (`SelectIngredients`), `RhythmScene` (short sequences)             |
| Catedex                        | `catedex/` (only the facts already written there)                                          |

### What did not exist (built for this encounter, kept inside `lich/`)

- Combat: health in hearts, a sword, a dodge, invulnerability, enemies, projectiles. The rest
  of the game has no combat, so it lives in `lich/combat.ts` and nothing else depends on it.
- A boss arena: drawn in code (no Tiled map, no new image files).
- Phase checkpoints: `lich/encounter.ts`.

### Reaching the encounter in normal play

- **The dungeon is playable to the throne** (Chapter IV): the mysterious book opens the
  secret shelf after the mural, then a key or the symbols puzzle, then the chamber key. See
  [unesp-library.md](unesp-library.md), "The way to the throne".
- **Foreshadowing inside the dungeon:** inscriptions about forgetting and endings, a book with
  its paragraphs erased, an album whose photos lost their faces, sheet music with the notes
  scraped off (`DUNGEON_PATH_TEXT` in `unesp/content.ts`).
- **Babi in the dungeon:** the companion system follows her into maps; the boss scene does not
  show her yet (Milestone 4).

### Technical risks

- **Performance on the Pi:** the fight uses fixed pools (28 projectiles, 5 books, 6 marks), one
  Graphics redrawn per frame, a static room and a handful of tweens. To be measured on the
  device.
- **Difficulty:** tuned by reading, not by playing. The numbers are in `lich/content.ts`.
- **The final message** is the most important moment and depends on the owner's final text
  (section 6).

### Recommended order

1. Milestone 1: combat (done). Play it, then tune.
2. Make the dungeon playable to the throne (keys, the symbols puzzle, the unlock), plus the
   foreshadowing (done).
3. Milestone 2: memory corruption (done: cats, recipe, record, fan, Rome, the echo fallback).
4. Milestone 3: the cartography transformation and the network gameplay (done).
5. Milestone 4: Babi and the final strike.
6. Milestone 5: aftermath, Rede de Afetos unlock, final message, post-game, replay.

## 2. What is implemented (Milestones 1–3)

Code in `frontend/src/features/games/lich/` and `scenes/LichBossScene.ts`:

| File               | What                                                                                    |
| ------------------ | --------------------------------------------------------------------------------------- |
| `content.ts`       | Every line, the arena, the tuning (normal and BMO's help), the attacks and their order  |
| `combat.ts`        | The fight, pure (no Phaser): Luís, the Lich, projectiles, books, marks, the wave, Caia  |
| `encounter.ts`     | Phases, checkpoints, BMO's help, saved in `dungeon`                                     |
| `views.ts`         | Drawing: the room, the Lich (the mural's design), hazards, hearts, his health bar       |
| `lich.test.ts`     | Hits, deflections, invulnerability, defeat, the 50% end, the attack cycle, pools, saves |
| `memories.ts`      | Phase II, pure: the challenges, eligibility, fallbacks, answers, hints, its text        |
| `memoryView.ts`    | Phase II drawing: the dark room, the memory card, a cat's silhouette, the notes         |
| `memories.test.ts` | Eligibility (main story, thorough, empty save), answers, hints, glyphs, save untouched  |
| `network.ts`       | Phase III, pure: choosing the nodes, the arena slots, waking, dimming, the reveal data  |
| `networkView.ts`   | Phase III drawing: the reveal (sheet to network), the arena nodes, lines, the warmth    |
| `network.test.ts`  | Node choice (connected, varied, no centre), lines, dimming, calm, layout, glyphs, save  |
| `LichBossScene.ts` | Orchestration: intro, fight loop, defeat, help, pause, Phases II and III, sounds        |

**Flow:** the throne ("Tocar no trono") → the scene opens over the dungeon → the intro (the
Lich, BMO) → Phase I. At half of his health: "Você ainda não compreendeu… Observe.", the
checkpoint `memory_corruption` is saved → Phase II (section 2.1) → the checkpoint
`network_restoration` is saved → Phase III (section 2.2) → the checkpoint `final_strike` is
saved, and (until Milestone 4) BMO says the signal was lost and the player is back in the
dungeon.

**Controls:** arrows move, A swings the sword, B dodges (a short dash, invulnerable), START
pauses ("Continuar", BMO's help on or off, "Sair da câmara").

**The Lich:** protected by a green halo; the sword is deflected ("A magia dele desvia a
espada. Espere uma abertura!"). After each attack he sinks to the floor with dim eyes for a
couple of seconds ("Agora!"): that is the window to strike.

| Attack                  | What the player sees                                    | How to survive           |
| ----------------------- | ------------------------------------------------------- | ------------------------ |
| Chamas da Extinção      | Three rings of green flames, each turned a little       | Move into the gaps       |
| Olhar do Vazio          | Yellow circles on and near Luís, then they burst        | Step out (or dodge)      |
| Conhecimentos Possuídos | Three cursed books drift towards Luís                   | Cut them with the sword  |
| Onda da Morte           | White lines show the gaps, then a ring expands          | Stand in a gap, or dodge |
| Comando: Caia           | "CAIA." The whole floor turns yellow except two circles | Reach a white circle     |

**Falling:** never a game over. "Luís caiu. Mas guerreiros levantam." → try again (Phase I
from the start) or leave. After two falls in a visit, BMO offers help once ("BMO pode ajudar
um pouquinho, se você quiser!"): more hearts, half damage, slower hazards, longer warnings and
windows. It can be turned on or off in the pause menu; it never changes the story.

**Saved:** `dungeon.flags` gets `lich_started`, `lich_cp_physical_combat`,
`lich_cp_memory_corruption`, `lich_cp_network_restoration`, `lich_cp_final_strike`, and `lich_assist` while help is on. Nothing else (no projectiles,
timers or the Lich's health within a phase). Leaving or closing the game resumes at the last
safe point.

### 2.1 Phase II: O Apagamento das Memórias

The room darkens (only the room: Luís and the Lich stay lit), BMO sees the Projeto Cartografia
losing its connections, and a card on the left shows the memory being erased: its title, its
name with letters missing (`Vi#la`), a cat's black silhouette or a record's notes, and
"Memórias restauradas: n/total". Luís restores them one by one.

**The corruption is never saved.** It lives in the scene (`CorruptionState`) for this visit.
Nothing is removed from the save; leaving resumes at the start of Phase II with everything
intact (the test checks the save is unchanged).

**Chosen from what the player found** (`selectChallenges` in `lich/memories.ts`):

| Challenge             | Kind         | Eligible when                                 | What Luís does                           |
| --------------------- | ------------ | --------------------------------------------- | ---------------------------------------- |
| Os Felinos Esquecidos | identify_cat | Any cat registered (main story: the prologue) | Names up to 3 silhouettes (Catedex data) |
| O Livro Sem Sabores   | ingredients  | A recipe learned or cooked (carbonara first)  | Marks its ingredients among 3 false ones |
| O Disco Sem Música    | sequence     | The Cabaret record or the Lover record found  | Repeats 4 arrow notes                    |
| O Leque Sem História  | reconnect    | The Klimt fan found, with a connection        | Marks what was linked to it              |
| Fragmentos de Roma    | reconnect    | Villa Borghese (main story: Chapter III)      | Marks what was linked to the place       |
| O Eco Sem Som         | sequence     | Always (fallback only)                        | Repeats 4 arrow notes                    |

- The main-story ones (cats, Rome) always come in; the optional ones fill up to 4, in the order
  above; Rome is always last (it leads into the network of Phase III). With fewer than 3, the
  echo is added. An empty test save still gets one challenge: the phase can always end.
- Rome falls back to Golden Park, Babi or Luís (titled "Um Lugar Sem Caminhos") if the Villa
  is not on the sheet (only on test saves).
- A reconnect lists up to 3 real links (the node's visible connections) and 2 of the Lich's
  false links ("Um lugar sem ninguém", ...). After it, BMO says the place is only a place; what
  happens in it is what makes it a memory.
- Text only reuses what the game already says: Catedex appearance and habitat, recipe and
  ingredient names, node and memory titles. Nothing about the real people or cats is invented.

**Controls:** arrows and A. In a list, A marks or unmarks an option (`* `), then "Restaurar".
B or START opens the pause (continue, or leave the chamber).

**Mistakes:** gentle feedback ("Algo aí não pertence a esta memória.", "Ainda falta alguma
coisa.") and another try; marks are kept. After 2 mistakes BMO gives a hint each time: a cat's
home, or one option (a missing real one, or a false one still marked). A wrong note starts the
notes over; all notes stay visible (the next one in yellow). Nothing is ever lost.

**Not in this build** (they need the owner's assets): O Espelho Sem Reflexo (the mirror photo)
and A Canção do Guerreiro (the recording). The record uses its own short arrow sequence inside
the boss scene rather than the rhythm minigame (no scene switch in the middle of the fight).

### 2.2 Phase III: A Rede de Afetos

**The reveal** (brief §14). Over the arena, the Projeto Cartografia appears as saved: every
discovered node at its place on the geographic grid, titled "Projeto Cartografia". BMO finds a
chain of real connections (starting from something restored in Phase II: "X se conecta a Y.",
"E Y se conecta a Z!") and those nodes get a ring. "BMO estava tentando fazer um mapa de
lugares... Mas BMO encontrou outra coisa." Then the saved connections are drawn one by one,
the grid fades while the nodes move from the map into an organic network (`organicLayout`:
connected nodes pull together, all push apart), the lines turn gold and the title becomes
"Rede de Afetos". "Não é um mapa. É uma rede." Only the player's own nodes and connections are
used, never invented ones.

**The gameplay** (brief §15). The Lich: "Fios frágeis. Eu corto todos." The sword no longer
reaches him. Six nodes from the network glow on the arena floor (`selectNetworkNodes`): one
connected piece grown from what came back in Phase II, preferring a kind not chosen yet, so it
mixes people, cats, places, music and memories and has no single centre. Luís walks to a node
(its name shows: "A: Golden Park") and presses A: it lights up with its colour and shape from
the cartography, a sound plays, and a gold line appears to every lit neighbour, with a short
line at the bottom ("Tocheco e Residencial Up Club: Um lugar compartilhado."). The Lich keeps
attacking (Phase I's patterns, B dodges); now and then he dims a lit node (it flickers grey,
"O Lich apagou X!") and Luís lights it again. When all are lit: "Tudo conectado!", his health
bar drops, "Por que a luz não se apaga?".

- **No score:** nodes have no value; there is no counter on screen. What changes is the room:
  less dark and a little golden with each lit node (`warmth`), and the Lich slower and slower
  to strike (`calmTuning`: up to 40% slower hazards, 50% longer warnings).
- **Falling:** the usual words and BMO's help; trying again keeps the nodes already lit.
- **Always achievable:** the main story alone gives enough nodes; a test save with nothing gets
  Luís, the Up Club and Tocheco.
- **Not saved:** the network, its lights and the dimming. Only the checkpoint after it. The
  milestone `rede_de_afetos` (the permanent new name of the Projeto Cartografia) is saved by the
  ending (Milestone 5), not here.

## 3. How to configure

**An attack.** Add an `AttackDefinition` to `ATTACKS` in `lich/content.ts` using one of the
kinds (`volley`, `gaze`, `books`, `wave`, `command`) and put its id in `PHASE_ONE_PATTERN`.
Every attack has a `telegraphMs` (the warning; at least 800 ms, the test checks) and a
`windowMs` (time to strike him afterwards; at least 2000 ms). A new kind needs a branch in
`prepare`, `begin` and `attackFinished` in `combat.ts`, and a drawing in `views.ts`.

**Difficulty.** `TUNING.normal` and `TUNING.assist` (hearts in halves, damage, speeds, warning
and window multipliers), `PLAYER` (speed, swing, dodge, invulnerability) and `LICH` (health,
where Phase I ends).

**Dialogue.** `LICH_TEXT` in `lich/content.ts`. Glyphs are checked by the test (the pixel font
has no `À`, `→`, `•`, `|`).

**A phase.** `PHASES` in `lich/encounter.ts` says which phases are safe points and which come
next; the scene runs them in `run()`.

**The network.** `NETWORK` in `lich/network.ts`: how many nodes, the reach of A, how often the
Lich dims a node, where nodes sit on the floor, how much calmer he gets. Its lines are in
`NETWORK_TEXT`.

**A memory challenge.** Add a `ChallengeSource` to `SOURCES` in `lich/memories.ts` (its
`eligible`, `build` and `nodes`), its text to `MEMORY_TEXT.challenges`, and its id to
`OPTIONAL` (or mark it `fallback` if every player has it). A new `kind` also needs a branch in
`playChallenge` in `LichBossScene.ts`. `MAX_CHALLENGES`, `MIN_CHALLENGES` and
`HINT_AFTER_MISTAKES` are at the top of the file.

## 4. Testing

- Play it: Chapter IV, the mural, the mysterious book ("Tentar abrir"), the shelf, then the
  dungeon to the throne ("Tocar no trono").
- Or open the dungeon directly: `?debug=1&map=unesp_library_dungeon`, then in the console
  `__bmoScene.run(() => __bmoScene.lichEncounter())`.
- To start at Phase II, add `lich_started`, `lich_cp_physical_combat` and
  `lich_cp_memory_corruption` to `dungeon.flags` first; for Phase III, also
  `lich_cp_network_restoration`. Which challenges appear depends on the
  cats, recipes, memories and places in that save.
- Use a throwaway save: `BMO_BACKEND_URL=http://127.0.0.1:9 npm run dev`.
- To start over, remove the `lich_*` entries from `dungeon.flags`.

## 5. Next milestones (from the brief)

- **4. Babi and the final strike:** her investigation behind the barrier, her return, the last
  sword strike.
- **5. Ending and post-game:** the library aftermath, the permanent Rede de Afetos, the final
  message (section 6), replay.

## 6. Open questions for the owner

Answered on 2026-12-01: the final question, the message (a draft, the owner will revise it) and
the decision on a voice recording (none) are recorded in
[narrative-ending.md](narrative-ending.md).
