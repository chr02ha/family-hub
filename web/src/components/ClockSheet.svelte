<script lang="ts">
  // Clock tap: the second time zone (chosen in Admin → General) and a kitchen timer that rings on this
  // screen. Nothing here writes to the server.
  import { clockParts, t, tn, weekdayLabel } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  import { kitchen, left, startTimer, stopTimer } from '../lib/timer.svelte';
  import { zoneCity, zoneTime } from '../lib/zones';
  import SheetFrame from './SheetFrame.svelte';

  let { onclose }: { onclose: () => void } = $props();
  const parts = $derived(clockParts(app.now));
  const zone2 = $derived(app.settings.clock_zone2);
  const zoneDay = $derived(zone2 ? new Intl.DateTimeFormat(app.settings.language, { weekday: 'long', timeZone: zone2 }).format(app.now) : '');
  const MINUTES = [1, 3, 5, 10, 15, 20, 30, 60];
</script>

<SheetFrame label={t('clock.title')} {onclose} editOnly={false}>
  <h2>{parts.time}{parts.period ? ` ${parts.period}` : ''} · {weekdayLabel(app.now)}</h2>
  {#if zone2}
    <p class="zone"><span>{zoneCity(zone2)}</span> <b>{zoneTime(app.now, zone2)}</b> <small>{zoneDay}</small></p>
  {/if}
  <p class="fh-label">{t('clock.timer')}</p>
  {#if kitchen.endsAt}
    <div class="running" role="timer" aria-label={t('clock.timerLeft', { t: left() })}>
      <span class="left">{left()}</span>
      <button type="button" class="fh-btn danger" onclick={stopTimer}>{t('clock.timerStop')}</button>
    </div>
  {:else}
    <div class="mins" role="group" aria-label={t('clock.timer')}>
      {#each MINUTES as m (m)}
        <button type="button" class="fh-btn" onclick={() => { startTimer(m); onclose(); }} aria-label={tn('clock.timerFor', m)}>{m}′</button>
      {/each}
    </div>
    <p class="fh-note">{t('clock.timerHint')}</p>
  {/if}
</SheetFrame>

<style>
  .zone {
    display: flex;
    align-items: baseline;
    gap: 0.8rem;
    margin: 0.4rem 0 1.2rem;
    font-size: var(--fs-lg);
  }
  .zone b {
    font-family: var(--font-display);
    font-size: var(--fs-xl);
  }
  .zone small {
    color: var(--ink-soft);
  }
  .mins {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 0.8rem;
  }
  .mins .fh-btn {
    min-height: var(--tap-lg);
    font-family: var(--font-display);
    font-size: var(--fs-lg);
    font-weight: 700;
  }
  .running {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1.6rem;
  }
  .left {
    font-family: var(--font-display);
    font-size: 5rem;
    font-weight: 700;
  }
</style>
