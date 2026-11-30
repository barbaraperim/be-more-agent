/**
 * Standalone mode: the static build published on GitHub Pages (VITE_STANDALONE=1 in
 * .github/workflows/pages.yml). There is no backend there, so the screen does not try to
 * connect; it opens the game right away, and tapping BMO's face (or START / A) opens it again.
 * Saves stay in the browser (localStorage).
 */
export const STANDALONE = import.meta.env.VITE_STANDALONE === '1';

/** The game the standalone build opens. */
export const STANDALONE_GAME = 'overworld';
