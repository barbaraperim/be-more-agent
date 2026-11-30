import { GameState } from './actions';
import { AutosaveScheduler, DEFAULT_AUTOSAVE, type AutosaveConfig } from './autosave';
import { legacySettings } from './migrations';
import { BackendSaveRepository, LocalSaveRepository, type SaveRepository } from './repository';
import {
  SAVE_KEY,
  SaveStore,
  defaultStorage,
  emptySave,
  type SaveData,
  type StorageLike,
} from './save';
import { SettingsStore } from './settings';
import { newerSave, recoverSave, validateSave } from './validator';

/**
 * GameSession: the adventure's lifetime, independent of Phaser scenes and React components.
 *
 * boot():
 * 1. picks the durable repository (the BMO backend when it answers, else localStorage);
 * 2. loads the primary save, recovering from the newest valid backup if it is corrupt
 *    (corrupt copies are moved aside, never deleted);
 * 3. compares it with the local journal (the browser's copy, which may be newer after a crash
 *    between autosaves) and keeps the newer one;
 * 4. migrates old schemas (after backing the old copy up) and refuses saves from newer game
 *    versions (read-only: never overwritten);
 * 5. starts the autosave scheduler.
 *
 * The session survives the Phaser game being destroyed (switching BMO modes): coming back
 * reuses it; after a full restart, boot() restores the most recent valid save.
 */
export type SessionStatus = 'ready' | 'unsupported' | 'unrecoverable';

export interface SessionNotice {
  kind: 'recovered' | 'migrated' | 'unsupported' | 'unrecoverable' | 'offline';
  message: string;
}

export const MESSAGES = {
  recovered: 'Seu progresso foi recuperado a partir de um backup.',
  unsupported:
    'Este save é de uma versão mais nova do jogo. Ele foi preservado e não será alterado.',
  unrecoverable:
    'Não foi possível ler o progresso salvo. Os arquivos foram preservados; nada foi apagado.',
  saved: 'Progresso salvo!',
  saveFailed: 'Não foi possível salvar. Tente novamente.',
  saving: 'Salvando...',
  autosaved: 'Progresso salvo.',
  autosaveFailed: 'Não foi possível salvar.',
  newGameConfirm: 'Você já tem uma aventura em andamento. Deseja começar uma nova?',
} as const;

export interface BootOptions {
  storage?: StorageLike | null;
  repo?: SaveRepository;
  autosave?: AutosaveConfig;
  now?: () => Date;
  /** Don't attach page lifecycle listeners (tests). */
  headless?: boolean;
}

export interface SaveSummary {
  outfit: string | null;
  /** Last location id walked into (may be secret: the title screen shows its public parent). */
  lastLocation: string | null;
  /** Scene id of the last visited map. */
  scene: string | null;
  playtimeMs: number;
  savedAt: string;
  locationsDiscovered: number;
  questsCompleted: number;
}

let current: GameSession | null = null;
let booting: Promise<GameSession> | null = null;

export class GameSession {
  readonly gameState: GameState;
  readonly scheduler: AutosaveScheduler;
  private playClock: ReturnType<typeof setInterval> | null = null;
  private lastTick = Date.now();
  private detach: (() => void) | null = null;
  /** Shown once by the title screen (recovered from backup...). */
  notices: SessionNotice[] = [];

  private constructor(
    readonly store: SaveStore,
    readonly settings: SettingsStore,
    readonly repo: SaveRepository,
    public status: SessionStatus,
    private readonly storage: StorageLike | null,
    autosave: AutosaveConfig,
    private readonly now: () => Date,
  ) {
    this.gameState = new GameState(store);
    this.scheduler = new AutosaveScheduler(store, repo, autosave);
  }

  /** The current session, if the game was opened before (BMO mode switches keep it). */
  static get current(): GameSession | null {
    return current;
  }

  /** Boots once; later calls return the same session. */
  static boot(options: BootOptions = {}): Promise<GameSession> {
    if (current) return Promise.resolve(current);
    booting ??= GameSession.create(options).then((s) => {
      current = s;
      booting = null;
      return s;
    });
    return booting;
  }

