<script lang="ts">
  import { app } from '../lib/store.svelte';
  import { formatHour, formatTime, t, weekdayAt } from '../lib/i18n.svelte';
  import { summarize } from '../lib/weather-text';
  import WeatherIcon from './WeatherIcon.svelte';
  import WeatherSheet from './WeatherSheet.svelte';
  // A tap opens the hours of the day and the next days.
  let open = $state(false);

  const w = $derived(app.weather);
  const sum = $derived(w?.available ? summarize(w.forecast ?? [], w.forecastType, app.now) : null);
  const rain = $derived(sum?.rainChance ?? null);
  const deg = (v: number | null | undefined): string => (v === null || v === undefined ? '–' : `${Math.round(v)}°`);

  // The strip under the sentence: the next 12 hours in 2-hour steps (hourly forecast), else the next 4 days.
  // It hides itself when the block is too short for it (container query below).
  const strip = $derived.by(() => {
    if (!w?.available || !w.forecast?.length) return [];
    const now = app.now.getTime();
    if (w.forecastType === 'hourly') {
      return w.forecast.filter((p) => Date.parse(p.t) > now).filter((_, i) => i % 2 === 1).slice(0, 6)
        .map((p) => ({ key: p.t, label: formatHour(p.t), cond: p.cond ?? '', temp: p.temp, pp: p.pp, low: null as number | null }));
    }
    if (w.forecastType === 'daily') {
      return w.forecast.filter((p) => Date.parse(p.t) > now).slice(0, 4)
        .map((p) => ({ key: p.t, label: weekdayAt(p.t), cond: p.cond ?? '', temp: p.temp, pp: p.pp, low: p.low }));
    }
    return [];
  });

  const sentence = $derived.by(() => {
    const s = sum?.sentence;
    if (!s) return '';
    const head = s.kind === 'rain' && s.rainAt ? t('weather.rainAround', { time: formatHour(s.rainAt) }) : t('weather.dry');
    const tail = s.peakTemp !== undefined && s.peakAt ? `, ${t('weather.tempBy', { temp: Math.round(s.peakTemp), time: formatHour(s.peakAt) })}` : '';
    return head + tail;
  });
</script>

{#if open}<WeatherSheet onclose={() => (open = false)} />{/if}
<section class="weather" class:has-sentence={!!sentence}>
  {#if w?.available}
    <button type="button" class="tap" onclick={() => (open = true)} aria-label={t('weather.open')} disabled={app.arranging}></button>
    <div class="icon"><WeatherIcon cond={w.condition} /></div>
    <div class="now">
      <span class="temp">{deg(w.temperature)}</span>
      <div class="meta">
        <div class="cond">{t(`weather.cond.${w.condition}`)}</div>
        <div class="range">
          {t('weather.high')} {deg(sum?.high)} · {t('weather.low')} {deg(sum?.low)}
          {#if rain !== null} · {Math.round(rain)}% {t('weather.rain')}{/if}
        </div>
      </div>
    </div>
    {#if sentence}<p class="sentence">{sentence}</p>{/if}
    {#if strip.length}
      <ol class="strip" aria-label={w.forecastType === 'hourly' ? t('weather.nextHours') : t('weather.nextDays')}>
        {#each strip as p (p.key)}
          <li>
            <span class="when">{p.label}</span>
            <span class="mini"><WeatherIcon cond={p.cond} /></span>
            <span class="deg">{deg(p.temp)}{#if p.low !== null}<small> {deg(p.low)}</small>{/if}</span>
            {#if p.pp !== null && p.pp >= 20}<span class="pp">{Math.round(p.pp)}%</span>{/if}
          </li>
        {/each}
      </ol>
    {/if}
  {:else}
    <p class="empty">{w?.reason === 'not_configured' ? t('weather.notConfigured') : t('weather.unavailable')}</p>
  {/if}
</section>

<style>
  .tap {
    position: absolute;
    inset: 0;
    z-index: 1;
    border: 0;
    padding: 0;
    background: transparent;
    border-radius: inherit;
  }
  .weather {
    position: relative;
    container-type: size; /* this card's own box (not the grid block body, see GridStage) */
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 13.5rem;
    padding: 1.6rem 1.8rem;
    border-radius: var(--r-md);
    background: var(--card);
    overflow: hidden;
  }
  .icon {
    position: absolute;
    top: 1rem;
    right: 1.4rem;
    width: 5.6rem;
    height: 5.6rem;
    opacity: 0.55;
  }
  .now {
    display: flex;
    align-items: flex-end;
    gap: 1.2rem;
  }
  .temp {
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 6.4rem;
    line-height: 0.85;
  }
  .cond {
    font-weight: 700;
    font-size: var(--fs-sm);
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }
  .range {
    margin-top: 0.3rem;
    font-weight: 600;
    font-size: var(--fs-xs);
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .sentence {
    margin: 1.2rem 0 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-size: var(--fs-lg);
    line-height: 1.15;
  }
  .strip {
    list-style: none;
    margin: auto 0 0;
    padding: 1rem 0 0;
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
    gap: 0.4rem;
    border-top: 0.1rem solid color-mix(in srgb, var(--ink) 15%, transparent);
  }
  .strip li {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.2rem;
    font-weight: 600;
  }
  /* Hour labels never wrap or spill out of the card (12 h clock: "11 A.M."). */
  .strip li {
    min-width: 0;
  }
  .when {
    white-space: nowrap;
    font-size: var(--fs-xs);
    color: var(--ink-soft);
    white-space: nowrap;
  }
  .mini {
    width: 2.2rem;
    height: 2.2rem;
  }
  .deg {
    font-family: var(--font-display);
    font-size: var(--fs-md);
    line-height: 1;
  }
  .deg small {
    font-size: var(--fs-sm);
    color: var(--ink-soft);
  }
  .pp {
    font-size: var(--fs-xs);
    color: var(--ink);
  }
  @media (max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px) {
    .weather {
      container-type: normal; /* phones: the card grows with its content (size containment would collapse it) */
    }
  }
  /* Too short for the strip: keep the temperature and the sentence. Container sizes are the content box
     (padding excluded); phones have no fixed height, so the strip is always shown there. */
  @container (max-height: 13rem) {
    .strip {
      display: none;
    }
  }
  @container (max-height: 19rem) {
    .weather.has-sentence .strip {
      display: none;
    }
  }
  .empty {
    margin: 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-size: var(--fs-lg);
  }
</style>
