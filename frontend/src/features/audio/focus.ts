/**
 * Audio focus: one place that decides who may use the speaker (and the microphone), so
 * BMO's voice, Spotify, the rhythm minigame and game sounds never compete
 * (docs/audio-focus.md).
 *
 * Every request is a *lease* with its own id. Nothing is a global flag: the state of each
 * lease is recomputed from all the leases alive at that moment, so overlapping requests
 * (music playing → BMO speaks → a rhythm song starts → BMO stops → the song ends) always end in
 * the right state, whatever the order of the releases.
 *
 * Under a higher-priority lease, a lower one is, by its policy:
 * - ducked: keeps playing quieter (Spotify and game music under BMO's voice or the mic);
 * - suspended: paused, resumed when the higher lease goes (Spotify under the rhythm
 *   minigame);
 * - stopped: told to stop and removed for good (BMO's voice under the microphone, effects).
 * With several higher leases, the strongest reaction wins (stop > suspend > duck). Equal
 * or higher priorities are never affected by a new request.
 */

export type AudioOwner =
  'microphone' | 'speech' | 'rhythm' | 'video' | 'game' | 'music' | 'effects';

/** Higher wins. The microphone outranks BMO's own voice. */
export const PRIORITY: Record<AudioOwner, number> = {
  microphone: 80,
  speech: 70,
  rhythm: 60,
  video: 50,
  game: 40,
  music: 20,
  effects: 10,
};

export type FocusState = 'active' | 'ducked' | 'suspended';
type Reaction = 'duck' | 'suspend' | 'stop';

/** How `owner` reacts to a higher `by`. Missing pairs stop (the old, simple behaviour). */
const POLICY: Partial<Record<AudioOwner, Partial<Record<AudioOwner, Reaction>>>> = {
  // Spotify: quieter while someone talks; paused for a rhythm song or a video (under a video
  // it stays paused afterwards: the web player's choice, docs/video-mode.md).
  music: { microphone: 'duck', speech: 'duck', game: 'duck', rhythm: 'suspend', video: 'suspend' },
  // A YouTube video pauses (and BMO's face comes back) while someone talks.
  video: { microphone: 'suspend', speech: 'suspend' },
  // The RPG's music: quieter under voices.
  game: { microphone: 'duck', speech: 'duck' },
  // A rhythm song keeps its clock under BMO's voice and the microphone.
  rhythm: { speech: 'duck', microphone: 'duck' },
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
  private dispatching = false;
  private dirty = false;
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
   * Re-derive every lease's state, in steps that never see a half-updated picture:
   * 1. survivors, from the highest priority down (a lease is judged only by the leases
   *    above it that survive, so the order of the map never matters);
   * 2. the stopped ones leave the map;
   * 3. the final state of each survivor;
   * 4. compared with its previous state;
   * 5. only real changes are notified, after everything above is settled.
   *
   * Callbacks may request or release leases. While notifications go out, such a change only
   * marks the focus dirty; one more pass runs afterwards, so nobody hears a state that is
   * already out of date (a notice for a lease released meanwhile is dropped, one whose
   * state moved on is skipped). A throwing callback does not stop the others.
   */
  private recompute(): void {
    if (this.dispatching) {
      this.dirty = true;
      return;
    }
    let passes = 0;
    do {
      this.dirty = false;
      if (++passes > MAX_PASSES) {
        console.error('audio focus: callbacks keep changing the focus; stopping here');
        break;
      }
      this.dispatch(this.settle());
    } while (this.dirty);
    this.notify();
  }

  /** Steps 1-4: apply the new picture and return the notices for it (nothing called yet). */
  private settle(): (() => void)[] {
    const ordered = [...this.leases].sort(
      ([a, la], [b, lb]) => PRIORITY[lb.owner] - PRIORITY[la.owner] || a - b,
    );
    const survivors: Lease[] = [];
    const notices: (() => void)[] = [];
    const next = new Map<Lease, { state: FocusState; by: AudioOwner | null }>();
    for (const [id, lease] of ordered) {
      const above = strongestAbove(lease.owner, survivors);
      if (above?.reaction === 'stop') {
        this.leases.delete(id);
        notices.push(() => lease.listener.onLoss?.('stop', above.by));
        continue;
      }
      survivors.push(lease);
      next.set(lease, {
        state: above === null ? 'active' : above.reaction === 'duck' ? 'ducked' : 'suspended',
        by: above?.by ?? null,
      });
    }
    for (const [id, lease] of this.leases) {
      const target = next.get(lease);
      if (!target || target.state === lease.state) continue;
      lease.state = target.state;
      const { state, by } = target;
      notices.push(() => {
        // Out of date by now (released, or moved on in a later pass): say nothing.
        if (this.leases.get(id) !== lease || lease.state !== state) return;
        lease.listener.onChange?.(state, by);
        if (state === 'ducked' && by) lease.listener.onLoss?.('duck', by);
      });
    }
    return notices;
  }

  private dispatch(notices: (() => void)[]): void {
    this.dispatching = true;
    try {
      for (const notice of notices) {
        try {
          notice();
        } catch (err) {
          console.error('audio focus: a listener failed', err);
        }
      }
    } finally {
      this.dispatching = false;
    }
  }

  private notify(): void {
    const owners = this.owners();
    for (const l of this.listeners) {
      try {
        l(owners);
      } catch (err) {
        console.error('audio focus: a subscriber failed', err);
      }
    }
  }
}

/** Callbacks that keep changing the focus are cut off after this many passes. */
const MAX_PASSES = 16;
const RANK: Record<Reaction, number> = { duck: 1, suspend: 2, stop: 3 };

/** The strongest reaction any higher lease asks of `owner` (stop > suspend > duck). */
function strongestAbove(
  owner: AudioOwner,
  leases: Iterable<Lease>,
): { reaction: Reaction; by: AudioOwner } | null {
  let best: { reaction: Reaction; by: AudioOwner } | null = null;
  for (const l of leases) {
    if (PRIORITY[l.owner] <= PRIORITY[owner]) continue;
    const r = reaction(owner, l.owner);
    if (best === null || RANK[r] > RANK[best.reaction]) best = { reaction: r, by: l.owner };
  }
  return best;
}

export const audioFocus = new AudioFocus();
