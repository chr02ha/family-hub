<script lang="ts">
  // One device widget: lights, switches, scenes, thermostats, media players and sensors
  // (value or 24 h chart) chosen for THIS block. Edit mode, like the floor plans: "+" adds from HA, the pencil on an
  // item edits it (icon, name, value / chart, remove), the pencil in the title edits the widget (name, look, delete).
  import EmptyState from './EmptyState.svelte';
  import { mdiPencilOutline } from '@mdi/js';
  import { api } from '../lib/api';
  import { control, dash, displayName, loadDashboard, tapToggle, type DashBinding, type DeviceGroup } from '../lib/dashboard.svelte';
  import { openDevice, SHEET_KINDS } from '../lib/devicesheet.svelte';
  import { groupTitle } from '../lib/groups.svelte';
  import { reorderSubset } from '../lib/layout.svelte';
  import { ordered, sortable } from '../lib/sortable';
  import { app } from '../lib/store.svelte';
  import { t } from '../lib/i18n.svelte';
  import ClimateCard from './ClimateCard.svelte';
  import ClimateSheet from './ClimateSheet.svelte';
  import DevicePicker from './DevicePicker.svelte';
  import DeviceTile from './DeviceTile.svelte';
  import EntityChip from './EntityChip.svelte';
  import GroupSheet from './GroupSheet.svelte';
  import ItemEdit from './ItemEdit.svelte';
  import ItemSheet from './ItemSheet.svelte';
  import MdiIcon from './MdiIcon.svelte';
  import RichTile from './RichTile.svelte';
  import ScenesBar from './ScenesBar.svelte';
  import SheetFrame from './SheetFrame.svelte';
  import StatsBoard from './StatsBoard.svelte';
  import { arrangeTiles, pack, closeGaps, type Piece } from '../lib/tilegrid';

  let { group, ondim }: { group: DeviceGroup; ondim: (entityId: string) => void } = $props();

  let order = $state<number[] | null>(null);
  const items = $derived(dash.bindings.filter((b) => b.group_id === group.id));
  const allIds = $derived(items.map((b) => b.id));
  const list = $derived(ordered(items, order));
  const charts = $derived(list.filter((b) => b.display === 'chart'));
  const rest = $derived(list.filter((b) => b.display !== 'chart'));
  const scenes = $derived(rest.filter((b) => b.kind === 'scene' || b.kind === 'script'));
  const RICH = ['media_player', 'vacuum', 'camera', 'fan', 'valve'];
  const icons = $derived(group.style === 'icons');

  // One grid for every item but the scenes (the tiles fill their block). Wanted span per item: a
  // switch / light / sensor one cell, players / vacuums / charts two wide, thermostats and cameras two by two; the
  // item pencil can choose small (1 x 1), wide (2 x 1) or large (2 x 2). lib/tilegrid picks the columns and closes
  // the gaps; every tile then shows as much as its cell holds (container queries in the tiles).
  // Icon widgets: the chips are a row of their own; only their charts go into the grid under them.
  const cells = $derived(icons ? charts : list.filter((b) => b.kind !== 'scene' && b.kind !== 'script'));
  const ALL_LIGHTS = -1;
  const spanOf = (b: DashBinding): [number, number] => {
    if (b.size === 's') return [1, 1];
    if (b.size === 'w') return [2, 1];
    if (b.size === 'l') return [2, 2];
    if (b.display === 'chart') return [2, 1];
    if (b.kind === 'climate' || b.kind === 'camera') return [2, 2];
    if (b.kind === 'media_player' || b.kind === 'vacuum') return [2, 1];
    return [1, 1];
  };
  let room = $state({ w: 0, h: 0, rem: 16 });
  const phone = typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px)') : null;
  let isPhone = $state(phone?.matches ?? false);
  let chipRoom = $state({ w: 0, h: 0, rem: 16 });
  const measure = (el: HTMLElement, which: 'grid' | 'chips' = 'grid'): { destroy: () => void } => {
    const ro = new ResizeObserver(() => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      // the grid itself, without the scroll it may have: its box is set by the block, not by its content
      const r = { w: el.clientWidth, h: el.clientHeight, rem };
      if (which === 'grid') room = r;
      else chipRoom = r;
    });
    ro.observe(el);
    const ph = (): void => void (isPhone = phone?.matches ?? false);
    phone?.addEventListener('change', ph);
    return { destroy: () => (ro.disconnect(), phone?.removeEventListener('change', ph)) };
  };
  const GAP = 1.2;
  const grid = $derived.by(() => {
    const pieces: Piece[] = cells.map((b) => {
      const [w, h] = spanOf(b);
      return { id: b.id, w, h };
    });
    if (allTile) pieces.push({ id: ALL_LIGHTS, w: 1, h: 1 });
    const gap = GAP * room.rem;
    if (isPhone) {
      const spots = pack(pieces, 2);
      const rows = spots.reduce((m, x) => Math.max(m, x.y + x.h), 0);
      return { cols: 2, rows, spots: closeGaps(spots, 2, rows), scroll: true };
    }
    if (room.w <= 0) return { cols: 1, rows: 0, spots: [], scroll: false };
    return arrangeTiles(pieces, { width: room.w, height: room.h, gap, minW: (room.rem < 14 ? 7.8 : 6.4) * room.rem, /* small walls: wider cells, so names stay readable */ minH: 3.6 * room.rem, aspect: 1.4 });
  });
  const spotOf = (id: number) => grid.spots.find((x) => x.id === id);

  // Icon rows: the chips grow with the block (circle, icon, value; the name keeps its size), on as many
  // rows as give the biggest circles; down to 0.65 (a 46 px circle) before they wrap and scroll. With charts under
  // them the chips keep a natural height (the charts take the rest).
  const CHIP_W = 7.4;
  const CHIP_D = 4.4;
  const CHIP_CAP = 3.2;
  const chipK = $derived.by((): number => {
    const n = rest.length + (lightsInRow ? 1 : 0);
    const { w, h, rem } = chipRoom;
    if (!n || w <= 0 || isPhone) return 1;
    const gap = 0.6 * rem;
    let best = 0;
    for (let r = 1; r <= n; r++) {
      const c = Math.ceil(n / r);
      const kw = (w - (c - 1) * gap) / (c * CHIP_W * rem);
      const kh = charts.length || h <= 0 ? 1.3 : ((h - (r - 1) * gap) / r - CHIP_CAP * rem) / (CHIP_D * rem);
      best = Math.max(best, Math.min(kw, kh));
    }
    return Math.round(Math.max(0.65, Math.min(2.4, best)) * 100) / 100;
  });

  let picking = $state(false);
  let editing = $state(false);
  let editItem = $state<DashBinding | null>(null);
  let climateId = $state<string | null>(null);

  function more(id: string): void {
    const e = dash.entities[id];
    if (e?.kind === 'light' && e.dimmable) ondim(id);
    else if (e?.kind === 'climate') climateId = id;
    else if (SHEET_KINDS.includes(e?.kind ?? '')) openDevice(id);
    else tapToggle(id);
  }
  // bindings-order lists every item of this widget: a dragged section keeps its slots inside the full order.
  const live = (ids: number[]): void => {
    order = reorderSubset(allIds, ids);
  };
  async function saveOrder(ids: number[]): Promise<void> {
    try {
      await api('/admin/bindings-order', { method: 'PUT', body: { ids: reorderSubset(allIds, ids) } });
      await loadDashboard();
    } catch {
      /* reload shows the last saved order */
    } finally {
      order = null;
    }
  }
  const edit = (b: DashBinding): void => {
    editItem = b;
  };
  // "All lights" in a widget with two or more lights: any on -> all off, else all on (each light through
  // the same allowlisted control call as its own tile).
  const lights = $derived(items.filter((b) => b.kind === 'light' && b.display !== 'chart'));
  // Icon rows without a name keep the button at the end of the row (a header would push the chips out of a 2-row bar).
  // An unnamed tile widget has no header (the button would be a lone circle above the tiles): there it is the last
  // tile instead.
  const lightsInHeader = $derived(lights.length > 1 && !app.editing && !!group.name);
  const lightsInRow = $derived(lights.length > 1 && !app.editing && !lightsInHeader);
  // In a tile widget the button is the last tile; in an icon widget the last chip.
  const allTile = $derived(lightsInRow && !icons);
  const anyOn = $derived(lights.some((b) => dash.entities[b.entity_id]?.state === 'on'));
  function allLights(): void {
    const service = anyOn ? 'light.turn_off' : 'light.turn_on';
    for (const b of lights) {
      const e = dash.entities[b.entity_id];
      if (!e || e.state === 'unavailable' || e.state === (anyOn ? 'off' : 'on')) continue;
      void control(service, b.entity_id, {}, (x) => (x.state = anyOn ? 'off' : 'on'));
    }
  }
