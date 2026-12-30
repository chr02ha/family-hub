<script lang="ts">
  import P from './P.svelte';
  import { mdiTimerSandEmpty } from '@mdi/js';
  import { TwoTap } from '../lib/confirm.svelte';
  import { canType as keyboardAvailable } from '../lib/keyboard.svelte';
  import { untrack } from 'svelte';
  import { api } from '../lib/api';
  import { CHORE_ICONS, MODES, PARTS, POINT_TIERS, WEEK_BITS, type Chore, type Member } from '../lib/family-admin';
  import { t, weekdayShort } from '../lib/i18n.svelte';
  import Select from './Select.svelte';

  let { chore, members, ondone }: { chore: Chore | null; members: Member[]; ondone: () => void } = $props();
  // The form edits a snapshot; later prop changes must not overwrite what the parent is typing.
  const init = untrack(() => chore);
  let title = $state(init?.title ?? '');
  let icon = $state(init?.icon ?? CHORE_ICONS[0]!);
  let points = $state(init?.points ?? 1);
  let part = $state<Chore['part_of_day']>(init?.part_of_day ?? 'morning');
  let weekdays = $state(init?.weekdays ?? 127);
  let mode = $state<Chore['assign_mode']>(init?.assign_mode ?? 'single');
  let period = $state<'daily' | 'weekly'>(init?.rotation_period ?? 'daily');
  let approval = $state(init?.requires_approval ?? false);
  let active = $state(init?.active ?? true);
  let assignees = $state<number[]>(init ? [...init.assignees] : []);
  let error = $state('');
  const armed = new TwoTap();
  const canType = $derived(keyboardAvailable());

  const dayName = (bit: number): string =>
    weekdayShort(new Date(Date.UTC(2026, 0, 4 + bit))) /* 2026-01-04 is a Sunday = bit 0 */;

  function toggleMember(id: number): void {
    if (mode === 'single') assignees = [id];
    else assignees = assignees.includes(id) ? assignees.filter((x) => x !== id) : [...assignees, id];
  }

  function setMode(m: Chore['assign_mode']): void {
    mode = m;
    if (m === 'single' && assignees.length > 1) assignees = assignees.slice(0, 1);
  }

  const valid = $derived(title.trim().length > 0 && weekdays > 0 && (mode === 'single' ? assignees.length === 1 : assignees.length > 0));

  async function save(): Promise<void> {
    error = '';
    const body = {
      title: title.trim(), icon, points, part_of_day: part, weekdays, assign_mode: mode,
      rotation_period: mode === 'rotation' ? period : null, requires_approval: approval, active, assignees,
    };
    try {
      if (init) await api(`/admin/chores/${init.id}`, { method: 'PATCH', body });
      else await api('/admin/chores', { method: 'POST', body });
      ondone();
    } catch {
      error = t('familyAdmin.saveError');
    }
  }

  async function remove(): Promise<void> {
    if (!init) return;
    if (!armed.confirm()) return;
    try {
      await api(`/admin/chores/${init.id}`, { method: 'DELETE', body: {} });
      ondone();
    } catch {
      error = t('familyAdmin.saveError');
    }
  }
</script>

