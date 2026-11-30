import { CURRENT_SCHEMA_VERSION, migrateSave, UnsupportedSaveVersionError } from './migrations';
import { parseSave, type SaveData } from './save';

/**
 * Save validation and recovery (pure: works the same for localStorage and backend files).
 *
 * A save is CORRUPT when it is not JSON, not an object, or has no usable version/metadata.
 * Missing optional fields are NOT corruption (they get defaults). A save from a newer game
 * version is UNSUPPORTED: it is never overwritten (the store goes read-only).
 */
export type ValidationResult =
  | { ok: true; save: SaveData; migratedFrom: number | null }
  | { ok: false; reason: 'corrupt' | 'unsupported'; detail: string; version?: number };

export function validateSave(text: string | null | undefined): ValidationResult {
  if (!text) return { ok: false, reason: 'corrupt', detail: 'empty' };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'corrupt', detail: 'not JSON' };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, reason: 'corrupt', detail: 'not an object' };
  }
  const r = raw as Record<string, unknown>;
  if (
    r.version !== undefined &&
    (typeof r.version !== 'number' || !Number.isInteger(r.version) || r.version < 1)
  ) {
    return { ok: false, reason: 'corrupt', detail: 'bad version' };
  }
  const version = (r.version as number | undefined) ?? 1;
  if (version > CURRENT_SCHEMA_VERSION) {
    return { ok: false, reason: 'unsupported', detail: `schema ${version}`, version };
  }
  if (version >= 2) {
    const meta = r.meta as Record<string, unknown> | undefined;
    if (!meta || typeof meta !== 'object' || typeof meta.saveId !== 'string') {
      return { ok: false, reason: 'corrupt', detail: 'missing metadata' };
    }
  }
  try {
    const migrated = version < CURRENT_SCHEMA_VERSION ? migrateSave(r).data : r;
    return {
      ok: true,
      save: parseSave(migrated),
      migratedFrom: version < CURRENT_SCHEMA_VERSION ? version : null,
    };
  } catch (err) {
    if (err instanceof UnsupportedSaveVersionError) {
      return { ok: false, reason: 'unsupported', detail: err.message, version: err.version };
    }
    return { ok: false, reason: 'corrupt', detail: String(err) };
  }
}

/** One stored copy of a save: the primary or a backup (newest first). */
export interface SaveCandidate {
  source: string;
  text: string | null;
}

export type RecoveryResult =
  | {
      status: 'loaded' | 'recovered';
      save: SaveData;
      source: string;
      migratedFrom: number | null;
      /** Copies that failed validation (kept for debugging, never deleted). */
      corrupt: string[];
    }
  | { status: 'empty' }
  | { status: 'unsupported'; source: string; version: number }
  | { status: 'unrecoverable'; corrupt: string[] };

/**
 * Picks the first valid copy: the primary, else the newest valid backup, then older ones.
 * An unsupported (newer) primary stops the search: the game must not continue an older copy
 * and later overwrite the newer save.
 */
export function recoverSave(candidates: readonly SaveCandidate[]): RecoveryResult {
  const present = candidates.filter((c) => c.text);
  if (present.length === 0) return { status: 'empty' };
  const corrupt: string[] = [];
  for (const [i, c] of present.entries()) {
    const v = validateSave(c.text);
    if (v.ok) {
      return {
        status: i === 0 && corrupt.length === 0 ? 'loaded' : 'recovered',
        save: v.save,
        source: c.source,
        migratedFrom: v.migratedFrom,
        corrupt,
      };
    }
    if (v.reason === 'unsupported')
      return { status: 'unsupported', source: c.source, version: v.version ?? 0 };
    corrupt.push(c.source);
  }
  return { status: 'unrecoverable', corrupt };
}

/** Which of two valid saves is newer: same adventure → higher revision; else later savedAt. */
export function newerSave(a: SaveData, b: SaveData): SaveData {
  if (a.meta.saveId === b.meta.saveId) return b.meta.revision > a.meta.revision ? b : a;
  return Date.parse(b.meta.savedAt) > Date.parse(a.meta.savedAt) ? b : a;
}
