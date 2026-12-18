// Floor plans on the Home page: picture-elements cards imported from an HA
// dashboard, then edited in Family Hub. A plan = an image + items (an entity shown as an icon or a value
// at x/y % of the image).
// SECURITY: the Lovelace config is untrusted data: only the fields below are read, every value is
// validated (entity id pattern, allowed domains, icon name pattern, numeric ranges); everything else
// (custom cards, styles, templates, service calls, URLs) is ignored. Images come only from HA's /local/
// folder and must be PNG, JPEG or WebP by their first bytes (no SVG: it can carry script).
// COMPLIANCE: a floor plan shows the layout of the family's home. It is stored in DATA_DIR (part of HA
// backups), served only to the family's screens, and deleted with the plan. Nothing else is kept.
import type { Db } from './db.ts';

export const MAX_PLANS = 6;
export const MAX_ITEMS = 150;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** Domains that may appear on a plan; the first three can be toggled, scenes activated. */
// vacuum: a robot vacuum on the plan; its tap / long press opens its sheet (commands, rooms, map).
export const PLAN_DOMAINS = ['light', 'switch', 'media_player', 'scene', 'climate', 'sensor', 'binary_sensor', 'vacuum'] as const;
const TOGGLE = ['light', 'switch', 'media_player', 'scene'];
const MORE = ['light', 'switch', 'media_player', 'scene', 'climate', 'vacuum'];
/** Attributes a label may show instead of the state (browser-safe, already part of the climate view). */
const ATTRIBUTES: Record<string, readonly string[]> = { climate: ['current_temperature', 'temperature', 'hvac_action'] };
const ENTITY_RE = /^[a-z_]+\.[a-z0-9_]+$/;
const ICON_RE = /^mdi:[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const LOCAL_IMAGE_RE = /^\/local\/[A-Za-z0-9._\-/]{1,200}$/;

export type ItemKind = 'icon' | 'label';
export type Tap = 'toggle' | 'more' | 'none';
export interface PlanItemInput {
  entity_id: string;
  kind: ItemKind;
  icon: string | null;
  attribute: string | null;
  x: number;
  y: number;
  rotate: number;
  tap: Tap;
  style: 'plain' | 'chip';
}
export interface PlanItem extends PlanItemInput {
  id: number;
}
export interface Plan {
  id: number;
  name: string;
  image: string;
  mime: string;
  items: PlanItem[];
  rooms: Room[];
}

/** A room drawn on a plan: rectangle in % of the image, optional temperature / humidity sensor. */
export interface RoomInput {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  temp_entity: string | null;
  hum_entity: string | null;
}
export interface Room extends RoomInput {
  id: number;
}
export const MAX_ROOMS = 20;

const domainOf = (id: string): string => id.split('.')[0] ?? '';
const planDomain = (id: string): boolean => ENTITY_RE.test(id) && (PLAN_DOMAINS as readonly string[]).includes(domainOf(id));
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Default tap for a domain: what HA's more-info would do on a wall (open the sheet, or nothing). */
function tapFor(domain: string, action: unknown): Tap {
  if (action === 'none' || !MORE.includes(domain)) return 'none';
  if (action === 'toggle' && TOGGLE.includes(domain)) return 'toggle';
  return 'more';
}

/** Quarter turns only (-90, 0, 90, 180): enough for plans drawn sideways, and text stays crisp. */
function quarterTurn(style: Record<string, unknown>): number {
  const src = [style.rotate, style.transform].filter((v) => typeof v === 'string').join(' ');
  const m = /(?:^|rotate\()\s*(-?\d+(?:\.\d+)?)deg/.exec(src);
  if (!m) return 0;
  let q = Math.round(Number(m[1]) / 90) * 90;
  q = ((q % 360) + 360) % 360; // 0..270
  return q === 270 ? -90 : q;
}

const pct = (v: unknown): number | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*%?\s*$/.exec(String(v));
  return m ? Number(m[1]) : null;
};

export interface MappedCard {
  image: string | null;
  items: PlanItemInput[];
  /** Elements not imported (other element types, other domains, invalid ids or positions). */
  skipped: number;
  /** Positions outside the image, moved onto its edge. */
  clamped: number;
  /** Values dropped but the element kept (unknown attribute, invalid icon name). */
  dropped: number;
}

/** Maps one HA picture-elements card to plan items. Pure: the caller checks that entities exist. */
export function mapPictureCard(card: unknown): MappedCard {
  const out: MappedCard = { image: null, items: [], skipped: 0, clamped: 0, dropped: 0 };
  if (typeof card !== 'object' || card === null) return out;
  const c = card as Record<string, unknown>;
  out.image = typeof c.image === 'string' ? c.image : null;
  const seen = new Set<string>();
  for (const raw of Array.isArray(c.elements) ? c.elements : []) {
    if (out.items.length >= MAX_ITEMS) break;
    const e = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const type = e.type;
    const entity = e.entity;
    const style = (typeof e.style === 'object' && e.style !== null ? e.style : {}) as Record<string, unknown>;
    const x0 = pct(style.left);
    const y0 = pct(style.top);
    if (!['state-icon', 'state-badge', 'state-label'].includes(String(type)) || typeof entity !== 'string' || !planDomain(entity) || x0 === null || y0 === null) {
      out.skipped++;
      continue;
    }
    const x = Math.min(100, Math.max(0, x0));
    const y = Math.min(100, Math.max(0, y0));
    if (x !== x0 || y !== y0) out.clamped++;
    const domain = domainOf(entity);
    let attribute = typeof e.attribute === 'string' ? e.attribute : null;
    if (attribute !== null && !(ATTRIBUTES[domain] ?? []).includes(attribute)) {
      attribute = null;
      out.dropped++;
    }
    let icon = typeof e.icon === 'string' ? e.icon : null;
    if (icon !== null && (icon.length > 64 || !ICON_RE.test(icon))) {
      icon = null;
      out.dropped++;
    }
    const kind: ItemKind = type === 'state-label' ? 'label' : 'icon';
    const item: PlanItemInput = {
      entity_id: entity,
      kind,
      icon,
      attribute,
      x: round2(x),
      y: round2(y),
      rotate: quarterTurn(style),
      tap: tapFor(domain, (e.tap_action as Record<string, unknown> | undefined)?.action),
      style: kind === 'label' && typeof style.background === 'string' ? 'chip' : 'plain',
    };
    const key = `${item.entity_id}|${item.kind}|${item.attribute}|${item.x}|${item.y}`;
    if (seen.has(key)) continue; // HA dashboards often carry the same element twice
    seen.add(key);
    out.items.push(item);
  }
  return out;
}

/** Every picture-elements card of a Lovelace config, in display order (views, sections, stacks, grids). */
export function findPictureCards(config: unknown): Array<Record<string, unknown>> {
  const found: Array<Record<string, unknown>> = [];
  const walk = (node: unknown, depth: number): void => {
    if (depth > 12 || typeof node !== 'object' || node === null) return;
    if (Array.isArray(node)) {
      for (const n of node.slice(0, 500)) walk(n, depth + 1);
      return;
    }
    const o = node as Record<string, unknown>;
    if (o.type === 'picture-elements') found.push(o);
    for (const k of ['views', 'sections', 'cards', 'card']) if (k in o) walk(o[k], depth + 1);
  };
  walk(config, 0);
  return found;
}

/** MIME type by magic bytes, or null. */
export function sniffImage(b: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

// ---------------------------------------------------------------- validation (manual edits)

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

export function validateItem(input: unknown, base?: PlanItemInput): Result<PlanItemInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return fail('invalid_body');
  const i = input as Record<string, unknown>;
  const keys = ['entity_id', 'kind', 'icon', 'attribute', 'x', 'y', 'rotate', 'tap', 'style'];
  for (const k of Object.keys(i)) if (!keys.includes(k)) return fail(`unknown_key_${k}`);
  const pick = <K extends keyof PlanItemInput>(k: K): unknown => (k in i ? i[k] : base?.[k]);
  const entity = pick('entity_id');
  if (typeof entity !== 'string' || !planDomain(entity)) return fail('invalid_entity');
  const domain = domainOf(entity);
  const kind = pick('kind');
  if (kind !== 'icon' && kind !== 'label') return fail('invalid_kind');
  const icon = pick('icon') ?? null;
  if (icon !== null && (typeof icon !== 'string' || icon.length > 64 || !ICON_RE.test(icon))) return fail('invalid_icon');
  const attribute = pick('attribute') ?? null;
  if (attribute !== null && !(ATTRIBUTES[domain] ?? []).includes(attribute as string)) return fail('invalid_attribute');
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? round2(v) : null);
  const x = num(pick('x'));
  const y = num(pick('y'));
  if (x === null || y === null) return fail('invalid_position');
  const rotate = pick('rotate') ?? 0;
  if (![-90, 0, 90, 180].includes(rotate as number)) return fail('invalid_rotate');
  const tap = pick('tap') ?? tapFor(domain, 'toggle');
  if (tap !== 'none' && !(tap === 'toggle' ? TOGGLE : tap === 'more' ? MORE : []).includes(domain)) return fail('invalid_tap');
  const style = pick('style') ?? 'plain';
  if (style !== 'plain' && style !== 'chip') return fail('invalid_style');
  return { ok: true, value: { entity_id: entity, kind, icon: icon as string | null, attribute: attribute as string | null, x, y, rotate: rotate as number, tap: tap as Tap, style } };
}

