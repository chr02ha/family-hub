<script lang="ts">
  import { TwoTap } from '../lib/confirm.svelte';
  import { dialog } from '../lib/dialog';
  import { portal } from '../lib/portal';
  // Edit mode: add a device / value to a floor plan, or change / remove one.
  // SECURITY: writes go to admin endpoints with the edit-mode session; the server validates every field
  // and only accepts entities the device picker offers. The sheet closes when edit mode ends.
  import { api } from '../lib/api';
  import { canType } from '../lib/keyboard.svelte';
  import { dash, loadDashboard, type Plan, type PlanItem } from '../lib/dashboard.svelte';
  import { t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  import IconChoice from './IconChoice.svelte';
  import MdiIcon from './MdiIcon.svelte';

  let { plan, item, onclose }: { plan: Plan; item: PlanItem | null; onclose: () => void } = $props();

  interface CatEntity { entity_id: string; name: string; kind: string }
  const TOGGLE = ['light', 'switch', 'media_player', 'scene'];
  const MORE = ['light', 'switch', 'media_player', 'scene', 'climate', 'vacuum'];
  // What a plan can hold (server PLAN_DOMAINS); the catalog lists more kinds (cameras, fans…).
  const PLAN_KINDS = ['light', 'switch', 'media_player', 'scene', 'climate', 'sensor', 'binary_sensor', 'vacuum'];
  const domainOf = (id: string): string => id.split('.')[0] ?? '';

  // svelte-ignore state_referenced_locally
  const init = item;
  let entityId = $state(init?.entity_id ?? '');
  let kind = $state<'icon' | 'label'>(init?.kind ?? 'icon');
  let icon = $state<string | null>(init?.icon ?? null);
  let attribute = $state<string | null>(init?.attribute ?? null);
  let rotate = $state(init?.rotate ?? 0);
  let tap = $state<'toggle' | 'more' | 'none'>(init?.tap ?? 'toggle');
  let style = $state<'plain' | 'chip'>(init?.style ?? 'plain');
  let error = $state('');
  let busy = $state(false);
  const armed = new TwoTap();

  let catalog = $state<CatEntity[] | null>(null);
  let filter = $state('all');
  let query = $state('');
  $effect(() => {
    if (!app.editing) onclose();
  });
  $effect(() => {
    if (init) return;
    api<{ entities: CatEntity[] }>('/admin/catalog')
      .then((c) => (catalog = c.entities))
      .catch(() => (error = t('devices.loadError')));
  });
  const rows = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return (catalog ?? []).filter((e) => PLAN_KINDS.includes(e.kind) && (filter === 'all' || e.kind === filter) && (!q || e.name.toLowerCase().includes(q) || e.entity_id.includes(q))).slice(0, 80);
  });

  const domain = $derived(domainOf(entityId));
  const taps = $derived((['toggle', 'more', 'none'] as const).filter((x) => x === 'none' || (x === 'toggle' ? TOGGLE : MORE).includes(domain)));

  function choose(e: CatEntity): void {
    entityId = e.entity_id;
    const d = domainOf(e.entity_id);
    kind = d === 'sensor' || d === 'climate' ? 'label' : 'icon';
    tap = TOGGLE.includes(d) ? 'toggle' : MORE.includes(d) ? 'more' : 'none';
    style = d === 'sensor' ? 'chip' : 'plain';
  }

  async function save(): Promise<void> {
    busy = true;
    error = '';
    const body = { kind, icon: kind === 'icon' ? icon : null, attribute: domain === 'climate' && kind === 'label' ? attribute : null, rotate, tap, style };
    try {
      if (init) await api(`/admin/plans/${plan.id}/items/${init.id}`, { method: 'PATCH', body });
      else await api(`/admin/plans/${plan.id}/items`, { method: 'POST', body: { ...body, entity_id: entityId, x: 50, y: 50 } });
      await loadDashboard();
      onclose();
    } catch {
      error = t('admin.saveError');
    } finally {
      busy = false;
    }
  }
  async function remove(): Promise<void> {
    if (!init) return;
    if (!armed.confirm()) return;
    try {
      await api(`/admin/plans/${plan.id}/items/${init.id}`, { method: 'DELETE', body: {} });
      await loadDashboard();
      onclose();
    } catch {
      error = t('admin.saveError');
    }
  }
</script>

