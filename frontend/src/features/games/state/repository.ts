import type { SaveData, StorageLike } from './save';
import type { GameSettings } from './settings';
import type { SaveCandidate } from './validator';

/**
 * Durable storage for adventures (SaveRepository) and settings.
 *
 * - `BackendSaveRepository`: the BMO's local backend (authoritative on the device): JSON files
 *   written atomically with fsync and rotating backups (backend/app/saves). Offline: it is a
 *   process on the same Raspberry Pi; it does not depend on the AI assistant.
 * - `LocalSaveRepository`: localStorage, for browser development without the backend (and the
 *   fallback when the backend is not running). Same slot/backup layout.
 *
 * Both keep: the primary save, `backup:1` (the previous valid save) and two older historical
 * backups, rotated at most every BACKUP_INTERVAL_MS or before destructive operations.
 */
export const DEFAULT_SLOT = 'main';
export const BACKUP_COUNT = 3;
export const BACKUP_INTERVAL_MS = 10 * 60 * 1000;

export interface WriteOptions {
  /** Why: autosave, manual, new_game, migration, import, restore... */
  reason: string;
  /** Rotate the historical backups now (before destructive operations / migrations). */
  backup?: boolean;
  /** Replace even an adventure with another saveId / newer revision (new game, import, restore). */
  force?: boolean;
}

export interface SlotSummary {
  slot: string;
  savedAt: string | null;
  backups: number;
}

/** The stored revision is newer: this (older) write was refused. */
export class SaveConflictError extends Error {
  constructor(message = 'A newer save already exists') {
    super(message);
    this.name = 'SaveConflictError';
  }
}

export interface SaveRepository {
  readonly kind: 'backend' | 'local';
  /** Primary first, then backups newest → oldest (texts as stored, possibly corrupt). */
  load(slot?: string): Promise<SaveCandidate[]>;
  /** Resolves only once the save is durable (backend: fsynced). */
  write(save: SaveData, options: WriteOptions, slot?: string): Promise<void>;
  /** Moves a corrupt copy aside (never deleted). */
  quarantine(source: string, slot?: string): Promise<void>;
  list(): Promise<SlotSummary[]>;
  loadSettings(): Promise<GameSettings | null>;
  writeSettings(settings: GameSettings): Promise<void>;
}

// --- browser ------------------------------------------------------------------------------------

const LOCAL_PREFIX = 'bmo:be-more-affection:slot';

export class LocalSaveRepository implements SaveRepository {
  readonly kind = 'local' as const;
  /** Dev tools: make the next writes fail. */
  failWrites = false;

  constructor(
    private readonly storage: StorageLike,
    private readonly now: () => number = () => Date.now(),
  ) {}

  private key(slot: string, part = ''): string {
    return `${LOCAL_PREFIX}:${slot}${part}`;
  }

  async load(slot = DEFAULT_SLOT): Promise<SaveCandidate[]> {
    const out: SaveCandidate[] = [
      { source: 'primary', text: this.storage.getItem(this.key(slot)) },
    ];
    for (let i = 1; i <= BACKUP_COUNT; i++) {
      out.push({
        source: `backup:${i}`,
        text: this.storage.getItem(this.key(slot, `:backup:${i}`)),
      });
    }
    return out;
  }

  async write(save: SaveData, options: WriteOptions, slot = DEFAULT_SLOT): Promise<void> {
    if (this.failWrites) throw new Error('Simulated save failure');
    const current = this.storage.getItem(this.key(slot));
    if (current && !options.force) guardRevision(current, save);
    const text = JSON.stringify(save);
    if (current && current !== text) {
      const last = Number(this.storage.getItem(this.key(slot, ':backup-at')) ?? 0);
      if (options.backup || this.now() - last >= BACKUP_INTERVAL_MS) {
        for (let i = BACKUP_COUNT; i > 1; i--) {
          const older = this.storage.getItem(this.key(slot, `:backup:${i - 1}`));
          if (older) this.storage.setItem(this.key(slot, `:backup:${i}`), older);
        }
        this.storage.setItem(this.key(slot, ':backup-at'), String(this.now()));
      }
      // backup:1 is always the previous valid save.
      if (isJson(current)) this.storage.setItem(this.key(slot, ':backup:1'), current);
    }
    this.storage.setItem(this.key(slot), text);
  }

  async quarantine(source: string, slot = DEFAULT_SLOT): Promise<void> {
    const part = source === 'primary' ? '' : `:${source}`;
    const text = this.storage.getItem(this.key(slot, part));
    if (!text) return;
    this.storage.setItem(this.key(slot, `:corrupted:${this.now()}`), text);
    this.storage.removeItem?.(this.key(slot, part));
  }

