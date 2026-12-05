/**
 * How BMO's text is said aloud. The name is written "BMO" but pronounced "Bimo" in
 * Portuguese; without this, voices spell it out ("bê-eme-ó"). Only the spoken audio changes:
 * the screen keeps showing "BMO". Piper (milestone 5) will use the same rules.
 */
const RULES: [RegExp, string][] = [[/\bBMO\b/gi, 'Bimo']];

export function forSpeech(text: string): string {
  return RULES.reduce((t, [pattern, spoken]) => t.replace(pattern, spoken), text);
}
