# Save system (Be More Affection)

The adventure's progress — discoveries, memories, quests, inventory, recipes, dungeon,
world changes — survives scene changes, browser reloads, app restarts, power loss and
switching BMO modes. Everything works **offline**: the browser and the BMO's own backend,
no cloud, no AI, no accounts.

```
 scenes / gameplay ──► GameState (typed actions) ──► SaveStore (one in-memory save)
                                                         │  validates every change,
                                                         │  bumps the revision,
                                                         │  mirrors to the local journal
                                                         ▼
                                              AutosaveScheduler ──► SaveRepository
                                              (debounce, priority,    ├─ BackendSaveRepository → /api/game (JSON files, fsync, backups)
                                               no overlap, retry)     └─ LocalSaveRepository   → localStorage (dev / fallback)
```

| Module (`frontend/src/features/games/state/`) | Role                                                                            |
| --------------------------------------------- | ------------------------------------------------------------------------------- |
| `save.ts`                                     | Schema (`SaveData`), `parseSave` normaliser, `SaveStore`                        |
| `migrations.ts`                               | `CURRENT_SCHEMA_VERSION`, sequential migrations, id renames                     |
| `validator.ts`                                | `validateSave` (corrupt / unsupported / ok), `recoverSave` (primary → backups)  |
| `actions.ts`                                  | Pure, idempotent domain actions + the `GameState` facade and gameplay events    |
| `repository.ts`                               | `SaveRepository` interface, backend and localStorage implementations            |
| `autosave.ts`                                 | `AutosaveScheduler`                                                             |
| `checkpoint.ts`                               | `resolveRestore`, `positionIsSafe`                                              |
| `session.ts`                                  | `GameSession`: boot, recovery, new game, suspend/resume, player-facing messages |
| `settings.ts`                                 | `SettingsStore`: preferences, separate from the adventure                       |

Backend: `backend/app/saves/store.py` (`SaveFileStore`) and `backend/app/api/game.py`.

## Save schema (version 2)

Ids and progress only. Definitions stay in their registries (locations, memories, recipes,
quests...), and media stays in `public/personal/`. A save is a few KB.

