<script lang="ts">
  // Create or edit a Local Calendar event (dashboard edit mode or Admin). Only title + times are sent,
  // plus WHO it is for: the server picks that member's calendar, or the shared one (with a numeric tag).
  // COMPLIANCE: the summary is family personal data; it is sent to HA only, never stored or logged here.
  import { agendaTabLabel } from '../lib/agenda-tab';
  import { untrack } from 'svelte';
  import { api } from '../lib/api';
  import { addDays, daysBetween, fromMinutes, toMinutes } from '../lib/dates';
  import DatePicker from './DatePicker.svelte';
  import TimePicker from './TimePicker.svelte';
  import { COUNTDOWN_UNITS, canWriteFor, type AgendaEvent, type CalendarLink, type CountdownUnit } from '../lib/agenda.svelte';
  import { fam } from '../lib/family.svelte';
  import { t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';

  let { event, links, ondone }: { event: AgendaEvent | null; links: CalendarLink[]; ondone: () => void } = $props();
  const members = $derived(fam.board?.members ?? []);
  const init = untrack(() => event);
  const tz = untrack(() => app.settings.time_zone);
  // Technical format (machine key, never shown): 'en-CA'/'en-GB' give YYYY-MM-DD / HH:MM.
  const local = (iso: string): string => {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso));
    const g = (k: string): string => p.find((x) => x.type === k)?.value ?? '00';
    return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}`;
  };
  const dayBefore = (d: string): string => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());

  const firstWho = untrack(() => (canWriteFor(links, null) ? null : (links.find((l) => l.member_id !== null)?.member_id ?? null)));
  let who = $state<number | null>(init ? init.member_id : firstWho);
  let countdown = $state<CountdownUnit | null>(init?.countdown ?? null);
  let summary = $state(init?.summary ?? '');
  let allDay = $state(init?.all_day ?? false);
  const s0 = untrack(() => (init ? (init.all_day ? init.start : local(init.start)) : `${today}T18:00`));
  const e0 = untrack(() => (init ? (init.all_day ? dayBefore(init.end) : local(init.end)) : `${today}T19:00`));
  // Date and time are picked separately (touch pickers); the wire format stays YYYY-MM-DD[THH:MM].
  let sDate = $state(s0.slice(0, 10));
  let sTime = $state(s0.slice(11, 16) || '18:00');
  let eDate = $state(e0.slice(0, 10));
  let eTime = $state(e0.slice(11, 16) || '19:00');
  const start = $derived(allDay ? sDate : `${sDate}T${sTime}`);
  const end = $derived(allDay ? eDate : `${eDate}T${eTime}`);
  const endBeforeStart = $derived(end < start || (!allDay && end === start));
  let error = $state('');

  // Moving the start keeps the event's length (end follows), like calendar apps do.
  function setStartDate(v: string): void {
    eDate = addDays(eDate, daysBetween(sDate, v));
    sDate = v;
  }
  function setStartTime(v: string): void {
    const shifted = toMinutes(eTime) + toMinutes(v) - toMinutes(sTime);
    eDate = addDays(eDate, Math.floor(shifted / 1440));
    eTime = fromMinutes(shifted);
    sTime = v;
  }

  function setAllDay(v: boolean): void {
    allDay = v;
    if (v && countdown !== null) countdown = 'days';
  }

  async function save(): Promise<void> {
    error = '';
    // countdown: the same calendar event is also counted down to on the wall (a tag, not a copy).
    const body = { member_id: who, summary: summary.trim(), all_day: allDay, start, end, countdown };
    try {
      if (init?.uid) await api('/admin/events', { method: 'PATCH', body: { ...body, calendar: init.calendar, uid: init.uid, recurrence_id: init.recurrence_id } });
      else await api('/admin/events', { method: 'POST', body });
      ondone();
    } catch {
      error = t('agendaAdmin.eventError');
    }
  }
</script>

<p class="fh-label">{t('agendaAdmin.forWhom')}</p>
<div class="fh-row">
  <!-- Every member is offered; one without an own calendar goes to the shared one (disabled only if there is none). -->
  <button type="button" class="fh-btn" class:on={who === null} aria-pressed={who === null} disabled={!canWriteFor(links, null)} onclick={() => (who = null)}>🏠 {t('agenda.family')}</button>
  {#each members as m (m.id)}
    <button type="button" class="fh-btn" class:on={who === m.id} aria-pressed={who === m.id} disabled={!canWriteFor(links, m.id) || (!!init?.recurrence_id && m.id !== init.member_id)} onclick={() => (who = m.id)}>{m.avatar} {m.name}</button>
  {/each}
</div>
{#if !canWriteFor(links, null)}<p class="fh-note">{t('agendaAdmin.noSharedCalendar', { tab: agendaTabLabel() })}</p>{/if}
<p class="fh-label">{t('agendaAdmin.summary')}</p>
<input class="fh-input" maxlength="100" bind:value={summary} autocomplete="off" />
<div class="fh-row gap">
  <button type="button" class="fh-btn" class:on={!allDay} onclick={() => setAllDay(false)}>{t('agendaAdmin.timed')}</button>
  <button type="button" class="fh-btn" class:on={allDay} onclick={() => setAllDay(true)}>{t('agenda.allDay')}</button>
</div>
<p class="fh-label">{t('agendaAdmin.start')}</p>
<div class="when">
  <DatePicker bind:value={() => sDate, setStartDate} label={t('agendaAdmin.start')} />
  {#if !allDay}<TimePicker bind:value={() => sTime, setStartTime} label={t('agendaAdmin.start')} />{/if}
</div>
<p class="fh-label">{allDay ? t('agendaAdmin.lastDay') : t('agendaAdmin.end')}</p>
<div class="when">
  <DatePicker bind:value={eDate} label={allDay ? t('agendaAdmin.lastDay') : t('agendaAdmin.end')} />
  {#if !allDay}<TimePicker bind:value={eTime} label={t('agendaAdmin.end')} />{/if}
</div>
{#if endBeforeStart}<p class="fh-err" role="alert">{t('picker.endBeforeStart')}</p>{/if}
<p class="fh-label">{t('agendaAdmin.alsoCountdown')}</p>
  <div class="fh-row">
    <button type="button" class="fh-btn" class:on={countdown === null} aria-pressed={countdown === null} onclick={() => (countdown = null)}>{t('agendaAdmin.noCountdown')}</button>
    {#each COUNTDOWN_UNITS.filter((u) => !allDay || u === 'days') as u}
      <button type="button" class="fh-btn" class:on={countdown === u} aria-pressed={countdown === u} onclick={() => (countdown = u)}>{t(`countdown.unit.${u}`)}</button>
    {/each}
  </div>
<p class="fh-note">{t('agendaAdmin.privacyHint')}</p>
{#if error}<p class="fh-err" role="alert">{error}</p>{/if}
<div class="fh-row gap">
  <button type="button" class="fh-btn primary" disabled={!summary.trim() || endBeforeStart || !canWriteFor(links, who)} onclick={save}>{t('familyAdmin.save')}</button>
  <button type="button" class="fh-btn" onclick={ondone}>{t('familyAdmin.cancel')}</button>
</div>

<style>
  .gap {
    margin-top: 1rem;
  }
  .when {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 1rem 2rem;
  }
  .when > :global(.dp) {
    flex: 1 1 26rem;
  }
</style>
