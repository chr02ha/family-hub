// Areas / devices / entities from the Home Assistant registries, used only by the Admin picker.
import { CONTROL_DOMAINS, DISPLAY_DOMAINS, NOT_OFFERED, kindOf } from './dashboard.ts';
import type { HaClient } from './ha/client.ts';

export interface CatalogEntity {
  entity_id: string;
  name: string;
  kind: string;
  area_id: string | null;
  /** Not answering for more than 7 days: hidden in the picker unless "show all". */
  stale?: boolean;
  /** Sensors only (the sensor-tile picker filters by them): HA device_class and unit, nothing else. */
  device_class?: string | null;
  unit?: string | null;
}
export interface Catalog {
  areas: Array<{ id: string; name: string }>;
  entities: CatalogEntity[];
}

interface AreaRow { area_id: string; name: string }
interface DeviceRow { id: string; area_id: string | null }
interface EntityRow {
  entity_id: string;
  device_id: string | null;
  area_id: string | null;
  name: string | null;
  original_name: string | null;
  disabled_by: string | null;
  hidden_by: string | null;
  /** 'config' | 'diagnostic' for device settings / health entities; null for the device's main entities. */
  entity_category?: string | null;
}

export class HaRegistry {
  #ha: HaClient;
  #now: () => number;
  #cache: { at: number; value: Catalog } | null = null;

  constructor(ha: HaClient, now: () => number = Date.now) {
    this.#ha = ha;
    this.#now = now;
  }

  invalidate(): void {
    this.#cache = null;
  }

  async catalog(): Promise<Catalog> {
    if (this.#cache && this.#now() - this.#cache.at < 5 * 60_000) return this.#cache.value;
    const [areas, devices, entities] = (await Promise.all([
      this.#ha.command('config/area_registry/list'),
      this.#ha.command('config/device_registry/list'),
      this.#ha.command('config/entity_registry/list'),
    ])) as [AreaRow[], DeviceRow[], EntityRow[]];

    const deviceArea = new Map(devices.map((d) => [d.id, d.area_id]));
    const reg = new Map(entities.map((e) => [e.entity_id, e]));
    const out: CatalogEntity[] = [];

    for (const state of this.#ha.states.values()) {
      const kind = kindOf(state.entity_id);
      if (!kind || NOT_OFFERED.includes(kind)) continue;
      const r = reg.get(state.entity_id);
      // SECURITY: device settings (child lock, LED, calibration) and diagnostics are never offered to the wall.
      if (r && (r.disabled_by || r.hidden_by || r.entity_category)) continue;
      const friendly = typeof state.attributes.friendly_name === 'string' ? state.attributes.friendly_name : null;
      const row: CatalogEntity = {
        entity_id: state.entity_id,
        name: r?.name ?? r?.original_name ?? friendly ?? state.entity_id,
        kind,
        area_id: r?.area_id ?? (r?.device_id ? deviceArea.get(r.device_id) ?? null : null),
      };
      if ((state.state === 'unavailable' || state.state === 'unknown') && state.last_changed && this.#now() - Date.parse(state.last_changed) > 7 * 864e5) row.stale = true;
      if (kind === 'sensor' || kind === 'binary_sensor') {
        const dc = state.attributes.device_class;
        const unit = state.attributes.unit_of_measurement;
        row.device_class = typeof dc === 'string' && /^[a-z0-9_]{1,40}$/.test(dc) ? dc : null;
        row.unit = typeof unit === 'string' ? unit.slice(0, 16) : null;
      }
      out.push(row);
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    const value: Catalog = { areas: areas.map((a) => ({ id: a.area_id, name: a.name })), entities: out };
    this.#cache = { at: this.#now(), value };
    return value;
  }
}

