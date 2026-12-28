<script lang="ts">
  // Parent PIN -> admin session (same limiter as Admin), then `onok`: dashboard edit mode by default.
  import { onDestroy } from 'svelte';
  import { dialog } from '../lib/dialog';
  import { portal } from '../lib/portal';
  import { t } from '../lib/i18n.svelte';
  import { app, endKioskSession, loginWithPin } from '../lib/store.svelte';
  import PinPad from './PinPad.svelte';

  let { onclose, onok = () => (app.editing = true), title = t('edit.pinTitle'), label = t('edit.start') }:
    { onclose: () => void; onok?: () => void; title?: string; label?: string } = $props();
  let error = $state('');
  let busy = $state(false);
  let gone = false;
  onDestroy(() => (gone = true));

  async function login(pin: string): Promise<void> {
    busy = true;
    const err = await loginWithPin(pin);
    // Cancelled while logging in: do nothing and leave no session on the wall.
    if (gone) {
      if (!err) endKioskSession();
      return;
    }
    busy = false;
    if (err) {
      error = (err.key ? t(err.key, err.params) : '');
      return;
    }
    onok();
    onclose();
  }
</script>

<!-- Moved to <body> so that it lands above a device sheet, which is there too. -->
<div use:portal>
  <div class="scrim" role="presentation" onclick={onclose}></div>
  <div class="sheet" role="dialog" aria-modal="true" use:dialog={onclose} aria-label={label}>
    <button type="button" class="fh-btn close" onclick={onclose} aria-label={t('admin.close')}>✕</button>
    {#if app.pinSet}
      <PinPad {title} {error} {busy} onsubmit={login} />
    {:else}
      <p class="fh-note">{t('admin.needHaAdmin')}</p>
    {/if}
  </div>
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
