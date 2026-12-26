# Cooking minigame & Lost Recipes

Luís cooks in a close-up kitchen counter scene, with the D-pad and the A, B and Start
buttons. The chef at the Peruvian restaurant teaches the first recipe (Ceviche Peruano). The
other Peruvian recipes are learned from lost pages of his notebook. One recipe is not his: a
Roman Spaghetti alla Carbonara that Luís finds in Villa Borghese and cooks at home. A finished dish
becomes a meal item. Luís can keep it, serve it to the chef or share it with Princess Babi.

Everything is data-driven and offline. There are no scores in the save, no affection meters
and no failure screens.

## How it plays

1. The chef's introduction runs once, after the kitchen door opens ("Ah, guerreiro! Você
   chegou na hora certa."...). He teaches the Ceviche and gives its ingredients once. There is
   no quest and no dungeon involved.
2. "Cozinhar com o chef" starts the Ceviche tutorial the first time. The chef explains each
   step and each new technique.
3. The kitchen stations open the **Livro de Receitas Perdidas**:
   - Learned recipes show everything.
   - A chef's dish whose page is lost shows a torn page (the chef's dishes are always known:
     there is no "Prato descoberto!").
   - A secret recipe (the carbonara) stays out of the book until its page is found.
   - Each page tells whether the recipe can be cooked here, and why not.
4. Overview → steps (each step is one technique) → final evaluation → commit → result screen
   → Guardar (jantar com a Babi) / Servir ao chef / Cozinhar novamente.
5. The result is one of four tiers:
   - "Uma primeira tentativa!"
   - "Ficou gostoso!"
   - "Delicioso!"
   - "Digno de um mestre-cuca!"

   The first success also shows "Você aprendeu um novo sabor!".

Start opens the pause menu: Continuar, Ver instruções, Recomeçar o passo and Sair da
cozinha. Leaving consumes nothing. The confirmation defaults to "Não".

**Kitchens** (`cooking/kitchens.ts`): the restaurant, Luís's apartment and Babi's apartment.
Each kitchen differs in:

- equipment: the apartments have no grill;
- ingredient sources: only the restaurant has them;
- serving options;
- the guide.

An incompatible recipe stays in the book with the reason ("Esta cozinha não tem grelha.").
It is never hidden.

**Ingredient sources:**

- Restaurant: fridge, pantry, vegetable crate and spice shelf.
- Apartments: the fridge (Luís's and Babi's), after its usual view closes.

Each source gives what the _learned_ recipes still lack, one batch at a time. There is no
economy, and unlearned recipes are never hinted at.

**Spaghetti alla Carbonara** (`unlock: 'found'`, `secret`, `kitchens`):

- It is hidden in the Tempietto di Diana in Villa Borghese (overworld). The card is a complete
  recipe, so Luís learns it right away, without the chef.
- It stays out of the restaurant menu and out of the book until it is found.
- It can be cooked only in the two apartments. In the restaurant's book it says "Esta receita
  é para fazer em casa.". The chef does not talk about it.
- Its ingredients come from the apartment fridges: espaguete, guanciale, ovos, pecorino,
  pimenta-do-reino and sal.
- Steps: gather, boil the water, salt it, cook the pasta al dente, cut the guanciale, brown
  it, beat the eggs with pecorino, combine with the heat off, plate.

**Shared meal**: with a prepared meal in the inventory, "Quer jantar comigo?" is offered in
three places:

- **Restaurant:** Babi's menu and the special table.
- **Luís's apartment:** when Babi is visiting, talking to her or sitting at the dining table.
- **Babi's apartment:** her menu, or the sofa when both are sitting there.

In each place the sequence is the same (`ExplorationScene.shareMealWithBabi`):

- They sit together and the dishes are placed in front of them.
- The lines play (`SHARED_MEAL` in `cooking/content.ts`): Babi's answers and the closing line
  are the owner's ([dialogue-to-write.md](dialogue-to-write.md) §1.7).
- One meal leaves the inventory, and the first time is recorded as the narrative event
  `shared_meal_first`.

There is no score and no meter. The date memory "Visão de um date com o Luís" is not touched.

## Architecture

```
cooking/
  types.ts        technique configs (discriminated union), steps, results, difficulty names
  techniques.ts   the 12 techniques (pure state machines) + registry TECHNIQUES
  session.ts      CookingSession state machine, evaluation, tiers, session ids
  kitchens.ts     kitchens, compatibility, availability, ingredient sources
  pages.ts        where lost recipe pages are hidden (placements) + "Nova receita recuperada!"
  service.ts      every save change (chef intro, sources, pages, meals, commit + persist)
  bookModel.ts    what each book spread shows (pure)
  book.ts         the book view (Phaser)
  views.ts        one Phaser view per technique (draws public state, plays events)
  assets.ts       lazy loading/release of art and sounds, frame lookup with fallback, audio throttle
  content.ts      every pt-BR string (chef lines, UI, shared meal placeholders)
  validate.ts     catalog validation (run by the tests)
  launch.ts       scene key + launch input/outcome types
core/minigame.ts  MinigameManager: pause origin → run minigame → resume, one result
scenes/CookingScene.ts  the cooking_minigame scene (HUD, modal stack, flow, commit)
peru/recipes.ts   ingredients, stations, recipes (data), recipe progress helpers
```

