// What the browser may know about an entity: a small, kind-specific view - never the raw
// attribute bag (which can contain tokens, URLs or personal data for some integrations).
import type { HaState } from './ha/client.ts';

export const CONTROL_DOMAINS = ['light', 'switch', 'climate', 'scene', 'media_player', 'vacuum', 'script', 'fan', 'valve'] as const;
/** Shown (value / on-off / picture) but never controlled: the allowlist has no service for them. */
export const DISPLAY_DOMAINS = ['sensor', 'binary_sensor', 'camera', 'select'] as const;
/** Never offered in the picker: selects only as camera companions. */
export const NOT_OFFERED: readonly string[] = ['select'];
export type Kind = (typeof CONTROL_DOMAINS)[number] | (typeof DISPLAY_DOMAINS)[number];

export function kindOf(entityId: string): Kind | null {
  const domain = entityId.split('.')[0] ?? '';
  return ([...CONTROL_DOMAINS, ...DISPLAY_DOMAINS] as readonly string[]).includes(domain) ? (domain as Kind) : null;
}

export interface EntityView {
  entity_id: string;
  kind: Kind;
  name: string;
  state: string;
  brightness_pct?: number | null;
  dimmable?: boolean;
  /** Light can take a colour (rgb/hs/xy modes); `rgb` is the current colour when on. */
  color?: boolean;
  rgb?: [number, number, number] | null;
  /** Warm / cool white: the light's own kelvin range; `k` = current white when on in that mode, else null. */
  ct?: { min: number; max: number; k: number | null };
  current_temp?: number | null;
  target_temp?: number | null;
  min_temp?: number | null;
  max_temp?: number | null;
  step?: number | null;
  hvac_action?: string | null;
  /** sensor / binary_sensor: unit and device class only (HA's own vocabulary, used to pick an icon). */
  unit?: string | null;
  device_class?: string | null;
  /** media_player: what is playing, one short line (title - artist, else app / source). Read-only. */
  playing?: string | null;
  /** media_player: volume 0-100, mute, current source and the device's own source list (short names only). */
  volume?: number | null;
  muted?: boolean | null;
  source?: string | null;
  sources?: string[];
  /** What the device supports, from supported_features: play, pause, next, prev, volume, mute, source, play_media, power. */
  can?: string[];
  /**
   * A cache key for the cover art, served by the backend (`/api/media/<entity>/art?v=`); null = none.
   * SECURITY: HA's entity_picture carries an access token, so the URL itself never reaches the browser.
   */
  art?: string | null;
  /** vacuum: battery %, the integration's status line (short), supported actions. */
  battery?: number | null;
  status?: string | null;
  /** camera: a live stream is available (HA supported_features STREAM). The picture comes from the backend proxy. */
  stream?: boolean;
  /** Any kind: when the entity does not answer, since when (ISO), so the wall can say "not answering for 3 h". */
  since?: string | null;
  /** sensor (enum) / select / vacuum ...: HA's own translated name of the state in the family language. */
  state_text?: string | null;
  /** media_player: shuffle / repeat, position and length (s) with the time HA measured it, group members, sound modes. */
  shuffle?: boolean | null;
  repeat?: string | null;
  position?: number | null;
  duration?: number | null;
  position_at?: string | null;
  group?: string[];
  sound_mode?: string | null;
  sound_modes?: string[];
  /** Music Assistant player (radio goes through Music Assistant). */
  ma?: boolean;
  /** light: the effects the light lists (WLED...) and the current one. */
  effects?: string[];
  effect?: string | null;
  /** vacuum: suction levels, rooms of its map (id + name), consumables left (%), error / water warning, map camera. */
  fan_speed?: string | null;
  fan_speeds?: string[];
  rooms?: Array<{ id: number; name: string }>;
  parts?: Record<string, number>;
  error?: string | null;
  map?: string | null;
  /** fan: speed % and preset. */
  percentage?: number | null;
  preset?: string | null;
  presets?: string[];
}

/** What a view may look up besides the entity itself (registry facts, translations, other states). */
export interface ViewContext {
  text?: (id: string, state: string, deviceClass: string | null) => string | null;
  get?: (id: string) => HaState | undefined;
  sameDevice?: (id: string) => string[];
}

