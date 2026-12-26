# Companions, cats and the Catedex

Babi can go on adventures with Luís, and the cats live their own lives at home. The Catedex is
Luís's notebook about the cats. There are no affection points, meters or penalties. The save
records only who is accompanying whom, where someone is waiting, and what was discovered.

Code lives in `frontend/src/features/games/`:

| Folder                              | What                                                                                                       |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `companions/definitions.ts`         | `CompanionDefinition`: routine, location policies, follow tuning, menu labels, lines                       |
| `companions/state.ts`               | Pure save logic: invite, wait, resume, dismiss, routine, presence per scene, transition outcome            |
| `companions/follow.ts`              | Pure follow math: breadcrumbs, side by side, `planFollow` (stay/move/off-camera reposition), arrival point |
| `companions/CompanionController.ts` | The sprite that follows (pathfinding + stuck recovery, waits, sits, emotes)                                |
| `companions/CompanionManager.ts`    | Per scene: spawns her (following / waiting / independent), menus → state, scene transitions                |
| `companions/activities.ts`          | Shared activities ("Fazer algo juntos") as data                                                            |
| `companions/dialogue.ts`            | Contextual dialogue hooks (conditions, shared `requires`, a `reply` from Luís, cooldowns, once-only flags) |
| `cats/definitions.ts`               | `CATS`: number, habitat, appearance, knowledge entries, photo                                              |
| `cats/profiles.ts`                  | Behaviour profiles (weights) and `decideCatBehavior`                                                       |
| `catedex/model.ts`                  | Pure Catedex progression and views                                                                         |
| `catedex/CatedexView.ts`            | The notebook UI (list, profile, page turns, photo toggle)                                                  |

The save holds `companions` (`active`, and per member `mode` / `waitingAt` / `location`) and
`catedex.cats[id]` (`at`, `order`, `source`, `knowledge`, `notified`, `viewed`). It never holds
positions, paths, timers or sprites. Every operation is idempotent. See `docs/save-system.md`.

Typed events go through `GameState.notify`: `companion.*` (invited, dismissed, resumed,
waiting, arrived, activityStarted, activityCompleted, dialogueHook), `cat.*` (interacted,
behaviorObserved) and `catedex.*` (catRegistered, knowledgeUnlocked, profileViewed).

Babi's lines and the dialogue hooks are the owner's: written or reviewed by her
([dialogue-to-write.md](dialogue-to-write.md) §1–2). Do not invent memories, conversations or
personality. The cats' personalities are the owner's own
words (see "Cat personalities" below). The Catedex has no Curiosidades section (removed in
December 2026: nothing to say there that was not invented).

## Her menu

Talking to Babi: **Conversar**, **Puxar assunto** (topics Luís brings up himself, see
[expression.md](expression.md)), the scene's own options, **Fazer algo juntos** (when there is
something to do there), and one follow option, the one that fits:

- **Vamos passear? (seguir)** when she is on her own, or waiting where Luís left her;
- **Até mais! (deixar de seguir)** when she is following him.

There is no "Esperar aqui" in the menu any more: she still waits outside on her own where she
cannot go in (`waits_outside`), and "(seguir)" brings her along again.

## Add a companion

1. Add the character sprite (see `docs/characters.md`).
2. In `companions/definitions.ts`, write a `CompanionDefinition` (copy `BABI_COMPANION`):
   - `home` and `routine`: the scene keys where they spend time when not with Luís, each with a weight;
   - `policies`: `allowed`, `waits_outside`, `hidden` or `scripted` per scene key. The default is `allowed`;
   - `sideBySideLocations`: open maps where they walk beside Luís instead of behind;
   - `follow` / `idle`: distances in px, timings in ms;
   - `menu` labels and `lines`.
3. Add it to `COMPANIONS`. Only one companion can be active at a time (the save enforces it).
4. In the scenes where they live, override `createIndependentBabi` / `babiSpots` /
   `babiActivityHandlers` the way the four Babi scenes do. The hook names still say "Babi"
   because she is the only companion today.
