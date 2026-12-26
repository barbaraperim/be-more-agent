import type { SaveData } from '../state/save';
import { completeConversation, completeEvent } from '../state/actions';
import { preparedMeals } from '../cooking/service';
import { LIE_TOGETHER } from '../affection/content';

/**
 * Shared activities ("Fazer algo juntos"), as data. Each scene provides the handler that
 * plays an activity (it owns the furniture, seats and effects); this registry says where an
 * activity exists, who takes part, which Tiled anchor it uses and what it needs. Completing
 * one records it once in `npcs[companion].conversations` (`activity_<id>`) and, when the
 * definition says so, a first-time narrative event. Never a score.
 */

export type ActivityRequirement = 'prepared_meal';

export interface ActivityDefinition {
  id: string;
  label: string;
  /** Scene keys where it can happen (`*` = anywhere). */
  locations: readonly string[];
  participants: readonly string[];
  /**
   * Tiled anchor (documentation): the `Interactive` object id whose `Seats` (with `occupant`
   * luis/babi) the scene handler uses. The handler owns the positioning.
   */
  anchor?: string;
  requires?: readonly ActivityRequirement[];
  /** Narrative event recorded the first time (optional). */
  firstEventId?: string;
  /** A memory this activity can reveal (optional; only real, owner-defined memories). */
  memoryId?: string;
}

export const ACTIVITIES: readonly ActivityDefinition[] = [
  {
    id: 'shared_meal',
    label: 'Convidar Babi para comer',
    locations: ['peruvian_restaurant', 'luis_apartment_interior', 'babi_apartment_interior'],
    participants: ['luis', 'babi'],
    requires: ['prepared_meal'],
    // The first shared meal event itself is recorded by the cooking service (SHARED_MEAL).
  },
  {
    id: 'sit_together',
    label: 'Sentar juntos',
    locations: ['peruvian_restaurant', 'uba_taverna', 'luis_apartment_interior'],
    participants: ['luis', 'babi'],
  },
  {
    id: 'listen_music',
    label: 'Ouvir música juntos',
    locations: ['babi_apartment_interior'],
    participants: ['luis', 'babi'],
    anchor: 'babi_record_player',
  },
  {
    id: 'see_menu',
    label: 'Ver o cardápio juntos',
    locations: ['peruvian_restaurant'],
    participants: ['luis', 'babi'],
  },
  {
    id: 'drink',
    label: 'Pedir uma bebida',
    locations: ['uba_taverna'],
    participants: ['luis', 'babi'],
  },
  {
    id: 'pool',
    label: 'Jogar sinuca',
    locations: ['uba_taverna'],
    participants: ['luis', 'babi'],
  },
  {
    // The rhythm minigame with Babi dancing along (never scored). See docs/rhythm.md.
    id: 'dance_together_uba',
    label: 'Dançar',
    locations: ['uba_taverna'],
    participants: ['luis', 'babi'],
    anchor: 'uba_speaker',
  },
  {
    id: 'dance_together_golden_park',
    label: 'Dançar na sala',
    locations: ['babi_apartment_interior'],
    participants: ['luis', 'babi'],
    anchor: 'babi_record_player',
  },
  {
    // Both on the bed (its Seats for luis and babi). See affection/content.ts.
    id: 'lie_together',
    label: LIE_TOGETHER.activity,
    locations: ['luis_apartment_interior', 'babi_apartment_interior'],
    participants: ['luis', 'babi'],
  },
  {
    id: 'keep_company',
    label: 'Fazer companhia',
    locations: ['*'],
    participants: ['luis', 'babi'],
  },
];

export function activityById(id: string): ActivityDefinition | undefined {
  return ACTIVITIES.find((a) => a.id === id);
}

export function meetsRequirements(d: Readonly<SaveData>, a: ActivityDefinition): boolean {
  return (a.requires ?? []).every((r) => r !== 'prepared_meal' || preparedMeals(d).length > 0);
}

/** Activities possible here now: defined for this scene, with a handler, requirements met. */
export function availableActivities(
  d: Readonly<SaveData>,
  scene: string,
  handled: readonly string[],
  companionId = 'babi',
): ActivityDefinition[] {
  return ACTIVITIES.filter(
    (a) =>
      handled.includes(a.id) &&
      a.participants.includes(companionId) &&
      (a.locations.includes('*') || a.locations.includes(scene)) &&
      meetsRequirements(d, a),
  );
}

/** Records a completed activity (idempotent). True the first time. */
export function completeActivity(d: SaveData, companionId: string, a: ActivityDefinition): boolean {
  const first = completeConversation(d, companionId, `activity_${a.id}`);
  if (first && a.firstEventId) completeEvent(d, a.firstEventId);
  return first;
}
