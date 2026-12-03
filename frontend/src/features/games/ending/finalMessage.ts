/**
 * The final message (docs/narrative-ending.md): the owner's own words, kept apart from
 * everything else so it never shows up in menus, quests, hints or notifications. It is loaded
 * only when the ending plays (a separate chunk, imported on demand by FinalMessageScene).
 *
 * The text is the OWNER'S DRAFT (2026-12-01): she will revise it. Edit only here.
 * No voice recording (her decision); `voice` stays null. A file placed in
 * public/personal/ (git-ignored) can be set as `music` to play under the message.
 */

export interface FinalMessage {
  /** Shown one after the other, with a pause between them. */
  lines: readonly string[];
  /** The question, alone, after another pause. Never with Yes/No: answered outside the game. */
  question: string;
  /** A short warm cue when the question appears (an existing sound). */
  cue: string;
  /** Optional music under the whole message (URL), or null. */
  music: string | null;
  /** Optional recorded voice (URL), or null. The owner chose none. */
  voice: string | null;
  /** After a while, a discreet way back (the screen otherwise stays). */
  continueHint: string;
}

export const FINAL_MESSAGE: FinalMessage = {
  lines: [
    'Existem lugares que se tornam especiais pelas pessoas com quem os conhecemos.',
    'Músicas que passam a carregar outras histórias.',
    'Objetos que deixam de ser apenas objetos.',
    'E pessoas que, pouco a pouco, passam a constituir o nosso mundo.',
    'Você já constitui um pouquinho do meu.',
  ],
  question: 'Você quer constituir minha rede de afetos?',
  cue: 'assets/games/audio/discovery/secret.wav',
  music: null,
  voice: null,
  continueHint: 'A: continuar',
};
