# Be More Affection: narrative bible

The central reference for the story: premise, characters, chapters, quests and the real
stories they come from. Quests, dialogue, memories and Cartografia nodes should be checked
against this file.

- Prose is in English (like the other docs). **Every player-facing line is Brazilian
  Portuguese** and is written here exactly as it should appear in the game.
- Lines marked **[real]** come from things that actually happened, as told by the owner. Do
  not change their meaning. Everything else is fiction and can be rewritten freely.
- The ending is a spoiler and lives in [narrative-ending.md](narrative-ending.md). Nothing in
  this file reveals it, and nothing from that file may appear in early menus, quest titles,
  hints, achievements or player-visible debug tools.

## 1. Premise

BMO has learned to map the world: houses, trees, cats, and the places where the cats poop.
But some things refuse to fit on the map. Two identical objects mean different things. A
song seems to contain a person. A meal ends and something about it does not.

BMO decides this is a cartography bug and starts the **Projeto Cartografia** to investigate
these "fenômenos não classificados". It recruits the field researcher **Guerreiro Luís
Argeu**.

What the player slowly understands, and BMO understands last: the project is not mapping
territory. It is mapping relationships and meanings.

## 2. Themes and tone

**Theme:** affection is built through encounters, shared experiences, places, objects, art
and everyday life. It is never a possession, a reward or a number.

Ideas the game explores, always through play and never as a lecture:

- Ordinary experiences can become extraordinary.
- Objects and places mean something because of what happened with them.
- Affection exists in many forms, none above the others: friends, cats, art, music, lovers.
- Companionship does not require permanent proximity. Individuality and connection coexist.
- Relationships keep being built; they are never "completed".
- Not everything meaningful can be measured or classified.

**Non-hierarchy is a hard rule.** Romantic affection is not presented as superior to
friendship, art or love for animals. Nothing suggests that other relationships must shrink
for this one to exist.

**Tone:** Adventure Time first. Absurd humor, surreal fantasy, everyday life, philosophical
curiosity, tenderness, mystery. A ridiculous quest can end in something tender; a serious
conversation can end in a dumb joke. Avoid sentimentality: one honest line beats three
beautiful ones.

**Hard design rules** (already true in the code, keep them true):

- No affection points, relationship levels, approval meters, jealousy or penalties for time
  apart.
- Luís's feelings are never stated by the narration. When he reacts emotionally, the player
  picks the reaction.
- Dialogue choices never decide a romantic outcome.
- Short lines. The BMO screen is small.

## 3. Characters

### BMO: narrator, guide, and a character with its own arc

Curious, playful, naive, imaginative. Mixes computer logic with child logic. Its hypotheses
are often wrong in charming ways. Always refers to itself as "BMO".

| Stage              | BMO believes                                                  | Sounds like                                                                                    |
| ------------------ | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Early (Prólogo, I) | Everything can be identified, measured, stored and explained. | "BMO sabe onde ficam as coisas. Mas não sabe por que algumas coisas ficam dentro das pessoas." |
| Middle (II, III)   | Its categories keep failing. Things are connected.            | "BMO analisou o disco. Ele contém música. Mas parece que também contém uma pessoa."            |
| Late (IV, V)       | Meaning happens between things. Maybe it is the wrong map.    | "Toda vez que BMO adiciona uma conexão, as outras também mudam."                               |
| After the end      | Still curious. Nothing is finished.                           | "BMO terminou o projeto. Quer dizer... BMO terminou a primeira versão."                        |

More lines in this voice (use as observations, see §5):

- "O ceviche acabou. Mas alguma coisa aconteceu que não acabou junto com o ceviche."
- "BMO ficou observando Sirius por dez minutos. Sirius não fez absolutamente nada. Mesmo assim, foi muito bom. Resultado científico: inconclusivo."
- "Esta imagem ocupa poucos megabytes. Por que parece ocupar tanto espaço em vocês?"

BMO never turns into a wise narrator. Even at the end it is still collecting data.

