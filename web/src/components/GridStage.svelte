<script lang="ts">
  import { fit } from '../lib/fit';
  /** Blocks whose content shrinks with them (fixed content); lists and the global column keep their size and scroll. */
  // The tool buttons shrink with
  // their block too, down to 0.6 of --tap-lg (46 px, still >= 44 px), so the block can be 2 rows high.
  const TOOLS_FLOOR = 0.6;
  // Device widgets (group:*) do not zoom: their grid sizes the tiles to the block (lib/tilegrid).
  const fitsContent = (id: string): boolean | number =>
    id === 'tools' ? TOOLS_FLOOR : /^(home\.(energy|car)|agenda\.(next|countdowns)|advent\.today)$/.test(id);
  // The free grid (edit mode): blocks sit on a 48 x 30 CSS grid (whole cells: no fractional
  // positions, so text stays sharp). In edit mode every block gets a move handle (top) and a resize handle
  // (bottom right): drag with a finger or the mouse, or use the arrow keys on a focused handle. Blocks in the
  // way move aside live while dragging; the result is saved once on release.
  // Phones (< 768 px) ignore the grid: blocks follow each other in reading order (top to bottom, left to right).
  import { mdiArrowAll, mdiEyeOffOutline, mdiResizeBottomRight } from '@mdi/js';
  import type { Snippet } from 'svelte';
  import { t } from '../lib/i18n.svelte';
  import { COLS, ROWS, isGlobal, minSize, moveBlock, type Placed, type Rect } from '../lib/layout.svelte';

  let {
    placed,
    editing,
    names,
    cell,
    oncommit,
    canHide = () => false,
    onhide = () => {},
    locked = () => false,
    cols = COLS,
    rows = ROWS,
  }: {
    placed: Placed;
    /** Arrange mode: handles to move, resize and hide every block. */
    editing: boolean;
    names: (id: string) => string;
    cell: Snippet<[string]>;
    oncommit: (next: Placed) => void;
    canHide?: (id: string) => boolean;
    onhide?: (id: string) => void;
    /** Blocks without handles (e.g. the hint on an empty page; it is never stored). */
    locked?: (id: string) => boolean;
    /** Grid size (full screen: the page's own part of the grid, stretched over the screen). */
    cols?: number;
    rows?: number;
  } = $props();

  let grid = $state<HTMLElement | null>(null);
  let preview = $state<Placed | null>(null);
  let active = $state<string | null>(null);
  const shown = $derived(preview ?? placed);
  // DOM order = reading order for screen readers and the phone layout: the shared blocks (clock, weather, ...)
  // first, then the page, each top to bottom, left to right. On the big screen the grid places them anyway.
  const order = $derived(
    [...shown.entries()]
      .sort((a, b) => Number(isGlobal(b[0])) - Number(isGlobal(a[0])) || a[1][1] - b[1][1] || a[1][0] - b[1][0])
      .map(([id]) => id),
  );

  // The page tabs in their usual place (the top two rows) need a 44 px tab: on low screens two plain rows are
  // shorter than that and the bar lay over the page under it.
  const navTop = $derived(shown.get('nav')?.[1] === 0 && shown.get('nav')?.[3] === 2);

  type Drag = { id: string; mode: 'move' | 'resize'; pointer: number; cx: number; cy: number; start: Rect };
  let drag: Drag | null = null;

  /** Grid cell under a point (whole cells; the gap belongs to the cell on its right/bottom). */
  function cellAt(px: number, py: number): [number, number] {
    const r = grid!.getBoundingClientRect();
    const cs = getComputedStyle(grid!);
    const gx = parseFloat(cs.columnGap) || 0;
    const gy = parseFloat(cs.rowGap) || 0;
    const pl = parseFloat(cs.paddingLeft) || 0;
    const pt = parseFloat(cs.paddingTop) || 0;
    const w = (r.width - pl - (parseFloat(cs.paddingRight) || 0) - gx * (cols - 1)) / cols;
    const h = (r.height - pt - (parseFloat(cs.paddingBottom) || 0) - gy * (rows - 1)) / rows;
    return [Math.floor((px - r.left - pl + gx / 2) / (w + gx)), Math.floor((py - r.top - pt + gy / 2) / (h + gy))];
  }

  function target(d: Drag, dx: number, dy: number): Rect {
    const [x, y, w, h] = d.start;
    if (d.mode === 'move') return [Math.min(Math.max(x + dx, 0), cols - w), Math.min(Math.max(y + dy, 0), rows - h), w, h];
    const [mw, mh] = minSize(d.id);
    return [x, y, Math.min(Math.max(w + dx, mw), cols - x), Math.min(Math.max(h + dy, mh), rows - y)];
  }

  function down(e: PointerEvent, id: string, mode: Drag['mode']): void {
    if (e.button > 0 || !grid) return;
    e.preventDefault();
    const [cx, cy] = cellAt(e.clientX, e.clientY);
    drag = { id, mode, pointer: e.pointerId, cx, cy, start: placed.get(id)! };
    active = id;
    preview = placed;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  }
  function move(e: PointerEvent): void {
    if (!drag || e.pointerId !== drag.pointer) return;
    const [cx, cy] = cellAt(e.clientX, e.clientY);
    // Keep the last arrangement that works when the others would not fit.
    const next = moveBlock(placed, drag.id, target(drag, cx - drag.cx, cy - drag.cy));
    if (next) preview = next;
  }
  function stop(): void {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    drag = null;
    active = null;
  }
  function up(e: PointerEvent): void {
    if (!drag || e.pointerId !== drag.pointer) return;
    const next = preview;
    stop();
    preview = null;
    if (next && [...next].some(([id, r]) => String(placed.get(id)) !== String(r))) oncommit(next);
  }
  function cancel(): void {
    stop();
    preview = null;
  }

  const KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  function key(e: KeyboardEvent, id: string, mode: Drag['mode']): void {
    const k = KEYS[e.key];
    if (!k) return;
    e.preventDefault();
    const next = moveBlock(placed, id, target({ id, mode, pointer: -1, cx: 0, cy: 0, start: placed.get(id)! }, k[0], k[1]));
    if (next) oncommit(next);
  }
