import type { CharacterId } from '../characters/types';
import type { Rng } from './rng';
import type { GuestId, Guests, PlayerId } from './types';

/**
 * The guests at Babi's table: the UBA students (fictional), Luís's friends (real people: their
 * lines in dialogues.ts are neutral, for the owner to adjust) and Lestat, who joins the table
 * only while Luís wears a vampire outfit (uba/content.ts `lestatIsHere`).
 */
export const STUDENTS: readonly GuestId[] = ['psicologia', 'filosofia', 'vampiro'];
export const FRIENDS: readonly GuestId[] = ['annie', 'vic', 'belly'];

/** Each player's sprite. */
export const PLAYER_CHARACTERS: Readonly<Record<PlayerId, CharacterId>> = {
  luis: 'luis',
  babi: 'babi',
  psicologia: 'uba_psychologist',
  filosofia: 'uba_philosopher',
  vampiro: 'uba_vampire_fan',
  annie: 'annie',
  vic: 'vic',
  belly: 'belly',
  lestat: 'uba_lestat',
};

/**
 * A mixed table, new every match: at least one student and one friend. With a vampire Luís,
 * Lestat always takes a chair (one student and one friend fill the others).
 */
export function chooseGuests(rng: Rng, options: { vampire: boolean }): Guests {
  const students = rng.shuffle(STUDENTS);
  const friends = rng.shuffle(FRIENDS);
  const picked: GuestId[] = options.vampire
    ? ['lestat', students[0] ?? 'psicologia', friends[0] ?? 'annie']
    : rng.chance(0.5)
      ? [students[0] ?? 'psicologia', students[1] ?? 'filosofia', friends[0] ?? 'annie']
      : [students[0] ?? 'psicologia', friends[0] ?? 'annie', friends[1] ?? 'vic'];
  const [a, b, c] = rng.shuffle(picked);
  return [a ?? 'psicologia', b ?? 'filosofia', c ?? 'vampiro'];
}

/** `?guests=annie,vic,lestat` (dev): exactly three different known guests, or null. */
export function parseGuests(text: string | null): Guests | null {
  if (!text) return null;
  const ids = text.split(',').map((s) => s.trim());
  const known = new Set<string>([...STUDENTS, ...FRIENDS, 'lestat']);
  if (ids.length !== 3 || new Set(ids).size !== 3 || !ids.every((i) => known.has(i))) return null;
  return ids as unknown as Guests;
}
