import type { Db } from './db.ts';
import { isValidTimeZone } from './family.ts';
import { DEFAULT_ADVENT, validateAdvent, type AdventSettings } from './advent.ts';
import { HOME_DEFAULTS, HOME_KEYS, validateHome, type HomeSettings } from './home-config.ts';
import { CUSTOM_PAGE, PAGES, isTitledBlock, pruneLayout, validateLayout, validatePagesOrder, type Layout } from './layout.ts';

export interface PageInfo {
  id: string;
  name: string | null;
  /** Key of the client's page icon set (an unknown key falls back to the default icon; never rendered as markup). */
  icon: string | null;
}
export const MAX_CUSTOM_PAGES = 8;
export const ACCENTS = ['amber', 'orange', 'coral', 'pink', 'violet', 'blue', 'teal', 'green'] as const;

/** Title of one block: `name` null = the built-in one; `show` = visible on the wall. */
export interface BlockTitle {
  id: string;
  name: string | null;
  show: boolean;
}
const MAX_BLOCK_TITLES = 60;

export interface PublicSettings extends HomeSettings {
  /** Language code of a file in translations/; the web falls back to English for an unknown one. */
  language: string;
  /** 12 or 24 hours (an old stored 'auto' reads as 24 h). */
  hour_cycle: 'h12' | 'h23';
  palette: 'light' | 'night' | 'warm' | 'contrast';
  /** Highlight colour ("on" devices, focus, alerts), on top of the palette. */
  /** A preset name, or any colour as `#rrggbb`. */
  accent: (typeof ACCENTS)[number] | `#${string}`;
  weather_entity: string | null;
  /** IANA zone that defines "today" for chores and streaks (the container itself runs in UTC). */
  time_zone: string;
  /** Publish points/chores to HA via MQTT discovery when a broker is available. */
  mqtt_enabled: boolean;
  /** Photo frame (kiosk only): after `frame_idle_minutes` without a touch. */
  frame_enabled: boolean;
  frame_idle_minutes: number;
  frame_interval_s: number;
  /** Night window ("HH:MM", family time zone) in which the frame is dimmed. */
  night_dim: boolean;
  night_start: string;
  night_end: string;
  /** HA To-do lists behind the Notes page (null = found automatically by name). */
  todo_shopping: string | null;
  todo_notes: string | null;
  /** HA To-do list with the thoughts of the day (null = the default list, created + filled once). */
  todo_quotes: string | null;
  /** Unused (replaced by `layout`); kept so old databases still validate. */
  plans_layout: 'side' | 'stack';
  /** Free grid layout of the dashboard (edit mode); null = the built-in default. See layout.ts. */
  layout: Layout | null;
  /** Order of the page tabs (ids from layout.ts PAGES and custom pages); empty = default order. */
  pages_order: string[];
  /** Page tabs: a new name / icon for a built-in page and the pages created in edit mode
   *  (`p<n>`, name required). COMPLIANCE: free text typed by the family (a tab title, e.g. "Kitchen"); it may hold a
   *  first name at most; kept in the settings (and so in backups), never sent to HA. */
  page_info: PageInfo[];
  /** Block titles set in edit mode (no entry = built-in title and visibility). COMPLIANCE: free text typed by the family
   *  (e.g. "Groceries"); it may hold a first name at most; kept in the settings (and backups), never sent to HA. */
  block_titles: BlockTitle[];
  /** Thought of the day under the weather (texts live in an HA To-do list, see ha/todo.ts). */
  quote_enabled: boolean;
  /** Floor plans offer a second view: their devices as tiles grouped by room. */
  plan_rooms_enabled: boolean;
  /** Agenda columns per member or per day of the coming week. */
  agenda_view: 'members' | 'week';
  /** The `night` palette between night_start and night_end (the chosen palette the rest of the day). */
  auto_night: boolean;
  /** The wall goes back to the first page after this many idle minutes (0 = never). */
  home_return_minutes: number;
  /** A second time zone under the clock (e.g. relatives abroad); null = none. Only a zone name is kept. */
  clock_zone2: string | null;
  /**
   * Photo frame albums = first-level folders of the photos folder (null = every photo).
   * COMPLIANCE: folder names can describe people or trips; kept only as chosen by a parent, never sent to the wall.
   */
  frame_albums: string[] | null;
  /** Photos taken on this day in earlier years (EXIF date only) come first, with "N years ago". */
  frame_on_this_day: boolean;
  /** What the frame shows beside the clock: built-in items, or `b:<binding id>` for a value already on the dashboard. */
  frame_items: string[];
  /** On the wall, the first touch after the night window shows a short "good morning" screen. */
  good_morning: boolean;
  /** Radio stations a media player can play: the only media URLs Family Hub ever sends to HA. */
  radio_presets: RadioPreset[];
  /** NVR: the cameras of the camera view, in order. SECURITY: chosen by a parent only; these
   *  (and cameras in a widget) are the only cameras the wall can fetch. */
  nvr_cameras: string[];
  /** NVR: cameras per screen when the view opens; 'all' = as many as needed for all (up to 8). */
  nvr_layout: 'all' | 1 | 2 | 4 | 6 | 8;
  /** The photo frame as a widget: its look (a frame like a physical one, or none), how often the photo
   *  changes, and whether the photo fills the widget (cover) or shows whole (contain). */
  photo_widget: PhotoWidget;
  /** Modules: a module turned off
   *  hides its page, its widgets everywhere and its actions (buttons, triggers, automatic ticks); its data stays. The
   *  photo frame keeps its own `frame_enabled`. SECURITY: with `nvr` off the wall can no longer fetch the NVR cameras. */
  modules: Modules;
  /** Advent calendar (module `advent`, off by default): month, doors, calendars, scene, auto show. */
  advent: AdventSettings;
}
export const MODULE_KEYS = ['family', 'agenda', 'notes', 'home', 'nvr', 'advent'] as const;
export type Modules = Record<(typeof MODULE_KEYS)[number], boolean>;
/** The modules that are pages: at least one of them stays on (the wall needs a page). */
const PAGE_MODULES = ['family', 'agenda', 'notes', 'home', 'advent'] as const;
export const MAX_NVR = 16;
export const PHOTO_BORDERS = ['none', 'thin', 'white', 'black', 'wood'] as const;
export interface PhotoWidget {
  border: (typeof PHOTO_BORDERS)[number];
  interval_s: number;
  fit: 'cover' | 'contain';
}
const PHOTO_KEYS = ['border', 'interval_s', 'fit'];
const FRAME_ITEM = /^(weather|event|shopping|pinned|advent|charts|b:[1-9]\d{0,8})$/;

