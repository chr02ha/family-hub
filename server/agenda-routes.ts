// HTTP routes for the agenda (agenda, notes, countdowns, calendars).
// SECURITY: the kiosk may read the agenda/notes and tick shopping items (rate limited). Creating,
// editing or deleting notes, countdowns or calendar events, and choosing calendars, needs an admin
// (PIN session or Ingress). Calendar writes are limited to calendars the family linked in Admin.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Db } from './db.ts';
import type { HaClient } from './ha/client.ts';
import type { HaCalendar } from './ha/calendar.ts';
import { CALENDAR_RE, familyHubTags } from './ha/calendar.ts';
import type { Logger } from './logger.ts';
import { errorMessage } from './logger.ts';
import { HttpError, readJson, sendJson, windowLimiter } from './http-util.ts';
import {
  AgendaService, createCountdown, deleteCountdown, getCountdown,
  CAL_CREATE, CAL_DELETE, CAL_UPDATE, isCountdownUnit, listCalendarLinks, listCountdowns, setCalendarLinks, targetCalendar, updateCountdown,
  validateCountdown, validateEvent, validateLinks, validateLook, validateNote, validatePlaces,
} from './agenda.ts';
import { TodoError, TodoService } from './ha/todo.ts';
import { readSettings } from './settings.ts';
import { getMember } from './family.ts';

export interface AgendaContext {
  db: Db;
  ha: HaClient | null;
  calendar: HaCalendar | null;
  log: Logger;
  now: () => Date;
  requireAdmin: (req: IncomingMessage) => void;
  /** Settings changed from Home Assistant only. */
  requireFullAdmin: (req: IncomingMessage) => void;
  /** HA REST base + token (To-do: one Local To-do config flow, see ha/todo.ts). */
  restUrl?: string;
  token?: string;
  broadcast: (event: string, data: unknown) => void;
}

/**
 * `due` of a post-it: takes the key out of the body (validateNote refuses unknown keys) and checks it.
 * undefined = not sent, null = clear, otherwise a real calendar day YYYY-MM-DD.
 */
function takeDue(raw: unknown): string | null | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw) || !('due' in raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const d = o.due;
  delete o.due;
  if (d === null) return null;
  const ms = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(`${d}T00:00:00Z`) : NaN;
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== d) throw new HttpError(400, 'invalid_due');
  if (o.kind === 'shopping') throw new HttpError(400, 'invalid_due');
  return d;
}

