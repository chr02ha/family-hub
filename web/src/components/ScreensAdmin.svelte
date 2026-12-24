<script lang="ts">
  // Admin: paired screens (remove = that screen loses access at once) and approval by typed code.
  import { onMount } from 'svelte';
  import { api, ApiError } from '../lib/api';
  import { formatDateTimeShort, t } from '../lib/i18n.svelte';

  interface Screen {
    id: number;
    name: string;
    address: string;
    created_at: string;
    last_seen_at: string;
    current: boolean;
  }
  let screens = $state<Screen[]>([]);
  let code = $state('');
  let armed = $state<number | null>(null);
  let message = $state('');
  let error = $state('');

  async function load(): Promise<void> {
    try {
      screens = (await api<{ screens: Screen[] }>('/admin/screens')).screens;
    } catch {
      error = t('admin.saveError');
    }
  }
  onMount(() => {
    void load();
  });

  async function add(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    error = message = '';
    try {
      await api('/pair/approve', { method: 'POST', body: { code } });
      code = '';
      message = t('pair.done');
      // The new screen collects its access a moment later.
      setTimeout(load, 3000);
    } catch (err) {
      error = err instanceof ApiError && err.message === 'code_not_found' ? t('pair.expired') : t('pair.failed');
    }
  }

  async function remove(s: Screen): Promise<void> {
    if (armed !== s.id) {
      armed = s.id;
      return;
    }
    armed = null;
    error = message = '';
    try {
      await api(`/admin/screens/${s.id}`, { method: 'DELETE' });
      if (s.current) location.reload();
      else await load();
    } catch {
      error = t('admin.saveError');
    }
  }
</script>

<p class="fh-note">{t('screens.hint')}</p>
<form class="fh-row" onsubmit={add}>
  <input class="fh-input code" bind:value={code} maxlength="7" autocomplete="off" autocapitalize="characters" spellcheck="false"
    aria-label={t('screens.code')} placeholder={t('screens.code')} />
  <button type="submit" class="fh-btn primary" disabled={code.trim().length < 6}>{t('screens.add')}</button>
</form>
{#if message}<p class="fh-note" role="status">{message}</p>{/if}
{#if error}<p class="fh-err" role="alert">{error}</p>{/if}

{#if screens.length}
  <ul class="fh-list">
    {#each screens as s (s.id)}
      <li>
        <span class="who">
          <strong>{s.name}</strong>{#if s.current}<em>{t('screens.current')}</em>{/if}
          <small>{s.address} · {t('screens.seen', { when: formatDateTimeShort(s.last_seen_at) })}</small>
        </span>
        <button type="button" class="fh-btn danger" class:armed={armed === s.id} onclick={() => remove(s)}
          aria-label={t(armed === s.id ? 'screens.confirmName' : 'screens.removeName', { name: s.name })}>
          {t(armed === s.id ? 'screens.confirm' : 'screens.remove')}
        </button>
      </li>
    {/each}
  </ul>
{:else}
  <p class="fh-note">{t('screens.none')}</p>
{/if}

<style>
  .code {
    flex: 1 1 10rem;
    width: auto;
    text-transform: uppercase;
  }
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
  }
  .who {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem 0.6rem;
    min-width: 0;
  }
  em {
    color: var(--ink-soft);
    font-size: var(--fs-xs);
  }
  small {
    flex-basis: 100%;
    color: var(--ink-soft);
    font-size: var(--fs-xs);
  }
</style>
