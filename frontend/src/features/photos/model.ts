/**
 * The gallery's screens and buttons, as a pure function (tested without React).
 *
 * - grid: the D-pad moves (three columns), A opens, the triangle (SELECT) takes a photo, B leaves
 *   (an empty album: A takes a photo too);
 * - photo: ◀ ▶ previous / next, A opens the actions, B back to the grid;
 * - actions: up/down choose, A confirms, B closes;
 * - confirm (delete): A deletes, B keeps;
 * - share (QR code): A makes a new link when the old one expired, B closes (and revokes).
 */

import type { ButtonName } from '../../protocol/events';

export const GALLERY_COLS = 3;

export type GalleryView = 'grid' | 'photo' | 'actions' | 'confirm' | 'share';

export const ACTIONS = [
  { id: 'share_one', label: 'Mandar para o celular' },
  { id: 'share_all', label: 'Mandar todas' },
  { id: 'delete', label: 'Apagar' },
] as const;
export type ActionId = (typeof ACTIONS)[number]['id'];

export interface GalleryState {
  view: GalleryView;
  /** Index into the photo list (newest first). */
  cursor: number;
  action: number;
}

export type GalleryEffect =
  | { type: 'none' }
  | { type: 'leave' }
  | { type: 'take' }
  | { type: 'delete'; index: number }
  | { type: 'share'; index: number | null }
  | { type: 'reshare' }
  | { type: 'close_share' };

export const initialGallery: GalleryState = { view: 'grid', cursor: 0, action: 0 };

const NONE: GalleryEffect = { type: 'none' };

/** Keep the cursor on a photo after the list changed (a photo taken or deleted). */
export function clampGallery(state: GalleryState, count: number): GalleryState {
  const cursor = Math.max(0, Math.min(state.cursor, count - 1));
  const view = count === 0 && state.view !== 'grid' && state.view !== 'share' ? 'grid' : state.view;
  return cursor === state.cursor && view === state.view ? state : { ...state, cursor, view };
}

export function moveGrid(cursor: number, count: number, button: ButtonName): number {
  if (count === 0) return 0;
  const col = cursor % GALLERY_COLS;
  switch (button) {
    case 'left':
      return col > 0 ? cursor - 1 : cursor;
    case 'right':
      return col < GALLERY_COLS - 1 && cursor + 1 < count ? cursor + 1 : cursor;
    case 'up':
      return cursor - GALLERY_COLS >= 0 ? cursor - GALLERY_COLS : cursor;
    case 'down': {
      if (cursor + GALLERY_COLS < count) return cursor + GALLERY_COLS;
      // A short last row: go to its last photo when there is a row below at all.
      const lastRow = Math.floor((count - 1) / GALLERY_COLS);
      return Math.floor(cursor / GALLERY_COLS) < lastRow ? count - 1 : cursor;
    }
    default:
      return cursor;
  }
}

export function galleryButton(
  state: GalleryState,
  button: ButtonName,
  count: number,
): { state: GalleryState; effect: GalleryEffect } {
  const s = clampGallery(state, count);
  const to = (patch: Partial<GalleryState>, effect: GalleryEffect = NONE) => ({
    state: { ...s, ...patch },
    effect,
  });
  switch (s.view) {
    case 'grid':
      if (button === 'b') return to({}, { type: 'leave' });
      if (button === 'select' || (button === 'a' && count === 0)) return to({}, { type: 'take' });
      if (button === 'a') return to({ view: 'photo' });
      return to({ cursor: moveGrid(s.cursor, count, button) });
    case 'photo':
      if (button === 'b') return to({ view: 'grid' });
      if (button === 'a') return to({ view: 'actions', action: 0 });
      if (button === 'left') return to({ cursor: Math.max(0, s.cursor - 1) });
      if (button === 'right') return to({ cursor: Math.min(count - 1, s.cursor + 1) });
      return to({});
    case 'actions': {
      if (button === 'b') return to({ view: 'photo' });
      if (button === 'up') return to({ action: Math.max(0, s.action - 1) });
      if (button === 'down') return to({ action: Math.min(ACTIONS.length - 1, s.action + 1) });
      if (button !== 'a') return to({});
      const id: ActionId = ACTIONS[s.action]?.id ?? 'share_one';
      if (id === 'delete') return to({ view: 'confirm' });
      return to({ view: 'share' }, { type: 'share', index: id === 'share_one' ? s.cursor : null });
    }
    case 'confirm':
      if (button === 'a')
        return to(
          { view: count > 1 ? 'photo' : 'grid' },
          {
            type: 'delete',
            index: s.cursor,
          },
        );
      if (button === 'b') return to({ view: 'photo' });
      return to({});
    case 'share':
      if (button === 'b') return to({ view: count ? 'photo' : 'grid' }, { type: 'close_share' });
      if (button === 'a') return to({}, { type: 'reshare' });
      return to({});
  }
}
