<script lang="ts">
  // Edit mode: one item of a device widget: name, icon, name on the wall, sensor as value or chart, remove (two taps).
  // SECURITY: admin session; the server validates every field (bindings.ts) and refuses charts for non-sensors.
  import { TwoTap } from '../lib/confirm.svelte';
  import LoadError from './LoadError.svelte';
  import { api } from '../lib/api';
  import { dash, displayName, loadDashboard, type DashBinding } from '../lib/dashboard.svelte';
  import { PERIODS, loadStats, type Period } from '../lib/insights.svelte';
  import Select from './Select.svelte';
  import { canType } from '../lib/keyboard.svelte';
  import { t } from '../lib/i18n.svelte';
  import IconChoice from './IconChoice.svelte';
  import SheetFrame from './SheetFrame.svelte';

  let { binding, onclose }: { binding: DashBinding; onclose: () => void } = $props();
  /* svelte-ignore state_referenced_locally */
  let label = $state(binding.label ?? '');
  // svelte-ignore state_referenced_locally
  let icon = $state<string | null>(binding.icon);
  // svelte-ignore state_referenced_locally
  let showName = $state(binding.show_name !== false);
  // svelte-ignore state_referenced_locally
  let display = $state<'chart' | null>(binding.display ?? null);
  // svelte-ignore state_referenced_locally
  let period = $state<Period>((binding.period as Period | null) ?? '24h');
  // svelte-ignore state_referenced_locally
  let presets = $state<number[]>(binding.presets ?? []);
  // svelte-ignore state_referenced_locally
  let size = $state<'s' | 'w' | 'l' | null>(binding.size ?? null);
  // Size in the widget's grid: only tile widgets (icon rows have no grid); scenes sit in their bar.
  const sized = $derived(dash.groups.find((g) => g.id === binding.group_id)?.style !== 'icons' && binding.kind !== 'scene' && binding.kind !== 'script');
  const isClimate = $derived(binding.kind === 'climate');
  // Thermostat presets: up to three of these temperatures (a tap toggles; kept sorted).
  const PRESET_CHOICES = [16, 17, 18, 19, 20, 21, 22, 23, 24, 25];
  function togglePreset(v: number): void {
    presets = presets.includes(v) ? presets.filter((x) => x !== v) : presets.length >= 3 ? presets : [...presets, v].sort((a, b) => a - b);
  }
  // Cameras: privacy switch, night vision and a sensor that brings the camera over the screen. Choices come
  // from the server (same HA device for privacy / night); the server checks each link again on save.
  const isCamera = $derived(binding.kind === 'camera');
  // svelte-ignore state_referenced_locally
  let links = $state({ privacy: binding.links?.privacy ?? '', night: binding.links?.night ?? '', trigger: binding.links?.trigger ?? '' });
  type Ent = { entity_id: string; name: string };
  let comp = $state<{ switches: Ent[]; selects: Ent[]; triggers: Ent[] }>({ switches: [], selects: [], triggers: [] });
  let compFailed = $state(false);
  function loadCompanions(): void {
    compFailed = false;
    void api<typeof comp>(`/admin/home/companions/${binding.entity_id}`).then((r) => (comp = r)).catch(() => (compFailed = true));
  }
  $effect(() => {
    if (isCamera) loadCompanions();
  });
  const entOpts = (l: Ent[]) => [{ value: '', label: '—' }, ...l.map((e) => ({ value: e.entity_id, label: e.name, sub: e.entity_id }))];
  const sure = new TwoTap();
  let error = $state('');
  const entity = $derived(dash.entities[binding.entity_id]);
  const isSensor = $derived(binding.kind === 'sensor');

  async function save(): Promise<void> {
    error = '';
    try {
      const body: Record<string, unknown> = { label: label.trim() || null, icon, show_name: showName };
      if (isSensor) body.display = display;
      if (isSensor && display === 'chart') body.period = period === '24h' ? null : period;
      if (isClimate) body.presets = presets.length ? presets : null;
      if (sized) body.size = size;
      if (isCamera) {
        const l = Object.fromEntries(Object.entries(links).filter(([, v]) => v));
        body.links = Object.keys(l).length ? l : null;
      }
      await api(`/admin/bindings/${binding.id}`, { method: 'PATCH', body });
      await Promise.all([loadDashboard(), loadStats()]);
      onclose();
    } catch (e) {
      error = (e as { code?: string }).code === 'too_many_charts' ? t('groups.tooManyCharts') : t('admin.saveError');
    }
  }
  async function remove(): Promise<void> {
    if (!sure.confirm()) return;
    try {
      await api(`/admin/bindings/${binding.id}`, { method: 'DELETE', body: {} });
      await Promise.all([loadDashboard(), loadStats()]);
      onclose();
    } catch {
      error = t('admin.saveError');
    }
  }
