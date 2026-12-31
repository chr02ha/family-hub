import { normalizeLayout } from './layout-legacy';
import { bump, mark, stale } from './fresh';
import { ApiError, api, hasAdminToken, setAdminExpiredHandler, setAdminToken, setUnpairedHandler } from './api';
import { applyEntity, loadDashboard, type EntityView } from './dashboard.svelte';
import { celebrate, loadFamily, type Celebration } from './family.svelte';
import { loadAgenda, loadNotes, loadQuote } from './agenda.svelte';
import { applyStat, ins, loadAlerts, loadClosedAlerts, loadStats, type Alert, type Tile } from './insights.svelte';
import { cameraAlert, wallAction } from './home.svelte';
import { loadAdvent } from './advent.svelte';

export interface TriggerCond {
  entity_id: string;
  op: 'is' | 'not' | 'above' | 'below';
  value: string | number;
}
export interface Trigger {
  when: TriggerCond;
  and: TriggerCond | null;
  from: string | null;
  to: string | null;
  action: 'frame' | 'next_page' | 'chore' | 'nvr';
  chore_id: number | null;
  member_id: number | null;
  camera_id: string | null;
}
/** A module is on: its page, widgets and actions are shown. */
export type ModuleId = 'family' | 'agenda' | 'notes' | 'home' | 'nvr' | 'advent';
export const moduleOn = (m: ModuleId): boolean => app.settings.modules?.[m] !== false;
/** The module a grid block belongs to (global blocks: none). */
export function moduleOfBlock(id: string): ModuleId | null {
  const m = /^(family|agenda|notes|home|advent)\./.exec(id)?.[1] as ModuleId | undefined;
  if (m) return m;
  return id.startsWith('group:') || id.startsWith('plan:') ? 'home' : null;
}
/** The NVR can be opened: module on and cameras chosen. */
export const nvrReady = (): boolean => moduleOn('nvr') && app.settings.nvr_cameras.length > 0;

export interface Settings {
  language: string;
  hour_cycle: 'h12' | 'h23';
  accent: string;
  palette: 'light' | 'night' | 'warm' | 'contrast';
  weather_entity: string | null;
  time_zone: string;
  mqtt_enabled: boolean;
  frame_enabled: boolean;
  frame_idle_minutes: number;
  frame_interval_s: number;
  night_dim: boolean;
  night_start: string;
  night_end: string;
  todo_shopping: string | null;
  todo_notes: string | null;
  todo_quotes: string | null;
  plans_layout: 'side' | 'stack';
  quote_enabled: boolean;
  plan_rooms_enabled: boolean;
  /** Free grid layout (edit mode); null = default. See lib/layout.svelte.ts. */
  layout: import('./layout.svelte').Layout | null;
  pages_order: string[];
  /** Page tabs: new name / icon of a built-in page, pages created in edit mode (`p<n>`). See lib/pages.svelte.ts. */
  page_info: Array<{ id: string; name: string | null; icon: string | null }>;
  /** Block titles set in edit mode (lib/titles.svelte.ts); no entry = built-in title and visibility. */
  block_titles: Array<{ id: string; name: string | null; show: boolean }>;
  agenda_view: 'members' | 'week';
  auto_night: boolean;
  home_return_minutes: number;
  clock_zone2: string | null;
  frame_albums: string[] | null;
  frame_on_this_day: boolean;
  frame_items: string[];
  good_morning: boolean;
  radio_presets: Array<{ name: string; url: string }>;
  /** NVR view: camera entity ids in order. */
  nvr_cameras: string[];
  /** Cameras per screen when the NVR view opens; 'all' = enough for all of them (up to 8). */
  nvr_layout: 'all' | 1 | 2 | 4 | 6 | 8;
  // Home features (server/home-config.ts).
  energy: Record<'solar' | 'load' | 'grid' | 'battery_soc' | 'battery_power' | 'forecast_today' | 'forecast_tomorrow', string | null>;
  car: Record<'range' | 'level' | 'locked' | 'mileage', string | null>;
  buttons: Array<{ entity_id: string; event_type: string; action: 'frame' | 'next_page' | 'chore' | 'nvr'; chore_id: number | null; member_id: number | null; camera_id?: string | null }>;
  auto_ticks: Array<{ entity_id: string; min: number; chore_id: number; member_id: number }>;
  /** Virtual buttons: a condition becomes true (+ another entity's state, a time window) → a wall action. */
  triggers: Trigger[];
  /** Modules: off = page, widgets and actions hidden (data kept). The photo frame = frame_enabled. */
  modules: { family: boolean; agenda: boolean; notes: boolean; home: boolean; nvr: boolean; advent: boolean };
  /** The photo frame as a widget: frame look, change interval, fill or whole photo. */
  photo_widget: { border: 'none' | 'thin' | 'white' | 'black' | 'wood'; interval_s: number; fit: 'cover' | 'contain' };
  /** Advent calendar: month, first / last door, calendars (member ids, null = all), scene, auto show. */
  advent: { month: number; from: number; to: number; members: number[] | null; scene: string | null; auto: boolean; colors: Record<string, 'accent' | `c${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`> };
  notify_approvals: string[];
  announce_tts: string | null;
}

