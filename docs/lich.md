# The Lich: Câmara do Vazio

The final encounter of Be More Affection: the Lich, the memory corruption, the transformation
of the Projeto Cartografia into the Rede de Afetos, and the ending. The story is in
[narrative-bible.md](narrative-bible.md) and [narrative-ending.md](narrative-ending.md).

**Status:** Milestones 1–5 are implemented: combat (Phase I), memory corruption (Phase II),
the Rede de Afetos (Phase III), Babi and the final strike (Phase IV), and the ending (the
aftermath, the final message, the post-game and its replay). Polish (Milestone 6) is done,
except for a test on the Raspberry Pi itself (section 5). The Lich's presence before the
dungeon, the Anomalias Cartográficas, is in section 7.

## 1. Architecture assessment

### What the encounter reuses

| Need                           | Existing system                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------------ |
| A scene on top of the dungeon  | `core/minigame.ts` (`MinigameManager`): pauses the dungeon, resumes it after; like cooking |
| Buttons (arrows, A, B, START)  | `bridge.input` (keyboard and BMO's GPIO); no mouse, no touch                               |
| Luís's sprite and outfit       | `entities/Character` and `characters/` (his current outfit is passed in)                   |
| Dialogue, menus                | `DialogueBox`, `ChoiceMenu` (`overworld/ui.ts`)                                            |
| Sounds                         | `GameAudio` (`worldmap/audio.ts`); its own music and effects in `audio/lich/` (section 5)  |
| Save                           | `dungeon.flags`, `dungeon.bossesDefeated` (already in the schema: no migration)            |
| Reduced motion                 | `settings.reducedMotion` (no shake, no blinking)                                           |
| Way in                         | The throne of books in the dungeon's `camara` room (`dungeon_throne`)                      |
| Story progress                 | Chapter VI (`cartography/chapters.ts`), objective `lich_resolvido`                         |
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

- **The dungeon is playable to the throne** (Chapter VI): the mysterious book opens the
  secret shelf once Luís relates its erased drawing to the 40s mural in the Cartografia, then a key or the symbols puzzle, then the chamber key. See
  [unesp-library.md](unesp-library.md), "The way to the throne".
- **Foreshadowing inside the dungeon:** inscriptions about forgetting and endings, a book with
  its paragraphs erased, an album whose photos lost their faces, sheet music with the notes
  scraped off (`DUNGEON_PATH_TEXT` in `unesp/content.ts`), and the headless statue's book of
  stone (section 7).
- **Foreshadowing before the dungeon:** the Anomalias Cartográficas, one small moment per chapter
  (section 7).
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
5. Milestone 4: Babi and the final strike (done).
6. Milestone 5: aftermath, Rede de Afetos unlock, final message, post-game, replay.

## 2. What is implemented (Milestones 1–5)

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
| `finale.ts`        | Babi's lines and Phase IV, pure: the last command, her spots, the atomic defeat save    |
| `finaleView.ts`    | Phase IV drawing: the opening, her markers on the safe circles, the books going home    |
| `finale.test.ts`   | The forced command, the gentler tuning, positions, the idempotent defeat, glyphs        |
| `LichBossScene.ts` | Orchestration: intro, fight loop, defeat, help, pause, Phases II–IV, Babi, sounds       |

**Flow:** the throne ("Tocar no trono") → the scene opens over the dungeon → the intro (the
Lich, BMO) → Phase I. At half of his health: "Você ainda não compreendeu… Observe.", the
checkpoint `memory_corruption` is saved → Phase II (section 2.1) → the checkpoint
`network_restoration` is saved → Phase III (section 2.2) → the checkpoint `final_strike` is saved → Phase IV (section
2.3) → the Lich is defeated (`dungeon.bossesDefeated: lich` and the checkpoint `aftermath`,
saved together), and (until Milestone 5) BMO says the ending is still being built and the
player is back in the dungeon.

**Controls:** arrows move, A swings the sword (green with the optional leaf sword from the dungeon, [unesp-library.md](unesp-library.md)), B dodges (a short dash, invulnerable), START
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
`lich_cp_memory_corruption`, `lich_cp_network_restoration`, `lich_cp_final_strike`, `lich_cp_aftermath`, and `lich_assist` while help is on. Nothing else (no projectiles,
timers or the Lich's health within a phase). Leaving or closing the game resumes at the last
safe point.

### 2.1 Phase II: O Apagamento das Memórias

The room darkens (only the room: Luís and the Lich stay lit), BMO sees the Projeto Cartografia
losing its connections, the Lich reduces everything to its parts and BMO recognizes the
interference it met all along the campaign (section 7), and a card on the left shows the memory
being erased: its title, its
name with letters missing (`Vi#la`), a cat's black silhouette or a record's notes, and
"Memórias restauradas: n/total". Luís restores them one by one.

**An echo of the library** (only if O Significado Perdido was solved, see
[unesp-library.md](unesp-library.md)): right after BMO recognizes the interference (section
7; the Lich's reductions are said once, there), BMO adds "BMO já investigou essa hipótese. Ela
não explica todos os registros. Guerreiro, você lembra do livro?". It prepares the idea, it does
not explain the fight.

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
- **Luís's own lines** (Hipóteses Cartográficas, [cartography.md](cartography.md)): in the
  reveal they are drawn in their pink; on the floor, nodes joined by one of his lines are
  preferred right after the restored memories (`selectNetworkNodes`), so his hypotheses come
  back as lines to restore (pink when lit, faded pink when the Lich dims an end). With at least
  one on the floor, after "Fios frágeis": Lich, "Essas ligações não pertencem às coisas."; BMO,
  "BMO sabe. Algumas foram desenhadas pelo guerreiro."; Lich, "Então são invenções."; BMO, "BMO
  não compreende por que isso as tornaria inexistentes." Then Luís may answer him (section 7):
  "Você está esquecendo alguma coisa." / "Eu prefiro a hipótese de BMO." / "Nem tudo precisa da
  sua autorização para existir." / "Vamos redesenhar isso, BMO.", each with one short line from
  BMO, and BMO: "Guerreiro... Nós desenhamos algumas delas juntos. Você lembra como fazer?". The
  answer is not saved and changes nothing; nor does the number of his lines: same six nodes,
  same calm, no damage. A save with none plays as before.
- **Not saved:** the network, its lights and the dimming. Only the checkpoint after it. The
  milestone `rede_de_afetos` (the permanent new name of the Projeto Cartografia) is saved by the
  ending (Milestone 5), not here.

### 2.3 Babi and Phase IV: O Último Golpe

**Babi on the other side** (brief §12). She is not in the arena during Phases II and III: she
investigates the barrier on her own, and her voice comes through ("Babi (do outro lado)"):
after the first restored memory ("Luís? Você consegue me ouvir?"), later in Phase II ("Ele não
está destruindo exatamente as coisas. Está destruindo aquilo que existe entre elas."), and
halfway through the network, her hypothesis (the brief's line, then that each lit connection
opens a crack in the barrier, and that she will take care of it from her side).

**She comes back** (brief §16). When the network is awake the barrier cracks, an opening shines
on the left of the floor, and Babi walks in, dressed as Luís last chose at her wardrobe
(`babiStyle`): "Funcionou! Ele consegue separar as coisas. Mas isso não significa que elas
deixaram de fazer parte da nossa história." Then the three answer the Lich ("Tudo que existe
encontrará seu fim."): Babi, "Encontrar um fim não torna aquilo que existiu menos
significativo."; BMO, "BMO acha que uma coisa não precisa durar para sempre para ser
importante."

**The last strike** (brief §17).

1. Babi reads the runes on the floor: his last command is coming. "Comando: Caia" follows, with
   warnings 60% longer, and Babi's pink markers point at the safe circles ("Babi: Ali! Nos
   círculos claros!"). Falling here gives the usual words and BMO's help, and retries only the
   command.
2. Babi takes his protection down ("Se eu apagar esta aqui... pronto! Agora, Luís!"): he stays
   sunk with no halo. BMO lights every connection (the room at its warmest, thicker lines).
3. "A: o último golpe". Luís walks up and strikes with the sword: the real hit of the fight,
   not a button prompt.
4. A flash (none with reduced motion), his green flames flicker out of control, the books fly
   back to the shelves, he fades into the dark with his health bar, the music stops, and the
   room is quiet. Then Babi: "Acabou?"; BMO: "BMO não detecta mais o Lich. Só a rede. E ela
   está brilhando."

Babi has no health, is never escorted and is never controlled: she reads, shows and opens, and
Luís strikes. No blood or violence, only light. The Lich falls to Luís, Babi, BMO and the whole
network, not to romance alone.

**Saved:** `markLichDefeated` writes `bossesDefeated: lich` and the checkpoint `aftermath` in
one change, and does nothing the second time. The rest belongs to the ending (2.4).

### 2.4 The ending and the post-game

Code in `frontend/src/features/games/ending/` and `scenes/FinalMessageScene.ts`. Where the
player is in the ending comes from the save alone (`endingStage`): `aftermath` (the Lich
defeated), `message` (the aftermath seen, the message not yet), `postgame`.

1. **Back in the library** (brief §18). After the strike the chamber fades out and Luís is at
   the secret shelf of the ordinary library, its usual sounds, Babi beside him (following him,
   or standing there for this visit). A quiet moment, then Babi ("Bom... Acho que essa foi a
   visita mais estranha que já fiz a uma biblioteca.") and BMO (the Projeto Cartografia
   "concluído! Ou talvez não.", affection as something that happens between things and
   people). If Luís drew connections himself, BMO adds before its last line: "BMO revisou todos
   os registros. Algumas ligações foram encontradas por BMO. Outras foram desenhadas por você.
   BMO não teria chegado a esta rede sozinho. Talvez isso também seja uma descoberta."
   (`aftermathLines`). His lines stay in the Rede de Afetos, and the post-game keeps drawing.
2. **The Rede de Afetos for good.** `completeAftermath` saves, in one change: the event
   `lich_resolvido`, the milestone `rede_de_afetos` (the project's title and stage 4) and the
   checkpoint `completed`. Toast: "Nova descoberta: Rede de Afetos".
3. **The message** (brief §19, [narrative-ending.md](narrative-ending.md)). BMO: "Ah! BMO
   quase esqueceu! A Princesa Babi deixou uma mensagem para você." The game leaves the RPG:
   BMO's face fills the screen, blinks, moves up; the owner's message appears line by line (A
   shows the next line sooner), fades, and the question appears alone, larger, with a soft
   cue and rising hearts. No buttons to answer. Once the question is shown,
   `mensagem_final_vista` is saved. After nine seconds a discreet "A: continuar" appears; any
   button before that does nothing.
4. **Chapter VI closes.** Back in the library its last objective completes, and BMO: "BMO
   terminou o projeto. Quer dizer... BMO terminou a primeira versão. Parece que ainda existem
   muitas conexões para descobrir." The game goes on.
5. **Post-game.** The world stays playable. BMO's menu gains "Mensagem" (replays the message;
   saves nothing). The first new discovery after the ending brings one remark from BMO ("BMO
   achava que tinha terminado o mapa...").

**Resuming.** Closed during the strike or the aftermath: entering the dungeon goes straight to
the library and the aftermath plays. Closed during the message: on the next map, wherever it
is, BMO says the epilogue line and the message plays; Chapter VI waits for it, so its closing
lines never come first.

**The text.** The message and the question live only in `ending/finalMessage.ts`, loaded
on demand by the message scene; a test checks no other file contains them (no menu, quest,
hint or notification gives them away). No voice recording. Music: `FINAL_MESSAGE.music` is
`null` (set a path to an owner-supplied file to add one).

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

**Phase IV.** `FINALE` in `lich/finale.ts` (where the opening and Babi are, how much longer
the last warning is, the delay before the command) and `FINALE_TEXT` (Babi's lines in every
phase).

**A memory challenge.** Add a `ChallengeSource` to `SOURCES` in `lich/memories.ts` (its
`eligible`, `build` and `nodes`), its text to `MEMORY_TEXT.challenges`, and its id to
`OPTIONAL` (or mark it `fallback` if every player has it). A new `kind` also needs a branch in
`playChallenge` in `LichBossScene.ts`. `MAX_CHALLENGES`, `MIN_CHALLENGES` and
`HINT_AFTER_MISTAKES` are at the top of the file.

## 4. Testing

- Play it: Chapter VI, the mysterious book ("Examinar"), the mural ("Registrar na Cartografia"),
  the book again ("Investigar a relação"), the shelf, then the
  dungeon to the throne ("Tocar no trono").
- Or open the dungeon directly: `?debug=1&map=unesp_library_dungeon`, then in the console
  `__bmoScene.run(() => __bmoScene.lichEncounter())`.
- To start at Phase II, add `lich_started`, `lich_cp_physical_combat` and
  `lich_cp_memory_corruption` to `dungeon.flags` first; for Phase III, also
  `lich_cp_network_restoration`; for Phase IV, also `lich_cp_final_strike`. Which challenges
  appear depends on the cats, recipes, memories and places in that save.
- For the ending, also add `lich_cp_aftermath` and put `lich` in `dungeon.bossesDefeated`;
  the dungeon then sends Luís to the library. To see Chapter VI close, the save must have the
  chapter open with its other objectives met (`unesp` visited, the events `biblioteca_estranha`, `enchiridion_ilustracao`,
  `mural_registrado` (it also covers the librarian's step) and `passagem_secreta`).
- Use a throwaway save: `BMO_BACKEND_URL=http://127.0.0.1:9 npm run dev`.
- To start over, remove the `lich_*` entries from `dungeon.flags` (and, for the ending,
  `lich` from `bossesDefeated`, `lich_resolvido`, `mensagem_final_vista` and the milestone
  `rede_de_afetos`).

## 5. Polish (Milestone 6)

### Sound and music

The music and effects are original. `frontend/game-design/generator/lich_sounds.py` makes them
(no samples, nothing downloaded) and writes them to `public/assets/games/audio/lich/`:

| File                                       | What it is                                                      | Where                                   |
| ------------------------------------------ | --------------------------------------------------------------- | --------------------------------------- |
| `battle`                                   | E minor, 132 bpm, bass, pad and drums                           | Phases I and IV                         |
| `memories`                                 | A minor music box, 66 bpm                                       | Phase II                                |
| `network`                                  | D major, 84 bpm, warm pad and bells                             | Phase III                               |
| `swing`, `hit`, `deflect`, `hurt`, `dodge` | the sword, a hit on the Lich, a blocked hit, Luís hurt, a dodge | the fight                               |
| `window`                                   | his guard opens                                                 | after every attack                      |
| `restore`                                  | a memory or a node comes back                                   | Phases II and III, the light            |
| `strike`                                   | the last strike                                                 | Phase IV                                |
| `anomaly`                                  | a soft digital skip (the Anomalias Cartográficas, section 7)    | early chapters (quiet), Phase II (full) |

The loops have no fade at their ends, so they repeat without a gap. To change one, edit the
script and run `python3 frontend/game-design/generator/lich_sounds.py`.

`MUSIC` in `LichBossScene.ts` holds the volumes (multiplied by the music volume in the
settings). `playMusic` fades out the previous track; `stopMusic` fades out at the end of each
phase. The intro keeps the old drone.

### Accessibility

- Warnings pulse at about 2 Hz, softly, never on and off. The Caia command's warning covers
  the whole floor, so it must not flash. With reduced motion, they are steady.
- Small things still blink: the flames when he is unstable, and Luís after a hit. With
  reduced motion, none blink: Luís is dimmed instead.
- No shake and no flash with reduced motion (as before).

### Performance

Measured in Chrome with the CPU slowed 6× (DevTools throttling, close to a Raspberry Pi 4):
58 fps in Phase I (95% of frames under 16.8 ms) and 57.9 fps in Phase III, the heaviest one
(every node and line). It still needs a test on the Pi itself, with BMO's screen and buttons.

## 6. Open questions for the owner

Answered on 2026-12-01: the final question, the message (a draft, the owner will revise it) and
the decision on a voice recording (none) are recorded in
[narrative-ending.md](narrative-ending.md).

## 7. Anomalias Cartográficas (the Lich before the Lich)

Small, rare, easily missed moments in the chapters before the dungeon where something
**between** two things goes missing for an instant: a relation on a record, the middle of a line
on the Cartografia, a fraction of a second of a song, the meaning in a photo's caption. Nobody
names the Lich; BMO calls them bugs, then exceptions, then a pattern. In the chamber the player
recognizes the same look and sound, and BMO recognizes the same way of reading the world: its
own first method, which it changed and he never did.

Code in `frontend/src/features/games/anomalies/`:

| File                | What                                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `content.ts`        | Every manifestation as data (id, chapter window, trigger, kind, targets, intensity, lines) and the chamber's lines |
| `model.ts`          | Pure rules: `dueAnomaly` (what may happen here, now), presentation state, targets, recall                          |
| `signature.ts`      | The pure half of the look: the Lich's green, the blink (`flickerOn`), letters to `#`                               |
| `fx.ts`             | The drawn half: fragments, the record card, the sound on demand                                                    |
| `anomalies.test.ts` | Windows, once-only, spacing, saves, integrity, minigames, reduced motion, the chamber                              |

### The manifestations

| Id          | Chapter (game) | Window                                                   | Trigger                                                                       | What happens                                                                                                                                       | In the chamber                 |
| ----------- | -------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `registro`  | Prólogo        | project active → `prologo`                               | the first phenomenon is registered                                            | BMO's record card ("REGISTRO: FENÔMENO 001"); its last line, "Relação: companhia", erodes to `#` and comes back                                    | "Os registros incompletos."    |
| `ligacao`   | I–II           | `visita_golden_park` → `capitulo_3`                      | opening the Cartografia (no hypothesis waiting)                               | the line Babi–Luís (or another first line with Babi) loses its middle for 1.1 s, blinking; the nodes stay                                          | "Os registros incompletos."    |
| `nota`      | II             | `visita_golden_park` → `capitulo_encontro`               | a record playing at Babi's record player for 8 s+, nothing else open          | the sound pauses for 0.42 s (the vinyl keeps turning, the notes vanish), then BMO analyses the file: it is complete                                | "A música."                    |
| `descricao` | III            | `capitulo_2` → `capitulo_impostor`                       | looking at "Pianta generale", or at "Aos pés de Goethe" after the Villa night | the caption becomes "Uma placa. Caminhos, nomes e cores." / "Duas pessoas, árvores e uma estátua." for 2.2 s; then Luís may answer BMO (4 choices) | "A fotografia."                |
| `receita`   | IV             | `capitulo_3` + `shared_meal_first` → `passagem_secreta`  | opening the Cartografia                                                       | the line between the dinner and the recipe (or Babi, or Luís) goes missing for 1.5 s; BMO lists the ingredients                                    | "Os registros incompletos."    |
| `padrao`    | V              | `capitulo_impostor` → `passagem_secreta`, 2+ seen before | opening the Cartografia                                                       | the lines that went missing before blink together as green dashes; BMO compares; Luís picks a hypothesis (4)                                       | (it is the recognition itself) |
| `livro`     | VI             | `capitulo_impostor` → `lich_resolvido`                   | the headless statue in the Arquivo proibido, "Ler o livro de pedra"           | the stone book's reductive page; BMO knows the method; the pedestal's relational words erode for 2 s, then return                                  | "O livro de pedra."            |

**BMO's reminder.** Every manifestation but the prologue's record (which is on the story's
path) could pass unseen. So when one could happen now (its window, its target, the spacing)
and it was already due when Luís came into the current place, BMO says, once per
manifestation, where to look, never what it is (`reminderDue` / `reminderLines` /
`markReminded` in `model.ts`, saved as `lembrete_anomalia_<id>`; played by
`ExplorationScene.anomalyReminder`, before the arrival hint):

- the three that wait for the Cartografia (`ligacao`, `receita`, `padrao`): "BMO teve a
  impressão de que alguma coisa mudou na Cartografia." / "Aperta o triângulo ▲ e dá uma olhada
  quando puder?" (`ANOMALY_TEXT.reminder`);
- `nota` (any record on Babi's player): "BMO está com vontade de ouvir música." / "Que tal
  tocar um disco na casa da Princesa Babi?";
- `descricao` (only once one of its two Rome memories is found, so Memórias can show it):
  "BMO estava pensando em Roma." / "Que tal rever as fotos da viagem em Memórias?";
- `livro` (only once the dungeon is open): "BMO ficou pensando na estátua quebrada do Arquivo
  proibido." / "Ela segurava alguma coisa, não segurava?" (`ANOMALY_TEXT.reminderElsewhere`).

The chamber (section 2.1), after "Tudo vira poeira.": the Lich, "Uma fotografia é apenas uma
imagem. / Uma música é apenas som. / Um lugar é apenas matéria organizada. / Nada existe entre
essas coisas.", the signature in full (the sound, fragments over the whole room), then BMO, "...
BMO reconhece essa interferência.", the recall lines of what this save really showed, in a fixed
order, and "Nenhuma dessas coisas estava realmente desaparecendo. / Eram as conexões." (A save
that showed none: "Nada está desaparecendo de verdade. / São as conexões entre as coisas.") At
the end of Phase II: "Conexões inventadas. Retire-as e encontrará a verdade." / "BMO também
pensava assim." / "Então você compreende." / "BMO compreendia menos. BMO encontrou novas
informações. BMO modificou sua hipótese." / "A verdade não se modifica." / "Talvez esse seja o
problema." Phase III, with Luís's own lines: section 2.2.

The ending (section 2.4): BMO's aftermath lines now close its arc (it looked for a complete
explanation, then a centre, then a more important connection; it found none, but many other
things) and end with "BMO gostaria de continuar o projeto. Mesmo sem saber onde ele termina."
The message and the question are unchanged.

### The rules

- **Presentation only.** The real state (memories, recipes, records, Catedex, connections, the
  player's hypotheses) is only read. A gap paints over a line for a moment; a caption is changed
  on screen and restored; the sound is paused and resumed. The only write is
  `narrative.completed['anomalia_<id>']` (an existing field: no schema change, no migration),
  saved **before** it plays, so it never plays twice, even if the game closes in the middle.
  Choices go to `narrative.decisions` (`anomalia_descricao`, `anomalia_padrao`) and change
  nothing.
- **Windows.** Each one only happens inside its chapter window (one chapter of slack at most),
  so an advanced or old save never gets the earlier ones, and never several at once.
- **Spacing.** Two never come within 8 minutes of each other (`SPACING_MS`), except the
  prologue's (it is part of a scene) and the book (Luís chose to read it).
- **Quiet moments only.** Never during a minigame (the scene is paused; the record pauses with
  it), a dialogue, a menu or a hypothesis. On the Cartografia, a waiting hypothesis always comes
  first; the anomaly waits for the next opening.
- **Missable on purpose.** Nothing counts them, nothing rewards them, nothing depends on them:
  chapters, hypotheses, titles and the ending ignore them (a test checks).
- **Not threatening.** No Lich, no silhouettes, no scary sounds, no message to the player, no
  real error screens: BMO jokes ("Talvez BMO precise atualizar seus drivers.").

### The signature (the same at every size)

- Letters turning into `#` in the Lich's flame green (`0x7dff6a`), the way Phase II erases
  names (`corrupt` in `lich/memories.ts`).
- A line blinking off one beat in three, 180 ms each: the beat of a node he dims in Phase III
  (`flickerOn`, now shared by `lich/networkView.ts`).
- A few green and dark fragments (3 early, 18 in the chamber).
- `audio/lich/anomaly.wav` (from `lich_sounds.py`): a soft digital skip, played quietly early
  (volume grows with `intensity`) and in full in the chamber. The record's anomaly has no sound:
  its signature is the silence.
- Reduced motion: no blinking, no drifting, no letter-by-letter erosion: texts swap at once,
  gaps stay steady for their duration, fragments only fade.

### How to add one

Append an `AnomalyDefinition` to `ANOMALIES` (stable `id`, `after`/`before` window, `trigger`,
`kind`, `intensity`, `durationMs`, `spaced`, `recall`), its lines to `ANOMALY_TEXT`, and, for a
new trigger, ask `dueAnomaly` where it happens and call `presentAnomaly` before playing it. Keep
`intensity` growing along the campaign (a test checks).

### Testing it

`?debug=1`, then set the save to the chapter and remove the `anomalia_*` entries from
`narrative.completed` to see one again. The Cartografia ones need no hypothesis waiting
(complete the `hipotese_*` events). With O Significado Perdido solved, the book's first reading
adds BMO's contradiction (brief §11); without it, the book stands alone.
