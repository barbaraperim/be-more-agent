import { describe, expect, it } from 'vitest';
import { hidesCursor } from './kiosk';

describe('kiosk cursor', () => {
  it('hides the pointer only on the production kiosk address', () => {
    expect(hidesCursor('?kiosk', true)).toBe(true);
    expect(hidesCursor('?debug=1&kiosk', true)).toBe(true);
    expect(hidesCursor('', true)).toBe(false); // make start on a computer: the pointer stays
    expect(hidesCursor('?kiosk', false)).toBe(false); // development: only the dashboard goes
  });
});