5. Add a test in `companions/companions.test.ts` (invite → transition → dismiss).

## Add a cat

1. Sprite: add a character with `kind: 'cat'` (see `docs/characters.md`).
2. In `cats/definitions.ts`, add the id to `CatId` and an entry in `CATS`:
   - `number`: next free Catedex number;
   - `habitat.scene`: the only map where it appears (cats never travel);
   - `appearance`: what the sprite shows;
   - `personality: []`: lines shown from the start (optional). Traits Luís discovers over time
     are `personality` knowledge entries (`trait(...)`) instead;
   - `profileId`;
   - `knowledge`: `appearanceEntry(...)`, `...common(id, 'Mora em ...')`, and `restingAt(...)` for its CatSpots;
   - optionally `photo`, `animations` and `secret: true`. A secret cat is hidden from the list until found.
3. In the habitat's Tiled map, add an NPC object with `characterId` = the id and
   `behavior: cat`. In Luís's apartment, also add it to `RESIDENT_CATS` (`apartment/model.ts`).
4. Add CatSpots where it rests (below).
5. Optional: lines in `CAT_LINES` / meows (`apartment/content.ts`).
6. Tests: `catedex/catedex.test.ts` checks unique ids and numbers.

## Add a behaviour profile

In `cats/profiles.ts`, add an entry to `CAT_PROFILES`:

- weights from 0 to 1: `curiosity`, `sociability`, `playfulness`, `restfulness`, `selfCare`;
- `restingSpots`: preferred CatSpot `near` values (an empty list means any spot);
- `decideEveryMs`, `followChance`, `durations`.

- `temperament` (optional), how the cat reacts:
  - `scratchChance` + `scratchTrait`: petting or playing can end in a scratch;
  - `shyUntil` + `shyTrait`: shy until that knowledge entry is unlocked. Petting or playing
    scares him away; a treat wins him over once and for good (a milestone, not a meter);
  - `avoids` + `avoidTrait`: moves off when one of those cats comes close. "Observar" right
    after reveals the trait;
  - `seeks`: cats he likes to go and lie next to;
  - `lines`: the pt-BR lines for scratch / scared / wonOver / avoid.

Point the cat's `profileId` at it. The weights are tuning numbers shaped by the owner's
description of each cat. `decideCatBehavior`, `isShy`, `scratches` and `avoidedNear` are pure,
so tests can check them with fixed rolls.

### Cat personalities (the owner's words)

| Cat      | Personality                                                                             | In the game                                                                                                                                       |
| -------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sirius   | Very agitated and playful, always wants to play, but scratches and takes a chunk out    | Plays the most, short naps; petting turns into play; 35% chance a pet or game ends in a scratch                                                   |
| Virgílio | Needy, loves affection, but very easily scared: has to be won over                      | Watches from afar and runs from Luís's hand until a calm treat wins him over; then he loves petting, follows Luís and goes to lie next to Tocheco |
| Tocheco  | Easygoing, keeps to himself, gets along with people, can't stand Virgílio's neediness   | Naps the most; accepts petting calmly; moves off when Virgílio comes close                                                                        |
| Siena    | Gi's cat. The calmest of them all: lets you turn her upside down, super soft and floppy | Long naps, never scratches; melts into petting; her own action "Virar de ponta-cabeça" (`temperament.flippable`) unlocks a trait in the Catedex   |

## Add a Catedex knowledge entry

Add a `KnowledgeEntry` to the cat's `knowledge`:

```ts
{ id: 'sirius_behavior_2', category: 'behavior', text: null, unlock: { kind: 'scripted' } }
```

- `category` picks the profile section:
  - `appearance` → Identificação;
  - `habitat` → Habitat;
  - `personality` → Personalidade;
  - `behavior` and `favorite_activity` → Comportamentos observados;
  - `memory` → Memórias.