- **Pure core.** Techniques, the session, kitchens, the book model and the service have no
  Phaser dependency, so they are tested directly with simulated input
  (`cooking/cooking.test.ts`).
- **Technique lifecycle.** Each technique follows the same steps:
  1. create;
  2. `instructions` / `controls`;
  3. `press` / `release` / `update(dt, held)`;
  4. `complete`;
  5. `result(stepId)`;
  6. `dispose`.

  `drain()` returns events (sounds, gentle lines). The view only reads public state.

- **Session states:** idle, selecting_recipe, validating_ingredients, preparing,
  showing_instructions, executing_step / plating, evaluating_step, transitioning,
  evaluating_result, committing, completed, plus paused, cancelled and error.
  - Invalid transitions throw.
  - A step result is recorded once (late or duplicate reports are ignored).
- **Commit (`state/actions.ts` → `commitCooking`).** One store update applies the whole
  result at the end:
  - consumes the ingredients;
  - adds the meal (`meal_<recipe>`);
  - increments `timesCooked` and updates `bestResult` (tier index 0–3);
  - records the tutorial and techniques;
  - grants rewards and quest objectives.

  The commit is idempotent by session id (`cooking.sessions`, the last 40 are kept). If the
  durable write fails, the scene offers "Tentar novamente" (same commit: nothing doubles) or
  "Continuar (salva depois)" (the autosave keeps retrying). Success is shown only after the
  commit.

- **Interruption.** A session lives in memory only. Power loss or quitting mid-recipe grants
  nothing and consumes nothing. The game restores to the kitchen (the position is saved
  before the minigame starts).
