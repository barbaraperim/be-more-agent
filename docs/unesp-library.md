# UNESP: As 40s, Biblioteca and Biblioteca dos Conhecimentos Proibidos

The UNESP campus in the overworld gains three things:

- **As 40s** classroom block, with an original mural signed `@aragaios`;
- the ordinary **Biblioteca da UNESP** (`unesp_library`);
- the foundations of a secret dungeon under it, the **Biblioteca dos Conhecimentos Proibidos**
  (`unesp_library_dungeon`).

The existing campus layout is unchanged: the 40s reuse the middle Setor D block, past the
library (coming in through Portaria 1, Luís reaches the library before the mural), and the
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
  - **Observar desenho:** the owner's photo of the real mural
    (`frontend/public/personal/murals/aragaios-mural.jpg`), shown whole in a frame shaped like
    the photo, captioned "O mural de verdade, nas 40s". Without the file, the pixel version
    (`mural.png`) stands in.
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

Chapter VI ("Os conhecimentos proibidos") leads here. The rules are in `unesp/dungeon.ts`, the
data and every line in `DUNGEON_PATH` / `DUNGEON_PATH_TEXT` (`unesp/content.ts`).

1. **The unlock (library), in order** (beta-test feedback: BMO used to mention the 40s out of
   nowhere). Chapter VI opens with BMO's strange reading at the UNESP. Then:
   - **Something strange in the library:** the "Estante estranha" or the mysterious book,
     during Chapter VI, records `biblioteca_estranha` and BMO: "BMO detectou! A leitura estranha
     vem daqui. [...] A bibliotecária talvez saiba."
   - **The librarian** (Chapter VI only): her menu swaps "Perguntar sobre o arquivo" for
     "Perguntar sobre coisas estranhas", with a hint for each step (`libraryHint`): the noises
     and the shelf; then the mural at the 40s, whose eyes glow the same green; then the book;
     then the uncatalogued collections.
   - **The mural**, looked at after the library: records `mural_ligado` and BMO: "É o mesmo
     verde da biblioteca! BMO acha que aquele livro vai abrir agora." Seen before the library,
     it does not count (Luís has to come back to it).
   - **The book:** only then "Examinar" adds that its green glow is the mural's, and "Tentar
     abrir" opens it ("Atrás da estante, o que foi esquecido."). That sets
     `library.dungeonUnlocked` and `passagem_secreta`. Before, the book stays shut and the
     shelf only hints. The dungeon is never found by accident earlier.
2. **Two ways to the Arquivo proibido** (either one is enough):
   - **Labirinto de estantes:** the archive key (`chave_arquivo`) lies at the far end of the
     maze; A picks it up; A at the gate uses it ("Luís usa a chave do arquivo...").
   - **Sala de enigmas:** four pedestals with symbols (a skull, an open book, an eye, a
     candle). The inscription on the north wall is the riddle: "Primeiro, se lê. / Depois, se
     acende. / Então, tudo termina. / Por fim, só resta observar." → book, candle, skull, eye.
     Touching one lights it; a wrong one turns all of them off. The order is the map's
     (`PuzzleObjects`, `order`); the symbol on each pedestal is `DUNGEON_PATH.pedestals`.
     Solving it opens the room's gate and is saved (`dungeon.puzzlesSolved: simbolos`).