</script>

<SheetFrame label={displayName(binding)} {onclose}>
  <h2>{displayName(binding)}</h2>
  {#if canType()}
    <label class="fh-label" for="item-name">{t('groups.itemName')}</label>
    <input id="item-name" class="fh-input" type="text" maxlength="40" bind:value={label} placeholder={entity?.name ?? binding.entity_id} />
  {/if}
  {#if isSensor}
    <p class="fh-label">{t('groups.display')}</p>
    <div class="fh-row" role="radiogroup" aria-label={t('groups.display')}>
      <button type="button" class="fh-btn" class:on={display === null} role="radio" aria-checked={display === null} onclick={() => (display = null)}>{t('groups.displayValue')}</button>
      <button type="button" class="fh-btn" class:on={display === 'chart'} role="radio" aria-checked={display === 'chart'} onclick={() => (display = 'chart')}>{t('groups.displayChart')}</button>
    </div>
  {/if}
  {#if isSensor && display === 'chart'}
    <p class="fh-label">{t('stats.periodDefault')}</p>
    <Select label={t('stats.periodDefault')} value={period} onchange={(v) => (period = v as Period)}
      options={PERIODS.map((p) => ({ value: p, label: t(`stats.period.${p}`) }))} />
  {/if}
  {#if isClimate}
    <p class="fh-label">{t('climate.presets')}</p>
    <div class="fh-row" role="group" aria-label={t('climate.presets')}>
      {#each PRESET_CHOICES as v (v)}
        <button type="button" class="fh-btn" class:on={presets.includes(v)} aria-pressed={presets.includes(v)}
          disabled={!presets.includes(v) && presets.length >= 3} onclick={() => togglePreset(v)}>{v}°</button>
      {/each}
    </div>
    <p class="fh-note">{t('climate.presetsHint')}</p>
  {/if}
  {#if isCamera}
    {#if compFailed}<LoadError onretry={loadCompanions} />{/if}
    <p class="fh-label">{t('camera.privacy')}</p>
    <Select search label={t('camera.privacy')} value={links.privacy} options={entOpts(comp.switches)} onchange={(v) => (links.privacy = v)} />
    <p class="fh-label">{t('camera.night')}</p>
    <Select search label={t('camera.night')} value={links.night} options={entOpts(comp.selects)} onchange={(v) => (links.night = v)} />
    <p class="fh-label">{t('camera.trigger')}</p>
    <Select search label={t('camera.trigger')} value={links.trigger} options={entOpts(comp.triggers)} onchange={(v) => (links.trigger = v)} />
    <p class="fh-note">{t('camera.triggerHint')}</p>
  {/if}
  {#if sized}
    <p class="fh-label">{t('groups.size')}</p>
    <div class="fh-row" role="radiogroup" aria-label={t('groups.size')}>
      {#each [null, 's', 'w', 'l'] as const as v (v ?? 'auto')}
        <button type="button" class="fh-btn" class:on={size === v} role="radio" aria-checked={size === v} onclick={() => (size = v)}>{t(`groups.size.${v ?? 'auto'}`)}</button>
      {/each}
    </div>
  {/if}
  {#if display !== 'chart'}
    <p class="fh-label">{t('plans.icon')}</p>
    <IconChoice bind:value={icon} {entity} entityId={binding.entity_id} />
  {/if}
  <p class="fh-label">{t('names.label')}</p>
  <div class="fh-row">
    <button type="button" class="fh-btn" class:on={showName} role="switch" aria-checked={showName} aria-label={t('names.show', { name: displayName(binding) })}
      onclick={() => (showName = !showName)}>{showName ? t('names.shown') : t('names.hidden')}</button>
  </div>
  <div class="fh-row actions">
    <button type="button" class="fh-btn primary" onclick={save}>{t('plans.save')}</button>
    <button type="button" class="fh-btn danger" class:armed={sure.is()} onclick={remove}>{sure.is() ? t('groups.removeSure') : t('groups.removeItem')}</button>
  </div>
  {#if error}<p class="fh-err" role="alert">{error}</p>{/if}
</SheetFrame>

<style>
  .actions {
    margin-top: 1.4rem;
    justify-content: space-between;
  }
</style>