export interface ForecastPoint {
  t: string;
  temp: number | null;
  low: number | null;
  cond: string | null;
  pp: number | null;
}

export interface Weather {
  available: boolean;
  reason?: string;
  entity?: string;
  name?: string | null;
  condition?: string;
  temperature?: number | null;
  unit?: string | null;
  humidity?: number | null;
  forecastType?: string | null;
  forecast?: ForecastPoint[];
}

interface Bootstrap {
  settings: Settings;
  ha: { configured: boolean; connected: boolean };
  actor: 'ingress' | 'direct';
  admin: boolean;
  /** May change the Home Assistant only settings (ingress, or a screen when the install opted in). */
  full_admin: boolean;
  mcp_enabled?: boolean;
  pinSet: boolean;
}

export const app = $state({
  ready: false,
  unpaired: false,
  settings: { language: 'en', hour_cycle: 'h23', palette: 'light', accent: 'amber', weather_entity: null, time_zone: 'Europe/Bucharest', mqtt_enabled: true,
    frame_enabled: true, frame_idle_minutes: 5, frame_interval_s: 30, night_dim: true, night_start: '23:00', night_end: '07:00',
    todo_shopping: null, todo_notes: null, todo_quotes: null, plans_layout: 'side', quote_enabled: true, plan_rooms_enabled: true, layout: null, pages_order: [], page_info: [], block_titles: [], agenda_view: 'members', auto_night: false, home_return_minutes: 0, clock_zone2: null, frame_albums: null, frame_on_this_day: true, frame_items: ['weather', 'pinned', 'advent', 'charts'], good_morning: true, radio_presets: [], nvr_cameras: [], nvr_layout: 'all',
    energy: { solar: null, load: null, grid: null, battery_soc: null, battery_power: null, forecast_today: null, forecast_tomorrow: null },
    car: { range: null, level: null, locked: null, mileage: null },
    buttons: [], auto_ticks: [], triggers: [], notify_approvals: [], announce_tts: null,
    modules: { family: true, agenda: true, notes: true, home: true, nvr: true, advent: false },
    photo_widget: { border: 'white', interval_s: 30, fit: 'cover' },
    advent: { month: 12, from: 1, to: 24, members: null, scene: null, auto: true, colors: {} } } as Settings,
  haConfigured: false,
  haConnected: false,
  /** Live link (SSE) to this backend; false while the browser is reconnecting. */
  serverConnected: true,
  /** Epoch ms until which the server refuses PIN logins (from 429 retry_after_s); 0 = not locked. Display only. */
  pinLockedUntil: 0,
  actor: 'direct' as 'ingress' | 'direct',
  admin: false,
  full: false,
  /** MCP switched on in the add-on configuration (told to full admins only). */
  mcpEnabled: false,
  pinSet: false,
  /** i18n key shown once on the PIN pad (e.g. why the admin session ended); '' = none. */
  adminNotice: '',
  /** An action waiting for the parent PIN on the wall (App shows the PIN pad); null = none. */
  pinAction: null as (() => void) | null,
  /** Dashboard edit mode (notes, shopping, events). Needs an admin: PIN session on the wall, Ingress as is. */
  editing: false,
  /** Arrange mode (inside edit mode): move, resize, hide and add widgets. Content editing stays without it. */
  arranging: false,
  /** The page on screen (App sets it): widget sheets hide a widget from this page. */
  page: 'family' as string,
  /** Set by an empty block's "Add" button: App turns edit mode on (asks the PIN on the wall) and clears it. */
  wantEdit: false,
  /** What an empty block's "Add" opens once edit mode is on. */
  afterEdit: null as (() => void) | null,
  weather: null as Weather | null,
  now: new Date(),
  /** Bumped on SSE `screens` events so Admin → Screens refreshes live. */
  screensSeq: 0,
});

