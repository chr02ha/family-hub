// Free grid layout of the dashboard (edit mode): every block on screen has a
// rectangle [x, y, w, h] in grid cells. Global blocks (clock, weather, ...) keep one position on every page;
// page blocks belong to one page. The browser resolves overlaps; the server only checks the shape.
// SECURITY: untrusted input from an admin session; known ids only (no prototype keys), integers inside
// the grid, bounded size. No personal data (block ids and numbers only).

// Layouts stored on the older 24 x 15 grid are doubled by migration 18; an older backup is doubled when restored
// (scaleLayout).
export const GRID_COLS = 48;
export const GRID_ROWS = 30;
/** The older grid had half the cells each way. */
export const OLD_GRID_FACTOR = 2;
const MAX_BLOCKS_PER_PAGE = 40;

export const GLOBAL_BLOCKS = ['clock', 'weather', 'quote', 'alerts', 'nav', 'tools'] as const;
export const PAGES = ['family', 'agenda', 'notes', 'home', 'advent'] as const;
export const PAGE_BLOCKS: Record<(typeof PAGES)[number], readonly string[]> = {
  // `family.presence` (who is home) is a removed widget; still accepted so an older saved layout validates (the
  // browser never shows it).
  family: ['family.members', 'family.shared', 'family.presence'],
  agenda: ['agenda.next', 'agenda.countdowns', 'agenda.columns'],
  notes: ['notes.shopping', 'notes.postits'],
  // Advent calendar: the doors, and a small "today's door" card for other pages.
  advent: ['advent.calendar', 'advent.today'],
  // home.appliances / home.batteries are removed widgets; still accepted so an older saved layout validates (the
  // browser never shows them).
  home: ['home.devices', 'home.scenes', 'home.climates', 'home.stats', 'home.energy', 'home.car', 'home.appliances', 'home.batteries'],
};
/** Widgets that belong to no page: placed only where the family adds them (`add` of any page). `photo` =
 *  the photo frame as a widget. */
export const FREE_BLOCKS = ['photo'] as const;
const isFree = (id: string): boolean => (FREE_BLOCKS as readonly string[]).includes(id);
/** Pages the family created in edit mode: `p<n>`, no own blocks, only added ones. */
export const CUSTOM_PAGE = /^p[1-9]\d{0,5}$/;
/** Floor plans are one block each on the Home page: `plan:<id>`; so are device widgets: `group:<id>`.
 *  The old ids home.devices / scenes / climates / stats stay valid so saved layouts still load (the browser maps them). */
const PLAN_BLOCK = /^(?:plan|group):[1-9]\d{0,8}$/;

/** Global blocks the family may turn off. The page tabs and the lock + pencil never: there would be no way back. */
export const HIDEABLE_GLOBAL = ['clock', 'weather', 'quote', 'alerts'] as const;
type Page = (typeof PAGES)[number];
const ALL_PAGE_BLOCKS = new Set(PAGES.flatMap((p) => PAGE_BLOCKS[p]));

/** Old Home ids (now device widgets, named in the DB) and removed widgets: never titled. Energy / car are titled. */
const UNTITLED = ['home.devices', 'home.scenes', 'home.climates', 'home.stats', 'home.appliances', 'home.batteries', 'family.presence'];
/** Blocks that can carry a title of their own (setting `block_titles`): every page block and floor plan, not the
 *  global ones (left column, on every page) and not device widgets (their name lives in `device_groups`). */
export const isTitledBlock = (id: string): boolean => (ALL_PAGE_BLOCKS.has(id) && !UNTITLED.includes(id)) || /^plan:[1-9]\d{0,8}$/.test(id) || isFree(id);

export type Rect = [number, number, number, number];
/** Widgets: every block can be turned off (`off`) and every page block can also be
 *  placed on another page (`add`); its data is the same (it is only shown in one more place). */
