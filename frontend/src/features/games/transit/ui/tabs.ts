/** How a tab ends: switch tab (relative or to a given one), or close the app. */
export type TabOutcome =
  { kind: 'tab'; delta: 1 | -1 } | { kind: 'goto'; tab: number } | { kind: 'close' };

export const TAB = { network: 0, workshop: 1, fleet: 2 } as const;
