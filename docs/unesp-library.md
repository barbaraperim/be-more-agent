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
  - **Registrar na Cartografia** (Chapter VI, only after the Enchiridion's sheet was found):
    see "O desenho que antecedeu a descoberta" below. Looking at the mural earlier unlocks
    nothing.
- **Optional outside Chapter VI:** before the Enchiridion's sheet, nothing depends on the
  mural, and the mural itself never changes.
- **Future hooks (all off):** glowing eyes, symbol, inscription, puzzle clue and a change
  after the dungeon. They live in `MURAL_EVENTS` in `unesp/content.ts`.

## Biblioteca da UNESP (`unesp_library`)

![Biblioteca da UNESP](images/unesp-library-preview.png)

36×30 tiles. Muted beige, grey, brown and institutional green, fluorescent ceiling lights and
daylight from the windows.

| Area                  | What is there                                                                                                                                  |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| A Reception (south)   | Glass doors (exit to the campus, spawn `entrance`), security gates, lockers, librarian's desk, return counter, rules board, water fountain     |
| B Reading room (west) | Study carrels, three study tables, a reading nook with a rug, two catalogue computers, sleeping and reading students                           |
| C Collections         | Shelf rows signed Psicologia, Filosofia, Artes, Computação, Ciências, História and Literatura, plus a returns cart                             |
| D Restricted archive  | Old shelves, boxes, file cabinet, storage door (scenery: no lock, nothing behind it), a lectern with the mysterious book, the suspicious shelf |
| E Hidden entrance     | Behind the suspicious shelf: the locked passage to the dungeon                                                                                 |

### Interactions

| `interactionId`                 | Behaviour                                                                                                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `library_bookshelf` (variant)   | Ler um livro / Olhar / Sair. Opens the cover and blurb of one of the seven fictional books. No real text is reproduced.                                 |
| `library_computer`              | Consultar catálogo / Pesquisar livro / Sair (fixed, fictional searches)                                                                                 |
| `library_study_table` (variant) | Uses the seat system: Sentar, then A opens Ler / Descansar / Conversar / Levantar; B stands up                                                          |
| `library_reception`             | The librarian: "Silêncio, guerreiro. Aqui até os monstros precisam falar baixo." Her menu also has Mostrar um disco ([discoveries.md](discoveries.md)). |
| `library_return_counter`        | A return stamp                                                                                                                                          |
| `unesp_secret_shelf`            | "Há algo estranho atrás desta estante..." The shelf opens only when the flag `library.dungeonUnlocked` is set                                           |
| `unesp_mysterious_book`         | Dark cover, green symbol, no author: "Este livro não parece constar no catálogo da biblioteca."                                                         |
| Others                          | rules, notice board, windows, display case, lockers, fountain, archive sign, shelves, boxes and files: short descriptions only                          |

**The seven books:**

- Manual de Sobrevivência ao TCC
- Introdução à Filosofia dos Vampiros
- A Interpretação dos Sonhos, de Sigmund Freud (Psicologia: the psychoanalysis shelf)
- Tratado sobre Guerreiros e Princesas
- Como Entender Gatos — Volume I de 97
- A Imortalidade e Outros Pequenos Problemas
- Goethe na Itália: um guia ilustrado (Artes; Goethe's statue in the Villa Borghese remembers it, [discoveries.md](discoveries.md))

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
entrada ─┬─ labirinto (exploração) ─┐                             ┌─ galeria dos significados (interpretação, opcional)
         └─ enigmas (quebra-cabeças) ┴─ arquivo proibido (chaves) ─┴─ câmara do Lich ── tesouro (receita perdida)
```

| Room (`roomId`)    | Contents                                                                                  | Gate (runtime)                                               |
| ------------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `entrada`          | Stairs back to the archive, braziers, inscription                                         | —                                                            |
| `labirinto`        | Bookshelf maze, giant book, movable-shelf hook                                            | `gate_labirinto` → arquivo (`key:chave_arquivo`)             |
| `enigmas`          | Four pedestals with symbols, three floor switches, a table with five book slots           | `gate_enigmas` → arquivo (`puzzle:simbolos`)                 |
| `arquivo_proibido` | Broken statue, manuscripts, an old cookbook missing a page, inscription                   | `gate_camara` → câmara (`key:chave_camara`)                  |
| `camara`           | Empty throne of books, torn banner with the horned skull (the mural's motif), rune circle | `gate_tesouro` → tesouro (`flag:dungeon.bossDefeated`)       |
| `tesouro`          | Chest                                                                                     | —                                                            |
| `significado`      | O Significado Perdido: a pedestal with a book, two shelves, three plinths, loose records  | `gate_significado` → crossing (`puzzle:significado_perdido`) |

After the Lich, the entrance inscription, the statue and the banner keep their text and add a
line from BMO, once each ([discoveries.md](discoveries.md)).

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

Chapter VI ("Os conhecimentos proibidos") leads here. The library's rules are in
`unesp/dungeon.ts` and `unesp/enchiridion.ts`; the data and every line are in `DUNGEON_PATH`,
`ENCHIRIDION` and `ENCHIRIDION_TEXT` (`unesp/content.ts`).

1. **O desenho que antecedeu a descoberta (the unlock).** The book is opened by a
   cartographic discovery, not by a key. Every step is an event in `narrative.completed`, so
   it is saved as it happens and never replays after a reload.
   - **Something strange in the library:** the "Estante estranha" or the mysterious book,
     during Chapter VI, records `biblioteca_estranha`. BMO says: "BMO detectou! A leitura
     estranha vem daqui. / Alguma coisa nesta biblioteca não aparece em índice nenhum."
   - **The Enchiridion** (the mysterious book; its cover keeps the six stones, but the green
     one is dark). "Examinar" shows the cover beside a loose sheet pinned inside the back
     cover (`tome_sheet_erased.png`): the mural's creature, with its face erased. Under it is
     the inscription "Aquilo que foi apagado destas páginas ainda pode existir fora delas."
     BMO says: "Guerreiro, alguém apagou uma parte do livro. / Mas apagar o desenho de uma
     coisa é diferente de apagar a coisa, não é?" The sheet becomes a Cartografia record
     (`enchiridion_ilustracao`). "Tentar abrir" only says that the pages do not come apart.
   - **The librarian** (a hint; skipping her also works) offers "Mostrar a ilustração
     incompleta": "Curioso... Esses traços me lembram um desenho que fizeram perto das 40s. /
     Talvez você conheça o artista." This records `enchiridion_ilustracao_mostrada`. Her
     "Perguntar sobre coisas estranhas" has a hint for each step (`librarianHint`).
   - **The mural** (overworld), once the sheet was found: after the photo, Luís says "Mas esse
     desenho é meu." and BMO answers "Seu?! / Como você desenhou uma coisa que BMO só
     descobriu hoje?". Luís: "É uma longa história." BMO: "BMO gosta de histórias longas."
     Then comes "Registrar na Cartografia": BMO takes a photo (a shutter sound and a white
     flash, no flash with reduced motion). This records `mural_registrado` and the record
     `mural_aragaios`. BMO: "Dois registros em lugares diferentes. A mesma criatura. / Talvez o
     que esteja faltando no livro esteja aqui." The mural is not changed.
   - **Back at the book**, "Investigar a relação" opens the Cartografia in pick mode
     (`ExplorationScene.drawRelation`, the same picker as the hypotheses). The two records
     glow and Luís connects them. Leaving keeps everything for later. There is no quiz.
   - **The restoration** (`TomeView.restore`): a line joins the records, then the sheet's
     drawing fills in from the top, the green stone lights, the six glow, the cover opens, and
     the first page reads "Nem todo conhecimento está contido em livros." BMO: "O desenho não
     estava perdido. Só estava em outro lugar. / BMO precisou olhar para fora do livro para
     compreender o que estava dentro dele." Then come the old rumble and shake (the shake is
     skipped with reduced motion). `desenho_antecedeu`, `library.dungeonUnlocked` and
     `passagem_secreta` are saved together.
   - **In the Cartografia:**
     - the relation "Uma representação" between the two records;
     - the node **O desenho que antecedeu a descoberta**: "Uma imagem incompleta em um livro
       antigo encontrou sua outra parte em um desenho nas 40s. Talvez alguns conhecimentos
       existam em mais de um lugar."
   - **Revisiting:** "Examinar" shows the whole drawing and the lit stones, and nothing
     replays.
   - **Older saves:**
     - A save that already opened the passage is done, and nothing is offered again.
     - A save half-way under the old rule (`mural_ligado`) follows the new steps.
     - A save with the relation but not the passage (an interrupted write) finishes on the
       next relation.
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
   - The books can be reread at the table and at the safe ("Reler os livros marcados"; at the
     safe, once they are in their slots, "Lembrar dos livros marcados"), so nothing has to be
     written down.
     The chamber key opens the gate to the Câmara do Lich, where the throne starts the
     encounter ([lich.md](lich.md)).
4. **Clues along the way** (foreshadowing): the inscriptions, a giant book with its
   paragraphs erased, an album whose photos have no faces, sheet music without notes.

Saved: keys and the marked books in `inventory.items` while carried (keys also in
`dungeon.collected`), gates in `dungeon.doorsOpen`, the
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

### O Significado Perdido (optional, `unesp/meaning.ts`)

A riddle of **interpretation**, unlike the dungeon's other puzzles (symbols, order, keys): Luís
does not find a sequence, he reads short texts and picks the reading they support best. It is
**optional** and lives in the **Galeria dos significados** (`significado`), a narrow gallery
(4 × 12 tiles) carved into the rock between the labirinto and the sala de enigmas. It is entered
from the **arquivo proibido** (a doorway in its north wall, on the carpet's axis), so the player
reaches it after the symbols (or the maze) and before the câmara do Lich: first identifying,
then ordering, then relating, then the Lich. Nothing of the way to the throne changed.

**The room** (south to north): two plinths and a pile of loose papers, two shelves of thin books,
a rune circle on the floor, the pedestal with the open book (left of the passage), a green
brazier, and the **sealed passage**: a stone slab in the gallery's north wall, with the same
three runes, opening onto the crossing near the entrance. Seen from the crossing first, it is a
teaser ("Do outro lado, uma luz verde fraca."); once open, it is a way back to the stairs.

**The pedestal** is the hub. The first time: the inscription "Conhecer as palavras não é o
mesmo que compreender aquilo que elas significam." and BMO ("Talvez seja uma fechadura
intelectual. Guerreiro, prepare seu cérebro."). Its menu: Ler a inscrição, Propor uma
interpretação, Reler os relatos, Pedir uma dica ao BMO (after two wrong tries), Sair. Solved:
Ler a última página, Reler os relatos, Sair.

| Stage                  | Texts (where)                                                     | Question                                                  | Best reading |
| ---------------------- | ----------------------------------------------------------------- | --------------------------------------------------------- | ------------ |
| 1. Casa                | O viajante, A cidade destruída, O último habitante (left shelf)   | What do the three stories say about the word "casa"?      | C            |
| 2. A promessa          | A despedida, A ameaça, O ritual (right shelf)                     | Same words, different effects: why?                       | B            |
| 3. O objeto impossível | A key, a photograph, a record (plinths) and three records (floor) | BMO: the objects did not change physically. What changed? | D            |

- **Interpreting** ("Propor uma interpretação"): a full screen with the question and the four
  readings, word-wrapped for the 5" screen. Up/down, A picks, B goes back. The cursor is a `>`
  and a colour (never colour alone).
- **Stage 3, linking**: touching a plinth or the papers opens a screen in the Cartografia's
  style: three objects (diamonds) and three records (triangles) as nodes, the focused one's text
  below (the object's physical description, or the record). A picks a node, A on one across
  links them: the right record draws a line; another one gets BMO's reason from the record
  ("Esse registro fala de uma porta. BMO não encontrou fechadura nenhuma nesse objeto."). When
  the three are linked, BMO asks the question and the interpretation screen opens.
  The first time the screen opens, if Luís restored the Enchiridion's drawing, BMO adds once:
  "Isso lembra aquele desenho nas 40s. BMO não conseguiu compreender o livro olhando só para
  ele." (`drawingEchoDue`, event `desenho_lembrado`). Answers and rewards are unchanged.
- **Wrong readings** never hurt: no damage, nothing lost, no reset, no wait. BMO says what in the
  texts the reading does not explain (each wrong reading has its own lines), and the player can
  reread anything. After two wrong tries in a stage, BMO offers a hint ("Talvez seja interessante
  comparar o que permaneceu igual com aquilo que mudou." plus one line for the stage). The hint
  never gives the answer. Unlike the Cartografia's own connections, here one reading is the best
  supported by the texts.
- **Each stage solved**: BMO's reaction, a rune lights (on the floor and on the seal, with a few
  rising specks), a short sound, a line of ink appears on the book's last page.
- **The resolution**: BMO's lines ("Talvez seja necessário investigar aquilo que existe entre as
  coisas."), the three runes join with lines of light into a small triangle (the Cartografia's
  language), the seal slides away, and BMO points at the book.
- **The last page** ("Ler a última página"): the old librarian's record ("Cuidado com quem afirma
  compreender o mundo depois de separá-lo em pedaços.") and BMO ("BMO está começando a suspeitar
  que isso não é suficiente."). The Lich is not named.

**Rewards** (once each, all from the save, so a reload never repeats them):

- the passage (`gate_significado`, recorded in `dungeon.doorsOpen`);
- the title **Intérprete dos Conhecimentos Proibidos** ("Descobriu que compreender uma coisa exige
  mais do que saber descrevê-la."), from `titles/rules.ts`;
- the item **Registro do antigo bibliotecário** in BMO → Itens (icon 17): its card, then the full
  text again;
- in the Projeto Cartografia: the node "O livro sem a última página" (linked to the Biblioteca
  da UNESP, "Uma descoberta") and **Hipótese V: Onde fica o significado** ("Talvez o significado
  não esteja escondido dentro das coisas. Talvez apareça quando elas se encontram."), where Luís
  draws one connection of his choice between records already found, with no right answer
  ([cartography.md](cartography.md), "Hipóteses Cartográficas").
- No XP, attributes or numbers.

**In the Lich's fight** (Phase II, only if the riddle was solved): after the Lich reduces
everything to its parts and BMO recognizes the interference ([lich.md](lich.md) §7), BMO: "BMO já
investigou essa hipótese. Ela não explica todos os registros. Guerreiro, você lembra do livro?"
Nothing is saved and nothing changes in the fight.

**With the book of stone:** reading it after solving the riddle, BMO notices the contradiction:
"O livro afirma que basta conhecer as partes. / Mas as partes não foram suficientes para resolver
aquele enigma. / BMO encontrou uma contradição."

**Saved** (existing fields, no migration): `dungeon.puzzlesSolved` gets `significado_casa`,
`significado_promessa`, `significado_objetos` and `significado_perdido` (the whole riddle, the
door's requirement); `dungeon.flags` gets `significado_visto` (BMO's first look),
`significado_ligacoes` (stage 3's links) and `significado_ultima_pagina`; `inventory.items` gets
`registro_bibliotecario`; `narrative.completed` gets `significado_perdido` (the node and
Hipótese V). Wrong tries and links not yet complete are per visit. Leaving the room keeps
every solved stage; reloading redraws the runes, the book and the open passage; the texts stay
readable after the end. Older saves simply start at stage 1.

**Accessibility and performance:** buttons only (D-pad, A, B; START keeps pausing from the
map), no typing, no dragging, no timer. With reduced motion there are no specks or fades: the
runes, the lines and the open passage just appear. All drawn at run time with Graphics and the
existing glow texture; nothing new to load except one icon frame.

**To change it:** every text, the stages, readings, answers, hints and the objects are in
`unesp/meaning.ts` (`MEANING_STAGES`, `MEANING_OBJECTS`, `MEANING_RECORDS`, `MEANING_TEXT`); the
screens and the room's art in `unesp/meaningView.ts`; the gallery's layout in
`interior_dungeon.py` (`ROOMS`, `CORRIDORS`, `GATES`, `MEANING_*`; then run
`build_unesp_library.py`). To make it required before the Lich, give `gate_camara` a second
requirement in the scene (the map's `requires` takes one).

**Testing by hand:** `?debug=1&map=unesp_library_dungeon` (with a throwaway save:
`BMO_BACKEND_URL=http://127.0.0.1:9 npm run dev`), walk north from the arquivo through the doorway in its north wall,
or in the console `__bmoScene.hero.body.reset(344, 220)` to stand by the pedestal. To start over,
remove the `significado_*` entries from `dungeon.puzzlesSolved` and `dungeon.flags`.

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
10–15), each with a short card, but only while Luís carries them: each one leaves the
inventory once used. The books stay in their slots (`placeBooks`), the bronze key in the
padlock (`unlockSafe`), and a key in its gate once the gate is recorded in `dungeon.doorsOpen`
(`dropUsedKeys`). What happened is read from `puzzlesSolved`, `flags` and `doorsOpen`, never
from the items. Saves from before this lose the used ones on entering the dungeon. The BMO icon is `sword`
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
- **Reach the dungeon in play:** Chapter VI; "Examinar" on the mysterious book; the librarian
  (optional); "Registrar na Cartografia" at the mural; then "Investigar a relação" on the book.
  Or set `library.dungeonUnlocked` in the save and use the suspicious shelf.

## Save data

- `library`:
  - `dungeonUnlocked`, `muralSeen`, `signatureSeen`, `mysteriousBookSeen`,
    `secretShelfExamined`;
  - `booksRead[]`, `catalogSearches[]`.
- `dungeon`: `doorsOpen[]`, `puzzlesSolved[]`, `collected[]`, `flags[]` (O Significado Perdido
  uses only these, see its section).
- `inventory.items[]`.

Old saves load with empty defaults, and existing UNESP progress is kept.

## Performance (Raspberry Pi)

- static tint and pre-rendered glows (no shaders, no dynamic lights);
- assets loaded on entry and freed on exit;
- no continuous pathfinding: NPCs walk short fixed routes;
- ambient motion is limited to the current room;
- everything works offline and with the keyboard or the BMO buttons.
