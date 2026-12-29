<script lang="ts">
  // Admin → Agenda: which HA calendars are shown and whose they are (member colour / column, or the shared "Family").
  // Events and countdowns are added and edited on the Agenda page itself (edit mode), not here;
  // the To-do lists are found automatically (the notes list is chosen on the Notes page).
  import { untrack } from 'svelte';
  import { api } from '../lib/api';
  import { loadAgenda, type CalendarLink } from '../lib/agenda.svelte';
  import { fam } from '../lib/family.svelte';
  import { t } from '../lib/i18n.svelte';
  import Select from './Select.svelte';

  type Avail = { entity_id: string; name: string };

  let avail = $state<Avail[]>([]);
  let links = $state<CalendarLink[]>([]);
  let error = $state('');
  const members = $derived(fam.board?.members ?? []);

  async function reload(): Promise<void> {
    try {
      const c = await api<{ available: Avail[]; links: CalendarLink[] }>('/admin/calendars');
      avail = c.available;
      links = c.links;
      error = '';
    } catch {
      error = t('familyAdmin.loadError');
    }
  }
  $effect(() => {
    untrack(() => void reload());
  });

  async function saveLinks(next: CalendarLink[]): Promise<void> {
    error = '';
    try {
      links = (await api<{ links: CalendarLink[] }>('/admin/calendars', { method: 'PUT', body: { links: next } })).links;
      await loadAgenda();
    } catch {
      error = t('familyAdmin.saveError');
    }
  }
  const linkOf = (id: string): CalendarLink | undefined => links.find((l) => l.entity_id === id);
  // One dropdown per calendar: not shown, the family's shared calendar, or one member's.
  function choose(id: string, v: string): void {
    const rest = links.filter((l) => l.entity_id !== id);
    if (v === 'off') void saveLinks(rest);
    else {
      const member_id = v === 'family' ? null : Number(v);
      void saveLinks(linkOf(id) ? links.map((l) => (l.entity_id === id ? { ...l, member_id } : l)) : [...rest, { entity_id: id, member_id }]);
    }
  }
  const valueOf = (id: string): string => {
    const l = linkOf(id);
    return !l ? 'off' : l.member_id === null ? 'family' : String(l.member_id);
  };
  const options = $derived([
    { value: 'off', label: t('agendaAdmin.notShown') },
    { value: 'family', label: `🏠 ${t('agenda.family')}` },
    ...members.map((m) => ({ value: String(m.id), label: `${m.avatar} ${m.name}` })),
  ]);
</script>

<h3 class="fh-label">{t('agendaAdmin.calendars')}</h3>
<p class="fh-note help">{t('agendaAdmin.calendarsHint')}</p>
<ul class="rows">
  {#each avail as c (c.entity_id)}
    <li class:off={!linkOf(c.entity_id)}>
      <span class="name">{c.name}</span>
      <Select label={c.name} value={valueOf(c.entity_id)} {options} onchange={(v) => choose(c.entity_id, v)} />
    </li>
  {:else}
    <li class="fh-note">{t('agendaAdmin.noCalendars')}</li>
  {/each}
</ul>
{#if error}<p class="fh-err" role="alert">{error}</p>{/if}

<style>
  .rows {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .rows li {
    min-height: var(--tap-lg);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1.2rem;
    border-bottom: 0.1rem solid var(--rule);
  }
  .name {
    min-width: 0;
    font-size: var(--fs-sm);
    font-weight: 600;
  }
  .off .name {
    color: var(--ink-soft);
    font-weight: 400;
  }
</style>
