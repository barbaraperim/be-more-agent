# Títulos

Luís's titles are what the save calls `achievements`. They are small epithets earned by caring
for the homes and the cats, bluffing at the UBA, the dungeon, the theatre, the kitchen and the
dance floor. They never change the game's numbers:
no bonus, no attribute, nothing to unlock. They are who Luís is, which suits a game that never
scores affection.

The code is in `frontend/src/features/games/titles/titles.ts` (names, tracks, the worn title)
and `titles/rules.ts` (the titles earned from the save's state). Both are pure, with no Phaser.
The lines of the titles added in December 2026 were written by the game.

## Tracks

Each track is a line of titles. A later tier replaces the earlier one.

| Track            | Tiers (lowest first)                                          | Earned by                                                              |
| ---------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `caixa_de_areia` | Guardião da Caixa de Areia, then Guardião das Caixas de Areia | One litter box cleaned, then both homes'                               |
| `louca`          | Guerreiro das Tarefas Domésticas, then Lorde da Pia           | Washing the dishes at Luís's, then 10 times                            |
| `impostor`       | Guerreiro de Moral Duvidosa, then Mestre da Mentira Honesta   | First match won at O Impostor do UBA, then a round won as the impostor |
| `lich`           | Caçador de Lich                                               | Defeating the Lich                                                     |
| `folha`          | Folha Afiada                                                  | Defeating the Lich with the leaf sword equipped                        |
| `teatro`         | Meu Nome é Luís, then Crítico de Teatro                       | The ending "Meu nome é Luís", then all three endings                   |
| `cartografia`    | Cartógrafo dos Afetos                                         | The Cartografia becomes the Rede de Afetos (stage 4)                   |
| `catedex`        | Amigo dos Gatos                                               | Every cat in the Catedex registered                                    |
| `cozinha`        | Chef de Lima                                                  | Every recipe of the Peruvian restaurant cooked once                    |
| `ritmo`          | Pé de Valsa                                                   | "Estrela da pista!" in the rhythm game                                 |
| `cofre`          | Arquivista Proibido                                           | The dungeon's iron safe opened                                         |
| `significado`    | Intérprete dos Conhecimentos Proibidos                        | O Significado Perdido solved in the dungeon's gallery                  |

### Titles from the save's state

Every title from Lorde da Pia on has a rule in `TITLE_RULES` (`titles/rules.ts`) that reads
only the save, so older saves that already did the thing get it too. The exploration scenes
call `checkTitles()` on arrival (after 0.9 s), after each save change while the map runs, and
when a minigame on top of it ends. Each new one gets the usual toast. The theatre waits: the
titles come on the map after the show.

**Folha Afiada** is a one-time chance: the Lich is fought once. `markLichDefeated` records
whether the sword was in hand (`LICH_SWORD_FLAGS` in `dungeon.flags`) before putting it back
in the bag. A save that beat the Lich before that existed is looked at once, by the sword it
holds then. When the chance passed, the track's `missed` hides its row in BMO's list.

When a title is earned, the toast says "Novo título!". A higher tier in its track says "Título
melhorado!" instead.

## In BMO's menu

**Títulos** (a medal icon) lists one row per track, headed by "x/y títulos":

- Earned rows show the title's name; the one worn is marked "(em uso)". A opens its
  description, plus the hint for the next tier if there is one. Then "Usar este título" puts it
  on, and BMO comments.
- Locked rows show "???". A gives a hint.
- "Tirar o título" takes it off.

With no title yet, BMO says the cats and the sink are waiting.

## The worn title

`player.title` in the save holds one of three things:

- `null`: never chosen. Luís wears the last title earned.
- an achievement id: the chosen title. It rises to the highest tier of its track, so the litter
  box guardian becomes the guardian of both boxes on its own.
- `'none'`: taken off. It stays off, even when new titles are earned.

The worn title shows on the title screen ("Título: ..."). Some people recognize it (no bonus,
only a line; [discoveries.md](discoveries.md#milestone-2-the-world-recognizes-luís-implemented)):

- Lestat, at his first talk of a visit once Luís has the ticket, has a word for it, once per
  title (`LESTAT.aboutTitle` in `uba/content.ts`);
- UBA patrons know the Impostor's titles (once per visit);
- the Peruvian chef greets the Chef de Lima as his rival (30 minutes apart).

## Adding a title

1. Add the id to `ACHIEVEMENT_IDS` in `state/save.ts`.
2. Add its name, description and BMO line to `TITLES`, and its place to a track in
   `TITLE_TRACKS`, with a hint.
3. Grant it with `celebrateAchievement(id)` (home scenes), by setting `d.achievements[id]`, or
   with a rule in `TITLE_RULES` when the save already says it was earned.