3. **The escape room** (`unesp/escape.ts`, beta-test feedback: more puzzles like the lights).
   The chamber key (`chave_camara`) is no longer on the floor; it is earned:
   - **Three marked books**, one per room, lying on the floor with a faint glint: the blue one
     in the labirinto (tile 16,12), the green one in a nook of the sala de enigmas (42,13), the
     red one in a nook of the arquivo proibido (9,28). Each opens on a page with a numeral on
     its spine and a symbol drawn by hand: green **I** eye, red **II** hourglass, blue **III**
     moon. BMO, after the first: "BMO anotou: um número e um símbolo."
   - **The table with slots** (`dungeon_book_slots`, sala de enigmas): "Três encaixes [...]
     marcados I, II e III." With the three books, Luís places one per slot; the numerals'
     order (green, red, blue) opens a hidden drawer with the **bronze key**. A wrong order
     gives the books back. Solved: `dungeon.puzzlesSolved: estante_livros`, the books stay
     drawn in their slots.
   - **The iron safe** (arquivo proibido, tile 33,30, where the chamber key used to lie; the
     tile is made solid and no path is cut): its bronze padlock takes the bronze key
     (`dungeon.flags: cofre_destrancado`); inside the lid, the riddle: "Primeiro, o que mede o
     tempo. / Depois, o que só aparece à noite. / Por fim, o que tudo vê." Three rings (Lua,
     Olho, Ampulheta, Caveira, Vela, Livro) set to hourglass, moon, eye open it and give the
     chamber key (`puzzlesSolved: cofre`). A wrong code resets the rings.
   - The books can be reread at the table and at the safe ("Reler os livros marcados"), so
     nothing has to be written down.
     The chamber key opens the gate to the Câmara do Lich, where the throne starts the
     encounter ([lich.md](lich.md)).
4. **Clues along the way** (foreshadowing): the inscriptions, a giant book with its
   paragraphs erased, an album whose photos have no faces, sheet music without notes.

Saved: keys and the marked books in `inventory.items` (keys also in `dungeon.collected`), gates in `dungeon.doorsOpen`, the
puzzle in `dungeon.puzzlesSolved`. Half a sequence of symbols is never saved: leaving the room
starts it over. The treasure gate opens once the Lich is beaten (`flag:dungeon.bossDefeated`,
which `requirementMet` also takes from `dungeon.bossesDefeated`).

**To change it:** the riddle and every line are in `DUNGEON_PATH_TEXT`; which keys appear is
`DUNGEON_PATH.collectibles`; the symbols' order is the `order` of `simbolo_1..4` in Tiled.

### The dungeon's secrets (optional, `unesp/secrets.ts`)

Off the way to the throne, three puzzles and the treasure chest each hide one of the chef's
lost recipe pages. None is needed for the Lich. Which page each one gives is in
`RECIPE_PAGE_PLACEMENTS` (`cooking/pages.ts`, field `puzzle`). The page then goes to the chef
like any other ("Entregar uma página").

| Secret                    | Where                             | How                                                                                                                                                                                                                                                                | Page           |
| ------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| A estante que range       | labirinto (`estante_movel`)       | "Puxar um livro": four books; the one with no name on its spine is a lever and the shelf's back slides open. The others only describe themselves.                                                                                                                  | Arroz Chaufa   |
| A inscrição oculta        | arquivo proibido (inscription)    | "Olhar mais de perto": BMO lights the stone, and under the sentence: "Na estante que range, o livro que perdeu o nome guarda o que foi esquecido."                                                                                                                 | — (the hint)   |
| As placas da lua          | sala de enigmas (`interruptores`) | Three bronze plates in the floor with a moon each (cheia, minguante, crescente from west to east). Stepping on them in the moon's order (crescente, cheia, minguante) opens a stone. A wrong plate pops all of them up; BMO's hint after the first: "Como no céu." | Causa Limeña   |
| A estante das disciplinas | arquivo proibido (`disciplinas`)  | Three shelves (Psicologia, Filosofia, Artes) and three fallen books: Assim Falou Zaratustra, A História da Arte, A Interpretação dos Sonhos. All right: the shelf's back comes loose. A wrong one: the books fall back.                                            | Ají de Gallina |
| O baú                     | tesouro (after the Lich)          | No puzzle: the skull padlock lies broken on the floor.                                                                                                                                                                                                             | Anticuchos     |

Saved in `dungeon.puzzlesSolved` (`passagem_do_labirinto`, `inscricao_oculta`, `interruptores`,
`disciplinas`, `bau_do_tesouro`). Plates stepped on so far are not saved: leaving the room starts
over. If the game closed between solving and the page, the page is still there on the next
visit. The moons are drawn as seen from Brazil (crescente lit on the left), engraved dark on
the plate and green when it is down.

