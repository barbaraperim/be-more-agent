/**
 * Save schema migrations. Each entry takes a raw save of version N to version N + 1, without
 * losing progress: missing fields get defaults later (parseSave), renamed fields and stable-id
 * renames are moved here, unknown ids are kept.
 *
 * To change the schema:
 * 1. bump CURRENT_SCHEMA_VERSION;
 * 2. add `MIGRATIONS[old]` (raw → raw, pure, never throws on missing fields);
 * 3. update save.ts types/parse and add a test with a real save of the old version.
 * The session backs the save up before writing a migrated version (see session.ts).
 */
export const CURRENT_SCHEMA_VERSION = 2 as const;

type Raw = Record<string, unknown>;
export type Migration = (save: Raw) => Raw;

export class UnsupportedSaveVersionError extends Error {
  constructor(readonly version: number) {
    super(`Save schema ${version} is newer than this game (${CURRENT_SCHEMA_VERSION}).`);
    this.name = 'UnsupportedSaveVersionError';
  }
}

const obj = (v: unknown): Raw =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {};

/**
 * Stable-id renames, applied by the migration that introduces them. Example for a future
 * version: `{ locations: { old_id: 'new_id' } }`. Player-facing names may change freely;
 * ids only change through here.
 */
export function renameKeys(record: unknown, renames: Readonly<Record<string, string>>): Raw {
  const out: Raw = {};
  for (const [k, v] of Object.entries(obj(record))) out[renames[k] ?? k] = v;
  return out;
}

export const MIGRATIONS: Readonly<Record<number, Migration>> = {
  /**
   * v1 → v2: metadata, memory progress objects (with discovery order), settings moved out of
   * the adventure (the session copies them to the settings store), new empty domains.
   */
  1: (save) => {
    const stamps = Object.entries(obj(save.memories))
      .filter((e): e is [string, string] => typeof e[1] === 'string')
      .sort(([, a], [, b]) => a.localeCompare(b));
    const memories: Raw = {};
    stamps.forEach(([id, at], i) => {
      // Already shown when they were found in v1 (notifications were immediate).
      memories[id] = { at, order: i + 1, notified: true, viewed: false };
    });
    const times = [
      ...stamps.map(([, at]) => at),
      ...Object.values(obj(obj(save.exploration).locations)).map((l) => obj(l).at),
    ].filter((t): t is string => typeof t === 'string' && !Number.isNaN(Date.parse(t)));
    const createdAt = times.sort()[0];
    // Settings left the adventure (the session copies them to the settings store first).
    const rest = Object.fromEntries(Object.entries(save).filter(([k]) => k !== 'settings'));
    return {
      ...rest,
      version: 2,
      meta: { ...obj(save.meta), ...(createdAt ? { createdAt } : {}) },
      memories,
    };
  },
};

export interface MigrationResult {
  data: Raw;
  from: number;
  to: number;
}

/** Runs every migration from the save's version to the current one. */
export function migrateSave(raw: Raw): MigrationResult {
  const from =
    typeof raw.version === 'number' && Number.isInteger(raw.version) && raw.version > 0
      ? raw.version
      : 1;
  if (from > CURRENT_SCHEMA_VERSION) throw new UnsupportedSaveVersionError(from);
  let data = raw;
  for (let v = from; v < CURRENT_SCHEMA_VERSION; v++) {
    const step = MIGRATIONS[v];
    if (!step) throw new Error(`No save migration from version ${v}`);
    data = step(data);
  }
  return { data, from, to: CURRENT_SCHEMA_VERSION };
}

/** Settings stored inside v1 saves (moved to the settings store by the session). */
export function legacySettings(raw: unknown): { volume?: number; muted?: boolean } | null {
  const r = obj(raw);
  if (r.version !== 1 && r.version !== undefined) return null;
  const s = obj(r.settings);
  if (Object.keys(s).length === 0) return null;
  return {
    ...(typeof s.volume === 'number' ? { volume: s.volume } : {}),
    ...(typeof s.muted === 'boolean' ? { muted: s.muted } : {}),
  };
}
