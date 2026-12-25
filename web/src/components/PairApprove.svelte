<script lang="ts">
  // Opened by the QR (#pair=CODE), usually on a parent's phone. Approving pairs the OTHER screen only.
  import { onMount } from 'svelte';
  import { api, ApiError } from '../lib/api';
  import { t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  import PinPad from './PinPad.svelte';

  let { code }: { code: string } = $props();

  interface Request {
    code: string;
    device: string;
    address: string;
    approved: boolean;
    needs_pin: boolean;
    pin_set: boolean;
    language: 'ro' | 'en';
  }
  let request = $state<Request | null>(null);
  let done = $state(false);
  let gone = $state(false);
  let error = $state('');
  let name = $state('');
  let busy = $state(false);

  onMount(async () => {
    try {
      request = await api<Request>(`/pair/request?code=${encodeURIComponent(code)}`);
      app.settings.language = request.language;
      done = request.approved;
    } catch (e) {
      if (e instanceof ApiError && e.message === 'code_not_found') gone = true;
      else error = t('pair.unreachable');
    }
  });

  async function approve(pin?: string): Promise<void> {
    busy = true;
    error = '';
    try {
      await api('/pair/approve', { method: 'POST', body: { code, ...(pin ? { pin } : {}), ...(name.trim() ? { name } : {}) } });
      done = true;
    } catch (e) {
      const err = e instanceof ApiError ? e : null;
      if (err?.message === 'code_not_found') gone = true;
      else if (err?.message === 'wrong_pin') error = t('admin.wrongPin');
      else if (err?.message === 'busy') error = t('admin.busy');
      // Display only: the PIN pad shows the countdown, the server enforces the lock.
      else if (err?.message === 'locked') app.pinLockedUntil = Date.now() + Number(err.data.retry_after_s ?? 0) * 1000;
      else error = t('pair.failed');
    } finally {
      busy = false;
    }
  }

</script>

<main class="approve">
  {#if done}
    <h1>{t('pair.done')}</h1>
    <p>{t('pair.doneHint')}</p>
    <!-- No "close" button: leaving this page on an unpaired phone would show the phone's own pairing code. -->
    <p class="hint">{t('pair.closeHint')}</p>
  {:else if gone}
    <h1>{t('pair.expired')}</h1>
    <p>{t('pair.expiredHint')}</p>
  {:else if request}
    <h1>{t('pair.approveTitle')}</h1>
    <p><strong>{request.device}</strong> · {request.address}</p>
    <p class="code">{request.code.slice(0, 3)}-{request.code.slice(3)}</p>
    <p class="hint">{t('pair.approveWarn')}</p>
    <input class="fh-input name" bind:value={name} maxlength="40" autocomplete="off" aria-label={t('screens.name')} placeholder={t('screens.namePlaceholder')} />
    {#if !request.needs_pin}
      <button type="button" class="fh-btn primary" disabled={busy} onclick={() => approve()}>{t('pair.approve')}</button>
      {#if error}<p class="err" role="alert">{error}</p>{/if}
    {:else if request.pin_set}
      <PinPad title={t('admin.enterPin')} {error} {busy} onsubmit={approve} />
    {:else}
      <p class="err" role="alert">{t('admin.needHaAdmin')}</p>
    {/if}
  {:else if error}
    <p class="err" role="alert">{error}</p>
  {/if}
</main>

<style>
  .approve {
    box-sizing: border-box;
    height: 100dvh;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: safe center;
    gap: 0.6rem;
    padding: 1.2rem;
    text-align: center;
    color: var(--ink);
  }
  h1 {
    margin: 0;
    font-size: var(--fs-lg);
  }
  p {
    margin: 0;
    max-width: 30rem;
    font-size: var(--fs-sm);
  }
  .code {
    font-size: var(--fs-xl);
    font-weight: 700;
    letter-spacing: 0.12em;
  }
  .hint {
    color: var(--ink-soft);
    font-size: var(--fs-xs);
  }
  .name {
    max-width: 20rem;
    flex: none;
    user-select: text;
    -webkit-user-select: text;
  }
  .err {
    color: var(--danger);
    font-weight: 600;
  }
</style>