/** A whole or partial `photo_widget` over the current one; null = invalid. */
function validatePhotoWidget(v: unknown, cur: PhotoWidget): PhotoWidget | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v) || Object.keys(v).some((k) => !PHOTO_KEYS.includes(k))) return null;
  const n = { ...cur, ...(v as Partial<PhotoWidget>) };
  if (!(PHOTO_BORDERS as readonly unknown[]).includes(n.border)) return null;
  if (!Number.isInteger(n.interval_s) || n.interval_s < 10 || n.interval_s > 600) return null;
  if (n.fit !== 'cover' && n.fit !== 'contain') return null;
  return { border: n.border, interval_s: n.interval_s, fit: n.fit };
}
const NVR_CAMERA = /^camera\.[a-z0-9_]{1,100}$/;

export interface RadioPreset {
  name: string;
  url: string;
}
export const MAX_RADIO = 12;
/** One preset: a short name and an http(s) stream URL without credentials. SECURITY: set by a parent only. */
export function isRadioPreset(v: unknown): v is RadioPreset {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  if (Object.keys(o).some((k) => k !== 'name' && k !== 'url')) return false;
  if (typeof o.name !== 'string' || o.name.trim().length < 1 || o.name.length > 40 || /[\u0000-\u001f\u007f]/.test(o.name)) return false;
  if (typeof o.url !== 'string' || o.url.length > 300) return false;
  try {
    const u = new URL(o.url);
    return (u.protocol === 'http:' || u.protocol === 'https:') && !u.username && !u.password && u.href === o.url;
  } catch {
    return false;
  }
}

