// Device widgets: each one is a `group:<id>` block on the grid with its own items.
// SECURITY: UI shortcuts; every write needs the admin session and is validated by the server (http.ts, groups.ts).
import { api } from './api';
import { dash, loadDashboard, showToast, type DashBinding, type DeviceGroup } from './dashboard.svelte';
import { t } from './i18n.svelte';

export const blockOf = (g: DeviceGroup | number): string => `group:${typeof g === 'number' ? g : g.id}`;
export const groupIdOf = (block: string): number | null => (/^group:\d+$/.test(block) ? Number(block.slice(6)) : null);
export const itemsOf = (id: number): DashBinding[] => dash.bindings.filter((b) => b.group_id === id);

/** The family's name, or a title from what the widget holds (scenes, thermostats, charts, otherwise devices). */
export function groupTitle(g: DeviceGroup | undefined): string {
  if (!g) return t('layout.block.home.devices');
  if (g.name) return g.name;
  const items = itemsOf(g.id);
  if (items.length && items.every((b) => b.kind === 'scene' || b.kind === 'script')) return t('layout.block.home.scenes');
  if (items.length && items.every((b) => b.kind === 'climate')) return t('layout.block.home.climates');
  if (items.length && items.every((b) => b.display === 'chart')) return t('layout.block.home.stats');
  return t('layout.block.home.devices');
}

/** A new, empty widget; returns it (or null when it could not be saved). */
export async function createGroup(): Promise<DeviceGroup | null> {
  try {
    const g = await api<DeviceGroup>('/admin/groups', { method: 'POST', body: {} });
    await loadDashboard();
    return g;
  } catch {
    showToast('admin.saveError');
    return null;
  }
}

export async function updateGroup(id: number, patch: { name?: string | null; style?: DeviceGroup['style'] }): Promise<boolean> {
  try {
    await api(`/admin/groups/${id}`, { method: 'PATCH', body: patch });
    await loadDashboard();
    return true;
  } catch {
    showToast('admin.saveError');
    return false;
  }
}

export async function deleteGroup(id: number): Promise<boolean> {
  try {
    await api(`/admin/groups/${id}`, { method: 'DELETE' });
    await loadDashboard();
    return true;
  } catch {
    showToast('admin.saveError');
    return false;
  }
}
