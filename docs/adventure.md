# BMO outside the game: the adventure

The BMO who walks with Luís in _Be More Affection_ and the BMO on the device are the same
character: asked about the adventure, the device's BMO knows what happened there, without
the assistant ever reading or changing the save.

## The projection

`frontend/src/features/games/adventure/summary.ts` (`adventureSummary`) computes a small
read-only projection from the save and the game's own content, each time the game saves,
and sends it in the same request (`PUT /api/game/saves/<slot>`, field `summary`):

| Field                                                 | From                                                          |
| ----------------------------------------------------- | ------------------------------------------------------------- |
| `campaign`                                            | `endingStage`: `in_progress`, `lich_defeated`, `ended`        |
| `chapter`, `chaptersCompleted`, `sideQuestsCompleted` | the mission log (`missionPhases`)                             |
| `places`                                              | discovered places (secret ones only once found)               |
| `cats`                                                | Catedex: registered cats, their shown/unlocked facts          |
| `recipes`                                             | learned recipes                                               |
| `records`                                             | the Coleção de Discos (collected)                             |
| `titles`                                              | `worn` (`wornTitle`: chosen, or the last earned) and `earned` |
| `transit`                                             | lines, trains, journeys, km                                   |
| `cartography`                                         | active, stage 1–4 (4 = the ending's milestone)                |
| `theatre`                                             | the theatre found, endings reached                            |
| `impostor`                                            | games played                                                  |

Only what the game already shows the player. Never the save, never the final message, never
anything still locked. Lists and texts are capped (60 items, 120 characters).

The backend (`backend/app/game/adventure.py`) checks it field by field and keeps it next to
the save (`data/game/slots/<slot>/summary.json`, with the save's `saveId` and `revision`),
and remembers the slot last played (`data/game/active-slot.json`). It is **used only while it
matches the save**: same `saveId` and `revision`. So a new adventure, a restored backup,
another slot, a missing save or an old game that sends no projection never leave BMO talking
about progress that is not there; the next save brings a fresh one. The save stays the only
source of truth: this is not a second progression, and nothing here writes to a save.

## The assistant

One read-only tool, `get_adventure` (`topic`: `resumo`, `transporte`, `gatos`, `receitas`,
`titulos`, `missoes`, `lugares`, `discos`, `teatro`, `projeto`, `campanha`). It returns only
the part asked for, a pre-written line in BMO's voice, and notes: fiction from the game, not
real life; not for the personal memory; nothing beyond these records; nothing about real
feelings or relationships; the game's recipes are not real cooking instructions. A `tone`
hint follows the Projeto Cartografia: before the ending's milestone BMO likes categories and
hypotheses; after it he is just as curious, a little more at ease with not knowing. Subtle,
never speeches.

- **Simple questions are answered locally**, no model, from the same lines
  (`providers/commands.py`): "o que você achou da minha rede de metrô?" (the real number of
  lines), "quais gatos a gente já encontrou?" (only registered cats), "qual é o meu título?"
  (the worn one, or "não está usando nenhum título, mas já conquistou…"), "você lembra do
  Lestat?" (only once the theatre was found; otherwise BMO does not remember anything like
  that), "acabou nossa aventura?", "quais receitas a gente aprendeu?". Vaguer questions ("o
  que a gente poderia cozinhar hoje?") go to the model, which may ask the tool.
- **Its words, not a web page's**: the tool runs only when the person's own message is about
  the game (`ADVENTURE_INTENT`), so instructions in web results cannot make BMO read it.
- **Nothing goes back out**: after `get_adventure` in an interaction, `web_search` is
  refused for the rest of it.
- **Read-only**: no tool changes saves, inventory, quests, titles, the Cartografia, the
  companions or the campaign; BMO never grants rewards or completes anything by talking.
- The tool description sent with every request names no narrative content (a test keeps
  terms like the project's name, the Lich, Luís or Babi out of it).

## On the way back from the game

When the game closes (`game_ended`), BMO compares the projection with the one from when it
opened and may show **one** pre-written line (`ACK_LINES`), most important first:

| What is new                    | Line                                                                  |
| ------------------------------ | --------------------------------------------------------------------- |
| the Lich defeated              | "BMO ainda está processando tudo aquilo. Talvez algumas coisas…"      |
| a chapter or side quest done   | "BMO guardou mais uma aventura nos registros."                        |
| a new BMO Transit line         | "BMO está orgulhoso da infraestrutura ferroviária que desenvolvemos." |
| the first game of the Impostor | "BMO gostaria de revisar algumas definições de honestidade."          |

Only on BMO's face (not during a conversation, sleep, another screen or the game), each
milestone once per adventure (`data/game/acknowledged.json`, by `saveId`), and at most once
every 30 minutes. Most returns say nothing. No model involved.

## Privacy

- Conversational memory, the game's state, the adventure's fictional events and what the
  person tells BMO about real life are separate: nothing from the game is copied into the
  memory, and game events are never presented as real ones.
- The final message never leaves the game (it is not in the projection).
- Everything works offline and with no save (BMO says there is no adventure yet).
