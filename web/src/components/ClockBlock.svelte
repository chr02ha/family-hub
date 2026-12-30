<script lang="ts">
  import { app } from '../lib/store.svelte';
  import { clockParts, dateLabel, t, weekdayLabel } from '../lib/i18n.svelte';
  import { kitchen, left } from '../lib/timer.svelte';
  import { zoneCity, zoneTime } from '../lib/zones';
  import ClockSheet from './ClockSheet.svelte';
  const parts = $derived(clockParts(app.now));
  // A tap opens the second time zone and the kitchen timer; both also show small under the clock.
  let open = $state(false);
  const zone2 = $derived(app.settings.clock_zone2);
</script>

<!-- The wrapper is the size container, so the digits scale with their grid block (cq units). -->
<div class="cq">
{#if open}<ClockSheet onclose={() => (open = false)} />{/if}
{#if (zone2 || kitchen.endsAt) && !app.arranging}
  <div class="extra" aria-hidden="true">
    {#if kitchen.endsAt}<span class="chip timer">⏲ {left()}</span>{/if}
    {#if zone2}<span class="chip">{zoneCity(zone2)} {zoneTime(app.now, zone2)}</span>{/if}
  </div>
{/if}
<button type="button" class="tap" onclick={() => (open = true)} aria-label={t('clock.open')} disabled={app.arranging}></button>
<section class="clock" aria-live="off">
  <div class="time">
    <span class="digits">{parts.time}</span>
    {#if parts.period}<span class="period">{parts.period}</span>{/if}
  </div>
  <div class="day">
    <div class="weekday">{weekdayLabel(app.now)}</div>
    <div class="date">{dateLabel(app.now)}</div>
  </div>
</section>
</div>

<style>
  /* Text sizes follow the block (container units) but never go under the wall's 16 px floor. */
  .cq {
    position: relative;
    height: 100%;
    container-type: size;
  }
  /* The whole clock is one button (a transparent layer over it, so the digits keep their layout). */
  .tap {
    position: absolute;
    inset: 0;
    z-index: 1;
    border: 0;
    padding: 0;
    background: transparent;
    border-radius: var(--r-sm);
  }
  .extra {
    position: absolute;
    right: 0;
    bottom: 0;
    z-index: 2;
    display: flex;
    gap: 0.5rem;
    pointer-events: none;
  }
  .extra .chip {
    padding: 0.2rem 0.7rem;
    border-radius: var(--r-sm);
    background: var(--paper);
    box-shadow: var(--shadow-sm);
    font-size: var(--fs-sm);
    font-weight: 700;
    white-space: nowrap;
  }
  .extra .timer {
    background: var(--lit);
    color: var(--on-lit);
  }
  @media (max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px) {
    .cq {
      height: auto;
      container-type: inline-size;
    }
  }
  /* The clock fills its grid block in any shape (a smaller block must not just shrink everything and leave empty
     space). Tall or square block: time over the date. Wide and low block (from 1 row): the date
     sits next to the time. Sizes follow both the block's width and height (cq units). */
  .clock {
    height: 100%;
  }
  .time {
    display: flex;
    align-items: baseline;
    gap: 0.6rem;
    line-height: 0.82;
  }
  .digits {
    font-family: var(--font-display);
    font-weight: 700;
    font-size: min(42cqw, 68cqh); /* "08:05" is about 2.2em wide: 42cqw keeps it inside the block */
    letter-spacing: -0.02em;
  }
  .period {
    font-family: var(--font-display);
    font-weight: 700;
    font-size: max(var(--fs-xs), min(2.6rem, 9cqw, 16cqh));
  }
  .weekday {
    margin-top: min(1rem, 4cqh);
    font-weight: 600;
    font-size: max(var(--fs-xs), min(1.35rem, 5cqw, 9cqh));
    letter-spacing: 0.32em;
    text-transform: uppercase;
  }
  .date {
    font-family: var(--font-serif);
    font-style: italic;
    font-size: max(var(--fs-xs), min(3.4rem, 13cqw, 19cqh));
    line-height: 1.1;
    white-space: nowrap;
  }
  @container (min-aspect-ratio: 2.4 / 1) {
    .clock {
      display: flex;
      align-items: center;
      gap: min(1.6rem, 4cqw);
    }
    .digits {
      font-size: min(24cqw, 92cqh);
    }
    .period {
      font-size: max(var(--fs-xs), min(2.6rem, 6cqw, 30cqh));
    }
    .day {
      min-width: 0;
    }
    .weekday {
      margin-top: 0;
      font-size: max(var(--fs-xs), min(1.35rem, 3.2cqw, 22cqh));
    }
    .date {
      font-size: max(var(--fs-xs), min(3.4rem, 7cqw, 40cqh));
    }
  }
  /* A single row: no room for the weekday line, the date alone keeps the day. */
  @container (max-height: 4.5rem) {
    .weekday {
      display: none;
    }
    .date {
      font-size: max(var(--fs-xs), min(3.4rem, 7cqw, 70cqh));
    }
  }
  /* Phones: no grid height to fill, so the time would take a quarter of the screen. One compact row:
     time with the date beside it, sizes from the width only. */
  @media (max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px) {
    .clock {
      display: flex;
      align-items: center;
      gap: 1.2rem;
    }
    .digits {
      font-size: 22cqw;
    }
    .weekday {
      margin-top: 0;
      font-size: var(--fs-sm);
    }
    .date {
      font-size: max(var(--fs-xs), min(3.2rem, 8cqw));
    }
  }
</style>
