// HTTP routes for insights (sensor tiles with mini charts, alert rules, active alerts).
// SECURITY: the kiosk may read tiles and active alerts and tap "OK" on an alert (rate limited).
// Choosing tiles and writing alert rules needs an admin (PIN session or Ingress). Statistics are only
// requested for sensors the family added as tiles, so a browser cannot make us read arbitrary history.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Db } from './db.ts';
import type { HaClient } from './ha/client.ts';
import type { Logger } from './logger.ts';
import { HttpError, readJson, sendJson, windowLimiter } from './http-util.ts';
import {
  AlertEngine, PERIODS, SeriesService, StatsService, isPeriod, type Series, createRule, deleteRule, listRules, listTiles, matches, tileValue, updateRule, validateRule, type TileView,
} from './insights.ts';

export interface InsightsContext {
  db: Db;
  ha: HaClient | null;
  log: Logger;
  now: () => Date;
  requireAdmin: (req: IncomingMessage) => void;
  /** Settings changed from Home Assistant only. */
  requireFullAdmin: (req: IncomingMessage) => void;
  broadcast: (event: string, data: unknown) => void;
  /** SECURITY: what the wall may see (device widgets, plans, rooms, energy / car): the only entities with a history. */
  isVisible?: (entityId: string) => boolean;
  /** HA's own word for a state (ha/meta.ts), null = none. */
  stateText?: (entityId: string, state: string, deviceClass: string | null) => string | null;
  /** SECURITY: same "offered" rule as the device picker (exists, not hidden/disabled/diagnostic). */
  offered?: (entityId: string) => Promise<boolean>;
}

