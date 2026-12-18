// Sensor tiles with hourly statistics, alert rules evaluated in the backend.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matches, validateRule, type AlertRule } from '../server/insights.ts';
import { startStack } from './helpers.ts';

const H = { 'content-type': 'application/json', 'x-fh': '1' };
const j = (r: Response): Promise<any> => r.json();

test('rule validation refuses bad input; numeric conditions ignore unavailable', () => {
  const ok = { entity_id: 'sensor.washer_power', condition: 'below', value: '5', message: 'Rufele sunt gata', severity: 'info' };
  assert.equal(validateRule(ok).ok, true);
  for (const bad of [
    { ...ok, entity_id: 'sensor.x; DROP' },
    { ...ok, condition: 'regex' },
    { ...ok, value: 'abc' },
    { ...ok, for_minutes: 2000 },
    { ...ok, for_minutes: 1.5 },
    { ...ok, message: '' },
    { ...ok, severity: 'panic' },
    { ...ok, auto_dismiss: 'yes' },
    { ...ok, extra: 1 },
    { ...ok, condition: 'attribute', attribute: 'Bad Attr' },
  ]) {
    assert.equal(validateRule(bad).ok, false, JSON.stringify(bad));
  }
  const r = { ...(validateRule(ok) as { value: Omit<AlertRule, 'id'> }).value, id: 1 };
  const st = (state: string) => ({ entity_id: 'sensor.washer_power', state, attributes: {} });
  assert.equal(matches(r, st('3')), true);
  assert.equal(matches(r, st('8')), false);
  assert.equal(matches(r, st('unavailable')), false);
  assert.equal(matches(r, st('')), false);
});

test('sensor charts (widget items, display chart): sensors only, offered only, statistics only for charts, minimal view', async () => {
  const s = await startStack();
  try {
    const post = (p: string, b: unknown) => fetch(`${s.base}${p}`, { method: 'POST', headers: H, body: JSON.stringify(b) });
    const g = await j(await post('/api/admin/groups', { name: 'Senzori' }));
    const chart = (entity_id: string, extra: object = {}) => post('/api/admin/bindings', { entity_id, group: g.id, display: 'chart', ...extra });
    assert.equal((await chart('switch.coffee')).status, 400); // charts are sensors only
    assert.equal((await chart('sensor.energy_today', { foo: 1 })).status, 400);
    assert.equal((await post('/api/admin/bindings', { entity_id: 'sensor.energy_today', group: g.id, display: 'pie' })).status, 400);
    assert.equal((await post('/api/admin/bindings', { entity_id: 'sensor.energy_today', group: 999 })).status, 404);
    // Same rule as the device picker: unknown, hidden or diagnostic sensors (Zigbee linkquality) are never offered.
    assert.equal((await chart('sensor.nope')).status, 404);
    const r = await chart('sensor.coffee_linkquality');
    assert.equal(r.status, 400);
    assert.equal(((await r.json()) as any).error, 'not_offered');
    const t1 = await j(await chart('sensor.living_temperature'));
    assert.equal((await chart('sensor.living_temperature')).status, 409); // once per widget
    const t2 = await j(await post('/api/admin/bindings', { entity_id: 'sensor.energy_today', group: g.id }));
    // A value item is not a chart (no statistics read) until switched to one.
    let { tiles } = await j(await fetch(`${s.base}/api/stats`));
    assert.deepEqual(tiles.map((t: any) => t.id), [t1.id]);
    const patch = (id: number, b: unknown) => fetch(`${s.base}/api/admin/bindings/${id}`, { method: 'PATCH', headers: H, body: JSON.stringify(b) });
    assert.equal((await patch(t2.id, { display: 'chart', label: 'Curent azi' })).status, 200);
    const sw = await j(await post('/api/admin/bindings', { entity_id: 'switch.coffee', group: g.id }));
    assert.equal((await patch(sw.id, { display: 'chart' })).status, 400);

    ({ tiles } = await j(await fetch(`${s.base}/api/stats`)));
    assert.deepEqual(tiles.map((t: any) => t.name), ['Temperatură living', 'Curent azi']);
    assert.deepEqual(Object.keys(tiles[0]).sort(), ['entity_id', 'id', 'lines', 'name', 'period', 'points', 'show_name', 'unit', 'value']);
    assert.equal(tiles[0].value, 21.4);
    assert.equal(tiles[0].unit, '°C');
    assert.equal(tiles[0].points.length, 24);
    assert.ok(tiles[0].points.every((p: unknown) => typeof p === 'number'));
    const statCalls = s.fake.calls.filter((c) => c.domain === 'recorder');
    assert.deepEqual([...(statCalls.at(-1)!.data.ids as string[])].sort(), ['sensor.energy_today', 'sensor.living_temperature']);
    const n = statCalls.length;
    await fetch(`${s.base}/api/stats`); // cached
    assert.equal(s.fake.calls.filter((c) => c.domain === 'recorder').length, n);
    // The legacy stat-tile endpoints are not served.
    assert.equal((await post('/api/admin/stat-tiles', { entity_id: 'sensor.washer_power' })).status, 404);

    s.config.trustIngress = false;
    assert.equal((await chart('sensor.washer_power')).status, 401);
    assert.equal((await patch(t1.id, { display: null })).status, 401);
  } finally {
    await s.stop();
  }
});