export function createAgendaRoutes(ctx: AgendaContext) {
  const { db, log } = ctx;
  // SECURITY/COMPLIANCE: see ha/todo.ts (two HA To-do lists, fixed services, pins kept locally by uid only).
  const todo =
    ctx.ha && ctx.restUrl
      ? new TodoService({ db, ha: ctx.ha, log, restUrl: ctx.restUrl, token: ctx.token, settings: () => readSettings(db), onChange: (what) => ctx.broadcast(what === 'quote' ? 'quote' : 'notes', {}) })
      : null;
  const notes = (): TodoService => {
    if (!todo) throw new HttpError(503, 'todo_unavailable');
    return todo;
  };
  async function todoGuard<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof TodoError) throw new HttpError(e.status, e.message);
      throw e;
    }
  }
  const service = new AgendaService(db, ctx.calendar, () => (todo?.notes().notes ?? []).filter((n) => n.pinned).map((n) => ({ text: n.text })));
  const tapAllowed = windowLimiter(30, 10_000);
  const tz = (): string => readSettings(db).time_zone;

  // Calendar entities change state when an event starts or ends: refresh the wall then.
  ctx.ha?.on('state', (id: string) => {
    if (id.startsWith('calendar.') && listCalendarLinks(db).some((l) => l.entity_id === id)) {
      service.invalidate();
      ctx.broadcast('agenda', {});
    }
  });

  const changed = (what: 'agenda' | 'notes'): void => {
    if (what === 'agenda') service.invalidate();
    ctx.broadcast('agenda', {});
    if (what === 'notes') ctx.broadcast('notes', {});
  };

  async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
    const b = await readJson(req);
    if (typeof b !== 'object' || b === null || Array.isArray(b)) throw new HttpError(400, 'invalid_body');
    return b as Record<string, unknown>;
  }
  function checked<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
    if (!r.ok) throw new HttpError(400, r.error);
    return r.value;
  }
  function guard<T>(fn: () => T): T {
    try {
      return fn();
    } catch (e) {
      if (e instanceof Error && e.message === 'too_many') throw new HttpError(409, 'too_many');
      throw e;
    }
  }
  function linkedCalendar(b: Record<string, unknown>): string {
    const c = b.calendar;
    if (typeof c !== 'string' || !CALENDAR_RE.test(c)) throw new HttpError(400, 'invalid_calendar');
    if (!listCalendarLinks(db).some((l) => l.entity_id === c)) throw new HttpError(403, 'calendar_not_linked');
    haReady();
    return c;
  }
  const features = (entity: string): number => ctx.calendar?.features(entity) ?? 0;
  function haReady(): void {
    if (!ctx.calendar || !ctx.ha?.connected) throw new HttpError(503, 'ha_unavailable');
  }
  /** `member_id` is required: null = the whole family, otherwise an existing member. */
  function memberOf(b: Record<string, unknown>): number | null {
    if (!('member_id' in b)) throw new HttpError(400, 'invalid_member');
    const m = b.member_id;
    if (m === null) return null;
    if (typeof m !== 'number' || !Number.isInteger(m) || !getMember(db, m)) throw new HttpError(400, 'unknown_member');
    return m;
  }
  /**
   * Where an event for this member goes (own calendar, else the shared one with a member tag; 409 if
   * nowhere) and the description holding our tags (member in a shared calendar, countdown unit).
   */
  function target(member: number | null, b: Record<string, unknown>): { entity_id: string; description?: string } {
    const unit = b.countdown ?? null;
    if (unit !== null && !isCountdownUnit(unit)) throw new HttpError(400, 'invalid_countdown');
    const t = targetCalendar(listCalendarLinks(db), member, (e) => (features(e) & CAL_CREATE) !== 0);
    if (!t) throw new HttpError(409, 'no_calendar');
    return { entity_id: t.entity_id, description: familyHubTags(t.tag ? member : null, unit) };
  }
  function uidOf(b: Record<string, unknown>): { uid: string; rid: string | null } {
    const uid = b.uid;
    const rid = b.recurrence_id ?? null;
    if (typeof uid !== 'string' || uid.length === 0 || uid.length > 255) throw new HttpError(400, 'invalid_uid');
    if (rid !== null && (typeof rid !== 'string' || rid.length > 64)) throw new HttpError(400, 'invalid_recurrence_id');
    return { uid, rid: rid as string | null };
  }
  async function haWrite(fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (e) {
      log.warn('calendar write failed', { error: errorMessage(e) }); // COMPLIANCE: no event text in logs
      throw new HttpError(502, 'ha_error');
    }
  }

  const route = async function route(req: IncomingMessage, res: ServerResponse, method: string, path: string): Promise<boolean> {
    if (method === 'GET' && path === '/api/agenda') {
      sendJson(res, 200, await service.agenda(ctx.now(), tz()));
      return true;
    }
    // Thought of the day (public: the wall shows it under the weather). Day = family time zone.
    if (method === 'GET' && path === '/api/quote') {
      const s = readSettings(db);
      if (!s.quote_enabled || !todo) {
        sendJson(res, 200, { text: null, list: null });
        return true;
      }
      // Technical format (machine key): 'en-CA' gives YYYY-MM-DD.
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: s.time_zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ctx.now());
      // "Another one": the wall asks for today's item + skip (local to that screen, nothing stored).
      const raw = new URL(req.url ?? '/', 'http://local').searchParams.get('skip');
      if (raw !== null && !/^\d{1,2}$/.test(raw)) throw new HttpError(400, 'invalid_skip');
      sendJson(res, 200, todo.quote(day, raw === null ? 0 : Number(raw)));
      return true;
    }
    if (method === 'GET' && path === '/api/notes') {
      sendJson(res, 200, notes().notes());
      return true;
    }
    let m = /^\/api\/notes\/([A-Za-z0-9_.:-]{1,80})\/toggle$/.exec(path);
    if (m && method === 'POST') {
      if (!tapAllowed()) throw new HttpError(429, 'rate_limited');
      const n = notes().find(m[1]!);
      if (!n || n.kind !== 'shopping') throw new HttpError(404, 'not_found');
      sendJson(res, 200, await todoGuard(() => notes().toggle(n)));
      return true;
    }

    if (!path.startsWith('/api/admin/')) return false;

    // ---- notes (HA To-do lists, ha/todo.ts)
    // Drag & drop order (edit mode). Must list every note id shown (both lists), like the other *-order routes.
    if (path === '/api/admin/notes-order' && method === 'PUT') {
      ctx.requireAdmin(req);
      const ids = (await body(req)).ids;
      if (!Array.isArray(ids) || ids.length > 400 || !ids.every((i) => typeof i === 'string')) throw new HttpError(400, 'invalid_ids');
      if (!(await todoGuard(() => notes().reorder(ids as string[])))) throw new HttpError(409, 'ids_mismatch');
      sendJson(res, 200, notes().notes());
      return true;
    }
    if (path === '/api/admin/notes/clear-done' && method === 'POST') {
      ctx.requireAdmin(req);
      await todoGuard(() => notes().clearDone());
      sendJson(res, 200, { ok: true });
      return true;
    }
    // Free placement of post-its (several at once): local display choices by uid, post-its only.
    if (path === '/api/admin/notes-places') {
      ctx.requireAdmin(req);
      if (method !== 'PUT') throw new HttpError(405, 'method_not_allowed');
      const v = checked(validatePlaces(await body(req)));
      for (const p of v) {
        const cur = notes().find(p.id);
        if (!cur) throw new HttpError(404, 'not_found');
        if (cur.kind !== 'note') throw new HttpError(400, 'not_a_note');
      }
      notes().setPlaces(v);
      sendJson(res, 200, { ok: true });
      return true;
    }
    // Post-it look (colour, fold, size, place): local display choices by uid, post-its only.
    m = /^\/api\/admin\/notes\/([A-Za-z0-9_.:-]{1,80})\/look$/.exec(path);
    if (m) {
      ctx.requireAdmin(req);
      if (method !== 'PUT') throw new HttpError(405, 'method_not_allowed');
      const v = checked(validateLook(await body(req)));
      const cur = notes().find(m[1]!);
      if (!cur) throw new HttpError(404, 'not_found');
      if (cur.kind !== 'note') throw new HttpError(400, 'not_a_note');
      notes().setLook(cur.id, v);
      sendJson(res, 200, notes().find(cur.id));
      return true;
    }
    m = /^\/api\/admin\/notes(?:\/([A-Za-z0-9_.:-]{1,80}))?$/.exec(path);
    if (m) {
      ctx.requireAdmin(req);
      const id = m[1] ?? null;
      if (id === null && method === 'GET') {
        sendJson(res, 200, notes().notes());
        return true;
      }
      if (id === null && method === 'POST') {
        const raw = await body(req);
        const due = takeDue(raw);
        const v = checked(validateNote(raw));
        if (due && v.kind !== 'note') throw new HttpError(400, 'invalid_due');
        sendJson(res, 201, await todoGuard(() => notes().add(v.kind, v.text, v.pinned, due ?? null)));
        return true;
      }
      const cur = id === null ? null : notes().find(id);
      if (id !== null && !cur) throw new HttpError(404, 'not_found');
      if (cur && method === 'PATCH') {
        const raw = await body(req);
        const due = takeDue(raw);
        const v = checked(validateNote(raw, cur));
        if (due !== undefined && v.kind !== 'note') throw new HttpError(400, 'invalid_due');
        sendJson(res, 200, await todoGuard(() => notes().update(cur, { ...v, due })));
        return true;
      }
      if (cur && method === 'DELETE') {
        await todoGuard(() => notes().remove(cur));
        sendJson(res, 200, { ok: true });
        return true;
      }
      throw new HttpError(405, 'method_not_allowed');
    }
    m = /^\/api\/admin\/(countdowns)(?:\/(\d+))?$/.exec(path);
    if (m) {
      ctx.requireAdmin(req);
      const kind = m[1] as 'countdowns';
      const id = m[2] ? Number(m[2]) : null;
      if (id === null && method === 'POST') {
        const b = await body(req);
        const out = guard(() => createCountdown(db, checked(validateCountdown(db, b))));
        changed('agenda');
        sendJson(res, 201, out);
        return true;
      }
      if (id !== null && method === 'PATCH') {
        const b = await body(req);
        const base = getCountdown(db, id);
        const out = base ? updateCountdown(db, id, checked(validateCountdown(db, b, base))) : null;
        if (!out) throw new HttpError(404, 'not_found');
        changed('agenda');
        sendJson(res, 200, out);
        return true;
      }
      if (id !== null && method === 'DELETE') {
        const ok = deleteCountdown(db, id);
        if (!ok) throw new HttpError(404, 'not_found');
        changed('agenda');
        sendJson(res, 200, { ok: true });
        return true;
      }
      if (id === null && method === 'GET') {
        sendJson(res, 200, { countdowns: listCountdowns(db) });
        return true;
      }
      throw new HttpError(405, 'method_not_allowed');
    }

    // ---- calendars: which HA calendars are shown, and for whom
    if (path === '/api/admin/calendars') {
      ctx.requireFullAdmin(req);
      if (method === 'GET') {
        const available = [...(ctx.ha?.states.values() ?? [])]
          .filter((s) => CALENDAR_RE.test(s.entity_id))
          .map((s) => ({ entity_id: s.entity_id, name: typeof s.attributes.friendly_name === 'string' ? s.attributes.friendly_name : s.entity_id }));
        sendJson(res, 200, { available, links: listCalendarLinks(db) });
        return true;
      }
      if (method === 'PUT') {
        const links = checked(validateLinks(db, (await body(req)).links));
        setCalendarLinks(db, links);
        changed('agenda');
        sendJson(res, 200, { links: listCalendarLinks(db) });
        return true;
      }
      throw new HttpError(405, 'method_not_allowed');
    }

    // ---- calendar events (Local Calendar in HA)
    // The browser chooses WHO an event is for; the server chooses the calendar (only linked ones).
    if (path === '/api/admin/events' && method === 'POST') {
      ctx.requireAdmin(req);
      const b = await body(req);
      const member = memberOf(b);
      const ev = checked(validateEvent(b, tz()));
      const to = target(member, b);
      haReady();
      await haWrite(() => ctx.calendar!.create(to.entity_id, { ...ev, description: to.description }));
      changed('agenda');
      sendJson(res, 201, { ok: true });
      return true;
    }
    if (path === '/api/admin/events' && method === 'PATCH') {
      ctx.requireAdmin(req);
      const b = await body(req);
      const cal = linkedCalendar(b);
      const { uid, rid } = uidOf(b);
      const member = memberOf(b);
      const ev = checked(validateEvent(b, tz()));
      const to = target(member, b);
      const f = features(cal);
      // SECURITY: never ask HA for something the calendar does not support (read-only calendars stay read-only).
      if (!(f & CAL_DELETE) && !(to.entity_id === cal && f & CAL_UPDATE)) throw new HttpError(409, 'read_only_calendar');
      if (to.entity_id === cal && f & CAL_UPDATE) await haWrite(() => ctx.calendar!.update(cal, uid, rid, { ...ev, description: to.description }));
      else {
        // Another calendar, or one that cannot update (e.g. supported_features 3): create the new version, then
        // remove the old one. One occurrence of a series cannot be re-created on its own.
        if (rid) throw new HttpError(409, 'cannot_move_recurring');
        await haWrite(() => ctx.calendar!.create(to.entity_id, { ...ev, description: to.description }));
        await haWrite(() => ctx.calendar!.remove(cal, uid, null));
      }
      changed('agenda');
      sendJson(res, 200, { ok: true });
      return true;
    }
    if (path === '/api/admin/events/delete' && method === 'POST') {
      ctx.requireAdmin(req);
      const b = await body(req);
      const cal = linkedCalendar(b);
      const { uid, rid } = uidOf(b);
      if (!(features(cal) & CAL_DELETE)) throw new HttpError(409, 'read_only_calendar');
      await haWrite(() => ctx.calendar!.remove(cal, uid, rid));
      changed('agenda');
      sendJson(res, 200, { ok: true });
      return true;
    }
    return false;
  };
  // reload: after a restore (calendar links and countdowns replaced).
  return Object.assign(route, { stop: () => todo?.stop(), reload: () => service.invalidate() });
}
