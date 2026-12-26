/**
 * "Meus dados" (docs/backup.md): make a backup (to BMO's card or a USB drive), restore one,
 * see how much space is left. Pure, like the power section: a view plus a button gives the
 * next view and, maybe, an effect. Restoring takes two calls: `prepare` checks the file and
 * returns a one-time token, `confirm` with it (after "Restaurar" is chosen, "Ainda não"
 * selected first) replaces the data.
 */
import type { ButtonName } from '../../protocol/events';
import { screenCall } from '../../services/screenApi';
import { SETTINGS_KEY } from '../games/state/settings';
import { ACTIVE_SLOT_KEY, journalKey, SAVE_SLOTS } from '../games/state/slots';

export interface Destination {
  id: string;
  label: string;
  kind: 'internal' | 'usb';
  freeBytes: number | null;
}

export interface BackupEntry {
  id: string;
  name: string;
  destination: string;
  label: string;
  sizeBytes: number;
  beforeRestore: boolean;
}

export interface Storage {
  freeBytes: number | null;
  adventures: number;
  adventuresBytes: number;
  photos: number;
  photosBytes: number;
  memoriesBytes: number;
  backups: number;
  destinations: Destination[];
  backupList: BackupEntry[];
}

export interface BackupContents {
  createdAt: string | null;
  adventures: number;
  photos: number;
  memories: boolean;
  totalBytes: number | null;
}

type Result<T> = ({ ok: true } & T) | { ok: false; error: string; reason?: string };

export const dataApi = {
  storage: () => screenCall<Storage>('/api/data/storage'),
  status: () => screenCall<{ phase: string; progress: number }>('/api/data/status'),
  create: (destination: string) =>
    screenCall<Result<{ name: string; destination: string; sizeBytes: number }>>(
      '/api/data/backup',
      { destination },
    ),
  prepare: (backup: string) =>
    screenCall<Result<{ token: string; expiresInS: number; backup: BackupContents }>>(
      '/api/data/restore/prepare',
      { backup },
    ),
  cancel: () => screenCall<{ ok: boolean }>('/api/data/restore/cancel', {}),
  confirm: (token: string) =>
    screenCall<Result<{ safetyBackup: string; reload: boolean }>>('/api/data/restore/confirm', {
      token,
    }),
};

export type DataItem = 'create' | 'restore' | 'storage' | 'back';
export const DATA_ITEMS: { id: DataItem; label: string }[] = [
  { id: 'create', label: 'Criar backup' },
  { id: 'restore', label: 'Restaurar backup' },
  { id: 'storage', label: 'Informações sobre armazenamento' },
  { id: 'back', label: 'Voltar' },
];

export const DATA_TEXT = {
  intro:
    'BMO vai guardar uma cópia das nossas aventuras. Assim elas podem viajar para outro cartão de memória.',
  privacy:
    'A cópia leva fotos e memórias e não é protegida por senha: guarde o pendrive em um lugar seguro.',
  creating: 'BMO está guardando a cópia…',
  checking: 'BMO está conferindo a cópia…',
  restoring: 'BMO está trazendo as aventuras de volta…',
  confirm:
    'Isso troca as aventuras, as fotos e as memórias de agora pelas da cópia. BMO guarda uma cópia de agora antes.',
  no: 'Ainda não',
  yes: 'Restaurar',
  expired: 'BMO esperou tanto que esqueceu qual cópia era. Vamos conferir de novo?',
  retry: 'Conferir de novo',
  noBackups: 'BMO não encontrou nenhuma cópia. Conecte o pendrive e tente de novo.',
  restored: 'Pronto! As aventuras voltaram. BMO vai recomeçar a tela.',
};

const ERRORS: Record<string, string> = {
  no_space: 'Não tem espaço suficiente para isso.',
  no_destination: 'BMO não encontrou esse lugar. O pendrive ainda está conectado?',
  write_failed: 'BMO não conseguiu escrever a cópia. O pendrive ainda está conectado?',
  busy: 'BMO está ocupado com outra coisa. Tente de novo daqui a pouco.',
  corrupt: 'Essa cópia está danificada. Nada foi mudado.',
  bad_manifest: 'Essa cópia não parece ser do BMO. Nada foi mudado.',
  unexpected_file: 'Essa cópia tem coisas estranhas dentro. Nada foi mudado.',
  too_big: 'Essa cópia é grande demais. Nada foi mudado.',
  incompatible: 'Essa cópia é de uma versão mais nova do BMO. Nada foi mudado.',
  not_found: 'BMO não encontrou mais essa cópia.',
  changed: 'A cópia mudou enquanto BMO conferia. Nada foi mudado.',
  expired: DATA_TEXT.expired,
  restore_failed: 'BMO não conseguiu restaurar. Tudo continua como estava.',
};

const BUSY_REASONS: Record<string, string> = {
  game: 'Feche o jogo antes de restaurar.',
  conversation: 'BMO está conversando. Tente de novo daqui a pouco.',
  shutdown: 'BMO está desligando.',
  camera: 'BMO está tirando uma foto. Tente de novo daqui a pouco.',
};

