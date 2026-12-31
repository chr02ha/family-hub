// Free grid layout (edit mode): every block on screen is a rectangle on a 48 x 30 grid. Global blocks (clock,
// weather, ...) keep one place on every page; page blocks belong to one page. Stored as the `layout` setting (shared by every screen, validated by server/layout.ts); blocks
// without a stored place get the built-in default. Overlaps are resolved here: the block being moved wins,
// the others go to the nearest free place (shrinking down to their minimum size if needed).
import { api } from './api';
import { app } from './store.svelte';
import { dash } from './dashboard.svelte';

export const COLS = 48;
export const ROWS = 30;
export type Rect = [number, number, number, number]; // x, y, w, h in cells
export type Placed = Map<string, Rect>;
export interface Layout {
  global: Record<string, Rect>;
  pages: Partial<Record<string, Record<string, Rect>>>;
  /** Widgets turned off: `global` (clock, weather, alerts) or per page (its own blocks). */
  off?: Partial<Record<string, string[]>>;
  /** Blocks of other pages shown on a page too (same data, one more place). */
  add?: Partial<Record<string, string[]>>;
}

export const GLOBAL_IDS = ['clock', 'weather', 'quote', 'alerts', 'nav', 'tools'] as const;
/** Global widgets that can be turned off (the quote has its own setting, quote_enabled). Never the tabs or the tools. */
export const HIDEABLE_GLOBAL = ['clock', 'weather', 'alerts'] as const;
export const isGlobal = (id: string): boolean => (GLOBAL_IDS as readonly string[]).includes(id);

/** Smallest useful size of a block (cells): below it the content no longer works. */
export function minSize(id: string): [number, number] {
  // Widgets can be made small; device widgets, energy, car, countdowns and next up zoom their
  // content to fit (lib/fit.ts), plan icons scale with the plan, lists scroll.
  // In cells of the 48 x 30 grid (one cell ~1.6rem high at 1920x1200; two cells hold the page tabs).
  if (id.startsWith('plan:')) return [4, 4];
  if (id.startsWith('group:')) return [2, 2];
  const m: Record<string, [number, number]> = {
    clock: [4, 2], weather: [4, 2], quote: [4, 2], alerts: [4, 2], nav: [8, 2], tools: [6, 2],
    'family.members': [6, 6], 'family.shared': [4, 4],
    'agenda.next': [4, 2], 'agenda.countdowns': [4, 2], 'agenda.columns': [6, 6],
    'notes.shopping': [4, 4], 'notes.postits': [4, 4],
    photo: [4, 4],
    'advent.calendar': [10, 8], 'advent.today': [4, 2],
    'home.devices': [2, 2], 'home.scenes': [4, 2], 'home.climates': [6, 4], 'home.stats': [4, 4],
    'home.energy': [4, 4], 'home.car': [4, 2],
  };
  return m[id] ?? [2, 2];
}

// The default: a 12-column side (clock, weather with its forecast strip, thought, alerts,
// lock + pencil), the page tabs on top, the page below them.
const DEFAULT_GLOBAL: Record<string, Rect> = {
  clock: [0, 0, 12, 4], weather: [0, 4, 12, 10], quote: [0, 14, 12, 7], alerts: [0, 21, 12, 5], tools: [0, 26, 12, 4], nav: [12, 0, 36, 2],
};
const AREA: Rect = [12, 2, 36, 28];