/** An album name as chosen in Admin: one folder name, no path, no hidden folder. */
export const isAlbumName = (v: unknown): v is string =>
  typeof v === 'string' && v.length >= 1 && v.length <= 100 && !/[\/\\\u0000-\u001f\u007f]/.test(v) && !v.startsWith('.');

export const DEFAULT_SETTINGS: PublicSettings = {
  language: 'en',
  hour_cycle: 'h23',
  palette: 'light',
  accent: 'amber',
  weather_entity: null,
  time_zone: 'Europe/Bucharest',
  mqtt_enabled: true,
  frame_enabled: true,
  frame_idle_minutes: 5,
  frame_interval_s: 30,
  night_dim: true,
  night_start: '23:00',
  night_end: '07:00',
  todo_shopping: null,
  todo_notes: null,
  todo_quotes: null,
  plans_layout: 'side',
  quote_enabled: true,
  plan_rooms_enabled: true,
  layout: null,
  pages_order: [],
  page_info: [],
  block_titles: [],
  agenda_view: 'members',
  auto_night: false,
  home_return_minutes: 0,
  clock_zone2: null,
  frame_albums: null,
  frame_on_this_day: true,
  frame_items: ['weather', 'pinned', 'advent', 'charts'],
  good_morning: true,
  nvr_cameras: [],
  nvr_layout: 'all',
  photo_widget: { border: 'white', interval_s: 30, fit: 'cover' },
  // Advent is seasonal: off until a parent turns it on.
  modules: { family: true, agenda: true, notes: true, home: true, nvr: true, advent: false },
  advent: DEFAULT_ADVENT,
  // Public station streams, editable in Admin → General.
  radio_presets: [
    { name: 'Itsy Bitsy', url: 'http://live.itsybitsy.ro:8000/itsybitsy' },
    { name: 'Magic FM', url: 'https://live.magicfm.ro/magicfm.aacp' },
  ],
  ...HOME_DEFAULTS,
};

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

const ENUMS = {
  hour_cycle: ['h12', 'h23'],
  palette: ['light', 'night', 'warm', 'contrast'],
  plans_layout: ['side', 'stack'],
  accent: ACCENTS,
  agenda_view: ['members', 'week'],
} as const;

function getRaw(db: Db, key: string): unknown {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? JSON.parse(row.value) : undefined;
}

function setRaw(db: Db, key: string, value: unknown): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, JSON.stringify(value));
}

/** Only known keys are ever returned, so secrets stored in the same table (pin_hash) cannot leak. */
/** True when a value is stored (not just the default). */
export const hasSetting = (db: Db, key: keyof PublicSettings): boolean => getRaw(db, key) !== undefined;

export function readSettings(db: Db): PublicSettings {
  const out: PublicSettings = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof PublicSettings>) {
    const v = getRaw(db, key);
    if (v !== undefined) (out as unknown as Record<string, unknown>)[key] = v;
  }
  if ((out.hour_cycle as string) === 'auto') out.hour_cycle = 'h23'; // stored before 12/24 only
  out.modules = { ...DEFAULT_SETTINGS.modules, ...out.modules }; // a module added later starts as its default
  // Known fields only (a field dropped later must not linger), defaults for missing ones.
  out.photo_widget = validatePhotoWidget(out.photo_widget, DEFAULT_SETTINGS.photo_widget) ?? DEFAULT_SETTINGS.photo_widget;
  out.advent = validateAdvent(Object.fromEntries(Object.entries(out.advent ?? {}).filter(([k]) => k in DEFAULT_ADVENT)), DEFAULT_ADVENT) ?? DEFAULT_ADVENT;

  return out;
}

