import { stage } from '../cartography/model';
import { catedexList } from '../catedex/model';
import { IMPOSTOR_EVENTS } from '../impostor/quest';
import { LICH_SWORD_FLAGS, isLichDefeated } from '../lich/encounter';
import { MENU_RECIPES, isPlayable } from '../peru/recipes';
import type { AchievementId, SaveData } from '../state/save';
import { endingsSeen } from '../theatre/model';
import { safeState } from '../unesp/escape';
import { isMeaningSolved } from '../unesp/meaning';

/**
 * The titles earned from the save's state rather than at one moment in a scene: each rule reads
 * the save only, so a title also comes to older saves that already did the thing. The
 * exploration scenes check them on arrival, after each change and when a minigame ends
 * (ExplorationScene `checkTitles`), and celebrate the new ones.
 */
export const TITLE_RULES: Readonly<
  Partial<Record<AchievementId, (d: Readonly<SaveData>) => boolean>>
> = {
  lorde_da_pia: (d) => d.apartment.dishesWashed >= 10,
  mestre_mentira_honesta: (d) => d.narrative.completed[IMPOSTOR_EVENTS.wonAsImpostor] !== undefined,
  cacador_de_lich: (d) => isLichDefeated(d),
  folha_afiada: (d) => d.dungeon.flags.includes(LICH_SWORD_FLAGS.won),
  meu_nome_e_luis: (d) => d.theatre.endings.meu_nome !== undefined,
  critico_de_teatro: (d) => endingsSeen(d).length === 3,
  cartografo_dos_afetos: (d) => stage(d) === 4,
  amigo_dos_gatos: (d) => {
    const cats = catedexList(d);
    return cats.length > 0 && cats.every((c) => c.registered);
  },
  // The restaurant's own dishes that can be cooked (not the secret carbonara; dishes without
  // steps yet cannot be cooked, so they cannot be asked for).
  chef_de_lima: (d) =>
    MENU_RECIPES.filter(isPlayable).every(
      (r) => (d.restaurant.recipes[r.id]?.timesCooked ?? 0) > 0,
    ),
  pe_de_valsa: (d) =>
    Object.values(d.rhythm.tracks).some((t) =>
      Object.values(t.best).some((b) => b?.className === 'estrela'),
    ),
  arquivista_proibido: (d) => safeState(d) === 'open',
  interprete_proibido: (d) => isMeaningSolved(d),
};

/** Titles whose rule holds but that are not in the save yet, in `TITLE_RULES` order. */
export function pendingTitles(d: Readonly<SaveData>): AchievementId[] {
  return (Object.keys(TITLE_RULES) as AchievementId[]).filter(
    (id) => d.achievements[id] === undefined && TITLE_RULES[id]?.(d) === true,
  );
}
