// Agenda + notes state. COMPLIANCE: event summaries and notes live in memory only.
import { api } from './api';

export interface AgendaEvent {
  calendar: string;
  uid: string | null;
  recurrence_id: string | null;
  summary: string;
  start: string;
  end: string;
  all_day: boolean;
  member_id: number | null;
  /** The wall also counts down to this event (same calendar event, no copy). */
  countdown: CountdownUnit | null;
  /** False for read-only HA calendars (holidays, subscriptions): no edit/delete offered. */
  editable: boolean;
}
export type CountdownUnit = 'days' | 'hours' | 'minutes' | 'seconds';
export const COUNTDOWN_UNITS: CountdownUnit[] = ['days', 'hours', 'minutes', 'seconds'];
export interface Countdown {
  id: number;
  title: string;
  icon: string;
  date: string;
  /** 'HH:MM' in the family zone, or null (midnight). */
  time: string | null;
  unit: CountdownUnit;
  member_id: number | null;
  /** In /api/agenda only: calendar days left and the exact instant (ms). */
  days?: number;
  at?: number;
}
/** A stored countdown (id) or an event marked "count down" (id null, `event` = that event). */
export type AgendaCountdown = Omit<Countdown, 'id'> & { id: number | null; days: number; at: number; event: AgendaEvent | null };
export type CalendarLink = { entity_id: string; member_id: number | null };
/** An HA To-do item (shopping list or notes list); `id` is HA's uid. */
export interface Note {
  id: string;
  kind: 'note' | 'shopping';
  text: string;
  pinned: boolean;
  done: boolean;
  /** Post-its only: colour 1-6 / fold (null = automatic from the uid), size in grid steps 2-24 (null = default). */
  look?: NoteLook;
  /** Post-its only: "until" day YYYY-MM-DD (the HA item's due date) or null. */
  due?: string | null;
}
export interface NoteLook {
  color: number | null;
  fold: boolean | null;
  w: number | null;
  h: number | null;
  /** Free placement: top-left step in the post-its block; null = automatic. */
  x?: number | null;
  y?: number | null;
}
export interface Agenda {
  day: string;
  events: AgendaEvent[];
  countdowns: AgendaCountdown[];
  next: { kind: 'event'; event: AgendaEvent } | { kind: 'countdown'; countdown: AgendaCountdown } | null;
  pinned: Array<{ text: string }>;
  calendars_ok: boolean;
}

export const ag = $state({
  agenda: null as Agenda | null,
  notes: [] as Note[],
  /** The HA To-do lists in use (null = missing in HA / HA down). */
  lists: { shopping: 'todo.shopping_list', notes: 'todo.notite' } as { shopping: string | null; notes: string | null },
  loaded: false,
  /** Thought of the day from its HA To-do list (null = none / turned off). */
  quote: null as string | null,
});

export async function loadQuote(): Promise<void> {
  try {
    ag.quote = (await api<{ text: string | null }>('/quote')).text;
  } catch {
    /* keep */
  }
}

export async function loadAgenda(): Promise<void> {
  try {
    ag.agenda = await api<Agenda>('/agenda');
  } catch {
    /* keep the last one */
  } finally {
    ag.loaded = true;
  }
}

export async function loadNotes(): Promise<void> {
  try {
    const r = await api<{ notes: Note[]; lists: typeof ag.lists }>('/notes');
    ag.notes = r.notes;
    ag.lists = r.lists;
  } catch {
    /* keep */
  }
}

export async function toggleShopping(n: Note): Promise<void> {
  n.done = !n.done; // optimistic
  try {
    await api(`/notes/${encodeURIComponent(n.id)}/toggle`, { method: 'POST', body: {} });
  } catch {
    n.done = !n.done;
  }
}

/** Day key (YYYY-MM-DD) of an event start in the family time zone. */
// Technical format (machine key, never shown): 'en-CA' gives YYYY-MM-DD.
export function dayKey(e: AgendaEvent, tz: string): string {
  if (e.all_day) return e.start;
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(e.start));
}

/** Linked calendars (admin only): the event form offers every member who has somewhere to write to. */
export async function loadCalendarLinks(): Promise<CalendarLink[]> {
  return (await api<{ links: CalendarLink[] }>('/admin/calendars')).links;
}

/** Same rule as the server (targetCalendar): own calendar, else the shared one. */
export function canWriteFor(links: CalendarLink[], memberId: number | null): boolean {
  return links.some((l) => l.member_id === null) || (memberId !== null && links.some((l) => l.member_id === memberId));
}