export function createInsightsRoutes(ctx: InsightsContext) {
  const { db, log } = ctx;
  const stats = new StatsService(ctx.ha, ctx.now);
  const alerts = new AlertEngine(db, ctx.ha, ctx.now, (list) => ctx.broadcast('alerts', { alerts: list }));
  alerts.start();
  const tapAllowed = windowLimiter(30, 10_000);
  let tileIds = new Set(listTiles(db).map((t) => t.entity_id));
  const lastSent = new Map<string, number | null>();

  // Live values: push only tiles, and only when the number actually changed (sensors can be chatty).
  ctx.ha?.on('state', (id: string, s: any) => {
    if (!tileIds.has(id)) return;
    const t = listTiles(db).find((x) => x.entity_id === id);
    if (!t) return;
    const v = tileValue(t, s ?? undefined);
    if (lastSent.get(id) === v.value) return;
    lastSent.set(id, v.value);
    ctx.broadcast('stat', v);
  });

  const tilesChanged = (): void => {
    tileIds = new Set(listTiles(db).map((t) => t.entity_id));
    stats.invalidate();
    ctx.broadcast('stats', {});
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
      if (e instanceof Error && e.message === 'duplicate') throw new HttpError(409, 'duplicate');
      throw e;
    }
  }

  async function tiles(): Promise<TileView[]> {
    const list = listTiles(db);
    const pts = await stats.points(list.map((t) => t.entity_id));
    const rules = listRules(db).filter((r) => r.active && (r.condition === 'above' || r.condition === 'below'));
    return list.map((t) => ({
      ...tileValue(t, ctx.ha?.states.get(t.entity_id)),
      points: pts[t.entity_id] ?? [],
      period: t.period ?? null,
      lines: [...new Set(rules.filter((r) => r.entity_id === t.entity_id).map((r) => Number(r.value)).filter(Number.isFinite))].slice(0, 3),
    }));
  }
  const series = new SeriesService(ctx.ha, ctx.now);
  const seriesAllowed = windowLimiter(120, 60_000);

  const route = async function route(req: IncomingMessage, res: ServerResponse, method: string, path: string, url: URL): Promise<boolean> {
    if (method === 'GET' && path === '/api/stats') {
      sendJson(res, 200, { tiles: await tiles() });
      return true;
    }
    // One chart for another period. SECURITY: public like /api/stats, but only for a chart binding (by its
    // id; never an entity id from the browser), fixed periods, read-only recorder commands, rate limited.
    if (method === 'GET' && path === '/api/stats/series') {
      const id = url.searchParams.get('id') ?? '';
      const period = url.searchParams.get('period');
      if (!/^\d{1,9}$/.test(id)) throw new HttpError(400, 'invalid_id');
      if (!isPeriod(period)) throw new HttpError(400, 'invalid_period');
      const tile = listTiles(db).find((t) => t.id === Number(id));
      if (!tile) throw new HttpError(404, 'not_found');
      if (!seriesAllowed()) throw new HttpError(429, 'rate_limited');
      let s: Series | null = null;
      try {
        s = await series.series(tile.entity_id, period);
      } catch (e) {
        log.warn('series failed', { error: (e as Error).message });
      }
      if (!s) throw new HttpError(503, 'ha_unavailable');
      sendJson(res, 200, s);
      return true;
    }
    // Long press = HA's "more info": the history of one entity. SECURITY: public like the charts, but
    // only for an entity the wall already shows (`isVisible`; cameras excluded: their picture is not a state), fixed
    // periods, read-only recorder / history commands, the same rate limit as the charts. A number comes back as a series;
    // anything else as its last state changes (state word only, no attributes; capped).
    if (method === 'GET' && path === '/api/history') {
      const id = url.searchParams.get('entity_id') ?? '';
      const period = url.searchParams.get('period');
      if (!/^[a-z_]{1,40}\.[a-z0-9_]{1,200}$/.test(id)) throw new HttpError(400, 'invalid_entity');
      if (!isPeriod(period)) throw new HttpError(400, 'invalid_period');
      if (!ctx.isVisible?.(id) || id.startsWith('camera.')) throw new HttpError(403, 'not_visible');
      const st = ctx.ha?.states.get(id);
      const domain = id.split('.')[0]!;
      const numeric = !!st && ['sensor', 'number', 'input_number'].includes(domain) && st.state.trim() !== '' && Number.isFinite(Number(st.state));
      if (!numeric && (period === '30d' || period === '15m' || period === '30m')) throw new HttpError(400, 'invalid_period');
      if (!seriesAllowed()) throw new HttpError(429, 'rate_limited');
      try {
        if (numeric) {
          let s = await series.series(id, period);
          // No statistics (a sensor without a state_class): the raw history, for the periods HA keeps it.
          if (s && s.points.every((v) => v === null) && !['7d', '30d'].includes(period)) s = await series.series(id, period, true);
          if (!s) throw new HttpError(503, 'ha_unavailable');
          sendJson(res, 200, { type: 'series', unit: typeof st!.attributes.unit_of_measurement === 'string' ? st!.attributes.unit_of_measurement : null, ...s });
          return true;
        }
        if (!ctx.ha?.connected) throw new HttpError(503, 'ha_unavailable');
        const end = ctx.now().getTime();
        const rows = await ctx.ha.history(id, new Date(end - PERIODS[period].ms).toISOString(), new Date(end).toISOString());
        const dc = typeof st?.attributes.device_class === 'string' ? st.attributes.device_class : null;
        const changes: Array<{ at: number; state: string; text: string | null }> = [];
        for (const r of rows) {
          const state = String(r.s ?? '').slice(0, 60);
          if (changes.at(-1)?.state === state) continue;
          changes.push({ at: r.t, state, text: ctx.stateText?.(id, state, dc)?.slice(0, 60) ?? null });
        }
        sendJson(res, 200, { type: 'states', period, changes: changes.slice(-100) });
        return true;
      } catch (e) {
        if (e instanceof HttpError) throw e;
        log.warn('history failed', { error: (e as Error).message });
        throw new HttpError(503, 'ha_unavailable');
      }
    }
    if (method === 'GET' && path === '/api/alerts') {
      sendJson(res, 200, { alerts: alerts.active() });
      return true;
    }
    if (method === 'GET' && path === '/api/alerts/history') {
      sendJson(res, 200, { alerts: alerts.history() });
      return true;
    }
    let m = /^\/api\/alerts\/(-?\d+)\/dismiss$/.exec(path);
    if (m && method === 'POST') {
      if (!tapAllowed()) throw new HttpError(429, 'rate_limited');
      if (!alerts.dismiss(Number(m[1]))) throw new HttpError(404, 'not_found');
      sendJson(res, 200, { ok: true });
      return true;
    }

    if (!path.startsWith('/api/admin/')) return false;

    // Sensor charts are chosen in the device widgets (http.ts bindings, display = 'chart').

    // "Test rule": a rule being edited (not stored) against the entity's current state. Read-only.
    if (method === 'POST' && path === '/api/admin/alert-rules/test') {
      ctx.requireFullAdmin(req);
      const v = checked(validateRule(await body(req)));
      const st = ctx.ha?.states.get(v.entity_id);
      const value = !st ? null : v.condition === 'attribute' && v.attribute ? st.attributes[v.attribute] : st.state;
      sendJson(res, 200, {
        found: !!st,
        // A plain value only (string / number / boolean), capped: never a raw attribute object.
        value: value === null || value === undefined || typeof value === 'object' ? null : String(value).slice(0, 80),
        unit: st && typeof st.attributes.unit_of_measurement === 'string' ? st.attributes.unit_of_measurement.slice(0, 12) : null,
        matches: matches({ ...v, id: 0 }, st),
      });
      return true;
    }

    m = /^\/api\/admin\/alert-rules(?:\/(\d+))?$/.exec(path);
    if (m) {
      ctx.requireFullAdmin(req);
      const id = m[1] ? Number(m[1]) : null;
      if (id === null && method === 'GET') {
        sendJson(res, 200, { rules: listRules(db) });
        return true;
      }
      if (id === null && method === 'POST') {
        const v = checked(validateRule(await body(req)));
        const r = guard(() => createRule(db, v));
        alerts.reload(r.id);
        sendJson(res, 201, r);
        return true;
      }
      if (id !== null && method === 'PATCH') {
        const base = listRules(db).find((x) => x.id === id);
        if (!base) throw new HttpError(404, 'not_found');
        const r = updateRule(db, id, checked(validateRule(await body(req), base)));
        alerts.reload(id);
        sendJson(res, 200, r);
        return true;
      }
      if (id !== null && method === 'DELETE') {
        if (!deleteRule(db, id)) throw new HttpError(404, 'not_found');
        alerts.reload(id);
        sendJson(res, 200, { ok: true });
        return true;
      }
      throw new HttpError(405, 'method_not_allowed');
    }
    return false;
  };

  /** After a restore: tiles and rules were replaced. */
  const reload = (): void => {
    lastSent.clear();
    tilesChanged();
    alerts.reload();
  };
  return { route, stop: () => alerts.stop(), reload, chartsChanged: tilesChanged, alerts };
}
