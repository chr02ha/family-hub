<script lang="ts" module>
  export interface CatEntity { entity_id: string; name: string; kind: string; area_id: string | null; device_class?: string | null; unit?: string | null }
  export interface Catalog { areas: Array<{ id: string; name: string }>; entities: CatEntity[]; hidden_stale?: number }
</script>

<script lang="ts">
  // Shared "add from Home Assistant" picker (devices for the Home page, sensors for the chart tiles):
  // search, a group filter, a room filter, one round add/remove button per row.
  // SECURITY: the list is the server's catalog (hidden, disabled, config and diagnostic entities are already
  // excluded there) and every add is validated again by the server ("not_offered").
  import { canType } from '../lib/keyboard.svelte';
  import { api } from '../lib/api';
  import { t } from '../lib/i18n.svelte';
  import Icon from './Icon.svelte';

  let {
    title,
    include,
    groupOf,
    groupLabel,
    order = [],
    describe,
    isAdded,
    ontoggle,
    full = false,
    note = '',
    ondone,
  }: {
    title: string;
    /** Which catalog entities this picker offers. */
    include: (e: CatEntity) => boolean;
    /** Key of the first filter row (type of device, kind of measurement). */
    groupOf: (e: CatEntity) => string;
    groupLabel: (key: string) => string;
    /** Preferred order of the group chips; others follow alphabetically by label. */
    order?: string[];
    /** Second line of a row (room is prepended). */
    describe: (e: CatEntity) => string;
    isAdded: (e: CatEntity) => boolean;
    ontoggle: (e: CatEntity, added: boolean) => Promise<void>;
    /** Limit reached: adding is off, removing still works. */
    full?: boolean;
    note?: string;
    ondone: () => void;
  } = $props();

  let catalog = $state<Catalog | null>(null);
  let error = $state('');
  let group = $state('all');
  let area = $state<string>('all'); // 'all' | 'none' | area id
  let query = $state('');
  let busyId = $state<string | null>(null);
  const canSearch = $derived(canType()); // real keyboard (Ingress) or the on-screen one (wall)

  // Entities silent for more than 7 days are left out; one chip brings them back.
  let showStale = $state(false);
  $effect(() => {
    api<Catalog>(showStale ? '/admin/catalog?all=1' : '/admin/catalog')
      .then((c) => (catalog = c))
      .catch(() => (error = t('devices.loadError')));
  });

  const offered = $derived(catalog ? catalog.entities.filter((e) => include(e)) : []);
  // The technical id (light.kitchen) is shown only when two offered entities share a name and the room would not
  // tell them apart; search still matches it.
  const ambiguous = $derived.by(() => {
    const seen = new Map<string, number>();
    for (const e of offered) seen.set(`${e.name}|${e.area_id}`, (seen.get(`${e.name}|${e.area_id}`) ?? 0) + 1);
    return new Set(offered.filter((e) => (seen.get(`${e.name}|${e.area_id}`) ?? 0) > 1).map((e) => e.entity_id));
  });
  // Only filters that match something: no empty "Pressure" chip on a house without such a sensor.
  const rank = (k: string): number => (order.includes(k) ? order.indexOf(k) : order.length);
  const groups = $derived([...new Set(offered.map((e) => groupOf(e)))].sort((a, b) => rank(a) - rank(b) || groupLabel(a).localeCompare(groupLabel(b))));
  const areas = $derived(catalog ? catalog.areas.filter((a) => offered.some((e) => e.area_id === a.id)) : []);
  const hasNoArea = $derived(offered.some((e) => e.area_id === null));
  const areaName = (id: string | null): string => catalog?.areas.find((a) => a.id === id)?.name ?? t('devices.noArea');

  const rows = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return offered.filter(
      (e) =>
        (group === 'all' || groupOf(e) === group) &&
        (area === 'all' || (area === 'none' ? e.area_id === null : e.area_id === area)) &&
        (!q || e.name.toLowerCase().includes(q) || e.entity_id.includes(q)),
    );
  });

  async function toggle(e: CatEntity): Promise<void> {
    busyId = e.entity_id;
    error = '';
    try {
      await ontoggle(e, isAdded(e));
    } catch {
      error = t('admin.saveError');
    } finally {
      busyId = null;
    }
  }
