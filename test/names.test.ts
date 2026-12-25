// Per device / sensor chart: hide its name on the wall. Refusals first.
import { singleName } from '../server/dashboard.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { startStack } from './helpers.ts';

const H = { 'content-type': 'application/json', 'x-fh': '1' };

test('names: show_name on bindings and sensor charts (default on, boolean only, partial PATCH, admin only)', async () => {
  const s = await startStack();
  try {
    const req = (method: string, path: string, body?: unknown) =>
      fetch(`${s.base}${path}`, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
    const b = (await (await req('POST', '/api/admin/bindings', { entity_id: 'light.living' })).json()) as any;
    const tile = (await (await req('POST', '/api/admin/bindings', { entity_id: 'sensor.living_temperature', display: 'chart' })).json()) as any;
    assert.equal(b.show_name, true);
    assert.equal(tile.show_name, true);
    // Refusals: not a boolean, unknown keys.
    for (const v of ['no', 0, null]) {
      assert.equal((await req('PATCH', `/api/admin/bindings/${b.id}`, { show_name: v })).status, 400);
      assert.equal((await req('PATCH', `/api/admin/bindings/${tile.id}`, { show_name: v })).status, 400);
    }
    // A label first, then only show_name: the label stays.
    assert.equal((await req('PATCH', `/api/admin/bindings/${b.id}`, { label: 'Sufragerie' })).status, 200);
    assert.equal((await req('PATCH', `/api/admin/bindings/${tile.id}`, { label: 'Temperatura' })).status, 200);
    assert.equal((await req('PATCH', `/api/admin/bindings/${b.id}`, { show_name: false })).status, 200);
    assert.equal((await req('PATCH', `/api/admin/bindings/${tile.id}`, { show_name: false })).status, 200);
    const dash = (await (await fetch(`${s.base}/api/dashboard`)).json()) as any;
    const db = dash.bindings.find((x: any) => x.id === b.id);
    assert.equal(db.show_name, false);
    assert.equal(db.label, 'Sufragerie');
    const stats = (await (await fetch(`${s.base}/api/stats`)).json()) as any;
    const st = stats.tiles.find((x: any) => x.id === tile.id);
    assert.equal(st.show_name, false);
    assert.equal(st.name, 'Temperatura'); // the name still travels (aria-label on the wall)
    // The wall without an admin session cannot change it.
    s.config.trustIngress = false;
    assert.equal((await req('PATCH', `/api/admin/bindings/${b.id}`, { show_name: true })).status, 401);
    assert.equal((await req('PATCH', `/api/admin/bindings/${tile.id}`, { show_name: true })).status, 401);
  } finally {
    await s.stop();
  }
});

test('item size in a device widget: null = automatic, s / w / l only, partial PATCH, kept in the dashboard, admin only', async () => {
  const s = await startStack();
  try {
    const req = (method: string, path: string, body?: unknown) =>
      fetch(`${s.base}${path}`, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
    const b = (await (await req('POST', '/api/admin/bindings', { entity_id: 'light.living' })).json()) as any;
    assert.equal(b.size, null);
    for (const v of ['m', 'S', '', 1, true, {}]) assert.equal((await req('PATCH', `/api/admin/bindings/${b.id}`, { size: v })).status, 400, String(v));
    assert.equal((await req('PATCH', `/api/admin/bindings/${b.id}`, { label: 'Sufragerie' })).status, 200);
    assert.equal((await req('PATCH', `/api/admin/bindings/${b.id}`, { size: 'l' })).status, 200);
    let db = ((await (await fetch(`${s.base}/api/dashboard`)).json()) as any).bindings.find((x: any) => x.id === b.id);
    assert.equal(db.size, 'l');
    assert.equal(db.label, 'Sufragerie');
    assert.equal((await req('PATCH', `/api/admin/bindings/${b.id}`, { size: null })).status, 200);
    db = ((await (await fetch(`${s.base}/api/dashboard`)).json()) as any).bindings.find((x: any) => x.id === b.id);
    assert.equal(db.size, null);
    s.config.trustIngress = false;
    assert.equal((await req('PATCH', `/api/admin/bindings/${b.id}`, { size: 'w' })).status, 401);
  } finally {
    await s.stop();
  }
});

test('names: a device name that HA repeats is shown once', () => {
  assert.equal(singleName('ELA - Ground Floor ELA - Ground Floor'), 'ELA - Ground Floor');
  assert.equal(singleName('Air purifier Air Purifier'), 'Air purifier');
  assert.equal(singleName('ELA - Ground Floor\u00a0 ELA - Ground Floor '), 'ELA - Ground Floor');
  assert.equal(singleName('Tom Tom'), 'Tom Tom');
  assert.equal(singleName('Lumina living'), 'Lumina living');
});
