// Family, chores, points ledger, streaks, rewards, approvals.
// COMPLIANCE: test data uses neutral nicknames only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { migrate, openDb } from '../server/db.ts';
import {
  addDays, completeChore, createChore, createMember, localDay, responsibleFor, scheduledOn, streakOf,
  undoChore, validateChore, validateMember,
} from '../server/family.ts';
import type { Chore } from '../server/family.ts';
import { startStack, waitFor } from './helpers.ts';

const H = { 'content-type': 'application/json', 'x-fh': '1' };
const kid = { name: 'Ana', role: 'child', age: 9, color: 'c1', avatar: '🦊' };
const kid2 = { name: 'Dan', role: 'child', age: 5, color: 'c2', avatar: '🐻' };

function freshDb() {
  const db = openDb(':memory:');
  migrate(db);
  return db;
}

async function json(r: Response): Promise<any> {
  return r.json();
}

test('ledger is append-only at the database level', () => {
  const db = freshDb();
  const m = createMember(db, { ...kid, role: 'child', ui_mode: 'auto' } as any);
  db.prepare("INSERT INTO point_ledger (member_id, kind, amount, ref_type, ref_id, created_at) VALUES (?, 'earn', 3, 't', '1', 'x')").run(m.id);
  assert.throws(() => db.prepare('UPDATE point_ledger SET amount = 100').run(), /append-only/);
  assert.throws(() => db.prepare('DELETE FROM point_ledger').run(), /append-only/);
});

test('member validation: names, roles, ages 3-18, colours, unknown keys', () => {
  assert.equal(validateMember(kid).ok, true);
  assert.equal(validateMember({ ...kid, age: 2 }).ok, false);
  assert.equal(validateMember({ ...kid, age: 19 }).ok, false);
  assert.equal(validateMember({ ...kid, age: 7.5 }).ok, false);
  const parent = validateMember({ name: 'Mama', role: 'parent', age: 40, color: 'c3', avatar: '🌷' });
  assert.ok(parent.ok && parent.value.age === null); // parents never store an age
  assert.equal(validateMember({ ...kid, name: 'x'.repeat(25) }).ok, false);
  assert.equal(validateMember({ ...kid, name: '  ' }).ok, false);
  assert.equal(validateMember({ ...kid, color: '#ff0000' }).ok, false);
  assert.equal(validateMember({ ...kid, email: 'a' }).ok, false); // COMPLIANCE: no extra personal fields
  const ctl = validateMember({ ...kid, name: 'A\u0000n\u202ea\u200b' });
  assert.ok(ctl.ok && ctl.value.name === 'Ana'); // control, bidi override and zero-width chars stripped
});

test('chore validation and schedule: tiers, modes, weekdays, rotation', () => {
  const db = freshDb();
  const a = createMember(db, { ...(validateMember(kid) as any).value });
  const b = createMember(db, { ...(validateMember(kid2) as any).value });
  const base = { title: 'Pat', icon: '🛏️', points: 2, part_of_day: 'morning', assign_mode: 'single', assignees: [a.id] };
  assert.equal(validateChore(db, base).ok, true);
  assert.equal(validateChore(db, { ...base, points: 4 }).ok, false);
  assert.equal(validateChore(db, { ...base, assignees: [a.id, b.id] }).ok, false);
  assert.equal(validateChore(db, { ...base, assignees: [999] }).ok, false);
  assert.equal(validateChore(db, { ...base, assign_mode: 'rotation', assignees: [a.id, b.id] }).ok, false); // period required
  assert.equal(validateChore(db, { ...base, weekdays: 0 }).ok, false);

  const rot = createChore(db, (validateChore(db, { ...base, assign_mode: 'rotation', rotation_period: 'daily', assignees: [a.id, b.id] }) as any).value, '2026-12-14');
  assert.deepEqual(responsibleFor(rot, '2026-12-14'), [a.id]);
  assert.deepEqual(responsibleFor(rot, '2026-12-15'), [b.id]);
  assert.deepEqual(responsibleFor(rot, '2026-12-16'), [a.id]);
  const weekly: Chore = { ...rot, rotation_period: 'weekly' };
  assert.deepEqual(responsibleFor(weekly, '2026-12-20'), [a.id]);
  assert.deepEqual(responsibleFor(weekly, '2026-12-21'), [b.id]);
  // weekdays: Monday only (bit 1). 2026-12-14 is a Monday.
  const monday: Chore = { ...rot, weekdays: 2 };
  assert.equal(scheduledOn(monday, '2026-12-14'), true);
  assert.equal(scheduledOn(monday, '2026-12-15'), false);
  assert.equal(scheduledOn(monday, '2026-12-07'), false); // before start_day
});

