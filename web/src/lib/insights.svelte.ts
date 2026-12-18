// Insights state: sensor tiles (value + 24 hourly points) and active alerts.
// SECURITY: only the backend's minimal views arrive here; nothing raw from HA.
import { api } from './api';
import { mark, stale } from './fresh';

export interface Tile {
  id: number;
  entity_id: string;
  name: string;
  value: number | null;
  unit: string | null;
  /** Show the chart's title (false = the chart alone; the name stays in its aria-label). */
  show_name: boolean;
  points: Array<number | null>;
  /** Default period (null = 24 h) and alert thresholds to draw. */
  period: Period | null;
  lines: number[];
}
export const PERIODS = ['15m', '30m', '1h', '8h', '12h', '24h', '7d', '30d'] as const;
export type Period = (typeof PERIODS)[number];
export interface Series {
  period: Period;
  step_s: number;
  kind: 'mean' | 'change';
  points: Array<number | null>;
}
export const loadSeries = (id: number, period: Period): Promise<Series> => api<Series>(`/stats/series?id=${id}&period=${period}`);
export interface Alert {
  id: number;
  message: string;
  severity: 'info' | 'warning' | 'critical';
  since: string;
  show_on_frame: boolean;
}

/** A closed alert: the alerts block lists the last 10 when nothing is active. */
export type ClosedAlert = { id: number; message: string; severity: 'info' | 'warning' | 'critical'; since: string; ended: string; how: 'ok' | 'auto' };
export const ins = $state({ tiles: [] as Tile[], alerts: [] as Alert[], closed: [] as ClosedAlert[] });

/** Kept in the store (not in the alerts block): an empty alerts block gives its room away (App), so it may not be mounted. */
export async function loadClosedAlerts(): Promise<void> {
  try {
    ins.closed = (await api<{ alerts: ClosedAlert[] }>('/alerts/history')).alerts;
  } catch {
    /* keep */
  }
}

export async function loadStats(): Promise<void> {
  try {
    ins.tiles = (await api<{ tiles: Tile[] }>('/stats')).tiles;
  } catch {
    /* keep */
  }
}

export async function loadAlerts(): Promise<void> {
  try {
    const at = mark('alerts');
    const list = (await api<{ alerts: Alert[] }>('/alerts')).alerts;
    if (!stale('alerts', at)) ins.alerts = list; // a live "alerts" event meanwhile is newer
  } catch {
    /* keep */
  }
  await loadClosedAlerts();
}

export function applyStat(v: Omit<Tile, 'points'>): void {
  const t = ins.tiles.find((x) => x.id === v.id);
  if (t) t.value = v.value;
}

export async function dismissAlert(id: number): Promise<void> {
  const before = ins.alerts;
  ins.alerts = ins.alerts.filter((a) => a.id !== id); // optimistic; SSE confirms
  try {
    await api(`/alerts/${id}/dismiss`, { method: 'POST', body: {} });
  } catch {
    ins.alerts = before;
  }
}
