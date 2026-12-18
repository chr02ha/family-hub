// Pure date-key helpers for the touch pickers (YYYY-MM-DD and HH:MM are machine keys, never shown as such).
// Calendar arithmetic runs in UTC on purpose: a key is a wall date, so no time zone may shift it.

export const addDays = (key: string, n: number): string => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Today's key in a time zone ('en-CA' gives YYYY-MM-DD; technical format, never shown). */
export const todayKey = (tz: string): string => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());

/** First day of the month that is `delta` months away from the month of `key`. */
export function monthStart(key: string, delta = 0): string {
  const d = new Date(`${key.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + delta);
  return d.toISOString().slice(0, 10);
}

/** The 6x7 grid of day keys shown for the month of `first` (weeks start on Monday, as in RO, BG, HU and en-GB). */
export function monthGrid(first: string): string[] {
  const dow = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  const start = addDays(first, -dow);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** Minutes since midnight <-> "HH:MM", wrapping around the day. */
export const toMinutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const fromMinutes = (m: number): string => {
  const v = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
};

/** Step a time by `step` minutes, snapping an off-grid value (e.g. 18:07 + 5 -> 18:10) onto the grid first. */
export function stepTime(hhmm: string, step: number): string {
  const m = toMinutes(hhmm);
  const grid = Math.abs(step);
  const off = m % grid;
  if (off === 0) return fromMinutes(m + step);
  return fromMinutes(step > 0 ? m - off + grid : m - off);
}
