<script lang="ts">
  // Turns dashboard edit mode on at the wall: parent PIN -> admin session (same limiter as Admin).
  import { dialog } from '../lib/dialog';
  import { t } from '../lib/i18n.svelte';
  import { app, loginWithPin } from '../lib/store.svelte';
  import PinPad from './PinPad.svelte';

  let { onclose }: { onclose: () => void } = $props();
  let error = $state('');
  let busy = $state(false);

  async function login(pin: string): Promise<void> {
    busy = true;
    const err = await loginWithPin(pin);
    busy = false;
    if (err) {
      error = (err.key ? t(err.key, err.params) : '');
      return;
    }
    app.editing = true;
    onclose();
  }
</script>

<div class="scrim" role="presentation" onclick={onclose}></div>
<div class="sheet" role="dialog" aria-modal="true" use:dialog={onclose} aria-label={t('edit.start')}>
  <button type="button" class="fh-btn close" onclick={onclose} aria-label={t('admin.close')}>✕</button>
  {#if app.pinSet}
    <PinPad title={t('edit.pinTitle')} {error} {busy} onsubmit={login} />
  {:else}
    <p class="fh-note">{t('admin.needHaAdmin')}</p>
  {/if}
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
    margin: auto;
    width: 40rem;
    max-width: calc(100vw - 2rem);
    height: fit-content;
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
</style>