  /** Tests / dev tools: forget the session (does not touch storage). */
  static reset(): void {
    current?.dispose();
    current = null;
    booting = null;
  }

  private static async create(options: BootOptions): Promise<GameSession> {
    const storage = options.storage === undefined ? defaultStorage() : options.storage;
    const now = options.now ?? (() => new Date());
    const repo =
      options.repo ??
      ((await BackendSaveRepository.available())
        ? new BackendSaveRepository()
        : new LocalSaveRepository(storage ?? memoryStorage()));
    const settings = new SettingsStore(storage);
    const notices: SessionNotice[] = [];

    // Durable copy (primary → backups).
    let candidates = [] as Awaited<ReturnType<SaveRepository['load']>>;
    try {
      candidates = await repo.load();
    } catch {
      notices.push({ kind: 'offline', message: 'offline' });
    }
    const durable = recoverSave(candidates);

    // Local journal (and settings stored inside v1 saves).
    let journalText: string | null = null;
    try {
      journalText = storage?.getItem(SAVE_KEY) ?? null;
    } catch {
      journalText = null;
    }
    const journal = validateSave(journalText);
    if (journalText && settings.isEmpty) {
      try {
        const legacy = legacySettings(JSON.parse(journalText));
        if (legacy)
          settings.update({ masterVolume: legacy.volume ?? 0.8, muted: legacy.muted ?? false });
      } catch {
        // Not JSON: nothing to import.
      }
    }
    if (repo.kind === 'backend' && settings.isEmpty) {
      const remote = await repo.loadSettings().catch(() => null);
      if (remote) settings.replace(remote);
    }

    let status: SessionStatus = 'ready';
    let chosen: SaveData | null = null;
    let fromDurable = false;
    let migrated = false;
    if (durable.status === 'unsupported') {
      status = 'unsupported';
      notices.push({ kind: 'unsupported', message: MESSAGES.unsupported });
    } else {
      if (durable.status === 'loaded' || durable.status === 'recovered') {
        chosen = durable.save;
        fromDurable = true;
        migrated = durable.migratedFrom !== null;
        if (durable.status === 'recovered') {
          notices.push({ kind: 'recovered', message: MESSAGES.recovered });
          for (const source of durable.corrupt)
            await repo.quarantine(source).catch(() => undefined);
        }
      }
      if (journal.ok) {
        const best = chosen ? newerSave(chosen, journal.save) : journal.save;
        if (best !== chosen) {
          fromDurable = false;
          migrated = journal.migratedFrom !== null;
        }
        chosen = best;
      } else if (journal.reason === 'unsupported') {
        status = 'unsupported';
        notices.push({ kind: 'unsupported', message: MESSAGES.unsupported });
        chosen = null;
      }
      if (!chosen && durable.status === 'unrecoverable') {
        status = 'unrecoverable';
        notices.push({ kind: 'unrecoverable', message: MESSAGES.unrecoverable });
      }
    }
    if (migrated) notices.push({ kind: 'migrated', message: 'migrated' });

    const blocked = status !== 'ready';
    const store = new SaveStore(storage, SAVE_KEY, now, chosen ?? emptySave(now()));
    store.readOnly = blocked;
    const session = new GameSession(
      store,
      settings,
      repo,
      status,
      storage,
      options.autosave ?? DEFAULT_AUTOSAVE,
      now,
    );
    session.notices = notices;
    if (fromDurable && !migrated) session.scheduler.markPersisted();
    else if (!chosen) session.scheduler.markPersisted(); // nothing to save yet
    session.scheduler.start();
    settings.subscribe((s) => void repo.writeSettings(s).catch(() => undefined));
    if (!blocked && chosen && (!fromDurable || migrated)) {
      // Journal newer than the durable copy, or a migrated save: back the old copy up, then write.
      void session.scheduler.flush(migrated ? 'migration' : 'journal', { backup: migrated }, true);
    }
    if (!options.headless) session.attachLifecycle();
    session.startClock();
    return session;
  }

  /** True when an adventure exists to continue. */
  hasProgress(): boolean {
    const d = this.store.data;
    return (
      this.status === 'ready' &&
      (d.position !== null ||
        d.checkpoint !== null ||
        Object.keys(d.exploration.locations).length > 0)
    );
  }

