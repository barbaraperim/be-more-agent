/**
 * Audio focus: one place that decides who may use the speaker (and the microphone), so
 * BMO's voice, Spotify, alarms, the rhythm minigame and game sounds never compete
 * (docs/audio-focus.md).
 *
 * Every request is a *lease* with its own id. Nothing is a global flag: the state of each
 * lease is recomputed from all the leases alive at that moment, so overlapping requests
 * (music playing → BMO speaks → an alarm rings → BMO stops → the alarm stops) always end in
 * the right state, whatever the order of the releases.
 *
 * Under a higher-priority lease, a lower one is, by its policy:
 * - ducked: keeps playing quieter (Spotify and game music under BMO's voice or the mic);
 * - suspended: paused, resumed when the higher lease goes (Spotify under an alarm or the
 *   rhythm minigame);
 * - stopped: told to stop and removed for good (BMO's voice under the microphone, effects).
 * With several higher leases, the strongest reaction wins (stop > suspend > duck). Equal
 * or higher priorities are never affected by a new request.
 */

export type AudioOwner =
  'alarm' | 'microphone' | 'speech' | 'rhythm' | 'game' | 'music' | 'effects';

/** Higher wins. An alarm must be heard; the microphone outranks BMO's own voice. */
export const PRIORITY: Record<AudioOwner, number> = {
  alarm: 100,
  microphone: 80,
  speech: 70,
  rhythm: 60,
  game: 40,
  music: 20,
  effects: 10,
};

export type FocusState = 'active' | 'ducked' | 'suspended';
type Reaction = 'duck' | 'suspend' | 'stop';

/** How `owner` reacts to a higher `by`. Missing pairs stop (the old, simple behaviour). */
const POLICY: Partial<Record<AudioOwner, Partial<Record<AudioOwner, Reaction>>>> = {
  // Spotify: quieter while someone talks; paused for an alarm or a rhythm song.
  music: { microphone: 'duck', speech: 'duck', game: 'duck', rhythm: 'suspend', alarm: 'suspend' },
  // The RPG's music: quieter under voices, paused under an alarm.
  game: { microphone: 'duck', speech: 'duck', alarm: 'suspend' },
  // A rhythm song keeps its clock under BMO's voice; an alarm pauses it.
  rhythm: { speech: 'duck', microphone: 'duck', alarm: 'suspend' },
};

export function reaction(owner: AudioOwner, by: AudioOwner): Reaction {
  return POLICY[owner]?.[by] ?? 'stop';
}

/** Legacy loss callback: `stop`, or `duck` (music under speech). */
export type LossKind = 'stop' | 'duck';
type OnLoss = (kind: LossKind, by: AudioOwner) => void;

export interface FocusListener {
  /** Removed for good (a `stop` reaction). */
  onLoss?: OnLoss;
  /** The lease's state changed (ducked, suspended, active again). */
  onChange?: (state: FocusState, by: AudioOwner | null) => void;
}

export interface FocusHandle {
  readonly id: number;
  readonly owner: AudioOwner;
  /** Current state; `null` once released or stopped. */
  state(): FocusState | null;
  release(): void;
}

interface Lease {
  owner: AudioOwner;
  listener: FocusListener;
  state: FocusState;
}

export interface FocusSnapshotItem {
  id: number;
  owner: AudioOwner;
  state: FocusState;
}

export class AudioFocus {
  private leases = new Map<number, Lease>();
  private seq = 0;
  private readonly listeners = new Set<(owners: AudioOwner[]) => void>();

  /** Take focus. Lower-priority leases duck, pause or stop according to their policy. */
  request(owner: AudioOwner, listener: OnLoss | FocusListener = {}): FocusHandle {
    const id = ++this.seq;
    const l: FocusListener = typeof listener === 'function' ? { onLoss: listener } : listener;
    this.leases.set(id, { owner, listener: l, state: 'active' });
    this.recompute();
    return {
      id,
      owner,
      state: () => this.leases.get(id)?.state ?? null,
      release: () => {
        if (this.leases.delete(id)) this.recompute();
      },
    };
  }

  /** Whether `owner` could play now without being stopped by a current lease. */
  canPlay(owner: AudioOwner): boolean {
    return [...this.leases.values()].every((h) => PRIORITY[h.owner] <= PRIORITY[owner]);
  }

  owners(): AudioOwner[] {
    return [...this.leases.values()].map((h) => h.owner);
  }

  /** Every lease and its state (diagnostics; no callbacks). */
  snapshot(): FocusSnapshotItem[] {
    return [...this.leases].map(([id, l]) => ({ id, owner: l.owner, state: l.state }));
  }

  subscribe(listener: (owners: AudioOwner[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Re-derive every lease's state from the others. Stops first (they leave the map, which
   * can change nobody's state since they were lower), then state changes, then listeners.
   */
  private recompute(): void {
    const calls: (() => void)[] = [];
    let changed = true;
    while (changed) {
      changed = false;
      for (const [id, lease] of this.leases) {
        const above = this.strongestAbove(lease.owner);
        if (above === null) {
          if (lease.state !== 'active') {
            lease.state = 'active';
            calls.push(() => lease.listener.onChange?.('active', null));
          }
          continue;
        }
        const { reaction: r, by } = above;
        if (r === 'stop') {
          this.leases.delete(id);
          changed = true;
          calls.push(() => lease.listener.onLoss?.('stop', by));
          break; // the map changed: start over
        }
        const next: FocusState = r === 'duck' ? 'ducked' : 'suspended';
        if (lease.state !== next) {
          lease.state = next;
          calls.push(() => {
            lease.listener.onChange?.(next, by);
            if (next === 'ducked') lease.listener.onLoss?.('duck', by);
          });
        }
      }
    }
    for (const call of calls) call();
    this.notify();
  }

  /** The strongest reaction any higher lease asks of `owner` (stop > suspend > duck). */
  private strongestAbove(owner: AudioOwner): { reaction: Reaction; by: AudioOwner } | null {
    const rank: Record<Reaction, number> = { duck: 1, suspend: 2, stop: 3 };
    let best: { reaction: Reaction; by: AudioOwner } | null = null;
    for (const l of this.leases.values()) {
      if (PRIORITY[l.owner] <= PRIORITY[owner]) continue;
      const r = reaction(owner, l.owner);
      if (best === null || rank[r] > rank[best.reaction]) best = { reaction: r, by: l.owner };
    }
    return best;
  }

  private notify(): void {
    const owners = this.owners();
    for (const l of this.listeners) l(owners);
  }
}

export const audioFocus = new AudioFocus();
