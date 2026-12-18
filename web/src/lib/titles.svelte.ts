// Block titles: every page block and floor plan can get its own name and be shown with or
// without a title, edited with a pencil in edit mode (like the device widgets). Global blocks (left column) and device
// widgets (own name in the DB) are not covered. Stored in the `block_titles` setting.
// SECURITY: UI shortcut; saving needs the admin session and the server validates ids and text (server/settings.ts).
import { api } from './api';
import { showToast } from './dashboard.svelte';
import { t } from './i18n.svelte';
import { app } from './store.svelte';
import { widgetName } from './widgets.svelte';

/** Blocks with a heading of their own: shown by default; the others get a title row only when asked. */
const OWN = ['notes.shopping', 'notes.postits', 'family.shared', 'home.energy', 'home.car'];
const ownsTitle = (id: string): boolean => OWN.includes(id) || id.startsWith('plan:');

/** Widgets with a title (mirror of server/layout.ts isTitledBlock): page widgets and plans; not the global ones (left
 *  column) and not device widgets (their name is in the widget itself). */
export const hasTitle = (id: string): boolean =>
  /^(family\.(members|shared)|agenda\.(next|countdowns|columns)|notes\.(shopping|postits)|home\.(energy|car)|advent\.(calendar|today)|photo)$/.test(id) || /^plan:\d+$/.test(id);

export function builtinTitle(id: string): string {
  if (id === 'notes.shopping') return t('notes.shopping');
  if (id === 'notes.postits') return t('notes.notes');
  if (id === 'family.shared') return t('family.shared');
  return widgetName(id);
}

export interface TitleState {
  /** The family's name, or null = built-in. */
  name: string | null;
  show: boolean;
  /** What to show: the name, else the built-in title. */
  text: string;
}

export function titleOf(id: string): TitleState {
  const e = app.settings.block_titles?.find((x) => x.id === id);
  const name = e?.name ?? null;
  return { name, show: e ? e.show : ownsTitle(id), text: name ?? builtinTitle(id) };
}

/** The title pencil is offered in edit mode (not while arranging: block contents do not react then). */
export const titleEditable = (): boolean => app.editing && !app.arranging;
export const defaultShow = ownsTitle;

export async function saveTitle(id: string, name: string | null, show: boolean): Promise<boolean> {
  const before = app.settings.block_titles ?? [];
  const rest = before.filter((x) => x.id !== id);
  const next = name === null && show === ownsTitle(id) ? rest : [...rest, { id, name, show }];
  app.settings.block_titles = next;
  try {
    await api('/settings', { method: 'PUT', body: { block_titles: next } });
    return true;
  } catch {
    app.settings.block_titles = before;
    showToast('admin.saveError');
    return false;
  }
}
