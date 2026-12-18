// Device widgets: mixed widgets of devices and sensors, items added per widget. Refusals first.
import assert from 'node:assert/strict';
import test from 'node:test';
import { migrate, openDb } from '../server/db.ts';
import { startStack } from './helpers.ts';

const H = { 'content-type': 'application/json', 'x-fh': '1' };

test('groups: create / rename / style / delete with refusals; items per widget; order per widget; delete takes items and control', async () => {
  const s = await startStack();
  try {
    const req = (method: string, path: string, body?: unknown) =>
      fetch(`${s.base}${path}`, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
    const json = async (r: Promise<Response>) => (await r).json() as Promise<any>;
    for (const bad of [{ name: 'x'.repeat(41) }, { style: 'cards' }, { foo: 1 }, 'x', { name: 5 }]) {
      assert.equal((await req('POST', '/api/admin/groups', bad)).status, 400, JSON.stringify(bad));
    }
    assert.equal((await req('PATCH', '/api/admin/groups/99', { name: 'X' })).status, 404);
    assert.equal((await req('DELETE', '/api/admin/groups/99')).status, 404);

    // The first device with no widget named creates the first widget.
    const light = await json(req('POST', '/api/admin/bindings', { entity_id: 'light.living' }));
    let dash = await json(req('GET', '/api/dashboard'));
    assert.equal(dash.groups.length, 1);
    assert.equal(light.group_id, dash.groups[0].id);
    const g1 = dash.groups[0].id;
    const g2 = (await json(req('POST', '/api/admin/groups', { name: ' Bucătărie ', style: 'icons' }))).id;
    // The same entity may sit in two widgets; once per widget.
    const again = await json(req('POST', '/api/admin/bindings', { entity_id: 'light.living', group: g2 }));
    assert.equal((await req('POST', '/api/admin/bindings', { entity_id: 'light.living', group: g2 })).status, 409);
    const coffee = await json(req('POST', '/api/admin/bindings', { entity_id: 'switch.coffee', group: g2 }));
    dash = await json(req('GET', '/api/dashboard'));
    assert.deepEqual(dash.groups.find((g: any) => g.id === g2), { id: g2, name: 'Bucătărie', style: 'icons' });
    assert.deepEqual(dash.bindings.filter((b: any) => b.group_id === g2).map((b: any) => b.entity_id), ['light.living', 'switch.coffee']);
    // Order: one widget at a time, all of its ids.
    assert.equal((await req('PUT', '/api/admin/bindings-order', { ids: [coffee.id, light.id] })).status, 409);
    assert.equal((await req('PUT', '/api/admin/bindings-order', { ids: [coffee.id] })).status, 409);
    assert.equal((await req('PUT', '/api/admin/bindings-order', { ids: [coffee.id, again.id] })).status, 200);
    dash = await json(req('GET', '/api/dashboard'));
    assert.deepEqual(dash.bindings.filter((b: any) => b.group_id === g2).map((b: any) => b.entity_id), ['switch.coffee', 'light.living']);
    assert.equal((await req('PATCH', `/api/admin/groups/${g2}`, { name: null, style: 'tiles' })).status, 200);

    // Deleting a widget takes its items; an entity left nowhere can no longer be controlled.
    assert.equal((await req('DELETE', `/api/admin/groups/${g2}`)).status, 200);
    dash = await json(req('GET', '/api/dashboard'));
    assert.deepEqual(dash.bindings.map((b: any) => b.entity_id), ['light.living']);
    assert.equal((await req('POST', '/api/control', { service: 'switch.toggle', entity_id: 'switch.coffee' })).status, 403);
    assert.equal((await req('POST', '/api/control', { service: 'light.toggle', entity_id: 'light.living' })).status, 200);
    assert.equal(g1, dash.groups[0].id);

    // At most 12 widgets; the wall without an admin session cannot change them.
    for (let i = dash.groups.length; i < 12; i++) assert.equal((await req('POST', '/api/admin/groups', {})).status, 201);
    assert.equal((await req('POST', '/api/admin/groups', {})).status, 409);
    s.config.trustIngress = false;
    assert.equal((await req('POST', '/api/admin/groups', {})).status, 401);
    assert.equal((await req('PATCH', `/api/admin/groups/${g1}`, { name: 'X' })).status, 401);
    assert.equal((await req('DELETE', `/api/admin/groups/${g1}`)).status, 401);
  } finally {
    await s.stop();
  }
});

test("groups migration: today's Home becomes widgets 1-4 (no plans: devices / scenes / thermostats / charts; with plans: one icon row)", () => {
  const seed = (withPlan: boolean) => {
    const db = openDb(':memory:');
    migrate(db, 11);
    const now = new Date().toISOString();
    const add = db.prepare("INSERT INTO ha_bindings (page, entity_id, label, sort_order, created_at) VALUES ('main', ?, ?, ?, ?)");
    add.run('light.living', null, 0, now);
    add.run('scene.goodnight', 'Noapte', 1, now);
    add.run('climate.living', null, 2, now);
    add.run('sensor.energy_today', null, 3, now);
    db.prepare("INSERT INTO stat_tiles (entity_id, label, sort_order, created_at, show_name) VALUES ('sensor.living_temperature', 'Temp', 1, ?, 0)").run(now);
    if (withPlan) db.prepare("INSERT INTO floorplans (name, image, mime, created_at) VALUES ('Parter', 'x.png', 'image/png', ?)").run(now);
    migrate(db);
    const groups = db.prepare('SELECT id, name, style FROM device_groups ORDER BY id').all().map((r) => ({ ...r }));
    const items = db.prepare('SELECT page, entity_id, label, show_name, display FROM ha_bindings ORDER BY page, sort_order').all().map((r) => ({ ...r }));
    return { groups, items };
  };
  const a = seed(false);
  assert.deepEqual(a.groups, [
    { id: 1, name: null, style: 'tiles' }, { id: 2, name: null, style: 'tiles' }, { id: 3, name: null, style: 'tiles' }, { id: 4, name: null, style: 'tiles' },
  ]);
  assert.deepEqual(a.items.map((i: any) => `${i.page}:${i.entity_id}:${i.display ?? ''}`), [
    'g1:light.living:', 'g1:sensor.energy_today:', 'g2:scene.goodnight:', 'g3:climate.living:', 'g4:sensor.living_temperature:chart',
  ]);
  assert.equal((a.items.find((i: any) => i.page === 'g4') as any).show_name, 0); // the chart keeps its label and name choice
  assert.equal((a.items.find((i: any) => i.page === 'g4') as any).label, 'Temp');
  const b = seed(true);
  assert.deepEqual(b.groups.map((g: any) => `${g.id}:${g.style}`), ['1:icons', '4:tiles']);
  assert.deepEqual(b.items.filter((i: any) => i.page === 'g1').map((i: any) => i.entity_id), ['light.living', 'scene.goodnight', 'climate.living', 'sensor.energy_today']);
});

test('charts: periods 15 min - 30 days by binding id only; default period, thresholds; thermostat presets', async () => {
  const s = await startStack();
  try {
    const call = (method: string, p: string, b?: unknown) => fetch(`${s.base}${p}`, { method, headers: H, body: b === undefined ? undefined : JSON.stringify(b) });
    const chart = await (await call('POST', '/api/admin/bindings', { entity_id: 'sensor.living_temperature', display: 'chart' })).json();
    const energy = await (await call('POST', '/api/admin/bindings', { entity_id: 'sensor.energy_today', display: 'chart' })).json();
    const light = await (await call('POST', '/api/admin/bindings', { entity_id: 'light.living' })).json();
    const climate = await (await call('POST', '/api/admin/bindings', { entity_id: 'climate.living' })).json();

    // ---- refusals
    for (const q of ['', '?id=1', `?id=${chart.id}`, `?id=${chart.id}&period=2h`, `?id=x&period=1h`, '?id=-1&period=1h', `?id=sensor.living_temperature&period=1h`]) {
      assert.equal((await fetch(`${s.base}/api/stats/series${q}`)).status, 400, q);
    }
    assert.equal((await fetch(`${s.base}/api/stats/series?id=${light.id}&period=1h`)).status, 404, 'not a chart');
    assert.equal((await fetch(`${s.base}/api/stats/series?id=99999&period=1h`)).status, 404);
    for (const b of [{ period: '2h' }, { period: 5 }]) assert.equal((await call('PATCH', `/api/admin/bindings/${chart.id}`, b)).status, 400);
    assert.equal((await call('PATCH', `/api/admin/bindings/${light.id}`, { period: '1h' })).status, 400, 'sensors only');
    for (const p of [[], [4], [36], [20, 21, 22, 23], [20.3], ['20'], 'x']) assert.equal((await call('PATCH', `/api/admin/bindings/${climate.id}`, { presets: p })).status, 400, JSON.stringify(p));
    assert.equal((await call('PATCH', `/api/admin/bindings/${light.id}`, { presets: [20] })).status, 400, 'thermostats only');
    s.config.trustIngress = false;
    assert.equal((await call('PATCH', `/api/admin/bindings/${chart.id}`, { period: '1h' })).status, 401);
    s.config.trustIngress = true;

    // ---- periods: number of points and source
    const want: Record<string, [number, string]> = { '15m': [15, 'history'], '30m': [30, 'history'], '1h': [12, '5minute'], '8h': [96, '5minute'], '12h': [144, '5minute'], '24h': [24, 'hour'], '7d': [7, 'day'], '30d': [30, 'day'] };
    for (const [period, [n, src]] of Object.entries(want)) {
      const before = s.fake.calls.length;
      const r = await (await fetch(`${s.base}/api/stats/series?id=${chart.id}&period=${period}`)).json();
      assert.equal(r.points.length, n, period);
      assert.equal(r.kind, 'mean');
      assert.ok(r.points.filter((p: unknown) => typeof p === 'number').length >= n - 1, `${period}: filled`);
      const call0 = s.fake.calls.slice(before).find((c) => c.domain === 'recorder' || c.domain === 'history')!;
      assert.equal(src === 'history' ? call0.domain : (call0.data as { period: string }).period, src, period);
    }
    const bars = await (await fetch(`${s.base}/api/stats/series?id=${energy.id}&period=7d`)).json();
    assert.equal(bars.kind, 'change', 'a counter gives bars');

    // ---- default period + thresholds on /api/stats; presets on the dashboard
    assert.equal((await (await call('PATCH', `/api/admin/bindings/${chart.id}`, { period: '8h' })).json()).period, '8h');
    assert.equal((await call('POST', '/api/admin/alert-rules', { entity_id: 'sensor.living_temperature', condition: 'above', value: '26', message: 'Cald' })).status, 201);
    const tile = (await (await fetch(`${s.base}/api/stats`)).json()).tiles.find((t: any) => t.id === chart.id);
    assert.equal(tile.period, '8h');
    assert.deepEqual(tile.lines, [26]);
    assert.deepEqual((await (await call('PATCH', `/api/admin/bindings/${climate.id}`, { presets: [19, 21.5, 23] })).json()).presets, [19, 21.5, 23]);
    const dash = await (await fetch(`${s.base}/api/dashboard`)).json();
    assert.deepEqual(dash.bindings.find((b: any) => b.id === climate.id).presets, [19, 21.5, 23]);
  } finally {
    await s.stop();
  }
});

test('history (long press): only entities the wall shows; numbers as a series, words as changes; refusals first', async () => {
  const s = await startStack();
  try {
    const call = (method: string, p: string, b?: unknown) => fetch(`${s.base}${p}`, { method, headers: H, body: b === undefined ? undefined : JSON.stringify(b) });
    const h = (q: string) => fetch(`${s.base}/api/history${q}`);
    await call('POST', '/api/admin/bindings', { entity_id: 'sensor.living_temperature' });
    await call('POST', '/api/admin/bindings', { entity_id: 'binary_sensor.kids_window' });
    await call('POST', '/api/admin/bindings', { entity_id: 'camera.garden' });

    // ---- refusals
    for (const q of ['', '?entity_id=sensor.living_temperature', '?entity_id=sensor.living_temperature&period=2h', '?entity_id=Sensor.X&period=24h', '?entity_id=../x&period=24h']) {
      assert.equal((await h(q)).status, 400, q);
    }
    assert.equal((await h('?entity_id=sensor.bedroom_humidity&period=24h')).status, 403, 'not on the wall');
    assert.equal((await h('?entity_id=lock.front_door&period=24h')).status, 403, 'never');
    assert.equal((await h('?entity_id=camera.garden&period=24h')).status, 403, 'cameras: picture only');
    assert.equal((await h('?entity_id=binary_sensor.kids_window&period=30d')).status, 400, 'word states: up to 7 days');

    // ---- a number: a series (24 points for 24 h), with its unit
    const n = await (await h('?entity_id=sensor.living_temperature&period=24h')).json();
    assert.equal(n.type, 'series');
    assert.equal(n.points.length, 24);
    assert.equal(n.unit, '°C');
    // ---- words: the changes only (no repeats), oldest first, ending in the current state
    const w = await (await h('?entity_id=binary_sensor.kids_window&period=24h')).json();
    assert.equal(w.type, 'states');
    assert.ok(w.changes.length >= 40 && w.changes.length <= 100, String(w.changes.length));
    assert.equal(w.changes.at(-1).state, 'off');
    assert.ok(w.changes.every((c: any, i: number) => i === 0 || (c.state !== w.changes[i - 1].state && c.at > w.changes[i - 1].at)));
    assert.deepEqual(Object.keys(w.changes[0]).sort(), ['at', 'state', 'text']);
  } finally {
    await s.stop();
  }
});
