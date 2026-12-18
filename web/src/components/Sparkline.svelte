<script lang="ts">
  // 24 h single-series sparkline: 2 px line in the text ink, gaps where HA has no data, a marker on the
  // last point. Touch/drag shows the value at that hour (crosshair). The aria-label is the text summary.
  import { formatHour, formatNumber, shortDate, t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  const formatDay = (iso: string): string =>
    shortDate(new Intl.DateTimeFormat('en-CA', { timeZone: app.settings.time_zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))); // machine key

  // stepS: seconds per point (3600 = the 24 h chart); kind 'change' = a counter, drawn as bars;
  // lines = alert thresholds, drawn dashed when they are inside the visible range (or close to it).
  let { points, unit, label, stepS = 3600, kind = 'mean', lines = [] }: {
    points: Array<number | null>; unit: string | null; label: string; stepS?: number; kind?: 'mean' | 'change'; lines?: number[];
  } = $props();
  const W = 240;
  const H = 64;
  const PAD = 6;
  const vals = $derived(points.filter((p): p is number => p !== null));
  // Thresholds stretch the range a little so a line just outside the data still shows (never more than the data span).
  const span = $derived(vals.length ? Math.max(...vals) - Math.min(...vals) || 1 : 1);
  const near = $derived(lines.filter((l) => vals.length && l >= Math.min(...vals) - span && l <= Math.max(...vals) + span));
  const min = $derived(vals.length ? Math.min(...vals, ...near, ...(kind === 'change' ? [0] : [])) : 0);
  const max = $derived(vals.length ? Math.max(...vals, ...near) : 1);
  const barW = $derived(Math.max(1, ((W - 2 * PAD) / Math.max(1, points.length)) * 0.7));
  const x = (i: number): number => PAD + (i * (W - 2 * PAD)) / Math.max(1, points.length - 1);
  const y = (v: number): number => (max === min ? H / 2 : H - PAD - ((v - min) * (H - 2 * PAD)) / (max - min));
  const path = $derived.by(() => {
    let d = '';
    let pen = false;
    points.forEach((p, i) => {
      if (p === null) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(p).toFixed(1)}`;
      pen = true;
    });
    return d;
  });
  const lastIdx = $derived(points.reduce<number>((last, p, i) => (p === null ? last : i), -1));
  const fmt = (v: number): string => `${formatNumber(v)}${unit ? ` ${unit}` : ''}`;

  let probe = $state<number | null>(null);
  function at(e: PointerEvent): void {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const vx = ((e.clientX - r.left) / r.width) * W; // pointer in viewBox units
    const i = Math.round((vx - PAD) / ((W - 2 * PAD) / Math.max(1, points.length - 1)));
    probe = Math.min(points.length - 1, Math.max(0, i));
  }
  // Start of point i (the series ends at the last full step).
  const pointIso = (i: number): string => {
    const step = stepS * 1000;
    const end = Math.floor(Date.now() / step) * step;
    return new Date(end - (points.length - i) * step).toISOString();
  };
  const whenText = (i: number): string => (stepS >= 86_400 ? formatDay(pointIso(i)) : formatHour(pointIso(i)));
  const summary = $derived(vals.length ? t('stats.summary', { label, min: fmt(min), max: fmt(max) }) : t('stats.noHistory'));
</script>

{#if vals.length}
  <svg
    viewBox="0 0 {W} {H}"
    preserveAspectRatio="none"
    role="img"
    aria-label={summary}
    data-noswipe
    onpointerdown={at}
    onpointermove={(e) => e.buttons && at(e)}
    onpointerup={() => (probe = null)}
    onpointerleave={() => (probe = null)}
  >
    <line class="base" x1={PAD} x2={W - PAD} y1={H - PAD} y2={H - PAD} />
    {#each near as l (l)}<line class="limit" x1={PAD} x2={W - PAD} y1={y(l)} y2={y(l)} />{/each}
    {#if kind === 'change'}
      {#each points as p, i (i)}
        {#if p !== null}<rect class="bar" x={x(i) - barW / 2} y={Math.min(y(p), y(Math.max(0, min)))} width={barW} height={Math.max(1, Math.abs(y(Math.max(0, min)) - y(p)))} />{/if}
      {/each}
    {:else}
      <path d={path} />
      {#if lastIdx >= 0}<path class="dot" d="M{x(lastIdx)} {y(points[lastIdx]!)}h0" />{/if}
    {/if}
    {#if probe !== null && points[probe] !== null}
      <line class="cross" x1={x(probe)} x2={x(probe)} y1="0" y2={H} />
      <path class="dot" d="M{x(probe)} {y(points[probe]!)}h0" />
    {/if}
  </svg>
  <p class="range">
    {#if probe !== null && points[probe] !== null}
      <strong>{whenText(probe)}</strong> · {fmt(points[probe]!)}
    {:else}
      {t('stats.min')} {fmt(min)} · {t('stats.max')} {fmt(max)}
    {/if}
  </p>
{:else}
  <p class="range">{t('stats.noHistory')}</p>
{/if}

<style>
  /* Stretches to the tile (preserveAspectRatio none); strokes stay crisp via non-scaling-stroke. */
  svg {
    display: block;
    flex: 1;
    width: 100%;
    min-height: var(--tap-md);
    max-height: 14rem;
    touch-action: none;
    overflow: visible;
  }
  path {
    fill: none;
    stroke: var(--ink);
    stroke-width: 2;
    stroke-linejoin: round;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
  }
  /* A round cap on a zero-length path draws a dot that stays round when the chart stretches. */
  .dot {
    stroke: var(--ink);
    stroke-width: 9;
  }
  .base,
  .cross {
    stroke: var(--rule);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }
  .cross {
    stroke: var(--ink-soft);
  }
  /* Alert threshold: dashed, in the alert colour; the words are in Admin → Alerts (never colour alone needed here). */
  .limit {
    stroke: var(--danger);
    stroke-width: 1.5;
    stroke-dasharray: 4 4;
    vector-effect: non-scaling-stroke;
  }
  .bar {
    fill: var(--ink);
    stroke: none;
  }
  .range {
    margin: 0.3rem 0 0;
    font-size: var(--fs-xs);
    color: var(--ink-soft);
    font-variant-numeric: tabular-nums;
  }
</style>