async function loadBootstrap(): Promise<void> {
  // A live "ha" / "settings" event during this request is newer than the answer (lib/fresh.ts).
  const ha = mark('ha');
  const st = mark('settings');
  const b = await api<Bootstrap>('/bootstrap');
  if (!stale('settings', st)) app.settings = { ...b.settings, layout: normalizeLayout(b.settings.layout) };
  app.haConfigured = b.ha.configured;
  if (!stale('ha', ha)) app.haConnected = b.ha.connected;
  app.actor = b.actor;
  app.full = b.full_admin;
  app.mcpEnabled = b.mcp_enabled === true;
  app.pinSet = b.pinSet;
  app.admin = b.actor === 'ingress' || hasAdminToken();
}

export async function loadWeather(): Promise<void> {
  try {
    app.weather = await api<Weather>('/weather');
  } catch {
    app.weather = { available: false, reason: 'unreachable' };
  }
}

export function setAdminSession(token: string | null, notice = ''): void {
  setAdminToken(token);
  app.admin = app.actor === 'ingress' || token !== null;
  app.adminNotice = notice;
  if (!app.admin) app.editing = app.arranging = false; // session expired or logged out: edit mode ends with it
  void loadAdvent(); // an admin sees the texts of doors still closed (to edit them); without one they are gone again
}

setAdminExpiredHandler(() => setAdminSession(null, 'admin.sessionExpired'));

/** SECURITY: on the kiosk, closing a parent screen ends the PIN session (Ingress has none). */
export function endKioskSession(): void {
  if (app.editing) return; // edit mode owns the session until "Done" (or the 5 min idle expiry)
  if (app.actor !== 'ingress' && hasAdminToken()) {
    void api('/admin/logout', { method: 'POST', body: {} }).catch(() => {});
    setAdminSession(null);
  }
}

/** Ends dashboard edit mode and, on the wall, the PIN session that enabled it. */
export function stopEditing(): void {
  app.editing = false;
  app.arranging = false;
  endKioskSession();
}

export async function refreshBootstrap(): Promise<void> {
  await loadBootstrap();
}

function tickClock(): void {
  if (app.unpaired) return;
  app.now = new Date();
  // On the hour: covers midnight (new chores day) and the morning/afternoon/evening switch.
  if (app.now.getMinutes() === 0) void loadFamily();
  if (app.now.getMinutes() === 0) void loadQuote(); // a new day starts on an hour (any time zone we support)
  if (app.now.getMinutes() === 0) void loadAdvent(); // a new door
  if (app.now.getMinutes() % 5 === 0) void loadAgenda(); // "next up" moves on as events end
  if (app.now.getMinutes() === 2) void loadStats(); // a new hourly point exists
  // Re-align to the next minute so the clock never lags behind real time.
  setTimeout(tickClock, 60_000 - (Date.now() % 60_000) + 50);
}

// EventSource retries by itself after a dropped connection, but gives up for good when the server
// answers with an error status (e.g. 503 when too many screens are connected). Then we reconnect
// ourselves with a capped backoff, so the wall screen never stays frozen until someone reloads it.
let sseRetryMs = 2000;
let holdReload = false;
let activeEs: EventSource | null = null;
let sseTimer: ReturnType<typeof setTimeout> | undefined;

function markUnpaired(): void {
  app.unpaired = true;
  clearTimeout(sseTimer);
  activeEs?.close();
  activeEs = null;
}

setUnpairedHandler(markUnpaired);

/** The screen that restores a backup shows its own message first, then reloads. */
export function holdReloadForRestore(on: boolean): void {
  holdReload = on;
}

