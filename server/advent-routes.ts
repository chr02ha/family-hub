// HTTP routes of the advent calendar (advent.ts).
// SECURITY: the wall (no login) may read the calendar and open a door whose day has come, for one of the calendars
// (rate limited, idempotent); texts / icons of doors still closed by date reach admins only. Editing a door and the
// settings need an admin. The scene / script runs through the allowlist with no data.
// COMPLIANCE: door texts are family-typed free text; responses go to the family's own screens only; nothing is sent to HA
// except the chosen scene / script call (no text, no member).
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Db } from './db.ts';
import type { HaClient } from './ha/client.ts';
import { checkServiceCall } from './ha/allowlist.ts';
import { HttpError, readJson, sendJson, windowLimiter } from './http-util.ts';
import type { Logger } from './logger.ts';
import { errorMessage } from './logger.ts';
import { SHARED, cleanText, doors, isIcon, openDoor, openedOf, periodOf, saveDoor, type AdventSettings } from './advent.ts';
import { listMembers, localDay } from './family.ts';
import { readSettings } from './settings.ts';

export interface AdventContext {
  db: Db;
  ha: HaClient | null;
  log: Logger;
  now: () => Date;
  isAdmin: (req: IncomingMessage) => boolean;
  requireAdmin: (req: IncomingMessage) => void;
  broadcast: (event: string, data: unknown) => void;
}

/** The calendars: one per chosen member (family module on and members exist), else one shared calendar (0). */
export function calendarsOf(db: Db, s: { modules: { family: boolean }; advent: AdventSettings }): number[] {
  if (!s.modules.family) return [SHARED];
  const ids = listMembers(db).map((m) => m.id);
  const chosen = s.advent.members === null ? ids : s.advent.members.filter((id) => ids.includes(id));
  return chosen.length ? chosen : [SHARED];
}

export function createAdventRoutes(ctx: AdventContext) {
  const { db, ha, log } = ctx;
  const tapAllowed = windowLimiter(30, 10_000);

  function state() {
    const s = readSettings(db);
    if (!s.modules.advent) throw new HttpError(403, 'module_off');
    return { s, p: periodOf(s.advent, localDay(ctx.now(), s.time_zone)) };
  }

  async function body(req: IncomingMessage, keys: string[]): Promise<Record<string, unknown>> {
    const b = (await readJson(req)) as Record<string, unknown>;
    if (typeof b !== 'object' || b === null || Array.isArray(b) || Object.keys(b).some((k) => !keys.includes(k))) throw new HttpError(400, 'invalid_body');
    return b;
  }

  return async function route(req: IncomingMessage, res: ServerResponse, method: string, path: string): Promise<boolean> {
    if (method === 'GET' && path === '/api/advent') {
      const { s, p } = state();
      const all = doors(db);
      const admin = ctx.isAdmin(req);
      const opened = openedOf(db, p.year);
      const cals = calendarsOf(db, s);
      const list = [];
      for (let d = p.from; d <= p.to; d++) {
        const reached = d <= p.upTo;
        const door = all.get(d);
        // SECURITY: a door whose day has not come shows nothing of its content (admins see it to edit it).
        const show = reached || admin;
        list.push({ day: d, reached, text: show ? (door?.text ?? null) : null, icon: show ? (door?.icon ?? null) : null });
      }
      sendJson(res, 200, {
        year: p.year, month: p.month, from: p.from, to: p.to, today: p.today, up_to: p.upTo, in_season: p.inSeason,
        calendars: cals, doors: list,
        opened: Object.fromEntries(cals.map((c) => [String(c), opened.get(c) ?? []])),
      });
      return true;
    }

    if (method === 'POST' && path === '/api/advent/open') {
      const { s, p } = state();
      const b = await body(req, ['day', 'member_id']);
      const day = b.day;
      const member = b.member_id;
      if (!Number.isInteger(day) || (day as number) < p.from || (day as number) > p.to) throw new HttpError(400, 'invalid_day');
      if (!Number.isInteger(member) || !calendarsOf(db, s).includes(member as number)) throw new HttpError(400, 'invalid_member');
      if ((day as number) > p.upTo) throw new HttpError(409, 'not_yet');
      if (!tapAllowed()) throw new HttpError(429, 'rate_limited');
      const fresh = openDoor(db, p.year, day as number, member as number, ctx.now());
      if (fresh) {
        ctx.broadcast('advent', { day, member_id: member });
        const scene = s.advent.scene;
        if (scene && ha?.connected) {
          const c = checkServiceCall({ service: `${scene.split('.')[0]}.turn_on`, entity_id: scene });
          if (c.ok) {
            ha.callService(c.domain, c.service, c.data, c.entityId).catch((e) => log.warn('advent scene failed', { entity: scene, error: errorMessage(e) }));
          }
        }
        log.info('advent door opened', { day, member_id: member });
      }
      sendJson(res, 200, { ok: true, opened: fresh });
      return true;
    }

    const m = /^\/api\/admin\/advent\/doors\/(\d{1,2})$/.exec(path);
    if (m && method === 'PUT') {
      ctx.requireAdmin(req);
      const day = Number(m[1]);
      if (day < 1 || day > 31) throw new HttpError(400, 'invalid_day');
      const b = await body(req, ['text', 'icon']);
      const text = cleanText(b.text ?? null);
      if (text === undefined) throw new HttpError(400, 'invalid_text');
      const icon = b.icon ?? null;
      if (icon !== null && !isIcon(icon)) throw new HttpError(400, 'invalid_icon');
      saveDoor(db, day, text, icon as string | null);
      ctx.broadcast('advent', {});
      sendJson(res, 200, { day, text, icon });
      return true;
    }

    return false;
  };
}
