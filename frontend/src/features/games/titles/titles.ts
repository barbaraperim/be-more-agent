import type { AchievementId, SaveData } from '../state/save';

/**
 * Luís's titles (the save's `achievements`): small epithets earned by caring for the homes, the
 * cats, or bluffing at the UBA. They never change the game's numbers; they are who Luís is.
 *
 * - Each **track** is a line of titles; a later tier replaces the earlier one (one box cleaned:
 *   Guardião da Caixa de Areia; both homes' boxes: Guardião das Caixas de Areia).
 * - BMO's menu lists them ("Títulos"): earned ones by name, the others as "???" with a hint.
 * - One title is worn: shown on the title screen and noticed by BMO and Lestat. Until the player
 *   chooses (`player.title === null`) Luís wears the last one earned; `'none'` wears nothing.
 */

export interface TitleDefinition {
  name: string;
  /** What it was earned for (shown in BMO's list). */
  description: string;
  /** BMO, when Luís puts it on. */
  bmo: string;
}

export const TITLES: Readonly<Record<AchievementId, TitleDefinition>> = {
  litter_box_guardian: {
    name: 'Guardião da Caixa de Areia',
    description: 'Limpou a caixa de areia dos gatos.',
    bmo: 'BMO aprova. Os gatos também aprovam, mas não vão dizer.',
  },
  litter_boxes_guardian: {
    name: 'Guardião das Caixas de Areia',
    description: 'Limpou as caixas de areia das duas casas.',
    bmo: 'Dois territórios, nenhuma caixa suja. BMO está impressionado.',
  },
  dish_warrior: {
    name: 'Guerreiro das tarefas domésticas',
    description: 'Lavou a louça sem ninguém pedir.',
    bmo: 'A espada mais poderosa é uma esponja. BMO leu isso em algum lugar.',
  },
  guerreiro_moral_duvidosa: {
    name: 'Guerreiro de Moral Duvidosa',
    description: 'Demonstrou habilidades questionáveis de blefe e dedução na UBA Taverna.',
    bmo: 'BMO vai fingir que não viu nada.',
  },
};

export interface TitleTrack {
  id: string;
  /** Lowest first: the highest earned is the one shown. */
  tiers: readonly AchievementId[];
  /** Hint for the next tier not earned yet (same order as `tiers`). */
  hints: readonly string[];
}

export const TITLE_TRACKS: readonly TitleTrack[] = [
  {
    id: 'caixa_de_areia',
    tiers: ['litter_box_guardian', 'litter_boxes_guardian'],
    hints: [
      'Os gatos agradecem uma caixa de areia limpa.',
      'Sirius também tem uma caixa de areia...',
    ],
  },
  {
    id: 'louca',
    tiers: ['dish_warrior'],
    hints: ['A pia não vai se lavar sozinha.'],
  },
  {
    id: 'impostor',
    tiers: ['guerreiro_moral_duvidosa'],
    hints: ['Na UBA, tem sempre alguém mentindo numa mesa.'],
  },
];

export const TITLES_TEXT = {
  menu: 'Títulos',
  newTitle: 'Novo título!',
  upgraded: 'Título melhorado!',
  locked: '???',
  wearing: '(em uso)',
  wear: 'Usar este título',
  takeOff: 'Tirar o título',
  back: 'Voltar',
  none: 'Nenhum título ainda. Os gatos e a pia estão esperando.',
  /** Title screen line. */
  summary: (name: string) => `Título: ${name}`,
  tookOff: 'Luís guardou o título. Só Guerreiro Luís, por enquanto.',
} as const;

export function hasTitle(d: Readonly<SaveData>, id: AchievementId): boolean {
  return d.achievements[id] !== undefined;
}

export function trackOf(id: AchievementId): TitleTrack | undefined {
  return TITLE_TRACKS.find((t) => t.tiers.includes(id));
}

/** The highest tier earned in a track, or null. */
export function trackTitle(d: Readonly<SaveData>, track: TitleTrack): AchievementId | null {
  for (let i = track.tiers.length - 1; i >= 0; i--) {
    const id = track.tiers[i];
    if (id && hasTitle(d, id)) return id;
  }
  return null;
}

export interface TitleRow {
  track: TitleTrack;
  /** The title shown (highest earned), or null while locked. */
  title: AchievementId | null;
  /** Hint for what is still to earn in this track (null when complete). */
  hint: string | null;
}

/** One row per track, for BMO's list. */
export function titleRows(d: Readonly<SaveData>): TitleRow[] {
  return TITLE_TRACKS.map((track) => {
    const title = trackTitle(d, track);
    const next = title ? track.tiers.indexOf(title) + 1 : 0;
    return { track, title, hint: track.hints[next] ?? null };
  });
}

/** "2/3 títulos" (tracks with at least one title). */
export function titleProgressLabel(d: Readonly<SaveData>): string {
  const rows = titleRows(d);
  return `${rows.filter((r) => r.title).length}/${rows.length} títulos`;
}

/** Every title earned, in the order they were earned (oldest first). */
function earnedInOrder(d: Readonly<SaveData>): AchievementId[] {
  return (Object.entries(d.achievements) as [AchievementId, string | undefined][])
    .filter(([id, at]) => at !== undefined && id in TITLES)
    .sort(([, a], [, b]) => (a ?? '').localeCompare(b ?? ''))
    .map(([id]) => id);
}

/**
 * The title Luís wears: the chosen one (raised to its track's highest tier), or the last one
 * earned while the player never chose; null when none (or taken off).
 */
export function wornTitle(d: Readonly<SaveData>): AchievementId | null {
  const chosen = d.player.title;
  if (chosen === 'none') return null;
  const id = chosen ?? earnedInOrder(d).at(-1) ?? null;
  if (!id || !hasTitle(d, id)) return null;
  const track = trackOf(id);
  return track ? (trackTitle(d, track) ?? id) : id;
}

/** Puts a title on (only an earned one) or takes it off (null). True if it changed. */
export function wearTitle(d: SaveData, id: AchievementId | null): boolean {
  if (id !== null && !hasTitle(d, id)) return false;
  const next = id ?? 'none';
  if (d.player.title === next) return false;
  d.player.title = next;
  return true;
}

/** The toast's heading for a title just earned: an upgrade within its track or a new one. */
export function titleToastHeading(id: AchievementId): string {
  const track = trackOf(id);
  return track && track.tiers.indexOf(id) > 0 ? TITLES_TEXT.upgraded : TITLES_TEXT.newTitle;
}