test('streak: consecutive complete days, empty days are neutral, any_of is bonus-only', () => {
  const db = freshDb();
  const a = createMember(db, (validateMember(kid) as any).value);
  const daily = createChore(db, (validateChore(db, { title: 'Dinți', icon: '🪥', points: 1, part_of_day: 'evening', assign_mode: 'single', assignees: [a.id], weekdays: 127 - 1 }) as any).value, '2026-12-01');
  createChore(db, (validateChore(db, { title: 'Bonus', icon: '⭐', points: 5, part_of_day: 'anytime', assign_mode: 'any_of', assignees: [a.id] }) as any).value, '2026-12-01');
  // 2026-12-13 is a Sunday: no required chore (weekdays without bit 0) -> neutral.
  for (const d of ['2026-12-11', '2026-12-12', '2026-12-14', '2026-12-15']) completeChore(db, daily.id, a.id, d);
  assert.equal(streakOf(db, a.id, '2026-12-15'), 4);
  assert.equal(streakOf(db, a.id, '2026-12-16'), 4); // today not done yet: does not break
  assert.equal(streakOf(db, a.id, '2026-12-17'), 0); // yesterday missed
});

test('http: kiosk ticks chores, earns points, cannot edit; admin edits; ledger audits undo', async () => {
  let now = new Date('2026-12-16T08:00:00Z'); // 10:00 in Bucharest -> morning
  const s = await startStack({ now: () => now });
  try {
    // ingress actor = admin
    let r = await fetch(`${s.base}/api/admin/members`, { method: 'POST', headers: H, body: JSON.stringify(kid) });
    assert.equal(r.status, 201);
    const ana = await json(r);
    const dan = await json(await fetch(`${s.base}/api/admin/members`, { method: 'POST', headers: H, body: JSON.stringify(kid2) }));
    const chore = await json(await fetch(`${s.base}/api/admin/chores`, { method: 'POST', headers: H, body: JSON.stringify({ title: 'Patul', icon: '🛏️', points: 3, part_of_day: 'morning', assign_mode: 'each_of', assignees: [ana.id, dan.id] }) }));
    const anyOf = await json(await fetch(`${s.base}/api/admin/chores`, { method: 'POST', headers: H, body: JSON.stringify({ title: 'Gunoi', icon: '🗑️', points: 2, part_of_day: 'anytime', assign_mode: 'any_of', assignees: [ana.id, dan.id] }) }));

    s.config.trustIngress = false; // from here on: the kiosk
    r = await fetch(`${s.base}/api/admin/members`, { method: 'POST', headers: H, body: JSON.stringify(kid) });
    assert.equal(r.status, 401);
    r = await fetch(`${s.base}/api/family/chores/${chore.id}/complete`, { method: 'POST', body: JSON.stringify({ member_id: ana.id }) });
    assert.equal(r.status, 403, 'CSRF header required');

    const tick = (id: number, member: number, what = 'complete') =>
      fetch(`${s.base}/api/family/chores/${id}/${what}`, { method: 'POST', headers: H, body: JSON.stringify({ member_id: member }) });
    r = await tick(chore.id, ana.id);
    assert.equal(r.status, 200);
    assert.deepEqual(await json(r), { status: 'approved', earned: 3, bonus: 0 });
    assert.equal((await tick(chore.id, ana.id)).status, 409);
    assert.equal((await tick(chore.id, dan.id)).status, 200); // each_of: everyone earns
    assert.equal((await tick(anyOf.id, dan.id)).status, 200);
    r = await tick(anyOf.id, ana.id);
    assert.equal(r.status, 409);
    assert.equal((await json(r)).error, 'already_taken');

    let b = await json(await fetch(`${s.base}/api/family`));
    assert.equal(b.day, '2026-12-16');
    assert.equal(b.part, 'morning');
    assert.equal(b.members.find((m: any) => m.id === ana.id).balance, 3);
    assert.equal(b.members.find((m: any) => m.id === dan.id).balance, 5);
    assert.equal(b.chores.find((c: any) => c.id === anyOf.id).taken_by, dan.id);
    assert.equal(b.members.find((m: any) => m.id === dan.id).ui, 'simple'); // age 5

    // undo is a reversal, never an edit
    assert.equal((await tick(chore.id, ana.id, 'undo')).status, 200);
    s.config.trustIngress = true;
    const led = (await json(await fetch(`${s.base}/api/admin/ledger?member_id=${ana.id}`))).ledger;
    assert.deepEqual(led.map((l: any) => [l.kind, l.amount]), [['adjust', -3], ['earn', 3]]);
    s.config.trustIngress = false;

    // a new day (22:30 UTC = 00:30 in Bucharest): yesterday's ticks no longer apply
    now = new Date('2026-12-16T22:30:00Z');
    b = await json(await fetch(`${s.base}/api/family`));
    assert.equal(b.day, '2026-12-17');
    assert.ok(b.chores.find((c: any) => c.id === chore.id).slots.every((x: any) => x.status === 'todo'));
    assert.equal(b.chores.find((c: any) => c.id === anyOf.id).taken_by, null);
    assert.equal(localDay(now, 'UTC'), '2026-12-16');

    // HA events for automations
    await waitFor(() => s.fake.events.length >= 3);
    assert.ok(s.fake.events.every((e) => e.event_type === 'family_hub_chore_completed'));
    assert.equal(s.fake.events[0]!.data.member, 'Ana');
  } finally {
    await s.stop();
  }
});

