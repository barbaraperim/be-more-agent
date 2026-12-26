# Dialogue portraits

Babi, Luís, BMO and their friends Annie, Vic, Belly and Gi show a small portrait on the left of
the dialogue box, and its face follows each line. Everyone else (and narration) keeps the box as it was: name tab and text only.

| What                         | Where                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------- |
| Art (generated pixel art)    | `frontend/game-design/generator/portraits.py`, `build_portraits.py`           |
| PNGs                         | `frontend/public/assets/games/sprites/portraits/` (strips of 32×32 frames)    |
| Speakers, sheets, line faces | `frontend/src/features/games/portraits/content.ts`                            |
| Rules (pure)                 | `portraits/model.ts` (`portraitFor`, `expressionFor`, `sheetFor`)             |
| Loading                      | `portraits/assets.ts` (`preloadPortraits`, in each scene with a dialogue box) |
| Drawing                      | `overworld/ui.ts` (`DialogueBox`)                                             |
| Tests                        | `portraits/portraits.test.ts`                                                 |

## Who and which face

- **Who** comes from the box's title, the speaker's name (`PORTRAIT_SPEAKERS`): "Princesa
  Babi", "Babi", "Babi (do outro lado)", "Luís", "Louis", "BMO", "BMO (alto-falante)", "Annie",
  "Vic (bleeh)", "Belly", "Gi".
- **Luís's sheet** follows his outfit (`LUIS_OUTFIT_SHEETS`): the Finn hood, "Vampiro russo"
  (with his fangs), Louis de Pointe du Lac (red glasses, burgundy suit), the shower (a towel).
  The theatre's "Louis" is always the Louis sheet. Babi has one sheet for every outfit.
- **The face** comes from the line's exact text (`EXPRESSION_LINES`); a line not listed is
  `normal`. BMO's lines ending in "!" are `feliz`.
  - Babi: `normal`, `feliz`, `sapeca` (a wink), `brava` (pretend-angry), `carinho` (soft eyes,
    big blush), `nojo` (only "Que nojoooo, Luís!").
  - Luís: `normal`, `feliz`, `sem_graca` (blush and a sweat drop), `surpreso`.
  - BMO: `normal`, `feliz`, `surpreso`, `confuso` (the anomalies, with a pixel of the Lich's
    green).
  - Annie: `normal`, `feliz`, `sapeca`, `desconfiada`, `surpresa`. Vic and Belly: `normal`,
    `feliz`, `desconfiada`, `surpresa` (mostly the Impostor table). Gi: `normal`, `feliz`,
    `surpresa`, `brava` (her twenty one pilots quiz: a wrong answer gets `brava`).
- The friends' looks come from their sprites (cast.py, town_cast.py), which came from the
  owner's photos: only the look.
- To give a line a face, copy its text into the right list. A test fails if a listed line no
  longer exists in the game (a reworded line would silently go back to `normal`).

## Layout

The box keeps its size (388×44 on the 400×240 screen). With a portrait, a 36×36 square
(the character's tint, `PORTRAIT_SHEETS[...].tint`) sits 4 px inside the box, the 32×32 bust in
it, and the text starts after it: about 38 px narrower, so a long line may take one more page.
A scene that did not preload the sheets simply shows no portrait. The Transit app keeps its own
mini BMO face.

## Changing the art

Edit `portraits.py` (a 32-row grid per base; each expression rewrites the face rows 10-17,
columns 10-21) and run `python3 frontend/game-design/generator/build_portraits.py --preview
/tmp/portraits.png`. The order of a sheet's faces must match its `expressions` in
`content.ts`. Hand-drawn replacements only need to keep the 32×32 frames and that order.
