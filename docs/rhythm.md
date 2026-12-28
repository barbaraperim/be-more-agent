# Rhythm minigame & Record Collection

Luís dances to music with the D-pad: four lanes (← ↓ ↑ →), notes falling onto the receptors,
taps and holds. A single engine and a single scene, `rhythm_minigame`, serves two venues:

| Venue                       | Where                                        | Title                 | Songs                                                                                                                    |
| --------------------------- | -------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `golden_park_record_player` | Babi's apartment, the record player          | "Dançando na sala"    | The records Luís has collected (**Coleção de Discos**)                                                                   |
| `uba_taverna_music`         | UBA Taverna, the speaker ("Caixinha de som") | "Dançando na taverna" | The venue's playlist (Noite no UBA, Forró do Pátio, and the owner's funk and forró, which are on no record) + challenges |

Nobody fails a song: there is no health bar and no game over. Results are a class
("O importante é dançar!" → "Estrela da pista!"), never an affection score.

## How it plays

1. Record player: **Ver coleção de discos** only (Ouvir and Dançar are inside; with Babi
   around, a record also offers **Dançar com a Babi**, which counts as "Dançando na sala" as soon as the song starts, even
   if Luís leaves before the end, and
   **Ouvir com a Babi no sofá**: the record goes on and they sit together, the shared "Ouvir
   música juntos" that completes Chapter II's "um disco"). Speaker:
   **Dançar** (when she is with Luís, then "Com quem?": **Com a Babi** / **Sozinho**). Challenges
   are met by any song danced; the speaker has no separate challenge entry.
2. The venue's own music and ambience are suspended (Phaser sounds are global) and restored
   afterwards, in a `finally` — also when the scene fails or is quit.
3. Song select: ↑ ↓ song, ← → difficulty, A for the actions (Jogar, Ouvir prévia, Ouvir,
   Alterar dificuldade, Configurações de ritmo). Songs without a beatmap say "Só para ouvir";
   owner songs whose file is missing say "sem gravação".
4. Countdown (3, 2, 1, Vai!) on the metronome, the song, then the results screen: points,
   accuracy, max combo, judgments, holds, new personal best, challenges completed, records
   collected. **Jogar novamente / Escolher outra música / Continuar ouvindo / Voltar**.
5. START pauses (and so does leaving the browser tab). Resuming rewinds a short lead-in.
   **Sair da música** never counts.

Judgments (± ms around a note): Tranquilo 70 / 130 / 200, Animado and Insano 50 / 100 / 160.
Perfeito 1000, Ótimo 700, Bom 400, Errou 0; finishing a hold adds 300 (letting go up to
120 ms early still counts). A press with no note near does nothing; holding a direction never
repeats. Accuracy is weighted (1 / 0.7 / 0.4 / 0) over the notes judged so far.

## Architecture

Everything under `frontend/src/features/games/rhythm/` is pure and tested, except `art.ts` and
`dancers.ts` (Phaser).

| Module           | Role                                                                                                  |
| ---------------- | ----------------------------------------------------------------------------------------------------- |
| `types.ts`       | Lanes, difficulties, notes, beatmaps, tracks, records, venues, sessions, results                      |
| `beatmap.ts`     | `checkBeatmap` (parse + validate), `timingIssues`, `serializeBeatmap` — shared by game, editor, tests |
| `judge.ts`       | `RhythmJudge`: windows, points, combo, holds, accuracy, classes                                       |
| `clock.ts`       | `SongClock`: song time from the `AudioContext` (never `Date.now`), pause / resume / seek              |
| `calibration.ts` | Median offset from metronome taps, clamped to ±300 ms                                                 |
| `performance.ts` | `RhythmPerformance`: ready → countdown → playing ⇄ paused → finished / cancelled; `prepareTrack`      |
| `progress.ts`    | `commitRhythm` (idempotent by session id), personal bests, challenges, rewards                        |
| `records.ts`     | `RECORDS`, discovery / collection conditions, `recordStatus` (derived), announcements                 |
| `tracks.ts`      | `TRACKS` (audio, beatmaps, preview, origin)                                                           |
| `venues.ts`      | `VENUES`, `CHALLENGES`                                                                                |
| `dance.ts`       | Dance hooks → moves (`moveFor`)                                                                       |
| `layout.ts`      | Lane geometry, note speed                                                                             |
| `launch.ts`      | `RhythmInput` / `RhythmOutcome`; `lifecycle.ts`: `runRhythm` (suspend → run → restore)                |
| `content.ts`     | pt-BR text, lane colours                                                                              |

`scenes/RhythmScene.ts` is the scene (lazy chunk). `ExplorationScene.startRhythm` launches it
through the `MinigameManager`; `BabiApartmentScene` and `UbaTavernaScene` call it from their
menus and companion activities (`dance_together_golden_park`, `dance_together_uba`).

### Save, settings and events

- Save section `rhythm` (see [save-system.md](save-system.md)): records discovered / collected /
  announced, per-track bests and completions, venue sessions, venues heard, challenges, shared
  dances, the last 40 committed session ids, one-time rewards. Undiscovered records are not
  listed.
- Device settings (not the save): `rhythmOffsetMs` (±300), `noteSpeed` (1–5),
  `rhythmEffects` (full / reduced / off).
- Gameplay events: `record.discovered`, `record.collected`, `rhythm.sessionStarted`,
  `rhythm.trackCompleted`, `rhythm.personalBestAchieved`, `rhythm.challengeCompleted`,
  `rhythm.sharedDanceCompleted`.

## Media rules

- **Original** songs (`origin: 'original'`) are composed by
  `frontend/game-design/generator/rhythm_music.py`; their audio and beatmaps are in
  `public/assets/` (version-controlled).
- **Owner** songs (`origin: 'owner'`) are the owner's own files in `public/personal/`
  (see `public/personal/README.md`). Photos, Luís's recording and the beatmaps are
  version-controlled; the commercial songs in `personal/music/` stay local (git-ignored), so the
  public site lists them as "sem gravação". The game works without them:
  the scene probes each file (HEAD + content type) and each beatmap (fetch + JSON).
- Nothing is downloaded, nothing is streamed from Spotify, no album art is generated or
  fetched. **All Gummed Up Inside** (Luís's recording) is listen-only: never charted,
  synthesised or recreated.
- `vite build` copies `public/` into `dist/`, so a local `dist/` contains `personal/music/`.
  GitHub Pages is built in CI from the repository (`.github/workflows/pages.yml`), without it;
  never publish a local build.

## How to add…

### A song

1. Put the file in place:
   - original: add a `Song` to `rhythm_music.py` and run it (`python
game-design/generator/rhythm_music.py` from `frontend/`);
   - owner: copy it to `public/personal/music/<name>.mp3` and add a row to
     `public/personal/README.md`. Long songs are cut to an excerpt of about two minutes
     (from a quiet point to the natural ending), e.g. `ffmpeg -i song.mp3 -ss 75 -af
"afade=t=in:d=1.2" -c:a libmp3lame -q:a 4 out.mp3`. After cutting, update `durationMs`
     and re-run the draft generator.
2. Add a `RhythmTrackDefinition` to `TRACKS` (`tracks.ts`): `id` (snake_case), `title`,
   `artist`, `durationMs` (exact; `ffprobe` it), `audio` (`key`, `url`, `personal: true` for
   owner files), `beatmaps` (`maps(id, ALL)` or `personalMaps(id)`), optional `bpm`,
   `preview`, `memoryRefs`, and `origin`.
3. Put it on a record (below) or in a venue's `playlist`.

### A beatmap

A beatmap is `public/assets/games/rhythm/<track>/<difficulty>.json` (original) or
`public/personal/rhythm/<track>/<difficulty>.json` (owner):

```json
{
  "version": 1,
  "trackId": "noite_na_uba",
  "difficulty": "tranquilo",
  "offsetMs": 0,
  "bpm": 104,
  "notes": [
    { "timeMs": 4615, "lane": "down", "type": "tap" },
    { "timeMs": 6923, "lane": "up", "type": "hold", "durationMs": 480 }
  ]
}
```

Rules (`beatmap.ts`, enforced by the game, the editor, the generators and the tests): one note
at a time (≥ 60 ms apart — no chords), nothing starts while a hold is held, ≥ 110 ms between
notes in the same lane, holds ≥ 120 ms, nothing after the end of the song. A file that breaks
them is refused with "O mapa de notas desta música tem problemas."

Three ways to make one:

- **Automatic draft (owner songs):** `python game-design/generator/rhythm_draft.py
[track_id]` (from `frontend/`; needs ffmpeg and numpy). It detects onsets (spectral flux),
  estimates the tempo, tracks the beats, keeps the strongest candidates per 10 s window at
  each difficulty's density and spacing, follows the melody's contour for the lanes and turns
  sustained stretches into holds. It validates before writing. Only tracks listed in its
  `DRAFTS` are charted (currently Maybe This Time and Lover, You Should've Come Over); it
  refuses All Gummed Up Inside. Re-running it overwrites the drafts.
- **Dev beatmap editor:** `npm run dev`, open `/rhythm-editor.html` (development only, not
  in the build). Load a game song or a local file (nothing is uploaded), **Importar** a draft,
  then refine:
  - Space: play / pause; speed control for slow practice; click the ruler to seek.
  - **● Gravar**: press the arrows along with the music; holding ≥ 220 ms records a hold.
  - Click a note to select it: 1–4 lane, `,` `.` nudge 10 ms, H tap ⇄ hold, `[` `]` hold
    length, Delete removes. BPM snap and offset; preview clicks.
  - **Validar**, then **Exportar JSON** and save the file at the path above.
- **Original songs:** derived from the score by `rhythm_music.py` (do not hand-edit; change
  the song and regenerate). `manifest.json` and the tests check durations and BPMs.

The calibration offset (per device) and the chart's `offsetMs` add up; set `offsetMs` only to
fix a chart that is early or late for everybody.

### A difficulty

1. `DIFFICULTIES` in `types.ts` (order = display order).
2. `WINDOWS` in `judge.ts` and `DIFFICULTY_LABELS` in `content.ts`.
3. The generators: `DIFFICULTIES` in `rhythm_music.py` (and how it thins / fills the melody),
   `LEVELS` in `rhythm_draft.py`; regenerate. `tracks.ts` lists maps for `ALL`.
4. The tests that enumerate difficulties (`rhythm.test.ts`) and the save parser (bests are
   keyed by difficulty).

### Showing a record

Records in the collection can be shown to a few people ("Mostrar um disco": Lestat, the UBA
musician, art student and vampire fan, the librarian). They react, once specially for some
records, and the record is never used up. See [discoveries.md](discoveries.md). A new record
needs nothing: every listener has a line for any record.

### A collectible record

Add a `RecordDefinition` to `RECORDS` (`records.ts`): `id`, `title`, `artist`, `format`
(`vinyl` / `recording`), `description` (nothing invented about real people or gifts), `cover`
(`generated` with three colours, or `photo` with an owner file in `personal/`), `tracks`,
`discovery` and `collection` conditions, `onShelf`, optional `memoryRefs`. Conditions:
`start`, `memory` (a memory was found), `track_completed`, `venue_session`, `heard_at` (a
venue's music was heard). Records found later show "Novo disco descoberto!" once. A record
without tracks is decoration on the shelf. Update the collection-order test.

### A venue

1. A `RhythmVenueDefinition` in `VENUES` (`venues.ts`): `id`, `title`, `scene`, `stage`,
   `source` (`collection` / `playlist`), `playlist`, `sharedActivityId`, `audience`.
2. A stage painter in `art.ts` (`drawLivingRoom` / `drawUbaCourtyard` are the examples) and its
   case in `RhythmScene.createStage`.
3. In the world scene: a menu entry that calls `startRhythm({ venueId, mode, withBabi, ... })`
   and, if its music plays through Phaser, `suspendAmbience` / `restoreAmbience` overrides.
4. A companion activity in `companions/activities.ts` for dancing together, handled by the
   scene. Optional challenges in `CHALLENGES` (`venueId`, `trackId`, `difficulty`, `goal`).

### A dance animation

Moves are built from the standard 4-direction walk / idle frames, so any character with the
usual sheet can dance. To add one:

1. Add it to `DanceMove` (`dance.ts`) and return it from `moveFor` for the hooks and roles
   that should use it (`start`, `beat`, `phrase`, `hit`, `combo`, `miss`, `complete`;
   `player`, `partner`, `audience`; the `vampire` outfit variant). The partner (Babi) follows
   only the music, never the player's hits or misses.
2. Implement it in `Dancer.play` (`dancers.ts`) with tweens and facings, scaled by the effects
   setting, and add a case to the `dance.ts` tests. A character with real dance frames can
   play them there instead.

### A music-related memory

Memories are defined in `state/memories.ts` and found in the world (see the scene that awards
them, e.g. `LuisApartmentScene` for `shower_song`). To tie music to one:

- reference it from the track or record (`memoryRefs`);
- or make it unlock a record: `discovery` / `collection` `{ type: 'memory', memoryId }`
  (Gravações do Luís works like this).

Use only memories and media the owner provides; never invent a memory, a conversation or the
story of a gift.

## Tests

`rhythm/rhythm.test.ts` covers the brief's section 30: beatmap validation, judging windows and
holds, the clock (pause / resume / seek), calibration, the performance controller, idempotent
commits, records and challenges, dance hooks, save parsing and the original assets' manifest.
`babi/babi.test.ts` checks the record / track wiring. Owner files are never required by the
tests.