function defaultPage(page: string, ids: string[]): Record<string, Rect> {
  const [ax, ay, aw, ah] = AREA;
  // A custom page: its blocks share the area in a simple grid (2 = side by side, 3-4 = 2x2...). Without this, blocks
  // added through the API or a restore (no rects) would all want the whole area and only the first one would show.
  if (!['family', 'agenda', 'notes', 'home', 'advent'].includes(page)) {
    const n = ids.length;
    if (n === 0) return {};
    const cols = Math.min(n, Math.ceil(Math.sqrt(n)) + (n === 2 ? 1 : 0));
    const rows = Math.ceil(n / cols);
    const out: Record<string, Rect> = {};
    ids.forEach((id, i) => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const x0 = Math.floor((aw * c) / cols);
      const y0 = Math.floor((ah * r) / rows);
      // The last block of a short last row takes what is left of it.
      const x1 = r === rows - 1 && i === n - 1 ? aw : Math.floor((aw * (c + 1)) / cols);
      out[id] = [ax + x0, ay + y0, x1 - x0, Math.floor((ah * (r + 1)) / rows) - y0];
    });
    return out;
  }
  const has = (id: string): boolean => ids.includes(id);
  if (page === 'family') return has('family.shared') ? { 'family.members': [ax, ay, aw - 8, ah], 'family.shared': [ax + aw - 8, ay, 8, ah] } : { 'family.members': AREA };
  if (page === 'agenda') return { 'agenda.next': [ax, ay, 24, 10], 'agenda.countdowns': [ax + 24, ay, 12, 10], 'agenda.columns': [ax, ay + 10, aw, ah - 10] };
  if (page === 'advent') return ids.includes('advent.today') ? { 'advent.calendar': [ax, ay, aw - 10, ah], 'advent.today': [ax + aw - 10, ay, 10, 6] } : { 'advent.calendar': AREA };
  if (page === 'notes') return { 'notes.shopping': [ax, ay, 16, ah], 'notes.postits': [ax + 16, ay, aw - 16, ah] };
  // home: device widgets + floor plans. Bars (scenes only, or icon rows) on top, charts at the bottom,
  // thermostat-only widgets on the right, the rest share the middle with the plans.
  const out: Record<string, Rect> = {};
  const kindOf = (id: string): 'bar' | 'chart' | 'side' | 'main' | 'plan' => {
    if (id.startsWith('plan:')) return 'plan';
    if (id.startsWith('home.')) return 'side'; // energy, car
    const g = dash.groups.find((x) => `group:${x.id}` === id);
    const items = g ? dash.bindings.filter((b) => b.group_id === g.id) : [];
    if (g?.style === 'icons' || (items.length && items.every((b) => b.kind === 'scene' || b.kind === 'script'))) return 'bar';
    if (items.length && items.every((b) => b.display === 'chart')) return 'chart';
    if (items.length && items.every((b) => b.kind === 'climate')) return 'side';
    return 'main';
  };
  const of = (k: string) => ids.filter((id) => kindOf(id) === k);
  let top = ay;
  let bottom = ay + ah;
  // A named bar has a title row above its buttons: it needs more rows, or the buttons are cut.
  for (const id of of('bar')) {
    if (bottom - top <= 12) continue;
    const h = dash.groups.find((x) => `group:${x.id}` === id)?.name ? 6 : 4;
    out[id] = [ax, top, aw, h];
    top += h;
  }
  for (const id of of('chart')) if (bottom - top > 12) (bottom -= 8), (out[id] = [ax, bottom, aw, 8]);
  const side = of('side');
  const sideW = side.length ? 12 : 0;
  side.forEach((id, i) => {
    const h = Math.floor((bottom - top) / side.length);
    out[id] = [ax + aw - sideW, top + i * h, sideW, i === side.length - 1 ? bottom - top - i * h : h];
  });
  // Two or more floor plans next to device widgets share one column, one above the other: a plan is wider than
  // tall, and side by side they squeezed every column until the names were cut.
  const plans = of('plan');
  const mains = of('main');
  const stack = plans.length > 1 && mains.length > 0;
  const columns: string[][] = [...(stack ? [plans] : plans.map((id) => [id])), ...mains.map((id) => [id])];
  const w = columns.length ? Math.max(6, Math.floor((aw - sideW) / columns.length)) : 0;
  columns.forEach((column, i) => {
    const x = ax + Math.min(i * w, aw - sideW - w);
    const width = i === columns.length - 1 ? ax + aw - sideW - x : w;
    const h = Math.floor((bottom - top) / column.length);
    column.forEach((id, j) => {
      out[id] = [x, top + j * h, width, j === column.length - 1 ? bottom - top - j * h : h];
    });
  });
  return out;
}

