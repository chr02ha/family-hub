// Agenda domain: notes / shopping list, countdowns, calendar links, agenda for the wall.
// COMPLIANCE: notes and countdown titles are short free texts typed by parents; ticked shopping
// items are purged after 7 days. Calendar events are read from HA on demand and cached in memory
// for 2 minutes only; they are never written to our database or logs.
import type { Db } from './db.ts';
import type { CalEvent, EventInput, HaCalendar } from './ha/calendar.ts';
import { CALENDAR_RE, countdownTag, memberTag } from './ha/calendar.ts';
export { countdownTag, memberTag };
import { addDays, cleanIcon, cleanText, getMember, isDay, localDay } from './family.ts';

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const nowIso = (): string => new Date().toISOString();
export const MAX_COUNTDOWNS = 50;

// ---------------------------------------------------------------- time zone helpers

/** Offset of `tz` at instant `ms`, in minutes (e.g. +120 for Bucharest in summer). */
export function tzOffsetMinutes(ms: number, tz: string): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
    .formatToParts(new Date(ms))
    .find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
  if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
}

const pad = (n: number): string => String(Math.abs(n)).padStart(2, '0');

/** 'YYYY-MM-DDTHH:MM' wall time in `tz` -> ISO with offset ('2026-12-16T10:00:00+02:00'), or null. */
export function zonedToIso(local: string, tz: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const guess = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  if (Number.isNaN(guess)) return null;
  let off = tzOffsetMinutes(guess - tzOffsetMinutes(guess, tz) * 60_000, tz);
  // Re-check once around DST changes.
  off = tzOffsetMinutes(guess - off * 60_000, tz);
  const sign = off < 0 ? '-' : '+';
  return `${local}:00${sign}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`;
}

// ---------------------------------------------------------------- notes

export interface Note {
  id: number;
  kind: 'note' | 'shopping';
  text: string;
  pinned: boolean;
  done: boolean;
}

/** Note text / kind / pin from a browser (also for the HA To-do backed notes, see ha/todo.ts). */
/** Post-it look: colour 1-6 or null (automatic), fold on/off or null (automatic), size in fine grid steps 2-24
 *  each way or null (default size; the browser never makes a note smaller than its text). All four keys are
 *  required (PUT replaces the whole look). */
export interface NoteLook {
  color: number | null;
  fold: boolean | null;
  w: number | null;
  h: number | null;
  /** Free placement: top-left step inside the post-its block, both or none. */
  x?: number | null;
  y?: number | null;
}
export const LOOK_MIN = 2;
export const PLACE_MAX_X = 99;
export const PLACE_MAX_Y = 999;
const placeOk = (x: unknown, y: unknown): boolean =>
  (x === null && y === null) ||
  (Number.isInteger(x) && (x as number) >= 0 && (x as number) <= PLACE_MAX_X && Number.isInteger(y) && (y as number) >= 0 && (y as number) <= PLACE_MAX_Y);
export const LOOK_MAX = 24;
export function validateLook(input: unknown): Result<NoteLook> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return fail('invalid_body');
  const i = input as Record<string, unknown>;
  for (const k of Object.keys(i)) if (!['color', 'fold', 'w', 'h', 'x', 'y'].includes(k)) return fail(`unknown_key_${k}`);
  for (const k of ['color', 'fold', 'w', 'h']) if (!(k in i)) return fail(`missing_${k}`);
  // x / y are optional (missing = keep the stored place), but always together.
  if (('x' in i) !== ('y' in i)) return fail('invalid_place');
  if ('x' in i && !placeOk(i.x, i.y)) return fail('invalid_place');
  const { color, fold, w, h } = i;
  if (color !== null && !(Number.isInteger(color) && (color as number) >= 1 && (color as number) <= 6)) return fail('invalid_color');
  if (fold !== null && typeof fold !== 'boolean') return fail('invalid_fold');
  const step = (v: unknown): boolean => v === null || (Number.isInteger(v) && (v as number) >= LOOK_MIN && (v as number) <= LOOK_MAX);
  if (!step(w) || !step(h) || (w === null) !== (h === null)) return fail('invalid_size');
  const value: NoteLook = { color: color as number | null, fold: fold as boolean | null, w: w as number | null, h: h as number | null };
  if ('x' in i) Object.assign(value, { x: i.x as number | null, y: i.y as number | null });
  return { ok: true, value };
}

