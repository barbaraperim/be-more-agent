# UNESP: As 40s, Biblioteca and Biblioteca dos Conhecimentos Proibidos

The UNESP campus in the overworld gains three things:

- **As 40s** classroom block, with an original mural signed `@aragaios`;
- the ordinary **Biblioteca da UNESP** (`unesp_library`);
- the foundations of a secret dungeon under it, the **Biblioteca dos Conhecimentos Proibidos**
  (`unesp_library_dungeon`).

The existing campus layout is unchanged: the 40s reuse the middle Setor B block, and the
library uses the building that was already there.

Regenerate everything with `make unesp-library`. The command refuses to overwrite hand edits
made in Tiled; use `--force` to overwrite them anyway. `make map` regenerates the overworld
(the 40s block and the mural tiles).

## As 40s and the mural (overworld)

- **The block:**
  - concrete walls, windows and a covered walkway;
  - a "40s" sign on the roof edge, posters and room-number plates;
  - it reads as a Brazilian public university building, not a castle.
- **The mural (`unesp_lich_mural`):** a horned, hooded skull-sorcerer with a broken horn and
  green eyes. It is an **original design**, not a recreation of an existing character. A
  small `!` appears when Luís is near, and A opens the options:
  - **Observar desenho:** a close-up of the pixel version. If the owner keeps a photo of the
    real artwork at `frontend/public/personal/murals/aragaios-mural.jpg`, SELECT switches
    between the pixel version and the photo. The photo is shown whole and is never uploaded.
  - **Examinar assinatura:** shows "@aragaios".
  - **Sair.**
  - After the close-up, Luís reacts with "Até os guerreiros deixam suas marcas pelo mundo."
    and "Esse desenho me parece familiar...".
- **Optional:** nothing depends on the mural.
- **Future hooks (all off):** glowing eyes, symbol, inscription, puzzle clue and a change
  after the dungeon. They live in `MURAL_EVENTS` in `unesp/content.ts`.

## Biblioteca da UNESP (`unesp_library`)

![Biblioteca da UNESP](images/unesp-library-preview.png)

36×30 tiles. Muted beige, grey, brown and institutional green, fluorescent ceiling lights and
daylight from the windows.

| Area                  | What is there                                                                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| A Reception (south)   | Glass doors (exit to the campus, spawn `entrance`), security gates, lockers, librarian's desk, return counter, rules board, water fountain |
| B Reading room (west) | Study carrels, three study tables, a reading nook with a rug, two catalogue computers, sleeping and reading students                       |
| C Collections         | Shelf rows signed Psicologia, Filosofia, Artes, Computação, Ciências, História and Literatura, plus a returns cart                         |
| D Restricted archive  | Old shelves, boxes, file cabinet, locked storage door, a lectern with the mysterious book, the suspicious shelf                            |
| E Hidden entrance     | Behind the suspicious shelf: the locked passage to the dungeon                                                                             |

### Interactions

| `interactionId`                 | Behaviour                                                                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `library_bookshelf` (variant)   | Ler um livro / Olhar / Sair. Opens the cover and blurb of one of the six fictional books. No real text is reproduced.          |
| `library_computer`              | Consultar catálogo / Pesquisar livro / Sair (fixed, fictional searches)                                                        |
| `library_study_table` (variant) | Uses the seat system: Sentar, then A opens Ler / Descansar / Conversar / Levantar; B stands up                                 |
| `library_reception`             | The librarian: "Silêncio, guerreiro. Aqui até os monstros precisam falar baixo."                                               |
| `library_return_counter`        | A return stamp                                                                                                                 |
| `unesp_secret_shelf`            | "Há algo estranho atrás desta estante..." The shelf opens only when the flag `library.dungeonUnlocked` is set                  |
| `unesp_mysterious_book`         | Dark cover, green symbol, no author: "Este livro não parece constar no catálogo da biblioteca."                                |
| Others                          | rules, notice board, windows, display case, lockers, fountain, archive sign, shelves, boxes and files: short descriptions only |