test('alerts: raise after N minutes, auto-dismiss, manual dismiss stays dismissed until re-armed', async () => {
  let now = new Date('2026-12-16T10:00:00Z');
  const s = await startStack({ now: () => now });
  try {
    const post = (p: string, b: unknown) => fetch(`${s.base}${p}`, { method: 'POST', headers: H, body: JSON.stringify(b) });
    const alerts = async () => (await j(await fetch(`${s.base}/api/alerts`))).alerts as any[];
    const win = await j(await post('/api/admin/alert-rules', {
      entity_id: 'binary_sensor.kids_window', condition: 'state', value: 'on', for_minutes: 10,
      message: 'Geamul copiilor e deschis', severity: 'warning', auto_dismiss: true,
    }));
    const hot = await j(await post('/api/admin/alert-rules', {
      entity_id: 'sensor.living_temperature', condition: 'above', value: 26, message: 'E prea cald în living', severity: 'critical', auto_dismiss: false,
    }));

    s.fake.setState('binary_sensor.kids_window', 'on');
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(await alerts(), []); // not yet 10 minutes
    now = new Date('2026-12-16T10:11:00Z');
    s.fake.setState('sensor.washer_power', '1'); // unrelated change: no re-evaluation trigger
    s.fake.setState('binary_sensor.kids_window', 'on', { device_class: 'window', friendly_name: 'x' });
    await new Promise((r) => setTimeout(r, 150));
    let a = await alerts();
    assert.deepEqual(a.map((x) => [x.message, x.severity]), [['Geamul copiilor e deschis', 'warning']]);
    assert.deepEqual(Object.keys(a[0]).sort(), ['id', 'message', 'severity', 'show_on_frame', 'since']);

    s.fake.setState('binary_sensor.kids_window', 'off');
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(await alerts(), []); // auto-dismissed

    s.fake.setState('sensor.living_temperature', '27.5');
    await new Promise((r) => setTimeout(r, 150));
    a = await alerts();
    assert.equal(a[0].id, hot.id);
    s.config.trustIngress = false; // the kiosk may tap OK, but not edit rules
    assert.equal((await post(`/api/alerts/${hot.id}/dismiss`, {})).status, 200);
    assert.equal((await post(`/api/alerts/${hot.id}/dismiss`, {})).status, 404);
    assert.equal((await fetch(`${s.base}/api/admin/alert-rules/${win.id}`, { method: 'DELETE', headers: H })).status, 401);
    s.fake.setState('sensor.living_temperature', '28');
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(await alerts(), []); // still dismissed while the condition holds
    s.fake.setState('sensor.living_temperature', '22');
    await new Promise((r) => setTimeout(r, 100));
    s.fake.setState('sensor.living_temperature', '27');
    await new Promise((r) => setTimeout(r, 150));
    assert.equal((await alerts()).length, 1); // re-armed after the condition ended
  } finally {
    await s.stop();
  }
});

test('alerts history and "test rule": last 10 closed in memory; a draft rule checked against the current state', async () => {
  const s = await startStack();
  try {
    const post = (p: string, b: unknown) => fetch(`${s.base}${p}`, { method: 'POST', headers: H, body: JSON.stringify(b) });
    const rule = { entity_id: 'sensor.living_temperature', condition: 'above', value: 26, message: 'Cald', severity: 'warning', auto_dismiss: true };
    let t = await j(await post('/api/admin/alert-rules/test', rule));
    assert.deepEqual(t, { found: true, value: '21.4', unit: '°C', matches: false });
    t = await j(await post('/api/admin/alert-rules/test', { ...rule, value: 20 }));
    assert.equal(t.matches, true);
    assert.equal((await post('/api/admin/alert-rules/test', { ...rule, condition: 'nope' })).status, 400);
    assert.equal((await j(await post('/api/admin/alert-rules/test', { ...rule, entity_id: 'sensor.missing' }))).found, false);
    assert.deepEqual((await j(await fetch(`${s.base}/api/admin/alert-rules`))).rules, []); // nothing stored

    const r = await j(await post('/api/admin/alert-rules', rule));
    s.fake.setState('sensor.living_temperature', '27');
    await new Promise((res) => setTimeout(res, 150));
    s.fake.setState('sensor.living_temperature', '21');
    await new Promise((res) => setTimeout(res, 150));
    const h = (await j(await fetch(`${s.base}/api/alerts/history`))).alerts;
    assert.equal(h.length, 1);
    assert.deepEqual([h[0].id, h[0].message, h[0].how], [r.id, 'Cald', 'auto']);
    assert.ok(h[0].ended >= h[0].since);
    s.config.trustIngress = false; // the wall reads the history, but cannot test rules
    assert.equal((await fetch(`${s.base}/api/alerts/history`)).status, 200);
    assert.equal((await post('/api/admin/alert-rules/test', rule)).status, 401);
  } finally {
    await s.stop();
  }
});
