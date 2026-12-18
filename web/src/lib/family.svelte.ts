// Family board state. COMPLIANCE: holds members' first names/nicknames in memory only.
import { api } from './api';

export type Part = 'morning' | 'afternoon' | 'evening' | 'anytime';
export type AssignMode = 'single' | 'any_of' | 'each_of' | 'rotation';

export interface BoardSlot {
  member_id: number;
  status: 'todo' | 'pending_approval' | 'done';
}
export interface BoardChore {
  id: number;
  title: string;
  icon: string;
  points: number;
  part_of_day: Part;
  assign_mode: AssignMode;
  requires_approval: boolean;
  taken_by: number | null;
  slots: BoardSlot[];
}
export interface BoardMember {
  id: number;
  name: string;
  role: 'parent' | 'child';
  color: string;
  avatar: string;
  ui: 'simple' | 'standard';
  balance: number;
  streak: number;
  left_today: number;
  goal: { id: number; title: string; icon: string; cost: number; reached: boolean } | null;
  /** Last 7 days, today last: true = all done, false = missed, null = nothing expected. */
  week: Array<boolean | null>;
}
export interface Board {
  day: string;
  part: Exclude<Part, 'anytime'>;
  members: BoardMember[];
  chores: BoardChore[];
  pending: number;
}

export interface Celebration {
  member_id: number;
  title: string;
  icon: string;
  redeemed?: boolean;
}

export const fam = $state({
  board: null as Board | null,
  loaded: false,
  celebration: null as Celebration | null,
  /** Last successful tick, for the small reward animation: `${choreId}:${memberId}`. */
  justDone: '',
  error: '' as string, // i18n key
  /** The last tick, for the 5 s "Undo" toast. */
  lastTick: null as { chore: BoardChore; memberId: number } | null,
});

let undoTimer: ReturnType<typeof setTimeout> | undefined;
// Ticking several chores quickly, the next tap could land on the toast that has just appeared / changed and undo the
// chore just ticked. A tap in the first moment after the toast
// (re)appears is ignored, and the toast sits away from the chore lists (FamilyBoard).
const UNDO_GRACE_MS = 1200;
let tickAt = 0;
export function undoLastTick(): void {
  if (Date.now() - tickAt < UNDO_GRACE_MS) return;
  const l = fam.lastTick;
  fam.lastTick = null;
  clearTimeout(undoTimer);
  if (l) void untick(l.chore, l.memberId);
}

export async function loadFamily(): Promise<void> {
  try {
    fam.board = await api<Board>('/family');
  } catch {
    /* keep the last board; SSE reconnect or the next change reloads it */
  } finally {
    fam.loaded = true;
  }
}

let errTimer: ReturnType<typeof setTimeout> | undefined;
function flash(key: string): void {
  fam.error = key;
  clearTimeout(errTimer);
  errTimer = setTimeout(() => (fam.error = ''), 3500);
}

function setSlot(choreId: number, memberId: number, status: BoardSlot['status']): void {
  const c = fam.board?.chores.find((x) => x.id === choreId);
  const s = c?.slots.find((x) => x.member_id === memberId);
  if (c && s) {
    s.status = status;
    if (c.assign_mode === 'any_of') c.taken_by = status === 'todo' ? null : memberId;
  }
}

/** One tap = done (optimistic). The server answers with the real status (pending approval or done). */
export async function tick(chore: BoardChore, memberId: number): Promise<void> {
  setSlot(chore.id, memberId, chore.requires_approval ? 'pending_approval' : 'done');
  try {
    const r = await api<{ status: 'approved' | 'pending_approval'; earned: number; bonus: number }>(`/family/chores/${chore.id}/complete`, {
      method: 'POST',
      body: { member_id: memberId },
    });
    if (r.status === 'approved') fam.justDone = `${chore.id}:${memberId}`;
    const last = { chore, memberId };
    fam.lastTick = last;
    tickAt = Date.now();
    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => {
      if (fam.lastTick === last) fam.lastTick = null;
    }, 5000);
  } catch {
    flash('family.tickError');
  }
  await loadFamily();
}

export async function untick(chore: BoardChore, memberId: number): Promise<void> {
  setSlot(chore.id, memberId, 'todo');
  try {
    await api(`/family/chores/${chore.id}/undo`, { method: 'POST', body: { member_id: memberId } });
  } catch {
    flash('family.tickError');
  }
  await loadFamily();
}

export interface HistoryItem {
  id: number;
  kind: 'earn' | 'bonus' | 'redeem' | 'adjust';
  amount: number;
  ref: 'chore' | 'reward' | 'streak' | 'other';
  title: string | null;
  icon: string | null;
  at: string;
}
export interface MemberHistory {
  member_id: number;
  balance: number;
  week_total: number;
  items: HistoryItem[];
  rewards: Array<{ id: number; title: string; icon: string; cost: number; reached: boolean }>;
}
export const loadHistory = (memberId: number): Promise<MemberHistory> => api<MemberHistory>(`/family/history?member_id=${memberId}`);

export function celebrate(c: Celebration): void {
  fam.celebration = c;
  setTimeout(() => {
    if (fam.celebration === c) fam.celebration = null;
  }, 4500);
}

/** Every family member gets a column (parents too), in sort order. */
export function columnsFor(b: Board): BoardMember[] {
  return b.members;
}

export const PART_ORDER: Part[] = ['morning', 'afternoon', 'evening', 'anytime'];
