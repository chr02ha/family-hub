// Weather comes from a Home Assistant weather.* entity (any integration, e.g. OpenWeatherMap).
// The forecast is fetched through the weather.get_forecasts service (the old "forecast"
// attribute was removed from HA). Which forecast types exist depends on the integration mode,
// so we read supported_features and fall back hourly -> twice_daily -> daily.
import type { HaClient, HaState } from './ha/client.ts';

const FEATURE_DAILY = 1;
const FEATURE_HOURLY = 2;
const FEATURE_TWICE_DAILY = 4;

export interface ForecastPoint {
  t: string;
  temp: number | null;
  low: number | null;
  cond: string | null;
  pp: number | null;
}

export interface WeatherPayload {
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

const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function weatherPublic(state: HaState): Pick<WeatherPayload, 'condition' | 'temperature' | 'unit' | 'humidity'> {
  const a = state.attributes;
  return {
    condition: state.state,
    temperature: n(a.temperature),
    unit: typeof a.temperature_unit === 'string' ? a.temperature_unit : null,
    humidity: n(a.humidity),
  };
}

function forecastTypesFor(features: number): string[] {
  const out: string[] = [];
  if (features & FEATURE_HOURLY) out.push('hourly');
  if (features & FEATURE_TWICE_DAILY) out.push('twice_daily');
  if (features & FEATURE_DAILY) out.push('daily');
  return out.length ? out : ['hourly', 'daily'];
}

function normalize(items: unknown[], limit: number): ForecastPoint[] {
  return items.slice(0, limit).map((raw) => {
    const i = raw as Record<string, unknown>;
    return {
      t: String(i.datetime ?? ''),
      temp: n(i.temperature),
      low: n(i.templow),
      cond: typeof i.condition === 'string' ? i.condition : null,
      pp: n(i.precipitation_probability),
    };
  });
}

interface CacheEntry {
  at: number;
  type: string | null;
  forecast: ForecastPoint[];
}

export class WeatherService {
  #ha: HaClient;
  #entity: () => string | null;
  #cache = new Map<string, CacheEntry>();
  /** One forecast fetch per entity at a time; concurrent callers share it. */
  #inflight = new Map<string, Promise<CacheEntry>>();
  #now: () => number;

  constructor(ha: HaClient, entity: () => string | null, now: () => number = Date.now) {
    this.#ha = ha;
    this.#entity = entity;
    this.#now = now;
  }

  invalidate(): void {
    this.#cache.clear();
    this.#daily.clear();
  }

  async #fetchForecast(entity: string, features: number): Promise<CacheEntry> {
    let entry: CacheEntry = { at: this.#now(), type: null, forecast: [] };
    for (const type of forecastTypesFor(features)) {
      try {
        const res = (await this.#ha.callService('weather', 'get_forecasts', { type }, entity, true)) as
          | Record<string, { forecast?: unknown[] }>
          | undefined;
        const items = res?.[entity]?.forecast;
        if (Array.isArray(items) && items.length > 0) {
          entry = { at: this.#now(), type, forecast: normalize(items, type === 'hourly' ? 24 : 7) };
          break;
        }
      } catch {
        /* try the next forecast type */
      }
    }
    // Do not cache a result for an entity that was switched away from while we were fetching.
    if (this.#entity() === entity) this.#cache.set(entity, entry);
    return entry;
  }

  /**
   * The daily forecast (7 days) for the weather sheet, even when the card uses the hourly one.
   * Cached 30 min per entity (one shared fetch); [] when the entity has no daily forecast.
   */
  #daily = new Map<string, { at: number; points: ForecastPoint[] }>();
  #dailyInflight = new Map<string, Promise<ForecastPoint[]>>();
  async daily(): Promise<ForecastPoint[]> {
    const entity = this.#entity();
    if (!entity || !this.#ha.connected) return [];
    const state = this.#ha.states.get(entity);
    if (!state) return [];
    const features = n(state.attributes.supported_features) ?? 0;
    if (features && !(features & FEATURE_DAILY)) return [];
    const hit = this.#daily.get(entity);
    if (hit && this.#now() - hit.at < 30 * 60_000) return hit.points;
    let pending = this.#dailyInflight.get(entity);
    if (!pending) {
      pending = (async () => {
        try {
          const res = (await this.#ha.callService('weather', 'get_forecasts', { type: 'daily' }, entity, true)) as
            | Record<string, { forecast?: unknown[] }>
            | undefined;
          const items = res?.[entity]?.forecast;
          const points = Array.isArray(items) ? normalize(items, 7) : [];
          if (this.#entity() === entity) this.#daily.set(entity, { at: this.#now(), points });
          return points;
        } catch {
          return [];
        }
      })().finally(() => this.#dailyInflight.delete(entity));
      this.#dailyInflight.set(entity, pending);
    }
    return pending;
  }

  async get(): Promise<WeatherPayload> {
    const entity = this.#entity();
    if (!entity) return { available: false, reason: 'not_configured' };
    if (!this.#ha.connected) return { available: false, reason: 'ha_unavailable', entity };
    const state = this.#ha.states.get(entity);
    if (!state) return { available: false, reason: 'entity_not_found', entity };

    const features = n(state.attributes.supported_features) ?? 0;
    const cached = this.#cache.get(entity);
    const ttl = cached && cached.forecast.length === 0 ? 60_000 : 10 * 60_000;
    let entry = cached && this.#now() - cached.at < ttl ? cached : undefined;
    if (!entry) {
      let pending = this.#inflight.get(entity);
      if (!pending) {
        pending = this.#fetchForecast(entity, features).finally(() => this.#inflight.delete(entity));
        this.#inflight.set(entity, pending);
      }
      entry = await pending;
    }

    const name = typeof state.attributes.friendly_name === 'string' ? state.attributes.friendly_name : null;
    return {
      available: true,
      entity,
      name,
      ...weatherPublic(state),
      forecastType: entry.type,
      forecast: entry.forecast,
    };
  }
}
