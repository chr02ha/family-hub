import { api } from './api';

export type Kind = 'light' | 'switch' | 'climate' | 'scene' | 'media_player' | 'vacuum' | 'sensor' | 'binary_sensor' | 'camera' | 'script' | 'fan' | 'valve' | 'select';

export interface EntityView {
  entity_id: string;
  kind: Kind;
  name: string;
  state: string;
  brightness_pct?: number | null;
  dimmable?: boolean;
  color?: boolean;
  rgb?: [number, number, number] | null;
  ct?: { min: number; max: number; k: number | null };
  current_temp?: number | null;
  target_temp?: number | null;
  min_temp?: number | null;
  max_temp?: number | null;
  step?: number | null;
  hvac_action?: string | null;
  unit?: string | null;
  device_class?: string | null;
  /** Media players: what is playing (title – artist / app), read-only; null when off. */
  playing?: string | null;
  /** media_player: volume 0-100, mute, source + the device's list, supported actions, cover-art cache key. */
  volume?: number | null;
  muted?: boolean | null;
  source?: string | null;
  sources?: string[];
  can?: string[];
  art?: string | null;
  /** vacuum: battery %, status line (actions in `can`). */
  battery?: number | null;
  status?: string | null;
  /** camera: a live stream exists. */
  stream?: boolean;
  // See server/dashboard.ts.
  since?: string | null;
  state_text?: string | null;
  shuffle?: boolean | null;
  repeat?: string | null;
  position?: number | null;
  duration?: number | null;
  position_at?: string | null;
  group?: string[];
  sound_mode?: string | null;
  sound_modes?: string[];
  ma?: boolean;
  effects?: string[];
  effect?: string | null;
  fan_speed?: string | null;
  fan_speeds?: string[];
  rooms?: Array<{ id: number; name: string }>;
  parts?: Record<string, number>;
  error?: string | null;
  map?: string | null;
  percentage?: number | null;
  preset?: string | null;
  presets?: string[];
}

export interface DashBinding {
  id: number;
  entity_id: string;
  label: string | null;
  kind: Kind | null;
  icon: string | null;
  /** Show the name on the wall (false = icon / value only; the name stays in the aria-label). */
  show_name: boolean;
  /** Size in its device widget's grid: null = automatic, s / w / l. */
  size?: 's' | 'w' | 'l' | null;
  /** Which device widget it belongs to (one entity may sit in several). */
  group_id: number;
  /** Sensors: 'chart' = 24 h chart, null = the current value. */
  display: 'chart' | null;
  /** Chart default period (null = 24 h); thermostat presets (null = none). */
  period?: string | null;
  presets?: number[] | null;
  /** Cameras: privacy switch, night-vision select, trigger sensor. */
  links?: { privacy?: string; night?: string; trigger?: string } | null;
  sort_order: number;
}

/** A device widget: any mix of devices and sensors; `name` null = a title from its content. */
export interface DeviceGroup {
  id: number;
  name: string | null;
  style: 'tiles' | 'icons';
}

export interface PlanItem {
  id: number;
  entity_id: string;
  kind: 'icon' | 'label';
  icon: string | null;
  attribute: string | null;
  x: number;
  y: number;
  rotate: number;
  tap: 'toggle' | 'more' | 'none';
  style: 'plain' | 'chip';
}
/** A room drawn on a plan: rectangle in % of the image, optional temperature / humidity sensors. */
export interface PlanRoom {
  id: number;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  temp_entity: string | null;
  hum_entity: string | null;
}
export interface Plan {
  id: number;
  name: string;
  image: string;
  items: PlanItem[];
  rooms?: PlanRoom[];
}

/** Kinds a tap toggles (scenes are activated). */
export const TOGGLES: readonly string[] = ['light', 'switch', 'media_player', 'fan'];

export const dash = $state({
  bindings: [] as DashBinding[],
  groups: [] as DeviceGroup[],
  entities: {} as Record<string, EntityView>,
  plans: [] as Plan[],
  loaded: false,
  toast: '' as string, // an i18n key, resolved where it is shown (avoids an import cycle with i18n)
});

export async function loadDashboard(): Promise<void> {
  try {
    const r = await api<{ bindings: DashBinding[]; groups?: DeviceGroup[]; entities: Record<string, EntityView>; plans?: Plan[] }>('/dashboard');
    dash.bindings = r.bindings;
    dash.groups = r.groups ?? [];
    dash.entities = r.entities;
    dash.plans = r.plans ?? [];
  } catch {
    /* keep what we have; the next SSE event or reconnect refreshes it */
  } finally {
    dash.loaded = true;
  }
}

export function applyEntity(v: EntityView): void {
  dash.entities[v.entity_id] = v;
}

export function displayName(b: DashBinding): string {
  return b.label ?? dash.entities[b.entity_id]?.name ?? b.entity_id;
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function showToast(key: string): void {
  dash.toast = key;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (dash.toast = ''), 3500);
}

/** Sends a command. `optimistic` patches the local copy right away; on failure we reload the truth. */
export async function control(
  service: string,
  entityId: string,
  data: Record<string, unknown> = {},
  optimistic?: (e: EntityView) => void,
): Promise<boolean> {
  const e = dash.entities[entityId];
  if (e && optimistic) optimistic(e);
  try {
    await api('/control', { method: 'POST', body: { service, entity_id: entityId, data } });
    return true;
  } catch {
    showToast('control.error');
    await loadDashboard();
    return false;
  }
}

/** HA-style "is on" for icons: lights, switches, media players playing or on, binary sensors. */
export function isActive(e: EntityView | undefined): boolean {
  return !!e && ['on', 'playing', 'paused', 'idle', 'heat', 'cool', 'heat_cool', 'auto', 'cleaning', 'returning', 'streaming', 'recording', 'open', 'opening'].includes(e.state) && e.kind !== 'sensor';
}

/** Tap on an icon: toggle (optimistic) or activate a scene. Returns false when there is nothing to do. */
export function tapToggle(entityId: string): boolean {
  const e = dash.entities[entityId];
  if (!e || e.state === 'unavailable') return false;
  if (e.kind === 'scene' || e.kind === 'script') {
    void control(`${e.kind}.turn_on`, entityId);
    return true;
  }
  if (!TOGGLES.includes(e.kind)) return false;
  void control(`${e.kind}.toggle`, entityId, {}, (v) => {
    v.state = v.state === 'off' ? 'on' : 'off';
  });
  return true;
}