export interface Layout {
  global: Record<string, Rect>;
  /** Keys: built-in page ids or custom `p<n>` ids. */
  pages: Record<string, Record<string, Rect>>;
  off?: Record<string, string[]>;
  add?: Record<string, string[]>;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

function rect(v: unknown): Rect | null {
  if (!Array.isArray(v) || v.length !== 4 || !v.every((n) => Number.isInteger(n))) return null;
  const [x, y, w, h] = v as Rect;
  if (x < 0 || y < 0 || w < 1 || h < 1 || x + w > GRID_COLS || y + h > GRID_ROWS) return null;
  return [x, y, w, h];
}

function blocks(v: unknown, allowed: (id: string) => boolean): Record<string, Rect> | null {
  if (!isPlainObject(v)) return null;
  const entries = Object.entries(v);
  if (entries.length > MAX_BLOCKS_PER_PAGE) return null;
  const out: Record<string, Rect> = {};
  for (const [id, r] of entries) {
    const ok = rect(r);
    if (!allowed(id) || !ok) return null;
    out[id] = ok;
  }
  return out;
}

const isBuiltin = (p: string): p is Page => (PAGES as readonly string[]).includes(p);
// A custom page has no blocks of its own: everything on it was added from the built-in pages.
const native = (p: string, id: string): boolean => isBuiltin(p) && (PAGE_BLOCKS[p].includes(id) || (p === 'home' && PLAN_BLOCK.test(id)));
const foreign = (p: string, id: string): boolean => !native(p, id) && (ALL_PAGE_BLOCKS.has(id) || PLAN_BLOCK.test(id) || isFree(id));

/** A list of distinct ids, each accepted by `ok`, or null. */
function idList(v: unknown, ok: (id: string) => boolean): string[] | null {
  if (!Array.isArray(v) || v.length > MAX_BLOCKS_PER_PAGE) return null;
  if (!v.every((id) => typeof id === 'string' && ok(id))) return null;
  return new Set(v).size === v.length ? [...(v as string[])] : null;
}

/** A clean copy of a valid layout, or null. */
export function validateLayout(input: unknown, custom: readonly string[] = []): Layout | null {
  if (!isPlainObject(input)) return null;
  const isPage = (k: string): boolean => isBuiltin(k) || custom.includes(k);
  for (const k of Object.keys(input)) if (k !== 'global' && k !== 'pages' && k !== 'off' && k !== 'add') return null;
  let off: Layout['off'];
  if (input.off !== undefined) {
    if (!isPlainObject(input.off)) return null;
    off = {};
    for (const [key, v] of Object.entries(input.off)) {
      const list = key === 'global'
        ? idList(v, (id) => (HIDEABLE_GLOBAL as readonly string[]).includes(id))
        : isPage(key) ? idList(v, (id) => native(key, id)) : null;
      if (!list) return null;
      off[key] = list;
    }
  }
  let add: Layout['add'];
  if (input.add !== undefined) {
    if (!isPlainObject(input.add)) return null;
    add = {};
    for (const [key, v] of Object.entries(input.add)) {
      if (!isPage(key)) return null;
      const list = idList(v, (id) => foreign(key, id));
      if (!list) return null;
      add[key] = list;
    }
  }
  const global = input.global === undefined ? {} : blocks(input.global, (id) => (GLOBAL_BLOCKS as readonly string[]).includes(id));
  if (!global) return null;
  const pages: Layout['pages'] = {};
  if (input.pages !== undefined) {
    if (!isPlainObject(input.pages)) return null;
    for (const [page, v] of Object.entries(input.pages)) {
      if (!isPage(page)) return null;
      // A block of another page has a place here only once it was added to this page.
      const added = add?.[page];
      const b = blocks(v, (id) => native(page, id) || (foreign(page, id) && !!added?.includes(id)));
      if (!b) return null;
      pages[page] = b;
    }
  }
  return { global, pages, ...(off ? { off } : {}), ...(add ? { add } : {}) };
}

/** Order of the page tabs: distinct known page ids (pages not listed follow in the default order). */
export function validatePagesOrder(input: unknown, custom: readonly string[] = []): string[] | null {
  if (!Array.isArray(input) || input.length > PAGES.length + custom.length) return null;
  if (!input.every((p) => typeof p === 'string' && (isBuiltin(p) || custom.includes(p)))) return null;
  return new Set(input).size === input.length ? [...input] : null;
}

/** The layout without the entries of pages that no longer exist (a custom page was deleted). */
export function pruneLayout(layout: Layout, custom: readonly string[]): Layout {
  const keep = (k: string): boolean => isBuiltin(k) || custom.includes(k);
  const pick = <T,>(m: Record<string, T> | undefined, extra?: string): Record<string, T> =>
    Object.fromEntries(Object.entries(m ?? {}).filter(([k]) => k === extra || keep(k)));
  const out: Layout = { global: layout.global, pages: pick(layout.pages) };
  if (layout.off) out.off = pick(layout.off, 'global');
  if (layout.add) out.add = pick(layout.add);
  return out;
}

/** Every rectangle times `k` (a layout made on the 24 x 15 grid onto today's 48 x 30). Ids and lists stay. Untrusted
 *  shapes pass through unchanged (the validator refuses them afterwards). */
export function scaleLayout(input: unknown, k: number): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return input;
  const l = input as Record<string, unknown>;
  const scaleRects = (m: unknown): unknown => {
    if (typeof m !== 'object' || m === null || Array.isArray(m)) return m;
    return Object.fromEntries(Object.entries(m as Record<string, unknown>).map(([id, r]) => [id, Array.isArray(r) && r.length === 4 && r.every((n) => Number.isInteger(n)) ? r.map((n) => (n as number) * k) : r]));
  };
  const pages = typeof l.pages === 'object' && l.pages !== null && !Array.isArray(l.pages)
    ? Object.fromEntries(Object.entries(l.pages as Record<string, unknown>).map(([p, m]) => [p, scaleRects(m)]))
    : l.pages;
  return { ...l, global: scaleRects(l.global), pages };
}