function connectEvents(): void {
  if (app.unpaired) return;
  const es = new EventSource('./api/events');
  activeEs = es;
  es.addEventListener('error', () => {
    app.serverConnected = false;
    if (es.readyState !== EventSource.CLOSED) return; // the browser is already retrying
    es.close();
    if (activeEs === es) activeEs = null;
    void api('/bootstrap').catch(() => {}); // refused because the screen was removed? api() switches into pairing
    if (!app.unpaired) sseTimer = setTimeout(connectEvents, sseRetryMs);
    sseRetryMs = Math.min(sseRetryMs * 2, 60_000);
  });
  es.addEventListener('hello', () => {
    sseRetryMs = 2000;
    app.serverConnected = true;
    // Fires on every (re)connect: resync everything we may have missed.
    void loadBootstrap().then(loadAdvent); // needs the modules
    void loadWeather();
    void loadDashboard();
    void loadFamily();
    void loadAgenda();
    void loadNotes();
    void loadQuote();
    void loadStats();
    void loadAlerts();
  });
  // After a restore everything changed at once: start over (the restoring screen reloads itself after its message).
  es.addEventListener('reload', () => {
    if (!holdReload) location.reload();
  });
  es.addEventListener('family', () => {
    void loadFamily();
    void loadAdvent(); // members (one calendar each) may have changed
  });
  es.addEventListener('agenda', () => void loadAgenda());
  es.addEventListener('notes', () => void loadNotes());
  es.addEventListener('quote', () => void loadQuote());
  es.addEventListener('stats', () => void loadStats());
  es.addEventListener('stat', (e) => applyStat(JSON.parse((e as MessageEvent).data) as Omit<Tile, 'points'>));
  es.addEventListener('alerts', (e) => {
    bump('alerts');
    ins.alerts = (JSON.parse((e as MessageEvent).data) as { alerts: Alert[] }).alerts;
    void loadClosedAlerts(); // an alert that ended joins the history
  });
  es.addEventListener('celebrate', (e) => celebrate(JSON.parse((e as MessageEvent).data) as Celebration));
  es.addEventListener('entity', (e) => applyEntity(JSON.parse((e as MessageEvent).data) as EntityView));
  es.addEventListener('bindings', () => void loadDashboard());
  es.addEventListener('wall', (e) => {
    const w = JSON.parse((e as MessageEvent).data) as { action: string; camera?: string | null };
    wallAction(w.action, w.camera ?? null);
  });
  es.addEventListener('camera_alert', (e) => cameraAlert((JSON.parse((e as MessageEvent).data) as { entity_id: string }).entity_id));
  es.addEventListener('ha', (e) => {
    bump('ha');
    app.haConnected = (JSON.parse((e as MessageEvent).data) as { connected: boolean }).connected;
    if (app.haConnected) {
      void loadWeather();
      void loadDashboard();
    }
  });
  es.addEventListener('settings', (e) => {
    bump('settings');
    const prev = app.settings.weather_entity;
    const next = JSON.parse((e as MessageEvent).data) as Settings;
    app.settings = { ...next, layout: normalizeLayout(next.layout) };
    if (prev !== app.settings.weather_entity) void loadWeather();
    void loadQuote(); // turned on/off, list or time zone changed
    void loadAdvent();
  });
  es.addEventListener('advent', () => void loadAdvent());
  es.addEventListener('screens', () => {
    app.screensSeq += 1;
  });
  es.addEventListener('weather', (e) => {
    if (!app.weather?.available) return;
    Object.assign(app.weather, JSON.parse((e as MessageEvent).data));
  });
}

export async function start(): Promise<void> {
  tickClock();
  try {
    await loadBootstrap();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401 && e.message === 'pairing_required') {
      markUnpaired();
      return;
    }
    app.ready = true;
    throw e;
  }
  app.ready = true;
  await Promise.all([loadWeather(), loadDashboard(), loadFamily(), loadAgenda(), loadNotes(), loadQuote(), loadStats(), loadAlerts()]);
  connectEvents();
  setInterval(() => {
    if (!app.unpaired) void loadWeather();
  }, 10 * 60_000);
}

/** PIN login shared by Admin and the parent sheet. Returns null on success, else an i18n key + params ('' = locked: the pad shows it). */
export async function loginWithPin(pin: string): Promise<{ key: string; params?: Record<string, number> } | null> {
  try {
    const r = await api<{ token: string }>('/admin/login', { method: 'POST', body: { pin } });
    setAdminSession(r.token);
    return null;
  } catch (e) {
    if (e instanceof ApiError && e.status === 429 && e.message === 'busy') return { key: 'admin.busy' };
    if (e instanceof ApiError && e.status === 429) {
      // SECURITY: display only; the server enforces the lock whatever the browser shows.
      app.pinLockedUntil = Date.now() + Number(e.data.retry_after_s ?? 0) * 1000;
      return { key: '' }; // the PIN pad shows the live countdown itself
    }
    return { key: 'admin.wrongPin' };
  }
}