test('http: approval flow, rewards reach/redeem with PIN, scene action through the allowlist', async () => {
  const s = await startStack();
  try {
    const post = (p: string, body: unknown) => fetch(`${s.base}${p}`, { method: 'POST', headers: H, body: JSON.stringify(body) });
    const ana = await json(await post('/api/admin/members', kid));
    const chore = await json(await post('/api/admin/chores', { title: 'Teme', icon: '📚', points: 5, part_of_day: 'afternoon', assign_mode: 'single', assignees: [ana.id], requires_approval: true }));
    const reward = await json(await post('/api/admin/rewards', { member_id: ana.id, title: 'Film', icon: '🎬', cost: 5, action: 'scene', scene_entity: 'scene.goodnight' }));
    assert.equal((await post('/api/admin/rewards', { member_id: ana.id, title: 'X', icon: '🎬', cost: 5, action: 'scene', scene_entity: 'lock.front_door' })).status, 400);

    const events: string[] = [];
    const ctrl = new AbortController();
    const sse = await fetch(`${s.base}/api/events`, { signal: ctrl.signal });
    const reader = sse.body!.getReader();
    const pump = (async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        events.push(new TextDecoder().decode(value));
      }
    })().catch(() => {});

    s.config.trustIngress = false;
    let r = await post(`/api/family/chores/${chore.id}/complete`, { member_id: ana.id });
    assert.deepEqual(await json(r), { status: 'pending_approval', earned: 0, bonus: 0 });
    let b = await json(await fetch(`${s.base}/api/family`));
    assert.equal(b.pending, 1);
    assert.equal(b.members[0].balance, 0);
    // the kiosk cannot approve without the PIN
    const approvals = () => fetch(`${s.base}/api/admin/approvals`);
    assert.equal((await approvals()).status, 401);
    s.config.trustIngress = true;
    const list = (await json(await approvals())).approvals;
    assert.equal(list.length, 1);
    assert.equal(list[0].chore_title, 'Teme');
    assert.equal((await post(`/api/admin/approvals/${list[0].id}/approve`, {})).status, 200);
    assert.equal((await post(`/api/admin/approvals/${list[0].id}/approve`, {})).status, 409);

    b = await json(await fetch(`${s.base}/api/family`));
    assert.equal(b.members[0].balance, 5);
    assert.deepEqual(b.members[0].goal, { id: reward.id, title: 'Film', icon: '🎬', cost: 5, reached: true });
    await waitFor(() => events.join('').includes('event: celebrate'));
    await waitFor(() => s.fake.calls.some((c) => c.domain === 'scene' && c.entity_id === 'scene.goodnight'));
    assert.ok(s.fake.events.some((e) => e.event_type === 'family_hub_reward_reached'));

    s.config.trustIngress = false;
    assert.equal((await post(`/api/admin/rewards/${reward.id}/redeem`, {})).status, 401);
    s.config.trustIngress = true;
    r = await post(`/api/admin/rewards/${reward.id}/redeem`, {});
    assert.equal(r.status, 200);
    const red = await json(r);
    assert.equal(red.balance, 0);
    assert.equal(red.active, false); // one-off reward retired
    assert.equal((await post(`/api/admin/rewards/${reward.id}/redeem`, {})).status, 404);
    assert.ok(s.fake.events.some((e) => e.event_type === 'family_hub_reward_redeemed'));

    // recurring reward needs enough points
    const again = await json(await post('/api/admin/rewards', { member_id: ana.id, title: 'Înghețată', icon: '🍦', cost: 3, recurring: true }));
    r = await post(`/api/admin/rewards/${again.id}/redeem`, {});
    assert.equal(r.status, 409);
    assert.equal((await json(r)).error, 'insufficient_points');

    // reject removes the pending tick without touching points
    await post('/api/admin/chores', { title: 'Cameră', icon: '🧹', points: 2, part_of_day: 'evening', assign_mode: 'single', assignees: [ana.id], requires_approval: true });
    const chores = (await json(await fetch(`${s.base}/api/admin/family`))).chores;
    await post(`/api/family/chores/${chores[1].id}/complete`, { member_id: ana.id });
    const p2 = (await json(await approvals())).approvals[0];
    assert.equal((await post(`/api/admin/approvals/${p2.id}/reject`, {})).status, 200);
    b = await json(await fetch(`${s.base}/api/family`));
    assert.equal(b.pending, 0);
    assert.equal(b.members[0].balance, 0);
    ctrl.abort();
    await pump;
  } finally {
    await s.stop();
  }
});