// ------------------------------------------------------------------ placement

class Grid {
  cells = new Uint8Array(COLS * ROWS);
  free([x, y, w, h]: Rect): boolean {
    if (x < 0 || y < 0 || x + w > COLS || y + h > ROWS) return false;
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (this.cells[j * COLS + i]) return false;
    return true;
  }
  take([x, y, w, h]: Rect): void {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.cells[j * COLS + i] = 1;
  }
}

/** Nearest free place for a w x h block (Manhattan distance from the wanted corner), or null. */
function nearest(g: Grid, [x, y, w, h]: Rect): Rect | null {
  let best: Rect | null = null;
  let bestD = Infinity;
  for (let j = 0; j + h <= ROWS; j++)
    for (let i = 0; i + w <= COLS; i++) {
      const d = Math.abs(i - x) + Math.abs(j - y);
      if (d < bestD && g.free([i, j, w, h])) {
        bestD = d;
        best = [i, j, w, h];
      }
    }
  return best;
}

const clampRect = ([x, y, w, h]: Rect): Rect => {
  const cw = Math.min(Math.max(w, 1), COLS);
  const ch = Math.min(Math.max(h, 1), ROWS);
  return [Math.min(Math.max(x, 0), COLS - cw), Math.min(Math.max(y, 0), ROWS - ch), cw, ch];
};

/** Places blocks in priority order: wanted place, else nearest free one, else smaller (down to the minimum). */
export function place(items: Array<{ id: string; want: Rect }>): { placed: Placed; missing: string[] } {
  const g = new Grid();
  const placed: Placed = new Map();
  const missing: string[] = [];
  for (const { id, want } of items) {
    const r = clampRect(want);
    let got: Rect | null = g.free(r) ? r : nearest(g, r);
    if (!got) {
      const [mw, mh] = minSize(id);
      // Shrink the longer side first, keeping the block as close to its wanted size as possible.
      for (let w = r[2], h = r[3]; !got && (w > mw || h > mh); ) {
        if ((w >= h || h <= mh) && w > mw) w--;
        else h--;
        got = nearest(g, [r[0], r[1], w, h]);
      }
    }
    if (got) {
      g.take(got);
      placed.set(id, got);
    } else missing.push(id);
  }
  return { placed, missing };
}

/** Grows blocks into the free cells of `region` (one row / column at a time, longest shared edge first) so a
 *  turned-off widget's space is used by its neighbours instead of staying empty. `fixed` blocks never grow. */
export function fill(placed: Placed, region: Rect[], fixed: (id: string) => boolean = () => false): Placed {
  const out: Placed = new Map([...placed].map(([k, r]) => [k, [...r] as Rect]));
  const inRegion = new Uint8Array(COLS * ROWS);
  for (const [x, y, w, h] of region) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (i < COLS && j < ROWS) inRegion[j * COLS + i] = 1;
  const taken = (): Uint8Array => {
    const c = new Uint8Array(COLS * ROWS);
    for (const [x, y, w, h] of out.values()) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) c[j * COLS + i] = 1;
    return c;
  };
  const okStrip = (c: Uint8Array, x: number, y: number, w: number, h: number): boolean => {
    if (x < 0 || y < 0 || x + w > COLS || y + h > ROWS) return false;
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (c[j * COLS + i] || !inRegion[j * COLS + i]) return false;
    return true;
  };
  for (let changed = true, guard = 0; changed && guard < 200; guard++) {
    changed = false;
    // Longest edge first: a block that fully borders the gap takes it before a corner neighbour nibbles at it.
    const ids = [...out.keys()].filter((id) => !fixed(id)).sort((a, b) => Math.max(out.get(b)![2], out.get(b)![3]) - Math.max(out.get(a)![2], out.get(a)![3]));
    for (const id of ids) {
      const r = out.get(id)!;
      const c = taken();
      const [x, y, w, h] = r;
      if (okStrip(c, x + w, y, 1, h)) r[2]++;
      else if (okStrip(c, x - 1, y, 1, h)) (r[0]--, r[2]++);
      else if (okStrip(c, x, y + h, w, 1)) r[3]++;
      else if (okStrip(c, x, y - 1, w, 1)) (r[1]--, r[3]++);
      else continue;
      changed = true;
    }
  }
  return out;
}

