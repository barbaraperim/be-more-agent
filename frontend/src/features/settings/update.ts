/**
 * Configurações → Atualizar (docs/updates.md). BMO looks for a new version on GitHub by
 * himself and opens this screen when he finds one ("offer"): "Atualizar agora" or "Depois",
 * with "Depois" selected first. Nothing is installed without A on "Atualizar agora". While it
 * installs, the screen shows the progress; BMO restarts at the end and says how it went.
 */
import type { ButtonName } from '../../protocol/events';
import { screenCall } from '../../services/screenApi';

export interface UpdateCommit {
  commit: string;
  short: string;
  date: string;
}

export interface UpdateStatus {
  enabled: boolean;
  canInstall: boolean;
  state: 'idle' | 'checking' | 'up_to_date' | 'available' | 'blocked' | 'error';
  reason: string | null;
  current: UpdateCommit | null;
  latest: UpdateCommit | null;
  behind: number;
  notes: string[];
  checkedAt: number | null;
  offer: boolean;
  upgrade: { phase: string; error?: string | null } | null;
}

export const updateApi = {
  status: () => screenCall<UpdateStatus>('/api/update'),
  check: () => screenCall<UpdateStatus>('/api/update/check', {}),
  dismiss: () => screenCall<UpdateStatus>('/api/update/dismiss', {}),
  start: (commit: string) =>
    screenCall<{ ok: boolean; error?: string }>('/api/update/start', { commit }),
};

export const UPDATE_TEXT = {
  title: 'Atualizar BMO',
  checking: 'BMO está procurando novidades…',
  upToDate: 'BMO já está na versão mais nova.',
  available: (n: number) =>
    n === 1 ? 'Tem uma novidade para o BMO!' : `Tem ${n} novidades para o BMO!`,
  offline: 'BMO não conseguiu olhar agora. Ele está na internet?',
  blocked: 'Alguém mexeu no código do BMO aqui dentro: a atualização precisa de uma pessoa.',
  error: 'BMO não conseguiu olhar as novidades agora.',
  off: 'BMO só procura novidades quando está no aparelho.',
  notAllowed: 'Daqui não dá para atualizar: só no aparelho.',
  now: 'Atualizar agora',
  later: 'Depois',
  again: 'Procurar de novo',
  back: 'Voltar',
  installing: 'BMO está se atualizando…',
  installingDetail: 'Pode levar alguns minutos. Ele reinicia sozinho no fim; não desligue.',
  failedToStart: 'BMO não conseguiu começar a atualização.',
  failed: 'BMO não conseguiu se atualizar. Ele continua na versão de antes.',
  hint: 'Setas: escolher · A: confirmar · B: depois',
};

/** "29/12 · f60c359": the version's date and short commit. */
export function versionLabel(c: UpdateCommit | null): string {
  if (!c) return '…';
  const d = new Date(c.date);
  if (Number.isNaN(d.getTime())) return c.short;
  const day = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  return `${day} · ${c.short}`;
}

export function statusLine(s: UpdateStatus | null): string {
  if (!s) return UPDATE_TEXT.checking;
  if (!s.enabled) return UPDATE_TEXT.off;
  switch (s.state) {
    case 'idle':
    case 'checking':
      return UPDATE_TEXT.checking;
    case 'up_to_date':
      return UPDATE_TEXT.upToDate;
    case 'available':
      return UPDATE_TEXT.available(s.behind);
    case 'blocked':
      return UPDATE_TEXT.blocked;
    case 'error':
      return s.reason === 'offline' ? UPDATE_TEXT.offline : UPDATE_TEXT.error;
  }
}

export function installing(s: UpdateStatus | null): boolean {
  const phase = s?.upgrade?.phase;
  return (
    phase === 'starting' ||
    phase === 'downloading' ||
    phase === 'installing' ||
    phase === 'reverting'
  );
}

export type UpdateItem = 'now' | 'later' | 'again' | 'back';

/** The choices on the screen: with a version to install, "Depois" comes first (selected). */
export function updateItems(s: UpdateStatus | null): UpdateItem[] {
  if (s?.enabled && s.state === 'available' && s.canInstall) return ['later', 'now'];
  if (s?.enabled) return ['again', 'back'];
  return ['back'];
}

export type UpdateEffect =
  | { kind: 'back' } // to the menu, or to BMO's face when he opened this himself
  | { kind: 'later' }
  | { kind: 'check' }
  | { kind: 'start'; commit: string };

export function updateButton(
  index: number,
  button: ButtonName,
  s: UpdateStatus | null,
): { index: number; effect?: UpdateEffect } {
  if (installing(s)) return { index }; // no way out while it installs
  const items = updateItems(s);
  const n = items.length;
  if (button === 'up' || button === 'left') return { index: (index + n - 1) % n };
  if (button === 'down' || button === 'right') return { index: (index + 1) % n };
  if (button === 'b') return { index, effect: s?.offer ? { kind: 'later' } : { kind: 'back' } };
  if (button !== 'a') return { index };
  const item = items[Math.min(index, n - 1)] ?? 'back';
  if (item === 'now' && s?.latest)
    return { index, effect: { kind: 'start', commit: s.latest.commit } };
  if (item === 'later') return { index, effect: { kind: 'later' } };
  if (item === 'again') return { index, effect: { kind: 'check' } };
  return { index, effect: { kind: 'back' } };
}
