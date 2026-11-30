// Layout shared by every character sheet and accessory overlay
// (see game-design/generator/cast.py):
//
//   row 0: facing down    columns: 0 idle, 1 step A, 2 passing, 3 step B
//   row 1: facing left
//   row 2: facing right
//   row 3: facing up
import type { AnimationName, Direction } from './types';

export const SHEET_ROWS: readonly Direction[] = ['down', 'left', 'right', 'up'];
export const FRAMES_PER_ROW = 4;

export function frameIndex(direction: Direction, column: number): number {
  if (!Number.isInteger(column) || column < 0 || column >= FRAMES_PER_ROW) {
    throw new RangeError(`Frame column ${column} is outside 0..${FRAMES_PER_ROW - 1}`);
  }
  return SHEET_ROWS.indexOf(direction) * FRAMES_PER_ROW + column;
}

export function animationKey(sheetKey: string, animation: AnimationName, direction: Direction) {
  return `${sheetKey}:${animation}:${direction}`;
}
