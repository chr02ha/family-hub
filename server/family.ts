// Family domain: members, chores, completions, streaks, points ledger, rewards.
// COMPLIANCE (GDPR): handles personal data of family members (first name or nickname, emoji avatar,
// colour, child age 3-18 used only to choose a simpler UI). Nothing else about a person is stored.
// Chore titles and reward titles are free text set by parents: the UI asks for short neutral texts;
// they are household data, not identifiers. Points/completions are kept for the family's own audit.
import type { Db } from './db.ts';

export type Part = 'morning' | 'afternoon' | 'evening' | 'anytime';
export type AssignMode = 'single' | 'any_of' | 'each_of' | 'rotation';
export type Role = 'parent' | 'child';
export type UiMode = 'auto' | 'simple' | 'standard';

export const PARTS: readonly Part[] = ['morning', 'afternoon', 'evening', 'anytime'];
export const ASSIGN_MODES: readonly AssignMode[] = ['single', 'any_of', 'each_of', 'rotation'];
export const POINT_TIERS: readonly number[] = [1, 2, 3, 5];
export const MEMBER_COLORS: readonly string[] = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'];
/** Streak length (days) -> bonus points: a small bonus at milestones. */
export const STREAK_BONUS: Readonly<Record<number, number>> = { 3: 2, 7: 5 };
/** Children up to this age get the icon-first UI when ui_mode is 'auto'. */
export const SIMPLE_UI_MAX_AGE = 7;
const STREAK_LOOKBACK_DAYS = 60;
export const MAX_MEMBERS = 12;
export const MAX_CHORES = 200;
export const MAX_REWARDS = 100;

// ---------------------------------------------------------------- time (family's time zone)

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** 'YYYY-MM-DD' of `now` in the given IANA time zone. */
export function localDay(now: Date, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function localHour(now: Date, tz: string): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(now));
}

export function partOfDayAt(hour: number): Exclude<Part, 'anytime'> {
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Real calendar day only: '2026-02-30' is refused (Date.parse would silently roll it into March). */
export const isDay = (v: unknown): v is string => {
  if (typeof v !== 'string' || !DAY_RE.test(v)) return false;
  const ms = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === v;
};
const dayNumber = (day: string): number => Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
export const addDays = (day: string, n: number): string => new Date((dayNumber(day) + n) * 86_400_000).toISOString().slice(0, 10);
/** 0 = Sunday ... 6 = Saturday (bit index in chores.weekdays). */
export const weekdayOf = (day: string): number => new Date(`${day}T12:00:00Z`).getUTCDay();

// ---------------------------------------------------------------- validation helpers

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** Text shown on the wall: control characters stripped, trimmed, 1..max characters. */
export function cleanText(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  // SECURITY: also drops zero-width and bidi override characters (text that renders differently than it reads).
  const t = v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, '').trim();
  const len = [...t].length;
  return len >= 1 && len <= max ? t : undefined;
}

/** An emoji or a very short symbol (rendered as text, never as HTML). */
export const cleanIcon = (v: unknown): string | undefined => cleanText(v, 8);

const bool01 = (v: unknown): 0 | 1 | undefined => (v === true ? 1 : v === false ? 0 : undefined);
const now = (): string => new Date().toISOString();

function tx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// ---------------------------------------------------------------- members

export interface Member {
  id: number;
  name: string;
  role: Role;
  age: number | null;
  color: string;
  avatar: string;
  ui_mode: UiMode;
  sort_order: number;
}

export function effectiveUiMode(m: Pick<Member, 'role' | 'age' | 'ui_mode'>): 'simple' | 'standard' {
  if (m.ui_mode !== 'auto') return m.ui_mode;
  return m.role === 'child' && m.age !== null && m.age <= SIMPLE_UI_MAX_AGE ? 'simple' : 'standard';
}

export function listMembers(db: Db): Member[] {
  return db.prepare('SELECT id, name, role, age, color, avatar, ui_mode, sort_order FROM members ORDER BY sort_order, id').all() as unknown as Member[];
}

export function getMember(db: Db, id: number): Member | null {
  return (db.prepare('SELECT id, name, role, age, color, avatar, ui_mode, sort_order FROM members WHERE id = ?').get(id) as unknown as Member) ?? null;
}

type MemberInput = Omit<Member, 'id' | 'sort_order'>;

