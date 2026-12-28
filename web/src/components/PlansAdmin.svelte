<script lang="ts">
  // Admin → Devices: floor plans. Import a picture-elements card from an HA dashboard (image + its
  // devices), then rename, reorder or delete. Placing items is done on the Home page in edit mode.
  // SECURITY: admin endpoints only; the server fetches the image from HA's /local/ folder itself.
  // COMPLIANCE: plan images show the home's layout; they are stored in /data (HA backups) and deleted with the plan.
  import { api } from '../lib/api';
  import { canType } from '../lib/keyboard.svelte';
  import { dash, loadDashboard } from '../lib/dashboard.svelte';
  import { t } from '../lib/i18n.svelte';

  interface Source { url_path: string | null; title: string; cards: Array<{ image: string | null; elements: number }> }
  let sources = $state<Source[] | null>(null);
  let loading = $state(false);
  let error = $state('');
  let note = $state('');
  let armed = $state<number | null>(null);
  let names = $state<Record<string, string>>({});

  const stem = (img: string | null, i: number): string => {
    const base = img?.split('/').pop()?.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim();
    return base ? base[0]!.toUpperCase() + base.slice(1, 40) : `Plan ${i + 1}`;
  };
  const key = (s: Source, i: number): string => `${s.url_path ?? ''}#${i}`;
  const importable = (img: string | null): boolean => !!img && img.startsWith('/local/') && !/\.svg$/i.test(img);

  async function loadSources(): Promise<void> {
    loading = true;
    error = '';
    try {
      sources = (await api<{ dashboards: Source[] }>('/admin/plans/sources')).dashboards;
    } catch {
      error = t('plans.sourcesError');
    } finally {
      loading = false;
    }
  }
  async function importCard(s: Source, i: number): Promise<void> {
    error = '';
    note = '';
    try {
      const r = await api<{ items: unknown[]; skipped: number }>('/admin/plans/import', {
        method: 'POST',
        body: { dashboard: s.url_path, card: i, name: names[key(s, i)] ?? stem(s.cards[i]!.image, i) },
      });
      note = t('plans.imported', { items: r.items.length, skipped: r.skipped });
      await loadDashboard();
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      error = code === 'unsupported_image' ? t('plans.badImage') : code === 'too_many' ? t('plans.tooMany') : t('admin.saveError');
    }
  }
  async function run(fn: () => Promise<unknown>): Promise<void> {
    error = '';
    try {
      await fn();
      await loadDashboard();
    } catch {
      error = t('admin.saveError');
    }
  }
  function move(i: number, dir: -1 | 1): void {
    const ids = dash.plans.map((p) => p.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    void run(() => api('/admin/plans-order', { method: 'PUT', body: { ids } }));
  }
  function remove(id: number): void {
    if (armed !== id) {
      armed = id;
      return;
    }
    armed = null;
    void run(() => api(`/admin/plans/${id}`, { method: 'DELETE', body: {} }));
  }
</script>

<h3>{t('plans.title')}</h3>
<p class="fh-note help">{t('plans.hint')}</p>
<div class="fh-list">
  {#each dash.plans as p, i (p.id)}
    <div class="fh-item">
      <div class="grow">
        {#if canType()}
          <input class="fh-input" type="text" value={p.name} maxlength="40" aria-label={t('plans.name')}
            onchange={(ev) => { const v = ev.currentTarget.value.trim(); if (v) void run(() => api(`/admin/plans/${p.id}`, { method: 'PATCH', body: { name: v } })); }} />
        {:else}<strong>{p.name}</strong>{/if}
        <small>{t('plans.itemCount', { n: p.items.length })}</small>
      </div>
      <button type="button" class="fh-btn" disabled={i === 0} onclick={() => move(i, -1)} aria-label={t('devices.up')}>↑</button>
      <button type="button" class="fh-btn" disabled={i === dash.plans.length - 1} onclick={() => move(i, 1)} aria-label={t('devices.down')}>↓</button>
      <button type="button" class="fh-btn danger" class:armed={armed === p.id} onclick={() => remove(p.id)}>{armed === p.id ? t('plans.confirmRemove') : t('plans.remove')}</button>
    </div>
  {/each}
</div>

{#if !sources}
  <button type="button" class="fh-btn primary import" disabled={loading} onclick={loadSources}>{loading ? t('plans.loading') : t('plans.importFromHa')}</button>
{:else if sources.length === 0}
  <p class="fh-note">{t('plans.noSources')}</p>
{:else}
  {#each sources as s (s.url_path ?? '')}
    <p class="fh-label">{s.title}</p>
    <div class="fh-list">
      {#each s.cards as c, i (i)}
        <div class="fh-item">
          <div class="grow">
            {#if canType() && importable(c.image)}
              <input class="fh-input" type="text" maxlength="40" value={names[key(s, i)] ?? stem(c.image, i)} aria-label={t('plans.name')}
                oninput={(ev) => (names[key(s, i)] = ev.currentTarget.value)} />
            {:else}<strong>{stem(c.image, i)}</strong>{/if}
            <small>{c.image ?? '–'} · {t('plans.elementCount', { n: c.elements })}</small>
          </div>
          {#if importable(c.image)}
            <button type="button" class="fh-btn" onclick={() => importCard(s, i)}>{t('plans.import')}</button>
          {:else}
            <small class="na">{t('plans.notImportable')}</small>
          {/if}
        </div>
      {/each}
    </div>
  {/each}
{/if}
{#if note}<p class="fh-note" role="status">{note}</p>{/if}
{#if error}<p class="fh-err" role="alert">{error}</p>{/if}

<style>
  h3 {
    margin: 2rem 0 0.4rem;
    font-size: var(--fs-md);
  }
  .import {
    margin-top: 0.8rem;
  }
  .na {
    color: var(--ink-soft);
  }
</style>