</script>

<div class="head">
  <h3>{title}</h3>
  <button type="button" class="done" onclick={ondone}>{t('devices.done')}</button>
</div>
{#if note}<p class="muted">{note}</p>{/if}

{#if canSearch}
  <input class="search" type="search" bind:value={query} placeholder={t('devices.search')} />
{/if}

{#if groups.length > 1}
  <div class="chips" role="group">
    <button type="button" class:on={group === 'all'} onclick={() => (group = 'all')}>{t('devices.all')}</button>
    {#each groups as k (k)}
      <button type="button" class:on={group === k} onclick={() => (group = k)}>{groupLabel(k)}</button>
    {/each}
  </div>
{/if}
{#if areas.length > 0}
  <div class="chips" role="group">
    <button type="button" class:on={area === 'all'} onclick={() => (area = 'all')}>{t('devices.all')}</button>
    {#each areas as a (a.id)}
      <button type="button" class:on={area === a.id} onclick={() => (area = a.id)}>{a.name}</button>
    {/each}
    {#if hasNoArea}<button type="button" class:on={area === 'none'} onclick={() => (area = 'none')}>{t('devices.noArea')}</button>{/if}
  </div>
{/if}

{#if !showStale && catalog?.hidden_stale}
  <div class="chips" role="group">
    <button type="button" onclick={() => (showStale = true)}>{t('devices.showStale', { n: catalog.hidden_stale })}</button>
  </div>
{/if}
{#if error}<p class="err" role="alert">{error}</p>{/if}
{#if !catalog && !error}<p class="muted">…</p>{/if}
{#if catalog && rows.length === 0}<p class="muted">{t('devices.noMatch')}</p>{/if}

<ul>
  {#each rows as e (e.entity_id)}
    {@const added = isAdded(e)}
    <li>
      <div class="info">
        <strong>{e.name}</strong>
        <small>{areaName(e.area_id)} · {describe(e)}{#if ambiguous.has(e.entity_id)} · {e.entity_id}{/if}</small>
      </div>
      <button
        type="button"
        class="toggle"
        class:on={added}
        disabled={busyId === e.entity_id || (!added && full)}
        onclick={() => toggle(e)}
        aria-pressed={added}
        aria-label={`${added ? t('devices.remove') : t('devices.addOne')}: ${e.name}`}
      >
        <Icon name={added ? 'check' : 'plus'} size={22} />
      </button>
    </li>
  {/each}
</ul>

<style>
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.8rem;
  }
  h3 {
    margin: 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-weight: 400;
    font-size: var(--fs-xl);
  }
  .done {
    min-height: var(--tap);
    padding: 0 1.4rem;
    border: 0;
    border-radius: var(--r-md);
    background: var(--ink);
    color: var(--paper);
    font-weight: 700;
  }
  .search {
    width: 100%;
    min-height: var(--tap);
    margin-bottom: 0.7rem;
    padding: 0 1rem;
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-sm);
    background: transparent;
    color: var(--ink);
    font: inherit;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-bottom: 0.7rem;
  }
  .chips button {
    min-height: var(--tap);
    padding: 0 1.1rem;
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-md);
    background: transparent;
    font-weight: 600;
    font-size: var(--fs-xs);
  }
  .chips button.on {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--paper);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
  }
  li {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    padding: 0.4rem 0.6rem 0.4rem 1.2rem;
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-sm);
  }
  .info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  small,
  .muted {
    color: var(--ink-soft);
  }
  .toggle {
    width: 4rem;
    height: 4rem;
    flex: none;
    display: grid;
    place-items: center;
    border: 0.12rem solid var(--ink);
    border-radius: 50%;
    background: transparent;
  }
  .toggle.on {
    background: var(--ink);
    color: var(--paper);
  }
  .toggle:disabled {
    opacity: 0.35;
  }
  .err {
    position: sticky;
    bottom: 0;
    z-index: 2;
    background: var(--paper);
    color: var(--danger);
    font-weight: 600;
  }
</style>
