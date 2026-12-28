<script lang="ts">
  // Admin → General: download a backup / restore one (server/backup.ts).
  // SECURITY: admin endpoints; the file is checked completely on the server, here only for a readable summary.
  // COMPLIANCE: the file holds family first names, chores, points history and floor plans: the hint asks to keep it
  // private. Offered only through Home Assistant (phone / computer): on the wall a download would leave a copy with
  // personal data on the kiosk itself.
  import { ApiError, api, apiDownload } from '../lib/api';
  import { formatDateTimeShort, t } from '../lib/i18n.svelte';
  import { app, holdReloadForRestore } from '../lib/store.svelte';

  const MAX_BYTES = 96 * 1024 * 1024; // same cap as the server
  let busy = $state(false);
  let error = $state('');
  let done = $state('');
  let picked = $state<{ text: string; summary: string } | null>(null);
  let armed = $state(false);
  let input = $state<HTMLInputElement | null>(null);

  async function download(): Promise<void> {
    busy = true;
    error = '';
    try {
      const { blob, filename } = await apiDownload('/admin/backup');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      error = t('backup.failedDownload');
    } finally {
      busy = false;
    }
  }

  async function pick(e: Event): Promise<void> {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    (e.currentTarget as HTMLInputElement).value = '';
    error = '';
    done = '';
    armed = false;
    picked = null;
    if (!file) return;
    if (file.size > MAX_BYTES) {
      error = t('backup.notBackup');
      return;
    }
    const text = await file.text();
    try {
      const b = JSON.parse(text) as { format?: string; created_at?: string; tables?: Record<string, unknown[]> };
      if (b.format !== 'family-hub-backup' || typeof b.tables !== 'object' || !b.tables) throw new Error('format');
      const n = (k: string): number => (Array.isArray(b.tables?.[k]) ? b.tables[k].length : 0);
      const when = b.created_at && !Number.isNaN(Date.parse(b.created_at)) ? formatDateTimeShort(b.created_at) : '?';
      picked = { text, summary: t('backup.file', { date: when, members: n('members'), chores: n('chores'), devices: n('ha_bindings'), plans: n('floorplans') }) };
    } catch {
      error = t('backup.notBackup');
    }
  }

  async function restore(): Promise<void> {
    if (!picked) return;
    if (!armed) {
      armed = true;
      return;
    }
    busy = true;
    error = '';
    holdReloadForRestore(true);
    try {
      await api('/admin/restore', { method: 'POST', raw: picked.text });
      picked = null;
      done = t('backup.done');
      setTimeout(() => location.reload(), 1500);
    } catch (e) {
      holdReloadForRestore(false);
      const code = e instanceof ApiError ? e.message : '';
      error = code === 'backup_too_new' ? t('backup.tooNew') : code === 'not_a_backup' ? t('backup.notBackup') : t('backup.failed');
    } finally {
      busy = false;
      armed = false;
    }
  }
  // heading: false when the parent already shows the title (Admin → General section header).
  let { heading = true }: { heading?: boolean } = $props();
</script>

<div class="group">
  {#if heading}<h3>{t('backup.title')}</h3>{/if}
  {#if app.actor !== 'ingress'}
    <p class="fh-note">{t('backup.wall')}</p>
  {:else}
    <div class="row">
      <button type="button" class="fh-btn" disabled={busy} onclick={download}>{t('backup.download')}</button>
      <button type="button" class="fh-btn" disabled={busy} onclick={() => input?.click()}>{t('backup.restore')}</button>
      <input bind:this={input} type="file" accept=".json,application/json" hidden onchange={pick} aria-label={t('backup.restore')} />
    </div>
    {#if picked}
      <p class="fh-note">{picked.summary}</p>
      <div class="row">
        <button type="button" class="fh-btn danger" class:armed disabled={busy} onclick={restore}>{armed ? t('backup.sure') : t('backup.confirm')}</button>
        <button type="button" class="fh-btn" disabled={busy} onclick={() => { picked = null; armed = false; }}>{t('familyAdmin.cancel')}</button>
      </div>
    {/if}
    {#if done}<p class="fh-note ok" role="status">{done}</p>{/if}
    {#if error}<p class="fh-err" role="alert">{error}</p>{/if}
    <p class="hint help">{t('backup.hint')}</p>
    <p class="hint">{t('backup.safety')}</p>
  {/if}
</div>

<style>
  .group {
    margin-bottom: 1.4rem;
  }
  h3 {
    margin: 0 0 0.5rem;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--ink-soft);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    margin-bottom: 0.6rem;
  }
  .row :global(.fh-btn) {
    flex: 1 0 auto;
    min-height: var(--tap);
  }
  .ok {
    color: var(--ok);
  }
  .hint {
    margin: 0.5rem 0 0;
    color: var(--ink-soft);
    font-size: var(--fs-xs);
  }
</style>
