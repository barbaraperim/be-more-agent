/**
 * The light outside, by the device's clock: one source for the whole game (the town's wash,
 * the balconies, the view from the train). Hours are local time.
 *
 *   06:00–16:59 day · 17:00–18:59 sunset · 19:00–05:59 night
 */
export type Daylight = 'day' | 'sunset' | 'night';

export const DAYLIGHT_HOURS = {
  sunsetFrom: 17,
  nightFrom: 19,
  nightUntil: 6,
} as const;

export function daylightAt(now: Date): Daylight {
  const h = now.getHours();
  if (h >= DAYLIGHT_HOURS.nightFrom || h < DAYLIGHT_HOURS.nightUntil) return 'night';
  return h >= DAYLIGHT_HOURS.sunsetFrom ? 'sunset' : 'day';
}

/**
 * The light chosen in BMO's menu ("Luz do dia"): `auto` follows the clock (the default); the
 * others hold that light whatever the hour. A game setting (state/settings.ts), not the save.
 */
export type DaylightChoice = 'auto' | Daylight;
export const DAYLIGHT_CHOICES: readonly DaylightChoice[] = ['auto', 'day', 'sunset', 'night'];

export function effectiveDaylight(choice: DaylightChoice, now: Date): Daylight {
  return choice === 'auto' ? daylightAt(now) : choice;
}

/** BMO's menu entry and its options (player-facing, Brazilian Portuguese). */
export const DAYLIGHT_MENU = {
  label: 'Luz',
  title: 'Luz do dia',
  options: {
    auto: 'Seguir o relógio',
    day: 'Dia',
    sunset: 'Entardecer',
    night: 'Noite',
  },
  current: '(atual)',
  back: 'Voltar',
} as const satisfies {
  label: string;
  title: string;
  options: Record<DaylightChoice, string>;
  current: string;
  back: string;
};

export function isNightAt(now: Date): boolean {
  return daylightAt(now) === 'night';
}

/**
 * The wash multiplied over the outdoor world (a full-screen rectangle, MULTIPLY blend): white
 * changes nothing, so day has none. Kept light enough that paths, doors and faces stay readable.
 */
export const DAYLIGHT_WASH: Readonly<Record<Daylight, number | null>> = {
  day: null,
  sunset: 0xffd2a8,
  night: 0x7a86c2,
};