export function validateRoom(input: unknown, base?: RoomInput): Result<RoomInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return fail('invalid_body');
  const i = input as Record<string, unknown>;
  for (const k of Object.keys(i)) if (!['name', 'x', 'y', 'w', 'h', 'temp_entity', 'hum_entity'].includes(k)) return fail(`unknown_key_${k}`);
  const pick = <K extends keyof RoomInput>(k: K): unknown => (k in i ? i[k] : base?.[k]);
  const rawName = pick('name');
  const name = typeof rawName === 'string' ? rawName.replace(/[\u0000-\u001f\u007f]/g, '').trim() : '';
  if (name.length < 1 || name.length > 24) return fail('invalid_name');
  const nums: Record<'x' | 'y' | 'w' | 'h', number> = { x: 0, y: 0, w: 0, h: 0 };
  for (const k of ['x', 'y', 'w', 'h'] as const) {
    const v = pick(k);
    if (typeof v !== 'number' || !Number.isFinite(v)) return fail(`invalid_${k}`);
    nums[k] = round2(v);
  }
  if (nums.x < 0 || nums.y < 0 || nums.w < 2 || nums.h < 2 || nums.x + nums.w > 100.01 || nums.y + nums.h > 100.01) return fail('invalid_rect');
  const sensor = (k: 'temp_entity' | 'hum_entity'): string | null | false => {
    const v = pick(k) ?? null;
    if (v === null) return null;
    return typeof v === 'string' && ENTITY_RE.test(v) && v.startsWith('sensor.') ? v : false;
  };
  const temp = sensor('temp_entity');
  const hum = sensor('hum_entity');
  if (temp === false) return fail('invalid_temp_entity');
  if (hum === false) return fail('invalid_hum_entity');
  return { ok: true, value: { name, ...nums, temp_entity: temp, hum_entity: hum } };
}

