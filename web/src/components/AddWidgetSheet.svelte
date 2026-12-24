<script lang="ts">
  // Arrange mode "+": turn widgets of this page (and of the other pages) on or off.
  import { dialog } from '../lib/dialog';
  import { t } from '../lib/i18n.svelte';
  import { portal } from '../lib/portal';
  import { newDeviceWidget } from '../lib/widgets.svelte';
  import WidgetList from './WidgetList.svelte';

  let { page, onclose }: { page: string; onclose: () => void } = $props();
  let busy = $state(false);
  // A new, empty device widget on this page; the sheet closes so its "+" (add from HA) is in reach.
  async function addDevices(): Promise<void> {
    busy = true;
    const id = await newDeviceWidget(page);
    busy = false;
    if (id !== null) onclose();
  }
</script>

<div use:portal>
  <div class="scrim" role="presentation" onclick={onclose}></div>
  <div class="sheet" role="dialog" aria-modal="true" use:dialog={onclose} aria-labelledby="addw-title">
    <button type="button" class="fh-btn close" onclick={onclose} aria-label={t('admin.close')}>✕</button>
    <h2 id="addw-title">{t('widgets.title')}</h2>
    <p class="fh-note">{t('widgets.hint')}</p>
    <button type="button" class="fh-btn primary newdev" disabled={busy} onclick={addDevices}>+ {t('groups.new')}</button>
    <WidgetList {page} />
  </div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    background: var(--scrim);
  }
  /* Centered with inset + margin auto (never a fractional translate). */
  .sheet {
    position: fixed;
    inset: 0;
    margin: auto;
    width: 46rem;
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
  h2 {
    margin: 0 4rem 0.4rem 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-weight: 400;
    font-size: var(--fs-xl); /* one sheet-title size everywhere */
    line-height: 1.1;
  }
  .newdev {
    margin: 0.6rem 0 1rem;
  }
  .close {
    position: absolute;
    top: 1rem;
    right: 1rem;
    border: 0;
  }
</style>
