# BMO's faces

BMO's face on the device, outside the game, drawn after the sheet of faces Rosto-01 … Rosto-24.
Each face is an SVG made of parts (eyes, brows, mouth, extras such as blush or tears), so it
stays sharp at any size and costs nothing to load.

| What                          | Where                                                                             |
| ----------------------------- | --------------------------------------------------------------------------------- |
| The list of faces             | `Expression` in `backend/app/protocol.py` = `expressions` in `protocol/events.ts` |
| Which parts each face uses    | `frontend/src/features/face/look.ts` (`BY_EXPRESSION`, `faceLook`)                |
| The drawing, colors, movement | `features/face/Face.tsx`, `features/face/face.css`                                |
| What the model may choose     | `ToolExpression` and `set_expression` in `backend/app/assistant/tools.py`         |
| Asking for a face             | `make_face`, `FACE_WORDS` (same file); local phrases in `providers/commands.py`   |
| A face passing                | `DeviceController.set_expression` (`backend/app/device/controller.py`)            |

## The faces

| Face          | Rosto | Label (screen readers)    | Shown when                                                    |
| ------------- | ----- | ------------------------- | ------------------------------------------------------------- |
| `neutral`     | 01    | tranquilo                 | his usual face; every other face comes back to it             |
| `happy`       | 04    | feliz                     | model; the game finished; a chapter done; dancing             |
| `sad`         | 03    | triste                    | model                                                         |
| `laughing`    | 02    | rindo                     | model (something funny)                                       |
| `shy`         | 05    | tímido                    | model (a compliment)                                          |
| `loving`      | 19    | carinhoso                 | model (affection)                                             |
| `mischievous` | 18    | maroto                    | model (a joke, a tease)                                       |
| `skeptical`   | 08    | desconfiado               | model ("sério mesmo?"); after the first Impostor              |
| `surprised`   | -     | surpreso                  | model; a song loading                                         |
| `sparkly`     | 23    | deslumbrado               | model (a good surprise)                                       |
| `shocked`     | 17    | assustado                 | model (a bad surprise)                                        |
| `hungry`      | 14    | com fome                  | model (talking about food)                                    |
| `confused`    | -     | confuso                   | model (did not understand)                                    |
| `amazed`      | 13    | encantado                 | right after "tira uma foto" kept a photo                      |
| `calm`        | 15    | sereno                    | waking up from rest (the most frequent of the waking faces)   |
| `starry`      | 20    | maravilhado               | dancing (now and then); Spotify connected; a new railway line |
| `teary`       | 11    | emocionado                | back from the game after the Lich (moved, not sobbing)        |
| `worried`     | 06    | preocupado                | the music cannot play (offline, no speaker); power failed     |
| `sleepy`      | -     | com sono                  | holding the blue triangle (stays until held again)            |
| `hearts`      | 21    | apaixonado                | only when asked                                               |
| `gloom`       | 22    | chocado                   | only when asked                                               |
| `dizzy`       | 24    | tonto                     | only when asked (it is also the `error` state's face)         |
| `crying`      | 12    | chorando                  | only when asked                                               |
| `angry`       | 07    | bravo                     | only when asked, never chosen by the model                    |
| `grumpy`      | 10    | zangado                   | only when asked, never chosen by the model                    |
| `morning`     | -     | de bom dia                | waking up (at random); or when asked                          |
| `groggy`      | -     | ainda grogue              | waking up (at random); or when asked                          |
| `twinkly`     | -     | com os olhinhos brilhando | waking up (at random); or when asked                          |
| `excited`     | -     | animado                   | waking up (at random); or when asked                          |
| `stretching`  | -     | se espreguiçando          | waking up (at random); or when asked                          |
| `blushing`    | -     | corado                    | waking up (at random); or when asked                          |

Rosto-16 was left out (too close to 08).

**Waking up from rest** shows one face for 6 s, drawn at random (`WAKE_FACES` in
`backend/app/device/rest.py`): `calm` (sereno) with weight 4, about 40% of the time, and each of
`morning` (∪ eyes and a big smile), `groggy` (half-lidded, a tiny mouth), `twinkly` (sparkle eyes,
a soft smile), `excited` (big shiny eyes, a wide open smile), `stretching` (squeezed eyes, the
end of a yawn) and `blushing` (∪ eyes, the shy mouth, pink cheeks) with weight 1, about 10% each.
The model never picks these by itself; they can be asked for by name ("faz cara de grogue").

## A tap on the face: he dodges the finger

Touching BMO's face (awake: idle or offline) makes him **dodge away from the finger**: sideways
always to the side opposite the finger, up or down a little at random, with a sly little smile
(`smirk`: thin and shallow, with a little ")" dimple across its corner, above and below the line, on
the side he runs away from), his eyes turned towards the finger the whole time (`FleeOffset.look`,
up to 15 units). Each tap pushes him further from where he is; he never leaves the screen (at most
90 × 45 of the 400 × 240 viewBox, slipping up or down along the edge when cornered, never back past
the finger) and comes back to the middle 2.2 s after the last tap. It is the screen's own reaction
(`face/flee.ts`, `FLEEING` in `face/look.ts`): his expression does not change and the backend only
wakes him on a tap. Resting, a tap only wakes him; listening, thinking or talking, he stays put. On
the public site (standalone) a tap still opens the game. **A finger right on an eye** (within 34
units of its center, wherever he has run to: `hitEye`) pokes it instead: he stays where he is, that
eye squeezes shut (`wince`) and he goes "ai!" with a tilted open mouth (`ouch`; `POKED` in
`face/look.ts`), for 1.4 s.

## The assistant's own faces

The assistant state wins over the expression while it lasts (docs/assistant.md §4):

- **listening / transcribing**: big shiny eyes and a small "oh" (Rosto-13, without the blush);
- **thinking / executing a tool**: Rosto-09, the eyes drifting a little;
- **speaking**: the current eyes, the mouth of Rosto-02 opening and closing;
- **error** (the model failed, nothing understood): dizzy (Rosto-24);
- **sleeping** (resting): eyes closed, a calm mouth, no tears or blush;
- **offline**: the current face (usually the calm, neutral one) with a small cloud in the corner.
  Offline can last hours, so it is not the worried face.

Open eyes blink when BMO is idle (dots, the calm and worried eyes, the sly and empty ones);
closed eyes, stars, hearts, sparkles and spirals do not.

## Who changes the face

- **The model** by itself, only through `set_expression`, and only with the gentle faces of
  `ToolExpression` (the "model" rows above). The tool's description says when to use each one.
  `angry`, `grumpy`, `crying`, `gloom`, `hearts`, `dizzy` and `sleepy` are not in it: the
  arguments are validated, so the model cannot pick them.
- **The person**, asking for a face. With no model at all (works offline): "BMO, faz cara de
  bravo", "faz uma carinha triste", "mostra sua cara de sono", "cara de choro", "fica com
  fome", "fica todo envergonhado". Each face has its names in `FACE_WORDS` (`bravo`, `raiva`,
  `zangado`, `emburrado`, `chorando`, `apaixonado`, `com fome`...). Longer sentences go to the
  model, which may call `make_face`. That tool checks the person's own words in this message:
  a face word ("cara", "carinha", "careta", "expressão", "rosto") or "fica" right before a
  face; and for faces the model may not choose by itself, the name of that very face. BMO
  answers "Grrr! É só de brincadeira." for the angry faces, "Buáá! É de mentirinha." for
  crying, "Pronto! Olha a cara do BMO!" otherwise.
