// Home Assistant calendars: read through REST, write through one service + two WS commands.
// SECURITY: entity ids are validated (calendar.* only), payloads are built here with fixed keys,
// REST is GET-only on /api/calendars/<entity> with a timeout. Browsers never reach HA.
// COMPLIANCE: events stay in HA's Local Calendar. We forward only summary, times and ids to the
// family's screens; description and location are dropped (they often hold addresses or names).
import type { HaClient } from './client.ts';

export const CALENDAR_RE = /^calendar\.[a-z0-9_]+$/;

export interface CalEvent {
  calendar: string;
  uid: string | null;
  recurrence_id: string | null;
  summary: string;
  /** ISO datetime with offset, or YYYY-MM-DD when all_day. */
  start: string;
  end: string;
  all_day: boolean;
  /** Member id from our tag in the description (shared calendars); stripped before the browser. */
  tag?: number | null;
  /** The wall also counts down to this event, in this unit (our tag in the description). */
  countdown: 'days' | 'hours' | 'minutes' | 'seconds' | null;
}

export interface EventInput {
  summary: string;
  all_day: boolean;
  start: string;
  end: string;
  /** Only ever our own tags (`familyHubTags`), never free text. */
  description?: string;
}

// COMPLIANCE: who an event in the SHARED calendar is for is written into the HA event description as
// a numeric member id only (no name), e.g. "family-hub:member=3"; "family-hub:countdown=hours" marks an
// event the wall also counts down to. The rest of a description is never read or forwarded.
const TAG_RE = /(?:^|\s)family-hub:member=(\d{1,9})(?:\s|$)/;
const COUNTDOWN_RE = /(?:^|\s)family-hub:countdown=(days|hours|minutes|seconds)(?:\s|$)/;
export function familyHubTags(memberId: number | null, countdown: CalEvent['countdown']): string | undefined {
  const tags = [memberId !== null ? `family-hub:member=${memberId}` : '', countdown ? `family-hub:countdown=${countdown}` : ''].filter(Boolean);
  return tags.length ? tags.join(' ') : undefined;
}
export function countdownTag(description: unknown): CalEvent['countdown'] {
  if (typeof description !== 'string') return null;
  return (COUNTDOWN_RE.exec(description.slice(0, 2000))?.[1] as CalEvent['countdown']) ?? null;
}
export function memberTag(description: unknown): number | null {
  if (typeof description !== 'string') return null;
  const m = TAG_RE.exec(description.slice(0, 2000));
  return m ? Number(m[1]) : null;
}

interface RawWhen {
  dateTime?: string;
  date?: string;
}

function normalize(calendar: string, raw: unknown): CalEvent | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const s = (r.start ?? {}) as RawWhen;
  const e = (r.end ?? {}) as RawWhen;
  const allDay = typeof s.date === 'string';
  const start = allDay ? s.date : s.dateTime;
  const end = allDay ? e.date : e.dateTime;
  if (typeof start !== 'string' || typeof end !== 'string') return null;
  return {
    calendar,
    uid: typeof r.uid === 'string' ? r.uid : null,
    recurrence_id: typeof r.recurrence_id === 'string' ? r.recurrence_id : null,
    summary: typeof r.summary === 'string' ? r.summary.slice(0, 200) : '',
    start,
    end,
    all_day: allDay,
    tag: memberTag(r.description),
    countdown: countdownTag(r.description),
  };
}

export class HaCalendar {
  #ha: HaClient;
  #restUrl: string;
  #token: string;
  #fetch: typeof fetch;

  constructor(ha: HaClient, restUrl: string, token: string, fetchImpl: typeof fetch = fetch) {
    this.#ha = ha;
    this.#restUrl = restUrl.replace(/\/+$/, '');
    this.#token = token;
    this.#fetch = fetchImpl;
  }

  /**
   * HA CalendarEntityFeature bits of a calendar: CREATE 1, DELETE 2, UPDATE 4 (0 = read-only, e.g. holidays,
   * birthdays or a subscribed calendar). Some calendars have 3 (no update): see agenda-routes.
   */
  features(entity: string): number {
    const f = Number(this.#ha.states.get(entity)?.attributes.supported_features ?? 0);
    return Number.isFinite(f) ? f : 0;
  }

  async #events(entity: string, start: Date, end: Date): Promise<unknown[]> {
    if (!CALENDAR_RE.test(entity)) throw new Error('invalid_calendar');
    const url = `${this.#restUrl}/api/calendars/${entity}?start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`;
    const r = await this.#fetch(url, { headers: { authorization: `Bearer ${this.#token}` }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`ha_rest_${r.status}`);
    const body = (await r.json()) as unknown;
    return Array.isArray(body) ? body.slice(0, 500) : [];
  }

  async list(entity: string, start: Date, end: Date): Promise<CalEvent[]> {
    return (await this.#events(entity, start, end)).map((x) => normalize(entity, x)).filter((x): x is CalEvent => x !== null);
  }

  /** PRIVACY: only for writing an event back unchanged; never send this to a browser, a client or a log. */
  async freeText(entity: string, uid: string, recurrenceId: string | null, start: Date, end: Date): Promise<{ description?: string; location?: string }> {
    const found = (await this.#events(entity, start, end)).find((x) => {
      const r = x as Record<string, unknown> | null;
      return r?.uid === uid && (typeof r.recurrence_id === 'string' ? r.recurrence_id : null) === recurrenceId;
    }) as Record<string, unknown> | undefined;
    if (!found) throw new Error('event_not_found');
    return {
      ...(typeof found.description === 'string' && found.description ? { description: found.description } : {}),
      ...(typeof found.location === 'string' && found.location ? { location: found.location } : {}),
    };
  }

  async create(entity: string, ev: EventInput): Promise<void> {
    if (!CALENDAR_RE.test(entity)) throw new Error('invalid_calendar');
    const data = ev.all_day
      ? { summary: ev.summary, start_date: ev.start, end_date: ev.end }
      : { summary: ev.summary, start_date_time: ev.start, end_date_time: ev.end };
    if (ev.description) Object.assign(data, { description: ev.description });
    await this.#ha.callService('calendar', 'create_event', data, entity);
  }

  async update(entity: string, uid: string, recurrenceId: string | null, ev: EventInput, location?: string): Promise<void> {
    if (!CALENDAR_RE.test(entity)) throw new Error('invalid_calendar');
    await this.#ha.calendarCommand('calendar/event/update', {
      entity_id: entity,
      uid,
      ...(recurrenceId ? { recurrence_id: recurrenceId } : {}),
      // HA replaces the whole event: without a tag the description is cleared (we never keep free text).
      event: { summary: ev.summary, dtstart: ev.start, dtend: ev.end, ...(ev.description ? { description: ev.description } : {}), ...(location ? { location } : {}) },
    });
  }

  async remove(entity: string, uid: string, recurrenceId: string | null): Promise<void> {
    if (!CALENDAR_RE.test(entity)) throw new Error('invalid_calendar');
    await this.#ha.calendarCommand('calendar/event/delete', { entity_id: entity, uid, ...(recurrenceId ? { recurrence_id: recurrenceId } : {}) });
  }
}
