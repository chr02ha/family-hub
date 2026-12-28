// Advent calendar: doors laid out like the month, each opening only on its day (configurable days, default 1-24),
// door texts editable in edit mode. A scene / script can run when a door opens, a reminder shows on the good-morning
// screen and the photo frame, there is one calendar per child, the page shows only around its days, and doors open
// only on a tap.
// SECURITY: "today" is decided here, in the family time zone: the text and icon of a door whose day has not come are
// never sent to a browser without an admin session (children cannot peek through the API), and a door cannot be opened
// before its day (409 `not_yet`). The scene / script is a setting chosen by a parent from the offered entities and is
// called through the allowlist (`scene.turn_on` / `script.turn_on`, no data).
// COMPLIANCE: door texts are free text typed by the family (they may hold names); stored locally in `advent_doors`, in
// backups, never sent to HA. Who opened which door = numeric member id + time only (`advent_opened`).
import type { Db } from './db.ts';

export interface AdventSettings {
  /** Month of the doors, 1-12 (default December). */
  month: number;
  /** First and last door (day of that month; `to` is cut to the month's length). */
  from: number;
  to: number;
  /** Members with their own calendar; null = every member. No member (or the family module off) = one shared calendar. */
  members: number[] | null;
  /** Called when a door is opened for the first time (each calendar): `scene.*` / `script.*` or null. */
  scene: string | null;
  /** Show the page / widgets only from a week before the first door to a week after the last one. */
  auto: boolean;
  /** Colour of the doors per calendar (one per person): key = member id
   *  ("0" = the shared calendar), value = the accent or a member colour key; missing = the member's own colour (shared calendar: the accent). */
  colors: Record<string, AdventColor>;
}
export const ADVENT_COLORS = ['accent', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'] as const;
export type AdventColor = (typeof ADVENT_COLORS)[number];
export const DEFAULT_ADVENT: AdventSettings = { month: 12, from: 1, to: 24, members: null, scene: null, auto: true, colors: {} };
const KEYS = Object.keys(DEFAULT_ADVENT);
const SCENE = /^(scene|script)\.[a-z0-9_]{1,100}$/;
export const TEXT_MAX = 200;
/** The shared calendar (no member): member id 0 in `advent_opened`. */
export const SHARED = 0;
const SEASON_DAYS = 7;
/** After the last door, its year stays the active one for this long (the next year's doors are far away). */
const KEEP_DAYS = 31;

/** Validates a whole or partial `advent` setting against the current one. null = invalid. */
export function validateAdvent(v: unknown, current: AdventSettings): AdventSettings | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (Object.keys(o).some((k) => !KEYS.includes(k))) return null;
  const next = { ...current, ...o } as Record<string, unknown>;
  const int = (x: unknown, lo: number, hi: number): boolean => Number.isInteger(x) && (x as number) >= lo && (x as number) <= hi;
  if (!int(next.month, 1, 12) || !int(next.from, 1, 31) || !int(next.to, 1, 31) || (next.from as number) > (next.to as number)) return null;
  const m = next.members;
  if (m !== null && (!Array.isArray(m) || m.length > 20 || !m.every((x) => int(x, 1, 1e9)) || new Set(m).size !== m.length)) return null;
  if (next.scene !== null && (typeof next.scene !== 'string' || !SCENE.test(next.scene))) return null;
  if (typeof next.auto !== 'boolean') return null;
  const c = next.colors;
  if (typeof c !== 'object' || c === null || Array.isArray(c) || Object.getPrototypeOf(c) !== Object.prototype) return null;
  const ce = Object.entries(c);
  if (ce.length > 21 || !ce.every(([k, v]) => /^(0|[1-9]\d{0,8})$/.test(k) && (ADVENT_COLORS as readonly unknown[]).includes(v))) return null;
  return {
    month: next.month as number, from: next.from as number, to: next.to as number,
    members: m === null ? null : [...(m as number[])], scene: next.scene as string | null, auto: next.auto,
    colors: Object.fromEntries(ce) as Record<string, AdventColor>,
  };
}