  /** Title-screen summary. Never lists undiscovered memories or secret places. */
  summary(): SaveSummary {
    const d = this.store.data;
    return {
      outfit: d.player.outfit,
      lastLocation: d.player.lastLocation,
      scene: d.position?.scene ?? d.checkpoint?.scene ?? null,
      playtimeMs: d.meta.playtimeMs,
      savedAt: d.meta.savedAt,
      locationsDiscovered: Object.keys(d.exploration.locations).length,
      questsCompleted: Object.values(d.quests).filter((q) => q.status === 'completed').length,
    };
  }

  /**
   * Starts a new adventure. The current one is first written and backed up (recoverable),
   * then replaced. Settings are kept. Only call after the player confirmed.
   */
  async newGame(): Promise<boolean> {
    if (this.store.readOnly) return false;
    await this.scheduler.flush('before_new_game', { backup: true });
    const fresh = emptySave(this.now());
    fresh.meta.revision = 1;
    this.store.replace(fresh, 'new_game');
    return this.scheduler.flush('new_game', { backup: true, force: true });
  }

  /**
   * Recovery screen, unreadable saves only (never for a newer-version save): starts over while
   * the unreadable files stay where they are (moved aside, never deleted).
   */
  async startOverAfterFailure(): Promise<boolean> {
    if (this.status !== 'unrecoverable') return false;
    this.store.readOnly = false;
    const fresh = emptySave(this.now());
    fresh.meta.revision = 1;
    this.store.replace(fresh, 'new_game');
    const ok = await this.scheduler.flush('new_game', { backup: false, force: true });
    if (ok) this.status = 'ready';
    return ok;
  }

  /** Replaces the adventure with an imported/restored one (dev tools), backing up first. */
  async importSave(save: SaveData): Promise<boolean> {
    if (this.store.readOnly) return false;
    await this.scheduler.flush('before_import', { backup: true });
    const next = structuredClone(save);
    next.meta.revision = Math.max(next.meta.revision, this.store.revision) + 1;
    this.store.replace(next, 'import');
    return this.scheduler.flush('import', { backup: true, force: true });
  }

  /** Leaving the game (another BMO mode): pause the clock and flush pending saves. */
  async suspend(): Promise<boolean> {
    this.tick();
    this.stopClock();
    return this.scheduler.flush('suspend');
  }

  resume(): void {
    this.startClock();
  }

  private startClock(): void {
    if (this.playClock) return;
    this.lastTick = Date.now();
    this.playClock = setInterval(() => this.tick(), 10_000);
  }

  private stopClock(): void {
    if (this.playClock) clearInterval(this.playClock);
    this.playClock = null;
  }

  private tick(): void {
    const t = Date.now();
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (!hidden && this.playClock) this.store.addPlaytime(Math.min(t - this.lastTick, 60_000));
    this.lastTick = t;
  }

  /**
   * Extra protection only: progress is already saved during play. Hidden tab → flush; page
   * closing → keepalive write to the backend (the journal already has the state).
   */
  private attachLifecycle(): void {
    if (typeof window === 'undefined') return;
    const onHidden = () => {
      if (document.visibilityState === 'hidden') void this.scheduler.flush('hidden');
    };
    const onPageHide = () => {
      if (!this.scheduler.dirty || this.store.readOnly) return;
      if (this.repo instanceof BackendSaveRepository)
        this.repo.writeOnUnload(this.store.snapshot());
    };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', onPageHide);
    this.detach = () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', onPageHide);
    };
  }

  dispose(): void {
    this.stopClock();
    this.scheduler.stop();
    this.detach?.();
    this.detach = null;
  }

  /** Dev tools: the raw journal text (for export). */
  journalText(): string {
    return JSON.stringify(this.store.data, null, 2);
  }

  get storageKind(): string {
    return `${this.repo.kind}${this.storage ? '+journal' : ''}`;
  }
}

function memoryStorage(): StorageLike {
  const items = new Map<string, string>();
  return {
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, v),
    removeItem: (k) => void items.delete(k),
  };
}
