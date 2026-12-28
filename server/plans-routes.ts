// HTTP routes for floor plans (Home page).
// SECURITY: importing (reads HA dashboards and fetches an image from HA) and editing need an admin (PIN
// session or Ingress). The wall may read plans and their images. The image fetch goes only to HA's own
// /local/ folder on the configured HA base URL (never a URL from the dashboard), without redirects, capped
// in size and checked by magic bytes; files are stored under random names and served with nosniff.
// COMPLIANCE: plan images show the home's layout; stored in DATA_DIR/plans (HA backups), deleted with the plan.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Db } from './db.ts';
import type { HaClient } from './ha/client.ts';
import type { Logger } from './logger.ts';
import { HttpError, SECURITY_HEADERS, readJson, sendJson } from './http-util.ts';
import { cleanLabel } from './bindings.ts';
import {
  LOCAL_IMAGE_RE, MAX_IMAGE_BYTES, addItem, createPlan, deleteItem, deletePlan, findPictureCards, getItem, getPlan,
  listPlans, mapPictureCard, renamePlan, reorderPlans, sniffImage, updateItem, validateItem, type Plan,
  addRoom, deleteRoom, getRoom, updateRoom, validateRoom, type RoomInput,
} from './plans.ts';

export interface PlansContext {
  db: Db;
  ha: HaClient | null;
  log: Logger;
  dataDir: string;
  /** HA REST base (`http://supervisor/core` in the add-on) and its token, for /local/ images only. */
  restUrl: string;
  token: string;
  requireAdmin: (req: IncomingMessage) => void;
  /** Settings changed from Home Assistant only. */
  requireFullAdmin: (req: IncomingMessage) => void;
  /** True when the device picker offers the entity (exists, not hidden/disabled/a device setting). */
  offered: (entityId: string) => Promise<boolean>;
  /** Plans or items changed: refresh the visible/controllable sets and tell the browsers. */
  changed: () => void;
}

/** Stored plan image names (random, see import). Also checked by the restore (backup.ts). */
export const FILE_RE = /^[a-f0-9]{24}\.(png|jpg|webp)$/;
export const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const DASH_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** What the wall gets for a plan: the image as a relative URL (Ingress), never a file name. */
export const publicPlan = (p: Plan) => ({ id: p.id, name: p.name, image: `./api/plans/${p.id}/image`, items: p.items, rooms: p.rooms });