Its arc goes through four stages, marked by a few lines spread through the chapters (never all
of its dialogue): **classification** ("Tudo deve ter uma classificação.", prologue),
**inconsistency** ("BMO revisou os registros. Ou quase todos.", end of II), **relational
curiosity** ("Os ingredientes continuam iguais. A experiência parece diferente.", end of IV;
"BMO encontrou uma conexão que não estava procurando.", end of V) and **accepting it is
incomplete** ("BMO ainda não compreende completamente. Mas BMO gostaria de continuar
investigando.", start of VI). The ending keeps it open: "BMO gostaria de continuar o projeto.
Mesmo sem saber onde ele termina." It never claims a universal explanation of affection: that
would be the Lich's posture in another form.

### Guerreiro Luís Argeu: the player

An adventurer in a world where Bauru and Rome share a map and RPG logic applies to everyday
life. Outfits are part of his personality: **Guerreiro Aventureiro** (Finn-inspired) and
**Guerreiro Vampiro Russo**. He signs his drawings as **@aragaios**, and one of them, the
Lich mural at As 40s, exists in the game.

The player decides how he explores. The story never requires him to perform a feeling.

He is a protagonist the player interprets, not a blank slate: small expressive choices (how he
answers, what he brings up, when he stays quiet) are spread through the campaign without
changing what happened. See [expression.md](expression.md).

### Princesa Babi

Not a princess to be rescued. An autonomous character who investigates how creatures
interact with their worlds: psychology, behaviour, software, philosophy, art, literature,
music. Curious, playful, affectionate, observant, sometimes overanalytical, independent,
allowed to be unsure.

- She builds elaborate theories about trivial things: "Eu tenho três teorias sobre o comportamento desse gato. Nenhuma delas explica por que ele prefere a caixa ao brinquedo que eu comprei."
- She drops a deep question and moves on: "Você acha que um lugar continua sendo o mesmo depois que alguma coisa importante acontece nele?" / "Enfim. Quer comer alguma coisa?"
- With BMO she disagrees and both are partly wrong:
  BMO: "BMO precisa descobrir quanto afeto existe neste objeto."
  Babi: "Mas por que você acha que o afeto está dentro do objeto?"
  BMO: "Porque BMO já olhou embaixo dele."
- With Luís she uses the existing companion system: she can go along, suggest activities,
  share meals, dance, listen to music, or just be reading and doing her own thing. She does
  not exist to advance his quests.

### The cats

Tocheco and Virgílio live with Luís; Sirius and Siena (Gi's cat) live at Golden Park. They are full members of
the network, not decoration. Cat observations are where BMO's science fails most happily.

### The Lich

The antagonist of the UNESP library dungeon, foreshadowed by the mural at As 40s (signature
`@aragaios` must stay). Solemn, ancient, threatening. Not a misunderstood villain who needs a
friend.

It believes that once everything is reduced to its simplest parts, nothing meaningful
remains: "Uma fotografia é matéria. Uma canção é vibração. Uma lembrança é um vestígio
condenado ao silêncio." BMO wants to classify everything; the Lich wants to dissolve
everything. The story shows the limits of both, but they are not equals: BMO can change,
the Lich wants connections to end.

BMO may answer with humor ("BMO não gostou dessa hipótese. BMO ainda está coletando dados.")
without making the Lich less scary.

The Lich **never** stands for a real person, a rival or another relationship. Its conflict is
existential and fantastical.

**Before he appears**, his way of reading the world already leaks into BMO's records: the
**Anomalias Cartográficas** ([lich.md](lich.md) §7). One small, missable moment per chapter
where something between two things goes missing (a relation on a record, a line on the sheet,
a fraction of a song, the meaning in a photo's caption) and comes back. BMO starts with "Talvez
BMO precise atualizar seus drivers." and, after the Impostor, sees a pattern; in the library a
book of stone states the Lich's method and BMO recognizes its own early one. In the chamber,
the same green, blink and sound, and BMO names what it saw: "Nenhuma dessas coisas estava
realmente desaparecendo. Eram as conexões." They only touch the presentation, never real
photos, memories or saves.

Environmental idea: the Lich denies connections, but it exists because of one: Luís drew
it. The mural can be a Cartografia node ("Uma criação") linking Luís, As 40s and the Lich.
Nobody needs to say this out loud.

## 4. Projeto Cartografia (the mechanic)

A screen opened from the adventure menu, separate from the **Mapa de Aventuras** (which stays
the geographic map). It shows nodes (people, cats, places, objects, memories, music, art,
experiences) and connections between them. It references existing systems (memories,
Catedex, locations, records) by their ids instead of copying them.

- Nodes and connections appear only for **configured meaningful events**, never for
  repetitive actions.
- Connection labels, never weights: "Um lugar compartilhado", "Uma lembrança", "Um presente",
  "Uma experiência", "Uma descoberta", "Uma companhia", "Uma criação".
- No completion percentage, no "x of y", no hint of how many nodes are hidden.
- Directional navigation between neighbouring nodes, A to open, B to go back. A list mode for
  accessibility. Stable layout: new nodes never reshuffle the graph.

### Stages

| Stage                   | What the player sees                                                                                      | BMO's reading                                                       |
| ----------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 1. Registros            | Isolated, unlabelled nodes ("Registro"). Labels: "Registros", "Fenômenos observados", "Hipóteses de BMO". | Lab database. Enough data will explain everything.                  |
| 2. Conexões inesperadas | Dashed lines appear between nodes. "Nova conexão identificada!"                                           | **Wrong on purpose:** BMO thinks everything passes through one hub. |
| 3. Interdependência     | Solid lines, cross-links between clusters. Old nodes gain new meanings.                                   | "Talvez BMO esteja tentando fazer o tipo errado de mapa."           |
| 4. (spoiler)            | See [narrative-ending.md](narrative-ending.md).                                                           |                                                                     |

The stage 2 mockup has Babi as the hub of every line. Keep it, as BMO's naive hypothesis.
Stage 3 must break it visibly, with links that do not touch her (Sirius ↔ Cabaret, Luís ↔
Roma), and BMO should notice: "BMO achava que tudo passava por um lugar só. Estava errado."

The name the project eventually gets is never shown before the ending.

**Hipóteses Cartográficas** ([cartography.md](cartography.md)): from Chapter II on, BMO asks
Luís to draw some connections himself. There is no right answer; BMO is curious, never judging.
It prepares the network of the Lich's chamber: the lines Luís drew come back there to be
restored.

## 5. Narrative rules for the game

- Semi-open: chapters are milestones, not a corridor. Places and activities can be done in
  any order.
- The main story needs only a few milestones. Optional discoveries enrich the network but are
  never required.
- BMO does not interrupt after every discovery. Non-essential observations go to a queue
  ("BMO tem 2 observações novas") and are read in the Cartografia.
- Important scenes never start during a minigame or an open menu.
- Some objects are just fun. Not everything is a romantic symbol.
- Never invent real memories. Missing personal details use placeholders until the owner
  provides them.
- Nothing in the story erases real progress, photos or memories. Any "loss" (the Lich) is
  fictional and reversible.
- Important scenes can be replayed later from the memory or Cartografia screens.

## 6. Chapters

**Status:** Chapters I–VI and the ending are implemented (see [cartography.md](cartography.md),
"Chapters", and [lich.md](lich.md) §2.4). "O que não cabe em um mapa" has no chapter card of
its own: it is the aftermath after the Lich (the Cartografia becomes the Rede de Afetos), then
the final message, and Chapter VI closes after them with BMO's post-game lines. Chapter V (O
Impostor do UBA, [impostor.md](impostor.md)) was added later: the dungeon chapter moved one
number up.

| Chapter                                | Milestone that closes it (configurable)                                                 | Main places                     |
| -------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------- |
| Prólogo: Um dia perfeitamente normal   | First phenomenon registered, Luís leaves the apartment.                                 | Residencial Up Club             |
| I: Uma cartografia incompleta          | Luís meets Babi; a few nodes from different systems.                                    | Town, Golden Park               |
| II: As pequenas coisas extraordinárias | First connections (stage 2): a record, a cat, a dance.                                  | Golden Park, UBA                |
| III: Uma cidade dentro de outra        | "Consumir com cautela" (§8) or another Villa Borghese milestone.                        | Villa Borghese                  |
| IV: Uma receita para dois              | A date at the Peruvian restaurant, a recipe, a meal cooked and shared with Babi.        | Restaurante Peruano             |
| V: Uma mesa de suspeitos               | A whole match of O Impostor do UBA, a match won (2 of 3 rounds), then a beer with Babi. | UBA Taverna                     |
| VI: Os conhecimentos proibidos         | The Lich is resolved (`lich_resolvido`), after the final message.                       | UNESP, As 40s, library, dungeon |
| (end of VI) O que não cabe em um mapa  | BMO re-reads everything; the Cartografia changes (spoiler).                             | The library, after the dungeon  |
| Epílogo                                | See [narrative-ending.md](narrative-ending.md).                                         |                                 |

## 7. Prólogo: Um dia perfeitamente normal

**Status:** implemented (see [cartography.md](cartography.md)). The balcony observation stays
generic: the game has no day and night cycle (owner decision, 2026-12-17).

The first quest. It teaches the controls through things the apartment already has, with BMO
turning each one into "research". Every step after the opening dialogue is optional except
registering the first phenomenon.

**Start.** A new adventure starts in **Luís's apartment, in bed** (today it starts in the
overworld, outside the building: this changes). Calm room, cats napping. The player can move
right away. No long opening cutscene.

**BMO's problem.** After the player gets up (or a few seconds of walking), BMO calls:

> BMO: "Luís! Luís! Acorde!"
> BMO: "BMO encontrou um problema muito sério."
> BMO: "BMO estava fazendo um mapa do mundo."
> BMO: "BMO colocou as casas, as árvores, os gatos e até os lugares onde os gatos fazem cocô."
> BMO: "Mas ainda estão faltando coisas."

| Choice                                  | BMO                                                                                |
| --------------------------------------- | ---------------------------------------------------------------------------------- |
| "Que coisas?"                           | "É exatamente isso que BMO quer saber!"                                            |
| "Você esqueceu algum lugar?"            | "BMO nunca esquece lugares. BMO conferiu três vezes. E uma quarta, por segurança." |
| "Por que você mapeou o cocô dos gatos?" | "Ciência, Luís. Ciência não escolhe o que mapeia."                                 |

> BMO: "Existem lugares que parecem maiores por dentro."
> BMO: "Existem objetos que parecem guardar coisas que não estão neles."
> BMO: "E existem coisas que continuam acontecendo mesmo depois de terem acabado."
> BMO: "BMO acha que isso é um problema de cartografia."
> BMO: "Você pode ajudar BMO a investigar?"

| Choice                      | BMO                                                                            |
| --------------------------- | ------------------------------------------------------------------------------ |
| "Vamos investigar!"         | "EBA! BMO sabia que podia contar com um guerreiro!"                            |
| "Isso parece estranho."     | "Muito estranho. Por isso BMO precisa de um guerreiro."                        |
| "BMO, você precisa dormir." | "BMO dormiu ontem. Durante o sono, BMO teve mais perguntas. Vamos investigar!" |

All three lead on.

**Activation.** A short interface animation:

> PROJETO CARTOGRAFIA
> Status: experimental
> Objetivo: investigar fenômenos não classificados.
> Pesquisador responsável: BMO
> Pesquisador de campo: Guerreiro Luís Argeu

"Projeto Cartografia" appears in the adventure menu. Quest **"Uma cartografia incompleta"**
starts with the objective **"Investigue algo incomum em seu apartamento."**

**The first phenomenon: the cats.** Small and funny on purpose; the mirror photo, the
guitar recording and other emotional memories stay available but BMO never points at them in
the prologue.

The trigger: Luís sits on the sofa (`luis_sofa`) and the cats come closer (this already
happens), or he pets Tocheco or Virgílio.

> BMO: "Espera. Os gatos vieram até você."
> BMO: "Não tinha comida. Não tinha caixa. Não tinha nenhum motivo."
> BMO: "BMO não consegue explicar isso."
> **Novo fenômeno registrado!**

Node: **"Fenômeno 001: atração felina inexplicável"**, linked to the Catedex entry of the cat.
This is also how the player meets the Catedex.

**Optional "research" around the apartment** (teaches a mechanic each; BMO comments once, as a
queued observation, never blocking):

| Interaction             | Mechanic taught            | BMO observation                                                                                   |
| ----------------------- | -------------------------- | ------------------------------------------------------------------------------------------------- |
| `luis_wardrobe` / START | Outfits and accessories    | "BMO notou que você mudou de roupa. Os gatos não notaram. Hipótese: gatos não ligam para moda."   |
| `cat_food_bowl`         | Interacting with A         | "Os gatos correram até a tigela. Esse fenômeno BMO consegue explicar. Chama-se fome."             |
| `luis_fridge`           | Inventory grid             | (none: the wine warning is a seed for Chapter III, let it be found on its own)                    |
| `luis_balcony`          | Day and night              | "Lá fora está [dia/noite]. BMO confirmou no relógio. Pelo menos isso está no lugar certo."        |
| Front door              | Leaving, Mapa de Aventuras | "BMO detectou leituras estranhas em vários lugares da cidade. BMO marcou no mapa. Mais ou menos." |

**Leaving.** Opening the front door closes the prologue. Outside, the Mapa de Aventuras works
as today. Optional hint from BMO, never a forced route: "A Princesa Babi mora no Golden Park.
Ela investiga coisas estranhas também. Talvez ela tenha dados."

## 8. Quest: "Consumir com cautela" (Chapter III)

A night at the Villa Borghese, from a real story. The theme without a speech: affection is
also staying when things get ugly.

**Real story [real]:** In Rome, at the Villa Borghese, Babi and Luís bought wine at a stand
across the street. The man at the stand recognised a Brazilian song; Luís knew it, Babi did
not (nobody remembers which song now). Then Luís got sick from the wine and was embarrassed.
Babi said "que nojoooo, Luís", joking, and told him it was all right. Afterwards they went to
the Goethe monument, talked and listened to music, including "Lover, You Should've Come Over".

**Seeds already in the game:** the fridge wine ("Vinho — consumir com cautela, especialmente
em território italiano."), and the memory "Aos pés de Goethe" (`goethe_statue`).

**Requires:** Babi accompanying Luís (companion system). The stand only opens with her.

**Status:** implemented (see [cartography.md](cartography.md), "Story scenes"). Differences from
the table below: the toast and the incident happen at the stand (no bench), and the quest starts
when Luís talks to the vendor alone after Babi's call, or directly when he comes with her. Not
yet: the "Um aviso ignorado" connection and the Lover line at Golden Park.

| #   | Moment                                                                                                                                 | Where                                                    |
| --- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| 1   | A wine stand with a vendor (same pattern as the ice cream cart). He hums a Brazilian song. Luís can sing along; Babi does not know it. | In the Villa Borghese, the middle of the Piazza di Siena |
| 2   | They buy wine and sit on a bench (existing "Sentar juntos"). Toast choice.                                                             | A bench in the Villa                                     |
| 3   | Luís gets sick, off-screen. The player picks his reaction. Babi: "Que nojoooo, Luís!" then "Tá tudo bem."                              | Villa                                                    |
| 4   | Babi: "Vem, vamos sentar lá no Goethe."                                                                                                | Villa → Goethe monument                                  |
| 5   | They sit and talk while "Lover, You Should've Come Over" plays (owner's local file). The memory "Aos pés de Goethe" is discovered.     | Goethe monument                                          |

**Lines (draft):**

- Vendor (fiction): "Vinho da casa. A casa é aquela tenda."
- Vendor, hearing them speak Portuguese (fiction): "Brasiliani? Conosco questa!"
- Babi: "…Eu não conheço essa música." / "Como é que um italiano numa tenda conhece e eu não?"
- BMO: "BMO tentou identificar a música." / "Nenhum resultado." / "Só o Guerreiro Luís e o moço da tenda sabem qual é."
- Toast choices: "Saúde!" / "Ao Goethe!" / "Esse vinho tem gosto de tenda."
- Luís's reaction (player picks): "…" / "Isso não aconteceu." / "A culpa é da tenda."
- Babi **[real]**: "Que nojoooo, Luís!" then, after a short pause: "Tá tudo bem." **[real, owner may add her own words here]**
- BMO: "BMO registrou o evento." / "Classificação: nojento." / "Mas a Princesa Babi não foi embora." / "BMO não sabe em que pasta colocar isso."

**Care:** he was really embarrassed. The joke is with him, not at him. The "nojo" is one line;
"Tá tudo bem" gets the space and the last word. The incident is never graphic (screen wobble,
green tint, a bush, fade to black, a comic sound). After the quest, at most one callback each:
the vendor ("Hoje com moderação, guerreiro?") and the fridge wine ("Vinho. Você sabe o que
fez.").

**Cartografia:**

- Nodes: "Uma música sem nome" (BMO: "Registro incompleto. Mesmo assim, registrado."), "O vinho
  da tenda" (Uma experiência), "Aos pés de Goethe" (existing memory).
- All three link to Villa Borghese, Luís and Babi.
- "Lover, You Should've Come Over" links the Goethe memory to Babi's record shelf at Golden Park
  and to the rhythm game. Playing that record at Golden Park after the quest: "BMO já ouviu essa
  música antes. Num lugar com um homem de pedra."
- If the fridge wine was read before: extra connection "Um aviso ignorado".

## 9. Story bank

Real stories told by the owner, and where they live. Add new ones here first, then design the
quest.

| Story                                                   | Status           | Where in the game                          |
| ------------------------------------------------------- | ---------------- | ------------------------------------------ |
| Wine at the Villa Borghese, the song, Luís sick, Goethe | Implemented (§8) | Chapter III, "Consumir com cautela"        |
| Date at the Peruvian restaurant                         | Memory exists    | Restaurante Peruano, `peruvian_date_table` |
| A night at the UBA, cheek to cheek                      | Memory exists    | UBA Taverna, `uba_outdoor_trees`           |
| Luís singing "All Gummed Up Inside"                     | Memory exists    | Luís's guitar and shower                   |
| The mirror photo                                        | Memory exists    | Luís's mirror                              |
| The Klimt fan ("O Beijo"), the Cabaret record           | Memory exists    | Golden Park                                |
| The Villa Borghese map sign ("Pianta generale")         | Memory exists    | Villa Borghese entrance                    |
| The sorvete de flocos and "as pintinhas do rosto dela"  | Scene exists     | Ice cream cart near the UBA                |
| "Quão bêbado você está?" / "67%"                        | Implemented      | UBA Taverna, after a drink                 |
| Luís's carbonara with lots of bacon                     | Implemented      | Shared meal at home (carbonara recipe)     |
| Luís: "I've had few dates in my life"                   | Implemented      | Restaurante Peruano, the date table        |
| "Preciso me mexer, vou dar uma volta" / "Vai lá, Lui"   | Implemented      | UBA Taverna, companion menu                |
| Babi pulls the hairs on Luís's leg on the sofa          | Designed (§9.5)  | Luís's sofa, during Babi's visit           |
| World Cup game, first kiss, "eu ia te chamar agora"     | Designed (§9.6)  | Chapter I hook; Golden Park memory         |
| The UBA photo by PT                                     | Designed (§9.7)  | UBA memory                                 |
| Klimt fan from Italy, Cabaret record as a gift          | Designed (§9.8)  | Golden Park, Luís's TV                     |
| The cats' real habits                                   | Designed (§9.9)  | Catedex, both apartments                   |
| Adventure Time, the recording                           | Designed (§9.10) | Luís's guitar and shower                   |
| Evenings at Luís's place                                | Designed (§9.11) | Luís's TV and sofa                         |
| The Lich mural and As 40s                               | Designed (§9.12) | UNESP, Chapter VI                          |
| The freckles and the sorvete de flocos                  | Designed (§9.13) | Ice cream cart                             |
| "Sei lá, ai"                                            | Designed (§9.14) | Recurring dialogue choice                  |
| Trains, Minecraft maps, the underground                 | Designed (§9.15) | Prologue, Chapter VI, fast travel          |
| First time holding hands                                | Designed (§9.16) | Luís's sofa, during Babi's visit           |

### 9.1 The 67% joke [real]

At the UBA they always ask each other "Quão bêbado você está?" and the answer is always
"67%". An inside joke.

It is the perfect counterpoint to BMO, who spends the game trying to measure what cannot be
measured: the only number in a game with no numbers is a joke.

- **At the UBA**, after "Pedir uma bebida" with Babi (once per visit, not every drink):
  - Babi: "Quão bêbado você está?" Luís's three choices all say **"67%"**.
  - Luís's menu gains "Quão bêbada você está?" Babi: "67%."
  - BMO (queued observation, first time only): "BMO mediu também. Deu 67%." / "BMO não sabe
    como vocês fazem isso."
- **Cartografia:** node "67%" (Uma piada interna), linked to UBA Taverna, Luís and Babi.
- **Callback in BMO's review** (the aftermath after the Lich, end of Chapter VI; not in the
  game yet): "BMO tentou medir tudo durante o projeto inteiro." / "O único número que
  funcionou foi 67%."
- Never used outside the UBA and that one callback, so it stays theirs.

### 9.2 The carbonara [real]

Luís always cooks carbonara for Babi, with a lot of bacon (he loves bacon), and always says it
did not turn out that good. Babi always thanks him and says it was very good. She is not a
big fan of pasta, but she likes eating his carbonara.

This is the draft's Chapter II idea ("a meal can mean more than the food") happening for
real, so it needs almost no fiction.

**Already in the game:** the secret recipe "Spaghetti alla Carbonara" (found at the Villa
Borghese, cooked at Luís's or Babi's apartment, `narrative: { sharedMeal: true }`), the shared
meal flow ("Quer jantar comigo?" → "Eu que fiz!"), and the Babi line hook `carbonara_found`.

**The joke with the recipe:** the recipe page is the strict Roman one (guanciale, "Em Roma, a
carbonara não leva creme de leite"). In the ingredient step, **bacon** can be offered. Taking
it is not a mistake: the dish becomes **"Carbonara do Guerreiro"**, and BMO notes: "BMO contou
o bacon. Depois BMO parou de contar." (A cooking change: to be decided when implementing.)

**The shared meal, when the dish is carbonara:**

- Luís: "Eu que fiz!", then the player picks: "Não ficou tão bom." **[real habit]** / "Coloquei
  bacon extra." / "…"
- Babi: "Obrigada! Ficou muito bom." **[real]**
- BMO (queued observation): "A Princesa Babi não é muito fã de massa. BMO verificou." / "Mas
  ela comeu tudo." / "BMO acha que o ingrediente principal não estava na receita."
  (Luís knows she is not a pasta fan, so the line reveals nothing new: it is a shared joke.)

**Cartografia:** node "A carbonara do Luís" (Uma experiência), linking Luís, Babi, the
apartment where it was cooked, and the Villa Borghese (where the recipe was found): a Roman
recipe that became a home dish.

### 9.3 "Few dates" at the Peruvian restaurant [real]

At the restaurant, Luís said he had had few dates in his life.

At the date table ("Mesa especial"), while both are seated, it becomes one of the player's
choices, never a forced line: "Eu tive poucos dates na vida." Babi: **"Nós podemos ter muitos
dates!"** [real, owner's wording]. It sits right before the memory "Visão de um date com o
Luís", which is the same moment seen through her eyes.

Quietly, this line echoes the ending's invitation. Do not point at it.

**Status:** implemented as an option of the expressive moment `peru_mesa` (the "Conversar" after
the date conversation), next to three others; see [expression.md](expression.md).

### 9.4 "Vai lá, Lui" at the UBA [real]

At the UBA, Luís sometimes says "preciso me mexer, vou dar uma volta", and Babi says "vai lá,
Lui".

This is the theme "companionship does not require permanent proximity" in two lines, and it
fits the companion system as it is (Babi waiting or going independent).

- When Babi is with Luís at the UBA, his menu gains **"Preciso me mexer, vou dar uma volta."**
- Babi: **"Vai lá, Lui."** She stays and does her own thing in the tavern (independent mode,
  one of her UBA spots); she does not wait idle for him.
- BMO (queued observation, first time only): "Luís foi dar uma volta. A Princesa Babi ficou." /
  "BMO verificou: nada quebrou." / "Hipótese: estar junto não é a mesma coisa que estar perto."
- Cartografia: connection Luís ↔ Babi labelled "Uma companhia", with that BMO note.

"Lui" is Babi's nickname for him. Use it only in intimate or everyday lines like this one;
"Guerreiro" stays for playful and adventure lines.

### 9.5 The sofa at Luís's apartment [real]

When they are on Luís's sofa, Babi pulls the little hairs on his leg.

- During a visit, when Luís sits on the sofa next to Babi (`luis_sofa`, she already sits beside
  him), after a few seconds: narration **"_Babi puxa os pelinhos da perna de Luís._"**, a "!"
  emote over Luís and a tiny sound. Not every time: occasional, like the cats' idle actions.
- Optional reaction (player picks, only the first time): "Ai!" / "…" / "De novo?"
- No BMO comment. Some moments do not need to be researched.

### 9.6 How it started [real]

They study at the same university, but they only started talking when Luís came to Babi's
place after a World Cup game. They got drunk and kissed. Afterwards he was embarrassed. Babi
called him to talk, and he said he was about to call her at that very moment.

- **Chapter I hook.** When Luís leaves the apartment for the first time, BMO: "Luís! A
  Princesa Babi está chamando." Player choices: **"Eu ia te chamar agora mesmo!"** [real] /
  "Atender" / "Sei lá, ai." All lead to her invitation to Golden Park. This is how Babi enters
  the story: she calls him, the way it really began.
- **The first kiss** [real]. There is no memory of the game itself (no photo, no object).
  Instead, one of Babi's lines when Luís talks to her at Golden Park (`BABI_TALK` in
  `babi/content.ts`): "Aqui foi nosso primeiro beijo, lembra? Depois do jogo da Copa." Luís
  answers "Acho que lembro mais que você! :D".

### 9.7 The UBA night photo [real]

"Uma noite no UBA" (cheek to cheek) was taken at a friend's birthday by their friend PT, with a
digital camera. They kissed, drank; "foi normal". That is the point: an ordinary night that
someone happened to photograph.

- Change the memory reveal at `uba_outdoor_trees` so BMO says, after the photo: "Foi uma noite
  normal." / "Mesmo assim, alguém guardou."
- **PT as an NPC with a digital camera** at the UBA is possible only if PT agrees (see §10).

### 9.8 The Klimt fan and the Cabaret record [real]

- The **Klimt fan**: Luís brought it from his trip to Italy. Cartografia: "Um presente" linking
  the fan, Roma/Villa Borghese and Golden Park.
- The **Cabaret record**: his birthday gift to Babi. Cabaret is her second favourite musical,
  and they watched it together at his place. Cartografia: "Um presente" (record ↔ Luís ↔ Babi)
  and "Uma experiência" (record ↔ Luís's TV).
- Luís's TV gains a "Cabaret" program; watching it with Babi on the sofa (the prepared shared
  TV hook) links to the record.

### 9.9 The cats [real]

Add to the Catedex (some are already there, keep them consistent):

- **Sirius** wants to play and scratches everyone (already: "Agitado e serelepe",
  "arranha e arranca pedaço"). **Luís keeps trying to make friends with him.** Repeated
  "Brincar" with Sirius: each attempt gets a different line ("Sirius aceitou a brincadeira. E a
  sua mão." / "Luís tentou de novo. Sirius também."), BMO: "Sirius ainda não decidiu. Luís
  também não desistiu." No counter, no success state: the trying is the relationship.
- **Virgílio** meows a lot asking for affection but moves away when you go to pet him; sometimes
  he climbs on Babi. (Fits "Muito assustado" / "Carente".) Petting: he walks away; sitting
  still on the sofa: sometimes he climbs on Luís (or on Babi, during her visit).
- **Tocheco** sleeps on top of Babi's head and Luís's. When Luís lies in bed (`luis_bed`), Tocheco
  can curl up on his head instead of at his feet; during Babi's visit, on hers. Catedex: "Dorme
  em cima da cabeça das pessoas. Prefere cabeças."
- **Siena** is Gi's cat (already in the game).

### 9.10 Adventure Time and "All Gummed Up Inside" [real]

Luís showed Babi Adventure Time; BMO, the narrator, exists because of that. Cartografia:
"Hora de Aventura" (Uma descoberta), Luís → Babi, and BMO itself as a node late in the game
("BMO também está na rede?").

Once Babi was sad because Luís was not calling her often, and she listened to "All Gummed Up
Inside" a lot. Later he told her he had a recording of himself singing it from years before; it
took him a while to find it, and she thinks it is the most beautiful thing in the world.

- The memory at `luis_guitar` / `luis_shower` (the real recording) keeps its place. Possible
  BMO line after it: "Essa gravação ficou guardada por anos." / "Alguém procurou até achar."
- **The sad period is context, not a scene.** It is not shown or mentioned in the game unless
  the owner decides otherwise (see §10).

### 9.11 Evenings at Luís's place [real]

They watch music videos, Adventure Time, The Vampire Diaries; they talk about psychoanalysis,
gossip about friends, talk about professors.

- Luís's TV: "Videoclipes" exists; add "Hora de Aventura" and "Diário de um Vampiro" (the
  Vampire outfit gets a line there, like "Entrevista com o Vampiro").
- Sofa with Babi, "Conversar": topics as choices, with short generic lines (never real gossip
  or real names): "Psicanálise" / "Fofoca" / "Professores". Lines **to be written by the
  owner** (see dialogue-to-write.md).

### 9.12 The Lich mural [real]

Luís painted it on the wall of As 40s, on a proposal from the psychology students' union
(centro acadêmico de psicologia). There are other drawings by him there, original ones and
Adventure Time ones, and drawings by other people.

- As 40s can show more of his drawings (each "Uma criação" in the Cartografia) and other
  people's drawings (no names unless provided).
- Babi studies psychology: the mural connects his art to her course's space. Cartografia: As 40s
  ↔ Luís ("Uma criação") ↔ Babi ("Um lugar compartilhado").
- For Chapter VI: the antagonist was born from a community invitation. The Lich wants to
  dissolve connections, but its own origin is a wall full of people drawing together.

### 9.13 The freckles [real]

Babi hates the freckles on her face. Luís said he liked them and that they reminded him of
sorvete de flocos, his favourite flavour. (The ice cream cart already says "Para combinar com
as pintinhas do rosto dela.")

This is the mirror of the wine and the first kiss: there, Babi tells him it is all right; here,
he does it for her. Care goes both ways. Keep this balance in new scenes: Luís is not only the
one who gets embarrassed.

- Cartografia: "Pintinhas" node (Uma lembrança), linking the ice cream cart, Luís and Babi.
  BMO: "BMO comparou as pintinhas com o sorvete." / "Luís tinha razão."

### 9.14 Luís's "sei lá, ai" [real]

Luís says "sei lá, ai" and waves his arms. It is cute.

- A **recurring choice** in Luís's dialogue menus (where it fits, not everywhere), with a small
  arm-waving animation or emote. It is his signature non-answer, picked by the player.
- BMO may learn it late in the game: "BMO não sabe explicar. Sei lá, ai."

### 9.15 Trains, Minecraft maps, the underground [real]

Luís loves trains, builds maps and trains in Minecraft, and loves the underground.

- **Prologue**: this is why BMO picks him. BMO: "BMO sabe que você gosta de fazer mapas. Eles têm até trens." /
  "Você é a pessoa mais qualificada da cidade." (Add to §7, BMO's problem.)
- **Chapter VI**: the way into the Biblioteca dos Conhecimentos Proibidos can be an old
  underground line beneath the library: a forgotten platform, a train that only runs one way.
- Fast travel on the Mapa de Aventuras could show a little train.

### 9.16 Holding hands [real]

One of the first times they held hands was at Luís's apartment. **Not in the game** (the owner
decided on 2026-12-17 to leave it out).

## 10. Open questions

- **Other people in the network.** Friends from the UBA or other people dear to Luís could be
  nodes (only with their consent). It would show non-exclusivity better than any line.
- **PT and other friends as NPCs** (§9.7): only with their consent, and with the name they
  choose.
- **The sad period** (§9.10): kept out of the game for now. The owner decides.
- **Babi's favourite musical** (Cabaret is the second): could be another record on her shelf.
- **Stories still to collect:** the restaurant date itself, and anything about Rome beyond the
  Villa Borghese night.