test('http: deleting a member erases them and their history, keeps an anonymous ledger', async () => {
  const s = await startStack();
  try {
    const post = (p: string, body: unknown) => fetch(`${s.base}${p}`, { method: 'POST', headers: H, body: JSON.stringify(body) });
    const ana = await json(await post('/api/admin/members', kid));
    const chore = await json(await post('/api/admin/chores', { title: 'Vase', icon: '🍽️', points: 1, part_of_day: 'evening', assign_mode: 'single', assignees: [ana.id] }));
    await post(`/api/family/chores/${chore.id}/complete`, { member_id: ana.id });
    assert.equal((await fetch(`${s.base}/api/admin/members/${ana.id}`, { method: 'DELETE', headers: H })).status, 200);
    assert.equal((s.db.prepare('SELECT COUNT(*) AS c FROM chore_completions').get() as any).c, 0);
    assert.equal((s.db.prepare('SELECT COUNT(*) AS c FROM members').get() as any).c, 0);
    assert.equal((s.db.prepare('SELECT COUNT(*) AS c FROM point_ledger').get() as any).c, 1);
    const dump = JSON.stringify(s.db.prepare('SELECT * FROM point_ledger').all());
    assert.ok(!dump.includes('Ana'));
  } finally {
    await s.stop();
  }
});

