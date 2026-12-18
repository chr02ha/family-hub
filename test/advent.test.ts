// Advent calendar. Refusal cases first: module off, future doors (content hidden, cannot be
// opened), unknown calendars, bad door texts / icons, bad settings, a scene that is not offered.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_ADVENT, isIcon, periodOf, validateAdvent } from '../server/advent.ts';
import { validateSettingsPatch } from '../server/settings.ts';
import { startStack, waitFor } from './helpers.ts';

const H = { 'content-type': 'application/json', 'x-fh': '1' };
const j = (r: Response): Promise<any> => r.json();

test('advent: period, active year, season; settings and icon shapes', () => {
  const p = (today: string, s = DEFAULT_ADVENT) => periodOf(s, today);
  assert.deepEqual([p('2026-12-05').year, p('2026-12-05').upTo, p('2026-12-05').inSeason], [2026, 5, true]);
  assert.deepEqual([p('2026-11-20').upTo, p('2026-11-20').inSeason], [0, false]);
  assert.deepEqual([p('2026-11-25').upTo, p('2026-11-25').inSeason], [0, true], 'a week before');
  assert.deepEqual([p('2026-12-31').upTo, p('2026-12-31').inSeason], [24, true], 'a week after');
  assert.deepEqual([p('2027-01-10').year, p('2027-01-10').upTo, p('2027-01-10').inSeason], [2026, 24, false], 'last year stays active for a month');
  assert.deepEqual([p('2027-03-01').year, p('2027-03-01').upTo], [2027, 0]);
  const feb = { ...DEFAULT_ADVENT, month: 2, from: 1, to: 31 };
  assert.equal(p('2027-02-15', feb).to, 28, 'cut to the month');
  const ok = (v: unknown) => validateAdvent(v, DEFAULT_ADVENT) !== null;
  assert.ok(ok({ month: 11, from: 3, to: 20 }) && ok({ members: [1, 2] }) && ok({ scene: 'script.lights' }) && ok({ auto: false }));
  assert.ok(!ok({ month: 13 }) && !ok({ from: 10, to: 5 }) && !ok({ to: 32 }) && !ok({ members: [0] }) && !ok({ members: [1, 1] }));
  assert.ok(ok({ colors: { 0: 'c3', 12: 'accent' } }) && ok({ colors: {} }) && !ok({ colors: { 1: 'c9' } }) && !ok({ colors: { 1: '#ff0000' } }));
  assert.ok(!ok({ colors: { x: 'c1' } }) && !ok({ colors: { '-1': 'c1' } }) && !ok({ colors: ['c1'] }) && !ok({ color: 'c1' }));
  assert.ok(!ok({ scene: 'light.tree' }) && !ok({ auto: 'yes' }) && !ok({ colour: 1 }) && !ok([]) && !ok(null));
  assert.ok(validateSettingsPatch({ advent: { to: 25 } }).ok && !validateSettingsPatch({ advent: { to: 0 } }).ok);
  assert.ok(validateSettingsPatch({ modules: { advent: true } }).ok);
  assert.ok(isIcon('🎁') && isIcon('❄️') && isIcon('👨‍👩‍👧') && !isIcon('a') && !isIcon('🎁 x') && !isIcon('<b>') && !isIcon(''));
});

