<script lang="ts">
  // The widget sheet: every widget's pencil in
  // edit mode opens this one sheet. Same parts, in the same order, for every widget:
  //   1. its title (page widgets and plans: optional name, shown or hidden),
  //   2. its own settings, when it has any (clock, weather, energy, car, advent),
  //   3. hide it (this page; a global widget: every page). Showing it again is the "+" of arrange mode.
  // Device widgets keep their own sheet (GroupSheet: name, look, delete) with the same "hide" at the end.
  // COMPLIANCE: the title is free text typed by the family; stored in the settings, never sent to HA.
  // SECURITY: admin session (edit mode); the server validates every setting.
  import { api } from '../lib/api';
  import { canType } from '../lib/keyboard.svelte';
  import { t } from '../lib/i18n.svelte';
  import { isGlobal } from '../lib/layout.svelte';
  import { app, loadWeather, type Settings } from '../lib/store.svelte';
  import { builtinTitle, defaultShow, hasTitle, saveTitle, titleOf } from '../lib/titles.svelte';
  import { setWidget, widgetName } from '../lib/widgets.svelte';
  import { ZONES2, zoneCity } from '../lib/zones';
  import HomeFields from './HomeFields.svelte';
  import AdventFields from './AdventFields.svelte';
  import PhotoFields from './PhotoFields.svelte';
  import Select from './Select.svelte';
  import SheetFrame from './SheetFrame.svelte';

  let { id, onclose }: { id: string; onclose: () => void } = $props();
  // svelte-ignore state_referenced_locally
  const cur = titleOf(id);
  let name = $state(cur.name ?? '');
  let show = $state(cur.show);
  let err = $state('');
  const titled = $derived(hasTitle(id));
  const builtin = $derived(builtinTitle(id));
  const label = $derived(titled ? titleOf(id).text : widgetName(id));

  // Typing a first name for a block without a visible title shows it (that is why one types it).
  function typed(): void {
    if (!cur.name && name.trim()) show = true;
  }
  async function saveName(): Promise<void> {
    if (await saveTitle(id, name.trim() || null, show)) onclose();
  }
  async function reset(): Promise<void> {
    if (await saveTitle(id, null, defaultShow(id))) onclose();
  }
  async function hide(): Promise<void> {
    onclose();
    await setWidget(app.page, id, false);
  }
  async function save(patch: Partial<Settings>): Promise<void> {
    try {
      app.settings = await api<Settings>('/settings', { method: 'PUT', body: patch });
      err = '';
      if ('weather_entity' in patch) void loadWeather();
    } catch {
      err = t('admin.saveError');
    }
  }

  let weathers = $state<Array<{ entity_id: string; name: string }>>([]);
  $effect(() => {
    if (id === 'weather') void api<{ entities: typeof weathers }>('/admin/ha-entities?domain=weather').then((r) => (weathers = r.entities)).catch(() => {});
  });
  const zones = $derived([...(app.settings.clock_zone2 && !ZONES2.includes(app.settings.clock_zone2) ? [app.settings.clock_zone2] : []), ...ZONES2]);
</script>

<SheetFrame label={t('wsheet.title', { name: label })} {onclose}>
  <h2>{label}</h2>

  {#if titled}
    <p class="fh-label">{t('titles.title')}</p>
    <p class="fh-note">{builtin}</p>
    {#if canType()}
      <label class="fh-label" for="block-title">{t('titles.name')}</label>
      <input id="block-title" class="fh-input" type="text" maxlength="40" bind:value={name} oninput={typed} placeholder={builtin} />
    {/if}
    <div class="fh-srow">
      <span class="fh-lbl">{t('titles.visible')}</span>
      <button type="button" class="fh-sw" class:on={show} role="switch" aria-checked={show} aria-label={t('titles.show')} onclick={() => (show = !show)}><span></span></button>
    </div>
    <div class="fh-row actions">
      <button type="button" class="fh-btn primary" onclick={saveName}>{t('plans.save')}</button>
      {#if cur.name !== null || cur.show !== defaultShow(id)}<button type="button" class="fh-btn" onclick={reset}>{t('titles.reset')}</button>{/if}
    </div>
  {/if}

  {#if id === 'clock'}
    <div class="fh-srow">
      <span class="fh-lbl">{t('admin.hourCycle')}</span>
      <div class="fh-seg">
        <button type="button" class:on={app.settings.hour_cycle !== 'h12'} onclick={() => save({ hour_cycle: 'h23' })}>{t('admin.hour24')}</button>
        <button type="button" class:on={app.settings.hour_cycle === 'h12'} onclick={() => save({ hour_cycle: 'h12' })}>{t('admin.hour12')}</button>
      </div>
    </div>
    <div class="fh-srow">
      <span class="fh-lbl">{t('admin.zone2')}<small>{t('admin.zone2Hint')}</small></span>
      <Select search label={t('admin.zone2')} value={app.settings.clock_zone2 ?? ''} onchange={(v) => save({ clock_zone2: v || null })}
        options={[{ value: '', label: t('admin.zone2None') }, ...zones.map((z) => ({ value: z, label: zoneCity(z), sub: z }))]} />
    </div>
  {:else if id === 'weather' && app.full}
    <div class="fh-srow">
      <span class="fh-lbl">{t('admin.weatherEntity')}</span>
      <Select search label={t('admin.weatherEntity')} value={app.settings.weather_entity ?? ''} onchange={(v) => save({ weather_entity: v || null })}
        options={[{ value: '', label: '—' }, ...weathers.map((w) => ({ value: w.entity_id, label: w.name, sub: w.entity_id }))]} />
    </div>
  {:else if id === 'home.energy' || id === 'home.car'}
    <HomeFields part={id === 'home.energy' ? 'energy' : 'car'} />
  {:else if id.startsWith('advent.')}
    <AdventFields />
  {:else if id === 'photo'}
    <PhotoFields />
  {/if}
  {#if err}<p class="fh-err" role="alert">{err}</p>{/if}

  <div class="fh-row hide">
    <button type="button" class="fh-btn" onclick={hide}>{isGlobal(id) ? t('wsheet.hideAll') : t('wsheet.hide')}</button>
  </div>
  <p class="fh-note">{t('wsheet.hideHint')}</p>
</SheetFrame>

<style>
  .actions {
    margin-top: 0.8rem;
    justify-content: space-between;
  }
  .hide {
    margin-top: 1.6rem;
    padding-top: 1.2rem;
    border-top: 0.1rem solid var(--rule);
  }
</style>
