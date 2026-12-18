<script lang="ts">
  // The widgets a page can show, as compact on/off cards (easier to scan than a long switch list):
  // every page, this page, and the blocks of one other page chosen in a dropdown. Used by the "+" sheet of arrange mode.
  // SECURITY: only calls setWidget (admin session + server validation of every id, server/layout.ts).
  import { mdiCheck, mdiPlus } from '@mdi/js';
  import { t } from '../lib/i18n.svelte';
  import { catalog, setWidget, widgetName, type CatalogItem } from '../lib/widgets.svelte';
  import { pageTitle } from '../lib/pages.svelte';
  import { WIDGETS } from '../widgets/registry';
  import Select from './Select.svelte';

  let { page }: { page: string } = $props();
  let busy = $state(false);

  const items = $derived(catalog(page));
  const others = $derived(WIDGETS.filter((w) => w.id !== page && items.some((i) => i.from === w.id)));
  let other = $state<string | null>(null);
  const from = $derived(other && others.some((w) => w.id === other) ? other : (others[0]?.id ?? null));

  async function toggle(i: CatalogItem): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      await setWidget(page, i.id, !i.on);
    } finally {
      busy = false;
    }
  }
</script>

{#snippet cards(list: CatalogItem[])}
  <div class="cards">
    {#each list as i (i.id)}
      <!-- A switch: filled + check when shown, outlined + plus when not (never colour alone). -->
      <button type="button" class="card" class:on={i.on} role="switch" aria-checked={i.on} disabled={busy} aria-label={widgetName(i.id)} onclick={() => toggle(i)}>
        <span class="nm">{widgetName(i.id)}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={i.on ? mdiCheck : mdiPlus} fill="currentColor" /></svg>
      </button>
    {/each}
  </div>
{/snippet}

<h3 class="gh">{t('widgets.everyPage')}</h3>
{@render cards(items.filter((i) => i.from === null))}
{#if items.some((i) => i.from !== null && i.native)}
  <h3 class="gh">{t('widgets.thisPage')}</h3>
  {@render cards(items.filter((i) => i.from !== null && i.native))}
{/if}
{#if from}
  <div class="ghrow">
    <h3 class="gh">{t('widgets.fromOther')}</h3>
    <Select label={t('widgets.fromOther')} value={from} onchange={(v) => (other = v)} options={others.map((w) => ({ value: w.id, label: pageTitle(w.id) }))} />
  </div>
  {@render cards(items.filter((i) => i.from === from))}
{/if}

<style>
  .gh {
    margin: 1.4rem 0 0.6rem;
    font-size: var(--fs-xs);
    color: var(--ink-soft);
    font-weight: 700;
  }
  .ghrow {
    margin-top: 1.4rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }
  .ghrow .gh {
    margin: 0;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(12.5rem, 1fr));
    gap: 0.6rem;
  }
  .card {
    min-height: var(--tap-md);
    padding: 0 0.8rem 0 1.1rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    border: 0.12rem dashed var(--rule);
    border-radius: var(--r-sm);
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-weight: 600;
    font-size: var(--fs-xs);
    text-align: left;
  }
  .card.on {
    border: 0.12rem solid var(--ink);
    background: var(--ink);
    color: var(--paper);
  }
  .nm {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  svg {
    flex: none;
    width: 1.5rem;
    height: 1.5rem;
  }
</style>
