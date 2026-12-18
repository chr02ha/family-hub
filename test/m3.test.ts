// Notes, countdowns, calendars through HA (REST read, service/WS write), agenda.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { countdownTag, eventMember, memberTag, validateEvent, zonedToIso } from '../server/agenda.ts';
import { startStack } from './helpers.ts';

const H = { 'content-type': 'application/json', 'x-fh': '1' };
const j = (r: Response): Promise<any> => r.json();

test('wall time in the family time zone becomes ISO with the right offset (incl. DST)', () => {
  assert.equal(zonedToIso('2026-12-16T10:00', 'Europe/Bucharest'), '2026-12-16T10:00:00+02:00');
  assert.equal(zonedToIso('2026-07-01T10:00', 'Europe/Bucharest'), '2026-07-01T10:00:00+03:00');
  assert.equal(zonedToIso('2026-03-29T05:00', 'Europe/Bucharest'), '2026-03-29T05:00:00+03:00'); // after the switch
  assert.equal(zonedToIso('2026-12-16T10:00', 'UTC'), '2026-12-16T10:00:00+00:00');
  assert.equal(zonedToIso('2026-12-16 10:00', 'UTC'), null);
  const allDay = validateEvent({ summary: 'Tabără', all_day: true, start: '2026-12-20', end: '2026-12-22' }, 'UTC');
  assert.ok(allDay.ok && allDay.value.end === '2026-12-23'); // HA end date is exclusive
  assert.equal(validateEvent({ summary: 'x', all_day: false, start: '2026-12-20T10:00', end: '2026-12-20T09:00' }, 'UTC').ok, false);
  assert.equal(validateEvent({ summary: '', all_day: true, start: '2026-12-20', end: '2026-12-20' }, 'UTC').ok, false);
});

test('event member: own calendar wins, the shared calendar uses a numeric tag, unknown tags are ignored', () => {
  assert.equal(memberTag('family-hub:member=12'), 12);
  assert.equal(memberTag('Adus de mama\nfamily-hub:member=3'), 3);
  assert.equal(memberTag('family-hub:member=abc'), null);
  assert.equal(memberTag(null), null);
  assert.equal(countdownTag('family-hub:member=3 family-hub:countdown=seconds'), 'seconds');
  assert.equal(countdownTag('family-hub:countdown=weeks'), null);
  assert.equal(countdownTag('countdown=hours'), null);
  const known = new Set([3, 12]);
  assert.equal(eventMember(5, 12, known), 5); // member-owned calendar
  assert.equal(eventMember(null, 12, known), 12); // shared calendar + tag
  assert.equal(eventMember(null, 99, known), null); // deleted member
  assert.equal(eventMember(null, null, known), null);
});

