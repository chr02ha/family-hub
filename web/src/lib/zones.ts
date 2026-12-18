// Second time zone: city label and time from an IANA zone name.
import { clockParts } from './i18n.svelte';

export const zoneCity = (zone: string): string => (zone.split('/').pop() ?? zone).replace(/_/g, ' ');

/** The time in another zone, in the family's hour cycle (clockParts reads the setting; only the zone differs). */
export function zoneTime(now: Date, zone: string): string {
  const p = clockParts(now, zone);
  return p.period ? `${p.time} ${p.period}` : p.time;
}

/** Second-clock zones offered (common places relatives live); a stored other zone is kept by the pickers. */
export const ZONES2 = ['Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Madrid', 'Europe/Rome', 'Europe/Chisinau', 'America/New_York', 'America/Toronto', 'America/Chicago', 'America/Los_Angeles', 'Asia/Dubai', 'Australia/Sydney'];
