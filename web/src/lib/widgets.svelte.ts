// Widgets. Every block of the free grid is a widget: global ones (clock, weather, thought of the
// day, alerts) are on every page; page ones belong to a page but can be added to any other page too (same data).
// Turning one off lets its neighbours grow into the space. Stored in the `layout` setting (off / add lists).
// SECURITY: only a UI shortcut; saving needs the admin session and the server validates every id (server/layout.ts).
import { api } from './api';
import { blockOf, createGroup, groupIdOf, groupTitle } from './groups.svelte';
import { dash, showToast } from './dashboard.svelte';
import { t } from './i18n.svelte';
import { HIDEABLE_GLOBAL, arrange, globalBlocks, hideBlock, isGlobal, pageBlocks, saveLayout, showBlock, type Placed } from './layout.svelte';
import { app, moduleOfBlock, moduleOn } from './store.svelte';
import { adventShown } from './advent.svelte';
import { WIDGETS } from '../widgets/registry';

/** A plan block only exists while its plan does; every other block can be shown on any page. */
/** Widgets of no page (server/layout.ts FREE_BLOCKS): only where the family adds them. */
export const FREE_BLOCKS = ['photo'] as const;
export const addable = (id: string): boolean => {
  if (id === 'photo') return app.settings.frame_enabled; // the photo frame module
  // A module turned off: its blocks are nowhere, not even where they were added.
  const m = moduleOfBlock(id);
  return (!m || (m === 'advent' ? adventShown() : moduleOn(m))) && known(id);
};
const known = (id: string): boolean =>
  id.startsWith('plan:') ? dash.plans.some((p) => `plan:${p.id}` === id)
  : id.startsWith('group:') ? dash.groups.some((g) => `group:${g.id}` === id)
  : !/^home\.(devices|scenes|climates|stats)$/.test(id) && !['family.presence', 'home.appliances', 'home.batteries'].includes(id); // old / removed blocks

/** The blocks a page shows now (own ones that have something to show, minus off, plus added ones). */
export function blocksOf(page: string): string[] {
  const w = WIDGETS.find((x) => x.id === page);
  // Own blocks: the ones with content, plus empty ones the family placed here by hand (still placed = still wanted).
  const placed = app.settings.layout?.pages?.[page] ?? {};
  const own = w ? [...new Set([...w.blocks(), ...w.all().filter((id) => placed[id] && addable(id))])] : [];
  return pageBlocks(app.settings.layout, page, own, addable);
}

export function placedOf(page: string): Placed {
  return arrange(app.settings.layout, page, blocksOf(page), globalBlocks(app.settings.layout, app.settings.quote_enabled));
}

export function widgetName(id: string): string {
  const gid = groupIdOf(id);
  if (gid !== null) return groupTitle(dash.groups.find((g) => g.id === gid));
  if (id.startsWith('plan:')) return dash.plans.find((p) => `plan:${p.id}` === id)?.name ?? t('layout.block.plan');
  return t(`layout.block.${id}`);
}

export interface CatalogItem {
  id: string;
  /** Which page it comes from (null = global, on every page). */
  from: string | null;
  native: boolean;
  on: boolean;
}

/** Everything that can be shown on `page`: global widgets, its own blocks, then the blocks of the other pages. */
export function catalog(page: string): CatalogItem[] {
  const layout = app.settings.layout;
  const shown = new Set([...globalBlocks(layout, app.settings.quote_enabled), ...blocksOf(page)]);
  const out: CatalogItem[] = [...HIDEABLE_GLOBAL, 'quote'].map((id) => ({ id, from: null, native: true, on: shown.has(id) }));
  // Widgets of no page are offered with this page's own (added here only).
  for (const id of FREE_BLOCKS) if (addable(id)) out.push({ id, from: 'free', native: true, on: shown.has(id) });
  for (const w of WIDGETS)
    for (const id of w.all()) if (addable(id)) out.push({ id, from: w.id, native: w.id === page, on: shown.has(id) });
  // Own page first, then the others.
  return out.sort((a, b) => Number(b.from === null) - Number(a.from === null) || Number(b.native) - Number(a.native));
}

/** Turn a widget on or off on `page` (global widgets: on every page). */
export async function setWidget(page: string, id: string, on: boolean): Promise<void> {
  const native = isGlobal(id) || (WIDGETS.find((w) => w.id === page)?.all().includes(id) ?? false);
  const current = placedOf(page);
  const next = on ? showBlock(app.settings.layout, page, id, current, native) : hideBlock(app.settings.layout, page, id, current, native);
  if (id === 'quote') {
    // The thought of the day keeps its own switch (the same one as in Admin → General → On screen); the layout
    // change only gives its room to the neighbours or makes room for it again.
    app.settings.quote_enabled = on;
    try {
      await api('/settings', { method: 'PUT', body: { quote_enabled: on } });
    } catch {
      app.settings.quote_enabled = !on;
      showToast('admin.saveError');
      return;
    }
  }
  if (!(await saveLayout(next))) showToast('admin.saveError');
}

/** A new device widget shown on `page` only (it belongs to Home, so elsewhere it is hidden there and added here). */
export async function newDeviceWidget(page: string): Promise<number | null> {
  const g = await createGroup();
  if (!g) return null;
  const id = blockOf(g);
  if (page !== 'home') await setWidget('home', id, false);
  // Home without saved positions uses the default arrangement, which already includes every widget: saving a
  // place now would pin this one and squeeze the widgets made later.
  if (page !== 'home' || Object.keys(app.settings.layout?.pages?.home ?? {}).length > 0) await setWidget(page, id, true);
  return g.id;
}
