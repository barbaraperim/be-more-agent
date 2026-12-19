# Luís's expressive agency

Small choices about **how** Luís takes part in a scene, never **what** happens in it. The real
memories, Babi's place in them, the Cartografia arc, the Lich and the ending stay exactly as they
are. The player chooses how Luís reacts, what he talks about, and when he says nothing.

- **Narrative agency** (changing the main events): not touched. The Théâtre des Vampires keeps
  its three endings; nothing here feeds the trial.
- **Expressive agency** (how the protagonist reacts, talks, starts things): this document.

| What                   | Where                                                            |
| ---------------------- | ---------------------------------------------------------------- |
| Every line, as data    | `frontend/src/features/games/expression/content.ts`              |
| Rules (pure, tested)   | `expression/model.ts`, `expression/expression.test.ts`           |
| Playing a moment       | `ExplorationScene.expressive()`, `topicMenu()`, `playCallback()` |
| Hook into Babi's lines | `companions/dialogue.ts` (`DialogueHook.moment`)                 |

## Rules (keep them true)

- No personality meter, affection meter, morality, relationship score, approval or disapproval.
  No global tally of any kind: the only "count" is Lestat's, inside one conversation, and it is
  never saved.
- Every option is legitimate. No option is labelled (romantic, funny, sceptical...), coloured
  or marked as better. A test rejects tone words and numbers in labels.
- Each option gets its own reaction (a test checks that no two options of a moment react the
  same way).
- Choices return to the main flow. None blocks a quest, locks content or changes difficulty.
- Romantic options are never required. Silence is always allowed, never punished.
- Lines never attribute feelings, opinions or events to the real Luís: options are ways the
  player may play the character. Babi's reactions are fiction in her known voice (psychology,
  theories, playful teasing), never invented memories.
- The final question never appears here, and no option accepts or refuses anything.

## The structure of a moment

```ts
{
  id: 'villa_goethe',          // stable: saves may refer to it
  speaker: 'Princesa Babi',    // says the plain-string lines
  prompt: ['Você sabia que existe uma estátua do Goethe...?'],
  options: [{ id: 'vinho', label: '...', reply: ['...'], when?, tag? }, ...],  // 2–4 on screen
  after?: [...],               // common way back to the flow
  onCancel: 'cancel' | 'silence',
  silence?: [...],
  once?: true,
  persist?: true,              // only if a callback reads it
}
```

1. The NPC's observation or question (the last line stays on screen while choosing).
2. Two to four options (`when` hides options whose conditions do not hold).
3. The specific reaction (`reply`; `{ speaker, text }` lines let BMO or a student cut in).
4. `after`, then the scene goes on.

**B / START.** `cancel` (optional talks): nothing is said and **nothing is recorded**. `silence`
(a moment inside a flow): Luís says nothing, `silence` plays, the flow continues.

**What is saved** (no migration needed, old saves load unchanged):

