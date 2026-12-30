<script lang="ts">
  // The sensors of the energy / car widget, chosen from the widget's own pencil in edit mode (like the items
  // of a device widget), one row per value, each list with a search field.
  // SECURITY: admin session (edit mode); the server checks every entity id (server/home-config.ts).
  import LoadError from './LoadError.svelte';
  import { api } from '../lib/api';
  import { t } from '../lib/i18n.svelte';
  import { app, type Settings } from '../lib/store.svelte';
  import type { CatEntity } from './EntityPicker.svelte';
  import Select, { type Option } from './Select.svelte';

  let { part }: { part: 'energy' | 'car' } = $props();
  let cat = $state<CatEntity[]>([]);
  let failed = $state(false);
  function loadCat(): void {
    failed = false;
    void api<{ entities: CatEntity[] }>('/admin/catalog?all=1').then((r) => (cat = r.entities)).catch(() => (failed = true));
  }
  let err = $state('');
  $effect(() => {
    // Silent entities included: a car is often asleep / unavailable.
    loadCat();
  });

  const NONE: Option = { value: '', label: '—' };
  const opts = (f: (e: CatEntity) => boolean): Option[] => [
    NONE,
    ...cat.filter(f).map((e) => ({ value: e.entity_id, label: e.name, sub: [e.unit, e.entity_id].filter(Boolean).join(' · ') })),
  ];
  const isSensor = (e: CatEntity): boolean => e.kind === 'sensor';
  const unit = (...u: string[]) => (e: CatEntity): boolean => isSensor(e) && u.includes(e.unit ?? '');
  const powerO = $derived(opts(unit('W', 'kW')));
  const pctO = $derived(opts(unit('%')));
  const kwhO = $derived(opts(unit('kWh', 'Wh')));
  const kmO = $derived(opts(unit('km', 'mi')));
  const lockO = $derived(opts((e) => (e.kind === 'binary_sensor' && e.device_class === 'lock') || (isSensor(e) && !e.unit && e.device_class !== 'timestamp')));

  type Row = [string, () => Option[]];
  const rows = $derived<Row[]>(part === 'energy'
    ? [['solar', () => powerO], ['load', () => powerO], ['grid', () => powerO], ['battery_soc', () => pctO], ['battery_power', () => powerO], ['forecast_today', () => kwhO], ['forecast_tomorrow', () => kwhO]]
    : [['level', () => pctO], ['range', () => kmO], ['locked', () => lockO], ['mileage', () => kmO]]);
  const cur = (k: string): string => ((app.settings[part] as Record<string, string | null>)[k] ?? '');

  async function set(k: string, v: string): Promise<void> {
    const patch = { [part]: { ...app.settings[part], [k]: v || null } } as Partial<Settings>;
    err = '';
    try {
      app.settings = await api<Settings>('/settings', { method: 'PUT', body: patch });
      err = '';
    } catch {
      err = t('home.invalid');
    }
  }
</script>

{#each rows as [k, o] (k)}
  <div class="fh-srow">
    <span class="fh-lbl">{t(`home.${part}.${k}`)}</span>
    <Select search label={t(`home.${part}.${k}`)} value={cur(k)} options={o()} onchange={(v) => set(k, v)} />
  </div>
{/each}
{#if failed}<LoadError onretry={loadCat} />{/if}
{#if err}<p class="fh-err" role="alert">{err}</p>{/if}
