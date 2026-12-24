<script lang="ts">
  // Centered sheet over a scrim, moved to <body> (opened from inside grid blocks). Closes itself when edit mode ends.
  import { dialog } from '../lib/dialog';
  import type { Snippet } from 'svelte';
  import { portal } from '../lib/portal';
  import { app } from '../lib/store.svelte';
  import { t } from '../lib/i18n.svelte';

  // `close = false`: the content has its own close button (the picker's "Done").
  // `editOnly = false`: a sheet the wall opens outside edit mode (points history) does not close itself.
  let { label, onclose, wide = false, close = true, editOnly = true, children }: { label: string; onclose: () => void; wide?: boolean; close?: boolean; editOnly?: boolean; children: Snippet } = $props();
  $effect(() => {
    if (editOnly && !app.editing) onclose();
  });
</script>

<div use:portal>
  <div class="scrim" role="presentation" onclick={onclose}></div>
  <div class="sheet" class:wide role="dialog" aria-modal="true" use:dialog={onclose} aria-label={label}>
    {#if close}<button type="button" class="fh-btn close" onclick={onclose} aria-label={t('admin.close')}>✕</button>{/if}
    {@render children()}
  </div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    background: var(--scrim);
  }
  /* Centered with inset + margin auto (never a fractional translate: text stays on whole pixels). */
  .sheet {
    position: fixed;
    inset: 0;
    margin: auto;
    width: 50rem;
    max-width: calc(100vw - 2rem);
    height: fit-content;
    max-height: calc(100vh - 4rem);
    overflow-y: auto;
    padding: 2.4rem 2.6rem;
    border-radius: var(--r-lg);
    background: var(--paper);
    color: var(--ink);
    box-shadow: var(--shadow);
  }
  .sheet.wide {
    width: 64rem;
  }
  .close {
    position: absolute;
    top: 1rem;
    right: 1rem;
    border: 0;
  }
  .sheet :global(h2) {
    margin: 0 3rem 1rem 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-weight: 400;
    font-size: var(--fs-xl); /* one sheet-title size everywhere */
    line-height: 1.1;
  }
</style>