/** `PUT /api/admin/notes-places`: `{places: [{id, x, y}]}` (1-200, each uid once). The ids are checked by the route. */
export function validatePlaces(input: unknown): Result<Array<{ id: string; x: number; y: number }>> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return fail('invalid_body');
  const i = input as Record<string, unknown>;
  for (const k of Object.keys(i)) if (k !== 'places') return fail(`unknown_key_${k}`);
  const list = i.places;
  if (!Array.isArray(list) || list.length < 1 || list.length > 200) return fail('invalid_places');
  const seen = new Set<string>();
  const out: Array<{ id: string; x: number; y: number }> = [];
  for (const p of list) {
    if (typeof p !== 'object' || p === null || Array.isArray(p)) return fail('invalid_places');
    const q = p as Record<string, unknown>;
    if (Object.keys(q).some((k) => !['id', 'x', 'y'].includes(k))) return fail('invalid_places');
    if (typeof q.id !== 'string' || !/^[A-Za-z0-9_.:-]{1,80}$/.test(q.id) || seen.has(q.id)) return fail('invalid_places');
    if (q.x === null || !placeOk(q.x, q.y)) return fail('invalid_place');
    seen.add(q.id);
    out.push({ id: q.id, x: q.x as number, y: q.y as number });
  }
  return { ok: true, value: out };
}

export const NOTE_MAX_LINES = 8;
/** A post-it keeps its line breaks: each line is cleaned like any family text, at most one empty line in a row,
 *  at most NOTE_MAX_LINES lines and `max` characters in all. */
export function cleanNoteText(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string' || v.length > 4 * max) return undefined;
  const text = v
    .split(/\r\n|\r|\n|\u2028|\u2029/)
    .map((line) => cleanText(line, max) ?? '')
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const len = [...text].length;
  return len >= 1 && len <= max && text.split('\n').length <= NOTE_MAX_LINES ? text : undefined;
}

export function validateNote(input: unknown, base?: Pick<Note, 'kind' | 'text' | 'pinned'>): Result<Omit<Note, 'id' | 'done'>> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return fail('invalid_body');
  const i = input as Record<string, unknown>;
  for (const k of Object.keys(i)) if (!['kind', 'text', 'pinned'].includes(k)) return fail(`unknown_key_${k}`);
  const kind = 'kind' in i ? i.kind : (base?.kind ?? 'note');
  if (kind !== 'note' && kind !== 'shopping') return fail('invalid_kind');
  const raw = 'text' in i ? i.text : base?.text;
  const text = kind === 'note' ? cleanNoteText(raw, 140) : cleanText(typeof raw === 'string' ? raw.replace(/[\r\n\u2028\u2029]+/g, ' ') : raw, 140);
  if (!text) return fail('invalid_text');
  const pinned = 'pinned' in i ? i.pinned : (base?.pinned ?? false);
  if (typeof pinned !== 'boolean') return fail('invalid_pinned');
  return { ok: true, value: { kind, text, pinned } };
}

// ---------------------------------------------------------------- countdowns

/** How the wall shows the time left: whole days, or down to hours / minutes / seconds (live). */
export const COUNTDOWN_UNITS = ['days', 'hours', 'minutes', 'seconds'] as const;
export type CountdownUnit = (typeof COUNTDOWN_UNITS)[number];
export const isCountdownUnit = (v: unknown): v is CountdownUnit => (COUNTDOWN_UNITS as readonly unknown[]).includes(v);
const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

export interface Countdown {
  id: number;
  title: string;
  icon: string;
  date: string;
  /** 'HH:MM' wall time in the family zone, or null (= midnight). */
  time: string | null;
  unit: CountdownUnit;
  member_id: number | null;
}

export function listCountdowns(db: Db): Countdown[] {
  return db.prepare("SELECT id, title, icon, date, time, unit, member_id FROM countdowns ORDER BY date, COALESCE(time, '00:00'), id").all() as unknown as Countdown[];
}

