<script lang="ts">
  // Dashboard edit mode: add / edit / delete a countdown without opening Admin.
  // SECURITY: writes go to admin endpoints with the edit-mode session; the sheet closes when it ends.
  import { dialog } from '../lib/dialog';
  import { loadAgenda, type Countdown } from '../lib/agenda.svelte';
  import { t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  import CountdownForm from './CountdownForm.svelte';

  let { item, onclose }: { item: Countdown | null; onclose: () => void } = $props();

  $effect(() => {
    if (!app.editing) onclose();
  });
  async function done(): Promise<void> {
    await loadAgenda();
    onclose();
  }
</script>

<div class="scrim" role="presentation" onclick={onclose}></div>
<div class="sheet" role="dialog" aria-modal="true" use:dialog={onclose} aria-label={item ? item.title : t('agendaAdmin.addCountdown')}>
  <button type="button" class="fh-btn close" onclick={onclose} aria-label={t('admin.close')}>✕</button>
  <h2>{item ? t('familyAdmin.edit') : t('agendaAdmin.addCountdown')}</h2>
  <CountdownForm {item} ondone={done} />
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    background: var(--scrim);
  }
  .sheet {
    position: fixed;
    /* Centered with margin:auto, not translate(-50%): a fractional translate blurs text in Chromium. */
    inset: 0;
    margin: auto;
    height: fit-content;
    width: 56rem;
    max-width: calc(100vw - 2rem);
    max-height: calc(100vh - 4rem);
    overflow-y: auto;
    padding: 2.6rem 2.8rem;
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
</style>