**The book of stone** (statue, arquivo proibido): the headless scholar also holds an open
stone book ("Ler o livro de pedra"). Its page reduces music, images, memories and encounters to
their parts; the first reading in Chapter VI is the last of the Anomalias Cartográficas before
the chamber ([lich.md](lich.md) §7): BMO recognizes the method as its own early one, and the
pedestal's "O significado de uma coisa também depende daquilo com que ela se relaciona." loses
its relational words for a moment. Later readings show the page quietly.

**To change it:** every line is in `SECRETS_TEXT`, the books in `SHELF_BOOKS` and
`FALLEN_BOOKS`, the plates' positions and orders in `interior_dungeon.py` (`SWITCHES`,
`SWITCH_ORDER`; then run `build_unesp_library.py`).

### The leaf sword (optional, `unesp/leafSword.ts`)

A little sword made of leaves lies in a nook of the labirinto (tile 4,16, under the west
bookshelves, off the path, no key needed), with a faint green glint. Picking it up asks
"Equipar a espadinha de folha?" (Equipar / Guardar por enquanto). Once found, BMO's menu in
the dungeon gets an "Espadinha" entry that equips or stores it, and BMO → **Itens** lists it
with its card. Equipped, Luís carries it in the dungeon, and in the Lich's fight the sword
swing is green (`LichInput.leafSword`). It changes only the look, never the fight's numbers.

**After the Lich** (`markLichDefeated`), the sword goes back in the bag. From then on, BMO →
Itens → Espadinha de folha offers **Equipar / Guardar** on any map, and Luís carries it in his
hand everywhere (`ExplorationScene.carriesLeafSword`; the dungeon always allows it, the theatre
never: Louis has no sword). Before the Lich, outside the dungeon, Itens only shows the card
("Por enquanto, a espadinha é para a masmorra.").

Saved as `inventory.items` (`espadinha_folha`) and `player.equipped.weapon`. Pixel art: a
7 × 14 grid in `LEAF_SWORD_PIXELS`, drawn into a texture at run time (its Itens icon, frame 16
of `sprites/theatre/icons.png`, is drawn from the same grid).

The books and the keys (`livro_verde`, `livro_vermelho`, `livro_azul`, `chave_bronze`,
`chave_arquivo`, `chave_camara`) are listed in BMO → Itens too (`theatre/items.ts`, icons
10–15), each with a short card. They stay there once used, as keepsakes. The BMO icon is `sword`
in `overworld/bmoMenuData.ts`; scenes add BMO menu entries with `extraBmoItems` /
`bmoItemChosen`.

### Hooks (still open)

These are object layers in Tiled. Nothing in them is mandatory.

- **Puzzles (`PuzzleObjects`):**
  - kinds: `symbol`, `floor_switch`, `book_order` (with `solution`), `movable_shelf`,
    `discipline_match`, `hidden_inscription`, `catalog_clue`;
  - in use: the symbols (the way to the throne), and the floor switches, the movable shelf,
    the disciplines and the hidden inscription (the secrets, above);
  - not used: `ordem_dos_livros` and `pista_do_catalogo` (the escape room's table and the
    riddle took their places);
  - a module can still register a handler with `registerPuzzle(kind, handler)`.
- **Enemies (`EnemySpawns`):**
  - types: possessed textbooks, ink creature, floating cursed books, paper stack, academic
    ghost and boss;
  - a module registers a spawner with `registerEnemy(type, spawner)`;
  - spawns are created only for the current room and destroyed when Luís leaves it.
- **Collectibles (`Collectibles`):**
  - keys `chave_arquivo` and `chave_camara`;
  - two lost recipe pages (`recipe_page`, in the chest and in the old cookbook) with
    **`recipeId` empty**: unused, the secrets hand out the dungeon's pages instead;
  - `collect()` sends pages through the restaurant's existing `recoverPage`, and keys and
    clues to `inventory.items`.
- **Memories:**
  - `UNESP_MEMORY_HOOKS` holds slots (mural, classroom, study table, book, photo, object);
  - every slot is `null`: no memory is invented.

## Testing

- **Open a map directly:** `?map=unesp_library` or `?map=unesp_library_dungeon`.
- **Reach the dungeon in play:** Chapter VI, the strange shelf (or the book), the mural, then "Tentar abrir" on the mysterious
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
