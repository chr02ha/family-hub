// Home Assistant WebSocket client (one connection, shared by every browser).
// SECURITY: the token is held in memory only and is never logged or sent to browsers.
// It uses subscribe_events(state_changed) + get_states because they are the most stable API;
// subscribe_entities with an entity filter is a later optimisation if event volume matters.
import { EventEmitter } from 'node:events';
import type { Logger } from '../logger.ts';
import { errorMessage } from '../logger.ts';
import { checkEvent } from './allowlist.ts';

export interface HaState {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_changed?: string;
  last_updated?: string;
}

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

export interface HaClientOptions {
  url: string;
  token: string;
  log: Logger;
  WebSocketImpl?: typeof WebSocket;
  requestTimeoutMs?: number;
  pingIntervalMs?: number;
}

export class HaClient extends EventEmitter {
  states = new Map<string, HaState>();
  connected = false;

  #opts: HaClientOptions;
  #ws: WebSocket | null = null;
  #id = 0;
  #pending = new Map<number, Pending>();
  /** To-do subscriptions wanted by the app (entity -> callback); re-made after every reconnect. */
  #todoWanted = new Map<string, (items: unknown[]) => void>();
  /** Live WS subscription id -> entity, for the current connection only. */
  #todoSubIds = new Map<number, string>();
  #backoff = 1000;
  #stopped = true;
  #retryTimer: NodeJS.Timeout | null = null;
  #pingTimer: NodeJS.Timeout | null = null;

  constructor(opts: HaClientOptions) {
    super();
    this.#opts = opts;
  }

  start(): void {
    this.#stopped = false;
    this.#connect();
  }