export function addRoom(db: Db, planId: number, r: RoomInput): Room {
  const n = (db.prepare('SELECT COUNT(*) AS c FROM floorplan_rooms WHERE plan_id = ?').get(planId) as { c: number }).c;
  if (n >= MAX_ROOMS) throw new Error('too_many');
  const res = db.prepare('INSERT INTO floorplan_rooms (plan_id, name, x, y, w, h, temp_entity, hum_entity, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(planId, r.name, r.x, r.y, r.w, r.h, r.temp_entity, r.hum_entity, n);
  return { id: Number(res.lastInsertRowid), ...r };
}
export const getRoom = (db: Db, planId: number, id: number): Room | null => getPlan(db, planId)?.rooms.find((r) => r.id === id) ?? null;
export function updateRoom(db: Db, planId: number, id: number, r: RoomInput): Room | null {
  const res = db.prepare('UPDATE floorplan_rooms SET name = ?, x = ?, y = ?, w = ?, h = ?, temp_entity = ?, hum_entity = ? WHERE id = ? AND plan_id = ?')
    .run(r.name, r.x, r.y, r.w, r.h, r.temp_entity, r.hum_entity, id, planId);
  return res.changes ? { id, ...r } : null;
}
export const deleteRoom = (db: Db, planId: number, id: number): boolean =>
  db.prepare('DELETE FROM floorplan_rooms WHERE id = ? AND plan_id = ?').run(id, planId).changes > 0;

// ---------------------------------------------------------------- storage

export function listPlans(db: Db): Plan[] {
  const plans = db.prepare('SELECT id, name, image, mime FROM floorplans ORDER BY sort_order, id').all() as unknown as Omit<Plan, 'items'>[];
  const items = db
    .prepare('SELECT id, plan_id, entity_id, kind, icon, attribute, x, y, rotate, tap, style FROM floorplan_items ORDER BY sort_order, id')
    .all() as unknown as Array<PlanItem & { plan_id: number }>;
  const rooms = db
    .prepare('SELECT id, plan_id, name, x, y, w, h, temp_entity, hum_entity FROM floorplan_rooms ORDER BY sort_order, id')
    .all() as unknown as Array<Room & { plan_id: number }>;
  return plans.map((p) => ({
    ...p,
    items: items.filter((i) => i.plan_id === p.id).map(({ plan_id: _, ...rest }) => rest),
    rooms: rooms.filter((r) => r.plan_id === p.id).map(({ plan_id: _, ...rest }) => rest),
  }));
}

export const getPlan = (db: Db, id: number): Plan | null => listPlans(db).find((p) => p.id === id) ?? null;

export function createPlan(db: Db, name: string, image: string, mime: string, items: PlanItemInput[]): Plan {
  const n = (db.prepare('SELECT COUNT(*) AS c FROM floorplans').get() as { c: number }).c;
  if (n >= MAX_PLANS) throw new Error('too_many');
  db.exec('BEGIN IMMEDIATE');
  try {
    const order = (db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM floorplans').get() as { n: number }).n;
    const r = db.prepare('INSERT INTO floorplans (name, image, mime, sort_order, created_at) VALUES (?, ?, ?, ?, ?)').run(name, image, mime, order, new Date().toISOString());
    const id = Number(r.lastInsertRowid);
    items.slice(0, MAX_ITEMS).forEach((it, i) => insertItem(db, id, it, i));
    db.exec('COMMIT');
    return getPlan(db, id)!;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function insertItem(db: Db, planId: number, it: PlanItemInput, order: number): number {
  const r = db
    .prepare('INSERT INTO floorplan_items (plan_id, entity_id, kind, icon, attribute, x, y, rotate, tap, style, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(planId, it.entity_id, it.kind, it.icon, it.attribute, it.x, it.y, it.rotate, it.tap, it.style, order);
  return Number(r.lastInsertRowid);
}

export function addItem(db: Db, planId: number, it: PlanItemInput): PlanItem {
  const n = (db.prepare('SELECT COUNT(*) AS c FROM floorplan_items WHERE plan_id = ?').get(planId) as { c: number }).c;
  if (n >= MAX_ITEMS) throw new Error('too_many');
  const id = insertItem(db, planId, it, n);
  return { id, ...it };
}

export function getItem(db: Db, planId: number, id: number): PlanItem | null {
  return (getPlan(db, planId)?.items.find((i) => i.id === id) ?? null);
}

export function updateItem(db: Db, planId: number, id: number, it: PlanItemInput): PlanItem | null {
  const r = db
    .prepare('UPDATE floorplan_items SET entity_id = ?, kind = ?, icon = ?, attribute = ?, x = ?, y = ?, rotate = ?, tap = ?, style = ? WHERE id = ? AND plan_id = ?')
    .run(it.entity_id, it.kind, it.icon, it.attribute, it.x, it.y, it.rotate, it.tap, it.style, id, planId);
  return r.changes ? { id, ...it } : null;
}

export const deleteItem = (db: Db, planId: number, id: number): boolean =>
  db.prepare('DELETE FROM floorplan_items WHERE id = ? AND plan_id = ?').run(id, planId).changes > 0;
export const renamePlan = (db: Db, id: number, name: string): boolean => db.prepare('UPDATE floorplans SET name = ? WHERE id = ?').run(name, id).changes > 0;
/** Returns the image file name of the deleted plan (the caller removes the file). */
export function deletePlan(db: Db, id: number): string | null {
  const p = db.prepare('SELECT image FROM floorplans WHERE id = ?').get(id) as { image: string } | undefined;
  if (!p) return null;
  db.prepare('DELETE FROM floorplans WHERE id = ?').run(id); // items cascade
  return p.image;
}

/**
 * Entities shown on any plan. `controllable` = only those with a tap action: the wall may call services on
 * them (still through the allowlist), the others are display-only.
 */
export function planEntityIds(db: Db, controllable: boolean): Set<string> {
  const sql = `SELECT DISTINCT entity_id FROM floorplan_items${controllable ? " WHERE tap != 'none'" : ''}`;
  const out = new Set((db.prepare(sql).all() as Array<{ entity_id: string }>).map((r) => r.entity_id));
  if (!controllable) {
    // Room sensors are shown (read-only), never controlled.
    for (const r of db.prepare('SELECT temp_entity, hum_entity FROM floorplan_rooms').all() as Array<{ temp_entity: string | null; hum_entity: string | null }>) {
      if (r.temp_entity) out.add(r.temp_entity);
      if (r.hum_entity) out.add(r.hum_entity);
    }
  }
  return out;
}

export function reorderPlans(db: Db, ids: number[]): boolean {
  const existing = new Set((db.prepare('SELECT id FROM floorplans').all() as Array<{ id: number }>).map((r) => r.id));
  if (ids.length !== existing.size || new Set(ids).size !== ids.length || !ids.every((i) => existing.has(i))) return false;
  const stmt = db.prepare('UPDATE floorplans SET sort_order = ? WHERE id = ?');
  db.exec('BEGIN');
  try {
    ids.forEach((id, i) => stmt.run(i, id));
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return true;
}