const ymd = (y: number, m: number, d: number): string => `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const daysIn = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export interface Period {
  year: number;
  month: number;
  from: number;
  /** Cut to the month's length (e.g. 30 in November). */
  to: number;
  /** Today in the family time zone (YYYY-MM-DD). */
  today: string;
  /** Doors up to this day may be opened (from - 1 before the first one, `to` after the last). */
  upTo: number;
  /** Within a week of the doors (the page shows itself then when `auto`). */
  inSeason: boolean;
}

/** The doors' period around `today` (YYYY-MM-DD): this year's, or last year's while it ended less than a month ago. */
export function periodOf(s: AdventSettings, today: string): Period {
  const at = (y: number) => {
    const to = Math.min(s.to, daysIn(y, s.month));
    return { y, to, start: ymd(y, s.month, Math.min(s.from, to)), end: ymd(y, s.month, to) };
  };
  let p = at(Number(today.slice(0, 4)));
  if (today < p.start) {
    const prev = at(p.y - 1);
    if (today <= shift(prev.end, KEEP_DAYS)) p = prev;
  }
  const from = Math.min(s.from, p.to);
  const upTo = today < p.start ? from - 1 : today > p.end ? p.to : Number(today.slice(8, 10));
  const inSeason = today >= shift(p.start, -SEASON_DAYS) && today <= shift(p.end, SEASON_DAYS);
  return { year: p.y, month: s.month, from, to: p.to, today, upTo, inSeason };
}

export interface Door {
  day: number;
  text: string | null;
  icon: string | null;
}

export function doors(db: Db): Map<number, Door> {
  const rows = db.prepare('SELECT day, text, icon FROM advent_doors').all() as unknown as Door[];
  return new Map(rows.map((r) => [r.day, { day: r.day, text: r.text, icon: r.icon }]));
}

/** An icon: one short emoji / symbol (no letters, digits or control characters). */
export const isIcon = (v: unknown): v is string =>
  typeof v === 'string' && v.length >= 1 && v.length <= 16 && !/[\p{L}\p{N}\p{C}\s<>&"']/u.test(v.replace(/[\u200d\ufe0f]/g, ''));

/** Text: trimmed, 1-200 chars, no control characters (one paragraph). */
export function cleanText(v: unknown): string | null | undefined {
  if (v === null) return null;
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  if (t.length < 1 || t.length > TEXT_MAX || /[\u0000-\u001f\u007f]/.test(t)) return undefined;
  return t;
}

export function saveDoor(db: Db, day: number, text: string | null, icon: string | null): void {
  if (text === null && icon === null) {
    db.prepare('DELETE FROM advent_doors WHERE day = ?').run(day);
    return;
  }
  db.prepare(
    `INSERT INTO advent_doors (day, text, icon) VALUES (?, ?, ?)
     ON CONFLICT(day) DO UPDATE SET text = excluded.text, icon = excluded.icon`,
  ).run(day, text, icon);
}

/** Days opened per calendar this year. */
export function openedOf(db: Db, year: number): Map<number, number[]> {
  const rows = db.prepare('SELECT day, member_id FROM advent_opened WHERE year = ? ORDER BY day').all(year) as Array<{ day: number; member_id: number }>;
  const out = new Map<number, number[]>();
  for (const r of rows) out.set(r.member_id, [...(out.get(r.member_id) ?? []), r.day]);
  return out;
}

/** true = opened now (false = it already was). */
export function openDoor(db: Db, year: number, day: number, member: number, at: Date): boolean {
  const r = db.prepare('INSERT OR IGNORE INTO advent_opened (year, day, member_id, opened_at) VALUES (?, ?, ?, ?)').run(year, day, member, at.toISOString());
  return Number(r.changes) > 0;
}