// HA media_player / vacuum feature bits (homeassistant.components.*.const).
const MP = { pause: 1, volume: 4, mute: 8, prev: 16, next: 32, on: 128, off: 256, play_media: 512, source: 2048, play: 16384 } as const;
const VAC = { pause: 4, stop: 8, return_to_base: 16, fan_speed: 32, locate: 512, start: 8192 } as const;
const MP_MORE = { seek: 2, sound_mode: 65536, shuffle: 32768, repeat: 262144, group: 524288 } as const;
const FAN = { speed: 1, preset: 8, off: 16, on: 32 } as const;
const list = (v: unknown, n: number, max = 40): string[] => (Array.isArray(v) ? v.map((x) => clean(x, max)).filter((x): x is string => !!x).slice(0, n) : []);
const NO_ERROR = /^(no[_ ]?error|none|ok|normal|no[_ ]?warning|-)?$/i;
const bits = <T extends Record<string, number>>(f: number, table: T): string[] => Object.entries(table).filter(([, b]) => (f & b) !== 0).map(([k]) => k);
const clean = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.trim() ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : null;
/** Cover art only through HA's own proxy path (never an external URL, never the token): a short hash as cache key. */
export function artKey(picture: unknown): string | null {
  if (typeof picture !== 'string' || !picture.startsWith('/api/media_player_proxy/')) return null;
  let h = 0;
  for (let i = 0; i < picture.length; i++) h = (Math.imul(h, 31) + picture.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
const str = (v: unknown, max = 40): string | null => (typeof v === 'string' && v.length <= max ? v : null);

const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const DIM_MODES = ['brightness', 'color_temp', 'hs', 'xy', 'rgb', 'rgbw', 'rgbww', 'white'];
const COLOR_MODES = ['hs', 'xy', 'rgb', 'rgbw', 'rgbww'];
const rgbOf = (v: unknown): [number, number, number] | null =>
  Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every((x) => typeof x === 'number' && x >= 0 && x <= 255)
    ? (v.slice(0, 3).map((x) => Math.round(x as number)) as [number, number, number])
    : null;

/** HA can join a device and an entity of the same name: "Ground floor robot Ground floor robot". Say it once. */
export function singleName(name: string): string {
  // The two halves can differ in case or spacing ("Air purifier  Air Purifier").
  const half = /^(.+) \1$/i.exec(name.replace(/\s+/g, ' ').trim())?.[1];
  // Only repeated phrases: a one-word repeat ("Tom Tom") can be the real name.
  return half?.includes(' ') ? half : name;
}

export function entityView(s: HaState, ctx: ViewContext = {}): EntityView {
  const kind = kindOf(s.entity_id) ?? 'switch';
  const a = s.attributes;
  const view: EntityView = {
    entity_id: s.entity_id,
    kind,
    name: typeof a.friendly_name === 'string' ? singleName(a.friendly_name) : s.entity_id,
    state: s.state,
  };
  if (s.state === 'unavailable' || s.state === 'unknown') view.since = typeof s.last_changed === 'string' ? s.last_changed : null;
  const dc0 = typeof a.device_class === 'string' ? a.device_class : null;
  if (ctx.text && !['light', 'switch', 'climate', 'scene', 'script', 'camera'].includes(kind)) {
    const tx = ctx.text(s.entity_id, s.state, dc0);
    if (tx) view.state_text = tx.slice(0, 60);
  }
  if (kind === 'light') {
    const b = n(a.brightness);
    view.brightness_pct = b === null ? null : Math.round((b / 255) * 100);
    const modes = Array.isArray(a.supported_color_modes) ? (a.supported_color_modes as string[]) : [];
    view.dimmable = modes.some((m) => DIM_MODES.includes(m));
    view.color = modes.some((m) => COLOR_MODES.includes(m));
    // In the white mode HA still reports an approximate rgb_color: that is not a colour the family picked.
    if (view.color) view.rgb = s.state === 'on' && a.color_mode !== 'color_temp' ? rgbOf(a.rgb_color) : null;
    if (modes.includes('color_temp')) {
      // Kept inside the allowlist range (1000-12000 K) so every value the sheet offers can be sent.
      const kv = (v: unknown, d: number): number => Math.round(Math.max(1000, Math.min(12000, n(v) ?? d)));
      const min = kv(a.min_color_temp_kelvin, 2000);
      const max = Math.max(min + 100, kv(a.max_color_temp_kelvin, 6500));
      const k = n(a.color_temp_kelvin);
      view.ct = { min, max: Math.min(12000, max), k: s.state === 'on' && a.color_mode === 'color_temp' && k !== null ? kv(k, min) : null };
    }
    view.effects = list(a.effect_list, 60, 60);
    view.effect = view.effects.length ? clean(a.effect, 60) : null;
  } else if (kind === 'climate') {
    view.current_temp = n(a.current_temperature);
    view.target_temp = n(a.temperature);
    view.min_temp = n(a.min_temp);
    view.max_temp = n(a.max_temp);
    view.step = n(a.target_temp_step) ?? n(a.precision);
    view.hvac_action = typeof a.hvac_action === 'string' ? a.hvac_action : null;
  } else if (kind === 'media_player') {
    const clip = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60) : null);
    const title = clip(a.media_title);
    const artist = clip(a.media_artist);
    const idle = ['off', 'standby', 'unavailable', 'unknown'].includes(s.state);
    view.playing = idle ? null : title ? (artist ? `${title} – ${artist}` : title) : (clip(a.app_name) ?? clip(a.source));
    const f = n(a.supported_features) ?? 0;
    view.can = bits(f, MP);
    const vol = n(a.volume_level);
    view.volume = vol === null ? null : Math.round(Math.min(1, Math.max(0, vol)) * 100);
    view.muted = typeof a.is_volume_muted === 'boolean' ? a.is_volume_muted : null;
    view.source = clean(a.source, 40);
    view.sources = Array.isArray(a.source_list) ? (a.source_list as unknown[]).map((x) => clean(x, 40)).filter((x): x is string => !!x).slice(0, 30) : [];
    view.art = idle ? null : artKey(a.entity_picture);
    view.can = [...view.can, ...bits(f, MP_MORE)];
    view.shuffle = typeof a.shuffle === 'boolean' ? a.shuffle : null;
    view.repeat = typeof a.repeat === 'string' ? a.repeat : null;
    view.position = n(a.media_position);
    view.duration = n(a.media_duration);
    view.position_at = typeof a.media_position_updated_at === 'string' ? a.media_position_updated_at : null;
    view.group = Array.isArray(a.group_members) ? (a.group_members as unknown[]).filter((x): x is string => typeof x === 'string' && /^media_player\.[a-z0-9_]+$/.test(x)).slice(0, 12) : [];
    view.sound_modes = list(a.sound_mode_list, 30);
    view.sound_mode = clean(a.sound_mode, 40);
    view.ma = typeof a.mass_player_type === 'string';
  } else if (kind === 'vacuum') {
    const b = n(a.battery_level);
    view.battery = b === null ? null : Math.round(b);
    view.status = clean(a.status, 40);
    view.can = bits(n(a.supported_features) ?? 0, VAC);
    view.fan_speeds = list(a.fan_speed_list, 12);
    view.fan_speed = clean(a.fan_speed, 40);
    const parts: Record<string, number> = {};
    for (const [k, key] of [['main_brush', 'main_brush_left'], ['side_brush', 'side_brush_left'], ['filter', 'filter_left'], ['mop', 'mop_pad_left'], ['sensor', 'sensor_dirty_left']] as const) {
      const v = n(a[key]);
      if (v !== null) parts[k] = Math.round(Math.max(0, Math.min(100, v)));
    }
    view.parts = parts;
    const err = clean(a.error, 60);
    const water = clean(a.low_water_warning, 60);
    view.error = err && !NO_ERROR.test(err) ? err : water && !NO_ERROR.test(water) ? water : null;
    // The map: a camera on the same HA device that lists rooms (Dreame); its picture comes through the camera proxy.
    const mapId = (ctx.sameDevice?.(s.entity_id) ?? []).find((x) => x.startsWith('camera.') && ctx.get?.(x)?.attributes.rooms);
    view.map = mapId ?? null;
    const raw = mapId ? ctx.get?.(mapId)?.attributes.rooms : null;
    const rooms: Array<{ id: number; name: string }> = [];
    // COMPLIANCE: room names describe the home (like floor-plan rooms); only id + name, only for a bound vacuum.
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>;
        if (typeof o.room_id === 'number' && typeof o.name === 'string') rooms.push({ id: o.room_id, name: clean(o.name, 40) ?? String(o.room_id) });
        else Object.values(o).forEach(walk);
      }
    };
    walk(raw);
    view.rooms = rooms.filter((r, i) => rooms.findIndex((x) => x.id === r.id) === i).slice(0, 30);
  } else if (kind === 'fan') {
    view.can = bits(n(a.supported_features) ?? 0, FAN);
    view.percentage = n(a.percentage);
    view.presets = list(a.preset_modes, 12);
    view.preset = clean(a.preset_mode, 40);
  } else if (kind === 'select') {
    view.presets = list(a.options, 20, 60);
  } else if (kind === 'valve') {
    view.can = ['open', 'close'];
  } else if (kind === 'camera') {
    view.stream = ((n(a.supported_features) ?? 0) & 2) !== 0;
  } else if (kind === 'sensor' || kind === 'binary_sensor') {
    if (kind === 'sensor') view.unit = str(a.unit_of_measurement, 16);
    view.device_class = str(a.device_class);
  }
  return view;
}
