/**
 * BMO's photo album on the backend (docs/photos.md). Local only: nothing here reaches an AI
 * provider. Share links are for a phone on the same network, shown as a QR code.
 */

export interface Photo {
  id: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
  thumb: boolean;
  /** ISO 8601, UTC. */
  createdAt: string;
}

export interface PhotoList {
  photos: Photo[];
  count: number;
  max: number;
}

/** Why a phone could not open the link (the backend checks the address for real). */
export type ShareProblem = 'loopback_only' | 'no_network' | 'not_listening';

export interface ShareLink {
  /** Null when `reachable` is false: no link is created. */
  url: string | null;
  /** Epoch seconds. */
  expiresAt: number;
  ttlSeconds: number;
  photos: number;
  reachable: boolean;
  problem?: ShareProblem | null;
}

export class PhotoApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`photos: ${status} ${code}`);
    this.name = 'PhotoApiError';
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) {
    let code = String(res.status);
    try {
      const body = (await res.json()) as { detail?: unknown };
      if (typeof body.detail === 'string') code = body.detail;
    } catch {
      // not JSON
    }
    throw new PhotoApiError(res.status, code);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const photosApi = {
  list: () => call<PhotoList>('/api/photos'),
  /** Countdown on the screen, then saved; resolves when the photo is in the album. */
  take: () => call<Photo>('/api/photos/capture', { method: 'POST' }),
  remove: (id: string) => call<undefined>(`/api/photos/${id}`, { method: 'DELETE' }),
  /** One photo, or the whole album (`null`). */
  share: (photoId: string | null) => call<ShareLink>('/api/photos/share', json({ photoId })),
  revokeShares: () => call<undefined>('/api/photos/share', { method: 'DELETE' }),
  url: (id: string) => `/api/photos/${id}`,
  thumbUrl: (id: string) => `/api/photos/${id}/thumb`,
};

/** "24/12/2026 15:30" in the screen's local time. */
export function photoDate(photo: Pick<Photo, 'createdAt'>, timeZone?: string): string {
  const when = new Date(photo.createdAt);
  if (Number.isNaN(when.getTime())) return '';
  return when.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(timeZone && { timeZone }),
  });
}

/** What BMO says when taking a photo from the gallery fails (the backend's codes). */
export function takeFailureLine(code: string): string {
  if (code === 'full') return 'Minha memória de fotos está cheia! Apaga alguma e BMO tira outra.';
  if (code === 'disk_full') return 'BMO está sem espaço para guardar fotos agora.';
  if (code === 'busy') return 'A câmera está ocupada. Tenta de novo daqui a pouco!';
  return 'BMO não conseguiu tirar a foto. A câmera está conectada?';
}