export function dataError(error: string | undefined, reason?: string): string {
  if (error === 'busy' && reason && BUSY_REASONS[reason]) return BUSY_REASONS[reason];
  return (error && ERRORS[error]) || 'Algo deu errado. Nada foi mudado.';
}

export function formatBytes(n: number | null | undefined): string {
  if (n === null || n === undefined) return '?';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(1).replace('.', ',')} GB`;
}

/** "2026-12-01T10:10:10Z" → "01/12/2026" (BMO's local date). */
export function formatDate(iso: string | null): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(t)) return 'data desconhecida';
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export type DataView =
  | { step: 'list'; index: number }
  | { step: 'destinations'; index: number }
  | { step: 'working'; text: string }
  | { step: 'backups'; index: number }
  | { step: 'confirm'; backup: string; token: string; contents: BackupContents; yes: boolean }
  | { step: 'expired'; backup: string; yes: boolean }
  | { step: 'storage' }
  | { step: 'result'; text: string; reload?: boolean };

export type DataEffect =
  | { kind: 'back' }
  | { kind: 'load' }
  | { kind: 'create'; destination: string }
  | { kind: 'prepare'; backup: string }
  | { kind: 'cancel' }
  | { kind: 'confirm'; token: string }
  | { kind: 'reload' };

const LIST = (item: DataItem): DataView => ({
  step: 'list',
  index: DATA_ITEMS.findIndex((i) => i.id === item),
});

function move(button: ButtonName, index: number, length: number): number | null {
  if (length <= 0) return null;
  if (button === 'up') return (index + length - 1) % length;
  if (button === 'down') return (index + 1) % length;
  return null;
}

export function dataButton(
  view: DataView,
  button: ButtonName,
  storage: Storage | null,
): { view: DataView; effect?: DataEffect } {
  const destinations = storage?.destinations ?? [];
  const backups = storage?.backupList ?? [];
  switch (view.step) {
    case 'list': {
      const moved = move(button, view.index, DATA_ITEMS.length);
      if (moved !== null) return { view: { ...view, index: moved } };
      if (button === 'b') return { view, effect: { kind: 'back' } };
      if (button !== 'a') return { view };
      const item = DATA_ITEMS[view.index]?.id ?? 'back';
      if (item === 'back') return { view, effect: { kind: 'back' } };
      if (item === 'create')
        return { view: { step: 'destinations', index: 0 }, effect: { kind: 'load' } };
      if (item === 'restore')
        return { view: { step: 'backups', index: 0 }, effect: { kind: 'load' } };
      return { view: { step: 'storage' }, effect: { kind: 'load' } };
    }
    case 'destinations': {
      // The destinations, then "Voltar".
      const moved = move(button, view.index, destinations.length + 1);
      if (moved !== null) return { view: { ...view, index: moved } };
      if (button === 'b') return { view: LIST('create') };
      if (button !== 'a') return { view };
      const dest = destinations[view.index];
      if (!dest) return { view: LIST('create') };
      return {
        view: { step: 'working', text: DATA_TEXT.creating },
        effect: { kind: 'create', destination: dest.id },
      };
    }
    case 'backups': {
      const moved = move(button, view.index, backups.length + 1);
      if (moved !== null) return { view: { ...view, index: moved } };
      if (button === 'b') return { view: LIST('restore') };
      if (button !== 'a') return { view };
      const backup = backups[view.index];
      if (!backup) return { view: LIST('restore') };
      return {
        view: { step: 'working', text: DATA_TEXT.checking },
        effect: { kind: 'prepare', backup: backup.id },
      };
    }
    case 'confirm':
    case 'expired': {
      if (button === 'b') return { view: LIST('restore'), effect: { kind: 'cancel' } };
      if (['up', 'down', 'left', 'right'].includes(button))
        return { view: { ...view, yes: !view.yes } };
      if (button !== 'a') return { view };
      if (!view.yes) return { view: LIST('restore'), effect: { kind: 'cancel' } };
      if (view.step === 'expired')
        return {
          view: { step: 'working', text: DATA_TEXT.checking },
          effect: { kind: 'prepare', backup: view.backup },
        };
      return {
        view: { step: 'working', text: DATA_TEXT.restoring },
        effect: { kind: 'confirm', token: view.token },
      };
    }
    case 'working':
      return { view }; // nothing interrupts it
    case 'storage':
      return button === 'a' || button === 'b' ? { view: LIST('storage') } : { view };
    case 'result':
      if (button !== 'a' && button !== 'b') return { view };
      return view.reload ? { view, effect: { kind: 'reload' } } : { view: LIST('create') };
  }
}

/** The token ran out: ask again ("Ainda não" selected). Another token's view is left alone. */
export function dataExpired(view: DataView, token: string): DataView {
  if (view.step !== 'confirm' || view.token !== token) return view;
  return { step: 'expired', backup: view.backup, yes: false };
}

/**
 * After a restore, the game's browser copies (each slot's journal, its settings, the last
 * slot) would win over the restored files when it next opens: drop them before reloading.
 */
export function forgetLocalGameCopies(storage: Pick<globalThis.Storage, 'removeItem'>): void {
  for (const slot of SAVE_SLOTS) storage.removeItem(journalKey(slot.id));
  storage.removeItem(SETTINGS_KEY);
  storage.removeItem(ACTIVE_SLOT_KEY);
}