export function validateMember(input: unknown, base?: Member): Result<MemberInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return fail('invalid_body');
  const i = input as Record<string, unknown>;
  for (const k of Object.keys(i)) if (!['name', 'role', 'age', 'color', 'avatar', 'ui_mode'].includes(k)) return fail(`unknown_key_${k}`);
  const pick = <K extends keyof MemberInput>(k: K): unknown => (k in i ? i[k] : base?.[k]);
  // COMPLIANCE: first name or nickname only, short on purpose.
  const name = cleanText(pick('name'), 24);
  if (!name) return fail('invalid_name');
  const role = pick('role');
  if (role !== 'parent' && role !== 'child') return fail('invalid_role');
  let age = pick('age');
  if (role === 'parent') age = null;
  else if (typeof age !== 'number' || !Number.isInteger(age) || age < 3 || age > 18) return fail('invalid_age');
  const color = pick('color');
  if (typeof color !== 'string' || !MEMBER_COLORS.includes(color)) return fail('invalid_color');
  const avatar = cleanIcon(pick('avatar'));
  if (!avatar) return fail('invalid_avatar');
  const ui = pick('ui_mode') ?? 'auto';
  if (ui !== 'auto' && ui !== 'simple' && ui !== 'standard') return fail('invalid_ui_mode');
  return { ok: true, value: { name, role, age: age as number | null, color, avatar, ui_mode: ui } };
}

