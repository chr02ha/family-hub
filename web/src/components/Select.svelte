<script lang="ts" module>
  export interface Option { value: string; label: string; sub?: string }
</script>

<script lang="ts">
  // Touch dropdown: one button with the current choice; a tap opens a list of large rows right
  // under it, a tap on a row chooses and closes; a tap outside or Escape closes. Replaces long rows of buttons.
  // `search` (entity choices in Admin → Home and the camera links): a filter field on top of the list; it
  // matches the label and the small line (entity id), without caring about diacritics or case.
  import { mdiCheck, mdiChevronDown } from '@mdi/js';
  import { t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';

  let { value, options, label, onchange, search = false }: { value: string | null; options: Option[]; label: string; onchange: (v: string) => void; search?: boolean } = $props();
  let open = $state(false);
  let query = $state('');
  const fold = (x: string): string => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const shown = $derived.by(() => {
    const q = fold(query.trim());
    return q ? options.filter((o) => fold(`${o.label} ${o.sub ?? ''}`).includes(q)) : options;
  });
  let root = $state<HTMLElement>();
  const current = $derived(options.find((o) => o.value === value));

  $effect(() => {
    if (!open) return;
    const away = (e: PointerEvent): void => {
      // The on-screen keyboard (wall) types into the filter field: its keys do not close the list.
      if ((e.target as Element | null)?.closest?.('.kb')) return;
      if (root && !root.contains(e.target as Node)) open = false;
    };
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') open = false;
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', esc);
    root?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    // A real keyboard (Ingress) types at once; on the wall a tap on the field brings the on-screen keyboard.
    if (search && app.actor !== 'direct') root?.querySelector<HTMLInputElement>('input.q')?.focus();
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', esc);
      query = '';
    };
  });
  function pick(v: string): void {
    open = false;
    query = '';
    if (v !== value) onchange(v);
  }
</script>

<div class="sel" bind:this={root}>
  <button type="button" class="cur" aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${current?.label ?? '—'}`} onclick={() => (open = !open)}>
    <span class="txt">{current?.label ?? '—'}</span>
    <svg viewBox="0 0 24 24" aria-hidden="true" class:up={open}><path d={mdiChevronDown} fill="currentColor" /></svg>
  </button>
  {#if open}
    <ul class="menu" role="listbox" aria-label={label}>
      {#if search}
        <li class="find" role="presentation">
          <input class="q" type="search" bind:value={query} placeholder={t('devices.search')} aria-label={`${label}: ${t('devices.search')}`} />
        </li>
        {#if shown.length === 0}<li class="empty" role="presentation">{t('devices.noMatch')}</li>{/if}
      {/if}
      {#each shown as o (o.value)}
        <li role="option" aria-selected={o.value === value}>
          <button type="button" class:on={o.value === value} onclick={() => pick(o.value)}>
            <span class="txt">{o.label}{#if o.sub}<small>{o.sub}</small>{/if}</span>
            {#if o.value === value}<svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiCheck} fill="currentColor" /></svg>{/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .sel {
    position: relative;
    min-width: 14rem;
    max-width: 100%;
  }
  .cur {
    width: 100%;
    min-height: var(--tap);
    padding: 0 1rem 0 1.2rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-sm);
    background: var(--paper);
    color: var(--ink);
    font: inherit;
    font-weight: 600;
    font-size: var(--fs-sm);
  }
  svg {
    flex: none;
    width: 1.6rem;
    height: 1.6rem;
  }
  svg.up {
    transform: rotate(180deg);
  }
  .txt {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
  }
  small {
    display: block;
    color: var(--ink-soft);
    font-weight: 400;
    font-size: var(--fs-xs);
  }
  .menu {
    position: absolute;
    z-index: 5;
    top: calc(100% + 0.4rem);
    right: 0;
    min-width: 100%;
    max-height: 24rem;
    overflow-y: auto;
    margin: 0;
    padding: 0.4rem;
    list-style: none;
    border-radius: var(--r-md);
    background: var(--paper);
    box-shadow: var(--shadow);
  }
  .menu button {
    width: 100%;
    min-height: var(--tap);
    padding: 0 1rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.8rem;
    border: 0;
    border-radius: var(--r-sm);
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-size: var(--fs-sm);
    white-space: nowrap;
  }
  /* The filter stays on top while the list scrolls under it. */
  .find {
    position: sticky;
    top: -0.4rem;
    z-index: 1;
    margin: -0.4rem -0.4rem 0.4rem;
    padding: 0.6rem;
    background: var(--paper);
    border-bottom: 0.1rem solid var(--rule);
  }
  .q {
    width: 100%;
    min-height: var(--tap);
    padding: 0 1rem;
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-sm);
    background: var(--wall);
    color: var(--ink);
    font: inherit;
    font-size: var(--fs-sm);
  }
  .empty {
    padding: 1rem;
    color: var(--ink-soft);
    font-size: var(--fs-xs);
  }
  .menu button.on {
    background: color-mix(in srgb, var(--ink) 8%, transparent);
    font-weight: 700;
  }
</style>