test('advent end to end: module off, hidden future doors, opening, calendars per member, scene, edit', async () => {
  let now = new Date('2026-12-05T10:00:00Z');
  const s = await startStack({ now: () => now });
  try {
    const req = (m: string, p: string, b?: unknown) => fetch(`${s.base}${p}`, { method: m, headers: H, body: b === undefined ? undefined : JSON.stringify(b) });
    const kiosk = <T>(f: () => Promise<T>): Promise<T> => {
      s.config.trustIngress = false; // the wall: no admin session
      return f().finally(() => (s.config.trustIngress = true));
    };
    // Off by default: nothing is served.
    assert.equal((await req('GET', '/api/advent')).status, 403);
    assert.equal((await req('POST', '/api/advent/open', { day: 1, member_id: 0 })).status, 403);
    assert.equal((await req('PUT', '/api/settings', { modules: { advent: true } })).status, 200);

    // Doors: texts for day 3 (open) and day 20 (future).
    assert.equal((await req('PUT', '/api/admin/advent/doors/3', { text: 'Facem fursecuri', icon: '🍪' })).status, 200);
    assert.equal((await req('PUT', '/api/admin/advent/doors/20', { text: 'Mergem la patinoar', icon: '⛸️' })).status, 200);
    for (const [day, b, err] of [
      ['32', { text: 'x' }, 400], ['123', { text: 'x' }, 404], ['0', { text: 'x' }, 400], ['5', { text: '' }, 400], ['5', { text: 'x'.repeat(201) }, 400],
      ['5', { text: 'a\nb' }, 400], ['5', { icon: 'abc' }, 400], ['5', { text: 'x', color: 1 }, 400],
    ] as const) {
      const r = await req('PUT', `/api/admin/advent/doors/${day}`, b);
      assert.equal(r.status, err, `${day} ${JSON.stringify(b)}`);
    }
    await kiosk(async () => assert.equal((await req('PUT', '/api/admin/advent/doors/5', { text: 'x' })).status, 401));

    // The wall: future doors carry nothing; the admin sees every text.
    const wall = await kiosk(async () => j(await req('GET', '/api/advent')));
    assert.deepEqual([wall.from, wall.to, wall.up_to, wall.year, wall.in_season], [1, 24, 5, 2026, true]);
    assert.deepEqual(wall.calendars, [0], 'no members: one shared calendar');
    assert.deepEqual(wall.doors.find((d: any) => d.day === 3), { day: 3, reached: true, text: 'Facem fursecuri', icon: '🍪' });
    assert.deepEqual(wall.doors.find((d: any) => d.day === 20), { day: 20, reached: false, text: null, icon: null });
    assert.ok(!JSON.stringify(wall).includes('patinoar'), 'SECURITY: a future text never reaches the wall');
    const adm = await j(await req('GET', '/api/advent'));
    assert.equal(adm.doors.find((d: any) => d.day === 20).text, 'Mergem la patinoar');

    // Opening: only reached days, only known calendars; idempotent.
    await kiosk(async () => {
      assert.equal((await req('POST', '/api/advent/open', { day: 6, member_id: 0 })).status, 409);
      assert.equal((await req('POST', '/api/advent/open', { day: 25, member_id: 0 })).status, 400);
      assert.equal((await req('POST', '/api/advent/open', { day: 3, member_id: 7 })).status, 400);
      assert.equal((await req('POST', '/api/advent/open', { day: 3, member_id: 0, x: 1 })).status, 400);
      assert.equal((await req('POST', '/api/advent/open', { day: '3', member_id: 0 })).status, 400);
      assert.deepEqual(await j(await req('POST', '/api/advent/open', { day: 3, member_id: 0 })), { ok: true, opened: true });
      assert.deepEqual(await j(await req('POST', '/api/advent/open', { day: 3, member_id: 0 })), { ok: true, opened: false });
    });
    assert.deepEqual((await j(await req('GET', '/api/advent'))).opened, { 0: [3] });

    // A scene: must be offered; called once per first opening.
    assert.equal((await req('PUT', '/api/settings', { advent: { scene: 'scene.nope' } })).status, 400);
    assert.equal((await req('PUT', '/api/settings', { advent: { scene: 'scene.goodnight' } })).status, 200);
    s.fake.calls.length = 0;
    assert.equal((await req('POST', '/api/advent/open', { day: 4, member_id: 0 })).status, 200);
    await waitFor(() => s.fake.calls.some((c) => c.domain === 'scene' && c.service === 'turn_on'));
    await req('POST', '/api/advent/open', { day: 4, member_id: 0 });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(s.fake.calls.filter((c) => c.domain === 'scene').length, 1, 'an open door does not run it again');

    // One calendar per member (family on): all members, or the chosen ones.
    const ana = await j(await req('POST', '/api/admin/members', { name: 'Ana', role: 'child', age: 9, color: 'c2', avatar: '🦊' }));
    const ion = await j(await req('POST', '/api/admin/members', { name: 'Ion', role: 'child', age: 7, color: 'c3', avatar: '🐸' }));
    assert.deepEqual((await j(await req('GET', '/api/advent'))).calendars, [ana.id, ion.id]);
    assert.equal((await req('PUT', '/api/settings', { advent: { members: [ion.id] } })).status, 200);
    assert.deepEqual((await j(await req('GET', '/api/advent'))).calendars, [ion.id]);
    assert.equal((await req('POST', '/api/advent/open', { day: 1, member_id: ana.id })).status, 400);
    assert.equal((await req('POST', '/api/advent/open', { day: 1, member_id: ion.id })).status, 200);
    assert.equal((await req('PUT', '/api/settings', { modules: { family: false } })).status, 200);
    assert.deepEqual((await j(await req('GET', '/api/advent'))).calendars, [0], 'family off: the shared calendar');
    assert.equal((await req('PUT', '/api/settings', { modules: { family: true } })).status, 200);

    // Openings are kept per year: next year starts with every door shut (no reset needed).
    const after = await j(await req('GET', '/api/advent'));
    assert.deepEqual(after.opened, { [ion.id]: [1] });
    assert.equal((await req('POST', '/api/admin/advent/reset')).status, 404, 'no "close every door" any more');

    // A new day opens one more door.
    now = new Date('2026-12-06T10:00:00Z');
    assert.equal((await req('POST', '/api/advent/open', { day: 6, member_id: ion.id })).status, 200);

    // Backups carry the doors and the openings.
    const backup = await j(await req('GET', '/api/admin/backup'));
    assert.equal(backup.tables.advent_doors.length, 2);
    assert.equal(backup.tables.advent_opened.length, 4);
  } finally {
    await s.stop();
  }
});
