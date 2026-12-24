<script lang="ts">
  // Good-morning screen: the first touch on the wall after the night window shows the day at a glance:
  // date, weather, today's events and the thought of the day. Any touch (or 60 s) returns to the dashboard.
  import { dialog } from '../lib/dialog';
  import { onDestroy } from 'svelte';
  import { ag } from '../lib/agenda.svelte';
  import { todayDoor } from '../lib/advent.svelte';
  import { dateLabel, formatTime, t, weekdayLabel } from '../lib/i18n.svelte';
  import { dayOf } from '../lib/night';
  import { app, moduleOn } from '../lib/store.svelte';
  import WeatherIcon from './WeatherIcon.svelte';

  let { onclose }: { onclose: () => void } = $props();
  const timer = setTimeout(() => onclose(), 60_000);
  onDestroy(() => clearTimeout(timer));
  const w = $derived(app.weather?.available ? app.weather : null);
  const today = $derived(dayOf(app.now));
  const events = $derived((moduleOn('agenda') ? (ag.agenda?.events ?? []) : []).filter((e) => (e.all_day ? e.start <= today && e.end >= today : dayOf(new Date(e.start)) === today)).slice(0, 5));
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="gm" role="dialog" tabindex="-1" aria-modal="true" use:dialog={onclose} aria-label={t('morning.title')} onpointerdown={(e) => { e.preventDefault(); e.stopPropagation(); onclose(); }} onkeydown={onclose}>
  <div class="inner">
    <h1>{t('morning.title')}</h1>
    <p class="date">{weekdayLabel(app.now)}, {dateLabel(app.now)}</p>
    {#if w}
      <p class="weather"><span class="ic"><WeatherIcon cond={w.condition} /></span><b>{w.temperature != null ? `${Math.round(w.temperature)}°` : '–'}</b> {t(`weather.cond.${w.condition}`)}</p>
    {/if}
    <section>
      <h2>{t('morning.today')}</h2>
      {#if events.length}
        <ul>
          {#each events as e, i (i)}<li><span class="when">{e.all_day ? t('agenda.allDay') : formatTime(e.start)}</span> {e.summary}</li>{/each}
        </ul>
      {:else}
        <p class="none">{t('morning.free')}</p>
      {/if}
    </section>
    <!-- Advent: a reminder that today's door waits. -->
    {#if todayDoor() !== null}<p class="advent">🎁 {t('advent.todayDoor', { n: todayDoor() ?? 0 })}</p>{/if}
    {#if ag.quote}<blockquote>{ag.quote}</blockquote>{/if}
    <p class="hint">{t('morning.touch')}</p>
  </div>
</div>

<style>
  .gm {
    position: fixed;
    inset: 0;
    z-index: var(--z-frame);
    display: grid;
    place-items: center;
    background: var(--wall);
    color: var(--ink);
  }
  .inner {
    width: min(70rem, 92vw);
    display: grid;
    gap: 1.4rem;
  }
  h1 {
    margin: 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-weight: 400;
    font-size: 7rem;
    line-height: 1;
  }
  .date {
    margin: 0;
    font-size: var(--fs-xl);
    font-weight: 600;
  }
  .weather {
    display: flex;
    align-items: center;
    gap: 1rem;
    margin: 0;
    font-size: var(--fs-lg);
  }
  .weather .ic {
    width: var(--tap-md);
    height: var(--tap-md);
    display: grid;
  }
  .weather b {
    font-family: var(--font-display);
    font-size: var(--fs-2xl);
  }
  section {
    padding: 1.6rem 2rem;
    border-radius: var(--r-md);
    background: var(--paper);
  }
  h2 {
    margin: 0 0 0.6rem;
    font-size: var(--fs-sm);
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--ink-soft);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 0.4rem;
    font-size: var(--fs-lg);
  }
  .when {
    display: inline-block;
    min-width: 7rem;
    font-family: var(--font-display);
    font-weight: 700;
  }
  .none {
    margin: 0;
    font-size: var(--fs-lg);
  }
  blockquote {
    margin: 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-size: var(--fs-xl);
  }
  .advent {
    margin: 0;
    font: italic 400 var(--fs-lg) / 1.3 var(--font-serif);
    color: var(--ink);
  }
  .hint {
    margin: 0;
    color: var(--ink-soft);
    font-size: var(--fs-md);
  }
</style>
