# Entrevista com Luís, o Vampiro

A secret side mission at the **Théâtre des Vampires** (`theatre_vampires`). Lestat mistakes Luís
for Louis and invites him to a show where Luís is, without knowing it, the defendant. One map,
three acts, three endings. There are no powers and no combat: Luís talks, finds evidence and
decides who he is.

| What                     | Where                                                             |
| ------------------------ | ----------------------------------------------------------------- |
| Lines, evidence, endings | `frontend/src/features/games/theatre/content.ts` (data only)      |
| Rules, save section      | `theatre/model.ts` (pure, unit-tested in `theatre.test.ts`)       |
| Screens                  | `theatre/views.ts` (case file, cards, title, end card, nameplate) |
| Asset paths              | `theatre/assets.ts`                                               |
| BMO's "Itens"            | `theatre/items.ts` (Carta, ticket, the dungeon's items)           |
| The scene                | `scenes/TheatreScene.ts`                                          |
| Map, cast, sounds        | `game-design/generator/build_theatre.py` (see [Assets](#assets))  |
| Map test                 | `theatre/map.test.ts`                                             |

Lines marked `// (game)` in `content.ts` were added by the game (menus, hints, a few
transitions). Every other line is the owner's, verbatim. Lestat's lines keep their French.

## Getting in

Two steps: Lestat gives the ticket at the UBA, then Luís walks to the theatre, in the bosque.

- **Lestat at the UBA** (`UbaTavernaScene.talkToLestat`). He stands on the right side of the
  social area (tile 43,10, under the string lights), always.
  - **Vampire outfit, no ticket** (`traits.vampire`: "Vampiro russo", and "Louis de Pointe du
    Lac" later): "Louis? Mon cher!" and the menu **Aceitar o convite / Perguntar sobre o
    espetáculo / Recusar**. Asking loops back to the menu. Refusing sets `theatre.refused`; the
    next visit opens with "Mudou de ideia?" and the same menu.
  - **Accepting**: "Magnifique. Aqui está seu ingresso..." and "O teatro fica no bosque, do
    outro lado da avenida...", then the "Item recebido!" card (`ExplorationScene.giveTicket`,
    `grantTicket` in `model.ts`).
  - **Vampire outfit, with the ticket**: "O teatro fica no bosque, mon cher..."; after the
    first show (`hasSeenShow`), "Voltou, mon cher? O palco sente sua falta." and "Você sabe o
    caminho: o bosque. Traga o ingresso." No menu.
  - Later talks in the same visit: one of `LESTAT.lines`.
  - **Any other outfit**: "Perdoe-me, monsieur. Confundi você com alguém que conheço."
- **The theatre in the bosque** (south-west of the town, inside the loop of the dirt trail,
  next to UNESP): a dark stone building with two turrets, a rose window and the lit marquee
  "Théâtre / des Vampires", with a little paved square in front of its door.
  - **Without the ticket**, the door says "As portas estão trancadas." and the poster "Esta
    noite: Entrevista com Luís, o Vampiro. Somente com ingresso." (`THEATRE_DOOR`).
  - **With the ticket**: **Entrar com o ingresso / Agora não**. This is also how Luís sees the
    show again. After a show, the poster first shows a small change that fits the last ending,
    once per ending ([discoveries.md](discoveries.md), `cartaz_<ending>`).
  - Walking onto the square discovers it on the Mapa de Aventuras as a **secret place**
    (`theatre_vampires` in `worldmap/locations.ts`, its own miniature): hidden until then, not
    counted in "x/6", and a fast-travel destination afterwards (arrival in front of the door).

Entering calls `ExplorationScene.enterTheatre()`. It saves the return point (map, x, y, facing,
outfit, accessories) in `theatre.returnTo` and starts a new visit (`theatre.attempt`). A
following Babi says she will wait outside (companion policy `waits_outside`), then the screen
fades slowly to black. In the theatre the curtain sound and applause play. After the show, Luís
is back in front of the door.

### The building on the town map

The overworld map is edited by hand, so the site is patched in, not regenerated:
`python3 frontend/game-design/generator/place_theatre.py` (idempotent) clears the trees on the
site, makes the 9 × 7 tile footprint solid, paves the square and adds the objects to both
`overworld.tmx` and `overworld.json`: the `Theatre` location zone, the `theatre_vampires_door`
interactable, the `theatre_vampires` arrival spawn and the `discover_theatre_vampires` zone. The
façade is a sprite (`sprites/theatre/facade.png`, `theatre_fx.facade()`) that
`OverworldScene.drawTheatre` draws at `THEATRE_SITE` (`content.ts`), sorted with the characters
by its foot. `SITE` in the script and `THEATRE_SITE` must match; `map.test.ts` checks the site,
the door, the arrival and the discovery zone. The map's miniature is `theatre_vampires()` in
`worldmap_art.py` (`build_worldmap.py`).

## Inside: Louis

Luís wears Louis's costume (`luis/louis/walk.png`: his own head with oval red glasses and a burgundy pinstripe suit) and the nameplate in the corner says **Louis**.
`persistPlayer` is off in the theatre, so the costume is never saved as his outfit. There is no
fast travel (`canTravel` → `busy`) and no story beat.

### The map

34×33 tiles: shared dressing room (spawn `entrance`), the props room, Lestat's dressing room,
the corridor and the emergency door, the stage with its wings and backdrop, and the stalls
with the main doors. The light is a dark veil plus warm glows (`Lighting` points). The theatre
darkens and reddens as evidence is found (`menace`).

### Act I: the cast

Claudia, Madeleine and Lestat in the dressing rooms, Santiago in the props room, Armand in the
stalls. Each has a list of talks; the last one repeats (`TALKS`, `nextTalk`). Madeleine's first
talk gives **Carta de Madeleine** (`TALK_GIVES`). After each talk with Lestat, a menu offers
"Beijar" / "Até mais" ([affection.md](affection.md)).

The **mirror** in the dressing room plays Luís's lines and the title card **ENTREVISTA COM
LUÍS, O VAMPIRO / Uma tragédia em três atos.** (once per visit).

### Act II: the evidence

| Id                   | Name                         | Where                         |
| -------------------- | ---------------------------- | ----------------------------- |
| `roteiro`            | Roteiro do julgamento        | props room table              |
| `lista_producao`     | Lista de produção            | stage left wing               |
| `carta_madeleine`    | Carta de Madeleine           | Madeleine gives it            |
| `instrucoes_plateia` | Instruções para a plateia    | a seat in the first row       |
| `retrato_louis`      | Retrato de Louis             | Lestat's dressing room wall   |
| `pagina_rasgada`     | Página rasgada do roteiro    | a corner of the dressing room |
| `chave_emergencia`   | Chave da saída de emergência | stage right wing              |
| `bilhete_lestat`     | Bilhete de Lestat (optional) | Lestat's dressing table       |

Each piece shows a card (icon, name, description), its text if it has one, and Luís's
comment. Found pieces answer with a short line instead. The evidence lives in
`theatre.attempt.evidence` and is cleared when the show ends.

## Act III: the trial

The stage spot asks "O espetáculo está prestes a começar. Deseja continuar explorando o
teatro?". Starting it closes the curtains, puts everyone on their marks, fills the stalls,
dims the house and opens the curtains. The spotlight follows whoever speaks. Laughter, boos,
murmurs and applause are cues in the script (`Cue`).

**Rounds 1–4** (`TRIAL_ROUNDS`): a testimony, then **Apresentar evidência / Perguntar /
Ouvir de novo / Ficar em silêncio**. The case file lists only the evidence found in this
visit (`Trial.present` throws on anything else). The right piece gives **CONTRADIÇÃO!** and
counts as support. Every choice is recorded (`theatre.lastRun.decisions`). No score is ever
shown.

**The Carta da Desconfiança.** With the Carta (won at O Impostor do UBA) in the inventory,
round 2 (Armand) gains **Reconhecer uma estratégia de blefe**: BMO recognizes the impostor's
strategy, Lestat objects, BMO reads the case file. It is free, asked once, never a contradiction
and never decides an ending; Lestat brings it up in round 5, and it is remembered at the end of
the show. See [discoveries.md](discoveries.md#cadeia-a-conhecimentos-suspeitos-implemented).

**Round 5: who is Luís?** Lestat comes close. Options: accept the role, keep defending,
show the portrait, show the torn page (the last two only if found). After the page,
**Abandonar o palco** appears. Leaving before showing the portrait only makes him hesitate,
once; the portrait opens the way again.

**Pausing.** Holding ▲ at any of the trial's menus (the rounds, round 5, Claudia's plan) opens
the pause: _Continuar_, _Configurações_, _Voltar ao menu principal_. The trial is not saved
mid-way, so leaving asks "Sair do julgamento?" first and keeps the last position from before
the show: "Continuar" on the title brings Luís back to the theatre with the evidence he found,
and the trial starts over (as when the game closes mid-trial). B keeps replaying the testimony.

## The endings

| Ending              | How                                                                            |
| ------------------- | ------------------------------------------------------------------------------ |
| **A tragédia**      | Accept the role, or defend with fewer than 3 contradictions, or with no plan   |
| **A rebelião**      | Defend with 3+ contradictions, have the key, and answer Claudia "show the key" |
| **Meu nome é Luís** | Show the page and the portrait, then leave the stage                           |

- **Tragédia**: Santiago reads the verdict, the curtains close, and Luís and Lestat talk in
  front of them.
- **Rebelião**: free movement. The audience stands, the lights flicker, Santiago shouts.
  Claudia and Madeleine follow Luís (on his trail, no pathfinding) through the wings to the
  emergency door; Lestat is waiting there.
- **Meu nome é Luís**: free movement down the aisle. The farther Luís walks, the more the show
  winds down: actors and audience freeze, the music slows, the stage lights die. Only Lestat
  follows him. At the doors the nameplate becomes **Luís** again.

Each one ends on **FIM DO ESPETÁCULO** with the ending's name and caption.

## Back

`finishShow` (one save update) records the ending, grants the rewards once, restores the
outfit, accessories and position from `returnTo`, clears the visit and sets `afterShow`. The
game goes back to that map (a dev link with no `returnTo` lands in the UBA courtyard). There
the first story beat is "... / Que rolê estranho." and the reward cards. The next talk with
Babi, once ever, is "Onde você estava?" (`BABI_AFTER`, `theatre.babiTold`).

After the show, Lestat is still at the UBA. He also sits at the Impostor table for a vampire
Luís (see [impostor.md](impostor.md)). Both remember the show: once, Lestat has a word about how it ended
(or about the Carta's question) at the table, and under the lights if the Carta's question was
asked ([discoveries.md](discoveries.md)).

## The ticket and the rewards

- **Ingresso do Théâtre des Vampires** (`ingresso_theatre`, inventory item): given by Lestat
  when Luís accepts, before the show. It opens the theatre's door. BMO → Itens shows its card,
  then where the theatre is (before any show) or the endings reached. A save that reached the
  show without it (the old flow) gets it at the end of the show, as before.

After the show (once, whatever the ending):

- **Louis de Pointe du Lac** (outfit `louis`): unlocked in the wardrobe
  (`player.unlockedOutfits`). Luís keeps his name when he wears it, and it gives nothing.

The wardrobe lists only unlocked outfits (and always the one he wears).

## Save (`theatre`)

`refused`, `attempt` (`startedAt`, `evidence`, `talks`, `mirror`), `returnTo`, `endings`
(ending → first time), `lastEnding`, `completions`, `rewardsGranted`, `lastRun` (ending,
contradictions, decisions), `babiTold`, `afterShow`. `parseTheatre` repairs broken data. No
migration was needed. A game closed mid-show resumes in the theatre with the same visit.

## Testing

- Unit tests: `npx vitest run src/features/games/theatre`.
- Dev links:
  - `?map=theatre_vampires`: the theatre with an empty visit.
  - `&evidence=all` or `&evidence=roteiro,chave_emergencia`: start with that evidence.
  - `?map=uba_taverna` in the "Vampiro russo" outfit: Lestat's invitation (while Luís has no
    ticket).
  - `?spawn=theatre_vampires`: in front of the theatre's door in the bosque.

## Assets

`python3 game-design/generator/build_theatre.py [--force] [--no-preview] [--no-audio]` writes
the tileset, the `.tmx`/`.tsx`, the map JSON, the cast sheets, the icons, the portrait, the
curtain, the light and the sounds. Preview: `docs/images/theatre-preview.png`.

**Every theatre asset is provisional**, drawn and composed by the generator, never traced or
taken from the books, films or series:

- the tileset and map (`interior_theatre.py`);
- Claudia, Madeleine, Santiago, Armand and the Louis costume (`theatre_cast.py`); Lestat reuses
  his UBA sheet;
- the audience sheet, the item icons, Louis's portrait, the curtain, the light, the façade
  (`theatre_cast.py`, `theatre_fx.py`);
- the music (an original slow waltz in D minor), murmur, applause, boos, laughter, a clap,
  the curtain and the sting (`theatre_fx.py`).
