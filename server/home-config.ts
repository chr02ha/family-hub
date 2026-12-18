// Settings of the "home" features: energy, car, physical buttons, automatic ticks, phone notifications and
// announcements. Shape checks only; what an entity may do is decided where it is used (http.ts, home.ts). Unknown keys are refused.
const ENT = (domains: string[]) => (v: unknown): v is string =>
  typeof v === 'string' && v.length <= 120 && new RegExp(`^(?:${domains.join('|')})\\.[a-z0-9_]+$`).test(v);
const isSensor = ENT(['sensor']);
const isId = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) < 1e9;
const plain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const onlyKeys = (o: Record<string, unknown>, keys: string[]): boolean => Object.keys(o).every((k) => keys.includes(k));

export const ENERGY_KEYS = ['solar', 'load', 'grid', 'battery_soc', 'battery_power', 'forecast_today', 'forecast_tomorrow'] as const;
export type EnergyCfg = Record<(typeof ENERGY_KEYS)[number], string | null>;
export const CAR_KEYS = ['range', 'level', 'locked', 'mileage'] as const;
export type CarCfg = Record<(typeof CAR_KEYS)[number], string | null>;
/** `nvr` opens the camera view; `camera_id` = that NVR camera alone (e.g. the doorbell), null = the grid. */
export interface ButtonAction { entity_id: string; event_type: string; action: 'frame' | 'next_page' | 'chore' | 'nvr'; chore_id: number | null; member_id: number | null; camera_id?: string | null }
export interface AutoTick { entity_id: string; min: number; chore_id: number; member_id: number }
/** A condition on one entity's state: equals / differs from a state word, or a number above / below a value. */
export interface TriggerCond { entity_id: string; op: 'is' | 'not' | 'above' | 'below'; value: string | number }
/** Virtual button: reacts to a sensor value, optionally with conditions (a time window, another entity's state). Fires when `when` becomes true (an edge, not
 *  while it stays true), if `and` holds and the time is inside from-to (both or none; may cross midnight). Same actions
 *  as a physical button. SECURITY: actions only on the wall or a chore tick; no HA service is ever called. */
export interface Trigger {
  when: TriggerCond;
  and: TriggerCond | null;
  from: string | null;
  to: string | null;
  action: ButtonAction['action'];
  chore_id: number | null;
  member_id: number | null;
  camera_id: string | null;
}

export interface HomeSettings {
  energy: EnergyCfg;
  car: CarCfg;
  buttons: ButtonAction[];
  auto_ticks: AutoTick[];
  triggers: Trigger[];
  /** COMPLIANCE: names of HA notify services (`mobile_app_<phone>`), i.e. which parent phones get approval requests. */
  notify_approvals: string[];
  announce_tts: string | null;
}

export const HOME_DEFAULTS: HomeSettings = {
  energy: { solar: null, load: null, grid: null, battery_soc: null, battery_power: null, forecast_today: null, forecast_tomorrow: null },
  car: { range: null, level: null, locked: null, mileage: null },
  buttons: [],
  auto_ticks: [],
  triggers: [],
  notify_approvals: [],
  announce_tts: null,
};

export const HOME_KEYS = Object.keys(HOME_DEFAULTS) as Array<keyof HomeSettings>;