| Section                                                | Contents                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`, `meta`                                      | Schema version; `saveId`, `gameVersion`, `createdAt`, `savedAt`, `playtimeMs`, `revision`                                                                                                                                                                                                                                    |
| `player`                                               | `outfit` (`finn` Guerreiro Aventureiro / `russian` Guerreiro Vampiro Russo / `louis` Louis de Pointe du Lac, from the theatre), `accessories`, `unlockedOutfits`, `equipped`, `attributes` (future), `title` (the worn title, see titles.md)                                                                                 |
| `position`                                             | Last valid position (map, x, y, facing). Saved only while standing still with nothing running                                                                                                                                                                                                                                |
| `checkpoint`                                           | Last safe spawn point (map + spawn id + facing), set every time a map is entered by a spawn                                                                                                                                                                                                                                  |
| `exploration`                                          | Discovered places (time, order, reveal shown), fog of war (hex bitset), map memory stars, `pointsOfInterest`                                                                                                                                                                                                                 |
| `memories`                                             | id → `{ at, order, notified, viewed }`                                                                                                                                                                                                                                                                                       |
| `quests`                                               | id → `{ status, currentObjective, completedObjectives, counters, flags, rewardsGranted, startedAt, completedAt }`                                                                                                                                                                                                            |
| `inventory`                                            | `ingredients` (counts), `items` (unique: keys, clues, quest items), `stacks` (meals, other stackables). Max 999, never negative                                                                                                                                                                                              |
| `restaurant`, `cooking`                                | Per recipe: discovered, page recovered, learned, times cooked, best result (tier 0–3); kitchen door. Tutorials done, techniques explained, committed cooking session ids (last 40, for idempotency), one-time cooking rewards. Ingredient availability is **derived** from the inventory. See [cooking.md](cooking.md)       |
| `library`, `dungeon`                                   | UNESP library flags; dungeon doors, puzzles, collected items, flags, rooms, switches, chests, bosses, completion, checkpoint                                                                                                                                                                                                 |
| `worldObjects`                                         | `map:object` → state (`opened`, `moved`...). Only objects that matter to gameplay or story; ids from Tiled                                                                                                                                                                                                                   |
| `babiStyle`                                            | What Luís chose for the princess in her wardrobe: `outfit` (`default` / `gown` / `frost`) and `crown` (on/off). Applied in every scene                                                                                                                                                                                       |
| `npcs`                                                 | id → `{ met, conversations, flags }`. No positions, no affection scores                                                                                                                                                                                                                                                      |
| `companions`                                           | `active` companion id; per member `mode` (independent / following / waiting), `waitingAt` (scene + tile), `location`. Never positions or paths. See [companions.md](companions.md)                                                                                                                                           |
| `catedex`                                              | cat id → `{ at, order, source, knowledge, notified, viewed }`. Only registered cats; undiscovered ones are not listed                                                                                                                                                                                                        |
| `minigames`                                            | id → `{ unlocked, tutorialDone, firstCompletedAt, completions, best, rewardsGranted }`                                                                                                                                                                                                                                       |
| `narrative`                                            | `completed` events/cutscenes (time; also `expr_*` moments played and `cb_*` callbacks said, see expression.md; `descoberta_<id>`, the cross-system discoveries, [discoveries.md](discoveries.md)), `pending` (started, not finished), `decisions` (also `expr_*`: the few expressive choices a callback reads), `milestones` |
| `affectionNetwork`                                     | Only `viewedEntries` and `connections`. Nodes are derived from memories, quests and milestones (`affectionNodes`)                                                                                                                                                                                                            |
| `rhythm`                                               | Records discovered / collected / announced, per-track bests and completions, venue sessions, venues heard, challenges, shared dances, last 40 committed session ids (idempotency), one-time rewards. Record status is otherwise **derived**. See [rhythm.md](rhythm.md)                                                      |
| `theatre`                                              | Entrevista com Luís, o Vampiro: the current visit (evidence, talks, mirror), the return point, endings reached (first time), completions, rewards granted (once), the last trial's record, Babi told, `afterShow`. See [theatre.md](theatre.md)                                                                              |
| `transit`                                              | BMO Transit: unlocked, the player's lines (stations, route, train, active) and trains (model, colours, cars, decoration, effect, horn, trips, km), parts found and announced, stations seen, events seen, trip totals, `anomalySeen`. Repaired on load (dangling trains, duplicate numbers). See [transit.md](transit.md)    |
| `apartment`, `babiApartment`, `visits`, `achievements` | Existing apartment state (bowls, litter boxes, washing machine...)                                                                                                                                                                                                                                                           |

Settings (`bmo:be-more-affection:settings`, backend `settings.json`) are kept apart: volumes
(master, music/ambience, effects, recordings), mute, text speed, rhythm sync offset, note
speed and rhythm effects, brightness, reduced motion, day light (`daylight`: `auto` follows
the clock),
language (`pt-BR`) and future input mapping. A new adventure keeps them. Device data
(Spotify, the assistant's history) and credentials never go into game files.

Every id-keyed section uses plain strings: **adding a place, memory, recipe or quest needs
no migration**, and unknown ids are kept.

## Storage strategy

**On the BMO:** the backend is authoritative (`/api/game`, same process as the rest of the
backend, no AI dependency). It stores JSON files in `data/game/` (git-ignored; set it with
`BMO_SAVE_DIR`).

- Each write goes to a temp file, then `fsync`. The current save is renamed to
  `backup-1.json`, the temp file is renamed over `save.json`, and the directory is fsynced.
  It uses renames, not copies, so few bytes reach the microSD.
- Backups: `backup-1` is always the previous valid save. `backup-2` and `backup-3` are
  historical copies, rotated at most every 10 minutes and before new game, import, restore
  or migration. A save of another adventure (another `saveId`) also rotates them, on the
  switch and on the next write, so it never overwrites the last backup of the one before.
- A corrupt primary is moved to `corrupted/`, never into the backups and never deleted.
- The backend refuses (409) an older revision of the same adventure, or an older schema
  over a newer one, unless forced (new game, import, restore — always backed up first).

**Why JSON files and not SQLite:** one small document, read once and written now and
then. JSON files need no new dependency and stay readable for recovery. Atomic replace
plus fsync gives the same crash safety for a single document.

**In the browser (development, or when the backend does not answer):** `LocalSaveRepository`
uses the same layout in localStorage. There is also a **local journal** (`bmo:be-more-affection:save`,
the key used by v1 saves): every change is mirrored there synchronously, so a browser crash
between two autosaves loses nothing. At boot the newer of the journal and the durable copy wins
(same adventure: higher revision).

IndexedDB was evaluated and not used: saves are small, and localStorage was already in use and
is synchronous. It also keeps the journal readable before boot. On the device, durability comes
from the backend.

## Autosave triggers

| Priority    | Delay                                           | Triggered by                                                                                                                                                                                                                                                       |
| ----------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `important` | ~0.4 s                                          | Location discovered, memory discovered, achievement, quest started/objective/completed, unique item, recipe page, recipe learned, cooking finished, puzzle solved, door/passage unlocked, chest, outfit change, narrative event, **scene transition** (checkpoint) |
| `normal`    | 5 s debounce                                    | Ordinary progress (apartment chores, books read...). Many changes become one write                                                                                                                                                                                 |
| `passive`   | With the periodic save (45 s) or the next write | Position (taken every 3 s while standing still), fog of war, play time                                                                                                                                                                                             |

Other triggers:

- **Leaving the game** (B, "Voltar ao BMO", another BMO mode): flush, and the session
  pauses its play clock.
- **Tab hidden:** flush.
- **Page closing:** a `keepalive` write. This is extra protection only; progress is already
  saved during play.

The scheduler never overlaps writes and never writes when nothing changed. It keeps changes
dirty until a write succeeds and retries failures with backoff (2 s → 60 s) without blocking
the game. Each write carries the save's revision, so a slow old write cannot replace a newer
one.

**Manual save** (START → "Salvar progresso") waits for the storage's confirmation, then
says "Progresso salvo!" or "Não foi possível salvar. Tente novamente.". The pause menu only
opens when nothing else is running, so a manual save never lands mid-transition.

**Indicator:** a small pixel book in the top-left corner. Its quill writes while saving, a
green mark means saved and a red one means failed ("Salvando..." / "Progresso salvo." /
"Não foi possível salvar."). During dialogue or a memory only the icon shows, never text.

## Title screen, pause menu and checkpoints

- **Title screen** (`TitleScene`, first scene; `?map=` skips it): Continuar aventura (only
  when a save exists), Nova aventura, Trocar de aventura, Configurações, Voltar ao BMO.
  - The summary shows outfit, last place, play time, last saved and discovered places.
  - It never shows memories; a secret place is shown by its public parent.
- **Nova aventura** with progress asks "Você já tem uma aventura em andamento. Deseja
  começar uma nova?". The old adventure is written and backed up before it is replaced.
- **Pause menu** (START): Continuar, Salvar progresso, Configurações, Voltar ao menu
  principal.
- **BMO's menu** (SELECT, or a tap on BMO in the top-right corner): Missões, Mapa de
  Aventuras, Projeto Cartografia (once active), Memórias (found ones only; revisitable ones
  open again), Catedex, Títulos ([titles.md](titles.md)), Conversar, Luz (day light:
  follow the clock or a fixed day, sunset or night; [overworld.md](overworld.md#daylight)). See [worldmap.md](worldmap.md).
- **Restore order** (`resolveRestore`):
  1. the saved position, if its map exists and the position is not inside a wall
     (`positionIsSafe`);
  2. otherwise the checkpoint's spawn;
  3. otherwise the map's entrance;
  4. a removed map → the checkpoint → the starting place (`START_SCENE`, Luís's apartment).

  Progress is never touched by a fallback.

- **Positions are never saved mid-action:** not during dialogue, menus, teleports or
  transitions (`savePosition` skips them), and fast travel clears the position until
  arrival. So a restore never lands mid-action. The cooking minigame saves the position
  before it starts and commits its result once, at the end ([cooking.md](cooking.md)); the
  future combat code should also save only at its own safe boundaries (the scheduler can be
  held with `scheduler.held`).

## Recovery

On boot (`GameSession.boot`):

1. Load the primary save. If it is corrupt, use the newest valid backup, then older ones.
   Corrupt copies are moved aside, and the player sees "Seu progresso foi recuperado a
   partir de um backup."
2. Compare with the local journal and keep the newer copy.
3. A save from a **newer game version** puts the store in read-only mode: it is never
   overwritten, and the title screen explains it.
4. If nothing can be read, a **recovery screen** appears. Nothing is deleted; "Começar nova
   aventura" is possible and the old files stay.
5. If the BMO backend does not answer, the game uses localStorage and keeps working.

Missing optional fields are never corruption: they get defaults.

## Migrations

`migrations.ts`: `MIGRATIONS[n]` turns a raw save of version _n_ into _n + 1_.

- They run in sequence (v1 → v2 → ...).
- Migrated data is validated (`parseSave`) before use.
- The first write after a migration rotates the backups, so the old-version copy is kept.
- Renamed stable ids go through `renameKeys` inside a migration. Player-facing names can
  change without that.

v1 → v2 (this release):

- adds `meta` (`createdAt` = the first discovery);
- turns memory timestamps into progress entries (ordered by time, already notified);
- moves the v1 `settings` (volume, mute) into the settings store;
- adds the new domains, empty.

To change the schema: bump `CURRENT_SCHEMA_VERSION`, add `MIGRATIONS[old]`, update the
types and `parseSave`, and add a test with a real save of the old version.

## Two adventures (save slots)

The game keeps two independent adventures. `state/slots.ts` defines them:

| Slot        | Name       | Backend folder               | Browser journal                        |
| ----------- | ---------- | ---------------------------- | -------------------------------------- |
| `main`      | Aventura 1 | `data/game/slots/main/`      | `bmo:be-more-affection:save`           |
| `aventura2` | Aventura 2 | `data/game/slots/aventura2/` | `bmo:be-more-affection:save:aventura2` |

- `main` is the original slot, so an existing save is "Aventura 1" with no migration.
- Each slot has its own save, backups, corrupted copies and journal. The settings are shared.
- The title screen shows the slot name above the summary.
- "Trocar de aventura" lists both slots with their play time and last place, or "vazia".
  Picking the other one does this:
  1. it saves the current adventure;
  2. it boots a session on the chosen slot (`GameSession.switchSlot`);
  3. it puts that session in the Phaser registry;
  4. it restarts the title screen.
- "Nova aventura" replaces only the slot in use, after the usual confirmation and backup.
- The game opens with the last slot played (`bmo:be-more-affection:active-slot`).
- `GameSession.previewSlot` reads the other slot for the list and never writes anything.

## Integrating a new gameplay system

- **Read** from `this.save.data` (scenes) or `session.store.data`.
- **Write** through actions so the change is validated, idempotent and autosaved:
  - single changes: `gameState.startQuest(id)`, `gameState.completeObjective(q, o)`,
    `gameState.addItem(id, n, 'unique')`, `gameState.setWorldObject(map, object, 'opened')`;
  - several domains at once (one atomic save change), e.g. a recipe page that is a
    collectible, an inventory entry and a quest objective:

    ```ts
    gameState.transaction("recipe_page", (d) => {
      collect(d, page);
      completeObjective(d, "receitas_perdidas", "pagina_ceviche");
    });
    ```
- **Priority:** `important` for anything the player would be sad to lose, `normal` for small
  progress, `passive` for continuous state.
- **Rewards:** give them an `id` (`completeQuest(d, id, [{ id, apply }])`,
  `completeMinigame(...)`). They are granted once, even after reloading.
- **Cutscenes / one-time events:** `beginEvent` when it starts, `completeEvent` when it
  ends. A closed game leaves it pending, so it can trigger again; a completed one never
  replays automatically. Replayable memories stay open through the memory viewers.
- **World objects:** a stable id in a Tiled custom property; state through
  `setWorldObject(mapId, objectId, state)`. On entering a map, rebuild from
  `worldObjectState`.
- **Minigames:** save only at your own safe boundaries (start: nothing; end:
  `completeMinigame`). Hold autosave while a run is in progress if needed
  (`scheduler.held++` / `--`).
- **Dungeons:** permanent progress (doors, puzzles, chests, keys, pages, bosses) always
  persists. `DungeonResetPolicy` and `applyDungeonReset` choose what resets on re-entry.
  Enemies are never saved.
- **Never** store definitions, media, Phaser objects, velocities or animation frames.

## Development tools

In the DevPanel (backtick key, dev builds only), the **Save** section can:

- inspect the save (all of it, or one domain: places, memories, quests, inventory, world
  objects, dungeon, recipes...) and see the revision and pending changes;
- force an autosave or simulate save failures;
- reload the save;
- export it, or import a validated save (backed up first);
- reset one domain or everything (with confirmation; a backup is created first).

The save holds ids only, so no photos, recordings or device data show there.

Other dev options:

- open a map directly with `?map=<scene>`;
- backend files are in `data/game/slots/main/` (Aventura 1) and `data/game/slots/aventura2/`
  (Aventura 2);
- restore a backup with `POST /api/game/saves/main/restore {"source": "backup:2"}`.

## Tests

- **Frontend** (`state/save-system.test.ts`):
  - persistence of every domain through a restart;
  - idempotency: memories, quests, rewards, pages, cooking, minigames and events;
  - the autosave scheduler: coalescing, priorities, no empty writes, no overlap,
    stale-revision refusal, retry after failure, manual confirmation;
  - recovery: corrupt primary and journal, newer journal, newer schema read-only,
    unrecoverable;
  - migrations: v1 → v2, settings carried over;
  - save slots: independent adventures, switching saves the current one, reopening on the
    last slot played;
  - checkpoints: removed map, position in a wall;
  - BMO mode switching.
- **Backend** (`tests/test_saves.py`):
  - atomic writes and backup rotation;
  - revision and schema guards;
  - corrupt primary quarantined (never backed up);
  - crash between renames still recoverable;
  - restore, validation, settings and the HTTP API.

**Not verified:** real power loss on Raspberry Pi hardware. The design follows the usual
safe sequence (temp file, fsync, rename, directory fsync), but durability on the BMO's
microSD must be tested on the device: unplug it during play and check the save loads
(primary or newest backup).
