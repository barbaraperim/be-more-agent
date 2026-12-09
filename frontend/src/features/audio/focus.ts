/**
 * Audio focus: one place that decides who may use the speaker (and the microphone), so
 * BMO's voice, music, alarms and game sounds never compete (docs/assistant.md §4c).
 *
 * A request with higher or equal priority takes focus from lower ones, which are told to
 * stop (or duck, for background music). Milestone 2 wires BMO's voice and the microphone;
 * music, alarms and the RPG's audio join in milestone 3.
 */

export type AudioOwner = 'microphone' | 'alarm' | 'speech' | 'music' | 'game' | 'effects';

/** Higher wins. The microphone is above everything: BMO must not hear itself. */
export const PRIORITY: Record<AudioOwner, number> = {
  microphone: 50,
  alarm: 40,
  speech: 30,
  music: 20,
  game: 10,
  effects: 5,
};

export type LossKind = 'stop' | 'duck';
type OnLoss = (kind: LossKind, by: AudioOwner) => void;

export interface FocusHandle {
  readonly owner: AudioOwner;
  release(): void;
}

export class AudioFocus {
  private holders = new Map<number, { owner: AudioOwner; onLoss: OnLoss }>();
  private seq = 0;
  private readonly listeners = new Set<(owners: AudioOwner[]) => void>();

  /** Take focus. Lower-priority holders lose it (music ducks under speech; others stop). */
  request(owner: AudioOwner, onLoss: OnLoss): FocusHandle {
    for (const [id, h] of [...this.holders]) {
      if (h.owner === owner || PRIORITY[h.owner] >= PRIORITY[owner]) continue;
      const kind: LossKind = h.owner === 'music' && owner === 'speech' ? 'duck' : 'stop';
      if (kind === 'stop') this.holders.delete(id);
      h.onLoss(kind, owner);
    }
    const id = ++this.seq;
    this.holders.set(id, { owner, onLoss });
    this.notify();
    return {
      owner,
      release: () => {
        if (this.holders.delete(id)) this.notify();
      },
    };
  }

  /** Whether `owner` could play now without being stopped by a current holder. */
  canPlay(owner: AudioOwner): boolean {
    return [...this.holders.values()].every((h) => PRIORITY[h.owner] <= PRIORITY[owner]);
  }

  owners(): AudioOwner[] {
    return [...this.holders.values()].map((h) => h.owner);
  }

  subscribe(listener: (owners: AudioOwner[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    const owners = this.owners();
    for (const l of this.listeners) l(owners);
  }
}

export const audioFocus = new AudioFocus();