export function createPlansRoutes(ctx: PlansContext) {
  const { db } = ctx;
  const dir = join(ctx.dataDir, 'plans');

  async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
    const b = await readJson(req);
    if (typeof b !== 'object' || b === null || Array.isArray(b)) throw new HttpError(400, 'invalid_body');
    return b as Record<string, unknown>;
  }
  function ha(): HaClient {
    if (!ctx.ha?.connected) throw new HttpError(503, 'ha_unavailable');
    return ctx.ha;
  }
  const name = (v: unknown): string => {
    const n = cleanLabel(v);
    if (typeof n !== 'string') throw new HttpError(400, 'invalid_name');
    return n;
  };

  /** Dashboards (default + listed ones) with their picture-elements cards. Unreadable ones are skipped. */
  async function sources(): Promise<Array<{ url_path: string | null; title: string; cards: Array<Record<string, unknown>> }>> {
    const client = ha();
    let list: unknown;
    try {
      list = await client.lovelace('lovelace/dashboards/list');
    } catch (e) {
      ctx.log.warn('lovelace list failed', { error: (e as Error).message });
      throw new HttpError(502, 'ha_error');
    }
    const dashboards: Array<{ url_path: string | null; title: string }> = [{ url_path: null, title: 'Overview' }];
    for (const d of Array.isArray(list) ? list.slice(0, 50) : []) {
      const o = d as Record<string, unknown>;
      if (typeof o.url_path === 'string' && DASH_RE.test(o.url_path)) {
        dashboards.push({ url_path: o.url_path, title: typeof o.title === 'string' ? o.title.slice(0, 60) : o.url_path });
      }
    }
    const out = [];
    for (const d of dashboards) {
      let cfg: unknown;
      try {
        cfg = await client.lovelace('lovelace/config', d.url_path);
      } catch {
        continue; // auto-generated or YAML dashboards without a stored config
      }
      const cards = findPictureCards(cfg);
      if (cards.length) out.push({ ...d, cards });
    }
    return out;
  }

  async function fetchImage(path: string): Promise<{ bytes: Uint8Array; mime: string }> {
    if (!LOCAL_IMAGE_RE.test(path) || path.split('/').some((s) => s === '..' || s === '.')) throw new HttpError(400, 'image_not_local');
    if (!ctx.restUrl) throw new HttpError(503, 'ha_unavailable');
    let r: Response;
    try {
      r = await fetch(`${ctx.restUrl}${path}`, {
        headers: { authorization: `Bearer ${ctx.token}` },
        redirect: 'error',
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      ctx.log.warn('plan image fetch failed', { error: (e as Error).message });
      throw new HttpError(502, 'ha_error');
    }
    if (r.status === 404) throw new HttpError(404, 'image_not_found');
    if (!r.ok || !r.body) throw new HttpError(502, 'ha_error');
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) {
      size += c.length;
      if (size > MAX_IMAGE_BYTES) throw new HttpError(413, 'image_too_large');
      chunks.push(c);
    }
    const bytes = Buffer.concat(chunks);
    const mime = sniffImage(bytes);
    if (!mime) throw new HttpError(415, 'unsupported_image');
    return { bytes, mime };
  }

  async function checkOffered(entityId: string): Promise<void> {
    ha();
    if (!(await ctx.offered(entityId))) throw new HttpError(400, 'not_offered');
  }

  return async function route(req: IncomingMessage, res: ServerResponse, method: string, path: string): Promise<boolean> {
    let m = /^\/api\/plans\/(\d+)\/image$/.exec(path);
    if (m && method === 'GET') {
      const row = db.prepare('SELECT image, mime FROM floorplans WHERE id = ?').get(Number(m[1])) as { image: string; mime: string } | undefined;
      if (!row || !FILE_RE.test(row.image)) throw new HttpError(404, 'not_found');
      let data: Buffer;
      try {
        data = readFileSync(join(dir, row.image));
      } catch {
        throw new HttpError(404, 'not_found');
      }
      res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': row.mime, 'cache-control': 'private, max-age=86400', 'content-length': data.length });
      res.end(data);
      return true;
    }

    if (!path.startsWith('/api/admin/plans')) return false;
    ctx.requireAdmin(req);
    // SECURITY: importing, renaming, ordering and deleting plans is for Home Assistant only; rooms and items are
    // edited on the screen.
    if (path === '/api/admin/plans/sources' || path === '/api/admin/plans/import' || path === '/api/admin/plans-order' || /^\/api\/admin\/plans\/\d+$/.test(path)) ctx.requireFullAdmin(req);

    if (path === '/api/admin/plans/sources' && method === 'GET') {
      const list = await sources();
      // Only what the import screen needs: image path and element count per card.
      sendJson(res, 200, {
        dashboards: list.map((d) => ({
          url_path: d.url_path,
          title: d.title,
          cards: d.cards.map((c) => ({ image: typeof c.image === 'string' ? c.image.slice(0, 200) : null, elements: Array.isArray(c.elements) ? c.elements.length : 0 })),
        })),
      });
      return true;
    }

    if (path === '/api/admin/plans/import' && method === 'POST') {
      const b = await body(req);
      const planName = name(b.name);
      const dash = b.dashboard ?? null;
      if (dash !== null && (typeof dash !== 'string' || !DASH_RE.test(dash))) throw new HttpError(400, 'invalid_dashboard');
      if (!Number.isInteger(b.card) || (b.card as number) < 0) throw new HttpError(400, 'invalid_card');
      const list = await sources();
      const d = list.find((x) => x.url_path === dash);
      if (!d) throw new HttpError(404, 'dashboard_not_found');
      const card = d.cards[b.card as number];
      if (!card) throw new HttpError(404, 'card_not_found');
      const mapped = mapPictureCard(card);
      if (!mapped.image) throw new HttpError(400, 'image_not_local');
      const img = await fetchImage(mapped.image);
      // Entities must exist and be offered by the picker, exactly as if added by hand.
      const items = [];
      let skipped = mapped.skipped;
      for (const it of mapped.items) {
        if (await ctx.offered(it.entity_id)) items.push(it);
        else skipped++;
      }
      if (listPlans(db).length >= 6) throw new HttpError(409, 'too_many');
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const file = `${randomBytes(12).toString('hex')}.${EXT[img.mime]}`;
      writeFileSync(join(dir, file), img.bytes, { mode: 0o600 });
      let plan: Plan;
      try {
        plan = createPlan(db, planName, file, img.mime, items);
      } catch (e) {
        rmSync(join(dir, file), { force: true });
        if ((e as Error).message === 'too_many') throw new HttpError(409, 'too_many');
        throw e;
      }
      ctx.changed();
      sendJson(res, 201, { ...publicPlan(plan), skipped, clamped: mapped.clamped, dropped: mapped.dropped });
      return true;
    }

    if (path === '/api/admin/plans-order' && method === 'PUT') {
      const ids = (await body(req)).ids;
      if (!Array.isArray(ids) || !ids.every((i) => Number.isInteger(i)) || !reorderPlans(db, ids as number[])) throw new HttpError(400, 'invalid_order');
      ctx.changed();
      sendJson(res, 200, { ok: true });
      return true;
    }

    m = /^\/api\/admin\/plans\/(\d+)$/.exec(path);
    if (m) {
      const id = Number(m[1]);
      if (method === 'PATCH') {
        const b = await body(req);
        if (Object.keys(b).some((k) => k !== 'name')) throw new HttpError(400, 'invalid_body');
        if (!renamePlan(db, id, name(b.name))) throw new HttpError(404, 'not_found');
        ctx.changed();
        sendJson(res, 200, publicPlan(getPlan(db, id)!));
        return true;
      }
      if (method === 'DELETE') {
        const file = deletePlan(db, id);
        if (file === null) throw new HttpError(404, 'not_found');
        if (FILE_RE.test(file)) rmSync(join(dir, file), { force: true });
        ctx.changed();
        sendJson(res, 200, { ok: true });
        return true;
      }
      throw new HttpError(405, 'method_not_allowed');
    }

    // Rooms on a plan. Sensors must be offered by the picker like plan items; nothing is controlled.
    m = /^\/api\/admin\/plans\/(\d+)\/rooms(?:\/(\d+))?$/.exec(path);
    if (m) {
      const planId = Number(m[1]);
      if (!getPlan(db, planId)) throw new HttpError(404, 'not_found');
      const sensors = async (r: RoomInput, cur?: RoomInput): Promise<void> => {
        for (const e of [r.temp_entity, r.hum_entity]) if (e && e !== cur?.temp_entity && e !== cur?.hum_entity) await checkOffered(e);
      };
      if (!m[2] && method === 'POST') {
        const v = validateRoom(await body(req));
        if (!v.ok) throw new HttpError(400, v.error);
        await sensors(v.value);
        let room;
        try {
          room = addRoom(db, planId, v.value);
        } catch (e) {
          if ((e as Error).message === 'too_many') throw new HttpError(409, 'too_many');
          throw e;
        }
        ctx.changed();
        sendJson(res, 201, room);
        return true;
      }
      if (m[2]) {
        const roomId = Number(m[2]);
        const cur = getRoom(db, planId, roomId);
        if (!cur) throw new HttpError(404, 'not_found');
        if (method === 'PATCH') {
          const { id: _, ...base } = cur;
          const v = validateRoom(await body(req), base);
          if (!v.ok) throw new HttpError(400, v.error);
          await sensors(v.value, base);
          const room = updateRoom(db, planId, roomId, v.value);
          ctx.changed();
          sendJson(res, 200, room);
          return true;
        }
        if (method === 'DELETE') {
          deleteRoom(db, planId, roomId);
          ctx.changed();
          sendJson(res, 200, { ok: true });
          return true;
        }
      }
      throw new HttpError(405, 'method_not_allowed');
    }

    m = /^\/api\/admin\/plans\/(\d+)\/items(?:\/(\d+))?$/.exec(path);
    if (m) {
      const planId = Number(m[1]);
      if (!getPlan(db, planId)) throw new HttpError(404, 'not_found');
      if (!m[2] && method === 'POST') {
        const v = validateItem(await body(req));
        if (!v.ok) throw new HttpError(400, v.error);
        await checkOffered(v.value.entity_id);
        let item;
        try {
          item = addItem(db, planId, v.value);
        } catch (e) {
          if ((e as Error).message === 'too_many') throw new HttpError(409, 'too_many');
          throw e;
        }
        ctx.changed();
        sendJson(res, 201, item);
        return true;
      }
      if (m[2]) {
        const itemId = Number(m[2]);
        const cur = getItem(db, planId, itemId);
        if (!cur) throw new HttpError(404, 'not_found');
        if (method === 'PATCH') {
          const { id: _, ...base } = cur;
          const v = validateItem(await body(req), base);
          if (!v.ok) throw new HttpError(400, v.error);
          if (v.value.entity_id !== cur.entity_id) await checkOffered(v.value.entity_id);
          const item = updateItem(db, planId, itemId, v.value);
          ctx.changed();
          sendJson(res, 200, item);
          return true;
        }
        if (method === 'DELETE') {
          deleteItem(db, planId, itemId);
          ctx.changed();
          sendJson(res, 200, { ok: true });
          return true;
        }
      }
      throw new HttpError(405, 'method_not_allowed');
    }
    return false;
  };
}