- **Assist.** Settings → "Ajuda na cozinha: extra" widens every window and target. Feedback
  never relies on colour alone: there are words ("pouco / no ponto / bastante", "frio /
  quente"), marks and sounds.
- **Assets.**
  - `make cooking` regenerates the art and sounds (`game-design/generator/cooking_fx.py`):
    counters, board, stove, grill, props, ingredient icons, board cut stages, and the sounds.
  - The art is loaded when the scene starts and released when it ends.
  - A missing frame falls back to a placeholder instead of crashing.
  - Sounds go through `GameAudio` (volume settings), with a per-sound cooldown and at most
    three effects per 250 ms.

## Adding things

### A recipe

1. Add ingredients if needed (below).
2. Add a `RecipeDefinition` to `RECIPES` in `peru/recipes.ts`:
   - `id`, `name`, `kind`, `frame` (dish illustration);
   - `description`, `ingredients` (`req(...)`), `accompaniments?`;
   - `difficulty` (1–5) and `instructions` (book text);
   - `unlock: 'page'` (or `'chef'`);
   - `output: 'meal_<id>'`;
   - `steps`.
3. Each step: `{ id, label, config, chef?, weight? }`, where `config` is a technique config,
   for example `{ technique: 'cut', ingredient: 'tomato', pattern: 'pieces', cuts: 3 }`.
   TypeScript checks the fields per technique. End with `plate`, `assemble` or `pour`.
4. Add the dish illustration frame to `peru_fx.py` (`peru-dishes`) if it is new.
5. Run `npm test`. `validateCatalog` checks ids, ingredients, outputs, step ids and technique
   configs, and a test plays every recipe to the end with a simulated player.

No other code changes are needed: the book, the kitchens, the sources and the commit read the
data.

### An ingredient

1. Add it to `INGREDIENTS` in `peru/recipes.ts` (`ing(id, name, category, description)`).
2. Add an icon to `ING` in `cooking_fx.py`. If it is cut on the board, also add board frames
   (`<id>` and `<id>_<pattern>`). Then run `make cooking`.
3. If a technique produces a new prepared item, add its name to `PREPARED_NAMES` and its
   icon. The tests check that every ingredient and prepared item has an icon.
4. Add it to a restaurant source in `cooking/kitchens.ts` if Luís should be able to take it.

### A technique

1. Add its id to `TechniqueId` and its config variant to `CookingTechniqueConfig`
   (`cooking/types.ts`).
2. Implement a class extending `Technique<'my_id'>` in `cooking/techniques.ts`:
   - `instructions`, `controls`, `progress`;
   - input via `press` / `release` / `update`;
   - `finish()` when done;
   - `evaluate()` returning a 0–1 score. Keep it kind: no failure state, and every input
     path must reach completion.
3. Register it in `TECHNIQUES` (name for the book, the chef's intro line, the factory).
   `equipmentFor` maps it to the equipment it needs.
4. Add a view in `cooking/views.ts` (extends `TechniqueView`, draws state, reacts to events)
   and register it in `TECHNIQUE_VIEWS`.
5. Add a case to the test player in `cooking/cooking.test.ts`. The suite asserts that every
   registered technique completes with buttons only.

### A kitchen station

- **World object:**
  1. Add the station to `STATIONS` in `game-design/generator/interior_peru.py` (tile rect).
     This creates a `cooking_station` interaction whose `variant` is the station id.
  2. Run `make peru-restaurant`. The script refuses to overwrite a hand-edited TMX unless you
     pass `--force`.
  3. Add the id to `CookingStationId` / `COOKING_STATIONS` (`peru/recipes.ts`) with a `role`:
     `cook` (opens the book), `source` (gives ingredients), `serve` (the chef tastes) or
     `scenery`.
  4. For a source, also add an `IngredientSource` with the same id to the kitchen in
     `cooking/kitchens.ts`.
- **New kitchen:** add a `KitchenDefinition` (equipment, sources, serving, guide, theme) and
  call `this.startCooking({ kitchenId, mode: 'cook' | 'browse' })` from the scene's
  interaction handler.

### A recipe from somewhere else (not the chef's)

Like the carbonara:

- `unlock: 'found'`: learned as soon as it is found.
- `secret: true`: not on the restaurant menu, not in the book until discovered.
- `kitchens: [...]`: where it can be cooked.

Then place its card with a `RecipePagePlacement`, as below.

### A recipe-page collectible

Pages are `pagina_<recipeId>` (`RECIPE_PAGES`). Any source can give one:

- **Hidden in a world object:** add a `RecipePagePlacement` to `RECIPE_PAGE_PLACEMENTS`
  (`cooking/pages.ts`): `{ pageId, source: 'hidden_object', map, interaction, variant?,
line? }`. Interacting with that object shows "Nova receita recuperada!" once. Nothing else
  is needed.
- **Chest, quest reward, NPC, dungeon or minigame:** call
  `this.collectRecipePage(pageId, line?)` from the scene (or `collectRecipePage(draft,
pageId)` inside a reward's `apply`). It is idempotent.

Placements live only in code. The save stores just `pageRecovered`, so save metadata never
reveals where undiscovered pages are. The player then brings the page to the chef
("Entregar uma página") to learn the recipe.

## Current content

- **Playable recipes:**
  - Ceviche Peruano (Fácil, tutorial, no stove).
  - Lomo Saltado (Médio: heat control and ingredient order).
  - Ají de Gallina, Causa Limeña, Arroz Chaufa, Anticuchos (grill: restaurant only) and Chicha
    Morada. Their steps are designed but less polished than the Ceviche.
- **Not playable:** Papa a la Huancaína and Pisco Sour stay in the book without steps ("O chef
  ainda não escreveu os passos desta receita.").
- **Spaghetti alla Carbonara** (Médio): found in Villa Borghese, cooked in the apartments. A
  side quest of Capítulo II ("Receita perdida") points to Gi, whose food topic gives the hint.
- **Hidden pages:** Lomo Saltado behind the llama painting and Chicha Morada among the bottles,
  both in the restaurant. The carbonara card is in the Tempietto di Diana. Arroz Chaufa, Causa
  Limeña, Ají de Gallina and Anticuchos are the dungeon's secrets
  ([unesp-library.md](unesp-library.md)). Every playable recipe can now be found (a test
  checks it), and each of the six has a "Receita perdida" side quest in Capítulo IV, with a
  vague clue (`clue`, see [worldmap.md](worldmap.md)); Papa a la Huancaína and Pisco Sour, without steps, have no page in the world.

## Meals elsewhere

A prepared meal can also be served to the students at a UBA table ("Servir uma refeição"),
used up only when served; and the chef remembers the carbonara once Luís cooked it at home.
See [discoveries.md](discoveries.md).

## Limitations

- All art is generated placeholder pixel art; it can be replaced frame by frame without code
  changes (the manifest maps names to frames).
- Performance on the Raspberry Pi was not measured on the device. The scene is small (a few
  sprites, no physics, assets loaded on demand), but 30 FPS on a 5-inch screen still needs a
  real check.
- The shared meal's lines are the owner's (§1.7); the chef's tasting lines are fictional.
  No memories are attached (`SHARED_MEAL.memories` is empty).
