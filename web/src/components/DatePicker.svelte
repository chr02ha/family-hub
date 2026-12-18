<script lang="ts">
  // Touch date picker (kiosk + Ingress): Today / Tomorrow chips and a month grid with big day buttons.
  // Replaces <input type="date">: its native picker ignores the family language (US format on the wall)
  // and is hard to hit on the touchscreen. Value is a YYYY-MM-DD key.
  import { untrack } from 'svelte';
  import { addDays, monthGrid, monthStart, todayKey } from '../lib/dates';
  import { longDate, monthLabel, t, weekdayShort } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';

  let { value = $bindable(), label }: { value: string; label: string } = $props();
  const today = untrack(() => todayKey(app.settings.time_zone));
  const tomorrow = addDays(today, 1);
  let open = $state(false);
  let shown = $state(untrack(() => monthStart(value || today)));
  const grid = $derived(monthGrid(shown));
  const weekdays = monthGrid('2024-01-01').slice(0, 7).map((k) => weekdayShort(new Date(`${k}T12:00:00Z`)));

  function pick(k: string): void {
    value = k;
    shown = monthStart(k);
    open = false;
  }
</script>

<div class="dp" role="group" aria-label={label}>
  <div class="fh-row">
    <button type="button" class="fh-btn" class:on={value === today} aria-pressed={value === today} onclick={() => pick(today)}>{t('agenda.today')}</button>
    <button type="button" class="fh-btn" class:on={value === tomorrow} aria-pressed={value === tomorrow} onclick={() => pick(tomorrow)}>{t('agenda.tomorrow')}</button>
    <button type="button" class="fh-btn day" class:on={!!value && value !== today && value !== tomorrow} aria-expanded={open} onclick={() => (open = !open)}>
      {value ? longDate(value) : t('picker.chooseDay')}
    </button>
  </div>
  {#if open}
    <div class="cal">
      <div class="head">
        <button type="button" class="fh-btn nav" aria-label={t('picker.prevMonth')} onclick={() => (shown = monthStart(shown, -1))}>‹</button>
        <span class="month">{monthLabel(shown)}</span>
        <button type="button" class="fh-btn nav" aria-label={t('picker.nextMonth')} onclick={() => (shown = monthStart(shown, 1))}>›</button>
      </div>
      <div class="grid">
        {#each weekdays as w}<span class="wd" aria-hidden="true">{w}</span>{/each}
        {#each grid as k (k)}
          <button
            type="button"
            class="d"
            class:other={k.slice(0, 7) !== shown.slice(0, 7)}
            class:today={k === today}
            class:on={k === value}
            aria-pressed={k === value}
            aria-label={longDate(k)}
            onclick={() => pick(k)}
          >{Number(k.slice(8))}</button>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .day {
    flex: 1 1 14rem;
    text-align: left;
  }
  .cal {
    margin-top: 0.8rem;
    max-width: 34rem;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin-bottom: 0.6rem;
  }
  .month {
    flex: 1;
    text-align: center;
    font-weight: 700;
    font-size: var(--fs-sm);
  }
  .nav {
    font-size: var(--fs-lg);
    line-height: 1;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(7, minmax(3.6rem, 1fr));
    gap: 0.3rem;
  }
  .wd {
    text-align: center;
    font-size: var(--fs-xs);
    color: var(--ink-soft);
    text-transform: lowercase;
  }
  .d {
    min-height: var(--tap);
    border: 0.12rem solid transparent;
    border-radius: var(--r-sm);
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-size: var(--fs-sm);
    font-weight: 600;
  }
  .d.other {
    color: var(--ink-soft);
    font-weight: 400;
  }
  .d.today {
    border-color: var(--rule);
  }
  .d.on {
    background: var(--ink);
    color: var(--paper);
  }
</style>
