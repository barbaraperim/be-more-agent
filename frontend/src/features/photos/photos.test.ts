import { describe, expect, it } from 'vitest';
import { encode } from 'uqr';
import { photoDate, takeFailureLine } from './api';
import { clampGallery, galleryButton, initialGallery, moveGrid, type GalleryState } from './model';

const press = (
  state: GalleryState,
  count: number,
  ...keys: Parameters<typeof galleryButton>[1][]
) => {
  const effects: string[] = [];
  for (const key of keys) {
    const next = galleryButton(state, key, count);
    state = next.state;
    effects.push(next.effect.type);
  }
  return { state, effects };
};

describe('gallery grid', () => {
  it('moves in three columns and stops at the edges', () => {
    expect(moveGrid(0, 7, 'right')).toBe(1);
    expect(moveGrid(2, 7, 'right')).toBe(2); // last column
    expect(moveGrid(0, 7, 'left')).toBe(0);
    expect(moveGrid(1, 7, 'down')).toBe(4);
    expect(moveGrid(4, 7, 'down')).toBe(6); // short last row: its last photo
    expect(moveGrid(6, 7, 'down')).toBe(6);
    expect(moveGrid(4, 7, 'up')).toBe(1);
    expect(moveGrid(0, 0, 'down')).toBe(0);
  });

  it('opens a photo, passes, and goes back', () => {
    const { state } = press(initialGallery, 5, 'right', 'a', 'right', 'right', 'right');
    expect(state).toMatchObject({ view: 'photo', cursor: 4 });
    expect(press(state, 5, 'b').state.view).toBe('grid');
  });

  it('B on the grid leaves; the triangle takes a photo; A on an empty album too', () => {
    expect(press(initialGallery, 3, 'b').effects).toEqual(['leave']);
    expect(press(initialGallery, 3, 'select').effects).toEqual(['take']);
    expect(press(initialGallery, 0, 'a').effects).toEqual(['take']);
    expect(press(initialGallery, 3, 'a').effects).toEqual(['none']);
  });
});

describe('gallery actions', () => {
  it('sends one photo, or all of them, to a phone', () => {
    const one = press(initialGallery, 4, 'right', 'a', 'a', 'a');
    expect(one.state.view).toBe('share');
    expect(galleryButton(press(initialGallery, 4, 'right', 'a', 'a').state, 'a', 4).effect).toEqual(
      {
        type: 'share',
        index: 1,
      },
    );
    const all = press(initialGallery, 4, 'a', 'a', 'down');
    expect(galleryButton(all.state, 'a', 4).effect).toEqual({ type: 'share', index: null });
    expect(press(one.state, 4, 'a').effects).toEqual(['reshare']);
    const closed = press(one.state, 4, 'b');
    expect(closed.effects).toEqual(['close_share']);
    expect(closed.state.view).toBe('photo');
  });

  it('asks before deleting, and B keeps the photo', () => {
    const asking = press(initialGallery, 2, 'a', 'a', 'down', 'down', 'a').state;
    expect(asking.view).toBe('confirm');
    expect(press(asking, 2, 'b')).toMatchObject({ state: { view: 'photo' }, effects: ['none'] });
    const done = galleryButton(asking, 'a', 2);
    expect(done.effect).toEqual({ type: 'delete', index: 0 });
    expect(done.state.view).toBe('photo');
    // Deleting the only photo goes back to the (empty) grid.
    expect(
      galleryButton(press(initialGallery, 1, 'a', 'a', 'down', 'down', 'a').state, 'a', 1).state
        .view,
    ).toBe('grid');
  });

  it('keeps the cursor on a photo when the list shrinks', () => {
    const s: GalleryState = { view: 'photo', cursor: 4, action: 0 };
    expect(clampGallery(s, 3)).toMatchObject({ cursor: 2, view: 'photo' });
    expect(clampGallery(s, 0)).toMatchObject({ cursor: 0, view: 'grid' });
    expect(clampGallery(s, 9)).toBe(s);
  });
});

describe('photos helpers', () => {
  it('shows dates in local time, pt-BR', () => {
    expect(photoDate({ createdAt: '2026-12-24T18:30:00Z' }, 'America/Sao_Paulo')).toBe(
      '24/12/2026, 15:30',
    );
    expect(photoDate({ createdAt: 'nope' })).toBe('');
  });

  it('explains a failed photo in BMO words', () => {
    expect(takeFailureLine('full')).toMatch(/cheia/);
    expect(takeFailureLine('no_screen')).toMatch(/câmera/);
  });

  it('encodes a share link as a small QR code', () => {
    const url = 'http://192.168.1.223:8000/share/AbCdEfGhIjKlMnOpQrStUv';
    const qr = encode(url, { ecc: 'M', border: 4 });
    expect(qr.version).toBeLessThanOrEqual(5); // big squares: easy to read from BMO's screen
    expect(qr.size).toBe(qr.version * 4 + 17 + 8);
  });
});