- `narrative.completed.expr_<moment>`: the moment was played (for `once` and for BMO's dot).
  Not the option.
- `narrative.decisions.expr_<moment>`: the option, **only** for `persist` moments (three).
- `narrative.completed.cb_<callback>`: a callback was said (each is said once).

A `gameplay` event `expression.chosen` (`momentId`, `optionId` or null) is emitted for each
answered moment.

## Conversations Luís starts

- **BMO's menu → "Conversar"** (speech-bubble icon). A red dot means BMO has a question of its
  own (`asks`), never a popup: Luís answers when he wants. Topics:
  - "BMO quer atualizar seu registro" (main skill; persisted)
  - "BMO tem uma pergunta sobre bebidas" (after the wine, a 67% or a beer with Babi)
  - "BMO quer relatar um incidente" (Sirius; after Sirius is in the Catedex; persisted)
  - "Tenho uma pergunta, BMO." (Luís asks: dreams, favourite cat, what is inside BMO, the map)
  - "Mostrar uma coisa ao BMO" (one option per item in BMO's "Itens"; a reaction per item,
    `SHOW_BMO.reactions`, and a fallback)
  - "Nada, só ficar junto um pouco." (BMO: "BMO também gosta de ficar junto." / "..." / "BMO não registrou nada. Foi de propósito.")
- **Babi's menu → "Puxar assunto"** (after "Conversar", in every scene where she is):
  "Tenho uma teoria.", "Me explica algo absurdo de psicologia.", "Preciso da sua opinião.",
  "Encontrei algo estranho.", "O que a gente faz agora?" (only at either apartment), "Puxar
  um assunto sobre a Villa" (only in the Villa Borghese), "Nada. Só puxei assunto."

Both menus end with "Deixa pra lá".

## Moments inside existing scenes

| Moment                               | Where / when                                                                       | Notes                                                                                     |
| ------------------------------------ | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `villa_goethe`                       | "Conversar" with Babi next to the Goethe statue, once (hook `villa_goethe_statue`) | The brief's lines; persisted (`vinho` callback)                                           |
| `villa_assunto`                      | "Puxar assunto" in the Villa: art, Rome, wine, Goethe the vampire                  | Wine option changes after "Consumir com cautela"                                          |
| `peru_chef`                          | The chef's first meeting, after his introduction                                   | The brief's lines; B = silence                                                            |
| `peru_mesa`                          | Date table, the "Conversar" after the owner's date talk                            | "Eu tive poucos dates na vida." → **[real]** "Nós podemos ter muitos dates!" (bible §9.3) |
| `refeicao_apresentar`                | Sharing a meal (not the carbonara): how Luís presents the dish                     | Babi's own answer still follows                                                           |
| `sofa_conversa`                      | Golden Park sofa, seated with Babi: "Conversar"                                    | Includes "(Ficar em silêncio)"                                                            |
| `uba_mesa`                           | First "Conversar" at a students' table in a UBA visit                              | Philosophy, engineering, psychology students                                              |
| `biblioteca_proibidos`               | The library's old archive shelf, first time                                        | The brief's lines                                                                         |
| `teatro_lestat_funeral`, `_aplausos` | Théâtre, the **third** talk with Lestat in a visit (the owner's two come first)    | In-scene callback, below                                                                  |

Not interrupted on purpose: minigames, combat, the Goethe night itself, the wine incident, the
memories, the Lich and the ending.

## Callbacks

| Callback                 | Condition                                    | Where it plays                                                                                                                 |
| ------------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `decisoes_questionaveis` | Registro: "Tomar decisões questionáveis."    | Dungeon, reading the riddle inscription (`enigmas`)                                                                            |
| `goethe_vinho`           | Villa: "O que será que ele achava de vinho?" | Library, reading "Goethe em Roma: um Guia Não Autorizado" (Literatura)                                                         |
| `sirius_flagrante`       | Incidente: "Ele é inocente."                 | The next time Sirius scratches Luís                                                                                            |
| Lestat (in scene)        | Both answers of that talk were dramatic      | Right after, same talk: "Mon cher, você possui um talento natural para transformar inconveniências em tragédias." Never saved. |

## Add a moment

1. Write it in `expression/content.ts` (in the right list): stable ids, short labels (a test
   caps them at 42 characters), a `reply` for every option, `onCancel`.
2. Play it: `await this.expressive('id')` in the scene, or add a `Topic` (Luís starts it), or a
   `DialogueHook` with `moment: 'id'` (Babi's "Conversar").
3. Only if a later scene will refer to it: `persist: true` and a `Callback` in `CALLBACKS`
   (a test checks both sides match). Play it with `await this.playCallback(CALLBACKS.x)`.
4. Run `npm test` in `frontend/`.

## For the owner to personalise

All lines here are fiction written by the game except the two marked [real] (the "few dates"
exchange). Worth a look, in `expression/content.ts`:

- Babi's reactions in "Puxar assunto", on the sofa and at the date table: they borrow her known
  voice (psychology, "quarenta sessões", "marquinhas de amor", "excelente atividade",
  "Beware") but are not things she said.
- The sofa topics (`sofa_conversa`): the bible's "Psicanálise / Fofoca / Professores" lines are
  still hers to write (dialogue-to-write.md §4).
- Annie and other real friends got no new lines: their reactions should come from the owner.
- Playtest: the frequency (about twenty moments) and whether any option feels like the "right"
  one.
