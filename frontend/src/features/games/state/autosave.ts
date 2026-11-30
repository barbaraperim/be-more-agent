import { SaveConflictError, type SaveRepository, type WriteOptions } from './repository';
import type { SaveChange, SavePriority, SaveStore } from './save';

/**
 * AutosaveScheduler: decides WHEN the adventure reaches durable storage.
 *
 * - `important` changes (discoveries, quests, unique items, outfit, transitions): ~0.4 s.
 * - `normal` changes: debounced (5 s), many changes coalesce into one write.
 * - `passive` changes (position, fog, play time): only with the periodic save (45 s) when
 *   something changed, or with any other save. Never every frame.
 * - One write at a time; changes made during a write trigger one more write afterwards.
 * - Each write carries the store's revision; the repository refuses older revisions, so a slow
 *   old write can never overwrite newer progress. Unsaved changes stay "dirty" until a write
 *   succeeds; failures retry with backoff without blocking the game.
 */
export interface AutosaveConfig {
  importantDelayMs: number;
  debounceMs: number;
  periodicMs: number;
  retryBaseMs: number;
  retryMaxMs: number;
}

export const DEFAULT_AUTOSAVE: AutosaveConfig = {
  importantDelayMs: 400,
  debounceMs: 5000,
  periodicMs: 45_000,
  retryBaseMs: 2000,
  retryMaxMs: 60_000,
};

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'failed';

export interface StatusEvent {
  status: SaveStatus;
  /** Manual saves show a message; autosaves only the small indicator. */
  manual: boolean;
  error?: string;
}

export class AutosaveScheduler {
  private persisted: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dueAt = Infinity;
  private periodic: ReturnType<typeof setInterval> | null = null;
  private inFlight: Promise<boolean> | null = null;
  /** A write is already chained after the one in flight. */
  private chained = false;
  private failures = 0;
  private unsubscribe: (() => void) | null = null;
  private readonly listeners = new Set<(e: StatusEvent) => void>();
  private lastStatus: SaveStatus = 'idle';
  /** Pause automatic writes (e.g. while a minigame runs between its safe boundaries). */
  held = 0;
  /** Writes since start (dev tools / tests). */
  writes = 0;

  constructor(
    private readonly store: SaveStore,
    private readonly repo: SaveRepository,
    private readonly config: AutosaveConfig = DEFAULT_AUTOSAVE,
    private readonly slot?: string,
  ) {
    this.persisted = store.revision;
  }

  get dirty(): boolean {
    return this.store.revision > this.persisted;
  }

  get persistedRevision(): number {
    return this.persisted;
  }

  get status(): SaveStatus {
    return this.lastStatus;
  }

  /** The loaded save is already durable at this revision. */
  markPersisted(revision = this.store.revision): void {
    this.persisted = Math.max(this.persisted, revision);
  }

  start(): void {
    if (this.unsubscribe) return;
    this.unsubscribe = this.store.subscribe((c) => this.onChange(c));
    this.periodic = setInterval(() => {
      if (this.dirty && this.held === 0) void this.write({ reason: 'periodic' });
    }, this.config.periodicMs);
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.periodic) clearInterval(this.periodic);
    this.periodic = null;
    this.clearTimer();
  }

  onStatus(listener: (e: StatusEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Writes now if anything is unsaved. True when everything is durable. */
  async flush(
    reason = 'flush',
    options: Partial<WriteOptions> = {},
    /** Write even if nothing changed since the last write (e.g. a migrated save). */
    always = false,
  ): Promise<boolean> {
    this.clearTimer();
    if (this.inFlight) await this.inFlight;
    if (!this.dirty && !options.force && !always) return true;
    return this.write({ ...options, reason }, false, always);
  }

  /**
   * "Salvar progresso": waits for the storage's confirmation. Resolves true only when the
   * current state is durable (never claims success before that).
   */
  async saveManually(): Promise<boolean> {
    this.clearTimer();
    if (this.inFlight) await this.inFlight;
    return this.write({ reason: 'manual' }, true, true);
  }

  private onChange(change: SaveChange): void {
    if (change.priority === 'passive') return;
    const delay = delayFor(change.priority, this.config);
    this.schedule(delay);
  }

  private schedule(delay: number): void {
    const at = Date.now() + delay;
    if (this.timer && at >= this.dueAt) return; // an earlier write is already planned
    this.clearTimer();
    this.dueAt = at;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.dueAt = Infinity;
      if (this.held > 0) {
        this.schedule(this.config.debounceMs);
        return;
      }
      void this.write({ reason: 'autosave' });
    }, delay);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.dueAt = Infinity;
  }

  private write(options: WriteOptions, manual = false, always = false): Promise<boolean> {
    if (this.inFlight) {
      // Coalesce: after the current write, one more (it will carry everything).
      this.chained = true;
      return this.inFlight.then(() => {
        this.chained = false;
        return this.dirty || always ? this.write(options, manual, always) : true;
      });
    }
    if (this.store.readOnly) {
      this.emit({ status: 'failed', manual, error: 'read-only' });
      return Promise.resolve(false);
    }
    const snapshot = this.store.snapshot();
    const revision = snapshot.meta.revision;
    this.emit({ status: 'saving', manual });
    this.inFlight = this.repo
      .write(snapshot, options, this.slot)
      .then(() => {
        this.writes++;
        this.failures = 0;
        this.markPersisted(revision);
        this.emit({ status: 'saved', manual });
        return true;
      })
      .catch((err: unknown) => {
        const conflict = err instanceof SaveConflictError;
        this.emit({ status: 'failed', manual, error: String(err) });
        if (!conflict) {
          // Keep the changes dirty and try again later, without blocking the game.
          this.failures++;
          const wait = Math.min(
            this.config.retryMaxMs,
            this.config.retryBaseMs * 2 ** (this.failures - 1),
          );
          this.schedule(wait);
        }
        return false;
      })
      .finally(() => {
        this.inFlight = null;
        if (this.dirty && !this.timer && !this.chained && this.failures === 0) {
          this.schedule(this.config.debounceMs);
        }
      });
    return this.inFlight;
  }

  private emit(e: StatusEvent): void {
    this.lastStatus = e.status;
    for (const l of this.listeners) l(e);
  }
}

function delayFor(priority: SavePriority, config: AutosaveConfig): number {
  return priority === 'important' ? config.importantDelayMs : config.debounceMs;
}
