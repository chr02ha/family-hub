<script lang="ts">
  // Automatic ticks (Admin → Family): a sensor reaching a value ticks a
  // member's chore (e.g. the toothbrush: 120 s). The backend does it (server/home.ts), only while the family module is on.
  // SECURITY: shapes and limits checked again by the server (server/home-config.ts); only offered sensors are listed.
  import { TwoTap } from '../lib/confirm.svelte';
  import LoadError from './LoadError.svelte';
  import { mdiTrashCanOutline } from '@mdi/js';
  import { api } from '../lib/api';
  import type { FamilyData } from '../lib/family-admin';
  import { formatNumber, t } from '../lib/i18n.svelte';
  import { app, type Settings } from '../lib/store.svelte';
  import type { CatEntity } from './EntityPicker.svelte';
  import P from './P.svelte';
  import Select, { type Option } from './Select.svelte';

  let { fam }: { fam: FamilyData } = $props();
  let cat = $state<CatEntity[]>([]);
  let failed = $state(false);
  function loadCat(): void {
    failed = false;
    void api<{ entities: CatEntity[] }>('/admin/catalog').then((r) => (cat = r.entities)).catch(() => (failed = true));
  }
  let err = $state('');
  const armed = new TwoTap();
  $effect(() => {
    loadCat();
  });

  const NONE: Option = { value: '', label: '—' };
  const sensorO = $derived<Option[]>([NONE, ...cat.filter((e) => e.kind === 'sensor' && !!e.unit).map((e) => ({ value: e.entity_id, label: e.name, sub: [e.unit, e.entity_id].filter(Boolean).join(' · ') }))]);
  const choreO = $derived<Option[]>([NONE, ...fam.chores.map((c) => ({ value: String(c.id), label: c.title }))]);
  const memberO = $derived<Option[]>([NONE, ...fam.members.map((m) => ({ value: String(m.id), label: m.name }))]);
  const nameOf = (id: string): string => cat.find((e) => e.entity_id === id)?.name ?? id;
  const choreName = (id: number): string => fam.chores.find((c) => c.id === id)?.title ?? '—';
  const memberName = (id: number): string => fam.members.find((m) => m.id === id)?.name ?? '—';

  async function save(patch: Partial<Settings>): Promise<boolean> {
    err = '';
    try {
      app.settings = await api<Settings>('/settings', { method: 'PUT', body: patch });
      err = '';
      return true;
    } catch {
      err = t('home.invalid');
      return false;
    }
  }
  let at = $state({ entity: '', min: '60', chore: '', member: '' });
  const ok = $derived(!!at.entity && !!at.chore && !!at.member && Number.isFinite(Number(at.min)));
  async function add(): Promise<void> {
    const x = { entity_id: at.entity, min: Number(at.min), chore_id: Number(at.chore), member_id: Number(at.member) };
    if (await save({ auto_ticks: [...app.settings.auto_ticks, x] })) at = { entity: '', min: '60', chore: '', member: '' };
  }
  function remove(i: number): void {
    if (!armed.confirm(i)) return;
    void save({ auto_ticks: app.settings.auto_ticks.filter((_, j) => j !== i) });
  }
</script>

<h3 class="fh-label">{t('home.ticks')}</h3>
<p class="fh-note help">{t('home.ticksHint')}</p>
{#if failed}<LoadError onretry={loadCat} />{/if}
<ul class="fh-list">
  {#each app.settings.auto_ticks as x, i (i)}
    <li class="fh-item">
      <span class="grow">{nameOf(x.entity_id)} ≥ {formatNumber(x.min)}<small>{choreName(x.chore_id)} ({memberName(x.member_id)})</small></span>
      <button type="button" class="fh-round" class:armed={armed.is(i)} aria-label={`${armed.is(i) ? `${t('edit.sure')} ` : ''}${t('home.remove', { name: nameOf(x.entity_id) })}`} onclick={() => remove(i)}>
        {#if armed.is(i)}{t('edit.sure')}{:else}<P d={mdiTrashCanOutline} size="1.8rem" />{/if}
      </button>
    </li>
  {/each}
</ul>
{#if app.settings.auto_ticks.length < 10 && fam.chores.length}
  <div class="add">
    <div class="fh-srow"><span class="fh-lbl">{t('home.sensor')}</span><Select search label={t('home.sensor')} value={at.entity} options={sensorO} onchange={(v) => (at.entity = v)} /></div>
    <div class="fh-srow"><span class="fh-lbl">{t('home.atLeast')}</span>
      <Select label={t('home.atLeast')} value={at.min} options={['1', '30', '60', '90', '120', '150', '180'].map((n) => ({ value: n, label: n }))} onchange={(v) => (at.min = v)} /></div>
    <div class="fh-srow"><span class="fh-lbl">{t('home.chore')}</span><Select label={t('home.chore')} value={at.chore} options={choreO} onchange={(v) => (at.chore = v)} /></div>
    <div class="fh-srow"><span class="fh-lbl">{t('home.member')}</span><Select label={t('home.member')} value={at.member} options={memberO} onchange={(v) => (at.member = v)} /></div>
    <button type="button" class="fh-btn primary" disabled={!ok} onclick={add}>{t('home.add')}</button>
  </div>
{/if}
{#if err}<p class="fh-err" role="alert">{err}</p>{/if}

<style>
  .add {
    display: flex;
    flex-direction: column;
    padding-left: 1.6rem;
  }
  .add > .fh-btn {
    align-self: flex-end;
    margin-top: 0.6rem;
  }
</style>