/** Page blocks shown on `page`: its own available ones minus those turned off, plus the ones added from other pages. */
export function pageBlocks(layout: Layout | null, page: string, own: string[], addable: (id: string) => boolean): string[] {
  const off = new Set(layout?.off?.[page] ?? []);
  return [...own.filter((id) => !off.has(id)), ...(layout?.add?.[page] ?? []).filter((id) => addable(id) && !own.includes(id))];
}

/** Global blocks shown on every page (minus the ones turned off). */
export function globalBlocks(layout: Layout | null, quote: boolean): string[] {
  const off = new Set(layout?.off?.global ?? []);
  return GLOBAL_IDS.filter((id) => !off.has(id) && (id !== 'quote' || quote));
}

/** The layout with `id` turned off on `page` (global ids: everywhere); its neighbours grow into the space. */
export function hideBlock(layout: Layout | null, page: string, id: string, current: Placed, native: boolean): Layout {
  const base: Layout = { global: { ...(layout?.global ?? {}) }, pages: { ...(layout?.pages ?? {}) }, off: { ...(layout?.off ?? {}) }, add: { ...(layout?.add ?? {}) } };
  const freed = current.get(id);
  const rest: Placed = new Map([...current].filter(([k]) => k !== id));
  // A global block is on every page: only other global blocks take its room, so every page stays consistent.
  // A page block's room goes only to this page's blocks (a grown global block would change every page).
  const fixed = isGlobal(id) ? (k: string) => !isGlobal(k) || k === 'nav' || k === 'tools' : (k: string) => isGlobal(k);
  const grown = freed ? fill(rest, [freed], fixed) : rest;
  // The thought of the day is switched by `quote_enabled` (the caller), never by the off list.
  if (id === 'quote') {
    /* nothing to record */
  } else if (isGlobal(id)) base.off!.global = [...new Set([...(base.off!.global ?? []), id])];
  else if (native) base.off![page] = [...new Set([...(base.off![page] ?? []), id])];
  else base.add![page] = (base.add![page] ?? []).filter((k) => k !== id);
  const own = { ...(base.pages[page] ?? {}) };
  delete own[id];
  base.pages[page] = own;
  return withPlaced(base, page, grown);
}

/** The layout with `id` shown on `page` again (or added from another page), in a free spot or in half of the biggest block. */
export function showBlock(layout: Layout | null, page: string, id: string, current: Placed, native: boolean): Layout {
  const base: Layout = { global: { ...(layout?.global ?? {}) }, pages: { ...(layout?.pages ?? {}) }, off: { ...(layout?.off ?? {}) }, add: { ...(layout?.add ?? {}) } };
  if (id === 'quote') {
    /* switched by quote_enabled */
  } else if (isGlobal(id)) base.off!.global = (base.off!.global ?? []).filter((k) => k !== id);
  else if (native) base.off![page] = (base.off![page] ?? []).filter((k) => k !== id);
  else base.add![page] = [...new Set([...(base.add![page] ?? []), id])];
  const [mw, mh] = minSize(id);
  const g = new Grid();
  for (const r of current.values()) g.take(r);
  let spot = nearest(g, [AREA[0], AREA[1], mw, mh]);
  const next: Placed = new Map(current);
  if (spot) {
    // Grow the new block over the free cells around it.
    next.set(id, spot);
    const grown = fill(next, [[0, 0, COLS, ROWS]], (k) => k !== id);
    spot = grown.get(id)!;
  } else {
    // No room: the biggest page block gives up half of its longer side.
    const [bigId, big] = [...current].filter(([k]) => !isGlobal(k)).sort((a, b) => b[1][2] * b[1][3] - a[1][2] * a[1][3])[0] ?? [];
    if (!bigId || !big) return base;
    const [x, y, w, h] = big;
    if (w >= h) {
      const half = Math.floor(w / 2);
      next.set(bigId, [x, y, w - half, h]);
      spot = [x + w - half, y, half, h];
    } else {
      const half = Math.floor(h / 2);
      next.set(bigId, [x, y, w, h - half]);
      spot = [x, y + h - half, w, half];
    }
  }
  next.set(id, spot);
  return withPlaced(base, page, next);
}