**The six books:**

- Manual de Sobrevivência ao TCC
- Introdução à Filosofia dos Vampiros
- A Arte de Procrastinar
- Tratado sobre Guerreiros e Princesas
- Como Entender Gatos — Volume I de 97
- A Imortalidade e Outros Pequenos Problemas

All titles and blurbs are fictional and written for the game.

**NPCs** (`NPCs` and `NpcRoutes` layers):

- a librarian;
- a student reading;
- a student asleep on a book;
- a student at a computer;
- a student walking between the shelves.

**Map discovery:** the first visit shows "Novo local descoberto! / Biblioteca da UNESP". The
library is a **sub-place of UNESP** on the world map:

- it has no landmark of its own and is not counted in the "x/6" counter;
- it appears in the UNESP panel with fast travel ("Ir: Biblioteca da UNESP"), arriving at the
  library door.

## Biblioteca dos Conhecimentos Proibidos (`unesp_library_dungeon`)

![Biblioteca dos Conhecimentos Proibidos](images/unesp-library-dungeon-preview.png)

44×40 tiles of dark stone, tall shelves, green flames, glowing inscriptions and cobwebs. It
follows the suggested progression:

```
entrada ─┬─ labirinto (exploração) ─┐
         └─ enigmas (quebra-cabeças) ┴─ arquivo proibido (chaves) ── câmara do Lich ── tesouro (receita perdida)
```

