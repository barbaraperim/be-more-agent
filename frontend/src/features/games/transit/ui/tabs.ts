/** How a tab ends: switch tab (relative or to a given one), close the app, or board a train. */
export type TabOutcome =
  | { kind: 'tab'; delta: 1 | -1 }
  | { kind: 'goto'; tab: number }
  | { kind: 'close' }
  | { kind: 'board'; from: string; to: string };

export const TAB = { network: 0, workshop: 1, fleet: 2, board: 3 } as const;
