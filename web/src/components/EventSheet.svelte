<script lang="ts">
  // Tap on an event: details for everyone. In dashboard edit mode (PIN on the wall): edit or delete;
  // with `event === null`: create a new one in a linked calendar.
  // SECURITY: writes go to admin endpoints; the session comes from edit mode, never from this sheet.
  import P from './P.svelte';
  import { mdiPencilOutline } from '@mdi/js';
  import { TwoTap } from '../lib/confirm.svelte';
  import { agendaTabLabel } from '../lib/agenda-tab';
  import { dialog } from '../lib/dialog';
  import { untrack } from 'svelte';
  import { api } from '../lib/api';
  import { dayKey, loadAgenda, loadCalendarLinks, type AgendaEvent, type CalendarLink } from '../lib/agenda.svelte';
  import { formatTime, shortDate, t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  import EventForm from './EventForm.svelte';

  let { event, onclose }: { event: AgendaEvent | null; onclose: () => void } = $props();
  let mode = $state<'view' | 'edit'>(untrack(() => (event ? 'view' : 'edit')));
  let error = $state('');
  let busy = $state(false);
  const armed = new TwoTap();
  let links = $state<CalendarLink[] | null>(null);

  $effect(() => {
    if (mode === 'edit' && links === null)
      untrack(() => {
        loadCalendarLinks()
          .then((l) => (links = l))
          .catch(() => {
            links = [];
            error = t('agendaAdmin.eventError');
          });
      });
  });
  // Edit mode ended (Done, or the session expired) while this sheet was open: back to read-only.
  $effect(() => {
    if (!app.editing && untrack(() => mode) === 'edit') {
      if (event) mode = 'view';
      else onclose();
    }
  });

  async function remove(): Promise<void> {
    if (!event) return;
    if (!armed.confirm()) return;
    busy = true;
    try {
      await api('/admin/events/delete', { method: 'POST', body: { calendar: event.calendar, uid: event.uid, recurrence_id: event.recurrence_id } });
      await loadAgenda();
      onclose();
    } catch {
      error = t('agendaAdmin.eventError');
    } finally {
      busy = false;
    }
  }
  async function saved(): Promise<void> {
    await loadAgenda();
    onclose();
  }
  const when = $derived(
    !event ? '' : event.all_day ? `${shortDate(event.start)} · ${t('agenda.allDay')}` : `${shortDate(dayKey(event, app.settings.time_zone))} · ${formatTime(event.start)}–${formatTime(event.end)}`,
  );
</script>

<div class="scrim" role="presentation" onclick={onclose}></div>
<div class="sheet" role="dialog" aria-modal="true" use:dialog={onclose} aria-label={event?.summary ?? t('agendaAdmin.addEvent')}>
  <button type="button" class="fh-btn close" onclick={onclose} aria-label={t('admin.close')}>✕</button>
  {#if mode === 'edit'}
    <h2>{event ? t('familyAdmin.edit') : t('agendaAdmin.addEvent')}</h2>
    {#if error}<p class="fh-err" role="alert">{error}</p>{/if}
    {#if links === null}
      <p class="fh-note">…</p>
    {:else if links.length === 0}
      <p class="fh-note">{t('edit.noCalendars', { tab: agendaTabLabel() })}</p>
    {:else}
      <EventForm {event} {links} ondone={saved} />
    {/if}
  {:else if event}
    <h2>{event.summary}</h2>
    <p class="when">{when}</p>
    {#if error}<p class="fh-err" role="alert">{error}</p>{/if}
    {#if app.editing && event.uid && !event.editable}
      <p class="fh-note">{t('edit.readOnlyCalendar')}</p>
    {:else if app.editing && event.uid}
      <div class="fh-row">
        <button type="button" class="fh-btn" onclick={() => (mode = 'edit')}><span class="ci"><P d={mdiPencilOutline} size="1.2em" /></span> {t('familyAdmin.edit')}</button>
        <button type="button" class="fh-btn danger" class:armed={armed.is()} disabled={busy} onclick={remove}>{armed.is() ? t('familyAdmin.deleteConfirm') : t('familyAdmin.delete')}</button>
      </div>
    {:else if event.uid}
      <p class="fh-note">{t('edit.hint')}</p>
    {/if}
  {/if}
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    background: var(--scrim);
  }
  .sheet {
    position: fixed;
    /* Centered with margin:auto, not translate(-50%): a fractional translate blurs text in Chromium. */
    inset: 0;
    margin: auto;
    height: fit-content;
    width: 50rem;
    max-width: calc(100vw - 2rem);
    max-height: 70rem;
    overflow-y: auto;
    padding: 2.6rem 2.8rem;
    border-radius: var(--r-lg);
    background: var(--paper);
    box-shadow: var(--shadow);
  }
  .close {
    position: absolute;
    top: 1rem;
    right: 1rem;
    border: 0;
  }
  h2 {
    margin: 0 3rem 0.6rem 0;
    overflow-wrap: anywhere;
    font-family: var(--font-serif);
    font-style: italic;
    font-weight: 400;
    font-size: var(--fs-xl); /* one sheet-title size everywhere */
    line-height: 1.1;
  }
  .when {
    margin: 0 0 1.4rem;
    font-family: var(--font-display);
    font-size: var(--fs-lg);
  }
</style>
