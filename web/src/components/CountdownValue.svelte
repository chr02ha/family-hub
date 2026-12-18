<script lang="ts">
  // Time left on a countdown, in the unit the parents chose. Only 'seconds' ticks every second (and
  // only while visible); the others follow the minute clock in the store.
  import type { AgendaCountdown } from '../lib/agenda.svelte';
  import { t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';

  let { c }: { c: AgendaCountdown } = $props();

  let now = $state(Date.now());
  $effect(() => {
    if (c.unit !== 'seconds') return;
    const id = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(id);
  });

  const parts = $derived.by(() => {
    const ref = c.unit === 'seconds' ? now : Math.max(app.now.getTime(), now);
    const left = Math.max(0, c.at - ref);
    const d = Math.floor(left / 86_400_000);
    const h = Math.floor(left / 3_600_000) % 24;
    const m = Math.floor(left / 60_000) % 60;
    const s = Math.floor(left / 1000) % 60;
    const all: Array<[number, string]> = [[d, 'd'], [h, 'h'], [m, 'm'], [s, 's']];
    const upto = { days: 1, hours: 2, minutes: 3, seconds: 4 }[c.unit];
    const shown = all.slice(0, upto);
    // Drop leading zero units (keep at least the last one).
    while (shown.length > 1 && shown[0]![0] === 0) shown.shift();
    return { left, shown };
  });
</script>

{#if c.unit === 'days'}
  <span class="cv"><strong>{c.days}</strong> {c.days === 1 ? t('agenda.day') : t('agenda.days')}</span>
{:else if parts.left === 0}
  <span class="cv"><strong>{t('countdown.now')}</strong></span>
{:else}
  <span class="cv" role={c.unit === 'seconds' ? 'timer' : undefined}>
    {#each parts.shown as [v, u], i (u)}<strong>{i > 0 ? String(v).padStart(2, '0') : v}</strong><small>{t(`countdown.short.${u}`)}</small>{/each}
  </span>
{/if}

<style>
  .cv {
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  strong {
    font-family: var(--font-display);
    font-size: var(--cv-size, 1.9rem);
  }
  small {
    margin: 0 0.35rem 0 0.1rem;
    font-size: var(--fs-xs);
    font-weight: 600;
    opacity: 0.75;
  }
  small:last-child {
    margin-right: 0;
  }
</style>