export type PatchResult =
  | { ok: true; patch: Partial<PublicSettings> }
  | { ok: false; error: string };

// SECURITY: page names are untrusted text; trimmed, 1-24 characters, no control characters (shown as text only).
function validatePageInfo(v: unknown): PageInfo[] | null {
  if (!Array.isArray(v) || v.length > PAGES.length + MAX_CUSTOM_PAGES) return null;
  const out: PageInfo[] = [];
  for (const e of v) {
    if (typeof e !== 'object' || e === null || Array.isArray(e)) return null;
    const keys = Object.keys(e);
    if (keys.length !== 3 || !['id', 'name', 'icon'].every((k) => keys.includes(k))) return null;
    const { id, name, icon } = e as Record<string, unknown>;
    if (typeof id !== 'string' || !((PAGES as readonly string[]).includes(id) || CUSTOM_PAGE.test(id))) return null;
    if (out.some((p) => p.id === id)) return null;
    let n: string | null = null;
    if (name !== null) {
      if (typeof name !== 'string') return null;
      n = name.trim();
      if (!n || [...n].length > 24 || /[\u0000-\u001f\u007f-\u009f]/.test(n)) return null;
    }
    if (n === null && CUSTOM_PAGE.test(id)) return null;
    if (icon !== null && (typeof icon !== 'string' || !/^[a-z0-9-]{1,40}$/.test(icon))) return null;
    out.push({ id, name: n, icon: icon as string | null });
  }
  return out.filter((p) => CUSTOM_PAGE.test(p.id)).length > MAX_CUSTOM_PAGES ? null : out;
}

// SECURITY: block titles are untrusted text: known block ids only, trimmed, 1-40 characters, no control characters.
function validateBlockTitles(v: unknown): BlockTitle[] | null {
  if (!Array.isArray(v) || v.length > MAX_BLOCK_TITLES) return null;
  const out: BlockTitle[] = [];
  for (const e of v) {
    if (typeof e !== 'object' || e === null || Array.isArray(e)) return null;
    const keys = Object.keys(e);
    if (keys.length !== 3 || !['id', 'name', 'show'].every((k) => keys.includes(k))) return null;
    const { id, name, show } = e as Record<string, unknown>;
    if (typeof id !== 'string' || !isTitledBlock(id) || out.some((x) => x.id === id) || typeof show !== 'boolean') return null;
    let n: string | null = null;
    if (name !== null) {
      if (typeof name !== 'string') return null;
      n = name.trim();
      if (!n || [...n].length > 40 || /[\u0000-\u001f\u007f-\u009f]/.test(n)) return null;
    }
    out.push({ id, name: n, show });
  }
  return out;
}

const customIds = (info: readonly PageInfo[]): string[] => info.map((p) => p.id).filter((id) => CUSTOM_PAGE.test(id));