/** Where every visible block of `page` goes, from the stored layout (or the default). */
export function arrange(layout: Layout | null, page: string, pageIds: string[], globalIds: string[]): Placed {
  const defs = defaultPage(page, pageIds);
  const stored = layout?.pages[page] ?? {};
  // Nothing placed by hand on this page yet: the default, grown over the room left by widgets that are off.
  if (!pageIds.some((id) => stored[id])) {
    const items = [
      ...globalIds.map((id) => ({ id, want: layout?.global[id] ?? DEFAULT_GLOBAL[id]! })),
      ...pageIds.map((id) => ({ id, want: defs[id] ?? AREA })),
    ];
    const { placed } = place(items);
    return fill(placed, [AREA], (k) => isGlobal(k));
  }
  const items = [
    ...globalIds.map((id) => ({ id, want: layout?.global[id] ?? DEFAULT_GLOBAL[id]! })),
    // Blocks the family already placed keep priority over new ones (e.g. a plan imported later).
    ...pageIds.filter((id) => stored[id]).map((id) => ({ id, want: stored[id]! })),
    ...pageIds.filter((id) => !stored[id]).map((id) => ({ id, want: defs[id] ?? AREA })),
  ];
  const first = place(items);
  if (!first.missing.length) return first.placed;
  // Does not fit any more (e.g. many new blocks): fall back to the default for this page's blocks.
  return place([...items.slice(0, globalIds.length), ...pageIds.map((id) => ({ id, want: defs[id] ?? AREA }))]).placed;
}

/** `id` goes to `rect`; everything it covers moves aside. Null when the others cannot fit. */
export function moveBlock(current: Placed, id: string, rect: Rect): Placed | null {
  const order = [...current.keys()].filter((k) => k !== id);
  const { placed, missing } = place([{ id, want: rect }, ...order.map((k) => ({ id: k, want: current.get(k)! }))]);
  return missing.length ? null : placed;
}

/** The stored layout after a move on `page`: global blocks for every page, page blocks for this one. */
export function withPlaced(layout: Layout | null, page: string, placed: Placed): Layout {
  const global: Record<string, Rect> = { ...(layout?.global ?? {}) };
  const own: Record<string, Rect> = { ...(layout?.pages[page] ?? {}) };
  for (const [id, r] of placed) (isGlobal(id) ? global : own)[id] = r;
  const out: Layout = { global, pages: { ...(layout?.pages ?? {}), [page]: own } };
  // Only non-empty lists travel (the server keeps the shape small and exact).
  const lists = (m: Partial<Record<string, string[]>> | undefined) => Object.fromEntries(Object.entries(m ?? {}).filter(([, v]) => v && v.length));
  const off = lists(layout?.off);
  const add = lists(layout?.add);
  if (Object.keys(off).length) out.off = off;
  if (Object.keys(add).length) out.add = add;
  return out;
}

/** SECURITY: only a UI shortcut; the server needs the admin session (edit mode) and validates the grid. */
export async function saveLayout(layout: Layout | null): Promise<boolean> {
  const before = app.settings.layout;
  app.settings.layout = layout;
  try {
    await api('/settings', { method: 'PUT', body: { layout } });
    return true;
  } catch {
    app.settings.layout = before;
    return false;
  }
}

/** New order of a subset inside the full list: the subset's slots are refilled in the new order. */
export function reorderSubset<I>(full: I[], subset: I[]): I[] {
  const set = new Set(subset);
  let k = 0;
  return full.map((x) => (set.has(x) ? subset[k++]! : x));
}
