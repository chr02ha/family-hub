<script lang="ts">
  // Edit mode: the pencil on one item of a device widget (opens its editor: icon, name, value / chart, remove),
  // also used for block titles (`label`).
  import { mdiPencilOutline } from '@mdi/js';
  import { t } from '../lib/i18n.svelte';

  // `cover`: the whole item is the edit target (one big tap area instead of a small pencil next to
  // the item's own buttons); the pencil stays as a badge in its corner so the meaning is visible.
  let { name, onclick, inline = false, onhero = false, corner = 'tr', label, cover = false }: { name: string; onclick: () => void; inline?: boolean; onhero?: boolean; corner?: 'tr' | 'br'; label?: string; cover?: boolean } = $props();
  const text = $derived(label ?? t('groups.editItem', { name }));
</script>

{#if cover}
  <button type="button" class="cover" {onclick} aria-label={text} title={text}>
    <span class="ie br badge" aria-hidden="true"><svg viewBox="0 0 24 24"><path d={mdiPencilOutline} fill="currentColor" /></svg></span>
  </button>
{:else}
  <button type="button" class="ie" class:inline class:onhero class:br={corner === 'br'} {onclick} aria-label={text} title={text}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiPencilOutline} fill="currentColor" /></svg>
  </button>
{/if}

<style>
  /* Paper + ink round button (2.8rem = 45 px) in the item's corner. */
  .ie {
    position: absolute;
    top: 0.5rem;
    right: 0.5rem;
    z-index: 2;
    width: var(--tap-sm);
    height: var(--tap-sm);
    display: grid;
    place-items: center;
    padding: 0;
    border: 0.12rem solid var(--ink);
    border-radius: 50%;
    background: var(--paper);
    color: var(--ink);
  }
  .ie.br {
    top: auto;
    bottom: 0.5rem;
  }
  .ie.inline {
    position: static;
    flex: none;
  }
  .ie.onhero {
    border-color: color-mix(in srgb, var(--on-hero) 60%, transparent);
    background: transparent;
    color: var(--on-hero);
  }
  .cover {
    position: absolute;
    inset: 0;
    z-index: 2;
    padding: 0;
    border: 0.15rem dashed color-mix(in srgb, var(--ink) 35%, transparent);
    border-radius: inherit;
    background: transparent;
    color: var(--ink);
  }
  .badge {
    pointer-events: none;
  }
  svg {
    width: 1.5rem;
    height: 1.5rem;
  }
</style>
