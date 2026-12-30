<script lang="ts">
  import { agendaTabLabel } from '../lib/agenda-tab';
  import EmptyState from './EmptyState.svelte';
  // "Next up" hero + per-member columns (+ shared family column), and countdowns (notes live on the Notes page).
  import { ag, dayKey, type AgendaCountdown, type AgendaEvent, type Countdown } from '../lib/agenda.svelte';
  import CountdownValue from './CountdownValue.svelte';
  import { api } from '../lib/api';
  import { fam, loadFamily } from '../lib/family.svelte';
  import { loadAgenda } from '../lib/agenda.svelte';
  import { ordered, sortable } from '../lib/sortable';
  import { formatTime, relativeDay, shortDate, t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  import { titleOf } from '../lib/titles.svelte';

  // onevent(null) / oncountdown(null) = create (App asks for the PIN on the wall first).
  // Free grid: `next` = the hero card, `countdowns` = the countdown list, `columns` = one column per member.
  let {
    onevent,
    oncountdown,
    part = 'columns',
  }: { onevent: (e: AgendaEvent | null) => void; oncountdown: (c: Countdown | null) => void; part?: string } = $props();

  const a = $derived(ag.agenda);
  const tz = $derived(app.settings.time_zone);
  // Member columns follow the family order (members-order, every member id); the shared column stays last.
  let order = $state<number[] | null>(null);
  const members = $derived(ordered(fam.board?.members ?? [], order));
  async function saveOrder(ids: number[]): Promise<void> {
    try {
      await api('/admin/members-order', { method: 'PUT', body: { ids } });
      await Promise.all([loadFamily(), loadAgenda()]);
    } catch {
      /* reload shows the last saved order */
    } finally {
      order = null;
    }
  }
  // Every member gets a column (like the family board), plus the shared one.
  const cols = $derived([
    ...members.map((m) => ({ id: m.id as number | null, name: m.name, avatar: m.avatar, color: m.color })),
    { id: null, name: t('agenda.family'), avatar: '🏠', color: 'c8' },
  ]);

  function byDay(memberId: number | null): Array<{ key: string; events: AgendaEvent[] }> {
    if (!a) return [];
    const out = new Map<string, AgendaEvent[]>();
    for (const e of a.events) {
      if (e.member_id !== memberId) continue;
      const k = dayKey(e, tz) < a.day ? a.day : dayKey(e, tz); // started earlier, still running
      (out.get(k) ?? out.set(k, []).get(k)!).push(e);
    }
    return [...out].slice(0, 6).map(([key, events]) => ({ key, events }));
  }

  function when(e: AgendaEvent): string {
    if (e.all_day) {
      const last = new Date(Date.parse(`${e.end}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
      return last > e.start ? t('agenda.untilDay', { day: shortDate(last) }) : t('agenda.allDay');
    }
    return `${formatTime(e.start)}–${formatTime(e.end)}`;
  }

  function nextLine(e: AgendaEvent): string {
    if (!a) return '';
    const k = dayKey(e, tz);
    if (e.all_day) return relativeDay(k < a.day ? a.day : k, a.day);
    if (Date.parse(e.start) <= app.now.getTime()) return t('agenda.nowUntil', { time: formatTime(e.end) });
    return `${relativeDay(k, a.day)}, ${formatTime(e.start)}`;
  }
  const memberOf = (id: number | null) => members.find((m) => m.id === id);

  // "in 25 min" on the hero when the next event starts within 2 hours.
  function soon(e: AgendaEvent): string {
    if (e.all_day) return '';
    const min = Math.round((Date.parse(e.start) - app.now.getTime()) / 60_000);
    if (min <= 0 || min > 120) return '';
    return min < 60 ? t('agenda.inMin', { n: min }) : t('agenda.inHourMin', { h: Math.floor(min / 60), m: min % 60 });
  }

  // Timed events of one member that overlap another of theirs get a mark (icon + words, not colour alone).
  const clashes = $derived.by(() => {
    const out = new Set<AgendaEvent>();
    const timed = (a?.events ?? []).filter((e) => !e.all_day);
    for (let i = 0; i < timed.length; i++) {
      for (let j = i + 1; j < timed.length; j++) {
        const x = timed[i]!;
        const y = timed[j]!;
        if (x.member_id !== y.member_id) continue;
        if (Date.parse(x.start) < Date.parse(y.end) && Date.parse(y.start) < Date.parse(x.end)) {
          out.add(x);
          out.add(y);
        }
      }
    }
    return out;
  });

  // Week view = one column per day (today + 6), every member's events with their avatar; all-day events
  // that span several days show on each of them. Chosen in edit mode (setting agenda_view, shared by every screen).
  const week = $derived(app.settings.agenda_view === 'week');
  const addDay = (key: string, n: number): string => new Date(Date.parse(`${key}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const days = $derived.by(() => {
    if (!a) return [];
    return Array.from({ length: 7 }, (_, i) => {
      const key = addDay(a.day, i);
      const events = a.events.filter((e) => {
        if (e.all_day) {
          const last = addDay(e.end, -1);
          return e.start <= key && key <= last;
        }
        const k = dayKey(e, tz);
        return k === key || (i === 0 && k < key);
      });
      return { key, events };
    });
  });
  const weekday = (key: string): string => new Intl.DateTimeFormat(app.settings.language, { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${key}T12:00:00Z`));
  async function setView(v: 'members' | 'week'): Promise<void> {
    try {
      app.settings = await api('/settings', { method: 'PUT', body: { agenda_view: v } });
    } catch {
      /* the next settings push restores the stored choice */
    }
  }
  // "Then": the next few events after the one in the hero (timed ones not yet over, in start order), so the big
  // card is not half empty. Rows that do not fit the block are hidden by the container query below.
  const then = $derived.by(() => {
    if (!a) return [];
    const nowMs = app.now.getTime();
    const cur = a.next?.kind === 'event' ? a.next.event : null;
    return a.events
      .filter((e) => e !== cur && !(cur && e.uid === cur.uid && e.start === cur.start && e.calendar === cur.calendar))
      .filter((e) => (e.all_day ? dayKey(e, tz) >= a.day : Date.parse(e.end) > nowMs))
      .sort((x, y) => (dayKey(x, tz) === dayKey(y, tz) ? Number(!x.all_day) - Number(!y.all_day) || Date.parse(x.start) - Date.parse(y.start) : dayKey(x, tz).localeCompare(dayKey(y, tz))))
      .slice(0, 3);
  });
  // An event countdown is the event itself: tapping it opens the event (for everyone, like in a column).
  // A stored countdown opens for editing only in edit mode.
  const tappable = (c: AgendaCountdown): boolean => c.event !== null || app.editing;
  function openCountdown(c: AgendaCountdown): void {
    if (c.event) onevent(c.event);
    else if (app.editing) oncountdown(c as Countdown);
  }
</script>

<!-- Edit mode only: icon buttons to add an event / a countdown (labels for screen readers and as tooltips). -->
{#snippet adds()}
  <button type="button" class="iconbtn" onclick={() => onevent(null)} aria-label={t('agendaAdmin.addEvent')} title={t('agendaAdmin.addEvent')}>
    <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
      <path d="M3.5 9.5h17M8 3v4M16 3v4M12 12.5v5M9.5 15h5" />
    </svg>
  </button>
  <button type="button" class="iconbtn" onclick={() => oncountdown(null)} aria-label={t('agendaAdmin.addCountdown')} title={t('agendaAdmin.addCountdown')}>
    <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="11" cy="13" r="7.5" />
      <path d="M11 9v4l2.5 2M9 2.5h4M18 4.5v5M15.5 7h5" />
    </svg>
  </button>
{/snippet}

{#if part === 'next' && a}
  <section class="hero" aria-label={t('agenda.nextUp')}>
    <!-- A shown block title already says it: no second "Next up" label inside. -->
    {#if !titleOf('agenda.next').show}<p class="kicker">{t('agenda.nextUp')}</p>{/if}
    {#if a.next?.kind === 'event'}
      {@const m = memberOf(a.next.event.member_id)}
      <button type="button" class="nextbtn" onclick={() => a.next?.kind === 'event' && onevent(a.next.event)}>
        <span class="title">{a.next.event.summary}</span>
        <span class="when">{nextLine(a.next.event)}{#if m}&nbsp;· {m.avatar} {m.name}{/if}</span>
        {#if soon(a.next.event)}<span class="soon">{soon(a.next.event)}</span>{/if}
      </button>
    {:else if a.next?.kind === 'countdown'}
      <p class="title">{a.next.countdown.icon} {a.next.countdown.title}</p>
      <p class="when">
        {#if a.next.countdown.unit === 'days'}
          {a.next.countdown.days === 0 ? t('agenda.today') : a.next.countdown.days === 1 ? t('agenda.tomorrow') : t('agenda.inDays', { n: a.next.countdown.days })}
        {:else}
          <CountdownValue c={a.next.countdown} />
        {/if}
      </p>
    {:else}
      <p class="title quiet">{t('agenda.nothingNext')}</p>
    {/if}
    {#if then.length}
      <div class="then">
        <p class="kicker">{t('agenda.then')}</p>
        <ul>
          {#each then as e (`${e.calendar}:${e.uid}:${e.start}`)}
            {@const m = memberOf(e.member_id)}
            <li><button type="button" class="thenbtn" onclick={() => onevent(e)}>
              <span class="tw">{nextLine(e)}</span>
              <span class="ts">{e.summary}</span>
              {#if m}<span class="tm" aria-label={m.name}>{m.avatar}</span>{/if}
            </button></li>
          {/each}
        </ul>
      </div>
    {/if}
    {#if !a.calendars_ok}<p class="warn">{t('agenda.calendarError')}</p>{/if}
  </section>
{:else if part === 'countdowns' && a}
  <aside class="side">
    {#if app.editing}<div class="adds">{@render adds()}</div>{/if}
    {#if !a.countdowns.length && !app.editing}<EmptyState text={t('agenda.noCountdowns')} icon="mdi:timer-outline" action onadd={() => oncountdown(null)} />{/if}
    {#each a.countdowns as c (c.id ?? `e:${c.event?.calendar}:${c.event?.uid}:${c.event?.start}`)}
      <svelte:element this={tappable(c) ? 'button' : 'div'} type={tappable(c) ? 'button' : undefined} class="count" class:tap={app.editing}
        onclick={tappable(c) ? () => openCountdown(c) : undefined} role={tappable(c) ? undefined : 'group'}>
        <span class="cicon" aria-hidden="true">{c.icon}</span>
        <span class="ctitle">{c.title}</span>
        <CountdownValue {c} />
      </svelte:element>
    {/each}
  </aside>
{:else if part === 'columns' && ag.loaded && a && a.events.length === 0 && a.countdowns.length === 0}
  <section class="empty">
    <h1>{t('agenda.emptyTitle')}</h1>
    <p>{t('agenda.emptyBody', { tab: agendaTabLabel() })}</p>
    {#if app.editing}<div class="adds center">{@render adds()}</div>{/if}
  </section>
{:else if part === 'columns' && a}
  <div class="agwrap" class:editing={app.editing}>
  {#if app.editing}
    <div class="viewbar fh-seg" role="group" aria-label={t('agenda.view')}>
      <button type="button" class:on={!week} aria-pressed={!week} onclick={() => setView('members')}>{t('agenda.viewMembers')}</button>
      <button type="button" class:on={week} aria-pressed={week} onclick={() => setView('week')}>{t('agenda.viewWeek')}</button>
    </div>
  {/if}
  {#if week}
  <div class="cols week" style:--n="7">
    {#each days as d, i (d.key)}
      <section class="col" class:today={d.key === a.day}>
        <h2 class="dayname">{d.key === a.day || i === 1 ? relativeDay(d.key, a.day) : weekday(d.key)}<small>{shortDate(d.key)}</small></h2>
        <div class="list">
          {#each d.events as e (`${e.calendar}:${e.uid}:${e.start}`)}
            {@const m = memberOf(e.member_id)}
            <button type="button" class="ev" style:--mc="var(--m-{m?.color ?? 'c8'})" onclick={() => onevent(e)}>
              <span class="etime">{e.all_day ? t('agenda.allDay') : formatTime(e.start)}</span>
              <span class="esum">{m ? `${m.avatar} ` : ''}{e.summary}</span>
            </button>
          {:else}
            <EmptyState text={t('agenda.free')} icon="mdi:calendar-blank-outline" compact />
          {/each}
        </div>
      </section>
    {/each}
  </div>
  {:else}
  <div class="cols" style:--n={Math.max(cols.length, 1)}
    use:sortable={{ enabled: app.editing, ids: members.map((m) => m.id), onchange: (ids) => (order = ids), ondrop: saveOrder }}>
    {#each cols as c (c.id ?? 'family')}
      <section class="col" style:--mc="var(--m-{c.color})" data-sort-id={c.id ?? undefined}>
        <h2>
          {#if app.editing && c.id !== null}<button type="button" class="sort-handle" data-sort-handle aria-label={t('edit.drag', { name: c.name })}>⠿</button>{/if}
          <span class="av" aria-hidden="true">{c.avatar}</span>{c.name}
        </h2>
        <div class="list">
          {#each byDay(c.id) as d (d.key)}
            <h3 class:today={d.key === a.day}>{relativeDay(d.key, a.day)}</h3>
            {#each d.events as e (e.uid ?? e.summary + e.start)}
              <button type="button" class="ev" class:clash={clashes.has(e)} onclick={() => onevent(e)}
                aria-label={clashes.has(e) ? `${when(e)} ${t('agenda.clashShort')} ${e.summary}. ${t('agenda.clash')}` : undefined}>
                <span class="etime">{when(e)}{#if clashes.has(e)}<span class="clashmark" aria-hidden="true">⚠ {t('agenda.clashShort')}</span>{/if}</span>
                <span class="esum">{e.summary}</span>
              </button>
            {/each}
          {:else}
            <EmptyState text={t('agenda.free')} icon="mdi:calendar-blank-outline" compact />
          {/each}
        </div>
      </section>
    {/each}
  </div>
  {/if}
  </div>
{/if}

<style>
  .adds {
    display: flex;
    justify-content: flex-end;
    gap: 0.8rem;
  }
  .center {
    justify-content: center;
    margin-top: 1.6rem;
  }
  .iconbtn {
    display: grid;
    place-items: center;
    width: var(--tap-md);
    height: var(--tap-md);
    padding: 0;
    /* Theme tokens like the cards and page pills: icons follow the palette. */
    border: 0.12rem solid var(--rule);
    border-radius: 50%;
    background: var(--paper);
    color: var(--ink);
  }
  .iconbtn:active {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--paper);
  }
  .hero {
    container-type: size; /* the card's own box: the "then" list shows only what fits (the event sheet lives outside) */
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: 1.6rem 2rem;
    border-radius: var(--r-md);
    background: var(--hero);
    color: var(--on-hero);
    min-height: 13rem;
  }
  .kicker {
    margin: 0 0 0.6rem;
    font-size: var(--fs-xs);
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    opacity: 0.7;
  }
  .nextbtn {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.5rem;
    width: 100%;
    min-height: var(--tap);
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    text-align: left;
    font: inherit;
  }
  .title {
    margin: 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-size: var(--fs-2xl);
    line-height: 1.05;
    overflow-wrap: anywhere;
  }
  .title.quiet {
    opacity: 0.7;
  }
  .when {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--fs-lg);
    font-weight: 500;
  }
  .then {
    margin-top: auto;
    padding-top: 1rem;
    border-top: 0.1rem solid color-mix(in srgb, var(--on-hero) 25%, transparent);
  }
  .then .kicker {
    margin-bottom: 0.2rem;
  }
  .then ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .thenbtn {
    display: flex;
    align-items: center;
    gap: 1.2rem;
    width: 100%;
    min-height: var(--tap);
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
  }
  .tw {
    flex: none;
    min-width: 12rem;
    font-family: var(--font-display);
    font-size: var(--fs-md);
    opacity: 0.8;
  }
  .ts {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--fs-md);
    font-weight: 600;
  }
  .tm {
    font-size: var(--fs-md);
  }
  /* Only the rows that fit (content box: about 8rem for the big title, 6.5rem for the first row, 3.6rem each next). */
  @container (max-height: 21.5rem) {
    .then li:nth-child(n + 3) {
      display: none;
    }
  }
  @container (max-height: 18rem) {
    .then li:nth-child(n + 2) {
      display: none;
    }
  }
  @container (max-height: 14.4rem) {
    .then {
      display: none;
    }
  }
  @media (max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px) {
    .hero {
      container-type: normal; /* phones: grows with its content */
    }
  }
  .warn {
    margin: 0.8rem 0 0;
    color: var(--pending);
    font-weight: 600;
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    min-width: 0;
  }
  .count {
    display: grid;
    grid-template-columns: 2.6rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.6rem;
    min-height: var(--tap);
    padding: 0.3rem 1rem;
    border-radius: var(--r-md);
    background: var(--paper);
    border: 0.12rem solid var(--rule);
    color: var(--ink);
    font: inherit;
    text-align: left;
  }
  .count.tap {
    border-style: dashed;
    border-color: var(--danger);
  }
  .cicon {
    font-size: var(--fs-lg);
  }
  .ctitle {
    font-weight: 600;
    font-size: var(--fs-sm);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* Edit mode: the view switch takes a row of its own above the columns. */
  .agwrap.editing {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    gap: 0.8rem;
  }
  .viewbar {
    justify-self: end;
  }
  .soon {
    display: inline-block;
    margin-top: 0.6rem;
    padding: 0.3rem 1rem;
    border-radius: var(--r-sm);
    background: var(--lit);
    color: var(--on-lit);
    font-weight: 700;
    font-size: var(--fs-sm);
  }
  .agwrap {
    position: relative;
    height: 100%;
  }
  .ev.clash {
    outline: 0.15rem solid var(--danger);
    outline-offset: -0.15rem;
  }
  .clashmark {
    margin-left: 0.6rem;
    color: var(--danger);
    font-weight: 700;
  }
  .dayname {
    flex-direction: column;
    align-items: flex-start;
    gap: 0;
    border-bottom-color: var(--rule);
    color: var(--ink-soft);
    font-size: var(--fs-lg);
  }
  .week .col.today .dayname {
    border-bottom-color: var(--ink);
    color: var(--ink);
  }
  .dayname small {
    display: block;
    color: var(--ink-soft);
    font-size: var(--fs-xs);
    font-weight: 400;
    font-style: normal;
  }
  .cols {
    height: 100%;
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(var(--n), minmax(0, 1fr));
    gap: 1.2rem;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    min-height: 0;
    min-width: 0;
  }
  h2 {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin: 0;
    padding-bottom: 0.4rem;
    border-bottom: 0.35rem solid var(--mc);
    font-family: var(--font-serif);
    font-style: italic;
    font-weight: 400;
    font-size: var(--fs-lg);
  }
  .av {
    font-size: var(--fs-lg);
    font-style: normal;
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  h3 {
    margin: 0.6rem 0 0;
    font-size: var(--fs-xs);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--ink-soft);
  }
  h3.today {
    color: var(--ink);
  }
  .ev {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.15rem;
    min-height: var(--tap);
    padding: 0.5rem 1rem;
    border: 0;
    border-left: 0.4rem solid var(--mc);
    border-radius: var(--r-sm);
    background: var(--paper);
    color: var(--ink);
    text-align: left;
    font: inherit;
  }
  .etime {
    font-family: var(--font-display);
    font-size: var(--fs-sm);
    font-weight: 500;
    color: var(--ink-soft);
  }
  .esum {
    font-size: var(--fs-sm);
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .empty {
    max-width: 44rem;
    margin: 2rem auto 0;
    text-align: center;
  }
  .empty h1 {
    font-family: var(--font-serif);
    font-style: italic;
    font-weight: 400;
    font-size: var(--fs-2xl);
  }
  .empty p {
    font-size: var(--fs-md);
    color: var(--ink-soft);
  }
  /* Phones (< 768 px, Ingress): one column, the page scrolls (App.svelte). */
  @media (max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px) {
    .cols {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  .hero :global(:focus-visible) {
    --focus: var(--on-hero);
  }
</style>