- `unlock` options:
  - `register`: first encounter;
  - `observe` with a `state`: "Observar" while the cat is in that state;
  - `interaction` (`pet`, `play` or `treat`);
  - `resting_at` with a `near`: seen resting at a CatSpot with that `near`;
  - `scripted`: your own code calls `unlockKnowledge(d, catId, id)` inside `save.update`, then `noteCatKnowledge`.
    A cross-system discovery can do it for you (`catedex` in its definition,
    [discoveries.md](discoveries.md)): Sirius's hideout, Virgílio staying, Tocheco's corner.
- `text: null` means "not written yet". Until there is text, the profile shows the placeholder
  ("Observe mais este felino durante suas aventuras.").
  The text of an entry Luís hasn't unlocked is never shown.
- Keep ids stable: saves refer to them.

## Add a shared activity

1. Add an `ActivityDefinition` to `ACTIVITIES` in `companions/activities.ts`:
   - `id` and `label` (the menu text);
   - `locations` (scene keys, or `'*'`);
   - optional `anchor`, `requires` (for example `'prepared_meal'`) and `firstEventId`.
2. In each scene listed, add a handler to `babiActivityHandlers()`. A handler is an async
   function `(babi) => ...` that plays the moment, using the scene's seats and effects.
   - Call `babi.hold()` while you position her yourself; `runBabiActivity` releases her afterwards.
   - An activity only appears in "Fazer algo juntos" when the scene has a handler and the requirements are met.
3. Finishing it records `activity_<id>` once in `npcs.babi.conversations`. There is no score.

## Add an environmental interaction anchor

These are all Tiled objects. Nothing needs to change in code.

- **Companion arrival:** a spawn named `<spawn>_companion` next to an existing spawn. When Luís
  enters through `<spawn>`, the companion appears there. Without it, she appears behind Luís on
  the nearest walkable tile.
- **Seats** (`Seats` layer, class `seat`):
  - properties: `seatId`, `facing`, `pose` (sit / lie / stand), `occupant` (luis / babi) and `interactionId`;
  - `interactionId` is the `Interactive` object the seat belongs to;
  - activities and furniture use the seat for that occupant.
- **CatSpots** (`CatSpots` layer, class `cat_spot`):
  - properties: `spotId`, `kind` (rest / sleep / eat), `near` (sofa, bed, balcony...) and `onFurniture`;
  - `near` links the spot to `resting_at` knowledge and to the profile's `restingSpots`;
  - keep spots out of doorways: cats must never block a door.
- **NpcSpots** (UBA Taverna / restaurant): where Babi stands or sits when she is there on her own.

Reload the map in the dev server (`?map=<scene>&debug=1`) to check placement.

## Add a cat photo or a memory

- **Photo:** put the file at `frontend/public/personal/cats/<id>.jpg` and set `photo.url` in
  `CATS`. The game never sends it anywhere. In the profile, A
  switches between the photo and the pixel portrait. Without the file, the pixel portrait is shown.
- **Memory:** add `cats: ['sirius']` to an existing entry in `MEMORIES` (`state/memories.ts`).
  - It appears under "Memórias" in that cat's profile only after the memory has been discovered.
  - Memories are not a second collection: they stay in the memory book.
  - Only reference real memories the owner has written.
  - To open a memory the first time Luís does something with a cat, add a trigger to
    `CAT_MEMORIES` (`state/memories.ts`): the action (`play`, `pet` or `observe`) and,
    optionally, the map and CatSpot `near` where the cat must be resting and its `state`
    (e.g. `sleeping`). That first time, the cat does not scratch. There are three:
    - Sirius, "Brincar": "Em memória do gordinho" (`personal/memories/sirius.jpg`);
    - Virgílio, "Fazer carinho" while he rests on Luís's bed (so only once he is won over):
      "Carinho na barriga" (`personal/memories/virgilio.jpg`);
    - Tocheco, "Observar" while he sleeps on Luís's bed: "Debaixo dos travesseiros"
      (`personal/memories/tocheco.jpg`).
