# Characters and sprites

The playable character (Luís), Babi and the cats Sirius, Tocheco, Virgílio and Siena share one sprite
system: `frontend/src/features/games/characters/` (data) and `entities/Character.ts`
(the Phaser sprite).

## Sheet format

Every sheet is a 4 × 4 grid. Rows are directions, columns are the walk cycle:

|       | col 0 | col 1  | col 2   | col 3  |
| ----- | ----- | ------ | ------- | ------ |
| down  | idle  | step A | passing | step B |
| left  | …     |        |         |        |
| right | …     |        |         |        |
| up    | …     |        |         |        |

- Humans: 16 × 24 frames (sheet 64 × 96). The feet touch the bottom edge.
- Cats: 16 × 16 frames (sheet 64 × 64).
- `idle` = column 0; `walk` = columns 1, 2, 3, 0. Frame rates are set per character in
  `registry.ts` (8 fps for humans, 10 fps for cats).

Files live in `frontend/public/assets/games/sprites/characters/`:

```
luis/finn/walk.png        luis/russian/walk.png
luis/russian/cap.png      luis/russian/sunglasses.png
luis/shower/walk.png      luis/sleeping-bag.png (16 × 40 prop, not a sheet)
babi/walk.png             babi/crown.png
babi/gown/walk.png        babi/frost/walk.png       babi/frost/crown.png
cats/{sirius,tocheco,virgilio,siena}/walk.png
gi/walk.png               annie/walk.png (Annie, at the UBA)
```

Accessory sheets (`cap`, `sunglasses`, `crown`) use the same grid and are drawn as overlays
that copy the character's current frame, so they can be switched on and off independently.

## Adding or replacing art

- **Replace a sheet:** draw it in the same grid and overwrite the PNG. Nothing else changes.
  The generator (`python3 frontend/game-design/generator/build_cast.py`, also run by `make map`) would
  overwrite it, so remove that entry from `cast.SHEETS` afterwards.
- **New outfit:** add an entry to the character's `outfits` in `registry.ts`. The collision box
  belongs to the character, not the outfit, so outfits never change collisions.
- **New character:** add the id to `CharacterId` in `types.ts` and a definition in
  `registry.ts`. The preview scene and the loaders pick it up automatically.

## Runtime behaviour

- The origin sits on the feet and the physics body covers only the feet. Depth follows the
  feet, so characters overlap each other correctly.
- `Character.setOutfit()` keeps position, velocity, facing, the current animation and its frame.
- `Character.walk(direction | null)` is the only movement API. It is driven by the same
  buttons for the keyboard and BMO's GPIO.
- Luís changes clothes only at his wardrobe (his apartment): the outfit menu lists outfits
  first, then the accessories of the current outfit, then "Fechar". A applies; START, B or
  "Fechar" closes it. The choice is saved (`state/save.ts`) and survives map changes and
  reloads. The pause menu has no clothes option.
- Luís also has a `hidden` outfit, `shower` (`cast.LUIS_SHOWER`: short dark hair, no
  clothes). Only the shower scene puts it on, and takes it off on the way out. Hidden outfits
  are left out of the outfit menu, are never saved, and a saved hidden outfit is ignored on
  load. The scene draws a pixel mosaic over his hips while he wears it.
- When Luís sleeps ("Dormir", and the prologue), `luis/sleeping-bag.png` (`cast._sleeping_bag`:
  a brown bag with a stitched seam and his sleeping face in the hood) replaces the lying
  sprite. Its top-left sits on the lying frame's top-left.
- Babi has three outfits: `default` ("Roupa do dia a dia"), `gown` ("Princesa Babi", an
  original pink gown drawn on her own head, hair and skin by `cast.BABI_GOWN`) and `frost`
  ("Rainha Gelada", `cast.BABI_FROST`: a knee-length royal-blue robe and a white
  costume beard over her own hair, skin and eyes). The crown works with all of them; with the
  costume the same `crown` toggle shows a taller gold crown with red gems (`babi/frost/crown.png`). Both are knee-length (`cast._knee_length`): a little of her legs and her shoes show below (pink shoes with the gown, dark blue boots with the costume) and walk like her everyday legs. Luís picks them in her wardrobe (it lists only the looks and the crown); the choice is saved in `babiStyle` and
  `ExplorationScene` applies it to her sprite in every scene (apartment and following him).
- `Character.setPose('stand' | 'sit' | 'lie', facing)` is used for sofas, chairs and the bed.
  There is no dedicated sitting art yet: `sit` crops the legs, `lie` shows only the head (under
  a blanket drawn in the map). The physics body is off while posed.

## NPCs

`characters/npcs.ts` decides where NPCs stand: an optional `NPCs` object layer in Tiled (points
of class `npc` with `characterId`, `facing`, `behavior`, `wanderRadius`), otherwise
`DEFAULT_NPCS`, anchored to spawn points and nudged off blocked tiles. Behaviours are `idle`,
`wander` and `cat` (indoor cats, see `entities/Cat.ts`); `visitOnly: true` NPCs appear only
during a visit. They are the hook for cat following and future dialogue.

Characters marked `lazy: true` in `characters/registry.ts` (the UBA Taverna's patrons, ids
`uba_*`) are not loaded by every map: `preloadCharacters()` and `createCharacterAnimations()`
default to `CORE_CHARACTER_IDS`, and the tavern loads and frees its own cast (see
[uba-taverna.md](uba-taverna.md)).

## Preview (dev only)

In dev, open the DevPanel (`` ` ``) and click **open characters**. You can also send
`{"type":"open_game","gameId":"characters"}` to `/api/dev/events`. The game is not
registered in production builds.

D-pad: direction · A: walk/idle · SELECT: next character · START: outfit menu.
