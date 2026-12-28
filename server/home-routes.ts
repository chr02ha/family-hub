// HTTP routes of the home features. SECURITY: every wall action checks that the entity is
// bound (a parent put it in a widget), goes through the global control limiter and calls one fixed service with data
// built here (never a service or free data from the browser). Admin listings are read-only and admin only.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { HaClient } from './ha/client.ts';
import type { HaMeta } from './ha/meta.ts';
import type { HomeService } from './home.ts';
import { HttpError, readJson, sendJson, windowLimiter } from './http-util.ts';
import type { Logger } from './logger.ts';
import { readSettings } from './settings.ts';
import type { Db } from './db.ts';

export interface HomeRoutesContext {
  db: Db;
  ha: HaClient | null;
  meta: HaMeta | null;
  home: HomeService;
  log: Logger;
  requireAdmin: (req: IncomingMessage) => void;
  isBound: (id: string) => boolean;
  visible: () => Set<string>;
  controlAllowed: () => boolean;
}

const ENT = (domain: string) => new RegExp(`^${domain}\\.[a-z0-9_]+$`);
const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const nameOf = (ha: HaClient | null, id: string): string => {
  const n = ha?.states.get(id)?.attributes.friendly_name;
  return typeof n === 'string' ? n.slice(0, 80) : id;
};

export function createHomeRoutes(ctx: HomeRoutesContext) {
  const { ha, log } = ctx;
  const announceLimit = windowLimiter(6, 60_000);

  async function body(req: IncomingMessage, keys: string[]): Promise<Record<string, unknown>> {
    const b = (await readJson(req)) as Record<string, unknown>;
    if (typeof b !== 'object' || b === null || Array.isArray(b) || Object.keys(b).some((k) => !keys.includes(k))) throw new HttpError(400, 'invalid_body');
    return b;
  }
  function bound(id: unknown, domain: string): string {
    if (typeof id !== 'string' || !ENT(domain).test(id)) throw new HttpError(400, 'invalid_entity');
    if (!ctx.isBound(id)) throw new HttpError(403, 'not_bound');
    return id;
  }
  function ready(): HaClient {
    if (!ha?.connected) throw new HttpError(503, 'ha_unavailable');
    if (!ctx.controlAllowed()) throw new HttpError(429, 'rate_limited');
    return ha;
  }
  async function call(f: () => Promise<unknown>, what: string, entity: string): Promise<void> {
    try {
      await f();
    } catch (e) {
      log.warn(`${what} failed`, { entity, error: errorMessage(e) });
      throw new HttpError(502, 'ha_error');
    }
    log.info(what, { entity });
  }

  return async function route(req: IncomingMessage, res: ServerResponse, method: string, path: string): Promise<boolean> {
    // Garden valves: open for 1-60 minutes (closed again by the backend), or close (minutes 0).
    if (method === 'POST' && path === '/api/valve') {
      const b = await body(req, ['entity_id', 'minutes']);
      const id = bound(b.entity_id, 'valve');
      if (!Number.isInteger(b.minutes) || (b.minutes as number) < 0 || (b.minutes as number) > 60) throw new HttpError(400, 'invalid_minutes');
      ready();
      // Closing is a fail-safe action; opening requires a parent/Admin session (PIN) or HA Ingress.
      if ((b.minutes as number) > 0) ctx.requireAdmin(req);
      await call(() => ((b.minutes as number) === 0 ? ctx.home.closeValve(id) : ctx.home.openValve(id, b.minutes as number)), 'valve', id);
      sendJson(res, 200, { ok: true });
      return true;
    }
    // Speakers play together (Sonos / Music Assistant groups): members must be bound players too; [] = leave the group.
    if (method === 'POST' && path === '/api/media/join') {
      const b = await body(req, ['entity_id', 'members']);
      const id = bound(b.entity_id, 'media_player');
      if (!Array.isArray(b.members) || b.members.length > 8) throw new HttpError(400, 'invalid_members');
      const members = (b.members as unknown[]).map((m) => bound(m, 'media_player')).filter((m) => m !== id);
      const h = ready();
      await call(() => (members.length ? h.callService('media_player', 'join', { group_members: members }, id) : h.callService('media_player', 'unjoin', {}, id)), 'media join', id);
      sendJson(res, 200, { ok: true });
      return true;
    }
    // Announcement (e.g. "Dinner's ready!"): text typed at the wall, read by the TTS engine a parent chose, on bound speakers.
    if (method === 'POST' && path === '/api/media/announce') {
      const b = await body(req, ['entity_ids', 'message']);
      if (!Array.isArray(b.entity_ids) || b.entity_ids.length < 1 || b.entity_ids.length > 6) throw new HttpError(400, 'invalid_entities');
      const ids = (b.entity_ids as unknown[]).map((x) => bound(x, 'media_player'));
      const msg = typeof b.message === 'string' ? b.message.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '';
      if (msg.length < 1 || msg.length > 150) throw new HttpError(400, 'invalid_message');
      const tts = readSettings(ctx.db).announce_tts;
      if (!tts) throw new HttpError(409, 'no_tts');
      if (!announceLimit()) throw new HttpError(429, 'rate_limited');
      const h = ready();
      // COMPLIANCE: the text goes to the TTS engine the parent chose (it may be a cloud service); it is not stored or logged.
      await call(() => h.callService('tts', 'speak', { media_player_entity_id: ids, message: msg, cache: false }, tts), 'announce', tts);
      sendJson(res, 200, { ok: true });
      return true;
    }
    // Robot vacuum: clean chosen rooms of its map (Dreame). Room ids must be on the map.
    if (method === 'POST' && path === '/api/vacuum/rooms') {
      const b = await body(req, ['entity_id', 'rooms']);
      const id = bound(b.entity_id, 'vacuum');
      if (!Array.isArray(b.rooms) || b.rooms.length < 1 || b.rooms.length > 20 || !b.rooms.every((r) => Number.isInteger(r) && r >= 0 && r < 1e6)) throw new HttpError(400, 'invalid_rooms');
      if (ctx.meta?.meta(id)?.platform !== 'dreame_vacuum') throw new HttpError(400, 'rooms_unsupported');
      const mapId = ctx.meta.sameDevice(id).find((x) => x.startsWith('camera.') && ha?.states.get(x)?.attributes.rooms);
      const known = new Set<number>();
      const walk = (v: unknown): void => {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object') {
          const o = v as Record<string, unknown>;
          if (typeof o.room_id === 'number') known.add(o.room_id);
          else Object.values(o).forEach(walk);
        }
      };
      walk(mapId ? ha?.states.get(mapId)?.attributes.rooms : null);
      if (!(b.rooms as number[]).every((r) => known.has(r))) throw new HttpError(400, 'unknown_room');
      const h = ready();
      await call(() => h.callService('dreame_vacuum', 'vacuum_clean_segment', { segments: b.rooms }, id), 'vacuum rooms', id);
      sendJson(res, 200, { ok: true });
      return true;
    }

    if (!path.startsWith('/api/admin/home/')) return false;
    ctx.requireAdmin(req);
    if (method !== 'GET') return false;
    const states = [...(ha?.states.values() ?? [])];
    const list = (domain: string, extra?: (s: (typeof states)[number]) => Record<string, unknown>) =>
      states.filter((s) => s.entity_id.startsWith(`${domain}.`) && !ctx.meta?.meta(s.entity_id)?.hidden)
        .map((s) => ({ entity_id: s.entity_id, name: nameOf(ha, s.entity_id), ...(extra?.(s) ?? {}) }))
        .sort((a, b) => a.name.localeCompare(b.name));
    if (path === '/api/admin/home/unavailable') {
      // Items on the wall that do not answer, longest first (the "what stopped answering" list).
      const out = [...ctx.visible()].flatMap((id) => {
        const s = ha?.states.get(id);
        return s && (s.state === 'unavailable' || s.state === 'unknown') ? [{ entity_id: id, name: nameOf(ha, id), since: s.last_changed ?? null }] : [];
      }).sort((a, b) => String(a.since).localeCompare(String(b.since)));
      sendJson(res, 200, { entities: out });
    } else if (path === '/api/admin/home/sources') {
      // Everything the home settings can point at, in one read: event buttons, TTS engines, phones.
      let phones: string[] = [];
      try {
        phones = ha?.connected ? await ha.notifyServices() : [];
      } catch {
        phones = [];
      }
      sendJson(res, 200, {
        events: list('event', (s) => ({ types: Array.isArray(s.attributes.event_types) ? (s.attributes.event_types as unknown[]).filter((x) => typeof x === 'string').slice(0, 20) : [] })),
        tts: list('tts'),
        phones,
      });
    } else if (path.startsWith('/api/admin/home/companions/')) {
      // A camera's companions on the same HA device: switches (privacy), night-vision selects; plus any binary sensor
      // (motion / person / doorbell) that may bring it over the screen.
      const cam = path.slice('/api/admin/home/companions/'.length);
      if (!ENT('camera').test(cam)) throw new HttpError(400, 'invalid_entity');
      const same = new Set(ctx.meta?.sameDevice(cam) ?? []);
      sendJson(res, 200, {
        switches: list('switch').filter((e) => same.has(e.entity_id)),
        selects: list('select').filter((e) => same.has(e.entity_id) && (ha?.states.get(e.entity_id)?.attributes.device_class === 'night_vision' || e.entity_id.includes('night_vision'))),
        triggers: list('binary_sensor').filter((e) => !ctx.meta?.meta(e.entity_id)?.category),
      });
    } else return false;
    return true;
  };
}

