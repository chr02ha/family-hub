// Advent calendar state (server/advent.ts). The server decides "today" (family time zone) and never sends
// the content of a door whose day has not come to the wall; an admin session (edit mode) gets every text to edit it.
// COMPLIANCE: door texts are family-typed free text, in memory only here.
import { api } from './api';
import { showToast } from './dashboard.svelte';
import { app, moduleOn } from './store.svelte';

export interface AdventDoor {
  day: number;
  /** Its day has come (it may be opened). */
  reached: boolean;
  /** null = the default text ("Surprise of day X"); also null for a closed door on the wall. */
  text: string | null;
  icon: string | null;
}
export interface Advent {
  year: number;
  month: number;
  from: number;
  to: number;
  today: string;
  up_to: number;
  in_season: boolean;
  /** Member ids with their own calendar; [0] = one shared calendar. */
  calendars: number[];
  doors: AdventDoor[];
  opened: Record<string, number[]>;
}

export const adv = $state({
  data: null as Advent | null,
  /** The calendar shown (member id, 0 = shared). */
  cal: 0,
  /** Just opened here (the door swings open once). */
  swing: null as { day: number; cal: number } | null,
});

export async function loadAdvent(): Promise<void> {
  if (!moduleOn('advent')) {
    adv.data = null;
    return;
  }
  try {
    const d = await api<Advent>('/advent');
    adv.data = d;
    if (!d.calendars.includes(adv.cal)) adv.cal = d.calendars[0] ?? 0;
  } catch {
    /* keep the last answer (offline) */
  }
}

/** The page and its widgets are shown: module on, and (auto) only around the doors' days. */
export const adventShown = (): boolean => moduleOn('advent') && (!app.settings.advent.auto || adv.data === null || adv.data.in_season);

export const isOpen = (day: number, cal = adv.cal): boolean => adv.data?.opened[String(cal)]?.includes(day) ?? false;

/** Today's door when it is still closed in at least one calendar (reminders), else null. */
export function todayDoor(): number | null {
  const d = adv.data;
  if (!d || !adventShown()) return null;
  const day = Number(d.today.slice(8, 10));
  const inMonth = Number(d.today.slice(5, 7)) === d.month && Number(d.today.slice(0, 4)) === d.year;
  if (!inMonth || day < d.from || day > d.to) return null;
  return d.calendars.some((c) => !isOpen(day, c)) ? day : null;
}

export async function openDoor(day: number): Promise<boolean> {
  const cal = adv.cal;
  const d = adv.data;
  if (!d) return false;
  const before = d.opened[String(cal)] ?? [];
  d.opened[String(cal)] = [...before, day];
  adv.swing = { day, cal };
  try {
    await api('/advent/open', { method: 'POST', body: { day, member_id: cal } });
    return true;
  } catch {
    d.opened[String(cal)] = before;
    adv.swing = null;
    showToast('advent.openError');
    return false;
  }
}

export async function saveDoor(day: number, text: string | null, icon: string | null): Promise<boolean> {
  try {
    await api(`/admin/advent/doors/${day}`, { method: 'PUT', body: { text, icon } });
    await loadAdvent();
    return true;
  } catch {
    showToast('admin.saveError');
    return false;
  }
}

/** Festive icons offered for a door (the wall keyboard has no emoji). */
export const ADVENT_ICONS = ['🎁', '🎄', '⭐', '🍪', '🎅', '❄️', '⛄', '🦌', '🔔', '🕯️', '🧦', '🍫', '📖', '🎨', '🎬', '🍬', '⛸️', '🎶', '✉️', '🧁'];