  async list(): Promise<SlotSummary[]> {
    const text = this.storage.getItem(this.key(DEFAULT_SLOT));
    if (!text) return [];
    let savedAt: string | null = null;
    try {
      savedAt = (JSON.parse(text) as { meta?: { savedAt?: string } }).meta?.savedAt ?? null;
    } catch {
      savedAt = null;
    }
    const backups = [1, 2, 3].filter((i) =>
      this.storage.getItem(this.key(DEFAULT_SLOT, `:backup:${i}`)),
    ).length;
    return [{ slot: DEFAULT_SLOT, savedAt, backups }];
  }

  async loadSettings(): Promise<GameSettings | null> {
    return null; // The settings store already reads localStorage.
  }

  async writeSettings(): Promise<void> {
    // The settings store already writes localStorage.
  }
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** Refuses a write older than what is stored for the same adventure (or a newer schema). */
function guardRevision(storedText: string, incoming: SaveData): void {
  let stored: { version?: number; meta?: { saveId?: string; revision?: number } };
  try {
    stored = JSON.parse(storedText) as typeof stored;
  } catch {
    return; // A corrupt primary never blocks a good save.
  }
  if (typeof stored.version === 'number' && stored.version > incoming.version) {
    throw new SaveConflictError('The stored save is from a newer game version');
  }
  if (
    stored.meta?.saveId === incoming.meta.saveId &&
    (stored.meta.revision ?? 0) > incoming.meta.revision
  ) {
    throw new SaveConflictError();
  }
}

// --- BMO backend ------------------------------------------------------------------------------

const API = '/api/game';
const TIMEOUT_MS = 4000;

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(`${API}${path}`, {
      ...init,
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    });
  } finally {
    clearTimeout(timer);
  }
}

export class BackendSaveRepository implements SaveRepository {
  readonly kind = 'backend' as const;
  failWrites = false;

  /**
   * `summarize`: the small read-only projection BMO's assistant may read
   * (adventure/summary.ts), sent with every save so it always matches it. A failure there
   * never blocks the save.
   */
  constructor(private readonly summarize?: (save: SaveData) => unknown) {}

  private summaryOf(save: SaveData): unknown {
    try {
      return this.summarize?.(save);
    } catch {
      return undefined;
    }
  }

  /** True when the BMO backend's save API answers (it runs locally: no internet needed). */
  static async available(): Promise<boolean> {
    try {
      const res = await request('/saves');
      return res.ok;
    } catch {
      return false;
    }
  }

  async load(slot = DEFAULT_SLOT): Promise<SaveCandidate[]> {
    const res = await request(`/saves/${slot}`);
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`Load failed: ${res.status}`);
    const body = (await res.json()) as { candidates: SaveCandidate[] };
    return body.candidates;
  }

  async write(save: SaveData, options: WriteOptions, slot = DEFAULT_SLOT): Promise<void> {
    if (this.failWrites) throw new Error('Simulated save failure');
    const res = await request(`/saves/${slot}`, {
      method: 'PUT',
      body: JSON.stringify({
        save,
        reason: options.reason,
        backup: options.backup ?? false,
        force: options.force ?? false,
        summary: this.summaryOf(save),
      }),
    });
    if (res.status === 409) throw new SaveConflictError(await res.text());
    if (!res.ok) throw new Error(`Save failed: ${res.status}`);
  }

  /** Last-chance write while the page is closing (keepalive: the browser finishes it). */
  writeOnUnload(save: SaveData, slot = DEFAULT_SLOT): void {
    try {
      void fetch(`${API}/saves/${slot}`, {
        method: 'PUT',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          save,
          reason: 'unload',
          backup: false,
          force: false,
          summary: this.summaryOf(save),
        }),
      });
    } catch {
      // The local journal still has it.
    }
  }

  async quarantine(source: string, slot = DEFAULT_SLOT): Promise<void> {
    await request(`/saves/${slot}/quarantine`, {
      method: 'POST',
      body: JSON.stringify({ source }),
    });
  }

  async list(): Promise<SlotSummary[]> {
    const res = await request('/saves');
    if (!res.ok) return [];
    return ((await res.json()) as { slots: SlotSummary[] }).slots;
  }

  async loadSettings(): Promise<GameSettings | null> {
    const res = await request('/settings');
    if (!res.ok) return null;
    return ((await res.json()) as { settings: GameSettings | null }).settings;
  }

  async writeSettings(settings: GameSettings): Promise<void> {
    await request('/settings', { method: 'PUT', body: JSON.stringify({ settings }) });
  }
}
