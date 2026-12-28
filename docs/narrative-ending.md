# Be More Affection: the ending (SPOILER, developer only)

Nothing in this file may appear in early menus, quest titles, hints, achievement names,
loading screens or player-visible debug tools. The main bible is
[narrative-bible.md](narrative-bible.md).

**The final message is written by the owner.** This file holds only the structure and the
fixed questions. Do not draft or "improve" the message itself.

## O que não cabe em um mapa (the end of Chapter VI)

In the game this has no chapter card: it is the aftermath after the Lich, in the library, and
Chapter VI closes after the message ([lich.md](lich.md) §2.4).

The name is revealed during the fight, not after it: in Lich Phase III ([lich.md](lich.md)
§2.2) BMO links the nodes Luís found ("Guerreiro! BMO descobriu uma coisa!", "BMO estava
tentando fazer um mapa de lugares...", "Mas BMO encontrou outra coisa.") and the Projeto
Cartografia becomes the **Rede de Afetos** ("Não é um mapa.", "É uma rede.", "A Rede de
Afetos!"): same nodes, same connections, no reset, no separate graph. Only what the player
actually found is shown.

After the chamber, in the library: Babi's quiet line, then BMO closes its arc ("Projeto
Cartografia concluído!", "Ou talvez não.", … "Talvez afeto seja algo que acontece entre as
coisas. E entre as pessoas.", "BMO gostaria de continuar o projeto. Mesmo sem saber onde ele
termina."), with a few lines more when Luís drew connections himself (Hipóteses
Cartográficas).

The lines live in the code, which is the reference: `NETWORK_TEXT` in `lich/network.ts` (the
reveal) and `ENDING_TEXT` in `ending/ending.ts` (the aftermath and the epilogue). An earlier
draft of this section had BMO reveal the name in a conversation after the Lich; the game
follows lich.md instead (QA, 2026-12-28).

## Epílogo: Be More Affection

> BMO: "Ah! BMO quase esqueceu!"
> BMO: "A Princesa Babi deixou uma mensagem para você."

The presentation slowly leaves the RPG: BMO's face, then the message. It may use the owner's
photos and music (supplied by the owner, loaded on demand). No voice recording (owner's
decision, 2026-12-01).

**Message (owner's draft, 2026-12-01; she will revise it):**

> Existem lugares que se tornam especiais pelas pessoas com quem os conhecemos.
>
> Músicas que passam a carregar outras histórias.
>
> Objetos que deixam de ser apenas objetos.
>
> E pessoas que, pouco a pouco, passam a constituir o nosso mundo.
>
> Você já constitui um pouquinho do meu.

Idea, optional: lines of the message can refer to nodes the player really discovered (each
node gets a line written by the owner; the game uses the ones found). Keeps the message
specific instead of generic.

**The question, exact wording (only this one; owner's decision, 2026-12-01):**

> "Você quer constituir minha rede de afetos?"

An affectionate invitation that belongs to the real world: not a conventional proposal, not a
request for exclusivity, no relationship status in the game.

No "Sim/Não" buttons, no branching endings. The answer happens outside the game. A neutral
"Continuar", or the screen stays until the player leaves.

## Post-game

The world stays open. The Rede de Afetos stays in the menu and keeps growing.

> BMO: "BMO terminou o projeto."
> BMO: "Quer dizer... BMO terminou a primeira versão."
> BMO: "Parece que ainda existem muitas conexões para descobrir."
