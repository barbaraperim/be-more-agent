# Affection: kisses and lying down together

Small affectionate moments, always optional, never scored, nothing required. Nothing frames
affection as exclusive (docs/narrative-bible.md). Text in `features/games/affection/content.ts`,
approved by the owner (dialogue-to-write.md §5, 2026-12-26).

## Kissing Babi

"Beijar" is in Babi's menu after "Puxar assunto", wherever she is (at home, following Luís,
at the restaurant, the UBA...). `ExplorationScene.kissBabi`: Luís turns to her and leans in
(`kiss`), hearts rise between them (`kissHearts`: the apartments' and the UBA's heart sprites,
elsewhere a ♥ in the font), the narration "Luís dá um beijo na Babi." and one of her answers,
in turn (`KISS_BABI.lines`). Their portraits' faces are listed in `portraits/content.ts`.

## Lying down together

"Deitar juntinhos" is a shared activity (`companions/activities.ts` `lie_together`) in Luís's
and Babi's apartments, and the bed itself offers "Deitar com a Babi" when she is there.
`HomeScene.lieTogether(bedId)` uses the bed's two `Seats` (occupant `luis` and `babi`, pose
`lie`, already in both maps): both lie down with their heads on the pillows, hearts, "Os dois
deitam juntinhos.". A opens Beijar / Cochilar juntos / Levantar (the nap: zzz over both for a
few seconds); B gets up. Each goes back to where they were.

## Kissing Lestat

Lestat is always at the UBA, but he only talks to a vampire Luís. "Beijar" is one more option in his invitation
menu (he answers and the menu stays) and, once Luís has the ticket, in the menu after his
later talks (with "Mostrar um disco"). `UbaTavernaScene.kissLestat`: the same kiss, a sparkle,
"Luís dá um beijo no Lestat." and one of his answers in turn (`KISS_LESTAT.lines`, original,
in his voice; he calls Luís "Louis").

In the Théâtre des Vampires (docs/theatre.md), after any talk with Lestat while exploring, a
menu offers "Beijar" / "Até mais" (`TheatreScene.offerKiss`): the same kiss and answers, the
narration under the theatre's name. Never during the play or the trial.