</script>

<div class="grid" class:editing class:navtop={navTop} bind:this={grid} style:--cols={cols} style:--rows={rows} style:--rest={rows - 2}>
  {#each order as id (id)}
    {@const r = shown.get(id)!}
    <div
      class="blk"
      class:active={active === id}
      data-block={id}
      style:grid-column="{r[0] + 1} / span {r[2]}"
      style:grid-row="{r[1] + 1} / span {r[3]}"
    >
      <!-- While arranging, the contents do not react (CSS below) and are `inert` too: out of the tab order and the
           accessibility tree, so the dimmed text is not read as live content. -->
      <div class="body" inert={editing && id !== 'nav' && id !== 'tools' && !locked(id)} use:fit={fitsContent(id)}>{@render cell(id)}</div>
      {#if editing && !locked(id)}
        <button type="button" class="gh move" onpointerdown={(e) => down(e, id, 'move')} onkeydown={(e) => key(e, id, 'move')}
          aria-label={t('layout.move', { name: names(id) })} title={t('layout.move', { name: names(id) })}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiArrowAll} fill="currentColor" /></svg>
        </button>
        <button type="button" class="gh size" onpointerdown={(e) => down(e, id, 'resize')} onkeydown={(e) => key(e, id, 'resize')}
          aria-label={t('layout.resize', { name: names(id) })} title={t('layout.resize', { name: names(id) })}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiResizeBottomRight} fill="currentColor" /></svg>
        </button>
        {#if canHide(id)}
          <!-- Top right: turn the widget off (it can be turned on again from "+" or Admin → General → Widgets). -->
          <button type="button" class="gh hide" onclick={() => onhide(id)}
            aria-label={t('layout.hide', { name: names(id) })} title={t('layout.hide', { name: names(id) })}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiEyeOffOutline} fill="currentColor" /></svg>
          </button>
        {/if}
      {/if}
    </div>
  {/each}
