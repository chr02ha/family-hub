<script lang="ts">
  import { api, ApiError } from '../lib/api';
  import { formatDateTimeShort, t } from '../lib/i18n.svelte';

  type Scope = 'agenda:read' | 'lists:read' | 'lists:write' | 'dashboard:read' | 'home:read' | 'devices:read';
  interface Credential {
    id: string;
    name: string;
    scopes: Scope[];
    created_at: string;
    expires_at: string | null;
    revoked_at: string | null;
    last_used_at: string | null;
  }
  interface CreatedCredential extends Credential {
    token: string;
  }

  const scopeOptions: Array<{ value: Scope; label: string; detail: string }> = [
    { value: 'agenda:read', label: 'mcp.scopeAgenda', detail: 'mcp.scopeAgendaHint' },
    { value: 'lists:read', label: 'mcp.scopeLists', detail: 'mcp.scopeListsHint' },
    { value: 'lists:write', label: 'mcp.scopeListsWrite', detail: 'mcp.scopeListsWriteHint' },
    { value: 'dashboard:read', label: 'mcp.scopeDashboard', detail: 'mcp.scopeDashboardHint' },
    { value: 'home:read', label: 'mcp.scopeHome', detail: 'mcp.scopeHomeHint' },
    { value: 'devices:read', label: 'mcp.scopeDevices', detail: 'mcp.scopeDevicesHint' },
  ];
  const expiryOptions = [30, 90, 180, 365].map((days) => ({ value: String(days), label: t('mcp.days', { days }) }));

  let credentials = $state<Credential[]>([]);
  let name = $state('');
  let scopes = $state<Scope[]>([]);
  let expiryDays = $state('90');
  let loading = $state(false);
  let saving = $state(false);
  let error = $state('');
  let notice = $state('');
  let token = $state('');
  let armedId = $state<string | null>(null);
  let copying = $state(false);

  async function load(): Promise<void> {
    loading = true;
    error = '';
    try {
      credentials = (await api<{ credentials: Credential[] }>('/admin/mcp/credentials')).credentials;
    } catch {
      error = t('mcp.loadError');
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void load();
  });

  function toggleScope(scope: Scope, checked: boolean): void {
    scopes = checked
      ? [...scopes, scope]
      : scopes.filter((item) => item !== scope);
  }

  async function create(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    error = notice = '';
    if (!name.trim() || scopes.length === 0) return;
    saving = true;
    try {
      const expiresAt = new Date(Date.now() + Number(expiryDays) * 24 * 60 * 60 * 1000).toISOString();
      const created = await api<CreatedCredential>('/admin/mcp/credentials', {
        method: 'POST',
        body: { name: name.trim(), scopes, expires_at: expiresAt },
      });
      token = created.token;
      name = '';
      scopes = [];
      notice = t('mcp.created');
      await load();
    } catch (err) {
      error = err instanceof ApiError && err.message === 'credential_limit'
        ? t('mcp.limit')
        : t('mcp.createError');
    } finally {
      saving = false;
    }
  }

  async function revoke(credential: Credential): Promise<void> {
    if (armedId !== credential.id) {
      armedId = credential.id;
      return;
    }
    armedId = null;
    error = notice = '';
    try {
      await api(`/admin/mcp/credentials/${credential.id}`, { method: 'DELETE' });
      notice = t('mcp.revokedDone');
      await load();
    } catch {
      error = t('mcp.revokeError');
    }
  }

  async function copyToken(): Promise<void> {
    try {
      await navigator.clipboard.writeText(token);
      copying = true;
    } catch {
      error = t('mcp.copyError');
    }
  }

  function status(credential: Credential): string {
    if (credential.revoked_at) return t('mcp.revoked');
    if (credential.expires_at && Date.parse(credential.expires_at) <= Date.now()) return t('mcp.expired');
    return t('mcp.active');
  }
</script>

