<script lang="ts">
  // Settings of the photo widget, in its widget sheet (edit mode): the frame (none, a thin line, white mat,
  // black, wood: each shown as a small preview), how often the photo changes, fill the widget or show the whole photo.
  // SECURITY: admin session (edit mode); the server validates every value (settings.ts photo_widget).
  import { api } from '../lib/api';
  import { t } from '../lib/i18n.svelte';
  import { app, type Settings } from '../lib/store.svelte';
  import Select from './Select.svelte';

  const BORDERS = ['none', 'thin', 'white', 'black', 'wood'] as const;
  const EVERY = [10, 20, 30, 60, 120, 300, 600];
  let err = $state('');
  const p = $derived(app.settings.photo_widget);

  async function set(patch: Partial<Settings['photo_widget']>): Promise<void> {
    err = '';
    try {
      app.settings = await api<Settings>('/settings', { method: 'PUT', body: { photo_widget: patch } });
      err = '';
    } catch {
      err = t('admin.saveError');
    }
  }
  const every = (s: number): string => (s < 60 ? t('photo.sec', { n: s }) : t('photo.min', { n: s / 60 }));
</script>

<p class="fh-label">{t('photo.border')}</p>
<div class="looks" role="radiogroup" aria-label={t('photo.border')}>
  {#each BORDERS as b (b)}
    <button type="button" class="look" class:on={p.border === b} role="radio" aria-checked={p.border === b} onclick={() => set({ border: b })}>
      <span class="pv b-{b}"><span></span></span>
      <span class="nm">{t(`photo.border.${b}`)}</span>
    </button>
  {/each}
</div>
<div class="fh-srow">
  <span class="fh-lbl">{t('frame.every')}</span>
  <Select label={t('frame.every')} value={String(p.interval_s)} onchange={(v) => set({ interval_s: Number(v) })}
    options={[...new Set([...EVERY, p.interval_s])].sort((a, b) => a - b).map((s) => ({ value: String(s), label: every(s) }))} />
</div>
<div class="fh-srow">
  <span class="fh-lbl">{t('photo.fit')}</span>
  <div class="fh-seg">
    <button type="button" class:on={p.fit === 'cover'} aria-pressed={p.fit === 'cover'} onclick={() => set({ fit: 'cover' })}>{t('photo.fit.cover')}</button>
    <button type="button" class:on={p.fit === 'contain'} aria-pressed={p.fit === 'contain'} onclick={() => set({ fit: 'contain' })}>{t('photo.fit.contain')}</button>
  </div>
</div>
{#if err}<p class="fh-err" role="alert">{err}</p>{/if}

<style>
  .looks {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-1);
    margin-bottom: var(--sp-2);
  }
  .look {
    min-width: 8rem;
    min-height: var(--tap);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.4rem;
    padding: var(--sp-1);
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-sm);
    background: var(--paper);
    color: var(--ink);
  }
  .look.on {
    border-color: var(--ink);
    box-shadow: inset 0 0 0 0.12rem var(--ink);
  }
  .nm {
    font-size: var(--fs-xs);
    font-weight: 600;
  }
  /* Small previews of the frames (same tokens as PhotoWidget). */
  .pv {
    width: 6rem;
    height: 4rem;
    display: block;
    padding: 0;
  }
  .pv > span {
    display: block;
    width: 100%;
    height: 100%;
    background: linear-gradient(160deg, var(--m-c2), var(--m-c3));
  }
  .pv.b-none > span {
    border-radius: var(--r-sm);
  }
  .pv.b-thin > span {
    border-radius: 0.4rem;
    box-shadow: 0 0 0 0.12rem var(--rule);
  }
  .pv.b-white {
    padding: 0.4rem;
    background: var(--pf-mat);
    box-shadow: inset 0 0 0 0.2rem var(--pf-edge);
  }
  .pv.b-black {
    padding: 0.35rem;
    background: linear-gradient(145deg, var(--pf-black-hi), var(--pf-black));
  }
  .pv.b-wood {
    padding: 0.45rem;
    background: linear-gradient(145deg, var(--pf-wood-hi), var(--pf-wood) 55%, var(--pf-wood-lo));
  }
</style>