function entityMap<K extends string>(v: unknown, keys: readonly K[], ok: (k: K, x: unknown) => boolean): Record<K, string | null> | null {
  if (!plain(v) || !onlyKeys(v, keys as unknown as string[])) return null;
  const out = {} as Record<K, string | null>;
  for (const k of keys) {
    const x = v[k] ?? null;
    if (x !== null && !ok(k, x)) return null;
    out[k] = x as string | null;
  }
  return out;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
// Any entity id here; the settings route checks each one is offered by the picker (exists, not hidden / config).
const isEntity = ENT(['[a-z_]{1,40}']);
function cond(v: unknown): TriggerCond | null {
  if (!plain(v) || !onlyKeys(v, ['entity_id', 'op', 'value']) || !isEntity(v.entity_id)) return null;
  if (v.op === 'is' || v.op === 'not') {
    if (typeof v.value !== 'string' || !v.value.trim() || v.value.length > 60) return null;
    return { entity_id: v.entity_id, op: v.op, value: v.value.trim() };
  }
  if ((v.op === 'above' || v.op === 'below') && typeof v.value === 'number' && Number.isFinite(v.value) && Math.abs(v.value) <= 1e9) {
    return { entity_id: v.entity_id, op: v.op, value: v.value };
  }
  return null;
}
/** The action part shared by triggers: like a physical button's. */
function actionOf(b: Record<string, unknown>): Pick<Trigger, 'action' | 'chore_id' | 'member_id' | 'camera_id'> | null {
  if (b.action !== 'frame' && b.action !== 'next_page' && b.action !== 'chore' && b.action !== 'nvr') return null;
  const ch = b.chore_id ?? null, mem = b.member_id ?? null, cam = b.camera_id ?? null;
  if (b.action === 'chore' ? !isId(ch) || !isId(mem) : ch !== null || mem !== null) return null;
  if (cam !== null && (b.action !== 'nvr' || !ENT(['camera'])(cam))) return null;
  return { action: b.action, chore_id: ch as number | null, member_id: mem as number | null, camera_id: cam as string | null };
}

/** Is the condition true for this state? Offline states never match; numbers only for above / below. */
export function condHolds(c: TriggerCond, state: string | undefined): boolean {
  if (state === undefined || state === 'unavailable' || state === 'unknown') return false;
  if (c.op === 'is') return state === c.value;
  if (c.op === 'not') return state !== c.value;
  const n = Number(state);
  if (state.trim() === '' || !Number.isFinite(n)) return false;
  return c.op === 'above' ? n > (c.value as number) : n < (c.value as number);
}
/** Is "HH:MM" `now` inside from-to (to excluded; a window may cross midnight)? */
export function inWindow(now: string, from: string, to: string): boolean {
  return from < to ? now >= from && now < to : now >= from || now < to;
}

/** One home setting, cleaned, or null when invalid. */
export function validateHome<K extends keyof HomeSettings>(key: K, v: unknown): HomeSettings[K] | null {
  switch (key) {
    case 'energy':
      return entityMap(v, ENERGY_KEYS, (_k, x) => isSensor(x)) as HomeSettings[K] | null;
    case 'car':
      return entityMap(v, CAR_KEYS, (k, x) => (k === 'locked' ? ENT(['binary_sensor', 'sensor'])(x) : isSensor(x))) as HomeSettings[K] | null;
    case 'buttons': {
      if (!Array.isArray(v) || v.length > 20) return null;
      const out: ButtonAction[] = [];
      for (const b of v) {
        if (!plain(b) || !onlyKeys(b, ['entity_id', 'event_type', 'action', 'chore_id', 'member_id', 'camera_id'])) return null;
        if (!ENT(['event'])(b.entity_id) || typeof b.event_type !== 'string' || !/^[a-z0-9_]{1,40}$/.test(b.event_type)) return null;
        if (b.action !== 'frame' && b.action !== 'next_page' && b.action !== 'chore' && b.action !== 'nvr') return null;
        const ch = b.chore_id ?? null, mem = b.member_id ?? null, cam = b.camera_id ?? null;
        if (b.action === 'chore' ? !isId(ch) || !isId(mem) : ch !== null || mem !== null) return null;
        // A camera only for `nvr`; that it is one of the NVR cameras is checked by the settings route (needs the list).
        if (cam !== null && (b.action !== 'nvr' || !ENT(['camera'])(cam))) return null;
        out.push({ entity_id: b.entity_id as string, event_type: b.event_type, action: b.action, chore_id: ch as number | null, member_id: mem as number | null, ...(b.action === 'nvr' ? { camera_id: cam as string | null } : {}) });
      }
      return out as HomeSettings[K];
    }
    case 'auto_ticks': {
      if (!Array.isArray(v) || v.length > 10) return null;
      if (!v.every((t) => plain(t) && onlyKeys(t, ['entity_id', 'min', 'chore_id', 'member_id']) && isSensor(t.entity_id) && typeof t.min === 'number' && Number.isFinite(t.min) && t.min >= 0 && t.min <= 1e6 && isId(t.chore_id) && isId(t.member_id))) return null;
      return (v as AutoTick[]).map((t) => ({ entity_id: t.entity_id, min: t.min, chore_id: t.chore_id, member_id: t.member_id })) as HomeSettings[K];
    }
    case 'triggers': {
      if (!Array.isArray(v) || v.length > 20) return null;
      const out: Trigger[] = [];
      for (const x of v) {
        if (!plain(x) || !onlyKeys(x, ['when', 'and', 'from', 'to', 'action', 'chore_id', 'member_id', 'camera_id'])) return null;
        const when = cond(x.when), and = x.and == null ? null : cond(x.and);
        if (!when || (x.and != null && !and)) return null;
        const from = x.from ?? null, to = x.to ?? null;
        if ((from === null) !== (to === null) || (from !== null && (!HHMM.test(from as string) || !HHMM.test(to as string) || from === to))) return null;
        const act = actionOf(x);
        if (!act) return null;
        out.push({ when, and, from: from as string | null, to: to as string | null, ...act });
      }
      return out as HomeSettings[K];
    }
    case 'notify_approvals': {
      if (!Array.isArray(v) || v.length > 4 || !v.every((s) => typeof s === 'string' && /^mobile_app_[a-z0-9_]{1,80}$/.test(s))) return null;
      return [...new Set(v as string[])] as HomeSettings[K];
    }
    case 'announce_tts':
      return (v === null || ENT(['tts'])(v) ? v : null) as HomeSettings[K] | null;
  }
  return null;
}

/** Entities the wall may see because a home setting names them (energy, car). */
export function homeEntities(s: HomeSettings): string[] {
  return [
    ...Object.values(s.energy), ...Object.values(s.car),
  ].filter((x): x is string => !!x);
}
