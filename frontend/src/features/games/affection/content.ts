/**
 * Affection (docs/affection.md): Luís kisses Babi (her menu, anywhere she is), they lie down
 * together on a bed (both apartments), and Luís may kiss Lestat at the UBA. Nothing is scored
 * or required; nothing here frames affection as exclusive.
 *
 * The lines were written by Claude (but "Eu podia te beijar por muito tempo...", the owner's) and
 * approved by the owner as they are (docs/dialogue-to-write.md §5, 2026-12-26).
 */

export const KISS_BABI = {
  /** In Babi's menu, after "Puxar assunto". */
  option: 'Beijar',
  narration: 'Luís dá um beijo na Babi.',
  /** Her answer, one after the other. */
  lines: [
    'Hmm... mais um?',
    'Eu podia te beijar por muito tempo...',
    'Beijo de guerreiro. Aprovado.',
  ],
} as const;

export const LIE_TOGETHER = {
  /** "Fazer algo juntos" in both apartments (companions/activities.ts `lie_together`). */
  activity: 'Deitar juntinhos',
  /** At the bed, when Babi is there. */
  bedOption: 'Deitar com a Babi',
  narration: 'Os dois deitam juntinhos.',
  title: 'Cama',
  hint: 'A: opções  B: levantar',
  options: { kiss: 'Beijar', nap: 'Cochilar juntos', up: 'Levantar' },
  nap: 'Um cochilo juntinhos. Ninguém tem pressa.',
} as const;

export const KISS_LESTAT = {
  /**
   * In Lestat's menu at the UBA (only for a vampire Luís: Lestat is only there then) and, in
   * the Théâtre des Vampires, after a talk with him.
   */
  option: 'Beijar',
  /** The other choice of the theatre's menu (the UBA's menu has its own goodbye). */
  later: 'Até mais',
  narration: 'Luís dá um beijo no Lestat.',
  lines: [
    'Mon Dieu. Dois séculos esperando por isso, Louis.',
    'Que ousadia, mon cher. Gostei. Muito.',
    'Isso vai para as minhas memórias. Capítulo inteiro, com ilustrações.',
  ],
} as const;
