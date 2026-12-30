<script lang="ts">
  import { api } from '../lib/api';
  import { ins, loadSeries, loadStats, type Period, type Series, type Tile } from '../lib/insights.svelte';
  import { ordered, sortable } from '../lib/sortable';
  import { app } from '../lib/store.svelte';
  import { formatNumber, t } from '../lib/i18n.svelte';
  import Sparkline from './Sparkline.svelte';
  import { longpress } from '../lib/longpress';
  import { holdFor } from '../lib/moreinfo.svelte';
  import ItemEdit from './ItemEdit.svelte';
  import { loadDashboard } from '../lib/dashboard.svelte';
  import { reorderSubset } from '../lib/layout.svelte';

  // `page`: a full page (grid). Inside a device widget: `ids` = that widget's chart items (binding ids),
  // `all` = every item id of the widget (the order is saved for the whole widget), `onedit` = the item editor.
  let {
    onadmin = () => {},
    layout = 'page',
    ids = null,
    all = [],
    onedit,
  }: { onadmin?: () => void; layout?: 'page' | 'row' | 'column' | 'auto' | 'cell'; ids?: number[] | null; all?: number[]; onedit?: (id: number) => void } = $props();
  let order = $state<number[] | null>(null);
  const mine = $derived(ids ? ids.map((id) => ins.tiles.find((x) => x.id === id)).filter((x) => !!x) : ins.tiles);
  const tiles = $derived(ordered(mine, order));
  async function saveOrder(next: number[]): Promise<void> {
    try {
      await api('/admin/bindings-order', { method: 'PUT', body: { ids: reorderSubset(all, next) } });
      await Promise.all([loadStats(), loadDashboard()]);
    } catch {
      /* reload shows the last saved order */
    } finally {
      order = null;
    }
  }
  const fmt = (v: number | null): string => (v === null ? '–' : formatNumber(v));

  // Each chart has its own period, chosen only in edit mode (item pencil → item sheet; not on the chart
  // itself). The wall shows it as a plain label. 24 h is the tile's own data; other periods are fetched and refreshed
  // once per minute.
  let series = $state<Record<string, Series>>({});
  const periodOf = (tile: Tile): Period => tile.period ?? '24h';
  const keyOf = (tile: Tile): string => `${tile.id}|${periodOf(tile)}`;
  $effect(() => {
    const want = tiles.filter((x) => periodOf(x) !== '24h').map((x) => ({ id: x.id, p: periodOf(x), k: keyOf(x) }));
    if (!want.length) return;
    const load = (): void => {
      for (const w of want) loadSeries(w.id, w.p).then((s) => (series = { ...series, [w.k]: s })).catch(() => {});
    };
    load();
    const timer = setInterval(load, 60_000);
    return () => clearInterval(timer);
  });
  const view = (tile: Tile): { points: Array<number | null>; step: number; kind: 'mean' | 'change' } => {
    if (periodOf(tile) === '24h') return { points: tile.points, step: 3600, kind: 'mean' };
    // While a new period loads, the last loaded one (or the 24 h data) stays: no "no history" flash, no jump.
    const s = series[keyOf(tile)] ?? Object.entries(series).filter(([k]) => k.startsWith(`${tile.id}|`)).at(-1)?.[1];
    return s ? { points: s.points, step: s.step_s, kind: s.kind } : { points: tile.points, step: 3600, kind: 'mean' };
  };
  const periodLabel = (p: Period): string => t(`stats.period.${p}`);

  // Scrollbars are hidden everywhere (base.css): when a strip/column still has more tiles than fit, a soft
  // edge at its end says "swipe for more" (class toggled from the real scroll position).
  let more = $state(false);
  function overflowHint(el: HTMLElement) {
    const check = (): void => {
      const x = el.scrollWidth - el.clientWidth - el.scrollLeft > 2;
      const y = el.scrollHeight - el.clientHeight - el.scrollTop > 2;
      more = x || y;
    };
    const ro = new ResizeObserver(check);
    ro.observe(el);
    el.addEventListener('scroll', check, { passive: true });
    const mo = new MutationObserver(check);
    mo.observe(el, { childList: true });
    check();
    return { destroy: () => (ro.disconnect(), mo.disconnect(), el.removeEventListener('scroll', check)) };
  }
</script>

