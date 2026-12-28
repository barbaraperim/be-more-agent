/**
 * How BMO's text is said aloud. The name is written "BMO" but pronounced "Bimo" in
 * Portuguese; without this, voices spell it out ("bê-eme-ó"). Only the spoken audio changes:
 * the screen keeps showing "BMO". Every voice (Piper, the browser's) gets the same rules.
 */
const RULES: [RegExp, string][] = [
  [/\bBMO\b/gi, 'Bimo'],
  // "Hmm", "Hmmm", "Mmm" have no vowel, so Piper spells them ("agá, eme, eme"). "Humm" is
  // hummed ("ũmm"); "Hum" alone would sound like the number "um".
  [/\bh+m+\b|\bm{3,}\b/gi, 'Humm'],
];

export function forSpeech(text: string): string {
  return RULES.reduce((t, [pattern, spoken]) => t.replace(pattern, spoken), text);
}