export function createMember(db: Db, m: MemberInput): Member {
  const count = (db.prepare('SELECT COUNT(*) AS c FROM members').get() as { c: number }).c;
  if (count >= MAX_MEMBERS) throw new Error('too_many');
  const next = (db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM members').get() as { n: number }).n;
  const r = db
    .prepare('INSERT INTO members (name, role, age, color, avatar, ui_mode, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(m.name, m.role, m.age, m.color, m.avatar, m.ui_mode, next, now());
  return getMember(db, Number(r.lastInsertRowid))!;
}

export function updateMember(db: Db, id: number, m: MemberInput): Member | null {
  const r = db
    .prepare('UPDATE members SET name = ?, role = ?, age = ?, color = ?, avatar = ?, ui_mode = ? WHERE id = ?')
    .run(m.name, m.role, m.age, m.color, m.avatar, m.ui_mode, id);
  return r.changes ? getMember(db, id) : null;
}

/** COMPLIANCE: right to erasure. Removes the person and their chore history; ledger rows keep only a dangling id. */
export function deleteMember(db: Db, id: number): boolean {
  return db.prepare('DELETE FROM members WHERE id = ?').run(id).changes > 0;
}

/** Reorders rows of a sortable table; `ids` must list every row exactly once. */
// SECURITY: `table` is interpolated into SQL, so it is limited to this fixed union (never user input).
export function reorderTable(db: Db, table: 'members' | 'chores' | 'rewards' | 'stat_tiles' | 'notes', ids: number[]): boolean {
  const existing = new Set((db.prepare(`SELECT id FROM ${table}`).all() as Array<{ id: number }>).map((r) => r.id));
  if (ids.length !== existing.size || new Set(ids).size !== ids.length || !ids.every((i) => existing.has(i))) return false;
  tx(db, () => {
    const stmt = db.prepare(`UPDATE ${table} SET sort_order = ? WHERE id = ?`);
    ids.forEach((id, i) => stmt.run(i, id));
  });
  return true;
}

// ---------------------------------------------------------------- chores

export interface Chore {
  id: number;
  title: string;
  icon: string;
  points: number;
  part_of_day: Part;
  weekdays: number;
  assign_mode: AssignMode;
  rotation_period: 'daily' | 'weekly' | null;
  requires_approval: boolean;
  active: boolean;
  sort_order: number;
  start_day: string;
  assignees: number[];
}

interface ChoreRow extends Omit<Chore, 'requires_approval' | 'active' | 'assignees'> {
  requires_approval: number;
  active: number;
}

export function listChores(db: Db): Chore[] {
  const rows = db
    .prepare('SELECT id, title, icon, points, part_of_day, weekdays, assign_mode, rotation_period, requires_approval, active, sort_order, start_day FROM chores ORDER BY sort_order, id')
    .all() as unknown as ChoreRow[];
  const assignees = db.prepare('SELECT chore_id, member_id FROM chore_assignees ORDER BY chore_id, position').all() as Array<{ chore_id: number; member_id: number }>;
  const byChore = new Map<number, number[]>();
  for (const a of assignees) (byChore.get(a.chore_id) ?? byChore.set(a.chore_id, []).get(a.chore_id)!).push(a.member_id);
  return rows.map((r) => ({ ...r, requires_approval: r.requires_approval === 1, active: r.active === 1, assignees: byChore.get(r.id) ?? [] }));
}

export const getChore = (db: Db, id: number): Chore | null => listChores(db).find((c) => c.id === id) ?? null;

type ChoreInput = Omit<Chore, 'id' | 'sort_order' | 'start_day'>;

export function validateChore(db: Db, input: unknown, base?: Chore): Result<ChoreInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return fail('invalid_body');
  const i = input as Record<string, unknown>;
  const keys = ['title', 'icon', 'points', 'part_of_day', 'weekdays', 'assign_mode', 'rotation_period', 'requires_approval', 'active', 'assignees'];
  for (const k of Object.keys(i)) if (!keys.includes(k)) return fail(`unknown_key_${k}`);
  const pick = (k: string): unknown => (k in i ? i[k] : (base as unknown as Record<string, unknown> | undefined)?.[k]);
  const title = cleanText(pick('title'), 60);
  if (!title) return fail('invalid_title');
  const icon = cleanIcon(pick('icon'));
  if (!icon) return fail('invalid_icon');
  const points = pick('points');
  if (typeof points !== 'number' || !POINT_TIERS.includes(points)) return fail('invalid_points');
  const part = pick('part_of_day');
  if (typeof part !== 'string' || !PARTS.includes(part as Part)) return fail('invalid_part_of_day');
  const weekdays = pick('weekdays') ?? 127;
  if (typeof weekdays !== 'number' || !Number.isInteger(weekdays) || weekdays < 1 || weekdays > 127) return fail('invalid_weekdays');
  const mode = pick('assign_mode');
  if (typeof mode !== 'string' || !ASSIGN_MODES.includes(mode as AssignMode)) return fail('invalid_assign_mode');
  let period = pick('rotation_period') ?? null;
  if (mode === 'rotation') {
    if (period !== 'daily' && period !== 'weekly') return fail('invalid_rotation_period');
  } else period = null;
  const approval = typeof pick('requires_approval') === 'boolean' ? (pick('requires_approval') as boolean) : false;
  const active = typeof pick('active') === 'boolean' ? (pick('active') as boolean) : true;
  const assignees = pick('assignees');
  if (!Array.isArray(assignees) || assignees.length === 0 || assignees.length > MAX_MEMBERS) return fail('invalid_assignees');
  if (!assignees.every((a) => Number.isInteger(a)) || new Set(assignees).size !== assignees.length) return fail('invalid_assignees');
  if (mode === 'single' && assignees.length !== 1) return fail('single_needs_one_assignee');
  const known = new Set(listMembers(db).map((m) => m.id));
  if (!assignees.every((a) => known.has(a as number))) return fail('unknown_member');
  return {
    ok: true,
    value: {
      title, icon, points, part_of_day: part as Part, weekdays, assign_mode: mode as AssignMode,
      rotation_period: period as Chore['rotation_period'], requires_approval: approval, active, assignees: assignees as number[],
    },
  };
}

function writeAssignees(db: Db, choreId: number, ids: number[]): void {
  db.prepare('DELETE FROM chore_assignees WHERE chore_id = ?').run(choreId);
  const stmt = db.prepare('INSERT INTO chore_assignees (chore_id, member_id, position) VALUES (?, ?, ?)');
  ids.forEach((m, pos) => stmt.run(choreId, m, pos));
}

export function createChore(db: Db, c: ChoreInput, today: string): Chore {
  return tx(db, () => {
    const count = (db.prepare('SELECT COUNT(*) AS c FROM chores').get() as { c: number }).c;
    if (count >= MAX_CHORES) throw new Error('too_many');
    const next = (db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM chores').get() as { n: number }).n;
    const r = db
      .prepare(`INSERT INTO chores (title, icon, points, part_of_day, weekdays, assign_mode, rotation_period, requires_approval, active, sort_order, start_day, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(c.title, c.icon, c.points, c.part_of_day, c.weekdays, c.assign_mode, c.rotation_period, c.requires_approval ? 1 : 0, c.active ? 1 : 0, next, today, now());
    const id = Number(r.lastInsertRowid);
    writeAssignees(db, id, c.assignees);
    return getChore(db, id)!;
  });
}

export function updateChore(db: Db, id: number, c: ChoreInput): Chore | null {
  return tx(db, () => {
    const r = db
      .prepare(`UPDATE chores SET title = ?, icon = ?, points = ?, part_of_day = ?, weekdays = ?, assign_mode = ?, rotation_period = ?,
                requires_approval = ?, active = ? WHERE id = ?`)
      .run(c.title, c.icon, c.points, c.part_of_day, c.weekdays, c.assign_mode, c.rotation_period, c.requires_approval ? 1 : 0, c.active ? 1 : 0, id);
    if (!r.changes) return null;
    writeAssignees(db, id, c.assignees);
    return getChore(db, id);
  });
}

export const deleteChore = (db: Db, id: number): boolean => db.prepare('DELETE FROM chores WHERE id = ?').run(id).changes > 0;

export function scheduledOn(c: Chore, day: string): boolean {
  return c.active && day >= c.start_day && (c.weekdays & (1 << weekdayOf(day))) !== 0;
}

/** Who must (single/each_of/rotation) or may (any_of) do the chore on `day`. */
export function responsibleFor(c: Chore, day: string): number[] {
  if (c.assignees.length === 0) return [];
  if (c.assign_mode !== 'rotation') return c.assign_mode === 'single' ? [c.assignees[0]!] : [...c.assignees];
  const step = c.rotation_period === 'weekly' ? 7 : 1;
  const idx = Math.floor((dayNumber(day) - dayNumber(c.start_day)) / step);
  const n = c.assignees.length;
  return [c.assignees[((idx % n) + n) % n]!];
}

// ---------------------------------------------------------------- completions, streaks, ledger

export interface Completion {
  id: number;
  chore_id: number;
  member_id: number;
  day: string;
  status: 'pending_approval' | 'approved';
  points: number;
}

const completionsOn = (db: Db, day: string): Completion[] =>
  db.prepare('SELECT id, chore_id, member_id, day, status, points FROM chore_completions WHERE day = ?').all(day) as unknown as Completion[];

export const getCompletion = (db: Db, id: number): Completion | null =>
  (db.prepare('SELECT id, chore_id, member_id, day, status, points FROM chore_completions WHERE id = ?').get(id) as unknown as Completion) ?? null;

export function balance(db: Db, memberId: number): number {
  return (db.prepare('SELECT COALESCE(SUM(amount), 0) AS b FROM point_ledger WHERE member_id = ?').get(memberId) as { b: number }).b;
}

function ledger(db: Db, memberId: number, kind: 'earn' | 'bonus' | 'redeem' | 'adjust', amount: number, refType: string, refId: string): void {
  db.prepare('INSERT INTO point_ledger (member_id, kind, amount, ref_type, ref_id, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(memberId, kind, amount, refType, refId, now());
}

const netForRef = (db: Db, refType: string, refId: string): number =>
  (db.prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM point_ledger WHERE ref_type = ? AND ref_id = ?').get(refType, refId) as { s: number }).s;

export interface LedgerRow {
  id: number;
  member_id: number;
  kind: string;
  amount: number;
  ref_type: string;
  ref_id: string;
  created_at: string;
}

export function listLedger(db: Db, memberId: number | null, limit = 200): LedgerRow[] {
  const sql = `SELECT id, member_id, kind, amount, ref_type, ref_id, created_at FROM point_ledger ${memberId === null ? '' : 'WHERE member_id = ?'} ORDER BY id DESC LIMIT ?`;
  const stmt = db.prepare(sql);
  return (memberId === null ? stmt.all(limit) : stmt.all(memberId, limit)) as unknown as LedgerRow[];
}

/**
 * Streak inputs for one member: required chores per day (any_of chores are "bonus" and never
 * required) and the set of chore ids done per day (pending approval counts as done).
 */
function dayStatus(chores: Chore[], done: Set<string>, memberId: number, day: string): boolean | null {
  const required = chores.filter((c) => c.assign_mode !== 'any_of' && scheduledOn(c, day) && responsibleFor(c, day).includes(memberId));
  if (required.length === 0) return null; // nothing expected that day: neither breaks nor extends
  return required.every((c) => done.has(`${c.id}|${day}`));
}

function doneSet(db: Db, memberId: number, from: string, to: string): Set<string> {
  const rows = db.prepare('SELECT chore_id, day FROM chore_completions WHERE member_id = ? AND day BETWEEN ? AND ?').all(memberId, from, to) as Array<{ chore_id: number; day: string }>;
  return new Set(rows.map((r) => `${r.chore_id}|${r.day}`));
}

/** Consecutive days with all of that day's chores done. Today only counts once it is complete. */
export function streakOf(db: Db, memberId: number, today: string, chores: Chore[] = listChores(db)): number {
  const done = doneSet(db, memberId, addDays(today, -STREAK_LOOKBACK_DAYS), today);
  let count = 0;
  let day = today;
  if (dayStatus(chores, done, memberId, today) !== true) day = addDays(today, -1);
  for (let i = 0; i < STREAK_LOOKBACK_DAYS; i++, day = addDays(day, -1)) {
    const s = dayStatus(chores, done, memberId, day);
    if (s === false) break;
    if (s === true) count++;
  }
  return count;
}

/** Day-by-day streak dots for the member card: the last 7 days, today last. */
export function weekOf(db: Db, memberId: number, today: string, chores: Chore[] = listChores(db)): Array<boolean | null> {
  const from = addDays(today, -6);
  const done = doneSet(db, memberId, from, today);
  // Today is still in progress: shown as done once complete, never as "missed".
  return Array.from({ length: 7 }, (_, i) => {
    const s = dayStatus(chores, done, memberId, addDays(from, i));
    return i === 6 && s === false ? null : s;
  });
}

export interface HistoryItem {
  id: number;
  kind: string;
  amount: number;
  /** What the points were for: a chore, a reward or a streak milestone (title / icon of that thing, null if gone). */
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

/**
 * Points history for the wall (tap on a member's progress).
 * COMPLIANCE: only what the board already shows (chore / reward titles, amounts, times) for one member; no ledger ids
 * of other members, no ref ids. Read-only.
 */
export function memberHistory(db: Db, memberId: number, limit = 50): MemberHistory | null {
  if (!listMembers(db).some((m) => m.id === memberId)) return null;
  const rows = listLedger(db, memberId, limit);
  const choreOf = db.prepare('SELECT c.title, c.icon FROM chore_completions cc JOIN chores c ON c.id = cc.chore_id WHERE cc.id = ?');
  const rewardOf = db.prepare('SELECT title, icon FROM rewards WHERE id = ?');
  const items = rows.map((r): HistoryItem => {
    let ref: HistoryItem['ref'] = 'other';
    let thing: { title: string; icon: string } | undefined;
    if (r.ref_type === 'completion') {
      ref = 'chore';
      thing = choreOf.get(Number(r.ref_id)) as typeof thing;
    } else if (r.ref_type === 'reward') {
      ref = 'reward';
      thing = rewardOf.get(Number(r.ref_id.split(':')[0])) as typeof thing;
    } else if (r.ref_type === 'streak') ref = 'streak';
    return { id: r.id, kind: r.kind, amount: r.amount, ref, title: thing?.title ?? null, icon: thing?.icon ?? null, at: r.created_at };
  });
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const weekTotal = (db.prepare("SELECT COALESCE(SUM(amount), 0) AS s FROM point_ledger WHERE member_id = ? AND created_at >= ? AND kind IN ('earn', 'bonus', 'adjust')").get(memberId, since) as { s: number }).s;
  const rewards = listRewards(db)
    .filter((r) => r.active && r.member_id === memberId)
    .map((r) => ({ id: r.id, title: r.title, icon: r.icon, cost: r.cost, reached: r.reached }));
  return { member_id: memberId, balance: balance(db, memberId), week_total: weekTotal, items, rewards };
}

/** Awards (or takes back, after an undo) the milestone bonus tied to `day`. Returns points added. */
function settleStreakBonus(db: Db, memberId: number, day: string): number {
  const chores = listChores(db);
  const ref = `${memberId}:${day}`;
  const current = netForRef(db, 'streak', ref);
  const complete = dayStatus(chores, doneSet(db, memberId, day, day), memberId, day) === true;
  const want = complete ? STREAK_BONUS[streakOf(db, memberId, day, chores)] ?? 0 : 0;
  if (want > 0 && current === 0) {
    ledger(db, memberId, 'bonus', want, 'streak', ref);
    return want;
  }
  if (want === 0 && current > 0) ledger(db, memberId, 'adjust', -current, 'streak', ref);
  return 0;
}

export interface ReachedReward {
  id: number;
  member_id: number;
  title: string;
  icon: string;
  action: 'celebrate' | 'scene';
  scene_entity: string | null;
}

/** Marks rewards whose cost the member's balance now covers; each fires its action once per cycle. */
function settleRewards(db: Db, memberId: number): ReachedReward[] {
  const bal = balance(db, memberId);
  const reached = db
    .prepare('SELECT id, member_id, title, icon, action, scene_entity FROM rewards WHERE member_id = ? AND active = 1 AND reached_at IS NULL AND cost <= ?')
    .all(memberId, bal) as unknown as ReachedReward[];
  const mark = db.prepare('UPDATE rewards SET reached_at = ? WHERE id = ?');
  for (const r of reached) mark.run(now(), r.id);
  // Falling below the target again (undo) re-arms the celebration.
  db.prepare('UPDATE rewards SET reached_at = NULL WHERE member_id = ? AND reached_at IS NOT NULL AND cost > ?').run(memberId, bal);
  return reached;
}

export interface CompleteResult {
  completion: Completion;
  earned: number;
  bonus: number;
  reached: ReachedReward[];
}

export class FamilyError extends Error {
  status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

export function completeChore(db: Db, choreId: number, memberId: number, day: string): CompleteResult {
  return tx(db, () => {
    const c = getChore(db, choreId);
    if (!c) throw new FamilyError(404, 'chore_not_found');
    if (!getMember(db, memberId)) throw new FamilyError(404, 'member_not_found');
    if (!scheduledOn(c, day)) throw new FamilyError(409, 'not_scheduled');
    if (!responsibleFor(c, day).includes(memberId)) throw new FamilyError(403, 'not_responsible');
    const existing = db.prepare('SELECT member_id FROM chore_completions WHERE chore_id = ? AND day = ?').all(choreId, day) as Array<{ member_id: number }>;
    if (existing.some((e) => e.member_id === memberId)) throw new FamilyError(409, 'already_done');
    if (c.assign_mode === 'any_of' && existing.length > 0) throw new FamilyError(409, 'already_taken');
    const status = c.requires_approval ? 'pending_approval' : 'approved';
    const r = db
      .prepare('INSERT INTO chore_completions (chore_id, member_id, day, status, points, created_at, approved_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(choreId, memberId, day, status, c.points, now(), status === 'approved' ? now() : null);
    const completion = getCompletion(db, Number(r.lastInsertRowid))!;
    let earned = 0;
    if (status === 'approved') {
      ledger(db, memberId, 'earn', c.points, 'completion', String(completion.id));
      earned = c.points;
    }
    const bonus = settleStreakBonus(db, memberId, day);
    const reached = earned || bonus ? settleRewards(db, memberId) : [];
    return { completion, earned, bonus, reached };
  });
}

/** Undo a mis-tap (same day only). Points already credited are reversed with an 'adjust' row. */
export function undoChore(db: Db, choreId: number, memberId: number, day: string): void {
  tx(db, () => {
    const c = db.prepare('SELECT id, status, points FROM chore_completions WHERE chore_id = ? AND member_id = ? AND day = ?').get(choreId, memberId, day) as
      | { id: number; status: string; points: number }
      | undefined;
    if (!c) throw new FamilyError(404, 'not_done');
    removeCompletion(db, c.id, memberId, day);
  });
}

function removeCompletion(db: Db, completionId: number, memberId: number, day: string): void {
  const net = netForRef(db, 'completion', String(completionId));
  if (net !== 0) ledger(db, memberId, 'adjust', -net, 'completion', String(completionId));
  db.prepare('DELETE FROM chore_completions WHERE id = ?').run(completionId);
  settleStreakBonus(db, memberId, day);
  settleRewards(db, memberId);
}

export function approveCompletion(db: Db, completionId: number): CompleteResult {
  return tx(db, () => {
    const c = getCompletion(db, completionId);
    if (!c) throw new FamilyError(404, 'not_found');
    if (c.status !== 'pending_approval') throw new FamilyError(409, 'not_pending');
    db.prepare("UPDATE chore_completions SET status = 'approved', approved_at = ? WHERE id = ?").run(now(), completionId);
    ledger(db, c.member_id, 'earn', c.points, 'completion', String(c.id));
    const reached = settleRewards(db, c.member_id);
    return { completion: { ...c, status: 'approved' }, earned: c.points, bonus: 0, reached };
  });
}

export function rejectCompletion(db: Db, completionId: number): Completion {
  return tx(db, () => {
    const c = getCompletion(db, completionId);
    if (!c) throw new FamilyError(404, 'not_found');
    if (c.status !== 'pending_approval') throw new FamilyError(409, 'not_pending');
    removeCompletion(db, c.id, c.member_id, c.day);
    return c;
  });
}

export function pendingApprovals(db: Db): Array<Completion & { chore_title: string; chore_icon: string }> {
  return db
    .prepare(`SELECT cc.id, cc.chore_id, cc.member_id, cc.day, cc.status, cc.points, ch.title AS chore_title, ch.icon AS chore_icon
              FROM chore_completions cc JOIN chores ch ON ch.id = cc.chore_id
              WHERE cc.status = 'pending_approval' ORDER BY cc.day, cc.id`)
    .all() as unknown as Array<Completion & { chore_title: string; chore_icon: string }>;
}

// ---------------------------------------------------------------- rewards

export interface Reward {
  id: number;
  member_id: number;
  title: string;
  icon: string;
  cost: number;
  recurring: boolean;
  action: 'celebrate' | 'scene';
  scene_entity: string | null;
  active: boolean;
  reached: boolean;
  sort_order: number;
}

interface RewardRow extends Omit<Reward, 'recurring' | 'active' | 'reached'> {
  recurring: number;
  active: number;
  reached_at: string | null;
}

const toReward = (r: RewardRow): Reward => ({
  id: r.id, member_id: r.member_id, title: r.title, icon: r.icon, cost: r.cost, recurring: r.recurring === 1,
  action: r.action, scene_entity: r.scene_entity, active: r.active === 1, reached: r.reached_at !== null, sort_order: r.sort_order,
});

export function listRewards(db: Db): Reward[] {
  return (db
    .prepare('SELECT id, member_id, title, icon, cost, recurring, action, scene_entity, active, reached_at, sort_order FROM rewards ORDER BY sort_order, id')
    .all() as unknown as RewardRow[]).map(toReward);
}

export const getReward = (db: Db, id: number): Reward | null => listRewards(db).find((r) => r.id === id) ?? null;

type RewardInput = Omit<Reward, 'id' | 'sort_order' | 'reached'>;
// A reward may run a scene or a script.
const SCENE_RE = /^(scene|script)\.[a-z0-9_]+$/;

export function validateReward(db: Db, input: unknown, base?: Reward): Result<RewardInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return fail('invalid_body');
  const i = input as Record<string, unknown>;
  const keys = ['member_id', 'title', 'icon', 'cost', 'recurring', 'action', 'scene_entity', 'active'];
  for (const k of Object.keys(i)) if (!keys.includes(k)) return fail(`unknown_key_${k}`);
  const pick = (k: string): unknown => (k in i ? i[k] : (base as unknown as Record<string, unknown> | undefined)?.[k]);
  const memberId = pick('member_id');
  if (typeof memberId !== 'number' || !getMember(db, memberId)) return fail('unknown_member');
  const title = cleanText(pick('title'), 40);
  if (!title) return fail('invalid_title');
  const icon = cleanIcon(pick('icon'));
  if (!icon) return fail('invalid_icon');
  const cost = pick('cost');
  if (typeof cost !== 'number' || !Number.isInteger(cost) || cost < 1 || cost > 10000) return fail('invalid_cost');
  const action = pick('action') ?? 'celebrate';
  if (action !== 'celebrate' && action !== 'scene') return fail('invalid_action');
  let scene = pick('scene_entity') ?? null;
  if (action === 'scene') {
    // SECURITY: only scene.* / script.* entities; the call itself still goes through ha/allowlist.ts.
    if (typeof scene !== 'string' || !SCENE_RE.test(scene)) return fail('invalid_scene_entity');
  } else scene = null;
  const recurring = bool01(pick('recurring')) ?? 0;
  const active = bool01(pick('active')) ?? 1;
  return { ok: true, value: { member_id: memberId, title, icon, cost, recurring: recurring === 1, action, scene_entity: scene as string | null, active: active === 1 } };
}

export function createReward(db: Db, r: RewardInput): Reward {
  const count = (db.prepare('SELECT COUNT(*) AS c FROM rewards').get() as { c: number }).c;
  if (count >= MAX_REWARDS) throw new Error('too_many');
  const next = (db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM rewards').get() as { n: number }).n;
  const res = db
    .prepare('INSERT INTO rewards (member_id, title, icon, cost, recurring, action, scene_entity, active, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(r.member_id, r.title, r.icon, r.cost, r.recurring ? 1 : 0, r.action, r.scene_entity, r.active ? 1 : 0, next, now());
  return getReward(db, Number(res.lastInsertRowid))!;
}

export function updateReward(db: Db, id: number, r: RewardInput): Reward | null {
  const res = db
    .prepare('UPDATE rewards SET member_id = ?, title = ?, icon = ?, cost = ?, recurring = ?, action = ?, scene_entity = ?, active = ?, reached_at = NULL WHERE id = ?')
    .run(r.member_id, r.title, r.icon, r.cost, r.recurring ? 1 : 0, r.action, r.scene_entity, r.active ? 1 : 0, id);
  return res.changes ? getReward(db, id) : null;
}

export const deleteReward = (db: Db, id: number): boolean => db.prepare('DELETE FROM rewards WHERE id = ?').run(id).changes > 0;

/** Parent-approved spending: subtracts the cost; one-off rewards are then retired. */
export function redeemReward(db: Db, id: number): Reward & { balance: number } {
  return tx(db, () => {
    const r = getReward(db, id);
    if (!r || !r.active) throw new FamilyError(404, 'not_found');
    const bal = balance(db, r.member_id);
    if (bal < r.cost) throw new FamilyError(409, 'insufficient_points');
    ledger(db, r.member_id, 'redeem', -r.cost, 'reward', `${r.id}:${now()}`);
    if (r.recurring) db.prepare('UPDATE rewards SET reached_at = NULL WHERE id = ?').run(id);
    else db.prepare('UPDATE rewards SET active = 0 WHERE id = ?').run(id);
    settleRewards(db, r.member_id);
    return { ...getReward(db, id)!, balance: balance(db, r.member_id) };
  });
}

// ---------------------------------------------------------------- board (what the wall shows)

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
  /** any_of: the member who took it today (then it is gone for everyone else). */
  taken_by: number | null;
  slots: BoardSlot[];
}

export interface BoardMember {
  id: number;
  name: string;
  role: Role;
  color: string;
  avatar: string;
  ui: 'simple' | 'standard';
  balance: number;
  streak: number;
  left_today: number;
  goal: { id: number; title: string; icon: string; cost: number; reached: boolean } | null;
  /** The last 7 days, oldest first, today last: true = all chores done, false = some missed, null = nothing expected
   *  (or today, still in progress). */
  week: Array<boolean | null>;
}

export interface Board {
  day: string;
  part: Exclude<Part, 'anytime'>;
  members: BoardMember[];
  chores: BoardChore[];
  pending: number;
}

export function board(db: Db, day: string, part: Exclude<Part, 'anytime'>): Board {
  const members = listMembers(db);
  const chores = listChores(db);
  const done = completionsOn(db, day);
  const rewards = listRewards(db).filter((r) => r.active);
  const status = new Map(done.map((c) => [`${c.chore_id}|${c.member_id}`, c.status]));

  const boardChores: BoardChore[] = [];
  for (const c of chores) {
    if (!scheduledOn(c, day)) continue;
    const who = responsibleFor(c, day);
    const takenBy = c.assign_mode === 'any_of' ? (done.find((d) => d.chore_id === c.id)?.member_id ?? null) : null;
    boardChores.push({
      id: c.id, title: c.title, icon: c.icon, points: c.points, part_of_day: c.part_of_day, assign_mode: c.assign_mode,
      requires_approval: c.requires_approval, taken_by: takenBy,
      slots: who.map((m) => {
        const s = status.get(`${c.id}|${m}`);
        return { member_id: m, status: s === 'approved' ? 'done' : s === 'pending_approval' ? 'pending_approval' : 'todo' };
      }),
    });
  }

  return {
    day,
    part,
    members: members.map((m) => {
      const goal = rewards.find((r) => r.member_id === m.id) ?? null;
      const left = boardChores.filter((c) => c.assign_mode !== 'any_of' && c.slots.some((s) => s.member_id === m.id && s.status === 'todo')).length;
      return {
        id: m.id, name: m.name, role: m.role, color: m.color, avatar: m.avatar, ui: effectiveUiMode(m),
        balance: balance(db, m.id), streak: streakOf(db, m.id, day, chores), left_today: left,
        goal: goal ? { id: goal.id, title: goal.title, icon: goal.icon, cost: goal.cost, reached: goal.reached } : null,
        week: weekOf(db, m.id, day, chores),
      };
    }),
    chores: boardChores,
    pending: (db.prepare("SELECT COUNT(*) AS c FROM chore_completions WHERE status = 'pending_approval'").get() as { c: number }).c,
  };
}