<!-- Size container: the "auto" layout follows the shape of its grid block (@container below). -->
<div class="cq" class:more>
{#if mine.length === 0}
  <section class="empty">
    <h1>{t('stats.emptyTitle')}</h1>
    <p>{t('stats.emptyBody')}</p>
    <button type="button" class="fh-btn primary" onclick={onadmin}>{t('admin.open')}</button>
  </section>
{:else}
  <div
    class="grid {layout}"
    class:few={layout === 'page' && tiles.length <= 4}
    use:overflowHint
    use:sortable={{ enabled: app.editing && layout !== 'cell', ids: tiles.map((x) => x.id), onchange: (ids) => (order = ids), ondrop: saveOrder }}
  >
    {#each tiles as tile (tile.id)}
      <!-- Long press (outside the chart itself, which reads a point under the finger): the history sheet with periods. -->
      <article class="tile" data-sort-id={tile.id} aria-label={tile.name} use:longpress={holdFor(tile.entity_id)}>
        {#if tile.show_name !== false || app.editing}
          <header class="th">
            <h2 class:name-off={tile.show_name === false}>{tile.name}</h2>
            {#if app.editing}
              <!-- Edit chrome in the header (in the bottom corner the pencil would cover the chart's last
                   point, the period and the min / max line). -->
              <span class="ech">
                {#if onedit}<ItemEdit name={tile.name} onclick={() => onedit(tile.id)} inline />{/if}
                {#if layout !== 'cell'}<button type="button" class="sort-handle" data-sort-handle aria-label={t('edit.drag', { name: tile.name })}>⠿</button>{/if}
              </span>
            {/if}
          </header>
        {/if}
        <div class="vrow">
          <p class="value"><strong>{fmt(tile.value)}</strong>{#if tile.unit}<span>{tile.unit}</span>{/if}</p>
        </div>
        <Sparkline points={view(tile).points} unit={tile.unit} label={tile.name} stepS={view(tile).step} kind={view(tile).kind} lines={tile.lines ?? []} />
        <!-- The period sits bottom right, on the min / max line under the chart (top right it would squeeze the value). -->
        <span class="per" aria-label={t('stats.periodFor', { name: tile.name, period: periodLabel(periodOf(tile)) })}>{periodLabel(periodOf(tile))}</span>
      </article>
    {/each}
  </div>
{/if}
</div>

<style>
  .cq {
    position: relative;
    height: 100%;
    container-type: size;
  }
  /* "More to swipe": a fade into the wall at the end of the strip (a plain overlay, no mask: cheap on the Pi). */
  .cq.more::after {
    content: '';
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: 5rem;
    pointer-events: none;
    background: linear-gradient(to right, transparent, var(--wall));
  }
  @media (max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px) {
    .cq {
      height: auto;
      container-type: inline-size;
    }
  }
  .grid {
    height: 100%;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    grid-auto-rows: minmax(0, 1fr);
    gap: 1.4rem;
    min-height: 0;
    align-content: start;
  }
  .grid.row {
    grid-template-columns: none;
    grid-auto-flow: column;
    grid-auto-columns: minmax(19rem, 1fr);
    grid-auto-rows: auto;
    overflow-x: auto;
  }
  .grid.column {
    grid-template-columns: minmax(0, 1fr);
    grid-auto-rows: auto;
    overflow-y: auto;
  }
  .grid.row .tile,
  .grid.column .tile {
    padding: 1rem 1.2rem;
  }
  .grid.row .value strong,
  .grid.column .value strong {
    font-size: var(--fs-xl);
  }
  .grid.row .value span,
  .grid.column .value span {
    font-size: var(--fs-md);
  }
  /* auto (a block of the free grid): the block's shape decides. Wide strip = one row, tall = one column,
     otherwise as many columns of at least 19rem as fit. Queries the grid block (container-type: size). */
  .grid.auto {
    grid-template-columns: repeat(auto-fill, minmax(19rem, 1fr));
    grid-auto-rows: minmax(15rem, 1fr);
    overflow-y: auto;
  }
  /* Wide strip: one row of compact tiles (13rem = 208 px) so 6 fit next to the plans before it scrolls. */
  @container (min-aspect-ratio: 3 / 1) {
    .grid.auto {
      grid-template-columns: none;
      grid-auto-flow: column;
      grid-auto-columns: minmax(13rem, 1fr);
      grid-auto-rows: minmax(0, 1fr);
      overflow-x: auto;
    }
  }
  @container (max-aspect-ratio: 2 / 3) {
    .grid.auto {
      grid-template-columns: minmax(0, 1fr);
      grid-auto-rows: auto;
    }
  }
  .grid.auto .tile {
    padding: 1rem 1.2rem;
  }
  .grid.auto .value strong {
    font-size: min(4.4rem, 22cqh);
  }
  /* One chart in one cell of a device widget's grid: it fills the cell; the value follows its height. */
  .grid.cell {
    height: 100%;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
  }
  .grid.cell .tile {
    padding: 1rem 1.2rem;
  }
  .grid.cell .value strong {
    font-size: clamp(var(--fs-lg), 26cqh, 6rem);
  }
  .grid.few {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .tile {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-height: 0;
    padding: 1.4rem 1.6rem;
    border-radius: var(--r-md);
    background: var(--paper);
  }
  .th {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    min-width: 0;
  }
  /* Edit mode: the eye switch sits on the right, next to the drag handle. */
  .th :global(.ie) {
    margin-left: auto;
  }
  /* Long HA names ("Solar production forecast Estimated…") get two lines before the ellipsis. */
  h2 {
    min-width: 0;
    margin: 0;
    font-size: var(--fs-md); /* the card-title style of every tile */
    font-weight: 700;
    line-height: 1.2;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .vrow {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.6rem;
  }
  /* The chart's period, a plain label (chosen in the item sheet, edit mode). */
  .per {
    position: absolute;
    right: 1.4rem;
    bottom: 1rem;
    color: var(--ink-soft);
    font-size: var(--fs-xs);
    font-weight: 700;
    line-height: 1.5;
    pointer-events: none;
  }
  .ech {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--sp-1);
  }
  .value {
    margin: 0.2rem 0 0.6rem;
    font-family: var(--font-display);
    line-height: 1;
  }
  .value strong {
    font-size: var(--fs-2xl);
    font-weight: 600;
  }
  .value span {
    margin-left: 0.4rem;
    font-size: var(--fs-lg);
    color: var(--ink-soft);
  }
  .empty {
    max-width: 44rem;
    margin: 2rem auto 0;
    text-align: center;
  }
  .empty h1 {
    font-family: var(--font-serif);
    font-style: italic;
    font-weight: 400;
    font-size: var(--fs-2xl);
  }
  .empty p {
    font-size: var(--fs-md);
    color: var(--ink-soft);
  }
  /* Phones (< 768 px, Ingress): one column, the page scrolls (App.svelte). */
  @media (max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px) {
    .grid,
    .grid.few {
      grid-template-columns: minmax(0, 1fr);
      grid-auto-rows: auto;
    }
    /* A chart cell of a device widget keeps filling its cell. */
    .grid.cell {
      grid-auto-rows: minmax(0, 1fr);
    }
  }
</style>
