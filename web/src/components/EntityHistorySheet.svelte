<script lang="ts">
  // History of one entity (long press, like in HA): a number as a chart, anything else as its last
  // changes (newest first, with how long each lasted). Period chips belong to this sheet only; the charts on the wall
  // keep the period chosen in edit mode.
  // SECURITY: read-only; the server answers only for entities the wall already shows (GET /api/history).
  import { api } from '../lib/api';
  import { dash } from '../lib/dashboard.svelte';
  import { entityText } from '../lib/entity-text';
  import { formatDateTimeShort, formatTime, t } from '../lib/i18n.svelte';
  import type { Period } from '../lib/insights.svelte';
  import SheetFrame from './SheetFrame.svelte';
  import { moreInfo } from '../lib/moreinfo.svelte';
  import Sparkline from './Sparkline.svelte';

  type Change = { at: number; state: string; text: string | null };
  type Resp =
    | { type: 'series'; period: Period; step_s: number; kind: 'mean' | 'change'; points: Array<number | null>; unit: string | null }
    | { type: 'states'; period: Period; changes: Change[] };

  let { entityId, onclose }: { entityId: string; onclose: () => void } = $props();
  const e = $derived(dash.entities[entityId]);
  const name = $derived(e?.name ?? entityId);
  const guessNumeric = $derived(!!e && e.kind === 'sensor' && e.state.trim() !== '' && Number.isFinite(Number(e.state)));

  // The long press cannot be seen. The first time this sheet opens from a plain tap, one line says
  // so (remembered in this browser only; no personal data).
  const HINT = 'fh-hold-hint';
  let showHint = $state(false);
  $effect(() => {
    try {
      if (moreInfo.hint && !localStorage.getItem(HINT)) {
        showHint = true;
        localStorage.setItem(HINT, '1');
      }
    } catch {
      /* private mode: no hint */
    }
  });

  let period = $state<Period>('24h');
  let data = $state<Resp | null>(null);
  let failed = $state(false);
  const numeric = $derived(data ? data.type === 'series' : guessNumeric);
  const periods = $derived<Period[]>(numeric ? ['1h', '24h', '7d', '30d'] : ['1h', '24h', '7d']);

  $effect(() => {
    const p = period;
    let live = true;
    failed = false;
    api<Resp>(`/history?entity_id=${encodeURIComponent(entityId)}&period=${p}`)
      .then((r) => live && (data = r))
      .catch(() => live && (failed = true));
    return () => (live = false);
  });

  const now = Date.now();
  const today = new Date().toDateString();
  const when = (ms: number): string => (new Date(ms).toDateString() === today ? formatTime(new Date(ms).toISOString()) : formatDateTimeShort(new Date(ms).toISOString()));
  const span = (ms: number): string => {
    const min = Math.max(1, Math.round(ms / 60_000));
    return min < 60 ? t('time.min', { n: min }) : min < 48 * 60 ? t('time.h', { n: Math.round(min / 60) }) : t('time.d', { n: Math.round(min / 1440) });
  };
  const word = (c: Change): string => (e ? entityText({ ...e, state: c.state, state_text: c.text }) : (c.text ?? c.state));
  const rows = $derived(
    data?.type === 'states'
      ? data.changes.map((c, i, all) => ({ ...c, word: word(c), lasted: (all[i + 1]?.at ?? now) - c.at, last: i === all.length - 1 })).reverse()
      : [],
  );
</script>

<SheetFrame label={t('hist.title', { name })} {onclose} editOnly={false} wide>
  <h2>{name}</h2>
  <p class="now">{entityText(e)}</p>
  {#if showHint}<p class="hint" role="note">{t('hist.holdHint')}</p>{/if}
  <div class="fh-seg pers" role="radiogroup" aria-label={t('hist.period')}>
    {#each periods as p (p)}
      <button type="button" role="radio" aria-checked={period === p} class:on={period === p} onclick={() => (period = p)}>{t(`stats.period.${p}`)}</button>
    {/each}
  </div>
  {#if failed}
    <p class="msg" role="alert">{t('hist.error')}</p>
  {:else if !data}
    <p class="msg">{t('hist.loading')}</p>
  {:else if data.type === 'series'}
    <div class="chart">
      <Sparkline points={data.points} unit={data.unit} label={name} stepS={data.step_s} kind={data.kind} />
    </div>
  {:else if rows.length === 0}
    <p class="msg">{t('hist.none')}</p>
  {:else}
    <ol class="changes">
      {#each rows as r (r.at)}
        <li>
          <span class="at">{when(r.at)}</span>
          <strong>{r.word}</strong>
          <span class="lasted">{r.last ? t('hist.since', { span: span(r.lasted) }) : span(r.lasted)}</span>
        </li>
      {/each}
    </ol>
  {/if}
</SheetFrame>

<style>
  h2 {
    margin: 0 4rem 0.2rem 0;
  }
  .now {
    margin: 0 0 1.2rem;
    font-family: var(--font-display);
    font-size: var(--fs-2xl);
    line-height: 1;
  }
  .hint {
    margin: 0 0 var(--sp-3);
    padding: var(--sp-2) var(--sp-3);
    border-radius: var(--r-sm);
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    font-size: var(--fs-sm);
  }
  .pers {
    width: fit-content;
    margin-bottom: 1.4rem;
  }
  .chart {
    display: flex;
    flex-direction: column;
    height: 18rem;
  }
  .msg {
    color: var(--ink-soft);
    margin: 2rem 0;
  }
  .changes {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 50vh;
    overflow-y: auto;
  }
  .changes li {
    display: grid;
    grid-template-columns: 11rem 1fr auto;
    gap: 1rem;
    align-items: baseline;
    padding: 0.8rem 0;
    border-bottom: 1px solid var(--rule);
    font-size: var(--fs-md);
  }
  .at,
  .lasted {
    color: var(--ink-soft);
  }
</style>
