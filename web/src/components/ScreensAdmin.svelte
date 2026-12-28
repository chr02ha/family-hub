<script lang="ts">
  // Admin: paired screens (remove = that screen loses access at once) and approval by typed code.
  import { api, ApiError } from '../lib/api';
  import { formatDateTimeShort, t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  import LoadError from './LoadError.svelte';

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
  let name = $state('');
  let armed = $state<number | null>(null);
  let renaming = $state<number | null>(null);
  let draft = $state('');
  let message = $state('');
  let error = $state('');
  let loadFailed = $state(false);

  async function load(): Promise<void> {
    loadFailed = false;
    try {
      screens = (await api<{ screens: Screen[] }>('/admin/screens')).screens;
    } catch {
      loadFailed = true;
    }
  }
  $effect(() => {
    void app.screensSeq;
    void load();
  });

  async function add(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    error = message = '';
    try {
      await api('/pair/approve', { method: 'POST', body: { code, ...(name.trim() ? { name } : {}) } });
      code = name = '';
      message = t('pair.done');
    } catch (err) {
      error = err instanceof ApiError && err.message === 'code_not_found' ? t('pair.expired') : t('pair.failed');
    }
  }

  async function rename(e: SubmitEvent, s: Screen): Promise<void> {
    e.preventDefault();
    if (!draft.trim()) return;
    error = message = '';
    try {
      await api(`/admin/screens/${s.id}`, { method: 'PATCH', body: { name: draft } });
      renaming = null;
      await load();
    } catch {
      error = t('admin.saveError');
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

<p class="fh-note help">{t('screens.hint')}</p>
<form class="fh-row" onsubmit={add}>
  <input class="fh-input code" bind:value={code} maxlength="7" autocomplete="off" autocapitalize="characters" spellcheck="false"
    aria-label={t('screens.code')} placeholder={t('screens.code')} />
  <input class="fh-input name" bind:value={name} maxlength="40" autocomplete="off"
    aria-label={t('screens.name')} placeholder={t('screens.namePlaceholder')} />
  <button type="submit" class="fh-btn primary" disabled={code.trim().length < 6}>{t('screens.add')}</button>
</form>
{#if message}<p class="fh-note" role="status">{message}</p>{/if}
{#if error}<p class="fh-err" role="alert">{error}</p>{/if}

{#if loadFailed}<LoadError onretry={load} />{/if}
{#if screens.length}
  <ul class="fh-list">
    {#each screens as s (s.id)}
      <li>
        {#if renaming === s.id}
          <form class="fh-row rename" onsubmit={(e) => rename(e, s)}>
            <input class="fh-input newname" bind:value={draft} maxlength="40" autocomplete="off" aria-label={t('screens.name')} />
            <button type="submit" class="fh-btn primary" disabled={!draft.trim()}>{t('screens.save')}</button>
          </form>
        {:else}
        <span class="who">
          <strong>{s.name}</strong>{#if s.current}<em>{t('screens.current')}</em>{/if}
          <small>{s.address} · {t('screens.seen', { when: formatDateTimeShort(s.last_seen_at) })}</small>
        </span>
        <span class="fh-row">
        <button type="button" class="fh-btn" onclick={() => ((renaming = s.id), (draft = s.name), (armed = null))}
          aria-label={t('screens.renameName', { name: s.name })}>{t('screens.rename')}</button>
        <button type="button" class="fh-btn danger" class:armed={armed === s.id} onclick={() => remove(s)}
          aria-label={t(armed === s.id ? 'screens.confirmName' : 'screens.removeName', { name: s.name })}>
          {t(armed === s.id ? 'screens.confirm' : 'screens.remove')}
        </button>
        </span>
        {/if}
      </li>
    {/each}
  </ul>
{:else if !loadFailed}
  <p class="fh-note">{t('screens.none')}</p>
{/if}

<style>
  .code {
    flex: 1 1 8rem;
    width: auto;
    text-transform: uppercase;
  }
  .name {
    flex: 1 1 11rem;
    width: auto;
    min-width: 0;
  }
  .rename {
    flex: 1;
    flex-wrap: nowrap;
  }
  .newname {
    flex: 1;
    min-width: 0;
  }
  li {
    flex-wrap: wrap;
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
