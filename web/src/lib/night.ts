// Night window helpers (photo frame dimming, auto night palette, good-morning screen): night_start..night_end in the
// family time zone, crossing midnight when start > end.
import { app } from './store.svelte';

/** HH:MM in the family time zone. Technical format (machine key, never shown): 'en-GB' h23. */
export const hmOf = (d: Date): string =>
  new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: app.settings.time_zone }).format(d);

/** YYYY-MM-DD in the family time zone (machine key, never shown). */
export const dayOf = (d: Date): string =>
  new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: app.settings.time_zone }).format(d);

export function inNight(d: Date): boolean {
  const hm = hmOf(d);
  const { night_start: a, night_end: b } = app.settings;
  if (a === b) return false;
  return a <= b ? hm >= a && hm < b : hm >= a || hm < b;
}
