<script lang="ts">
  // Advent calendar: the month as a calendar (Monday first), one door per configured day.
  // A door opens only with a tap, only from its own day on (the server refuses earlier ones and sends no content for
  // them); missed days can be opened later. One calendar per child (chips on top) or one shared calendar. Edit mode:
  // tapping a door edits its text and icon. `part`: `calendar` (the doors) or `today` (a small card for other pages).
  // COMPLIANCE: door texts are family-typed free text, shown on the family's own screens only.
  import { adv, isOpen, openDoor, todayDoor } from '../lib/advent.svelte';
  import { fam } from '../lib/family.svelte';
  import { longDate, monthLabel, t, tn, weekdayShort } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  import AdventDoorSheet from './AdventDoorSheet.svelte';
  import EmptyState from './EmptyState.svelte';
  import SheetFrame from './SheetFrame.svelte';

  let { part = 'calendar' }: { part?: string } = $props();

  const d = $derived(adv.data);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const keyOf = (day: number): string => (d ? `${d.year}-${pad(d.month)}-${pad(day)}` : '');
  const daysTo = (day: number): number => (d ? Math.round((Date.parse(`${keyOf(day)}T00:00:00Z`) - Date.parse(`${d.today}T00:00:00Z`)) / 86_400_000) : 0);
  const doorOf = (day: number) => d?.doors.find((x) => x.day === day) ?? null;
  const textOf = (day: number): string => doorOf(day)?.text ?? t('advent.defaultText', { n: day });

  // The month grid: blanks before the 1st (Monday first), every day of the month; doors only inside from..to.
  const grid = $derived.by(() => {
    if (!d) return { lead: 0, days: [] as number[], weeks: 0 };
    const first = new Date(Date.UTC(d.year, d.month - 1, 1)).getUTCDay();
    const lead = (first + 6) % 7;
    const n = new Date(Date.UTC(d.year, d.month, 0)).getUTCDate();
    return { lead, days: Array.from({ length: n }, (_, i) => i + 1), weeks: Math.ceil((lead + n) / 7) };
  });
  // Weekday names from a known Monday (2024-01-01), in the family language.
  const weekdays = $derived(Array.from({ length: 7 }, (_, i) => weekdayShort(new Date(Date.UTC(2024, 0, 1 + i)))));
  // One letter when the calendar is narrow.
  const narrow = $derived.by(() => {
    const f = new Intl.DateTimeFormat(app.settings.language === 'ro' ? 'ro-RO' : 'en-GB', { weekday: 'narrow', timeZone: 'UTC' });
    return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2024, 0, 1 + i))));
  });

  const members = $derived(fam.board?.members ?? []);
  const memberOf = (id: number) => members.find((m) => m.id === id);
  const calName = (id: number): string => memberOf(id)?.name ?? t('advent.shared');

  let note = $state('');
  let noteTimer: ReturnType<typeof setTimeout> | undefined;
  function say(text: string): void {
    note = text;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => (note = ''), 4000);
  }

  let viewing = $state<number | null>(null);
  let editing = $state<number | null>(null);

  async function tap(day: number): Promise<void> {
    const door = doorOf(day);
    if (!d || !door) return;
    if (app.editing) {
      editing = day;
      return;
    }
    if (!door.reached) {
      const k = daysTo(day);
      say(tn('advent.wait', k, { door: day }));
      return;
    }
    if (!isOpen(day)) await openDoor(day);
    else viewing = day;
  }

  // Door colour per calendar (Admin → Advent): the accent (solid), or a member colour as a tint with a strong edge
  // (readable in every palette). Nothing chosen: the member's own colour; the shared calendar: the accent.
  function colorOf(cal: number): string | null {
    const c = app.settings.advent.colors[String(cal)] ?? memberOf(cal)?.color ?? 'accent';
    return c === 'accent' ? null : `var(--m-${c})`;
  }
  const tint = $derived(colorOf(adv.cal));

  function ariaOf(day: number): string {
    if (app.editing) return t('advent.ariaEdit', { n: day });
    const door = doorOf(day);
    if (!door?.reached) return t('advent.ariaLocked', { n: day });
    return isOpen(day) ? t('advent.ariaOpen', { n: day, text: textOf(day) }) : t('advent.ariaReady', { n: day });
  }

  // The "today" card: today's door in every calendar, or how long until the first one.
  const today = $derived(todayDoor());
  const lastOpenDay = $derived(d ? Math.min(d.up_to, d.to) : 0);
  function openToday(cal: number): void {
    if (!d) return;
    adv.cal = cal;
    const day = Number(d.today.slice(8, 10));
    if (isOpen(day, cal)) viewing = day;
    else void openDoor(day).then((ok) => ok && (viewing = day));
  }