<section class="mcp-admin" aria-labelledby="mcp-heading">
  <h3 id="mcp-heading">{t('mcp.title')}</h3>
  <p class="fh-note">{t('mcp.hint')}</p>
  <p class="fh-note">{t('mcp.disabledHint')}</p>

  {#if token}
    <section class="token-panel" aria-labelledby="mcp-token-heading">
      <h4 id="mcp-token-heading">{t('mcp.tokenTitle')}</h4>
      <p class="fh-note">{t('mcp.tokenHint')}</p>
      <label class="fh-label" for="mcp-token">{t('mcp.tokenLabel')}</label>
      <input id="mcp-token" class="fh-input token" readonly value={token} onfocus={(event) => event.currentTarget.select()} />
      <div class="fh-row token-actions">
        <button type="button" class="fh-btn primary" onclick={copyToken}>{t('mcp.copy')}</button>
        <button type="button" class="fh-btn" onclick={() => { token = ''; copying = false; }}>{t('mcp.closeToken')}</button>
        {#if copying}<span class="fh-note" role="status">{t('mcp.copied')}</span>{/if}
      </div>
    </section>
  {/if}

  <form class="create-form" onsubmit={create}>
    <h4>{t('mcp.createTitle')}</h4>
    <label class="fh-label" for="mcp-name">{t('mcp.clientName')}</label>
    <input id="mcp-name" class="fh-input" bind:value={name} maxlength="48" autocomplete="off" placeholder={t('mcp.clientPlaceholder')} required />
    <label class="fh-label" for="mcp-expiry">{t('mcp.expiry')}</label>
    <select id="mcp-expiry" class="fh-input expiry" bind:value={expiryDays}>
      {#each expiryOptions as option (option.value)}
        <option value={option.value}>{option.label}</option>
      {/each}
    </select>
    <fieldset>
      <legend>{t('mcp.scopes')}</legend>
      {#each scopeOptions as scope (scope.value)}
        <label class="scope-option">
          <input type="checkbox" checked={scopes.includes(scope.value)} onchange={(event) => toggleScope(scope.value, event.currentTarget.checked)} />
          <span><strong>{t(scope.label)}</strong><small>{t(scope.detail)}</small></span>
        </label>
      {/each}
    </fieldset>
    <button type="submit" class="fh-btn primary" disabled={saving || !name.trim() || scopes.length === 0}>
      {saving ? t('mcp.creating') : t('mcp.create')}
    </button>
  </form>

  {#if notice}<p class="fh-note" role="status">{notice}</p>{/if}
  {#if error}<p class="fh-err" role="alert">{error}</p>{/if}

  <div class="credentials-head">
    <h4>{t('mcp.credentials')}</h4>
    <button type="button" class="fh-btn" onclick={load} disabled={loading}>{loading ? t('mcp.loading') : t('mcp.refresh')}</button>
  </div>
  {#if loading && credentials.length === 0}
    <p class="fh-note">{t('mcp.loading')}</p>
  {:else if credentials.length === 0}
    <p class="fh-note">{t('mcp.empty')}</p>
  {:else}
    <ul class="fh-list">
      {#each credentials as credential (credential.id)}
        <li class="credential">
          <div class="credential-main">
            <strong>{credential.name}</strong>
            <span class="credential-status">{status(credential)}</span>
            <small>{t('mcp.createdAt', { date: formatDateTimeShort(credential.created_at) })}</small>
            <small>{t('mcp.expiresAt', { date: credential.expires_at ? formatDateTimeShort(credential.expires_at) : t('mcp.never') })}</small>
            <small>{t('mcp.lastUsed', { date: credential.last_used_at ? formatDateTimeShort(credential.last_used_at) : t('mcp.never') })}</small>
            <small>{credential.scopes.map((scope) => t(scopeOptions.find((option) => option.value === scope)?.label ?? scope)).join(' · ')}</small>
          </div>
          {#if !credential.revoked_at && status(credential) === t('mcp.active')}
            <button type="button" class="fh-btn danger" class:armed={armedId === credential.id} onclick={() => revoke(credential)}>
              {t(armedId === credential.id ? 'mcp.confirmRevoke' : 'mcp.revoke')}
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .mcp-admin h3,
  .mcp-admin h4 {
    margin: 0.8rem 0;
    font-size: var(--fs-md);
  }
  .mcp-admin h4 {
    font-size: var(--fs-sm);
  }
  .create-form,
  .token-panel {
    margin: 1rem 0;
    padding: 1rem;
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-md);
  }
  .create-form .fh-input,
  .token-panel .fh-input {
    width: 100%;
    min-height: var(--tap);
  }
  .create-form .expiry {
    max-width: 12rem;
  }
  fieldset {
    margin: 1rem 0;
    padding: 0.8rem;
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-sm);
  }
  legend {
    padding: 0 0.4rem;
    font-size: var(--fs-sm);
    font-weight: 700;
  }
  .scope-option {
    display: flex;
    align-items: flex-start;
    gap: 0.8rem;
    min-height: var(--tap-lg);
    padding: 0.55rem 0;
    cursor: pointer;
  }
  .scope-option input {
    flex: none;
    width: 1.4rem;
    height: 1.4rem;
    margin-top: 0.2rem;
    accent-color: var(--ink);
  }
  .scope-option span {
    display: block;
    min-width: 0;
  }
  .scope-option small,
  .credential-main small {
    display: block;
    margin-top: 0.2rem;
    color: var(--ink-soft);
    font-size: var(--fs-xs);
  }
  .credentials-head,
  .credential,
  .token-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.8rem;
  }
  .credential {
    flex-wrap: wrap;
    padding: 0.8rem 0;
    border-bottom: 0.1rem solid var(--rule);
  }
  .credential-main {
    flex: 1 1 16rem;
    min-width: 0;
  }
  .credential-status {
    display: inline-block;
    margin-left: 0.6rem;
    color: var(--ink-soft);
    font-size: var(--fs-xs);
  }
  .token {
    font-family: monospace !important;
    overflow-wrap: anywhere;
  }
  @media (max-width: 600px) {
    .credentials-head,
    .credential {
      align-items: flex-start;
    }
    .token-actions {
      justify-content: flex-start;
    }
  }
</style>
