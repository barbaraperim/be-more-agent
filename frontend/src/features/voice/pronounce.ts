/**
 * How BMO's text is said aloud. The name is written "BMO" but pronounced "Bimo" in
 * Portuguese; without this, voices spell it out ("bê-eme-ó"). Only the spoken audio changes:
 * the screen keeps showing "BMO". Every voice (Piper, the browser's) gets the same rules.
 */

/**
 * English words BMO may say, respelled so the Portuguese voice says them the way Brazilians
 * do. Each one was checked against Piper's pt-BR phonemes (faber voice): "Wi-Fi" came out
 * "uífi", "Spotify" "spotchífi", "like" "líki". Words it already says well are not listed
 * (online, offline, game, show, link, app, playlist, download, login, site, e-mail, OK,
 * WhatsApp, Instagram, Google, notebook, mouse, chat, backup, update, player...).
 * Pattern (whole word, any case) → spoken form; a plural "s" is kept ("likes" → "láiquis").
 */
const ENGLISH: [string, string][] = [
  ['wi[- ]?fi', 'uai-fai'],
  ['spotify', 'Spótifai'],
  ['youtube', 'iutiúbi'],
  ['netflix', 'nétiflix'],
  ['discord', 'díscórdi'],
  ['minecraft', 'máincráfti'],
  ['bluetooth', 'blutúfi'],
  ['iphone', 'aifône'],
  ['smartphone', 'ismartifône'],
  ['videogame', 'videoguêime'],
  ['streaming', 'strímin'],
  ['email', 'imêiu'], // "e-mail" is already right
  ['hdmi', 'agá dê ême i'],
  ['okay', 'oquêi'],
  ['hello', 'relôu'],
  ['wow', 'uau'],
  ['like', 'láiqui'],
  ['crush', 'cráchi'],
  ['selfie', 'sélfi'],
  ['feedback', 'fídbéqui'],
  ['spoiler', 'spóiler'],
  ['level', 'lével'],
  ['pixel', 'píquissel'],
  ['cookie', 'cúqui'],
  ['cupcake', 'câpqueiqui'],
  ['brownie', 'bráuni'],
  ['milkshake', 'milkxêiqui'],
  ['jazz', 'djéz'],
  ['hip[- ]?hop', 'rip róp'],
  ['dj', 'didjêi'],
];

/** A whole word: no letter or digit right before or after (accents count as letters). */
const word = (source: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(s?)(?![\\p{L}\\p{N}])`, 'giu');

const RULES: [RegExp, string][] = [
  [/\bBMO\b/gi, 'Bimo'],
  // "Hmm", "Hmmm", "Mmm" have no vowel, so Piper spells them ("agá, eme, eme"). "Humm" is
  // hummed ("ũmm"); "Hum" alone would sound like the number "um".
  [/\bh+m+\b|\bm{3,}\b/gi, 'Humm'],
  // Temperatures. Piper read "25 °C" as "vinte e cinco grau cê", and "25ºC" (º typed for °)
  // as "vigésimo quinto cê". "Célsius" needs the accent, or the "i" is stressed. Only
  // exactly 1 is singular ("21 graus"). The º alone stays an ordinal ("1º lugar").
  [/(?<![\d.,])1\s*[°º]\s*C(?![\p{L}\p{N}])/giu, '1 grau célsius'],
  [/(\d)\s*[°º]\s*C(?![\p{L}\p{N}])/giu, '$1 graus célsius'],
  [/(?<![\d.,])1\s*°(?![\p{L}\p{N}])/gu, '1 grau'],
  [/(\d)\s*°(?![\p{L}\p{N}])/gu, '$1 graus'],
  ...ENGLISH.map(([source, spoken]): [RegExp, string] => [word(source), `${spoken}$1`]),
];

export function forSpeech(text: string): string {
  return RULES.reduce((t, [pattern, spoken]) => t.replace(pattern, spoken), text);
}