| Room (`roomId`)    | Contents                                                                                  | Gate (runtime)                                         |
| ------------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `entrada`          | Stairs back to the archive, braziers, inscription                                         | —                                                      |
| `labirinto`        | Bookshelf maze, giant book, movable-shelf hook                                            | `gate_labirinto` → arquivo (`key:chave_arquivo`)       |
| `enigmas`          | Four pedestals with symbols, three floor switches, a table with five book slots           | `gate_enigmas` → arquivo (`puzzle:simbolos`)           |
| `arquivo_proibido` | Broken statue, manuscripts, an old cookbook missing a page, inscription                   | `gate_camara` → câmara (`key:chave_camara`)            |
| `camara`           | Empty throne of books, torn banner with the horned skull (the mural's motif), rune circle | `gate_tesouro` → tesouro (`flag:dungeon.bossDefeated`) |
| `tesouro`          | Chest                                                                                     | —                                                      |

### What is implemented (Phase 3: foundations)

- **Rooms:**
  - every room is walkable and lit;
  - a room banner shows on entry;
  - the floating books and dust move only in the room Luís is in.
- **Gates:**
  - bars plus blocked tiles at runtime; the Tiled map itself stays open;
  - a gate opens as soon as its requirement is met in the save (`unesp/model.ts`,
    `requirementMet`).
- **Leaving:** the stairs go back to the archive (spawn `secret_shelf`).
- **Discovery:** the first visit shows "Local secreto descoberto! / Biblioteca dos
  Conhecimentos Proibidos". Until then the dungeon is not on the map. It never has fast
  travel.

### The way to the throne (playable)

Chapter IV ("Os conhecimentos proibidos") leads here. The rules are in `unesp/dungeon.ts`, the
data and every line in `DUNGEON_PATH` / `DUNGEON_PATH_TEXT` (`unesp/content.ts`).

1. **The unlock (library).** Once Luís has seen the mural at the 40s and Chapter IV has
   started, the mysterious book changes: "Examinar" adds that its green glow is the mural's,
   and "Tentar abrir" opens it ("Atrás da estante, o que foi esquecido."). That sets
   `library.dungeonUnlocked` and the narrative event `passagem_secreta` (the chapter's
   objective "Procure o brilho verde na Biblioteca da UNESP."). Before that, the book stays
   shut and the shelf only hints. The dungeon is never found by accident earlier.
2. **Two ways to the Arquivo proibido** (either one is enough):
   - **Labirinto de estantes:** the archive key (`chave_arquivo`) lies at the far end of the
     maze; A picks it up; A at the gate uses it ("Luís usa a chave do arquivo...").
   - **Sala de enigmas:** four pedestals with symbols (a skull, an open book, an eye, a
     candle). The inscription on the north wall is the riddle: "Primeiro, se lê. / Depois, se
     acende. / Então, tudo termina. / Por fim, só resta observar." → book, candle, skull, eye.
     Touching one lights it; a wrong one turns all of them off. The order is the map's
     (`PuzzleObjects`, `order`); the symbol on each pedestal is `DUNGEON_PATH.pedestals`.
     Solving it opens the room's gate and is saved (`dungeon.puzzlesSolved: simbolos`).
3. **The chamber key** (`chave_camara`) is in the Arquivo proibido; it opens the gate to the
   Câmara do Lich, where the throne starts the encounter ([lich.md](lich.md)).
4. **Clues along the way** (foreshadowing): the inscriptions, a giant book with its
   paragraphs erased, an album whose photos have no faces, sheet music without notes.

Saved: keys in `inventory.items` and `dungeon.collected`, gates in `dungeon.doorsOpen`, the
puzzle in `dungeon.puzzlesSolved`. Half a sequence of symbols is never saved: leaving the room
starts it over. The treasure gate still waits for the Lich (`flag:dungeon.bossDefeated`).

**To change it:** the riddle and every line are in `DUNGEON_PATH_TEXT`; which keys appear is
`DUNGEON_PATH.collectibles`; the symbols' order is the `order` of `simbolo_1..4` in Tiled.

### Hooks (still open)

These are object layers in Tiled. They are all disabled, and nothing is mandatory.

- **Puzzles (`PuzzleObjects`):**
  - kinds: `symbol`, `floor_switch`, `book_order` (with `solution`), `movable_shelf`,
    `discipline_match`, `hidden_inscription`, `catalog_clue`;
  - a module registers a handler with `registerPuzzle(kind, handler)`;
  - the scene calls it from the pedestals and the book slots, and records the puzzle in
    `dungeon.puzzlesSolved` when the handler returns `'solved'`.
- **Enemies (`EnemySpawns`):**
  - types: possessed textbooks, ink creature, floating cursed books, paper stack, academic
    ghost and boss;
  - a module registers a spawner with `registerEnemy(type, spawner)`;
  - spawns are created only for the current room and destroyed when Luís leaves it.
- **Collectibles (`Collectibles`):**
  - keys `chave_arquivo` and `chave_camara`;
  - two lost recipe pages (`recipe_page`, in the chest and in the old cookbook) with
    **`recipeId` empty**: no recipe is assigned yet;
  - `collect()` sends pages through the restaurant's existing `recoverPage`, and keys and
    clues to `inventory.items`.
- **Memories:**
  - `UNESP_MEMORY_HOOKS` holds slots (mural, classroom, study table, book, photo, object);
  - every slot is `null`: no memory is invented.

## Testing

- **Open a map directly:** `?map=unesp_library` or `?map=unesp_library_dungeon`.
- **Reach the dungeon in play:** Chapter IV, the mural, then "Tentar abrir" on the mysterious
  book; or set `library.dungeonUnlocked` in the save and use the suspicious shelf.

## Save data

- `library`:
  - `dungeonUnlocked`, `muralSeen`, `signatureSeen`, `mysteriousBookSeen`,
    `secretShelfExamined`;
  - `booksRead[]`, `catalogSearches[]`.
- `dungeon`: `doorsOpen[]`, `puzzlesSolved[]`, `collected[]`, `flags[]`.
- `inventory.items[]`.

Old saves load with empty defaults, and existing UNESP progress is kept.

## Performance (Raspberry Pi)

- static tint and pre-rendered glows (no shaders, no dynamic lights);
- assets loaded on entry and freed on exit;
- no continuous pathfinding: NPCs walk short fixed routes;
- ambient motion is limited to the current room;
- everything works offline and with the keyboard or the BMO buttons.
