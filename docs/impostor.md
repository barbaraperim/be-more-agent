# O Impostor do UBA

A card game at the UBA Taverna: Luís, Princess Babi and three guests around a plastic table
(see [Who sits at the table](#who-sits-at-the-table)). It is **Chapter V, "Uma mesa de suspeitos"**,
between "Uma receita para dois" and "Os conhecimentos proibidos". After the chapter, it stays
open as free play.

## Rules

- Five players. Each round, a secret word is drawn. Four players get it on their card. The
  fifth, the impostor, only learns their role.
- Everyone gives a clue, in turns, in **two passes**. Then everyone votes for who they think is
  the impostor.
- The most voted player is accused. **A tie at the top is broken by Luís's vote** when he
  voted for one of the tied players ("Empate! O voto do Luís desempata."). Otherwise nobody is
  accused, and the impostor gets away with it.
- A caught impostor still gets a **last chance**: picking the word among four options (the
  word and three related ones). Right: the impostor wins. Wrong: the investigators win.
- A match is **three independent rounds**, with no repeated word. Luís wins a round when his
  side wins.

## Who sits at the table

Luís and Babi always play. The other three chairs are drawn again at the start of each match
(`impostor/guests.ts`, `chooseGuests`), so "Jogar de novo" brings a new table:

- **Students** (fictional): Psicologia, Filosofia and the Fã de Vampiros.
- **Friends** (real people): Annie, Vic (bleeh) and Belly.
- **Lestat de Lioncourt** (`uba_lestat`): only when Luís wears a vampire outfit (`lestatIsHere`:
  "Vampiro russo" or "Louis de Pointe du Lac"). He keeps his chair after the theatre show,
  even though he no longer waits under the lamp ([theatre.md](theatre.md)).

| Luís                 | The three chairs                                            |
| -------------------- | ----------------------------------------------------------- |
| Dressed as a vampire | Lestat, one student and one friend                          |
| Otherwise            | Two students and one friend, or one student and two friends |

After the theatre show, Lestat's first line of a sitting may remember it (the ending, the
Carta's question in the trial, the Louis outfit): `ImpostorInput.lestatEntrance`, chosen by the
UBA from [discoveries.md](discoveries.md). A one-time one is saved with the first match
committed. Guests, words and balance do not change.

So every match has at least one student and one friend. Seats go Luís (bottom), guest 1 (left),
Babi (top left), guest 2 (top right), guest 3 (right). The first round opens with "Na mesa
hoje: …" and, when he is there, a line from Lestat.

**Friends' lines.** Annie, Vic and Belly are real people. Their reactions
(`impostor/dialogues.ts`, `REACTIONS`) were reviewed by the owner (2026-12-26,
[dialogue-to-write.md](dialogue-to-write.md) §4.3): they are about the game only, no invented
memories. Their personalities (`impostor/npcStrategy.ts`, `PERSONALITIES`) stay neutral.

## Mission and rewards

| Objective (chapter, in order)                                 | Save event         |
| ------------------------------------------------------------- | ------------------ |
| Play a whole match at Babi's table                            | `impostor_partida` |
| Win at least 2 of the 3 rounds                                | `impostor_vitoria` |
| A drink with Babi at another UBA table ("Cerveja com a Babi") | `cerveja_com_babi` |

The chapter closes only with all three. The beer is the UBA's own moment
([uba-taverna.md](uba-taverna.md)); done before the chapter, it counts at once.

The first match won grants, once only:

- the item **Carta da Desconfiança** (`carta_desconfianca`, in `inventory.items`): "Concede +3
  de percepção e -2 de ingenuidade. Não protege contra homens bonitos." It is a description
  only; the game has no attributes. In the theatre's trial it opens one extra question
  ([discoveries.md](discoveries.md)), and it is never used up.
- the title **Guerreiro de Moral Duvidosa** (`guerreiro_moral_duvidosa`, see [titles.md](titles.md)).

Each match is committed **once, at its end** (`impostor/quest.ts`, `commitMatch`). Leaving in
the middle (START → Sair) saves nothing from that match, so progress is never half-written.
Matches finished earlier in the same sitting stay saved.

## Where it is

- **Chapter V.** It starts after the date chapter. While it lasts, Babi's routine places her at
  the UBA (`companions/state.ts`, `independentScene`), seated at the philosophy table. The
  vampire fan sits there too while she waits; the match itself draws its own guests.
- **Starting a match.** Interact with the philosophy table, or choose "Jogar O Impostor" in
  Babi's menu. Babi has to be at the UBA, because she is a player. Without her, the table says
  the table is waiting for her.
- **Older saves.** A save that had already started "Os conhecimentos proibidos" skips Chapter V
  (`nextChapterStep` never starts a chapter once a later one has begun). The table is still open
  there: it opens after the date (`capitulo_encontro`).

## Controls

D-pad, A and B only. No mouse, no typing.

| Moment     | Buttons                                                             |
| ---------- | ------------------------------------------------------------------- |
| Dialogue   | A or B: next                                                        |
| Your clue  | Up/down: choose, A: say it                                          |
| Vote       | D-pad: move around the table, A: vote, then Votar / Voltar          |
| Last guess | Up/down: choose the word, A: guess                                  |
| Anytime    | START (hold the triangle): leave the table (the match is not saved) |

## Screen

On a 400×240 screen:

- **Top bar.** The round (Rodada 1/3), Luís's private card in short ("Palavra: Roma" or "Você:
  impostor") and his wins.
- **The table.** Everyone sits around it at 2x, with a face-down card each.
- **Seat panels.** One panel per seat lists that player's clues (1. and 2.), the compact
  history, and the votes they got.
- **Turns.** A ▼ marks whose turn it is. Clues pop in a speech bubble.
- **Private card.** A big card flips in the middle while the table dims.
- **Reveal.** After a moment of suspense, the impostor's card flips to a "?" and everyone else
  dims.

## Code

All the logic is pure and tested, with no Phaser. The scene only draws and asks.

| File                        | What                                                                   |
| --------------------------- | ---------------------------------------------------------------------- |
| `impostor/types.ts`         | Players, phases, cards, clues, personalities                           |
| `impostor/guests.ts`        | Who sits at the table: students, friends, Lestat; their sprites        |
| `impostor/rng.ts`           | Seeded random (mulberry32): same seed, same match                      |
| `impostor/wordBank.ts`      | The words, their clues per tier, the impostor's generic clues          |
| `impostor/npcStrategy.ts`   | NPC personalities and rules: clues, suspicion, votes, last guess       |
| `impostor/engine.ts`        | `ImpostorMatch`: the match, phase by phase                             |
| `impostor/dialogues.ts`     | Every line (Babi's are the owner's, word for word) and the line picker |
| `impostor/quest.ts`         | Save: events, rewards, when the table opens, Babi's chapter placement  |
| `impostor/launch.ts`        | Scene key, input and outcome                                           |
| `scenes/ImpostorScene.ts`   | The table, over the paused UBA (`MinigameManager`)                     |
| `scenes/UbaTavernaScene.ts` | The table interaction, Babi's seat and menu entry, the dev launch      |
| `cartography/chapters.ts`   | Chapter V, `mesa_de_suspeitos`                                         |

**Phases** (`types.ts` `Phase`): `init → roles → private_card → clues_1 → clues_2 → vote →
reveal → (last_guess) → round_result`, and `match_result` after the third round. Calling an
engine method in the wrong phase throws.

### NPC behavior

There is no language model. Each NPC (Babi and every possible guest) has six values from 0 to 1 (`PERSONALITIES`):

- **deduction:** reads clues well;
- **bluff:** as impostor, blends in;
- **specificity:** as investigator, gives more revealing clues;
- **distrust:** a higher starting suspicion;
- **error:** chance of a misread or a careless clue;
- **confidence:** commits to the top suspect.

Babi is competitive, a good bluffer and hard to fool, but not infallible (deduction 0.8, bluff
0.85, error 0.1).

- **Investigators** pick one of the word's clues by tier, weighted by specificity, and never
  repeat a clue already said. Everyone leans vague (`tierWeights`): a near-giveaway
  (`especifica`) is rare, rarer still on the first pass, because the caught impostor guesses
  the word from these clues. They judge every clue against the word they know, with noise
  when their deduction is low and a rare misread. A vague innocent can look suspicious.
- **The impostor** never receives the word: its function takes only the public clues. It
  picks from the generic bank, or from other words' clues that share the themes already said
  at the table. A better bluffer picks the clues that fit best, but stays vague: a borrowed
  clue that was precise for its own word is rarely used (`BLUFF_TIER`). When caught, it
  guesses from the public clues, with a certainty capped at about one in three, so the
  investigators can still win.
- **Votes** go to the top suspect, or to the second when the NPC is hesitant and the two are
  close.

A simulation of 2,000 matches, with Luís as investigator always voting for the impostor:
the impostor is accused in ≈ 95% of rounds (ties ≈ 1%, an innocent ≈ 4%), the caught
impostor guesses the word ≈ 32% of the time, and Luís wins ≈ 65% of rounds and ≈ 71% of
matches. As impostor, Luís is caught ≈ 81% of the time, so his last guess matters.

The test `is winnable but not free` keeps that balance.

### Adding a word

Copy an entry in `WORDS` (`impostor/wordBank.ts`). Give it:

- `category` and `tags` (its themes);
- `mislead` (the themes its misleading clues point to);
- two clues per tier, of about 16 characters or fewer;
- three `guesses`: existing word ids, never a postgame one.

`unlock: 'postgame'` keeps a word for after the ending. "Afeto" is one, because it would spoil
the ending. The word bank test checks every entry, and the font test checks every character.

## Testing in the browser

```
cd frontend && npm run dev
```

- **Straight to the table:**
  `http://localhost:5173/?map=uba_taverna&impostor=1&seed=42&role=investigador`. Use
  `role=impostor` to always be the impostor, and drop `seed` for a random match. Add
  `&guests=annie,vic,lestat` (three different ids among `psicologia`, `filosofia`, `vampiro`,
  `annie`, `vic`, `belly`, `lestat`) for the same guests every match. This works in dev only,
  and the table opens even without Babi.
- **The real way:** play until the date chapter ends. BMO announces Chapter V. Go to the UBA,
  where Babi is at the table, and interact with the table or with her.
- **Tests:** `npx vitest run src/features/games/impostor`.

## Limits and ideas

- Clues are chosen from options. There is no free typing (by design: no keyboard on the
  device).
- NPCs don't talk about each other's clues beyond the reactions. A short "debate" before the
  vote, built on the suspicion tables, could come next.
- `uba/minigames.ts` (pool, dance, conversations, rumors) is untouched. The Lestat secret
  mission can reuse `ImpostorMatch` with `wordIds` and `luisRole`.
