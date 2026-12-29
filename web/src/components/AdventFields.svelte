<script lang="ts">
  // Settings of the advent calendar, in Admin → Advent and in its widget sheet (edit mode): month, first and
  // last door, one calendar per child (which members), each calendar's door colour, a scene / script when a door opens, show only
  // around the doors' days. SECURITY: admin session (edit mode); the server validates the shape and that the scene is offered.
  import LoadError from './LoadError.svelte';
  import { api } from '../lib/api';
  import { fam } from '../lib/family.svelte';
  import { t } from '../lib/i18n.svelte';
  import { app, moduleOn, type Settings } from '../lib/store.svelte';
  import type { CatEntity } from './EntityPicker.svelte';
  import Select from './Select.svelte';

  const COLORS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'] as const;

  let cat = $state<CatEntity[]>([]);
  let failed = $state(false);
  function loadCat(): void {
    failed = false;
    void api<{ entities: CatEntity[] }>('/admin/catalog').then((r) => (cat = r.entities)).catch(() => (failed = true));
  }
  let err = $state('');
  $effect(() => {
    loadCat();
  });
  const a = $derived(app.settings.advent);
  const months = $derived(Array.from({ length: 12 }, (_, i) => ({
    value: String(i + 1),
    label: new Intl.DateTimeFormat(app.settings.language === 'ro' ? 'ro-RO' : 'en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, i, 15))),
  })));
  const days = Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));
  const scenes = $derived([{ value: '', label: t('advent.noScene') }, ...cat.filter((e) => e.kind === 'scene' || e.kind === 'script').map((e) => ({ value: e.entity_id, label: e.name, sub: e.entity_id }))]);
  const members = $derived(fam.board?.members ?? []);
  const chosen = (id: number): boolean => a.members === null || a.members.includes(id);

  async function set(patch: Partial<Settings['advent']>): Promise<void> {
    err = '';
    try {
      app.settings = await api<Settings>('/settings', { method: 'PUT', body: { advent: patch } });
      err = '';
    } catch {
      err = t('admin.saveError');
    }
  }
  // One calendar shared by the family: the family module is off, nobody has one of their own, or nobody is chosen.
  const shared = $derived(!moduleOn('family') || members.length === 0 || (a.members !== null && !members.some((m) => a.members?.includes(m.id))));
  let picking = $state<string | null>(null);
  // Nothing stored for a calendar: the member's own colour, the accent for the shared one.
  const byDefault = (key: string): string => members.find((m) => String(m.id) === key)?.color ?? 'accent';
  const colorFor = (key: string): string => a.colors[key] ?? byDefault(key);
  function setColor(key: string, c: string): void {
    picking = null;
    const colors = { ...a.colors };
    if (c === byDefault(key)) delete colors[key];
    else colors[key] = c as Settings['advent']['colors'][string];
    void set({ colors });
  }
  function toggleMember(id: number): void {
    const all = members.map((m) => m.id);
    const cur = a.members ?? all;
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    void set({ members: next.length === all.length && all.every((x) => next.includes(x)) ? null : next });
  }
</script>

<div class="fh-srow">
  <span class="fh-lbl">{t('advent.month')}</span>
  <Select label={t('advent.month')} value={String(a.month)} options={months} onchange={(v) => set({ month: Number(v) })} />
</div>
<div class="fh-srow">
  <span class="fh-lbl">{t('advent.from')}</span>
  <Select label={t('advent.from')} value={String(a.from)} options={days.filter((d) => Number(d.value) <= a.to)} onchange={(v) => set({ from: Number(v) })} />
</div>
<div class="fh-srow">
  <span class="fh-lbl">{t('advent.to')}</span>
  <Select label={t('advent.to')} value={String(a.to)} options={days.filter((d) => Number(d.value) >= a.from)} onchange={(v) => set({ to: Number(v) })} />
</div>
{#snippet colorRow(key: string, name: string)}
  {@const cur = colorFor(key)}
  <button type="button" class="dot" class:accent={cur === 'accent'} style:background={cur === 'accent' ? null : `var(--m-${cur})`}
    aria-expanded={picking === key} aria-label={t('advent.colorFor', { name })} title={t('advent.colorFor', { name })}
    onclick={() => (picking = picking === key ? null : key)}></button>
{/snippet}
{#snippet swatches(key: string, name: string)}
  {#if picking === key}
    {@const cur = colorFor(key)}
    <div class="swatches" role="radiogroup" aria-label={t('advent.colorFor', { name })}>
      {#each ['accent', ...COLORS] as c (c)}
        <button type="button" class="sw" class:accent={c === 'accent'} class:on={cur === c} role="radio" aria-checked={cur === c}
          style:background={c === 'accent' ? null : `var(--m-${c})`}
          aria-label={c === 'accent' ? t('advent.colorAccent') : t('familyAdmin.colorN', { n: c.slice(1) })}
          onclick={() => setColor(key, c)}></button>
      {/each}
    </div>
  {/if}
{/snippet}

{#if moduleOn('family') && members.length}
  <p class="fh-label">{t('advent.perChild')}</p>
  <p class="fh-note help">{t('advent.perChildHint')}</p>
  {#each members as m (m.id)}
    <div class="fh-srow">
      <span class="fh-lbl">{m.avatar} {m.name}</span>
      <span class="ctl">
        {#if chosen(m.id)}{@render colorRow(String(m.id), m.name)}{/if}
        <button type="button" class="fh-sw" class:on={chosen(m.id)} role="switch" aria-checked={chosen(m.id)} aria-label={m.name} onclick={() => toggleMember(m.id)}><span></span></button>
      </span>
    </div>
    {@render swatches(String(m.id), m.name)}
  {/each}
{/if}
{#if shared}
  <div class="fh-srow">
    <span class="fh-lbl">{t('advent.sharedCal')}</span>
    <span class="ctl">{@render colorRow('0', t('advent.shared'))}</span>
  </div>
  {@render swatches('0', t('advent.shared'))}
{/if}
<div class="fh-srow">
  <span class="fh-lbl">{t('advent.scene')}<small class="help">{t('advent.sceneHint')}</small></span>
  <Select search label={t('advent.scene')} value={a.scene ?? ''} options={scenes} onchange={(v) => set({ scene: v || null })} />
</div>
<div class="fh-srow">
  <span class="fh-lbl">{t('advent.auto')}<small class="help">{t('advent.autoHint')}</small></span>
  <button type="button" class="fh-sw" class:on={a.auto} role="switch" aria-checked={a.auto} aria-label={t('advent.auto')} onclick={() => set({ auto: !a.auto })}><span></span></button>
</div>
{#if failed}<LoadError onretry={loadCat} />{/if}
{#if err}<p class="fh-err" role="alert">{err}</p>{/if}

<style>
  .ctl {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-2);
  }
  .swatches {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.4rem 0 0.8rem;
  }
  .dot,
  .sw {
    width: var(--tap);
    height: var(--tap);
    padding: 0;
    border: 0.12rem solid var(--rule);
    border-radius: 50%;
  }
  .dot.accent,
  .sw.accent {
    background: var(--lit);
  }
  .dot[aria-expanded='true'] {
    box-shadow: 0 0 0 0.2rem var(--paper), 0 0 0 0.38rem var(--ink);
  }
  .sw.on {
    box-shadow: 0 0 0 0.2rem var(--paper), 0 0 0 0.38rem var(--ink);
  }
</style>