  stop(): void {
    this.#stopped = true;
    if (this.#retryTimer) clearTimeout(this.#retryTimer);
    if (this.#pingTimer) clearInterval(this.#pingTimer);
    this.#retryTimer = this.#pingTimer = null;
    const ws = this.#ws;
    this.#ws = null;
    this.#failPending(new Error('ha_stopped'));
    if (this.connected) {
      this.connected = false;
      this.emit('status', false);
    }
    try {
      ws?.close();
    } catch {
      /* already closed */
    }
  }

  #connect(): void {
    const Impl = this.#opts.WebSocketImpl ?? globalThis.WebSocket;
    let ws: WebSocket;
    try {
      ws = new Impl(this.#opts.url);
    } catch (e) {
      this.#opts.log.error('ha connect failed', { error: errorMessage(e) });
      this.#scheduleReconnect();
      return;
    }
    this.#ws = ws;
    ws.addEventListener('message', (ev: MessageEvent) => this.#onMessage(ws, String(ev.data)));
    ws.addEventListener('close', () => this.#onClose(ws));
    ws.addEventListener('error', () => this.#opts.log.debug('ha socket error'));
  }

  #scheduleReconnect(): void {
    if (this.#stopped) return;
    const delay = this.#backoff * (0.8 + Math.random() * 0.4);
    this.#backoff = Math.min(this.#backoff * 2, 30_000);
    this.#retryTimer = setTimeout(() => this.#connect(), delay);
    this.#retryTimer.unref();
  }

  #onClose(ws: WebSocket): void {
    if (ws !== this.#ws) return;
    this.#ws = null;
    if (this.#pingTimer) clearInterval(this.#pingTimer);
    this.#pingTimer = null;
    this.#failPending(new Error('ha_disconnected'));
    if (this.connected) {
      this.connected = false;
      this.emit('status', false);
      this.#opts.log.warn('ha disconnected');
    }
    this.#scheduleReconnect();
  }

  #failPending(err: Error): void {
    for (const p of this.#pending.values()) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    this.#pending.clear();
  }

  #onMessage(ws: WebSocket, raw: string): void {
    let msg: Record<string, any>;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    switch (msg.type) {
      case 'auth_required':
        ws.send(JSON.stringify({ type: 'auth', access_token: this.#opts.token }));
        break;
      case 'auth_invalid':
        this.#opts.log.error('ha rejected the access token');
        ws.close();
        break;
      case 'auth_ok':
        this.#id = 0;
        void this.#onReady();
        break;
      case 'result':
      case 'pong': {
        const p = this.#pending.get(msg.id);
        if (!p) break;
        this.#pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.type === 'result' && msg.success === false) {
          p.reject(new Error(msg.error?.message ?? msg.error?.code ?? 'ha_error'));
        } else {
          p.resolve(msg.result ?? null);
        }
        break;
      }
      case 'event': {
        const todoEntity = this.#todoSubIds.get(msg.id);
        if (todoEntity) {
          const items = msg.event?.items;
          if (Array.isArray(items)) this.#todoWanted.get(todoEntity)?.(items);
          break;
        }
        const ev = msg.event;
        if (ev?.event_type !== 'state_changed') break;
        const id = ev.data?.entity_id as string;
        const next = (ev.data?.new_state ?? null) as HaState | null;
        if (next) this.states.set(id, next);
        else this.states.delete(id);
        this.emit('state', id, next);
        break;
      }
    }
  }

  async #onReady(): Promise<void> {
    try {
      await this.#request({ type: 'subscribe_events', event_type: 'state_changed' });
      const list = (await this.#request({ type: 'get_states' })) as HaState[];
      this.states.clear();
      for (const s of list) this.states.set(s.entity_id, s);
      this.connected = true;
      this.#backoff = 1000;
      this.#todoSubIds.clear();
      for (const entity of this.#todoWanted.keys()) void this.#subscribeTodo(entity);
      this.emit('status', true);
      this.#opts.log.info('ha connected', { entities: this.states.size });
      const every = this.#opts.pingIntervalMs ?? 30_000;
      this.#pingTimer = setInterval(() => {
        this.#request({ type: 'ping' }).catch(() => this.#ws?.close());
      }, every);
      this.#pingTimer.unref();
    } catch (e) {
      this.#opts.log.error('ha handshake failed', { error: errorMessage(e) });
      this.#ws?.close();
    }
  }

  #request(payload: Record<string, unknown>): Promise<unknown> {
    const ws = this.#ws;
    if (!ws || ws.readyState !== 1) return Promise.reject(new Error('ha_not_connected'));
    const id = ++this.#id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error('ha_timeout'));
      }, this.#opts.requestTimeoutMs ?? 15_000);
      timer.unref();
      this.#pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ ...payload, id }));
    });
  }

  /** Read-only registry listings (area / device / entity). Nothing else may be sent through here. */
  async command(type: 'config/area_registry/list' | 'config/device_registry/list' | 'config/entity_registry/list'): Promise<unknown[]> {
    const allowed = ['config/area_registry/list', 'config/device_registry/list', 'config/entity_registry/list'];
    if (!allowed.includes(type)) throw new Error('command_not_allowed');
    if (!this.connected) throw new Error('ha_not_connected');
    const res = await this.#request({ type });
    return Array.isArray(res) ? res : [];
  }

  /**
   * HA's own UI translations, read-only: state names of enum sensors / selects / vacuums in the family
   * language. SECURITY: plain strings, used only to label states; categories fixed.
   */
  async translations(language: string, category: 'entity' | 'entity_component', integrations: string[]): Promise<Record<string, string>> {
    if (!this.connected) throw new Error('ha_not_connected');
    const res = (await this.#request({ type: 'frontend/get_translations', language, category, integration: integrations })) as { resources?: Record<string, unknown> } | null;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(res?.resources ?? {})) if (typeof v === 'string' && k.includes('.state.')) out[k] = v;
    return out;
  }

  /** HA's configured time zone (get_config), read-only; nothing else of the configuration is kept. */
  async timeZone(): Promise<string | null> {
    if (!this.connected) throw new Error('ha_not_connected');
    const res = (await this.#request({ type: 'get_config' })) as { time_zone?: unknown } | null;
    return typeof res?.time_zone === 'string' ? res.time_zone : null;
  }

  /** Names of the phone notification services (`notify.mobile_app_*`), read-only, for the Admin choice. */
  async notifyServices(): Promise<string[]> {
    if (!this.connected) throw new Error('ha_not_connected');
    const res = (await this.#request({ type: 'get_services' })) as Record<string, Record<string, unknown>> | null;
    return Object.keys(res?.notify ?? {}).filter((n) => /^mobile_app_[a-z0-9_]{1,80}$/.test(n));
  }

  /** Local Calendar edits. Only these two WS commands; shapes are built in ha/calendar.ts. */
  async calendarCommand(type: 'calendar/event/update' | 'calendar/event/delete', payload: Record<string, unknown>): Promise<unknown> {
    if (type !== 'calendar/event/update' && type !== 'calendar/event/delete') throw new Error('command_not_allowed');
    if (!this.connected) throw new Error('ha_not_connected');
    return this.#request({ ...payload, type });
  }

  /**
   * Long-term statistics. SECURITY: read-only and the only recorder command we send; callers pass
   * entity ids they already validated (bound stat tiles). Response: {[id]: [{start, mean?, change?}]}.
   */
  async statistics(ids: string[], startIso: string, endIso: string, period: '5minute' | 'hour' | 'day' = 'hour'): Promise<Record<string, Array<Record<string, unknown>>>> {
    if (!this.connected) throw new Error('ha_not_connected');
    if (!['5minute', 'hour', 'day'].includes(period)) throw new Error('period_not_allowed');
    const res = await this.#request({
      type: 'recorder/statistics_during_period',
      start_time: startIso,
      end_time: endIso,
      statistic_ids: ids,
      period,
      types: ['mean', 'change'],
    });
    return res && typeof res === 'object' ? (res as Record<string, Array<Record<string, unknown>>>) : {};
  }

  /**
   * Raw state history of ONE entity (charts shorter than an hour). SECURITY: read-only recorder command,
   * no attributes, minimal response; the caller passes only a bound chart entity.
   */
  async history(entityId: string, startIso: string, endIso: string): Promise<Array<{ s: unknown; t: number }>> {
    if (!this.connected) throw new Error('ha_not_connected');
    const res = (await this.#request({
      type: 'history/history_during_period',
      start_time: startIso,
      end_time: endIso,
      entity_ids: [entityId],
      minimal_response: true,
      no_attributes: true,
      significant_changes_only: false,
    })) as Record<string, unknown> | null;
    const rows = Array.isArray(res?.[entityId]) ? (res![entityId] as Array<Record<string, unknown>>) : [];
    // Compressed rows: {s: state, lu: last_updated epoch seconds} (the first row may carry lu as last_changed too).
    return rows
      .map((r) => ({ s: r.s ?? r.state, t: typeof r.lu === 'number' ? r.lu * 1000 : Date.parse(String(r.last_updated ?? r.last_changed ?? '')) }))
      .filter((r) => Number.isFinite(r.t));
  }

  /**
   * Read-only Lovelace access for the floor-plan import (admin only). SECURITY: two read commands, nothing
   * that saves a dashboard; the result is untrusted data, parsed field by field in plans.ts.
   */
  async lovelace(type: 'lovelace/dashboards/list' | 'lovelace/config', urlPath: string | null = null): Promise<unknown> {
    if (type !== 'lovelace/dashboards/list' && type !== 'lovelace/config') throw new Error('command_not_allowed');
    if (!this.connected) throw new Error('ha_not_connected');
    return this.#request(type === 'lovelace/config' ? { type, url_path: urlPath, force: false } : { type });
  }

  /**
   * HA To-do lists (shopping list, notes). SECURITY: read the items and move one item; adding, renaming,
   * ticking and removing go through `callService('todo', ...)` from ha/todo.ts with fixed service names,
   * only on the two lists chosen in the settings; never with a service name coming from a browser.
   */
  async todoCommand(type: 'todo/item/list' | 'todo/item/move', payload: { entity_id: string; uid?: string; previous_uid?: string | null }): Promise<unknown> {
    if (type !== 'todo/item/list' && type !== 'todo/item/move') throw new Error('command_not_allowed');
    if (!this.connected) throw new Error('ha_not_connected');
    return this.#request({ ...payload, type });
  }

  /** Live items of one To-do list (HA pushes the full list on every change). Returns an unsubscribe function. */
  subscribeTodo(entityId: string, onItems: (items: unknown[]) => void): () => void {
    this.#todoWanted.set(entityId, onItems);
    if (this.connected) void this.#subscribeTodo(entityId);
    return () => {
      this.#todoWanted.delete(entityId);
      for (const [id, e] of this.#todoSubIds) {
        if (e !== entityId) continue;
        this.#todoSubIds.delete(id);
        this.#request({ type: 'unsubscribe_events', subscription: id }).catch(() => {});
      }
    };
  }

  async #subscribeTodo(entityId: string): Promise<void> {
    // The id is known before sending, so the first push (sent right after the result) is not missed.
    const id = this.#id + 1;
    this.#todoSubIds.set(id, entityId);
    try {
      await this.#request({ type: 'todo/item/subscribe', entity_id: entityId });
    } catch (e) {
      this.#todoSubIds.delete(id);
      this.#opts.log.warn('todo subscribe failed', { entity: entityId, error: errorMessage(e) });
    }
  }

  /** Fires one of the allowlisted family_hub_* events on the HA event bus. */
  async fireEvent(eventType: string, eventData: Record<string, unknown>): Promise<void> {
    if (!checkEvent(eventType, eventData)) throw new Error('event_not_allowed');
    if (!this.connected) throw new Error('ha_not_connected');
    await this.#request({ type: 'fire_event', event_type: eventType, event_data: eventData });
  }

  /** Callers MUST validate against ha/allowlist.ts first when the request originates from a browser. */
  async callService(
    domain: string,
    service: string,
    serviceData: Record<string, unknown>,
    entityId?: string,
    returnResponse = false,
  ): Promise<unknown> {
    if (!this.connected) throw new Error('ha_not_connected');
    const res = (await this.#request({
      type: 'call_service',
      domain,
      service,
      service_data: serviceData,
      ...(entityId ? { target: { entity_id: entityId } } : {}),
      ...(returnResponse ? { return_response: true } : {}),
    })) as { response?: unknown } | null;
    return res?.response;
  }
}
