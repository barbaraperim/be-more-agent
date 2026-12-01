# The Lich: Câmara do Vazio

The final encounter of Be More Affection: the Lich, the memory corruption, the transformation
of the Projeto Cartografia into the Rede de Afetos, and the ending. The story is in
[narrative-bible.md](narrative-bible.md) and [narrative-ending.md](narrative-ending.md).

**Status:** Milestone 1 (combat vertical slice) is implemented. Phases II–V, the aftermath and
the final message are not.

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
3. Milestone 2: memory corruption with one challenge, then the others.
4. Milestone 3: the cartography transformation and the network gameplay.
5. Milestone 4: Babi and the final strike.
6. Milestone 5: aftermath, Rede de Afetos unlock, final message, post-game, replay.

## 2. What is implemented (Milestone 1)

Code in `frontend/src/features/games/lich/` and `scenes/LichBossScene.ts`:

| File               | What                                                                                    |
| ------------------ | --------------------------------------------------------------------------------------- |
| `content.ts`       | Every line, the arena, the tuning (normal and BMO's help), the attacks and their order  |
| `combat.ts`        | The fight, pure (no Phaser): Luís, the Lich, projectiles, books, marks, the wave, Caia  |
| `encounter.ts`     | Phases, checkpoints, BMO's help, saved in `dungeon`                                     |
| `views.ts`         | Drawing: the room, the Lich (the mural's design), hazards, hearts, his health bar       |
| `lich.test.ts`     | Hits, deflections, invulnerability, defeat, the 50% end, the attack cycle, pools, saves |
| `LichBossScene.ts` | Orchestration: intro, fight loop, defeat, help, pause, sounds                           |

**Flow:** the throne ("Tocar no trono") → the scene opens over the dungeon → the intro (the
Lich, BMO) → Phase I. At half of his health: "Você ainda não compreendeu… Observe.", the
checkpoint `memory_corruption` is saved, and (until Milestone 2) BMO says the signal was lost
and the player is back in the dungeon.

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
`lich_cp_memory_corruption`, and `lich_assist` while help is on. Nothing else (no projectiles,
timers or the Lich's health within a phase). Leaving or closing the game resumes at the last
safe point.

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

## 4. Testing

- Play it: Chapter IV, the mural, the mysterious book ("Tentar abrir"), the shelf, then the
  dungeon to the throne ("Tocar no trono").
- Or open the dungeon directly: `?debug=1&map=unesp_library_dungeon`, then in the console
  `__bmoScene.run(() => __bmoScene.lichEncounter())`.
- Use a throwaway save: `BMO_BACKEND_URL=http://127.0.0.1:9 npm run dev`.
- To start over, remove the `lich_*` entries from `dungeon.flags`.

## 5. Next milestones (from the brief)

- **2. Memory corruption:** the challenge framework (`MemoryRestorationChallenge`), chosen from
  what the player actually found, with fallbacks from the main story; one challenge first,
  reusing `SelectIngredients`, the rhythm scene, the Catedex and the memory viewer.
- **3. Network transformation:** the cartography view animating into the Rede de Afetos from
  the saved nodes and connections (milestone `rede_de_afetos`), then glowing nodes in the arena.
- **4. Babi and the final strike:** her investigation behind the barrier, her return, the last
  sword strike.
- **5. Ending and post-game:** the library aftermath, the permanent Rede de Afetos, the final
  message (section 6), replay.

## 6. Open questions for the owner

Answered on 2026-12-01: the final question, the message (a draft, the owner will revise it) and
the decision on a voice recording (none) are recorded in
[narrative-ending.md](narrative-ending.md).
