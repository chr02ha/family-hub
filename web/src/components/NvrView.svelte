<script lang="ts">
  // NVR view: 1, 2, 4, 6 or 8 cameras on screen, paging through the rest. The cameras come from the
  // settings (Admin → Home → Cameras (NVR)), in that order. Up to 4 on screen, cameras with a stream play live MJPEG
  // through the backend; in the 6 / 8 grids (and for cameras without a stream) a fresh picture comes every second.
  // Why: the browser keeps at most 6 connections per server and every MJPEG stream holds one for good (the page's
  // event link takes another), so 8 streams would starve each other and every other request. Tap a camera in a grid = that camera alone ("Grid" goes back); arrows or a
  // swipe = the next / previous cameras (wraps around). The first layout comes from the settings (nvr_layout).
  // COMPLIANCE: camera pictures can show people. Nothing is stored; pictures exist only while this view is open, and it
  // closes by itself after 30 minutes without a touch (no stream left running all night).
  // SECURITY: the browser only gets names and a live flag; pictures come from the backend, for the chosen cameras only.
  import { dialog } from '../lib/dialog';
  import { onDestroy, onMount } from 'svelte';
  import { api } from '../lib/api';
  import { t } from '../lib/i18n.svelte';
  import { portal } from '../lib/portal';
  import { app } from '../lib/store.svelte';
  import { swipe } from '../lib/swipe';
  import { mdiChevronLeft, mdiChevronRight, mdiClose, mdiHighDefinition, mdiViewGridOutline } from '@mdi/js';
  import EmptyState from './EmptyState.svelte';
  import NvrTile from './NvrTile.svelte';

  // `call`: how the view was opened. A physical button (e.g. a doorbell) may name one camera:
  // it is shown alone ("Grid" goes to the grid), and a view opened by a button closes after 2 minutes without a touch.
  // A new press while open (higher seq) jumps again.
  let { onclose, call = { camera: null, seq: 0, button: false } }: {
    onclose: () => void;
    call?: { camera: string | null; seq: number; button: boolean };
  } = $props();

  interface Cam {
    entity_id: string;
    name: string;
    stream: boolean;
    available: boolean;
  }
  const LAYOUTS = [1, 2, 4, 6, 8] as const;
  const IDLE_MS = 30 * 60_000;
  const BUTTON_IDLE_MS = 2 * 60_000;

  let cams = $state<Cam[] | null>(null);
  let failed = $state(false);
  // The first view comes from the settings (Admin → Home → Cameras (NVR)): 'all' (default) = as many per
  // screen as the cameras need (up to 8). A choice made here lasts until the view closes.
  let chosen = $state<number | null>(null);
  const layout = $derived(chosen ?? (app.settings.nvr_layout === 'all' ? 8 : app.settings.nvr_layout));
  let start = $state(0);
  /** Set while one camera of a grid is shown alone: where to go back to. */
  let solo = $state<{ layout: number; start: number } | null>(null);
  /** High resolution on demand: off each time the view opens. */
  let hd = $state(false);
  /** Cameras whose live stream has sent a picture. */
  let playing = $state<Record<string, boolean>>({});
  let lastTouch = Date.now();
  /** Opened by a button and not touched since: the short idle close applies. */
  let byButton = false;

  async function load(): Promise<void> {
    try {
      cams = ((await api('/nvr')) as { cameras: Cam[] }).cameras;
      failed = false;
    } catch {
      failed = true;
      cams ??= [];
    }
  }
  onMount(() => void load());
  // The list changed in the settings (another screen): reload.
  let seen = '';
  $effect(() => {
    const k = app.settings.nvr_cameras.join();
    if (seen && k !== seen) void load();
    seen = k;
  });

  const timer = setInterval(() => {
    if (Date.now() - lastTouch > (byButton ? BUTTON_IDLE_MS : IDLE_MS)) onclose();
  }, 10_000);

  // A button call: the named camera alone (if it is still in the list), else the first view.
  let handled = -1;
  $effect(() => {
    const c = call;
    if (!cams || c.seq === handled) return;
    handled = c.seq;
    if (c.button) {
      byButton = true;
      lastTouch = Date.now();
    }
    const i = c.camera ? cams.findIndex((x) => x.entity_id === c.camera) : -1;
    if (i >= 0) {
      const back = solo?.layout ?? layout;
      solo = { layout: back, start: Math.floor(i / back) * back };
      chosen = 1;
      start = i;
    } else if (c.button && solo) {
      backToGrid();
    }
  });
  onDestroy(() => clearInterval(timer));

  const n = $derived(cams?.length ?? 0);
  /** Layout options: 1, then every size up to the first one that shows all cameras. */
  const options = $derived(LAYOUTS.filter((l, i) => l === 1 || LAYOUTS[i - 1]! < n));
  const size = $derived(Math.min(layout, Math.max(1, ...options.filter((o) => o <= layout))));
  const shown = $derived.by(() => {
    if (!cams || !n) return [];
    return cams.slice(start, start + size);
  });
  const paged = $derived(n > size);
  const grid = $derived(({ 1: [1, 1], 2: [2, 1], 4: [2, 2], 6: [3, 2], 8: [4, 2] } as Record<number, [number, number]>)[size] ?? [2, 2]);

  function setLayout(l: number): void {
    chosen = l;
    solo = null;
    start = Math.floor(start / l) * l;
  }
  /** Next / previous cameras: a whole screenful at a time (one camera when one is shown), wrapping around. */
  function step(dir: -1 | 1): void {
    if (!paged) return;
    const lastPage = Math.floor((n - 1) / size) * size;
    const next = start + dir * size;
    start = next > lastPage ? 0 : next < 0 ? lastPage : next;
  }
  // A mouse drag that changed the cameras must not also open the tile it ended on.
  let downX = 0;
  function focus(i: number, ev: MouseEvent): void {
    if (size === 1 || (ev.detail > 0 && Math.abs(ev.clientX - downX) > 20)) return;
    solo = { layout, start };
    start = start + i;
    chosen = 1;
  }
  function backToGrid(): void {
    if (!solo) return;
    chosen = solo.layout;
    start = solo.start;
    solo = null;
  }

  // Default: small pictures scaled by HA (one camera alone: 1280 px wide, grids: 640), each fetched once the last one
  // arrived. HD: live MJPEG at full size for cameras with a stream when at most 4 are on screen (a browser keeps 6
  // connections per server, each stream holds one), full-size pictures otherwise.
  const MAX_LIVE = 4;
  const live = (c: Cam): boolean => hd && c.stream && size <= MAX_LIVE;
  const width = $derived<320 | 640 | 1280 | null>(hd ? null : size === 1 ? 1280 : 640);

  const range = $derived(size === 1 || start + 1 >= n ? t('nvr.one', { i: start + 1, n }) : t('nvr.range', { from: start + 1, to: Math.min(start + size, n), n }));
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') (solo ? backToGrid() : onclose());
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
  };