export function validateCountdown(db: Db, input: unknown, base?: Countdown): Result<Omit<Countdown, 'id'>> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return fail('invalid_body');
  const i = input as Record<string, unknown>;
  for (const k of Object.keys(i)) if (!['title', 'icon', 'date', 'time', 'unit', 'member_id'].includes(k)) return fail(`unknown_key_${k}`);
  const pick = (k: keyof Countdown): unknown => (k in i ? i[k] : base?.[k]);
  const title = cleanText(pick('title'), 40);
  if (!title) return fail('invalid_title');
  const icon = cleanIcon(pick('icon'));
  if (!icon) return fail('invalid_icon');
  const date = pick('date');
  if (!isDay(date)) return fail('invalid_date');
  const time = pick('time') ?? null;
  if (time !== null && !isTime(time)) return fail('invalid_time');
  const unit = pick('unit') ?? 'days';
  if (!isCountdownUnit(unit)) return fail('invalid_unit');
  const member = pick('member_id') ?? null;
  if (member !== null && (typeof member !== 'number' || !getMember(db, member))) return fail('unknown_member');
  return { ok: true, value: { title, icon, date, time: time as string | null, unit, member_id: member as number | null } };
}

export function createCountdown(db: Db, c: Omit<Countdown, 'id'>): Countdown {
  const n = (db.prepare('SELECT COUNT(*) AS c FROM countdowns').get() as { c: number }).c;
  if (n >= MAX_COUNTDOWNS) throw new Error('too_many');
  const r = db
    .prepare('INSERT INTO countdowns (title, icon, date, time, unit, member_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(c.title, c.icon, c.date, c.time, c.unit, c.member_id, nowIso());
  return listCountdowns(db).find((x) => x.id === Number(r.lastInsertRowid))!;
}

export function updateCountdown(db: Db, id: number, c: Omit<Countdown, 'id'>): Countdown | null {
  const r = db
    .prepare('UPDATE countdowns SET title = ?, icon = ?, date = ?, time = ?, unit = ?, member_id = ? WHERE id = ?')
    .run(c.title, c.icon, c.date, c.time, c.unit, c.member_id, id);
  return r.changes ? (listCountdowns(db).find((x) => x.id === id) ?? null) : null;
}

export const getCountdown = (db: Db, id: number): Countdown | null => listCountdowns(db).find((x) => x.id === id) ?? null;
export const deleteCountdown = (db: Db, id: number): boolean => db.prepare('DELETE FROM countdowns WHERE id = ?').run(id).changes > 0;

// ---------------------------------------------------------------- calendar links

export interface CalendarLink {
  entity_id: string;
  member_id: number | null;
}

export function listCalendarLinks(db: Db): CalendarLink[] {
  return db.prepare('SELECT entity_id, member_id FROM calendar_links ORDER BY sort_order, entity_id').all() as unknown as CalendarLink[];
}

export function validateLinks(db: Db, input: unknown): Result<CalendarLink[]> {
  if (!Array.isArray(input) || input.length > 20) return fail('invalid_links');
  const seen = new Set<string>();
  const out: CalendarLink[] = [];
  for (const raw of input) {
    if (typeof raw !== 'object' || raw === null) return fail('invalid_links');
    const { entity_id: e, member_id: m = null } = raw as Record<string, unknown>;
    if (typeof e !== 'string' || !CALENDAR_RE.test(e) || seen.has(e)) return fail('invalid_calendar');
    if (m !== null && (typeof m !== 'number' || !getMember(db, m))) return fail('unknown_member');
    seen.add(e);
    out.push({ entity_id: e, member_id: m as number | null });
  }
  return { ok: true, value: out };
}

export function setCalendarLinks(db: Db, links: CalendarLink[]): void {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM calendar_links').run();
    const stmt = db.prepare('INSERT INTO calendar_links (entity_id, member_id, sort_order) VALUES (?, ?, ?)');
    links.forEach((l, i) => stmt.run(l.entity_id, l.member_id, i));
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/**
 * Which calendar an event for `memberId` (null = the whole family) is written to: the member's own
 * linked calendar, else the shared one (member_id null) with a tag. null = nowhere to write.
 */
export function targetCalendar(
  links: CalendarLink[],
  memberId: number | null,
  canCreate: (entity: string) => boolean = () => true,
): { entity_id: string; tag: boolean } | null {
  links = links.filter((l) => canCreate(l.entity_id)); // read-only calendars are shown, never written
  if (memberId !== null) {
    const own = links.find((l) => l.member_id === memberId);
    if (own) return { entity_id: own.entity_id, tag: false };
  }
  const shared = links.find((l) => l.member_id === null);
  return shared ? { entity_id: shared.entity_id, tag: memberId !== null } : null;
}

/** Whose column an event lands in: a member-owned calendar wins; in a shared one the tag (if the member still exists). */
export function eventMember(linkMember: number | null, tag: number | null | undefined, known: Set<number>): number | null {
  if (linkMember !== null) return linkMember;
  return tag != null && known.has(tag) ? tag : null;
}

// ---------------------------------------------------------------- events input

/** Validates an event from the UI. Times arrive as wall time ('YYYY-MM-DDTHH:MM') in the family's zone. */
export function validateEvent(input: unknown, tz: string): Result<EventInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return fail('invalid_body');
  const i = input as Record<string, unknown>;
  const summary = cleanText(i.summary, 100);
  if (!summary) return fail('invalid_summary');
  if (typeof i.all_day !== 'boolean') return fail('invalid_all_day');
  if (i.all_day) {
    // UI sends the last day inclusive; HA wants the end date exclusive.
    if (!isDay(i.start) || !isDay(i.end) || i.end < i.start) return fail('invalid_dates');
    return { ok: true, value: { summary, all_day: true, start: i.start, end: addDays(i.end, 1) } };
  }
  const start = typeof i.start === 'string' ? zonedToIso(i.start, tz) : null;
  const end = typeof i.end === 'string' ? zonedToIso(i.end, tz) : null;
  if (!start || !end || Date.parse(end) <= Date.parse(start)) return fail('invalid_times');
  if (Date.parse(end) - Date.parse(start) > 31 * 86_400_000) return fail('too_long');
  return { ok: true, value: { summary, all_day: false, start, end } };
}

// ---------------------------------------------------------------- agenda (wall)

export interface AgendaEvent extends CalEvent {
  member_id: number | null;
  /** The calendar can delete and (update or re-create) events: the wall may offer edit/delete. */
  editable: boolean;
}

/** HA feature bits -> what the dashboard may do with an event of that calendar. */
export const CAL_CREATE = 1;
export const CAL_DELETE = 2;
export const CAL_UPDATE = 4;
export const canEdit = (f: number): boolean => (f & CAL_DELETE) !== 0 && (f & (CAL_UPDATE | CAL_CREATE)) !== 0;

/**
 * A stored countdown (id) or a calendar event marked "count down" (id null, `event` set: the same event,
 * not a copy). `days`: calendar days left; `at`: the exact instant (ms) the wall counts down to.
 */
export type AgendaCountdown = Omit<Countdown, 'id'> & { id: number | null; days: number; at: number; event: AgendaEvent | null };

export interface Agenda {
  day: string;
  events: AgendaEvent[];
  countdowns: AgendaCountdown[];
  next: { kind: 'event'; event: AgendaEvent } | { kind: 'countdown'; countdown: AgendaCountdown } | null;
  pinned: Array<{ text: string }>;
  calendars_ok: boolean;
}

const DAY_MS = 86_400_000;
export const AGENDA_DAYS = 14;
/** How far ahead calendars are read for events marked "count down" (holidays, birthdays). */
export const COUNTDOWN_DAYS = 120;

/** Reads linked calendars with a short in-memory cache; one failing calendar does not hide the rest. */
export class AgendaService {
  #db: Db;
  #cal: HaCalendar | null;
  #cache = new Map<string, { at: number; events: CalEvent[] }>();
  #inflight = new Map<string, Promise<CalEvent[]>>();
  #ttl: number;

  #pinned: () => Array<{ text: string }>;

  /** `pinned`: pinned notes for the photo frame (from HA To-do). */
  constructor(db: Db, cal: HaCalendar | null, pinned: () => Array<{ text: string }> = () => [], ttlMs = 120_000) {
    this.#db = db;
    this.#cal = cal;
    this.#pinned = pinned;
    this.#ttl = ttlMs;
  }

  invalidate(): void {
    this.#cache.clear();
  }

  async #events(entity: string, from: Date, to: Date): Promise<CalEvent[]> {
    const hit = this.#cache.get(entity);
    if (hit && Date.now() - hit.at < this.#ttl) return hit.events;
    let p = this.#inflight.get(entity);
    if (!p) {
      p = this.#cal!.list(entity, from, to).finally(() => this.#inflight.delete(entity));
      this.#inflight.set(entity, p);
    }
    const events = await p;
    this.#cache.set(entity, { at: Date.now(), events });
    return events;
  }

  async agenda(now: Date, tz: string): Promise<Agenda> {
    const day = localDay(now, tz);
    const from = new Date(Date.parse(`${day}T00:00:00Z`) - 14 * 3_600_000); // covers any UTC offset
    const columnsEnd = from.getTime() + (AGENDA_DAYS + 1) * DAY_MS;
    const to = new Date(from.getTime() + (COUNTDOWN_DAYS + 1) * DAY_MS);
    const links = listCalendarLinks(this.#db);
    const known = new Set((this.#db.prepare('SELECT id FROM members').all() as Array<{ id: number }>).map((r) => r.id));
    let ok = true;
    const events: AgendaEvent[] = [];
    if (this.#cal) {
      const lists = await Promise.all(
        links.map((l) =>
          this.#events(l.entity_id, from, to).then(
            (evs) => evs.map(({ tag, ...e }) => ({ ...e, member_id: eventMember(l.member_id, tag, known), editable: canEdit(this.#cal!.features(l.entity_id)) })),
            () => {
              ok = false;
              return [] as AgendaEvent[];
            },
          ),
        ),
      );
      // The same event twice (same member, title and times: e.g. a Google calendar imported twice, or one event in
      // two linked calendars) is shown once. The first copy wins, preferring one the wall can edit or count down to.
      const seen = new Map<string, number>();
      for (const e of lists.flat()) {
        const key = `${e.member_id}|${e.all_day}|${e.start}|${e.end}|${e.summary.trim().toLocaleLowerCase()}`;
        const at = seen.get(key);
        if (at === undefined) {
          seen.set(key, events.push(e) - 1);
        } else if ((!events[at]!.editable && e.editable) || (!events[at]!.countdown && e.countdown)) {
          events[at] = e;
        }
      }
    } else if (links.length) ok = false;

    const endMs = (e: CalEvent): number => (e.all_day ? Date.parse(`${e.end}T00:00:00Z`) - tzOffsetMinutes(Date.parse(`${e.end}T00:00:00Z`), tz) * 60_000 : Date.parse(e.end));
    const startMs = (e: CalEvent): number => (e.all_day ? Date.parse(`${e.start}T00:00:00Z`) - tzOffsetMinutes(Date.parse(`${e.start}T00:00:00Z`), tz) * 60_000 : Date.parse(e.start));
    const ahead = events.filter((e) => endMs(e) > now.getTime()).sort((a, b) => startMs(a) - startMs(b) || a.summary.localeCompare(b.summary));
    const upcoming = ahead.filter((e) => startMs(e) < columnsEnd);

    const daysTo = (date: string): number => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / DAY_MS);
    // Technical format (machine key, never shown): 'en-GB' gives HH:MM.
    const hhmm = (ms: number): string => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
    const fromEvents: AgendaCountdown[] = ahead
      .filter((e) => e.countdown)
      .map((e) => {
        const date = e.all_day ? e.start : localDay(new Date(e.start), tz);
        return { id: null, title: e.summary, icon: '📅', date, time: e.all_day ? null : hhmm(Date.parse(e.start)), unit: e.countdown!, member_id: e.member_id, days: daysTo(date), at: startMs(e), event: e };
      });
    // COMPLIANCE (data minimization): a stored countdown is deleted the day after its date; it was already
    // hidden from the wall, and nothing else shows it any more.
    this.#db.prepare('DELETE FROM countdowns WHERE date < ?').run(day);
    const countdowns: AgendaCountdown[] = [
      ...listCountdowns(this.#db).map((c) => ({
        ...c,
        days: daysTo(c.date),
        at: Date.parse(zonedToIso(`${c.date}T${c.time ?? '00:00'}`, tz) ?? `${c.date}T00:00:00Z`),
        event: null,
      })),
      ...fromEvents,
    ]
      .filter((c) => c.days >= 0)
      .sort((a, b) => a.at - b.at || (a.id ?? 0) - (b.id ?? 0));

    // "Next up": the next timed event that has not ended (all-day ones only if nothing timed is left today).
    const timed = upcoming.find((e) => !e.all_day);
    const nextEvent = timed && startMs(timed) - now.getTime() < 2 * DAY_MS ? timed : (upcoming[0] ?? null);
    const next: Agenda['next'] = nextEvent
      ? { kind: 'event', event: nextEvent }
      : countdowns[0]
        ? { kind: 'countdown', countdown: countdowns[0] }
        : null;

    return { day, events: upcoming, countdowns, next, pinned: this.#pinned(), calendars_ok: ok };
  }
}