/** `current` = the stored settings (layout and page order may name custom pages; a restore passes the defaults). */
export function validateSettingsPatch(input: unknown, current: PublicSettings = DEFAULT_SETTINGS): PatchResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, error: 'invalid_body' };
  }
  const patch: Partial<PublicSettings> = {};
  const body = input as Record<string, unknown>;
  // Pages first: the layout and the tab order are checked against the pages they will exist with.
  if ('page_info' in body) {
    const info = validatePageInfo(body.page_info);
    if (!info) return { ok: false, error: 'invalid_page_info' };
    patch.page_info = info;
    // A deleted custom page takes its layout entries and tab position with it (unless sent in the same patch).
    const custom = customIds(info);
    if (!('layout' in body) && current.layout) patch.layout = pruneLayout(current.layout, custom);
    if (!('pages_order' in body)) patch.pages_order = current.pages_order.filter((p) => (PAGES as readonly string[]).includes(p) || custom.includes(p));
  }
  const custom = customIds(patch.page_info ?? current.page_info);
  for (const [key, value] of Object.entries(body)) {
    if (key === 'page_info') {
      continue;
    } else if (key === 'block_titles') {
      const bt = validateBlockTitles(value);
      if (!bt) return { ok: false, error: 'invalid_block_titles' };
      patch.block_titles = bt;
    } else if (key === 'hour_cycle' && value === 'auto') {
      patch.hour_cycle = 'h23'; // an older backup or client: "automatic" meant 24 h
    } else if (key === 'accent' && typeof value === 'string' && HEX_COLOR.test(value)) {
      // SECURITY: six hex digits only, so the value is safe to use as a CSS colour.
      patch.accent = value.toLowerCase() as `#${string}`;
    } else if (key === 'language') {
      // SECURITY: a short language code only (the server passes it on to Home Assistant).
      if (typeof value !== 'string' || !/^[a-z]{2,3}(-[A-Z]{2})?$/.test(value)) return { ok: false, error: 'invalid_language' };
      patch.language = value;
    } else if (key === 'hour_cycle' || key === 'palette' || key === 'plans_layout' || key === 'accent' || key === 'agenda_view') {
      if (typeof value !== 'string' || !(ENUMS[key] as readonly string[]).includes(value)) {
        return { ok: false, error: `invalid_${key}` };
      }
      (patch as Record<string, unknown>)[key] = value;
    } else if (key === 'weather_entity') {
      if (value !== null && (typeof value !== 'string' || !/^weather\.[a-z0-9_]+$/.test(value))) {
        return { ok: false, error: 'invalid_weather_entity' };
      }
      patch.weather_entity = value as string | null;
    } else if (key === 'todo_shopping' || key === 'todo_notes' || key === 'todo_quotes') {
      if (value !== null && (typeof value !== 'string' || !/^todo\.[a-z0-9_]+$/.test(value))) return { ok: false, error: `invalid_${key}` };
      patch[key] = value as string | null;
    } else if (key === 'layout') {
      const l = value === null ? null : validateLayout(value, custom);
      if (value !== null && !l) return { ok: false, error: 'invalid_layout' };
      patch.layout = l;
    } else if (key === 'pages_order') {
      const o = validatePagesOrder(value, custom);
      if (!o) return { ok: false, error: 'invalid_pages_order' };
      patch.pages_order = o;
    } else if (key === 'time_zone') {
      if (!isValidTimeZone(value)) return { ok: false, error: 'invalid_time_zone' };
      patch.time_zone = value;
    } else if (key === 'clock_zone2') {
      if (value !== null && !isValidTimeZone(value)) return { ok: false, error: 'invalid_clock_zone2' };
      patch.clock_zone2 = value as string | null;
    } else if ((HOME_KEYS as string[]).includes(key)) {
      const k = key as keyof HomeSettings;
      const v = k === 'announce_tts' && value === null ? null : validateHome(k, value);
      if (v === null && !(k === 'announce_tts' && value === null)) return { ok: false, error: `invalid_${key}` };
      (patch as Record<string, unknown>)[key] = v;
    } else if (key === 'advent') {
      // A partial object changes only the fields it names; the route also checks the scene is offered.
      const a = validateAdvent(value, current.advent);
      if (!a) return { ok: false, error: 'invalid_advent' };
      patch.advent = a;
    } else if (key === 'photo_widget') {
      const p = validatePhotoWidget(value, current.photo_widget);
      if (!p) return { ok: false, error: 'invalid_photo_widget' };
      patch.photo_widget = p;
    } else if (key === 'nvr_layout') {
      if (value !== 'all' && ![1, 2, 4, 6, 8].includes(value as number)) return { ok: false, error: 'invalid_nvr_layout' };
      patch.nvr_layout = value as PublicSettings['nvr_layout'];
    } else if (key === 'modules') {
      // A partial object changes only the modules it names.
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, error: 'invalid_modules' };
      const v = value as Record<string, unknown>;
      if (!Object.entries(v).every(([k, x]) => (MODULE_KEYS as readonly string[]).includes(k) && typeof x === 'boolean')) return { ok: false, error: 'invalid_modules' };
      const next = { ...current.modules, ...(v as Partial<Modules>) };
      if (!PAGE_MODULES.some((k) => next[k])) return { ok: false, error: 'no_page_module' };
      patch.modules = next;
    } else if (key === 'nvr_cameras') {
      // Shape only here; the route also checks every camera is offered by the picker (exists, not hidden / disabled).
      if (!Array.isArray(value) || value.length > MAX_NVR || !value.every((v) => typeof v === 'string' && NVR_CAMERA.test(v)) || new Set(value).size !== value.length) {
        return { ok: false, error: 'invalid_nvr_cameras' };
      }
      patch.nvr_cameras = [...(value as string[])];
    } else if (key === 'radio_presets') {
      if (!Array.isArray(value) || value.length > MAX_RADIO || !value.every(isRadioPreset)) return { ok: false, error: 'invalid_radio_presets' };
      patch.radio_presets = (value as RadioPreset[]).map((p) => ({ name: p.name.trim(), url: p.url }));
    } else if (key === 'frame_albums') {
      if (value !== null && (!Array.isArray(value) || value.length > 50 || !value.every(isAlbumName) || new Set(value).size !== value.length)) {
        return { ok: false, error: 'invalid_frame_albums' };
      }
      patch.frame_albums = value as string[] | null;
    } else if (key === 'frame_items') {
      const values = Array.isArray(value) && value.length <= 12 && value.every((v) => typeof v === 'string' && FRAME_ITEM.test(v)) ? (value as string[]) : null;
      if (!values || new Set(values).size !== values.length || values.filter((v) => v.startsWith('b:')).length > 6) return { ok: false, error: 'invalid_frame_items' };
      patch.frame_items = [...values];
    } else if (key === 'home_return_minutes') {
      if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 60) return { ok: false, error: 'invalid_home_return_minutes' };
      patch.home_return_minutes = value as number;
    } else if (key === 'mqtt_enabled' || key === 'frame_enabled' || key === 'night_dim' || key === 'quote_enabled' || key === 'plan_rooms_enabled' || key === 'auto_night' || key === 'frame_on_this_day' || key === 'good_morning') {
      if (typeof value !== 'boolean') return { ok: false, error: `invalid_${key}` };
      patch[key] = value;
    } else if (key === 'frame_idle_minutes') {
      if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 120) return { ok: false, error: 'invalid_frame_idle_minutes' };
      patch.frame_idle_minutes = value as number;
    } else if (key === 'frame_interval_s') {
      if (!Number.isInteger(value) || (value as number) < 10 || (value as number) > 600) return { ok: false, error: 'invalid_frame_interval_s' };
      patch.frame_interval_s = value as number;
    } else if (key === 'night_start' || key === 'night_end') {
      if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return { ok: false, error: `invalid_${key}` };
      patch[key] = value;
    } else {
      return { ok: false, error: `unknown_key_${key}` };
    }
  }
  return { ok: true, patch };
}

export function writeSettings(db: Db, patch: Partial<PublicSettings>): PublicSettings {
  for (const [k, v] of Object.entries(patch)) setRaw(db, k, v);
  return readSettings(db);
}

// SECURITY: secrets (pin_hash) use these helpers and are never part of PublicSettings.
export function getSecret(db: Db, key: string): string | null {
  const v = getRaw(db, `secret:${key}`);
  return typeof v === 'string' ? v : null;
}

export function setSecret(db: Db, key: string, value: string): void {
  setRaw(db, `secret:${key}`, value);
}

// Internal bookkeeping (not settings, not secrets), e.g. which MQTT discovery topics exist.
export function getInternal(db: Db, key: string): unknown {
  return getRaw(db, `internal:${key}`);
}

export function setInternal(db: Db, key: string, value: unknown): void {
  setRaw(db, `internal:${key}`, value);
}