</script>

<section class="group" class:editing={app.editing} data-group={group.id}>
  {#if group.name || app.editing || lightsInHeader}
    <header>
      {#if group.name || app.editing}<h2 class="block-title" class:auto={!group.name}>{groupTitle(group)}</h2>{:else}<span class="spacer"></span>{/if}
      {#if lightsInHeader}
        <button type="button" class="round alllights" class:on={anyOn} aria-pressed={anyOn} onclick={allLights}
          aria-label={anyOn ? t('groups.allOff') : t('groups.allOn')} title={anyOn ? t('groups.allOff') : t('groups.allOn')}>
          <MdiIcon icon="mdi:lightbulb-group" size="1.9rem" />
        </button>
      {/if}
      {#if app.editing}
        <button type="button" class="round" onclick={() => (editing = true)} aria-label={t('groups.editNamed', { name: groupTitle(group) })} title={t('groups.edit')}>
          <svg class="pi" viewBox="0 0 24 24" aria-hidden="true"><path d={mdiPencilOutline} fill="currentColor" /></svg>
        </button>
        <button type="button" class="round" onclick={() => (picking = true)} aria-label={t('groups.addTo', { name: groupTitle(group) })} title={t('groups.add')}>
          <MdiIcon icon="mdi:plus" size="2rem" />
        </button>
      {/if}
    </header>
  {/if}

  <div class="content">
    {#if items.length === 0}
      {#if app.editing}
      <div class="hint">
        <p>{t(app.editing ? 'groups.emptyEdit' : 'groups.empty')}</p>
        {#if app.editing}<button type="button" class="fh-btn primary" onclick={() => (picking = true)}>{t('groups.add')}</button>{/if}
      </div>
      {:else}
        <EmptyState text={t('groups.empty')} icon="mdi:view-grid-outline" action onadd={() => (picking = true)} />
      {/if}
    {:else}
      {#if icons && rest.length}
        <div class="chips" class:grow={!charts.length} style:--k={chipK} use:measure={'chips'} use:sortable={{ enabled: app.editing, ids: rest.map((d) => d.id), onchange: live, ondrop: saveOrder }}>
          {#each rest as b (b.id)}<EntityChip binding={b} onmore={more} onedit={edit} />{/each}
          {#if lightsInRow}
            <button type="button" class="round alllights inrow" class:on={anyOn} aria-pressed={anyOn} onclick={allLights}
              aria-label={anyOn ? t('groups.allOff') : t('groups.allOn')} title={anyOn ? t('groups.allOff') : t('groups.allOn')}>
              <MdiIcon icon="mdi:lightbulb-group" size="1.9rem" />
            </button>
          {/if}
        </div>
      {:else if !icons && scenes.length}<ScenesBar {scenes} onorder={live} onsave={saveOrder} onedit={edit} fill={scenes.length === list.length} />{/if}
      {#if cells.length || allTile}
        <!-- A grid that has to scroll (too many items for the block) can be reached by keyboard to scroll it (axe). -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div
          class="tgrid"
          class:scroll={grid.scroll}
          tabindex={grid.scroll ? 0 : undefined}
          role={grid.scroll ? 'region' : undefined}
          aria-label={grid.scroll ? groupTitle(group) : undefined}
          style:--cols={grid.cols}
          style:--rows={grid.rows}
          use:measure
          use:sortable={{ enabled: app.editing, ids: cells.map((d) => d.id), onchange: live, ondrop: saveOrder }}
        >
          {#each cells as b (b.id)}
            {@const at = spotOf(b.id)}
            {#if at}
              <div class="slot cell" data-sort-id={b.id} style:grid-column="{at.x + 1} / span {at.w}" style:grid-row="{at.y + 1} / span {at.h}">
                {#if b.display === 'chart'}
                  <StatsBoard layout="cell" ids={[b.id]} all={allIds} onedit={() => edit(b)} />
                {:else if b.kind === 'climate'}<ClimateCard binding={b} />
                {:else if RICH.includes(b.kind ?? '')}<RichTile binding={b} />
                {:else}<DeviceTile binding={b} {ondim} />{/if}
                {#if app.editing}
                  <button type="button" class="sort-handle tilehandle" class:low={b.display === 'chart'} data-sort-handle aria-label={t('edit.drag', { name: displayName(b) })}>⠿</button>
                  {#if b.display !== 'chart'}<ItemEdit name={displayName(b)} onclick={() => edit(b)} cover />{/if}
                {/if}
              </div>
            {/if}
          {/each}
          {#if allTile && spotOf(ALL_LIGHTS)}
            {@const at = spotOf(ALL_LIGHTS)!}
            <div class="slot cell" style:grid-column="{at.x + 1} / span {at.w}" style:grid-row="{at.y + 1} / span {at.h}">
              <button type="button" class="alltile" class:on={anyOn} aria-pressed={anyOn} onclick={allLights}>
                <MdiIcon icon="mdi:lightbulb-group" size="2.2rem" />
                <span class="atname">{anyOn ? t('groups.allOff') : t('groups.allOn')}</span>
              </button>
            </div>
          {/if}
        </div>
      {/if}
    {/if}
  </div>
</section>

{#if picking}
  <SheetFrame label={t('groups.addTo', { name: groupTitle(group) })} onclose={() => (picking = false)} wide close={false}>
    <DevicePicker {group} ondone={() => (picking = false)} />
  </SheetFrame>
{/if}
{#if editing}<GroupSheet {group} onclose={() => (editing = false)} />{/if}
{#if editItem}<ItemSheet binding={editItem} onclose={() => (editItem = null)} />{/if}
{#if climateId}<ClimateSheet entityId={climateId} onclose={() => (climateId = null)} />{/if}

<style>
  .group {
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
  }
  header {
    flex: none;
    min-height: var(--tap);
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }
  h2 {
    flex: 1;
  }
  /* The title shrinks a little in a narrow widget before it is cut. */
  header {
    container-type: inline-size;
  }
  header h2 {
    font-size: clamp(var(--fs-md), 13cqi, var(--fs-xl));
  }
  h2.auto {
    color: var(--ink-soft);
    font-weight: 600;
  }
  .round {
    flex: none;
    width: var(--tap);
    height: var(--tap);
    display: grid;
    place-items: center;
    padding: 0;
    border: 0.12rem solid var(--rule);
    border-radius: 50%;
    background: var(--paper);
    color: var(--ink);
  }
  .pi {
    width: 1.6rem;
    height: 1.6rem;
  }
  .content {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 1.2rem;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    align-content: flex-start;
    gap: 0.6rem;
    /* Room for the ring around a lit chip: the block scrolls, so it would cut it at the edge. */
    padding: 0.4rem 0;
  }
  /* Alone in the widget: the row takes the block, the chips are centred in it at their grown size (--k). */
  .chips.grow {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
    justify-content: center;
    align-content: safe center;
  }
  .slot {
    position: relative;
    display: grid;
    min-width: 0;
  }
  /* "All lights" as the last tile of a widget without a title (same size and shape as a device tile). */
  .alltile {
    height: 100%;
    min-height: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    align-items: flex-start;
    gap: var(--sp-2);
    padding: 1.4rem 1.5rem;
    border: 0.15rem dashed color-mix(in srgb, var(--ink) 25%, transparent);
    border-radius: var(--r-md);
    background: transparent;
    color: var(--ink);
    font: inherit;
    text-align: left;
  }
  .alltile.on {
    border-style: solid;
    background: var(--lit);
    color: var(--on-lit);
  }
  .atname {
    font-size: var(--fs-md);
    font-weight: 700;
  }
  .tilehandle {
    z-index: 3; /* above the item's edit cover */
    position: absolute;
    top: 0.6rem;
    right: 0.6rem;
  }
  /* A chart keeps its pencil in its title row (top right): its grip sits bottom left, over the chart line. */
  .tilehandle.low {
    top: auto;
    right: auto;
    bottom: 0.6rem;
    left: 0.6rem;
  }
  .tgrid {
    flex: 1 1 0;
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
    grid-template-rows: repeat(var(--rows), minmax(0, 1fr));
    gap: 1.2rem;
  }
  /* More items than the smallest cells hold: rows of that size, the grid scrolls (lib/tilegrid). */
  .tgrid.scroll {
    grid-template-rows: repeat(var(--rows), 4.4rem);
    overflow-y: auto;
  }
  /* Each cell is a size container: the tile inside shows as much as its cell holds (small / normal / large). */
  .cell {
    container-type: size;
    min-height: 0;
  }
  .cell > :global(*:first-child) {
    height: 100%;
    min-height: 0;
  }
  .hint {
    flex: 1;
    min-height: 8rem;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 1rem;
    padding: 1.4rem;
    border: 0.14rem dashed var(--rule);
    border-radius: var(--r-md);
    color: var(--ink-soft);
    text-align: center;
  }
  .hint p {
    margin: 0;
    font-size: var(--fs-md);
  }
  @media (max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px) {
    .tgrid {
      flex: none;
      grid-template-rows: none;
      grid-auto-rows: 11rem;
    }
    .tgrid.scroll,
    .chips.grow {
      flex: none;
      overflow-y: visible;
    }
    /* Room for a two-line name ("Deye Three phase ...") above the value. */
    .tgrid.scroll {
      grid-template-rows: repeat(var(--rows), 6rem);
    }
  }
  .spacer {
    flex: 1;
  }
  .alllights.inrow {
    align-self: center;
    margin-left: auto;
  }
  .alllights.on {
    border-color: var(--lit);
    background: var(--lit);
    color: var(--on-lit);
  }
  /* "All lights" in a low cell: icon beside the words (last: a container query adds no specificity). */
  @container (max-height: 7.4rem) {
    .alltile {
      flex-direction: row;
      align-items: center;
      justify-content: flex-start;
      padding: 0.6rem 1rem;
    }
  }
</style>
