import ro from '../locales/ro.json';
import en from '../locales/en.json';
import { app } from './store.svelte';

type Dict = Record<string, string>;
const catalogs: Record<'ro' | 'en', Dict> = { ro, en };

// Reading app.settings.language inside a template expression makes the UI re-render
// when the language changes in Admin.
export function t(key: string, params: Record<string, string | number> = {}): string {
  const s = catalogs[app.settings.language][key] ?? catalogs.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? ''));
}

/**
 * A text that depends on a number: picks `<key>.<category>` by the language's plural rules (Romanian: one / few /
 * other, e.g. 1 / 5 / 20; English: one / other), else `<key>.other`.
 */
export function tn(key: string, n: number, params: Record<string, string | number> = {}): string {
  const cat = new Intl.PluralRules(locale()).select(n);
  const cats = catalogs[app.settings.language];
  const k = `${key}.${cat}` in cats ? `${key}.${cat}` : `${key}.other`;
  return t(k, { n, ...params });
}

function locale(): string {
  return app.settings.language === 'ro' ? 'ro-RO' : 'en-GB';
}

function hourCycle(): 'h12' | 'h23' {
  return app.settings.hour_cycle === 'h12' ? 'h12' : 'h23';
}

export function clockParts(d: Date, timeZone?: string): { time: string; period: string } {
  const hc = hourCycle();
  const parts = new Intl.DateTimeFormat(locale(), {
    hour: hc === 'h12' ? 'numeric' : '2-digit',
    minute: '2-digit',
    hourCycle: hc,
    ...(timeZone ? { timeZone } : {}),
  }).formatToParts(d);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return { time: `${get('hour')}:${get('minute')}`, period: get('dayPeriod').toUpperCase() };
}

/** One look for the day period everywhere (Intl varies between "A.M." and "a.m."). */
function fmt(opts: Intl.DateTimeFormatOptions, d: Date): string {
  return new Intl.DateTimeFormat(locale(), opts).formatToParts(d).map((p) => (p.type === 'dayPeriod' ? p.value.toUpperCase() : p.value)).join('');
}

export function formatHour(iso: string): string {
  const hc = hourCycle();
  return fmt({ hour: hc === 'h12' ? 'numeric' : '2-digit', minute: hc === 'h12' ? undefined : '2-digit', hourCycle: hc, ...tzOpt() }, new Date(iso));
}

export const weekdayLabel = (d: Date): string =>
  new Intl.DateTimeFormat(locale(), { weekday: 'long' }).format(d);

export const dateLabel = (d: Date): string =>
  new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'long' }).format(d);

const tzOpt = (): { timeZone: string } => ({ timeZone: app.settings.time_zone });

/** "19:00" / "7 PM" in the family's time zone and hour cycle. */
export function formatTime(iso: string): string {
  const hc = hourCycle();
  return fmt({ hour: hc === 'h12' ? 'numeric' : '2-digit', minute: '2-digit', hourCycle: hc, ...tzOpt() }, new Date(iso));
}

/** Relative day label for a YYYY-MM-DD key vs today's key: today / tomorrow / weekday + date. */
export function relativeDay(key: string, today: string): string {
  const diff = Math.round((Date.parse(`${key}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (diff === 0) return t('agenda.today');
  if (diff === 1) return t('agenda.tomorrow');
  return new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${key}T12:00:00Z`));
}

export function shortDate(key: string): string {
  return new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${key}T12:00:00Z`));
}

/** Numbers in the family's language (never the browser default). */
export function formatNumber(v: number, maxDigits = 1): string {
  return new Intl.NumberFormat(locale(), { maximumFractionDigits: maxDigits }).format(v);
}

/** Short date + time (e.g. ledger rows), family language, hour cycle and time zone. */
export function formatDateTimeShort(iso: string): string {
  const hc = hourCycle();
  return fmt({ day: 'numeric', month: 'short', hour: hc === 'h12' ? 'numeric' : '2-digit', minute: '2-digit', hourCycle: hc, ...tzOpt() }, new Date(iso));
}

/** Short weekday name in the family language (e.g. Mon). */
export const weekdayShort = (d: Date): string => new Intl.DateTimeFormat(locale(), { weekday: 'short', timeZone: 'UTC' }).format(d);

/** "Friday, 18 December" for a YYYY-MM-DD key (date pickers). */
export function longDate(key: string): string {
  return new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${key}T12:00:00Z`));
}

/** "December 2026" for the month that contains a YYYY-MM-DD key. */
export function monthLabel(key: string): string {
  return new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${key}T12:00:00Z`));
}

/** A wall-clock "HH:MM" shown in the family's hour cycle ("18:00" / "6:00 PM"). */
export function clockLabel(hhmm: string): string {
  const hc = hourCycle();
  return new Intl.DateTimeFormat(locale(), { hour: hc === 'h12' ? 'numeric' : '2-digit', minute: '2-digit', hourCycle: hc, timeZone: 'UTC' }).format(new Date(`2000-01-01T${hhmm}:00Z`));
}

/** Short weekday of an instant, in the family's time zone (forecast days arrive as local midnight ISO). */
export function weekdayAt(iso: string): string {
  return new Intl.DateTimeFormat(locale(), { weekday: 'short', ...tzOpt() }).format(new Date(iso));
}
