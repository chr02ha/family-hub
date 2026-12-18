// Entity registry facts the views need: integration (platform), translation key and device of every entity,
// plus HA's own translated state names in the family language. Read-only, refreshed every 10 minutes.
// SECURITY: only registry listings and frontend translations are read; nothing here is sent to browsers as such, only
// the translated state word of an entity the wall may already see.
import type { HaClient } from './client.ts';

export interface EntityMeta {
  platform: string | null;
  tk: string | null;
  device_id: string | null;
  category: string | null;
  hidden: boolean;
}

interface Row {
  entity_id: string;
  platform?: string;
  translation_key?: string | null;
  device_id?: string | null;
  entity_category?: string | null;
  hidden_by?: string | null;
  disabled_by?: string | null;
}

const DOMAINS = ['sensor', 'select', 'vacuum', 'binary_sensor', 'media_player', 'fan', 'valve', 'climate', 'water_heater'];

export class HaMeta {
  #ha: HaClient;
  #lang: () => string;
  #meta = new Map<string, EntityMeta>();
  #byDevice = new Map<string, string[]>();
  #tr = new Map<string, string>();
  #at = 0;
  #loading: Promise<void> | null = null;
  #onLoad: () => void;

  constructor(ha: HaClient, lang: () => string, onLoad: () => void = () => {}) {
    this.#ha = ha;
    this.#lang = lang;
    this.#onLoad = onLoad;
    ha.on('status', (c: boolean) => {
      if (c) void this.refresh(true);
    });
    void this.refresh(true);
    // Started after HA connected (tests, restarts of the app only): retry until the first load succeeds.
    const t = setInterval(() => void this.refresh(!this.loaded), this.loaded ? 10 * 60_000 : 5_000);
    t.unref();
  }

  get loaded(): boolean {
    return this.#at > 0;
  }

  refresh(force = false): Promise<void> {
    if (!force && Date.now() - this.#at < 9 * 60_000) return Promise.resolve();
    this.#loading ??= this.#load().finally(() => (this.#loading = null));
    return this.#loading;
  }

  async #load(): Promise<void> {
    if (!this.#ha.connected) return;
    try {
      const rows = (await this.#ha.command('config/entity_registry/list')) as Row[];
      const meta = new Map<string, EntityMeta>();
      const byDevice = new Map<string, string[]>();
      for (const r of rows) {
        if (r.disabled_by) continue;
        meta.set(r.entity_id, { platform: r.platform ?? null, tk: r.translation_key ?? null, device_id: r.device_id ?? null, category: r.entity_category ?? null, hidden: !!r.hidden_by });
        if (r.device_id) byDevice.set(r.device_id, [...(byDevice.get(r.device_id) ?? []), r.entity_id]);
      }
      const platforms = [...new Set(rows.filter((r) => r.translation_key && r.platform).map((r) => r.platform!))].slice(0, 120);
      const lang = this.#lang();
      const [a, b] = await Promise.all([
        platforms.length ? this.#ha.translations(lang, 'entity', platforms) : Promise.resolve({}),
        this.#ha.translations(lang, 'entity_component', DOMAINS),
      ]);
      this.#meta = meta;
      this.#byDevice = byDevice;
      this.#tr = new Map(Object.entries({ ...a, ...b }));
      this.#at = Date.now();
      this.#onLoad();
    } catch {
      /* the views simply show raw states until the next try */
    }
  }

  meta(id: string): EntityMeta | undefined {
    return this.#meta.get(id);
  }

  /** Other entities of the same HA device (companions: a camera's privacy switch, a vacuum's map camera). */
  sameDevice(id: string): string[] {
    const d = this.#meta.get(id)?.device_id;
    return d ? (this.#byDevice.get(d) ?? []).filter((x) => x !== id) : [];
  }

  /** HA's translated name for a state, or null (then the wall shows a tidied raw value). */
  stateText(id: string, state: string, deviceClass: string | null): string | null {
    const domain = id.split('.')[0]!;
    const m = this.#meta.get(id);
    const keys = [
      m?.platform && m.tk ? `component.${m.platform}.entity.${domain}.${m.tk}.state.${state}` : null,
      deviceClass ? `component.${domain}.entity_component.${deviceClass}.state.${state}` : null,
      `component.${domain}.entity_component._.state.${state}`,
    ];
    for (const k of keys) if (k && this.#tr.has(k)) return this.#tr.get(k)!;
    return null;
  }
}