<!-- Compact rows: label left, one control right; long choices in dropdowns. -->
{#snippet sw(on: boolean, label: string, set: (v: boolean) => void)}
  <button type="button" class="fh-sw" class:on role="switch" aria-checked={on} aria-label={label} onclick={() => set(!on)}><span></span></button>
{/snippet}
<div class="fh-srow">
  <span class="fh-lbl">{t('familyAdmin.choreTitle')}</span>
  {#if canType}
    <input class="fh-input" maxlength="60" bind:value={title} autocomplete="off" aria-label={t('familyAdmin.choreTitle')} />
  {:else}
    <span class="fh-note">{init ? init.title : t('familyAdmin.needIngress')}</span>
  {/if}
</div>

<div class="fh-srow stack">
  <span class="fh-lbl">{t('familyAdmin.icon')}</span>
  <div class="fh-picks">
    {#each CHORE_ICONS as i}
      <button type="button" class="fh-btn fh-emoji" class:on={icon === i} onclick={() => (icon = i)} aria-pressed={icon === i}>{i}</button>
    {/each}
  </div>
</div>

<div class="fh-srow">
  <span class="fh-lbl">{t('familyAdmin.points')}</span>
  <div class="fh-seg">
    {#each POINT_TIERS as p}
      <button type="button" class:on={points === p} aria-pressed={points === p} onclick={() => (points = p)}>{p}</button>
    {/each}
  </div>
</div>

<div class="fh-srow">
  <span class="fh-lbl">{t('familyAdmin.part')}</span>
  <Select label={t('familyAdmin.part')} value={part} onchange={(v) => (part = v as Chore['part_of_day'])}
    options={PARTS.map((p) => ({ value: p, label: t(`family.part.${p}`) }))} />
</div>

<div class="fh-srow wrap">
  <span class="fh-lbl">{t('familyAdmin.days')}</span>
  <div class="fh-seg">
    {#each WEEK_BITS as bit}
      {@const on = (weekdays & (1 << bit)) !== 0}
      <button type="button" class:on onclick={() => (weekdays ^= 1 << bit)} aria-pressed={on}>{dayName(bit)}</button>
    {/each}
  </div>
</div>

<div class="fh-srow">
  <span class="fh-lbl">{t('familyAdmin.mode')}<small>{t(`familyAdmin.modeHelp.${mode}`)}</small></span>
  <Select label={t('familyAdmin.mode')} value={mode} onchange={(v) => setMode(v as Chore['assign_mode'])}
    options={MODES.map((m) => ({ value: m, label: t(`familyAdmin.modes.${m}`) }))} />
</div>
{#if mode === 'rotation'}
  <div class="fh-srow">
    <span class="fh-lbl"></span>
    <div class="fh-seg">
      <button type="button" class:on={period === 'daily'} aria-pressed={period === 'daily'} onclick={() => (period = 'daily')}>{t('familyAdmin.rotateDaily')}</button>
      <button type="button" class:on={period === 'weekly'} aria-pressed={period === 'weekly'} onclick={() => (period = 'weekly')}>{t('familyAdmin.rotateWeekly')}</button>
    </div>
  </div>
{/if}

<div class="fh-srow stack">
  <span class="fh-lbl">{t('familyAdmin.who')}</span>
  <div class="fh-picks">
    {#each members as m (m.id)}
      {@const on = assignees.includes(m.id)}
      <button type="button" class="fh-btn" class:on onclick={() => toggleMember(m.id)} aria-pressed={on}>
        {m.avatar} {m.name}{#if mode === 'rotation' && on}&nbsp;·&nbsp;{assignees.indexOf(m.id) + 1}{/if}
      </button>
    {/each}
  </div>
</div>

<div class="fh-srow">
  <span class="fh-lbl"><span class="ci"><P d={mdiTimerSandEmpty} size="1.2em" /></span> {t('familyAdmin.needsApproval')}</span>
  {@render sw(approval, t('familyAdmin.needsApproval'), (v) => (approval = v))}
</div>
<div class="fh-srow">
  <span class="fh-lbl">{t('familyAdmin.active')}</span>
  {@render sw(active, t('familyAdmin.active'), (v) => (active = v))}
</div>

{#if error}<p class="fh-err" role="alert">{error}</p>{/if}
<div class="fh-row actions">
  <button type="button" class="fh-btn primary" disabled={!valid} onclick={save}>{t('familyAdmin.save')}</button>
  <button type="button" class="fh-btn" onclick={ondone}>{t('familyAdmin.cancel')}</button>
  {#if init}
    <button type="button" class="fh-btn danger" class:armed={armed.is()} onclick={remove}>{armed.is() ? t('familyAdmin.deleteConfirm') : t('familyAdmin.delete')}</button>
  {/if}
</div>

<style>
  .actions {
    margin-top: 1.4rem;
  }
</style>
