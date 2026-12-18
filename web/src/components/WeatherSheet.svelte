<script lang="ts">
  // Weather tap: the hours of the coming day and the next days, from the backend (never HA directly).
  import { api } from '../lib/api';
  import { formatTime, t, weekdayAt } from '../lib/i18n.svelte';
  import type { ForecastPoint } from '../lib/store.svelte';
  import { app } from '../lib/store.svelte';
  import SheetFrame from './SheetFrame.svelte';
  import WeatherIcon from './WeatherIcon.svelte';

  let { onclose }: { onclose: () => void } = $props();
  let week = $state<{ hourly: ForecastPoint[]; daily: ForecastPoint[] } | null>(null);
  let failed = $state(false);
  $effect(() => {
    api<{ hourly: ForecastPoint[]; daily: ForecastPoint[] }>('/weather/week').then((w) => (week = w)).catch(() => (failed = true));
  });
  const deg = (v: number | null | undefined): string => (v === null || v === undefined ? '–' : `${Math.round(v)}°`);
  const hours = $derived((week?.hourly ?? []).filter((p) => Date.parse(p.t) > app.now.getTime() - 3_600_000).slice(0, 24));
  const w = $derived(app.weather);
</script>

<SheetFrame label={t('weather.title')} {onclose} editOnly={false} wide>
  <h2>{w?.available ? `${deg(w.temperature)} · ${t(`weather.cond.${w.condition}`)}` : t('weather.title')}</h2>
  {#if failed}<p class="fh-error" role="alert">{t('weather.unavailable')}</p>{/if}
  {#if !week && !failed}<p class="fh-note">{t('plans.loading')}</p>{/if}
  {#if hours.length}
    <p class="fh-label">{t('weather.hours')}</p>
    <!-- Scrolls sideways: focusable with a name for keyboard users on Ingress (WCAG 2.1.1). -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (a scrolling list must take focus: WCAG 2.1.1, axe scrollable-region-focusable) -->
    <ol class="hours" data-noswipe tabindex="0" aria-label={t('weather.nextHours')}>
      {#each hours as p (p.t)}
        <li>
          <span class="when">{formatTime(p.t)}</span>
          <span class="ic"><WeatherIcon cond={p.cond ?? ''} /></span>
          <b>{deg(p.temp)}</b>
          <span class="pp">{p.pp !== null && p.pp >= 10 ? `${Math.round(p.pp)}%` : ''}</span>
        </li>
      {/each}
    </ol>
  {/if}
  {#if week?.daily.length}
    <p class="fh-label">{t('weather.days')}</p>
    <ul class="days">
      {#each week.daily as p (p.t)}
        <li>
          <span class="day">{weekdayAt(p.t)}</span>
          <span class="ic"><WeatherIcon cond={p.cond ?? ''} /></span>
          <span class="cond">{p.cond ? t(`weather.cond.${p.cond}`) : ''}</span>
          <span class="pp">{p.pp !== null && p.pp >= 10 ? `${Math.round(p.pp)}%` : ''}</span>
          <b>{deg(p.temp)}</b><small>{deg(p.low)}</small>
        </li>
      {/each}
    </ul>
  {/if}
</SheetFrame>

<style>
  .hours {
    display: flex;
    gap: 0.4rem;
    margin: 0 0 1.4rem;
    padding: 0 0 0.4rem;
    list-style: none;
    overflow-x: auto;
  }
  .hours li {
    flex: none;
    width: 5.6rem;
    display: grid;
    justify-items: center;
    gap: 0.3rem;
    padding: 0.6rem 0;
    border-radius: var(--r-sm);
    background: var(--card);
  }
  .when,
  .pp {
    font-size: var(--fs-xs);
    color: var(--ink-soft);
    min-height: 1.3rem;
  }
  .ic {
    width: var(--tap-sm);
    height: var(--tap-sm);
    display: grid;
  }
  .hours b,
  .days b {
    font-family: var(--font-display);
    font-size: var(--fs-lg);
  }
  .days {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .days li {
    display: grid;
    grid-template-columns: 8rem 3.2rem 1fr 4rem 3.4rem 3rem;
    align-items: center;
    gap: 0.6rem;
    padding: 0.4rem 0;
    border-bottom: 0.1rem solid var(--rule);
    font-size: var(--fs-md);
  }
  .day {
    font-weight: 700;
    text-transform: capitalize;
  }
  .days small {
    color: var(--ink-soft);
    font-family: var(--font-display);
    font-size: var(--fs-md);
  }
</style>