- **Fixed moments** of the device, in code, never through a model (the table above): the game
  lines (`ACK_FACES` next to `ACK_LINES` in `app/game/adventure.py`), waking up, a photo kept,
  Spotify connected, a failed shutdown, the music mode (`danceFor` in
  `features/music/model.ts`), a tap, the triangle.
- **Development**: the dashboard's _Expressões_ buttons (labels in Portuguese) show any face.

## Every face passes

A face is a reaction, not a mood: after **20 s** BMO comes back to `neutral`, after **8 s** for
the strong ones (`angry`, `grumpy`, `crying`, `gloom`, `shocked`), and after 6 s for the calm
face on waking. A newer face replaces the wait. `neutral` stays, and so does the triangle's
`sleepy` face (it is a toggle).

## Drawing

Coordinates are the face's `viewBox` (400 × 240): eyes at (130, 95) and (270, 95), the mouth
around (200, 160). Lines use the screen's ink (`--ink`); the sheet's colors are variables on
`.face` in `face.css` (`--mouth`, `--tongue`, `--teeth`, `--blush-green`, `--blush-pink`,
`--tear`, `--stream`, `--gold`, `--spark`, `--heart`, `--heart-dark`, `--gloom`). Open mouths
clip their teeth and tongue to the outline (a unique id per face, since two faces can be on
screen). The hearts and their blush are pixel art (one character per pixel in `Face.tsx`).

Movement: blinking, the thinking drift, the talking mouth, stars and sparkles twinkling, hearts
beating, spirals turning, a startled BMO shaking. With _reduce motion_ the faces stand still,
and while BMO rests every face animation stops (`styles.css`).

## Not done, on purpose

- The faces hidden by a screen over them: errors and "backup pronto" in the settings, the photo
  countdown (the camera screen covers the face; BMO looks amazed once the photo is kept).
- A "special song" face (Rosto-21 while a song plays): BMO has no way to know which songs are
  special without asking the author. `hearts` exists and can be asked for.

## Tests

`backend/tests/test_faces.py`: the same list on the screen and the backend, the model's subset,
asking for a face (allowed, refused, local phrases, the whole way through the WebSocket), a face
passing, the faces of fixed moments. `tests/test_tool_security.py` covers `make_face` like every
action tool. `frontend/src/features/face/Face.test.tsx` draws every face in every state;
`assistant.test.ts` (face look) and `music/model.test.ts` (dancing faces).

Pending physical validation: the thin lines and the colors on the Raspberry Pi's screen, the
blush's blur and the animations' cost on the Pi.
