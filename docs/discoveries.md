# Descobertas cruzadas

Small links between systems that already exist: something found in one place changes a line,
opens an option or is remembered in another. No XP, no attributes, no score, nothing the main
story waits for. The reward is often just "wait, the game noticed that?".

Status (December 2026): milestones 1–6 implemented (59 definitions on 19 spots, three Catedex
entries, four Cartografia records, one contextual hypothesis, three hints). The lines written
by the game, not by the owner, are listed under "For the owner to review" below.

| What                      | Where                                                   |
| ------------------------- | ------------------------------------------------------- |
| Conditions (read-only)    | `frontend/src/features/games/discoveries/conditions.ts` |
| The layer (pick, repeat)  | `discoveries/model.ts`                                  |
| Every definition, by spot | `discoveries/content.ts`                                |
| The theatre's end-of-show | `discoveries/theatre.ts`                                |
| Tests                     | `discoveries/discoveries.test.ts`                       |

## Three kinds

- **contextual** (`kind: 'contextual'`): a short reaction to an outfit, a title, something that
  happened. Most additions should be this.
- **crossed** (`'crossed'`): a new option one system opens in another.
- **chain** (`'chain'`): a step of a longer sequence across three or more systems. Rare, kept
  for special moments.

## The layer

A **spot** is a slot in a scene where something extra may be said or offered ("Lestat's first
line at the Impostor table"). The scene asks `pickAt(DISCOVERIES, save, spot, ctx, memory,
now)` and gets the highest-priority definition open there, or null.

A definition (`DiscoveryDefinition`) has a stable `id`, its spot (`at`), its `kind`, the
conditions (`when`, all must hold), a `priority`, a repeat policy, an optional menu `label` and
its `lines` (`who` is a speaker key the scene turns into a name).

### Conditions

They only **read** the state each system owns. Nothing is copied: the inventory stays the
source of truth for items, the Catedex for cats, the titles for titles.

| Condition                      | Reads                                                    |
| ------------------------------ | -------------------------------------------------------- |
| `{ item }`                     | `inventory.items`                                        |
| `{ title }` / `{ wearing }`    | `achievements` / `wornTitle` (titles/titles.ts)          |
| `{ outfit }` / `{ trait }`     | the scene's outfit (`ctx.outfit`), else `player.outfit`  |
| `{ event }`                    | `narrative.completed` (also the discoveries' own events) |
| `{ eventBeforeVisit }`         | the same, recorded before this visit began (a revisit)   |
| `{ memory }`                   | `memories`                                               |
| `{ recipeLearned }` / `Cooked` | `restaurant.recipes`                                     |
| `{ record }`                   | `rhythm.records.collected`                               |
| `{ cat, knows? }`              | `catedex.cats`                                           |
| `{ quest, status }`            | `quests`                                                 |
| `{ visited }`                  | `exploration.locations`                                  |
| `{ companion }`                | `companions.active`                                      |
| `{ theatreEnding }`            | `theatre.endings` (`'any'`: the show was seen)           |
| `{ theatreLast }`              | `theatre.lastEnding` (the last show)                     |
| `{ theatreShows }`             | `theatre.completions` (at least that many)               |
| `{ bookRead }`                 | `library.booksRead`                                      |
| `{ bossDefeated }`             | `dungeon.bossesDefeated` (e.g. `lich`)                   |
| `{ npc }`                      | `ctx.npc`: who Luís is talking to (a role, an id)        |
| `{ showing }`                  | `ctx.record`: the record being shown                     |
| `{ near }`                     | `ctx.near`: where the cat Luís is with rests             |
| `{ scene }`                    | `ctx.scene`                                              |
| `{ not }` / `{ any }`          | combinations                                             |

### Repeat policy and saving

| Policy           | Means                                    | Remembered in                                 |
| ---------------- | ---------------------------------------- | --------------------------------------------- |
| `once`           | at most once per save                    | `narrative.completed`                         |
| `visit`          | once per visit of the place              | `ReactionMemory` (session only)               |
| `{ cooldownMs }` | again after that long                    | `ReactionMemory` (session only)               |
| `always`         | every time (an option picked on purpose) | nothing (its event, if the scene records one) |

- The event of a definition is `descoberta_<id>` in `narrative.completed`. No new save
  section, no migration: an older save simply has none.
- A scene records it (`completeDiscovery`) **only after it really finished**. Picking one and
  leaving half-way records nothing, so it comes back.
- `ReactionMemory.leave()` is called whenever a scene starts (a new visit), which is also when
  `visitStartedAt` is taken for `eventBeforeVisit`.
- A definition with `catedex: { cat, knowledge }` unlocks that Catedex entry when it finishes
  (`finishDiscovery`), with the usual Catedex notification. The entry is a `scripted` one in
  `cats/definitions.ts`, written as something that happened in the game; the cat must already
  be registered (a discovery never registers a cat).
- Mission dialogue always comes first: scenes only ask spots where nothing essential is said
  (after Lestat's own invitation lines, instead of his random line at the table...).

### Rules the tests keep

- Ids are unique, valid as save keys, on a known spot, with lines.
- No definition depends on itself through other definitions' events (no cycles).
- No chapter of the main story reads a `descoberta_` event: the campaign never waits for one.
- The Carta's question changes no ending (same choices, same ending, with or without it).
- The pixel font draws every line.
- Every `descoberta_` event something waits for (a definition, a Babi hook, a Cartografia
  record or hypothesis) is one that really gets recorded (a `once` definition, the theatre's
  end of show, a meal served).
- Every spot is asked by a scene; every speaker key is one its spot has a name for.
- Frequency: `always` only where Luís picks the option himself; cooldowns of 30 minutes or more;
  hints and Catedex entries once.
- A save with every discovery, a Catedex entry and one of Luís's lines to a new record goes
  through a reload unchanged.

### In the scenes

`ExplorationScene.discoveryAt(spot, { names, npc, record, vars })` plays the best definition at a spot and
remembers it (a `once` one in the save, any one in the scene's `reactions` memory). Each scene
keeps its memory while the game runs and clears its "this visit" part when a visit starts.
`discoveryOption(spot, ctx)` only says which definition is open, for scenes that add it as a
menu option (its `label`) and play it when picked.
Speaker keys: `bmo`, `luis`, `lestat` by default; `npc` is the name the scene passes. `vars`
fills placeholders such as `{disco}`. A definition with a `reply` asks Luís to answer in a menu;
leaving that menu records nothing.

| Spot                       | Scene, moment                                                                      |
| -------------------------- | ---------------------------------------------------------------------------------- |
| `theatre_round_armand`     | Trial, round 2: an extra option                                                    |
| `impostor_lestat_entrance` | Impostor table: Lestat's first line of a sitting                                   |
| `uba_lestat_first_talk`    | UBA: Lestat's first talk of a visit, once Luís has the ticket                      |
| `uba_patron_first_talk`    | UBA: a patron's first talk of a visit (before the outfit line)                     |
| `peru_chef_greeting`       | Restaurant: the chef, before his menu (kitchen open)                               |
| `library_librarian`        | UNESP library: the librarian, before her menu                                      |
| `cat_observe`              | Any home: after "Observar" on a cat                                                |
| `show_record`              | "Mostrar um disco": the listener's reaction                                        |
| `peru_chef_talk`           | Restaurant: the chef's "Conversar", before his small talk                          |
| `theatre_mirror`           | Theatre: the dressing-room mirror, after Luís's lines                              |
| `goethe_statue`            | Villa Borghese: Goethe's statue, after its description                             |
| `cat_pet`                  | Any home: after "Fazer carinho" (when no memory opened)                            |
| `babi_bookshelf`           | Babi's apartment: an extra option in the bookshelf menu                            |
| `luis_balcony`             | Luís's apartment: an extra option in the balcony menu                              |
| `peru_date_table`          | Restaurant: the date table, before its menu                                        |
| `theatre_door`             | Overworld: the theatre's door (with the ticket), before entering                   |
| `dungeon_object`           | Dungeon: entrance inscription, statue, banner (after the text)                     |
| `arrival`                  | Any place: the first quiet moment of a visit, if no story scene wants it (`scene`) |

Babi's own reactions stay in `companions/dialogue.ts` (her "Conversar" hooks), which now also
take the shared conditions (`when.requires`) and an answer from Luís (`reply`: a menu, then her
line; leaving the menu marks nothing).

### Adding one

1. Pick or add a spot in `SPOTS` (`discoveries/content.ts`) and make the scene ask it.
2. Add the definition to `DISCOVERIES`: conditions on existing state, a priority, a policy.
3. In the scene, call `discoveryAt` (it plays the lines and, only at the end, calls
   `finishDiscovery` and `memory.note`). For a menu option, `discoveryOption` gives the label.
4. Lines are the game's own, original. Never put words in a real person's mouth (Babi, Annie,
   Vic, Belly): mark those as for the owner to write.

## Cadeia A: Conhecimentos suspeitos (implemented)

Impostor → Carta da Desconfiança → a question in the trial → Lestat remembers it → back at the
UBA and at the table.

1. **Win a match at O Impostor do UBA**: the Carta da Desconfiança (`carta_desconfianca`) goes
   into the inventory (impostor/quest.ts).
2. **The trial, round 2** ("A responsabilidade de Armand", `BLUFF_ROUND`). With the Carta, the
   menu gains **Reconhecer uma estratégia de blefe** (definition `teatro_blefe`, spot
   `theatre_round_armand`). BMO recognizes the impostor's strategy (staying quiet while the
   others give themselves away), Luís says so, Armand shrugs it off, Lestat reminds him it is a
   court, not a bar table. Then BMO reads the case file: with the Lista de produção, a nudge
   towards it; without it, "a pattern is not proof".
   - Free, like Questionar: the round goes on, and it leaves the menu once asked.
   - Not a contradiction, never counted as support, never decides an ending
     (`Trial.recognizeBluff`).
   - The Carta is never used up. A player without it has every ending.
3. **Round 5**: Lestat opens with "Você leu Armand como quem lê uma mesa de cartas, Louis."
4. **The end of the show** records `descoberta_teatro_blefe` in the same save update as
   `finishShow` (`recordShowDiscoveries`). A show left half-way records nothing.
5. **Lestat under the lights at the UBA** (vampire outfit, first talk of a visit, after "Voltou,
   mon cher?"): `uba_lestat_blefe`, once. He hints at the card table.
6. **The Impostor table**: Lestat's entrance becomes `impostor_lestat_blefe`, once, with BMO's
   "BMO recomenda que todos mantenham suas cartas sob vigilância."

### Lestat at the table after the show

Lestat's first line of a sitting at the Impostor table (he sits there for a vampire Luís) is
chosen at spot `impostor_lestat_entrance`, highest first:

| Definition                   | When                                        | Policy |
| ---------------------------- | ------------------------------------------- | ------ |
| `impostor_lestat_blefe`      | the trial's bluff question was asked        | once   |
| `impostor_lestat_meu_nome`   | ending "Meu nome é Luís", no bluff question | once   |
| `impostor_lestat_rebeliao`   | ending "A rebelião", no bluff question      | once   |
| `impostor_lestat_pos_teatro` | any ending, none of the three above said    | once   |
| `impostor_lestat_louis`      | Luís wears Louis de Pointe du Lac           | visit  |

Otherwise his usual random line. A one-time entrance is saved with the first match committed in
that sitting (`ImpostorScene.commit`); leaving the table before the end of a match keeps it for
next time. The UBA passes it in `ImpostorInput.lestatEntrance` and gets
`ImpostorOutcome.entranceSaid` back. The match itself (guests, words, balance) is unchanged.

## Milestone 2: the world recognizes Luís (implemented)

**Titles.** The worn title is identity (how people greet him); an earned one is something
they heard about.

| Who            | When                                                                                                                                    | Policy                      |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| UBA patrons    | wearing Guerreiro de Moral Duvidosa: "Vou manter minhas cartas longe de você." and BMO                                                  | once per visit (one patron) |
| UBA patrons    | wearing Mestre da Mentira Honesta                                                                                                       | once per visit              |
| Fã de Vampiros | the theatre show was seen (any ending)                                                                                                  | once                        |
| Lestat (UBA)   | Caçador de Lich + Guerreiro de Moral Duvidosa + a theatre title or Arquivista Proibido: "Um guerreiro, um investigador e um mentiroso." | once                        |
| Lestat (UBA)   | the title worn: `LESTAT.aboutTitle` (now also for Mestre da Mentira Honesta, Caçador de Lich, Meu Nome é Luís, Crítico de Teatro)       | once per title              |
| Peruvian chef  | wearing Chef de Lima: "Ah, finalmente! Meu concorrente chegou."                                                                         | 30 min cooldown             |

At Lestat's first talk, the trial's bluff comes first, then the three titles, then the worn
title: one per visit. Before the ticket, his invitation is mission dialogue and nothing
replaces it.

**Outfits.** Short, only where they are funny:

| Who                  | Outfit                                 | Line                                                                                                          | Policy                                 |
| -------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| UBA patrons          | Louis de Pointe du Lac                 | "Você veio beber ou protagonizar uma tragédia?" and others (`OUTFIT_REACTIONS.louis`, the existing mechanism) | first talk with each patron in a visit |
| Librarian            | any vampire                            | "...O prazo de devolução continua sendo de quinze dias."                                                      | 30 min cooldown                        |
| Peruvian chef        | Finn (the warrior)                     | "Espero que saiba manejar uma faca tão bem quanto essa espada."                                               | once                                   |
| BMO, observing a cat | any vampire                            | "BMO identificou dois seres noturnos."                                                                        | 30 min cooldown                        |
| Babi                 | any vampire (was only the Russian one) | her two vampire lines (`vampire_outfit`)                                                                      | 90 s cooldown                          |

**Babi notices** (her "Conversar" hooks, once each, never all at once):

| Hook                       | When                                                   | Lines                                                                          |
| -------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `teatro_como_foi_<ending>` | a later show (2+) ended that way                       | "E aí, como foi?", Luís answers, "Eu deixo você sozinho por alguns minutos..." |
| `disco_noites_uba`         | the "Noites no UBA" record collected                   | "Você encontrou esse disco?" "Depois coloca para tocar lá em casa."            |
| `conhecimentos_proibidos`  | a vampire or immortality book read, or the safe opened | "Você está começando a acumular conhecimentos proibidos." ...                  |

Babi's lines are the owner's (the discoveries brief). Luís's middle answer fits the ending of
that show: "Acho que agora me chamo Louis." (tragedy), "Ajudei duas vampiras a fugir pela saída
de emergência." (rebellion), "Lembrei que meu nome é Luís." (my name). The first show keeps
"Onde você estava?".

## Milestone 3: collectibles with new possibilities (implemented)

### Records: "Mostrar um disco"

Luís shows a record of his collection (`showableRecords`: read from the rhythm save, never the
song sleeves, never "Gravações do Luís", a real home recording nobody should judge). The record
stays his. `ExplorationScene.showRecord(npc, name)` opens the list, Luís says "Olha esse disco:
...", then the listener reacts (spot `show_record`, conditions `npc` and `showing`).

| Listener                       | Where the option is                             | Special reactions (once each)                                    |
| ------------------------------ | ----------------------------------------------- | ---------------------------------------------------------------- |
| Lestat (`lestat`)              | after his later talks, once Luís has the ticket | Cabaret, You'll Be Back, Science Fiction/Double Feature, Lithium |
| Musicista (`musician`, UBA)    | after each talk                                 | Cabaret, Lover You Should've Come Over, Noites no UBA            |
| Estudante de Artes (`artist`)  | after each talk                                 | Cabaret (with BMO's green)                                       |
| Fã de Vampiros (`vampire_fan`) | after each talk                                 | Science Fiction/Double Feature                                   |
| Bibliotecária (`librarian`)    | her menu                                        | Lithium                                                          |

Every listener also has a usual line for any record (`{disco}` is the record's title), so no
record is ever met with silence. After a special one, the usual line.

**Cadeia C: a música que atravessa lugares.** The musician, shown Cabaret, says a blond vampire
in the courtyard hums it, and that he only appears for someone dressed for the occasion (the
vampire outfit). Lestat, after his own Cabaret line, shown it again, admits the musician was
indiscreet and that he saw the premiere (`disco_lestat_cabaret_musico`). Nothing repeats.

### Recipes

- **Cadeia B: o sabor de outro lugar.** Once the carbonara was cooked (at home: the recipe
  stays a home recipe), the chef's "Conversar" opens with "Você aprendeu a cozinhar em Roma?";
  Luís answers (Tecnicamente, em Bauru / É uma longa história / Sou um guerreiro de muitos
  talentos) and the chef: "Desde que você não coloque creme de leite, estamos bem." Once.
- **A meal at a UBA table.** Seated at a table with students, and with a prepared meal, the
  table's menu gains **Servir uma refeição**. Luís picks the dish; it is used up **only then**
  (`serveTable`, one save update), never when the menu opens or is left. BMO diagnoses a
  nutritional emergency, the dish goes in the middle, each student (up to three) has a word
  (`UBA_MEAL.reactions`, fictional people only). The first time is remembered
  (`descoberta_uba_mesa_refeicao`). Annie and Babi are not part of it: their lines are the
  owner's to write.

### Books

| Book read (`library.booksRead`)               | Elsewhere                                                              | Policy |
| --------------------------------------------- | ---------------------------------------------------------------------- | ------ |
| Introdução à Filosofia dos Vampiros           | Theatre mirror: Luís remembers vampires have no reflection, BMO checks | once   |
| Introdução à Filosofia dos Vampiros           | UBA, philosophy student                                                | once   |
| Como Entender Gatos — Volume I de 97          | UBA, psychology student                                                | once   |
| Tratado sobre Guerreiros e Princesas          | Babi: "Você leu isso?" (owner's lines), Luís answers                   | once   |
| **Goethe na Itália: um guia ilustrado** (new) | Goethe's statue: "BMO reconhece este homem..." (Cadeia E)              | once   |

None of them changes the trial or any ending. The Goethe book is new: on the Artes shelf (it
was empty), an original blurb, and a cover added at the end of `covers.png` (`library_fx.py`,
`COVERS`: "goethe"; the other covers are unchanged).

## Milestone 4: the Catedex and the places that changed (implemented)

### Cadeia D: Investigações felinas, and the other cats

What Luís already knows about a cat (the Catedex) opens something in the home. No meter: the
knowledge entries are the conditions. New Catedex entries are things that happened in the game
(`lived(...)` in `cats/definitions.ts`), never claims about the real cats.

| Id                         | Where                                        | When                                                                        | Policy | Catedex              |
| -------------------------- | -------------------------------------------- | --------------------------------------------------------------------------- | ------ | -------------------- |
| `sirius_estante_pista`     | "Observar" on Sirius                         | `sirius_playful` known, and he rests by the bookshelf (now, or seen before) | once   |                      |
| `sirius_esconderijo`       | Babi's bookshelf: "Olhar embaixo da estante" | after the hint: a toy mouse, a hair tie, a bottle cap; BMO's lines (brief)  | once   | `sirius_hideout`     |
| `virgilio_fica`            | "Fazer carinho" on Virgílio                  | once he is won over (`virgilio_won_over`)                                   | once   | `virgilio_stays`     |
| `tocheco_cantinho`         | Balcony: "Sentar no cantinho do Tocheco"     | `tocheco_rests_balcony` known; Luís sits, Tocheco (if home) comes over      | once   | `tocheco_quiet_spot` |
| `tocheco_cantinho_de_novo` | the same option, afterwards                  | the first time happened                                                     | always |                      |

Luís leaves Sirius's hideout as it was: nothing goes to the inventory. An option stays in its
menu until it was played; picking something else records nothing.

### Revisits

| Id                          | Where                         | When                                                       | Policy |
| --------------------------- | ----------------------------- | ---------------------------------------------------------- | ------ |
| `mesa_de_novo`              | Restaurant date table         | the date (`encontro_peruano`) happened on an earlier visit | once   |
| `cartaz_<ending>`           | The theatre's door and poster | the last show ended that way (one line per ending)         | once   |
| `inscricao_depois_do_lich`  | Dungeon entrance inscription  | the Lich was defeated                                      | once   |
| `estatua_depois_do_lich`    | Dungeon statue                | the Lich was defeated                                      | once   |
| `estandarte_depois_do_lich` | Dungeon banner                | the Lich was defeated                                      | once   |

The object's own text never changes: the new lines come after it, so nothing that happened is
rewritten. The Villa Borghese already offers "Relembrar um momento" at its memory spots (Goethe,
the park map sign), and the restaurant's date table has its own; replaying a memory is always
an explicit option, never automatic.

## Milestone 5: the chains, the Cartografia and organic hints (implemented)

### The five chains

| Chain                             | Steps (systems)                                                                                        | Where it ends on the Cartografia                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| A: Conhecimentos suspeitos        | Impostor won → Carta (inventory) → the bluff in the trial → Lestat at the table and at the UBA (M1)    | record **Uma estratégia de blefe**                          |
| B: O sabor de outro lugar         | the secret carbonara (lost recipe) → cooked at home → the chef asks about it (M3)                      | a reading for carbonara + Restaurante Peruano               |
| C: A música que atravessa lugares | Cabaret collected → shown to the UBA musician, who names Lestat → Lestat, shown it, says more (M3)     | record **Uma música reconhecida** (any one-time reaction)   |
| D: Investigações felinas          | Sirius playful (Catedex) → BMO notices the bookshelf → "Olhar embaixo da estante" → Catedex entry (M4) | record **O esconderijo do Sirius** (opens his Catedex page) |
| E: O homem de pedra               | "Goethe na Itália" read (library) → BMO recognizes the statue (Villa Borghese) (M3)                    | record **Goethe de papel** and the hypothesis below         |

**What happened and what Luís thinks are kept apart.** A chain's record is put on the sheet by
its discovery event (a registered happening). No discovered connection comes with it: any line
to it is a "Hipótese de Luís", drawn by him (free drawing, or a hypothesis moment), so BMO never
decides for him what the discovery meant. BMO has a reading for each record with its natural
partner (`INTERPRETATIONS`, after the owner's, which still win); any other pair gets a neutral
line, as usual.

**The contextual hypothesis "O homem de pedra"** (`hypothesisContent.ts`, after the four
moments): available once Hipótese I is done (so it never opens free drawing first) and Goethe
was recognized. It highlights Goethe de papel, the Goethe memory, the Villa Borghese, the library
and the wine or the park map, asks "Onde mais esse homem aparece?", and takes one line. It is
offered like the others (one at a time, after any main moment that is waiting).

### Organic hints (brief §15)

At most one per visit, once each, at the `arrival` spot: the first quiet moment of a visit,
only when no story scene wants it (`ExplorationScene.arrivalHint`, after `storyBeat`'s own).

| Id                   | Where     | When                                                                                 |
| -------------------- | --------- | ------------------------------------------------------------------------------------ |
| `pista_lestat_blefe` | UBA       | the bluff was recognized in an earlier visit's trial; Lestat has not commented on it |
| `pista_disco_uba`    | UBA       | Cabaret collected, never shown to Lestat, the musician or the artist                 |
| `pista_goethe`       | Overworld | the Goethe book read, the Villa visited, the statue not seen since                   |

The lines are the brief's ("Talvez seja interessante conversar novamente com aquele vampiro
dramaticamente vestido.", "BMO suspeita que alguém no UBA reconheceria o disco de Cabaret.",
"O guerreiro agora possui conhecimentos que não possuía quando esteve na Villa pela última vez.").
Each points to something that is always there: Lestat is always at the UBA, the statue never
moves.

## Milestone 6: review (implemented)

### How often things are said

Most definitions are `once`. What can come back:

| Id                                                                 | Policy | Why it may repeat                         |
| ------------------------------------------------------------------ | ------ | ----------------------------------------- |
| `teatro_blefe`                                                     | always | an option in the trial, picked by Luís    |
| `disco_lestat`, `disco_musico`, `disco_artista`...                 | always | "Mostrar um disco", picked by Luís        |
| `tocheco_cantinho_de_novo`                                         | always | a balcony option, picked by Luís          |
| `impostor_lestat_louis`                                            | visit  | the Louis outfit at the Impostor table    |
| `uba_titulo_moral_duvidosa`, `uba_titulo_mentira_honesta`          | visit  | a worn title, the first patron of a visit |
| `chef_concorrente`, `bibliotecaria_vampiro`, `gato_seres_noturnos` | 30 min | identity greetings (title, outfit)        |

`gato_seres_noturnos` went from 15 to 30 minutes in this review: BMO's remark on two night
creatures was the only one that could come back that often. A single interaction plays at most
one definition (the best at its spot); a visit gets at most one hint; Babi's hooks keep their
own cadence (companions).

### Cost on the Raspberry Pi

Nothing runs per frame. A spot is asked only when Luís interacts (a talk, a menu, an object) or
once on arrival (the hint), and asking means filtering 59 small definitions: about 13 µs per
pick on a desktop (the test allows 5000 picks in a second, so even a much slower Pi stays far
below a frame). No new textures besides one 16 × 22 book cover (`covers.png`, now 256 × 44), no
new audio, no new scenes. The reaction memory is a set and a map per scene, cleared per visit.

### Checking it on the device

With a save that has the conditions (or a copy of a real one, never the main slot):

1. UBA with the vampire outfit and the Carta: the bluff option in the trial (round 2), then
   Lestat at the table and under the lights; the hint on the next arrival.
2. "Mostrar um disco" to Lestat and to a musician with Cabaret (the whole collection, nine records and "Voltar", fits the menu: checked in the browser).
3. A cat: "Observar" Sirius by the bookshelf, then the bookshelf menu; pet Virgílio once won
   over; the balcony option after Tocheco was seen resting there. The Catedex notifications.
4. The poster after a show, the restaurant table on a later visit, the dungeon after the Lich.
5. The Cartografia: the four records, "O homem de pedra" after Hipótese I, a line drawn to a new
   record and its reading.
6. Leaving each menu with B: nothing is recorded, the option is still there.

### For the owner to review

Lines written by the game (original, never about real people's memories or words):

- Lestat's title and record lines, the UBA patrons', the chef's, the librarian's;
- BMO's lines in the dungeon, at the poster, at the cats (Sirius's hint, Virgílio, Tocheco),
  and the cats' scenes themselves (as game events: "Ficou quietinho com Luís, sem fugir.");
- the three new Catedex entries, the four Cartografia records, BMO's readings for them, the
  intro of "O homem de pedra";
- the Goethe book's blurb.

The brief's own lines are used as written (Cabaret, the bluff, Goethe, the hideout's "operação
criminosa", the hints). Babi's lines are only the owner's.

## Audit (December 2026)

### Links that already existed

| Source                                                              | Discovery / condition                  | Affects              | What happens                                                           |
| ------------------------------------------------------------------- | -------------------------------------- | -------------------- | ---------------------------------------------------------------------- |
| Outfits                                                             | `traits.vampire`                       | UBA, Lestat          | Invitation and ticket to the theatre                                   |
| Outfits                                                             | `traits.vampire`                       | Impostor             | Lestat takes a chair                                                   |
| Outfits                                                             | `russian`, `finn`                      | UBA patrons          | `OUTFIT_REACTIONS`, first talk with each patron in a visit             |
| Outfits                                                             | `russian`                              | Babi (companion)     | Hook `vampire_outfit`, cooldown                                        |
| Theatre                                                             | any ending                             | Wardrobe             | Louis outfit (itself `vampire`: Lestat, Impostor)                      |
| Theatre                                                             | first show                             | Babi                 | `BABI_AFTER`, once                                                     |
| Impostor                                                            | first match won                        | Inventory, titles    | Carta da Desconfiança, Guerreiro de Moral Duvidosa                     |
| Many systems                                                        | state of the save                      | Titles               | `TITLE_RULES` (Lich, theatre, Cartografia, Catedex, kitchen...)        |
| Titles                                                              | worn title                             | Title screen; Lestat | "Título: ..."; `LESTAT.aboutTitle` (kept, unused since the invitation) |
| Memories                                                            | `shower_song`                          | Records              | "Gravações do Luís" discovered and collected                           |
| UBA music                                                           | heard / a session                      | Records              | "Noites no UBA"                                                        |
| Memories, cats, places, recipes, records, activities, mural, quests | discovered                             | Cartografia          | Nodes, connections, Hipóteses Cartográficas                            |
| Memories                                                            | memory with cats                       | Catedex              | The "Memórias" section                                                 |
| Catedex, recipes, Cartografia                                       | what was found                         | Lich, phase II       | Challenges built from it                                               |
| Recipes                                                             | `carbonara` learned / cooked           | Babi, BMO            | Hook `carbonara_found` (once), BMO's bacon line                        |
| Places, cats                                                        | Villa Borghese, Sirius present, scenes | Babi                 | `DIALOGUE_HOOKS` (companions/dialogue.ts)                              |
| Dungeon                                                             | pages found                            | Recipes              | Lost recipes recovered                                                 |
| Dungeon                                                             | leaf sword equipped at the Lich        | Titles               | Folha Afiada                                                           |
| Impostor chapter                                                    | Chapter V active                       | Babi's routine       | She waits at the UBA table                                             |

**Reusable mechanisms found.** `narrative.completed` (one-time events), `npcs[id].flags`,
`companions/dialogue.ts` (a data-driven hook list for Babi with `once` and session cooldowns:
the same idea, for one companion), `OUTFIT_REACTIONS` (UBA), `TITLE_RULES`. The new layer
generalizes the companion hooks to any spot and any system; the companion hooks stay as they
are for now (Milestone 2 can move them onto the shared conditions).

### Proposals, adapted to what exists

All sixteen are implemented (milestones 1–5).

| #   | Source → condition                             | Affects                           | New possibility                                           | Depends on                          | Size | Milestone |
| --- | ---------------------------------------------- | --------------------------------- | --------------------------------------------------------- | ----------------------------------- | ---- | --------- |
| 1   | Impostor → `carta_desconfianca`                | Theatre, round 2                  | "Reconhecer uma estratégia de blefe" (done)               | the item, `Trial`                   | M    | 1         |
| 2   | Theatre → ending, bluff                        | Impostor, UBA Lestat              | Lestat's entrance / remark (done)                         | `theatre.endings`, event            | S    | 1         |
| 3   | Titles → worn `guerreiro_moral_duvidosa`       | UBA patrons                       | Recognition lines, per visit                              | `wornTitle`, `talkToPatron`         | S    | 2         |
| 4   | Titles → `chef_de_lima`                        | Peruvian chef                     | Greeting "meu concorrente chegou"                         | chef's greeting slot                | S    | 2         |
| 5   | Titles → several (theatre, impostor, Lich)     | Lestat                            | "Um guerreiro, um investigador e um mentiroso"            | `aboutTitle` (exists, unused)       | S    | 2         |
| 6   | Outfits → `vampire`, `louis`, `finn`           | Librarian, UBA, chef, cats        | Short reactions                                           | `OUTFIT_REACTIONS` pattern          | S    | 2         |
| 7   | Theatre → last ending                          | Babi                              | "E aí, como foi?" by ending (owner to write Babi's lines) | `BABI_AFTER`, `theatre.lastEnding`  | S    | 2         |
| 8   | Records → `cabaret`                            | Lestat, theatre fans              | "Mostrar um disco" with reactions                         | `rhythm.records.collected`          | M    | 3         |
| 9   | Recipes → `carbonara` cooked                   | Peruvian chef                     | "Você aprendeu a cozinhar em Roma?"                       | `timesCooked`                       | S    | 3         |
| 10  | Cooking → a prepared meal (`inventory.stacks`) | UBA table, friends                | Serve it (consumed only when served)                      | shared-meal logic                   | M    | 3         |
| 11  | Library → `filosofia_vampiros`, `imortalidade` | Theatre, Lestat                   | An extra observation (never solves the trial)             | `library.booksRead`                 | S    | 3         |
| 12  | Library → a Goethe entry (new, on a shelf)     | Villa Borghese statue             | Extra description (Cadeia E)                              | a new book interactable             | M    | 3/5       |
| 13  | Catedex → Sirius's play behaviours             | Babi's apartment                  | A hideout with a lost object (Cadeia D)                   | Catedex knowledge, an interactable  | M    | 4         |
| 14  | Catedex → Virgílio, Tocheco                    | Luís's apartment                  | A quiet spot, a shared moment                             | Catedex knowledge, cat routines     | M    | 4         |
| 15  | Memories / events                              | Restaurant table, poster, dungeon | Revisit descriptions                                      | `memories`, `theatre.endings`, Lich | S    | 4         |
| 16  | Chains B, C, D, E                              | Cartografia (hypotheses)          | New nodes to connect (never automatic connections)        | `hypothesisContent.ts`              | M    | 5         |