<div class="scrim" role="presentation" onclick={onclose} use:portal></div>
<div class="sheet" role="dialog" aria-modal="true" aria-label={init ? t('plans.editItem') : t('plans.addItem', { name: plan.name })} use:portal use:dialog={onclose}>
  <button type="button" class="fh-btn close" onclick={onclose} aria-label={t('admin.close')}>✕</button>
  <h2>{init ? (dash.entities[init.entity_id]?.name ?? init.entity_id) : t('plans.addItem', { name: plan.name })}</h2>

  {#if !entityId}
    {#if canType()}<input class="fh-input" type="search" bind:value={query} placeholder={t('devices.search')} />{/if}
    <div class="fh-row chips">
      {#each ['all', ...PLAN_KINDS] as k (k)}
        <button type="button" class="fh-btn" class:on={filter === k} onclick={() => (filter = k)}>{k === 'all' ? t('devices.all') : t(`devices.kind.${k}`)}</button>
      {/each}
    </div>
    <div class="list">
      {#if !catalog && !error}<p class="fh-note">{t('plans.loading')}</p>{/if}
      {#each rows as e (e.entity_id)}
        <button type="button" class="fh-btn row" onclick={() => choose(e)}>
          <MdiIcon entity={dash.entities[e.entity_id]} entityId={e.entity_id} />
          <span>{e.name}</span>
        </button>
      {/each}
    </div>
  {:else}
    <p class="fh-label">{t('plans.show')}</p>
    <div class="fh-row">
      <button type="button" class="fh-btn" class:on={kind === 'icon'} onclick={() => (kind = 'icon')}>{t('plans.kindIcon')}</button>
      <button type="button" class="fh-btn" class:on={kind === 'label'} onclick={() => (kind = 'label')}>{t('plans.kindLabel')}</button>
    </div>
    {#if kind === 'icon'}
      <p class="fh-label">{t('plans.icon')}</p>
      <IconChoice bind:value={icon} entity={dash.entities[entityId]} {entityId} />
    {:else}
      {#if domain === 'climate'}
        <p class="fh-label">{t('plans.value')}</p>
        <div class="fh-row">
          {#each [['current_temperature', 'plans.attr.current'], ['temperature', 'plans.attr.target'], ['hvac_action', 'plans.attr.action']] as [a, k] (a)}
            <button type="button" class="fh-btn" class:on={(attribute ?? 'current_temperature') === a} onclick={() => (attribute = a === 'current_temperature' ? null : a)}>{t(k!)}</button>
          {/each}
        </div>
      {/if}
      <p class="fh-label">{t('plans.style')}</p>
      <div class="fh-row">
        <button type="button" class="fh-btn" class:on={style === 'plain'} onclick={() => (style = 'plain')}>{t('plans.stylePlain')}</button>
        <button type="button" class="fh-btn" class:on={style === 'chip'} onclick={() => (style = 'chip')}>{t('plans.styleChip')}</button>
      </div>
    {/if}
    <p class="fh-label">{t('plans.rotate')}</p>
    <div class="fh-row">
      {#each [0, 90, 180, -90] as r (r)}
        <button type="button" class="fh-btn" class:on={rotate === r} onclick={() => (rotate = r)}>{r}°</button>
      {/each}
    </div>
    <p class="fh-label">{t('plans.tap')}</p>
    <div class="fh-row">
      {#each taps as x (x)}
        <button type="button" class="fh-btn" class:on={tap === x} onclick={() => (tap = x)}>{t(`plans.tap.${x}`)}</button>
      {/each}
    </div>
    {#if !init}<p class="fh-note">{t('plans.dragHint')}</p>{/if}
    <div class="fh-row actions">
      <button type="button" class="fh-btn primary" disabled={busy || !taps.includes(tap)} onclick={save}>{t('plans.save')}</button>
      {#if init}<button type="button" class="fh-btn danger" class:armed={armed.is()} onclick={remove}>{armed.is() ? t('plans.confirmRemove') : t('plans.remove')}</button>{/if}
    </div>
  {/if}
  {#if error}<p class="fh-err" role="alert">{error}</p>{/if}
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    background: var(--scrim);
  }
  .sheet {
    position: fixed;
    inset: 0;
    margin: auto; /* not translate(-50%): text stays on whole pixels */
    height: fit-content;
    width: 60rem;
    max-width: calc(100vw - 2rem);
    max-height: calc(100vh - 4rem);
    overflow-y: auto;
    padding: 2.4rem 2.6rem;
    border-radius: var(--r-lg);
    background: var(--paper);
    box-shadow: var(--shadow);
  }
  .close {
    position: absolute;
    top: 1rem;
    right: 1rem;
    border: 0;
  }
  h2 {
    margin: 0 3rem 1rem 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-weight: 400;
    font-size: var(--fs-xl); /* one sheet-title size everywhere */
    line-height: 1.1;
  }
  .chips {
    margin: 0.8rem 0;
  }
  .list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr));
    gap: 0.5rem;
    max-height: 30rem;
    overflow-y: auto;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    text-align: left;
  }
  .actions {
    margin-top: 1.6rem;
  }
</style>