</div>

<style>
  .grid {
    height: 100vh;
    display: grid;
    grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
    grid-template-rows: repeat(var(--rows), minmax(0, 1fr));
    /* Blocks can sit ~10 px apart; one grid step is ~2.4rem. */
    gap: 0.6rem;
    padding: 1.6rem 1.8rem;
  }
  .grid.navtop {
    grid-template-rows: repeat(2, minmax(calc(var(--tap-sm) / 2), 1fr)) repeat(var(--rest), minmax(0, 1fr));
  }
  .blk {
    position: relative;
    min-width: 0;
    min-height: 0;
  }
  .body {
    height: 100%;
    min-height: 0;
    /* A block whose content does not fit scrolls by swipe (no scrollbar, see base.css), never clips. */
    overflow: auto;
    /* No container-type here: containment would trap the sheets (position: fixed) opened from a block.
       Components that scale with their block (clock, charts) set their own container. */
  }
  /* The tab bar may be a few px taller than its block (see App.svelte): show it, do not clip or scroll it. */
  .blk[data-block='nav'] .body {
    overflow: visible;
  }
  .editing .blk {
    outline: 0.15rem dashed color-mix(in srgb, var(--danger) 55%, transparent);
    outline-offset: 0.35rem;
    border-radius: var(--r-sm);
  }
  .editing .blk.active {
    z-index: 5;
    outline-style: solid;
    outline-color: var(--danger);
  }
  .gh {
    position: absolute;
    z-index: 6;
    /* 2.8rem = 45 px at 1920x1200 (>= 44); on the move handle an invisible ::before grows the hit area to 4.4rem
       (not on the resize handle: at the screen's bottom right it would scroll the page). */
    width: var(--tap-sm);
    height: var(--tap-sm);
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--danger);
    color: var(--paper);
    box-shadow: var(--shadow-sm);
    touch-action: none;
  }
  .move::before {
    content: '';
    position: absolute;
    inset: -0.8rem;
    border-radius: 50%;
  }
  .gh svg {
    width: 1.7rem;
    height: 1.7rem;
  }
  /* Corners, mostly outside the block (about 1.2rem over it) so they do not hide the first letters of a title:
     top left = move (the "+" / add buttons sit top right), bottom right = the usual resize corner. */
  .move {
    top: -1.5rem; /* the grid's top padding is 1.6rem: stays on screen */
    left: -1.7rem;
  }
  .size {
    right: -1.2rem;
    bottom: -1.2rem;
  }
  /* Hiding is not a drag: paper + ink, so it is not mistaken for the red handles. */
  /* Middle of the top edge, mostly outside the block: the top-right corner holds the block's own "+" button, and the
     corners belong to the neighbours' move / resize handles. */
  .hide {
    top: -1.5rem;
    left: calc(50% - var(--tap-sm) / 2);
    border: 0.15rem solid var(--ink);
    background: var(--paper);
    color: var(--ink);
  }
  /* While arranging, the widgets themselves do not react (a slip of the finger must not tick a chore). */
  /* The tabs (to arrange another page) and the lock / pencil / arrange buttons keep working. */
  .editing .blk:not([data-block='nav'], [data-block='tools']) .body {
    pointer-events: none;
    opacity: 0.45;
  }

  /* Phones: no grid, one block after the other. */
  @media (max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px) {
    .grid {
      display: block;
      height: auto;
      min-height: 100vh;
      /* Held sideways, the notch takes one side (viewport-fit=cover). */
      padding: 1rem max(1rem, env(safe-area-inset-right)) 7rem max(1rem, env(safe-area-inset-left));
    }
    .blk {
      margin-bottom: 1.2rem;
    }
    .body {
      height: auto;
      overflow: visible;
    }
    .editing .blk {
      outline: 0;
    }
    .blk {
      position: relative;
    }
    /* Phones cannot move or resize (reading order), but can hide a widget. */
    .gh:not(.hide) {
      display: none;
    }
    .hide {
      top: 0.4rem;
      left: auto;
      right: 0.4rem;
    }
  }
</style>