test('countdowns: days left in the family time zone, past ones disappear', async () => {
  let now = new Date('2026-12-16T21:30:00Z'); // 23:30 in Bucharest, still the 16th
  const s = await startStack({ now: () => now });
  try {
    const post = (p: string, b: unknown) => fetch(`${s.base}${p}`, { method: 'POST', headers: H, body: JSON.stringify(b) });
    await post('/api/admin/countdowns', { title: 'Crăciun', icon: '🎄', date: '2026-12-25' });
    await post('/api/admin/countdowns', { title: 'Ieri', icon: '📅', date: '2026-12-15' });
    assert.equal((await post('/api/admin/countdowns', { title: 'x', icon: '📅', date: '2026-02-30' })).status, 400);
    let a = await j(await fetch(`${s.base}/api/agenda`));
    assert.deepEqual(a.countdowns.map((c: any) => [c.title, c.days]), [['Crăciun', 9]]);
    // the past one is gone from the database too (data minimization), not only from the wall
    assert.deepEqual((s.db.prepare('SELECT title FROM countdowns').all() as Array<{ title: string }>).map((r) => r.title), ['Crăciun']);
    now = new Date('2026-12-16T22:30:00Z'); // 00:30 on the 17th in Bucharest
    a = await j(await fetch(`${s.base}/api/agenda`));
    assert.equal(a.countdowns[0].days, 8);
    assert.equal(a.countdowns[0].unit, 'days');
    assert.equal(a.countdowns[0].time, null);

    // hours / minutes / seconds: a time of day, `at` is the exact instant in the family zone
    assert.equal((await post('/api/admin/countdowns', { title: 'x', icon: '📅', date: '2026-12-17', time: '25:00', unit: 'hours' })).status, 400);
    assert.equal((await post('/api/admin/countdowns', { title: 'x', icon: '📅', date: '2026-12-17', time: '18:30', unit: 'weeks' })).status, 400);
    assert.equal((await post('/api/admin/countdowns', { title: 'x', icon: '📅', date: '2026-12-17', time: '18:30', extra: 1 })).status, 400);
    const party = await j(await post('/api/admin/countdowns', { title: 'Petrecere', icon: '🎉', date: '2026-12-17', time: '18:30', unit: 'seconds' }));
    assert.equal(party.unit, 'seconds');
    a = await j(await fetch(`${s.base}/api/agenda`));
    const p = a.countdowns.find((c: any) => c.id === party.id);
    assert.equal(p.at, Date.parse('2026-12-17T18:30:00+02:00'));
    assert.equal(p.days, 0);
    assert.equal(a.countdowns[0].id, party.id); // sooner first
    const r = await fetch(`${s.base}/api/admin/countdowns/${party.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ unit: 'minutes', time: null }) });
    assert.equal((await j(r)).unit, 'minutes');
    a = await j(await fetch(`${s.base}/api/agenda`));
    assert.equal(a.countdowns.find((c: any) => c.id === party.id).at, Date.parse('2026-12-17T00:00:00+02:00')); // no time = midnight
  } finally {
    await s.stop();
  }
});

test('calendars: link per member, agenda from HA without location, create/update/delete through HA', async () => {
  const s = await startStack();
  try {
    const post = (p: string, b: unknown) => fetch(`${s.base}${p}`, { method: 'POST', headers: H, body: JSON.stringify(b) });
    const put = (p: string, b: unknown) => fetch(`${s.base}${p}`, { method: 'PUT', headers: H, body: JSON.stringify(b) });
    const ana = await j(await post('/api/admin/members', { name: 'Ana', role: 'child', age: 9, color: 'c1', avatar: '🦊' }));
    const cals = await j(await fetch(`${s.base}/api/admin/calendars`));
    assert.deepEqual(cals.available.map((c: any) => c.entity_id).sort(), ['calendar.ana', 'calendar.family', 'calendar.holidays', 'calendar.school']);
    assert.equal((await put('/api/admin/calendars', { links: [{ entity_id: 'light.living' }] })).status, 400);
    assert.equal((await put('/api/admin/calendars', { links: [{ entity_id: 'calendar.ana', member_id: 999 }] })).status, 400);
    assert.equal((await put('/api/admin/calendars', { links: [{ entity_id: 'calendar.family' }, { entity_id: 'calendar.ana', member_id: ana.id }] })).status, 200);

    let a = await j(await fetch(`${s.base}/api/agenda`));
    assert.equal(a.calendars_ok, true);
    const swim = a.events.find((e: any) => e.summary === 'Înot');
    assert.equal(swim.member_id, ana.id);
    assert.equal(swim.calendar, 'calendar.ana');
    assert.ok(swim.uid);
    assert.ok(a.events.some((e: any) => e.summary === 'Excursie' && e.all_day));
    assert.ok(!JSON.stringify(a).includes('not forwarded')); // COMPLIANCE: location dropped
    assert.equal(a.next.kind, 'event');
    assert.ok(Date.parse(a.next.event.end) > Date.now() || a.next.event.all_day);

    // writes: the server picks the calendar from the member (own linked calendar, else the shared one)
    const ev = { member_id: null, summary: 'Ședință cu părinții', all_day: false, start: '2030-01-10T18:00', end: '2030-01-10T19:00' };
    assert.equal((await post('/api/admin/events', { ...ev, member_id: undefined })).status, 400);
    assert.equal((await post('/api/admin/events', { ...ev, member_id: 999 })).status, 400);
    assert.equal((await post('/api/admin/events', { ...ev, end: '2030-01-10T17:00' })).status, 400);
    assert.equal((await post('/api/admin/events', { ...ev, countdown: 'weeks' })).status, 400);
    assert.ok(!s.fake.calls.some((c) => c.service === 'create_event'), 'nothing written on a refused request');
    s.config.trustIngress = false;
    assert.equal((await post('/api/admin/events', ev)).status, 401);
    assert.equal((await post('/api/admin/events/delete', { calendar: 'calendar.ana', uid: swim.uid })).status, 401);
    s.config.trustIngress = true;
    assert.equal((await post('/api/admin/events', ev)).status, 201);
    const created = s.fake.calls.find((c) => c.service === 'create_event')!;
    assert.equal(created.data.start_date_time, '2030-01-10T18:00:00+02:00');
    assert.equal(created.entity_id, 'calendar.family');
    assert.equal(created.data.description, undefined); // family event: no tag

    // a member without an own calendar: shared calendar + numeric tag; own calendar: no tag
    const tata = await j(await post('/api/admin/members', { name: 'Tata', role: 'parent', color: 'c2', avatar: '🦉' }));
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest' }).format(Date.now() + 86_400_000); // tomorrow: inside the agenda window
    const soon = { ...ev, start: `${day}T18:00`, end: `${day}T19:00` };
    s.fake.calls.length = 0;
    assert.equal((await post('/api/admin/events', { ...soon, member_id: tata.id, summary: 'Dentist', countdown: 'hours' })).status, 201);
    assert.equal(s.fake.calls[0]!.entity_id, 'calendar.family');
    assert.equal(s.fake.calls[0]!.data.description, `family-hub:member=${tata.id} family-hub:countdown=hours`);
    assert.equal((await post('/api/admin/events', { ...soon, member_id: ana.id, summary: 'Pian' })).status, 201);
    assert.equal(s.fake.calls[1]!.entity_id, 'calendar.ana');
    assert.equal(s.fake.calls[1]!.data.description, undefined);
    a = await j(await fetch(`${s.base}/api/agenda`));
    assert.equal(a.events.find((e: any) => e.summary === 'Dentist').member_id, tata.id);
    assert.equal(a.events.find((e: any) => e.summary === 'Pian').member_id, ana.id);
    assert.ok(!JSON.stringify(a).includes('family-hub:member'), 'descriptions never reach the browser');
    // An event with a countdown is ONE calendar event: the wall also counts down to it, nothing is copied.
    assert.equal(a.events.find((e: any) => e.summary === 'Dentist').countdown, 'hours');
    assert.equal(a.events.find((e: any) => e.summary === 'Pian').countdown, null);
    const cd = a.countdowns.find((c: any) => c.title === 'Dentist');
    assert.deepEqual([cd.id, cd.date, cd.time, cd.unit, cd.member_id, cd.event.summary], [null, day, '18:00', 'hours', tata.id, 'Dentist']);
    assert.equal(cd.at, Date.parse(a.events.find((e: any) => e.summary === 'Dentist').start));
    assert.ok(!(await j(await fetch(`${s.base}/api/admin/countdowns`))).countdowns.some((c: any) => c.title === 'Dentist'), 'no stored copy');
    assert.ok(!JSON.stringify(a).includes('family-hub:'), 'tags never reach the browser');

    const patch = await fetch(`${s.base}/api/admin/events`, { method: 'PATCH', headers: H, body: JSON.stringify({ calendar: 'calendar.ana', uid: swim.uid, member_id: ana.id, summary: 'Înot (bazin mare)', all_day: false, start: swim.start.slice(0, 16), end: swim.end.slice(0, 16) }) });
    assert.equal(patch.status, 200);
    a = await j(await fetch(`${s.base}/api/agenda`));
    assert.ok(a.events.some((e: any) => e.summary === 'Înot (bazin mare)'));

    // moving an event to a member without an own calendar: created in the shared one, then removed here
    const dentist = a.events.find((e: any) => e.summary === 'Dentist');
    const move = (b: object) => fetch(`${s.base}/api/admin/events`, { method: 'PATCH', headers: H, body: JSON.stringify(b) });
    assert.equal((await move({ calendar: dentist.calendar, uid: dentist.uid, member_id: 999, summary: 'Dentist', all_day: false, start: soon.start, end: soon.end })).status, 400);
    assert.equal((await move({ calendar: dentist.calendar, uid: dentist.uid, member_id: null, summary: 'Dentist', all_day: false, start: soon.start, end: soon.end, countdown: 'days' })).status, 200);
    assert.equal(s.fake.calls.at(-1)!.data.event.description, 'family-hub:countdown=days');
    a = await j(await fetch(`${s.base}/api/agenda`));
    assert.equal(a.events.find((e: any) => e.summary === 'Dentist').member_id, null); // same calendar, member tag removed
    assert.equal(a.countdowns.find((c: any) => c.title === 'Dentist').unit, 'days');
    assert.equal((await move({ calendar: dentist.calendar, uid: dentist.uid, member_id: null, summary: 'Dentist', all_day: false, start: soon.start, end: soon.end, countdown: null })).status, 200);
    a = await j(await fetch(`${s.base}/api/agenda`));
    assert.ok(!a.countdowns.some((c: any) => c.title === 'Dentist'), 'countdown switched off');
    assert.equal((await move({ calendar: dentist.calendar, uid: dentist.uid, member_id: null, summary: 'Dentist', all_day: false, start: soon.start, end: soon.end, countdown: 'weeks' })).status, 400);

    // A countdown event far ahead (holiday in two months): counted down to, but not in the 14-day columns.
    const far = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest' }).format(Date.now() + 60 * 86_400_000);
    assert.equal((await post('/api/admin/events', { member_id: null, summary: 'Vacanță', all_day: true, start: far, end: far, countdown: 'days' })).status, 201);
    a = await j(await fetch(`${s.base}/api/agenda`));
    assert.ok(!a.events.some((e: any) => e.summary === 'Vacanță'));
    const vac = a.countdowns.find((c: any) => c.title === 'Vacanță');
    assert.deepEqual([vac.days, vac.time, vac.event.all_day], [60, null, true]);
    const pian = a.events.find((e: any) => e.summary === 'Pian');
    assert.equal((await move({ calendar: 'calendar.ana', uid: pian.uid, recurrence_id: '20300110', member_id: tata.id, summary: 'Pian', all_day: false, start: soon.start, end: soon.end })).status, 409);
    assert.equal((await move({ calendar: 'calendar.ana', uid: pian.uid, member_id: tata.id, summary: 'Pian', all_day: false, start: soon.start, end: soon.end })).status, 200);
    a = await j(await fetch(`${s.base}/api/agenda`));
    const moved = a.events.filter((e: any) => e.summary === 'Pian');
    assert.deepEqual(moved.map((e: any) => [e.calendar, e.member_id]), [['calendar.family', tata.id]]);

    // no shared calendar linked: family events and members without a calendar cannot be written
    assert.equal((await put('/api/admin/calendars', { links: [{ entity_id: 'calendar.ana', member_id: ana.id }] })).status, 200);
    assert.equal((await post('/api/admin/events', ev)).status, 409);
    assert.equal((await post('/api/admin/events', { ...ev, member_id: tata.id })).status, 409);
    assert.equal((await put('/api/admin/calendars', { links: [{ entity_id: 'calendar.family' }, { entity_id: 'calendar.ana', member_id: ana.id }] })).status, 200);

    assert.equal((await post('/api/admin/events/delete', { calendar: 'calendar.ana', uid: swim.uid })).status, 200);
    assert.equal((await post('/api/admin/events/delete', { calendar: 'calendar.ana', uid: swim.uid })).status, 502); // HA: unknown uid
    a = await j(await fetch(`${s.base}/api/agenda`));
    assert.ok(!a.events.some((e: any) => e.calendar === 'calendar.ana'));
  } finally {
    await s.stop();
  }
});

test('calendar features: read-only calendars are shown but never written; no-update calendars edit by create + delete', async () => {
  const s = await startStack();
  try {
    const post = (p: string, b: unknown) => fetch(`${s.base}${p}`, { method: 'POST', headers: H, body: JSON.stringify(b) });
    const put = (p: string, b: unknown) => fetch(`${s.base}${p}`, { method: 'PUT', headers: H, body: JSON.stringify(b) });
    const patch = (b: unknown) => fetch(`${s.base}/api/admin/events`, { method: 'PATCH', headers: H, body: JSON.stringify(b) });
    const ana = await j(await post('/api/admin/members', { name: 'Ana', role: 'child', age: 9, color: 'c1', avatar: '🦊' }));
    // holidays (read-only) is linked FIRST as a shared calendar: writes must skip it
    const links = [{ entity_id: 'calendar.holidays' }, { entity_id: 'calendar.school' }, { entity_id: 'calendar.ana', member_id: ana.id }];
    assert.equal((await put('/api/admin/calendars', { links })).status, 200);
    let a = await j(await fetch(`${s.base}/api/agenda`));
    assert.equal(a.events.find((e: any) => e.summary === 'Zi liberă').editable, false);
    assert.equal(a.events.find((e: any) => e.summary === 'Înot').editable, true);

    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest' }).format(Date.now() + 86_400_000);
    const ev = { member_id: null, summary: 'Ședință', all_day: false, start: `${day}T18:00`, end: `${day}T19:00` };
    s.fake.calls.length = 0;
    assert.equal((await post('/api/admin/events', ev)).status, 201);
    assert.equal(s.fake.calls[0]!.entity_id, 'calendar.school'); // first WRITABLE shared calendar

    // school cannot update: an edit is a new event + deleting the old one, never calendar/event/update
    a = await j(await fetch(`${s.base}/api/agenda`));
    const meeting = a.events.find((e: any) => e.summary === 'Ședință');
    assert.equal(meeting.editable, true);
    assert.equal((await patch({ ...ev, calendar: 'calendar.school', uid: meeting.uid, recurrence_id: '20261217', summary: 'Ședință 2' })).status, 409);
    s.fake.calls.length = 0;
    assert.equal((await patch({ ...ev, calendar: 'calendar.school', uid: meeting.uid, summary: 'Ședință 2' })).status, 200);
    assert.deepEqual(s.fake.calls.map((c) => c.service), ['create_event', 'delete']);
    a = await j(await fetch(`${s.base}/api/agenda`));
    assert.deepEqual(a.events.filter((e: any) => e.summary.startsWith('Ședință')).map((e: any) => e.summary), ['Ședință 2']);

    // read-only: no edit, no delete, nothing reaches HA
    const holiday = a.events.find((e: any) => e.summary === 'Zi liberă');
    s.fake.calls.length = 0;
    const r1 = await patch({ member_id: null, summary: 'x', all_day: true, start: holiday.start, end: holiday.start, calendar: 'calendar.holidays', uid: holiday.uid });
    assert.equal(r1.status, 409);
    assert.equal((await j(r1)).error, 'read_only_calendar');
    assert.equal((await post('/api/admin/events/delete', { calendar: 'calendar.holidays', uid: holiday.uid })).status, 409);
    assert.equal(s.fake.calls.length, 0);

    // only a read-only shared calendar left: family events have nowhere to go
    assert.equal((await put('/api/admin/calendars', { links: [{ entity_id: 'calendar.holidays' }, { entity_id: 'calendar.ana', member_id: ana.id }] })).status, 200);
    assert.equal((await post('/api/admin/events', ev)).status, 409);
    assert.equal((await post('/api/admin/events', { ...ev, member_id: ana.id })).status, 201); // own calendar still fine
  } finally {
    await s.stop();
  }
});

test('dashboard edit mode: the wall edits notes and events only with a PIN session token', async () => {
  const s = await startStack();
  try {
    const pin = String(100000 + (randomBytes(3).readUIntBE(0, 3) % 900000)); // random per run
    assert.equal((await fetch(`${s.base}/api/admin/pin`, { method: 'POST', headers: H, body: JSON.stringify({ pin }) })).status, 200);
    await fetch(`${s.base}/api/admin/calendars`, { method: 'PUT', headers: H, body: JSON.stringify({ links: [{ entity_id: 'calendar.family' }] }) });
    s.config.trustIngress = false; // from here on: the wall
    const note = { kind: 'shopping', text: 'Ouă' };
    const ev = { member_id: null, summary: 'Ședință', all_day: true, start: '2026-12-20', end: '2026-12-20' };
    assert.equal((await fetch(`${s.base}/api/admin/notes`, { method: 'POST', headers: H, body: JSON.stringify(note) })).status, 401);
    assert.equal((await fetch(`${s.base}/api/admin/events`, { method: 'POST', headers: H, body: JSON.stringify(ev) })).status, 401);
    const login = await (await fetch(`${s.base}/api/admin/login`, { method: 'POST', headers: H, body: JSON.stringify({ pin }) })).json();
    const A = { ...H, 'x-admin-token': login.token };
    const n = await (await fetch(`${s.base}/api/admin/notes`, { method: 'POST', headers: A, body: JSON.stringify(note) })).json();
    assert.equal((await fetch(`${s.base}/api/admin/notes/${n.id}`, { method: 'PATCH', headers: A, body: JSON.stringify({ text: 'Ouă (10)' }) })).status, 200);
    assert.equal((await fetch(`${s.base}/api/admin/events`, { method: 'POST', headers: A, body: JSON.stringify(ev) })).status, 201);
    await fetch(`${s.base}/api/admin/logout`, { method: 'POST', headers: A, body: '{}' }); // "Done"
    assert.equal((await fetch(`${s.base}/api/admin/notes/${n.id}`, { method: 'DELETE', headers: A })).status, 401);
  } finally {
    await s.stop();
  }
});

test('agenda: an event that exists twice (same member, title and times, e.g. a calendar synced twice) is shown once', async () => {
  const s = await startStack();
  try {
    const post = (p: string, b: unknown) => fetch(`${s.base}${p}`, { method: 'POST', headers: H, body: JSON.stringify(b) });
    const put = (p: string, b: unknown) => fetch(`${s.base}${p}`, { method: 'PUT', headers: H, body: JSON.stringify(b) });
    const ana = await j(await post('/api/admin/members', { name: 'Ana', role: 'child', age: 9, color: 'c1', avatar: '🦊' }));
    assert.equal((await put('/api/admin/calendars', { links: [{ entity_id: 'calendar.family' }, { entity_id: 'calendar.ana', member_id: ana.id }] })).status, 200);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest' }).format(Date.now() + 86_400_000);
    const ev = { member_id: ana.id, summary: 'Școală', all_day: false, start: `${day}T08:00`, end: `${day}T11:00` };
    assert.equal((await post('/api/admin/events', ev)).status, 201);
    assert.equal((await post('/api/admin/events', { ...ev, summary: ' școală ' })).status, 201); // same text, other case/spaces
    assert.equal((await post('/api/admin/events', { ...ev, member_id: null })).status, 201); // the family's: a different event
    assert.equal((await post('/api/admin/events', { ...ev, end: `${day}T12:00` })).status, 201); // other times: different
    const a = await j(await fetch(`${s.base}/api/agenda`));
    const mine = a.events.filter((e: any) => e.summary.trim().toLowerCase() === 'școală');
    assert.equal(mine.filter((e: any) => e.member_id === ana.id && e.end.includes('T11:00')).length, 1);
    assert.equal(mine.filter((e: any) => e.member_id === null).length, 1);
    assert.equal(mine.filter((e: any) => e.end.includes('T12:00')).length, 1);
  } finally {
    await s.stop();
  }
});