</script>

{#if !d}
  <EmptyState text={t('advent.loading')} icon="mdi:gift-outline" />
{:else if part === 'today'}
  <div class="tcard">
    <span class="gift" aria-hidden="true">🎁</span>
    {#if today !== null}
      <p class="what">{t('advent.todayDoor', { n: today })}</p>
      <div class="who" role="group" aria-label={t('advent.calendars')}>
        {#each d.calendars as c (c)}
          {@const done = isOpen(today, c)}
          <button type="button" class="go" class:done class:tint={colorOf(c) !== null} style:--dc={colorOf(c)} onclick={() => openToday(c)}
            aria-label={done ? t('advent.ariaOpen', { n: today, text: textOf(today) }) + ` (${calName(c)})` : t('advent.openFor', { n: today, name: calName(c) })}>
            {#if memberOf(c)}<span class="av" style:--mc={`var(--m-${memberOf(c)?.color})`}>{memberOf(c)?.avatar}</span>{/if}
            <span>{done ? '✓' : t('advent.open')}</span>
          </button>
        {/each}
      </div>
    {:else if d.up_to < d.from}
      <p class="what">{tn('advent.firstIn', daysTo(d.from))}</p>
    {:else if lastOpenDay >= d.to && d.today > keyOf(d.to)}
      <p class="what">{t('advent.over')}</p>
    {:else}
      <p class="what">{t('advent.allOpen')}</p>
    {/if}
  </div>
{:else}
  <div class="board" class:tint={tint !== null} style:--dc={tint}>
    <header class="top">
      <h3 class="month">{monthLabel(`${d.year}-${pad(d.month)}-01`)}</h3>
      <p class="note" role="status">{note}</p>
      {#if d.calendars.length > 1}
        <div class="cals" role="group" aria-label={t('advent.calendars')}>
          {#each d.calendars as c (c)}
            <button type="button" class="cal" class:on={adv.cal === c} aria-pressed={adv.cal === c} onclick={() => (adv.cal = c)}>
              {#if memberOf(c)}<span class="av" style:--mc={`var(--m-${memberOf(c)?.color})`} aria-hidden="true">{memberOf(c)?.avatar}</span>{/if}
              <span>{calName(c)}</span>
            </button>
          {/each}
        </div>
      {/if}
    </header>
    <div class="cq">
      <div class="days" aria-hidden="true">
        {#each weekdays as w, i (i)}<span><span class="wl">{w}</span><span class="wn">{narrow[i]}</span></span>{/each}
      </div>
      <div class="grid" style:--weeks={grid.weeks}>
        {#each { length: grid.lead } as _, i (i)}<span class="blank"></span>{/each}
        {#each grid.days as day (day)}
          {@const door = day >= d.from && day <= d.to ? doorOf(day) : null}
          {#if !door}
            <span class="plain" aria-hidden="true">{day}</span>
          {:else}
            {@const open = isOpen(day)}
            {@const ready = door.reached && !open}
            <button type="button" class="door" class:open={open && !app.editing} class:ready={ready && !app.editing} class:locked={!door.reached && !app.editing}
              class:edit={app.editing} class:today={keyOf(day) === d.today} onclick={() => tap(day)} aria-label={ariaOf(day)}>
              {#if (open && !app.editing) || app.editing}
                <span class="num small">{day}</span>
                {#if door.icon}<span class="ic">{door.icon}</span>{/if}
                <span class="txt">{textOf(day)}</span>
                {#if !door.icon && !app.editing}<span class="chk" aria-hidden="true">✓</span>{/if}
              {:else}
                <span class="num">{day}</span>
                {#if keyOf(day) === d.today}<span class="tag">{t('advent.today')}</span>{/if}
                {#if !door.reached}
                  <svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 17a2 2 0 1 0 0-4 2 2 0 0 0 0 4m6-9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2h1V6a5 5 0 0 1 10 0v2zm-6-5a3 3 0 0 0-3 3v2h6V6a3 3 0 0 0-3-3" /></svg>
                {/if}
              {/if}
              {#if adv.swing && adv.swing.day === day && adv.swing.cal === adv.cal && !app.editing}
                <span class="leaf" aria-hidden="true" onanimationend={() => (adv.swing = null)}><span class="num">{day}</span></span>
              {/if}
            </button>
          {/if}
        {/each}
      </div>
    </div>
  </div>
{/if}

{#if viewing !== null && d}
  <SheetFrame label={t('advent.door', { n: viewing })} onclose={() => (viewing = null)} editOnly={false}>
    <h2>{t('advent.door', { n: viewing })}</h2>
    <p class="fh-note">{longDate(keyOf(viewing))}</p>
    <div class="reveal">
      {#if doorOf(viewing)?.icon}<span class="big">{doorOf(viewing)?.icon}</span>{/if}
      <p>{textOf(viewing)}</p>
    </div>
  </SheetFrame>
{/if}

{#if editing !== null && d}<AdventDoorSheet day={editing} onclose={() => (editing = null)} />{/if}

<style>
  /* Resizable like every widget: sizes follow the block (container units); small blocks show
     one-letter weekdays and icons / checks instead of texts, and scroll rather than squeeze a door under 2.8rem.
     Sheets are portaled, so the containers here cannot trap them. */
  .board {
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--sp-1);
    container-type: inline-size;
  }
  .top {
    flex: none;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }
  .month {
    margin: 0;
    font: italic 400 clamp(var(--fs-md), 4cqw, var(--fs-lg)) / 1.2 var(--font-serif);
    color: var(--ink);
    text-transform: capitalize;
  }
  .cals {
    display: flex;
    gap: var(--sp-1);
    flex-wrap: wrap;
  }
  .cal {
    min-height: var(--tap);
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    padding: 0 var(--sp-3) 0 var(--sp-1);
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-lg);
    background: var(--paper);
    color: var(--ink);
    font-size: var(--fs-sm);
    font-weight: 600;
  }
  .cal.on {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--paper);
  }
  .av {
    width: 3.2rem;
    height: 3.2rem;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: color-mix(in srgb, var(--mc) 25%, var(--paper));
    font-size: var(--fs-md);
  }
  .note {
    flex: 1 1 10rem;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: var(--fs-sm);
    color: var(--ink-soft);
  }
  .cq {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    overflow: auto;
    container-type: size;
  }
  .days,
  .grid {
    display: grid;
    grid-template-columns: repeat(7, minmax(var(--tap-sm), 1fr));
    gap: 0.6rem;
  }
  .days span {
    text-align: center;
    font-size: var(--fs-xs);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--ink-soft);
  }
  .grid {
    flex: 1;
    min-height: 0;
    grid-template-rows: repeat(var(--weeks), minmax(var(--tap-sm), 1fr));
    gap: clamp(0.2rem, 1cqmin, 0.6rem);
  }
  .plain {
    display: grid;
    place-items: center;
    border-radius: var(--r-sm);
    color: color-mix(in srgb, var(--ink) 30%, transparent);
    font: 600 var(--fs-md) / 1 var(--font-display);
  }
  .door {
    position: relative;
    min-width: 0;
    min-height: var(--tap-sm);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.2rem;
    padding: 0.2rem;
    overflow: hidden;
    border: 0.12rem solid var(--rule);
    border-radius: clamp(0.4rem, 1.4cqmin, var(--r-sm));
    background: var(--paper);
    color: var(--ink);
    box-shadow: var(--shadow-sm);
    perspective: 60rem;
  }
  .num {
    font: 600 clamp(1.2rem, min(6cqw, 8cqh), 5rem) / 1 var(--font-display);
  }
  .num.small {
    position: absolute;
    top: 0.3rem;
    left: 0.5rem;
    font-size: var(--fs-xs);
    color: var(--ink-soft);
  }
  .wn,
  .chk {
    display: none;
  }
  @container (max-width: 40rem) {
    .wl {
      display: none;
    }
    .wn {
      display: inline;
    }
  }
  /* Small doors: no texts (the big view still shows them), no "today" label (the pulse / edge marks today). */
  @container (max-width: 52rem) {
    .txt,
    .tag {
      display: none;
    }
    .num.small {
      position: static;
      font-size: clamp(1rem, min(3.4cqw, 5cqh), 2rem);
      color: inherit;
    }
    .chk {
      display: inline;
      font-size: clamp(1.2rem, min(4cqw, 6cqh), 2.4rem);
      line-height: 1;
    }
    .door.edit .chk {
      display: none;
    }
  }
  @container (max-height: 30rem) {
    .txt,
    .tag {
      display: none;
    }
    .num.small {
      position: static;
      font-size: clamp(1rem, min(3.4cqw, 5cqh), 2rem);
      color: inherit;
    }
    .chk {
      display: inline;
      font-size: clamp(1.2rem, min(4cqw, 6cqh), 2.4rem);
      line-height: 1;
    }
    .door.edit .chk {
      display: none;
    }
  }
  .tag {
    font-size: var(--fs-xs);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }
  .lock {
    flex: none;
    width: clamp(0.9rem, 2.4cqmin, 1.6rem);
    height: clamp(0.9rem, 2.4cqmin, 1.6rem);
    color: var(--ink-soft);
  }
  /* Locked: quiet; ready: the accent (and a pulse, which reduced motion turns off); open: the content. Never colour
     alone: a lock icon on locked doors, the number vs. the text on open ones. */
  .door.locked {
    background: color-mix(in srgb, var(--paper) 70%, var(--wall));
    color: var(--ink-soft);
    box-shadow: none;
  }
  .door.ready {
    background: var(--lit);
    border-color: var(--lit);
    color: var(--on-lit);
  }
  .door.ready.today {
    animation: pulse 2.4s ease-in-out infinite;
  }
  /* A member colour: a light tint with a strong edge, ink text (contrast in every palette). */
  .tint .door.ready {
    background: color-mix(in srgb, var(--dc) 22%, var(--paper));
    border: 0.3rem solid var(--dc);
    color: var(--ink);
  }
  .tint .door.open {
    background: color-mix(in srgb, var(--dc) 8%, var(--paper));
  }
  .tint .leaf {
    background: color-mix(in srgb, var(--dc) 22%, var(--paper));
    color: var(--ink);
  }
  .go.tint:not(.done) {
    background: color-mix(in srgb, var(--dc) 22%, var(--paper));
    box-shadow: inset 0 0 0 0.2rem var(--dc);
    color: var(--ink);
  }
  .door.today:not(.ready) {
    border-color: var(--ink);
  }
  .door.open,
  .door.edit {
    justify-content: center;
  }
  .ic {
    font-size: clamp(1.6rem, 5cqmin, 3.2rem);
    line-height: 1;
  }
  .txt {
    max-width: 100%;
    font-size: clamp(var(--fs-xs), 2.6cqmin, var(--fs-md));
    line-height: 1.2;
    text-align: center;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .door.edit .txt {
    color: var(--ink-soft);
  }
  /* Keep the compact labels hidden after the base .txt rule above in the cascade. */
  @container (max-width: 52rem) {
    .door .txt,
    .door .tag {
      display: none;
    }
  }
  @container (max-height: 30rem) {
    .door .txt,
    .door .tag {
      display: none;
    }
  }
  /* The door leaf swings open once, from its left edge (reduced motion: it fades). */
  .leaf {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: var(--lit);
    color: var(--on-lit);
    transform-origin: left center;
    animation: swing 0.9s ease-in forwards;
  }
  @keyframes swing {
    to {
      transform: rotateY(-105deg);
      opacity: 0.2;
    }
  }
  @keyframes pulse {
    50% {
      box-shadow: 0 0 0 0.5rem color-mix(in srgb, var(--lit) 35%, transparent);
    }
  }
  @media (max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px) {
    .days,
    .grid {
      grid-template-columns: repeat(7, minmax(var(--tap), 1fr));
    }
    .grid {
      grid-template-rows: repeat(var(--weeks), minmax(var(--tap), 1fr));
    }
    .door {
      min-height: var(--tap);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .leaf {
      animation: fade 0.4s linear forwards;
    }
    .door.ready.today {
      animation: none;
    }
  }
  @keyframes fade {
    to {
      opacity: 0;
    }
  }
  .reveal {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-2);
    padding: var(--sp-3) 0;
    text-align: center;
  }
  .reveal .big {
    font-size: 6rem;
    line-height: 1;
  }
  .reveal p {
    margin: 0;
    font: italic 400 var(--fs-xl) / 1.3 var(--font-serif);
    color: var(--ink);
  }
  .tcard {
    height: 100%;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--sp-2);
    padding: var(--sp-2) var(--sp-3);
    border-radius: var(--r-md);
    background: var(--paper);
    box-shadow: var(--shadow-sm);
  }
  .gift {
    font-size: 3.2rem;
    line-height: 1;
  }
  .what {
    margin: 0;
    flex: 1;
    min-width: 12rem;
    font: italic 400 var(--fs-lg) / 1.2 var(--font-serif);
    color: var(--ink);
  }
  .who {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-1);
  }
  .go {
    min-height: var(--tap);
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    padding: 0 var(--sp-3) 0 var(--sp-1);
    border: 0;
    border-radius: var(--r-lg);
    background: var(--lit);
    color: var(--on-lit);
    font-weight: 700;
    font-size: var(--fs-sm);
  }
  .go:not(:has(.av)) {
    padding: 0 var(--sp-3);
  }
  .go.done {
    background: var(--paper);
    color: var(--ink);
    box-shadow: inset 0 0 0 0.12rem var(--rule);
  }

  /* Phones stack blocks at their content height, so the calendar cannot use a size-contained flex area. */
  @media (max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px) {
    .board {
      height: auto;
    }
    .cq {
      flex: none;
      min-height: auto;
      container-type: inline-size;
    }
    .grid {
      flex: none;
      min-height: auto;
      grid-template-rows: repeat(var(--weeks), minmax(var(--tap-sm), auto));
    }
  }
</style>