test('streak bonus is paid once at 3 days and taken back if the day is undone', () => {
  const db = freshDb();
  const a = createMember(db, (validateMember(kid) as any).value);
  const c = createChore(db, (validateChore(db, { title: 'Dinți', icon: '🪥', points: 1, part_of_day: 'evening', assign_mode: 'single', assignees: [a.id] }) as any).value, '2026-12-01');
  const day3 = '2026-12-03';
  completeChore(db, c.id, a.id, '2026-12-01');
  completeChore(db, c.id, a.id, addDays(day3, -1));
  const r = completeChore(db, c.id, a.id, day3);
  assert.equal(r.bonus, 2);
  const sum = () => (db.prepare('SELECT COALESCE(SUM(amount),0) AS s FROM point_ledger WHERE member_id = ?').get(a.id) as any).s;
  assert.equal(sum(), 5);
  // undo day 3: point and bonus reversed by new rows
  undoChore(db, c.id, a.id, day3);
  assert.equal(sum(), 2);
  completeChore(db, c.id, a.id, day3);
  assert.equal(sum(), 5); // bonus paid again, never twice at once
});

test('http: points history of one member (wall, read-only): refusals first, then titles, week total, rewards, week dots', async () => {
  const s = await startStack();
  try {
    const call = (method: string, p: string, b?: unknown) => fetch(`${s.base}${p}`, { method, headers: H, body: b === undefined ? undefined : JSON.stringify(b) });
    // ---- refusals
    for (const q of ['', '?member_id=', '?member_id=abc', '?member_id=-1', '?member_id=1.5', '?member_id=1234567890']) {
      assert.equal((await fetch(`${s.base}/api/family/history${q}`)).status, 400, q);
    }
    assert.equal((await fetch(`${s.base}/api/family/history?member_id=999`)).status, 404);
    assert.equal((await call('POST', '/api/family/history?member_id=1', {})).status, 404); // no write route

    const ana = await (await call('POST', '/api/admin/members', kid)).json();
    const dan = await (await call('POST', '/api/admin/members', kid2)).json();
    const chore = await (await call('POST', '/api/admin/chores', { title: 'Patul', icon: '🛏️', points: 3, part_of_day: 'anytime', assign_mode: 'single', assignees: [ana.id] })).json();
    await call('POST', '/api/admin/rewards', { member_id: ana.id, title: 'Film', icon: '🎬', cost: 20 });
    assert.equal((await call('POST', `/api/family/chores/${chore.id}/complete`, { member_id: ana.id })).status, 200);

    const h = await (await fetch(`${s.base}/api/family/history?member_id=${ana.id}`)).json();
    assert.equal(h.balance, 3);
    assert.equal(h.week_total, 3);
    assert.deepEqual(h.items.map((i: any) => [i.kind, i.amount, i.ref, i.title, i.icon]), [['earn', 3, 'chore', 'Patul', '🛏️']]);
    assert.ok(!('ref_id' in h.items[0]) && !('member_id' in h.items[0]), 'no internal ids per row');
    assert.deepEqual(h.rewards.map((r: any) => [r.title, r.cost]), [['Film', 20]]);
    const other = await (await fetch(`${s.base}/api/family/history?member_id=${dan.id}`)).json();
    assert.deepEqual(other.items, []);

    const board = await (await fetch(`${s.base}/api/family`)).json();
    const a = board.members.find((m: any) => m.id === ana.id);
    assert.equal(a.week.length, 7);
    assert.equal(a.week[6], true, 'today complete');
  } finally {
    await s.stop();
  }
});
