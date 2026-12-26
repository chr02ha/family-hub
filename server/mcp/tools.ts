import { createHash } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { listBindings } from '../bindings.ts';
import type { Config } from '../config.ts';
import type { Db } from '../db.ts';
import { listCalendarLinks } from '../agenda.ts';
import { listGroups } from '../groups.ts';
import { HaCalendar } from '../ha/calendar.ts';
import type { HaClient, HaState } from '../ha/client.ts';
import { readSettings } from '../settings.ts';
import { recordMcpAudit, type McpPrincipal, type McpScope } from './credentials.ts';

export interface McpToolDeps {
  db: Db; config: Config; ha: HaClient | null; principal: McpPrincipal; now?: () => Date;
}
const TEMP_UNITS = new Set(['°C', '°F', 'K', 'C', 'F']);
const HVAC_MODES = new Set(['off', 'heat', 'cool', 'auto', 'heat_cool', 'dry', 'fan_only']);
const VACUUM_STATES = new Set(['cleaning', 'docked', 'idle', 'paused', 'returning', 'error', 'unavailable', 'unknown']);
const PLAYBACK_STATES = new Set(['playing', 'paused', 'idle', 'off', 'unavailable', 'unknown']);

const TODO_WRITE_LIMIT = 10;
const TODO_WRITE_WINDOW_MS = 60_000;
const todoWriteBuckets = new Map<string, { started: number; count: number }>();
function allowTodoWrite(principalId: string, now: number): boolean {
  let bucket = todoWriteBuckets.get(principalId);
  if (!bucket || now - bucket.started >= TODO_WRITE_WINDOW_MS) {
    bucket = { started: now, count: 0 };
    todoWriteBuckets.set(principalId, bucket);
  }
  if (bucket.count >= TODO_WRITE_LIMIT) return false;
  bucket.count++;
  if (todoWriteBuckets.size > 512) {
    for (const [id, value] of todoWriteBuckets) if (now - value.started >= TODO_WRITE_WINDOW_MS) todoWriteBuckets.delete(id);
  }
  return true;
}
const HARD_DENY_RE = /\\b(?:alarm|alarma|siren|sirena|lock|incuietoare|yala|garage|garaj|gate|poarta|door|usa|valve|vana|robinet|irrigat|irig|sprinkler|pump|pompa|water.?shut.?off|security|supraveghere|microphone|microfon|person|persoana|presence|prezenta|tracker|location|locatie|access.?control|entry)\\b/i;
function finiteNumber(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = Number(value); return Number.isFinite(n) ? n : null;
}
function opaqueRef(principalId: string, kind: string, id: number): string {
  return createHash('sha256').update('family-hub:mcp:opaque-ref:v1\0').update(principalId).update('\0').update(kind).update('\0').update(String(id)).digest('base64url').slice(0, 22);
}
function sensorProjection(state: HaState): { category: 'temperature' | 'humidity'; value: number; unit: string } | null {
  if (!state.entity_id.startsWith('sensor.')) return null;
  const dc = state.attributes.device_class, unit = state.attributes.unit_of_measurement, value = finiteNumber(state.state);
  if (value === null || typeof unit !== 'string') return null;
  if (dc === 'temperature' && TEMP_UNITS.has(unit)) return { category: 'temperature', value, unit };
  if (dc === 'humidity' && unit === '%') return { category: 'humidity', value, unit };
  return null;
}
function hardDenied(binding: ReturnType<typeof listBindings>[number], state: HaState): boolean {
  const text = `${binding.entity_id} ${binding.label ?? ''} ${typeof state.attributes.friendly_name === 'string' ? state.attributes.friendly_name : ''}`
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return HARD_DENY_RE.test(text);
}
function projectDevice(binding: ReturnType<typeof listBindings>[number], state: HaState, principalId: string, allowed: readonly string[]): Record<string, unknown> | null {
  const domain = binding.entity_id.split('.')[0] ?? '';
  if (hardDenied(binding, state)) return null;
  const ref = opaqueRef(principalId, 'binding', binding.id);
  if (domain === 'sensor') {
    const sensor = sensorProjection(state);
    return sensor ? { ref, category: sensor.category, value: sensor.value, unit: sensor.unit } : null;
  }
  if (!allowed.includes(domain)) return null;
  const label = binding.label ? { label: binding.label } : {};
  if (domain === 'light' || domain === 'switch') return { ref, category: domain, ...label, state: state.state === 'on' ? 'on' : state.state === 'off' ? 'off' : 'unknown' };
  if (domain === 'climate') return {
    ref, category: domain, ...label,
    mode: HVAC_MODES.has(state.state) ? state.state : 'unknown',
    currentTemperature: finiteNumber(state.attributes.current_temperature),
    targetTemperature: finiteNumber(state.attributes.temperature),
  };
  if (domain === 'vacuum') return { ref, category: domain, ...label, status: VACUUM_STATES.has(state.state) ? state.state : 'unknown' };
  if (domain === 'media_player') return { ref, category: domain, ...label, playbackState: PLAYBACK_STATES.has(state.state) ? state.state : 'unknown' };
  return null;
}
function addReadTool(server: McpServer, db: Db, principal: McpPrincipal, scope: McpScope, name: string, description: string, run: () => Promise<unknown> | unknown): void {
  if (!principal.scopes.includes(scope)) return;
  server.registerTool(name, { description, inputSchema: z.object({}).strict(), annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true } }, async () => {
    if (!principal.scopes.includes(scope)) throw new Error('not_authorized');
    try {
      const result = await run();
      recordMcpAudit(db, principal.id, name, scope, 'success');
      return { content: [{ type: 'text', text: JSON.stringify(result) }] };
    } catch {
      try { recordMcpAudit(db, principal.id, name, scope, 'error'); } catch { /* fail closed without leaking data */ }
      throw new Error('temporarily_unavailable');
    }
  });
}
function todoEntity(ha: HaClient, settings: ReturnType<typeof readSettings>, kind: 'shopping' | 'note' | 'quote'): string | null {
  const selected = kind === 'shopping' ? settings.todo_shopping : kind === 'note' ? settings.todo_notes : settings.todo_quotes;
  if (selected) return ha.states.has(selected) && selected.startsWith('todo.') ? selected : null;
  const defaults = { shopping: 'todo.shopping_list', note: 'todo.notite', quote: 'todo.gandul_zilei' };
  if (ha.states.has(defaults[kind])) return defaults[kind];
  const aliases = { shopping: ['shopping list', 'lista de cumparaturi', 'cumparaturi'], note: ['notite', 'notes'], quote: ['gandul zilei', 'thought of the day'] };
  const fold = (v: string): string => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  for (const state of ha.states.values()) {
    if (!state.entity_id.startsWith('todo.')) continue;
    const name = typeof state.attributes.friendly_name === 'string' ? fold(state.attributes.friendly_name) : '';
    if (aliases[kind].includes(name)) return state.entity_id;
  }
  return null;
}
export function createMcpServer(deps: McpToolDeps): McpServer {
  const { db, config, ha, principal } = deps;
  const server = new McpServer({ name: 'family-hub', version: '0.3.2' }, { maxToolInputElements: 100 });

  addReadTool(server, db, principal, 'agenda:read', 'get_family_agenda',
    'Read the next 14 days of linked Family Hub calendar events. Returns event title and time only; no description, location, attendee, calendar or member identifiers.',
    async () => {
      if (!ha?.connected || !config.ha.restUrl) return { available: false, events: [] };
      const calendar = new HaCalendar(ha, config.ha.restUrl, config.ha.token), links = listCalendarLinks(db);
      if (!links.length) return { available: true, events: [] };
      const now = deps.now?.() ?? new Date(), tz = readSettings(db).time_zone || 'UTC';
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
      const from = new Date(Date.parse(day + 'T00:00:00Z') - 14 * 60 * 60 * 1000), to = new Date(from.getTime() + 15 * 86_400_000);
      const results = await Promise.all(links.map((link) => calendar.list(link.entity_id, from, to).catch(() => null)));
      const events = results.flatMap((list) => list ?? []).filter((event) => {
        const end = Date.parse(event.end); return Number.isFinite(end) && end > now.getTime();
      }).map((event) => ({ title: event.summary.slice(0, 200), start: event.start, end: event.end, allDay: event.all_day }))
        .sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).slice(0, 100);
      return { available: true, calendarsAvailable: results.every((list) => list !== null), events };
    });

  if (principal.scopes.includes('lists:write')) {
    server.registerTool('add_shopping_item', {
      description: 'Add one item to the administrator-selected Family Hub shopping list. The tool cannot read list contents, choose another list, edit or delete items, or perform bulk operations. Returns only whether the item was added.',
      inputSchema: z.object({
        item: z.string().trim().min(1).max(120).refine((value) => !/[\u0000-\u001f\u007f]/.test(value), 'invalid_item'),
      }).strict(),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, async ({ item }) => {
      if (!principal.scopes.includes('lists:write')) throw new Error('not_authorized');
      try {
        const now = deps.now?.().getTime() ?? Date.now();
        if (!allowTodoWrite(principal.id, now)) throw new Error('rate_limited');
        if (!ha?.connected) throw new Error('todo_unavailable');
        const entity = todoEntity(ha, readSettings(db), 'shopping');
        if (!entity) throw new Error('todo_unavailable');
        const state = ha.states.get(entity);
        if (!state || !(Number(state.attributes.supported_features ?? 0) & 1)) throw new Error('todo_not_supported');
        const current = await ha.todoCommand('todo/item/list', { entity_id: entity }) as { items?: unknown };
        if (!Array.isArray(current?.items)) throw new Error('todo_unavailable');
        if (current.items.length >= 200) throw new Error('todo_full');
        await ha.callService('todo', 'add_item', { item }, entity);
        recordMcpAudit(db, principal.id, 'add_shopping_item', 'lists:write', 'success', deps.now?.() ?? new Date());
        return { content: [{ type: 'text', text: JSON.stringify({ added: true, list: 'shopping' }) }] };
      } catch {
        try { recordMcpAudit(db, principal.id, 'add_shopping_item', 'lists:write', 'error'); } catch { /* do not leak household data */ }
        throw new Error('temporarily_unavailable');
      }
    });
  }

  addReadTool(server, db, principal, 'lists:read', 'get_todo_overview',
    'Read counts for the Family Hub shopping, notes and (when enabled) quote lists. Item text, due dates, UIDs and list entity IDs are never returned.',
    async () => {
      if (!ha?.connected) return { available: false, lists: [] };
      const settings = readSettings(db), kinds: Array<'shopping' | 'note' | 'quote'> = settings.quote_enabled ? ['shopping', 'note', 'quote'] : ['shopping', 'note'];
      const lists = await Promise.all(kinds.map(async (kind) => {
        const entity = todoEntity(ha, settings, kind);
        if (!entity) return { kind, available: false, total: 0, open: 0, completed: 0 };
        try {
          const result = await ha.todoCommand('todo/item/list', { entity_id: entity }) as { items?: unknown };
          const items = Array.isArray(result?.items) ? result.items.slice(0, 200) as Array<Record<string, unknown>> : [];
          const completed = items.filter((item) => item.status === 'completed').length;
          return { kind, available: true, total: items.length, open: items.length - completed, completed };
        } catch { return { kind, available: false, total: 0, open: 0, completed: 0 }; }
      }));
      return { available: true, lists };
    });

  addReadTool(server, db, principal, 'dashboard:read', 'get_dashboard_structure',
    'Read a privacy-preserving summary of the existing Family Hub dashboard. Returns group layout style, item counts and broad eligible categories; no entity IDs, room names, internal IDs or raw states.',
    () => {
      const bindings = listBindings(db);
      const eligible = (b: typeof bindings[number]): boolean => {
        const state = ha?.states.get(b.entity_id);
        if (!state || hardDenied(b, state)) return false;
        const domain = b.entity_id.split('.')[0] ?? '';
        if (domain === 'sensor') { const state = ha?.states.get(b.entity_id); return !!state && !!sensorProjection(state); }
        return config.mcp.dashboardAllowedDomains.includes(domain);
      };
      const categories = (items: typeof bindings): string[] => [...new Set(items.filter(eligible).map((b) => {
        const domain = b.entity_id.split('.')[0] ?? '';
        return domain === 'sensor' ? sensorProjection(ha!.states.get(b.entity_id)!)!.category : domain;
      }))].sort();
      const groups = listGroups(db).map((g) => {
        const items = bindings.filter((b) => b.page === 'g' + g.id && eligible(b));
        return { ref: opaqueRef(principal.id, 'group', g.id), style: g.style, itemCount: items.length, categories: categories(items) };
      });
      const mainItems = bindings.filter((b) => b.page === 'main' && eligible(b));
      return { main: { itemCount: mainItems.length, categories: categories(mainItems) }, groups };
    });

  addReadTool(server, db, principal, 'devices:read', 'get_device_states',
    'Read normalized current states from administrator-approved Family Hub bindings only. Supports configured lights, switches, climate, vacuum, media playback state, and temperature/humidity sensors. Never returns Home Assistant entity IDs or raw attributes.',
    () => {
      if (!ha?.connected) return { available: false, devices: [] };
      const devices = listBindings(db).flatMap((b) => {
        const state = ha.states.get(b.entity_id);
        if (!state) return [];
        const projection = projectDevice(b, state, principal.id, config.mcp.dashboardAllowedDomains);
        return projection ? [projection] : [];
      }).slice(0, 150);
      return { available: true, devices };
    });

  addReadTool(server, db, principal, 'home:read', 'get_system_health',
    'Read coarse Family Hub service health only. Does not expose hostnames, addresses, configuration, logs, tokens or household data.',
    () => ({ familyHub: 'ok', homeAssistant: ha?.connected ? 'connected' : 'disconnected' }));
  return server;
}
