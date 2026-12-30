<script lang="ts">
  // Create / edit / delete a countdown (Admin → Agenda, or the dashboard in edit mode).
  // COMPLIANCE: the title is a short label typed by a parent (family personal data); stored in our DB
  // only, never logged. A countdown keeps a date, an optional time of day and a display unit.
  import { TwoTap } from '../lib/confirm.svelte';
  import { untrack } from 'svelte';
  import { api } from '../lib/api';
  import DatePicker from './DatePicker.svelte';
  import TimePicker from './TimePicker.svelte';
  import { COUNTDOWN_UNITS, type Countdown, type CountdownUnit } from '../lib/agenda.svelte';
  import { fam } from '../lib/family.svelte';
  import { t } from '../lib/i18n.svelte';

  let { item, ondone }: { item: Countdown | null; ondone: () => void } = $props();
  const ICONS = ['🎂', '🎄', '✈️', '🏖️', '🎒', '🎉', '⚽', '🏥', '📅'];
  const init = untrack(() => item);
  const members = $derived(fam.board?.members ?? []);

  let title = $state(init?.title ?? '');
  let icon = $state(init?.icon ?? ICONS[0]!);
  let date = $state(init?.date ?? '');
  let timed = $state(init?.time != null);
  let clock = $state(init?.time ?? '18:00');
  let unit = $state<CountdownUnit>(init?.unit ?? 'days');
  let member = $state<number | null>(init?.member_id ?? null);
  let error = $state('');
  const armed = new TwoTap();

  // A countdown in hours/minutes/seconds is only meaningful with a time of day (default 18:00).
  function setUnit(u: CountdownUnit): void {
    unit = u;
    if (u !== 'days') timed = true;
  }

  async function save(): Promise<void> {
    error = '';
    const body = { title: title.trim(), icon, date, time: timed ? clock : null, unit, member_id: member };
    try {
      if (init) await api(`/admin/countdowns/${init.id}`, { method: 'PATCH', body });
      else await api('/admin/countdowns', { method: 'POST', body });
      ondone();
    } catch {
      error = t('familyAdmin.saveError');
    }
  }
  async function remove(): Promise<void> {
    if (!init) return;
    if (!armed.confirm()) return;
    try {
      await api(`/admin/countdowns/${init.id}`, { method: 'DELETE' });
      ondone();
    } catch {
      error = t('familyAdmin.saveError');
    }
  }
</script>

<p class="fh-label">{t('agendaAdmin.title')}</p>
<input class="fh-input" maxlength="40" bind:value={title} autocomplete="off" />
<p class="fh-label">{t('familyAdmin.icon')}</p>
<div class="fh-row">
  {#each ICONS as i}
    <button type="button" class="fh-btn fh-emoji" class:on={icon === i} aria-pressed={icon === i} onclick={() => (icon = i)}>{i}</button>
  {/each}
</div>
<p class="fh-label">{t('agendaAdmin.date')}</p>
<DatePicker bind:value={date} label={t('agendaAdmin.date')} />
<p class="fh-label">{t('countdown.time')}</p>
<div class="fh-row">
  <button type="button" class="fh-btn" class:on={!timed} aria-pressed={!timed} disabled={unit !== 'days'} onclick={() => (timed = false)}>{t('countdown.noTime')}</button>
  <button type="button" class="fh-btn" class:on={timed} aria-pressed={timed} onclick={() => (timed = true)}>{t('countdown.atTime')}</button>
</div>
{#if timed}<TimePicker bind:value={clock} label={t('countdown.time')} />{/if}
<p class="fh-label">{t('countdown.show')}</p>
<div class="fh-row">
  {#each COUNTDOWN_UNITS as u}
    <button type="button" class="fh-btn" class:on={unit === u} aria-pressed={unit === u} onclick={() => setUnit(u)}>{t(`countdown.unit.${u}`)}</button>
  {/each}
</div>
<p class="fh-label">{t('agendaAdmin.forWhom')}</p>
<div class="fh-row">
  <button type="button" class="fh-btn" class:on={member === null} aria-pressed={member === null} onclick={() => (member = null)}>🏠 {t('agenda.family')}</button>
  {#each members as m (m.id)}
    <button type="button" class="fh-btn" class:on={member === m.id} aria-pressed={member === m.id} onclick={() => (member = m.id)}>{m.avatar} {m.name}</button>
  {/each}
</div>
{#if error}<p class="fh-err" role="alert">{error}</p>{/if}
<div class="fh-row gap">
  <button type="button" class="fh-btn primary" disabled={!date || !title.trim() || (timed && !clock)} onclick={save}>{t('familyAdmin.save')}</button>
  <button type="button" class="fh-btn" onclick={ondone}>{t('familyAdmin.cancel')}</button>
  {#if init}<button type="button" class="fh-btn danger" class:armed={armed.is()} onclick={remove}>{armed.is() ? t('familyAdmin.deleteConfirm') : t('familyAdmin.delete')}</button>{/if}
</div>

<style>
  .gap {
    margin-top: 1rem;
  }
</style>