</script>

<svelte:window onkeydown={onKey} />
<div class="nvr" role="dialog" tabindex="-1" aria-modal="true" aria-label={t('nvr.title')} use:portal use:dialog onpointerdown={() => ((lastTouch = Date.now()), (byButton = false))}>
  {#if cams === null}
    <div class="wait" role="status">{t('plans.loading')}</div>
  {:else if !n}
    <div class="wait"><EmptyState text={failed ? t('nvr.failed') : t('nvr.empty')} icon="mdi:cctv" /></div>
  {:else}
    <ul class="grid" style:--c={grid[0]} style:--r={grid[1]} use:swipe={{ enabled: paged, onswipe: step }} aria-label={t('nvr.title')}>
      {#each shown as c, i (c.entity_id)}
        <li class="cam">
          <button type="button" class="tile" onpointerdown={(ev) => (downX = ev.clientX)} onclick={(ev) => focus(i, ev)} disabled={size === 1} aria-label={size === 1 ? c.name : t('nvr.alone', { name: c.name })}>
            {#if c.available}
              <NvrTile id={c.entity_id} name={c.name} {width} live={live(c)} onplaying={(on) => (playing[c.entity_id] = on)} />
            {:else}
              <span class="off">{t('nvr.offline')}</span>
            {/if}
            <span class="name">{c.name}{#if c.available && live(c) && playing[c.entity_id]}<span class="live"> ● {t('camera.live')}</span>{/if}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  <div class="bar">
    <span class="title">{t('nvr.title')}{#if paged}<span class="range">{range}</span>{/if}</span>
    <span class="acts">
      {#if solo}
        <button type="button" class="fh-btn shut" onclick={backToGrid}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiViewGridOutline} fill="currentColor" /></svg>{t('nvr.grid')}
        </button>
      {/if}
      {#if paged}
        <button type="button" class="round" onclick={() => step(-1)} aria-label={t('nvr.prev')} title={t('nvr.prev')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiChevronLeft} fill="currentColor" /></svg>
        </button>
        <button type="button" class="round" onclick={() => step(1)} aria-label={t('nvr.next')} title={t('nvr.next')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiChevronRight} fill="currentColor" /></svg>
        </button>
      {/if}
      <!-- HD on demand: live / full-size pictures only when asked for (they are heavy for the cameras, HA and the Pi). -->
      <button type="button" class="round hd" class:on={hd} aria-pressed={hd} onclick={() => (hd = !hd)} aria-label={t('nvr.hd')} title={t('nvr.hd')}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiHighDefinition} fill="currentColor" /></svg>
      </button>
      {#if options.length > 1}
        <span class="fh-seg" role="group" aria-label={t('nvr.layout')}>
          {#each options as o (o)}
            <button type="button" class:on={size === o} aria-pressed={size === o} onclick={() => setLayout(o)} aria-label={t('nvr.perScreen', { n: o })}>{o}</button>
          {/each}
        </span>
      {/if}
      <button type="button" class="round" onclick={onclose} aria-label={t('admin.close')} title={t('admin.close')}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiClose} fill="currentColor" /></svg>
      </button>
    </span>
  </div>
</div>

<style>
  .nvr {
    position: fixed;
    inset: 0;
    z-index: var(--z-sheet);
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    background: var(--hero);
    color: var(--on-hero);
    width: 100vw;
    height: 100vh;
    height: 100dvh;
  }
  .wait {
    display: grid;
    place-items: center;
    padding: var(--sp-4);
    font-size: var(--fs-md);
  }
  .grid {
    list-style: none;
    margin: 0;
    padding: var(--sp-1);
    display: grid;
    grid-template-columns: repeat(var(--c), minmax(0, 1fr));
    grid-template-rows: repeat(var(--r), minmax(0, 1fr));
    gap: var(--sp-1);
    min-height: 0;
  }
  .cam {
    min-width: 0;
    min-height: 0;
  }
  .tile {
    position: relative;
    width: 100%;
    height: 100%;
    padding: 0;
    border: 0;
    border-radius: var(--r-sm);
    overflow: hidden;
    background: color-mix(in srgb, var(--on-hero) 6%, var(--hero));
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  /* One camera alone: the touch goes to the grid, so a swipe starts anywhere on the picture. */
  .tile:disabled {
    cursor: default;
    opacity: 1;
    pointer-events: none;
  }
  .cam {
    touch-action: pan-y;
    -webkit-user-select: none;
    user-select: none;
  }
  .tile :global(img) {
    -webkit-user-drag: none;
  }
  .off {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-size: var(--fs-md);
    color: color-mix(in srgb, var(--on-hero) 70%, transparent);
  }
  .name {
    position: absolute;
    left: var(--sp-2);
    bottom: var(--sp-2);
    max-width: calc(100% - 2 * var(--sp-2));
    padding: 0.2rem var(--sp-2);
    border-radius: var(--r-sm);
    background: color-mix(in srgb, var(--hero) 70%, transparent);
    font-size: var(--fs-sm);
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .live {
    color: var(--danger);
    font-weight: 700;
  }
  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
    padding: var(--sp-2) var(--sp-3);
  }
  .title {
    font-size: var(--fs-md);
    font-weight: 700;
    display: flex;
    align-items: baseline;
    gap: var(--sp-3);
    min-width: 0;
  }
  .range {
    font-size: var(--fs-sm);
    font-weight: 500;
    color: color-mix(in srgb, var(--on-hero) 75%, transparent);
  }
  .acts {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    flex-wrap: wrap;
    justify-content: flex-end;
  }
  .round {
    width: var(--tap);
    height: var(--tap);
    display: grid;
    place-items: center;
    padding: 0.8rem;
    border: 0.12rem solid color-mix(in srgb, var(--on-hero) 35%, transparent);
    border-radius: 50%;
    background: transparent;
    color: inherit;
  }
  .round.hd.on {
    background: var(--on-hero);
    color: var(--hero);
  }
  .round svg,
  .shut svg {
    width: 100%;
    height: 100%;
  }
  .shut {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    color: var(--on-hero);
    border-color: color-mix(in srgb, var(--on-hero) 35%, transparent);
    background: transparent;
  }
  .shut svg {
    width: 1.6rem;
    height: 1.6rem;
  }
  .fh-seg button {
    min-width: var(--tap);
    min-height: var(--tap);
    font-size: var(--fs-md);
  }
  .fh-seg {
    background: color-mix(in srgb, var(--on-hero) 12%, transparent);
  }
  .fh-seg button:not(.on) {
    color: var(--on-hero);
  }
  .fh-seg button.on {
    background: var(--on-hero);
    color: var(--hero);
  }
  @media (max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px) {
    /* The title on its own row, so it does not break word by word next to the buttons. */
    .bar {
      flex-wrap: wrap;
    }
    .title {
      white-space: nowrap;
    }
    .acts {
      width: 100%;
    }
    /* base.css gives ordinary mobile dialogs margins; NVR is an immersive full screen view. */
    .nvr {
      width: 100vw !important;
      max-width: none !important;
      max-height: none !important;
    }
  }
  .nvr :global(:focus-visible) {
    --focus: var(--on-hero);
  }
</style>