/** SECURITY: a camera companion link must point at an entity of the same device (privacy, night) or a binary sensor. */
export function validLinks(meta: HaMeta | null, ha: HaClient | null, camera: string, v: unknown): { privacy?: string; night?: string; trigger?: string } | null | undefined {
  if (v === null) return null;
  if (typeof v !== 'object' || Array.isArray(v) || v === null) return undefined;
  const o = v as Record<string, unknown>;
  if (Object.keys(o).some((k) => !['privacy', 'night', 'trigger'].includes(k))) return undefined;
  const same = new Set(meta?.sameDevice(camera) ?? []);
  const out: { privacy?: string; night?: string; trigger?: string } = {};
  if (o.privacy != null) {
    if (typeof o.privacy !== 'string' || !ENT('switch').test(o.privacy) || !same.has(o.privacy)) return undefined;
    out.privacy = o.privacy;
  }
  if (o.night != null) {
    if (typeof o.night !== 'string' || !ENT('select').test(o.night) || !same.has(o.night) || (ha?.states.get(o.night)?.attributes.device_class !== 'night_vision' && !o.night.includes('night_vision'))) return undefined;
    out.night = o.night;
  }
  if (o.trigger != null) {
    if (typeof o.trigger !== 'string' || !ENT('binary_sensor').test(o.trigger) || !ha?.states.has(o.trigger)) return undefined;
    out.trigger = o.trigger;
  }
  return Object.keys(out).length ? out : null;
}
