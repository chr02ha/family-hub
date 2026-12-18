import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startStack, waitFor } from './helpers.ts';

const H = { 'content-type': 'application/json', 'x-fh': '1' };
const post = (base: string, path: string, body: unknown, method = 'POST') =>
  fetch(`${base}${path}`, { method, headers: H, body: JSON.stringify(body) });

test('catalog: areas resolved via entity and via device, hidden/unsupported excluded', async () => {
  const s = await startStack();
  const r = await fetch(`${s.base}/api/admin/catalog`);
  assert.equal(r.status, 200);
  const cat = (await r.json()) as any;
  const byId = Object.fromEntries(cat.entities.map((e: any) => [e.entity_id, e]));
  assert.equal(byId['light.living'].area_id, 'living');
  assert.equal(byId['light.kitchen'].area_id, 'kitchen'); // from the device
  assert.equal(byId['scene.leaving'].area_id, null); // not in registry
  assert.equal(byId['switch.coffee'].name, 'Espressor');
  assert.ok(!byId['light.hidden_one'], 'hidden entity excluded');
  // Most Zigbee switches are device settings (child lock, LED): never offered.
  assert.ok(!byId['switch.coffee_child_lock'], 'configuration entity excluded');
  for (const id of ['switch.coffee_child_lock', 'light.hidden_one']) {
    const b = await fetch(`${s.base}/api/admin/bindings`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh': '1' }, body: JSON.stringify({ entity_id: id }) });
    assert.equal(b.status, 400, id);
    assert.equal(((await b.json()) as any).error, 'not_offered');
  }
  assert.ok(!byId['lock.front_door'], 'locks are not offered');
  assert.ok(!byId['weather.openweathermap'], 'weather is not a device');
  assert.equal(byId['sensor.energy_today']?.kind, 'sensor', 'sensor values can be shown in the icon row / on plans (2026-12-16)');
  // Sensors carry device_class + unit for the tile picker's filter; nothing else from their attributes.
  assert.deepEqual(byId['sensor.living_temperature'], { entity_id: 'sensor.living_temperature', name: 'Temperatură living', kind: 'sensor', area_id: 'living', device_class: 'temperature', unit: '°C' });
  assert.equal(byId['light.living'].device_class, undefined);
  assert.ok(!byId['sensor.coffee_linkquality'], 'diagnostic sensor excluded');
  assert.equal(cat.areas.length, 4);
  await s.stop();
});

test('bindings: validation, duplicates, label cleaning, order, delete', async () => {
  const s = await startStack();
  let r = await post(s.base, '/api/admin/bindings', { entity_id: 'lock.front_door' });
  assert.equal(r.status, 400); // domain not allowed
  r = await post(s.base, '/api/admin/bindings', { entity_id: 'light.nope' });
  assert.equal(r.status, 404);
  r = await post(s.base, '/api/admin/bindings', { entity_id: 'light; drop' });
  assert.equal(r.status, 400);

  const ids: number[] = [];
  for (const e of ['light.living', 'switch.coffee', 'climate.living']) {
    r = await post(s.base, '/api/admin/bindings', { entity_id: e });
    assert.equal(r.status, 201);
    ids.push(((await r.json()) as any).id);
  }
  r = await post(s.base, '/api/admin/bindings', { entity_id: 'light.living' });
  assert.equal(r.status, 409);

  r = await post(s.base, `/api/admin/bindings/${ids[0]}`, { label: '  Living\u0007 mare  ' }, 'PATCH');
  assert.equal(((await r.json()) as any).label, 'Living mare');
  r = await post(s.base, `/api/admin/bindings/${ids[0]}`, { label: 'x'.repeat(41) }, 'PATCH');
  assert.equal(r.status, 400);
  r = await post(s.base, `/api/admin/bindings/${ids[0]}`, { label: '' }, 'PATCH');
  assert.equal(((await r.json()) as any).label, null);

  r = await post(s.base, '/api/admin/bindings-order', { ids: [ids[2], ids[0]] }, 'PUT');
  assert.equal(r.status, 409); // incomplete list
  r = await post(s.base, '/api/admin/bindings-order', { ids: [ids[2], ids[0], ids[1]] }, 'PUT');
  assert.equal(r.status, 200);
  let dash = (await (await fetch(`${s.base}/api/dashboard`)).json()) as any;
  assert.deepEqual(dash.bindings.map((b: any) => b.id), [ids[2], ids[0], ids[1]]);
  assert.equal(dash.entities['climate.living'].target_temp, 21);
  assert.equal(dash.entities['climate.living'].step, 0.5);

  r = await post(s.base, `/api/admin/bindings/${ids[1]}`, {}, 'DELETE');
  assert.equal(r.status, 200);
  dash = (await (await fetch(`${s.base}/api/dashboard`)).json()) as any;
  assert.equal(dash.bindings.length, 2);
  await s.stop();
});

test('control: only bound + allowlisted, works from kiosk, changes state, rate limited', async () => {
  const s = await startStack();
  await post(s.base, '/api/admin/bindings', { entity_id: 'light.kitchen' });
  await post(s.base, '/api/admin/bindings', { entity_id: 'climate.living' });
  await post(s.base, '/api/admin/bindings', { entity_id: 'scene.leaving' });
  s.config.trustIngress = false; // from here on we are the kiosk

  // kiosk cannot manage bindings...
  let r = await post(s.base, '/api/admin/bindings', { entity_id: 'light.living' });
  assert.equal(r.status, 401);
  // ...nor control something nobody added
  r = await post(s.base, '/api/control', { service: 'light.turn_on', entity_id: 'light.living' });
  assert.equal(r.status, 403);
  // out-of-range / unknown data / disallowed service
  r = await post(s.base, '/api/control', { service: 'light.turn_on', entity_id: 'light.kitchen', data: { brightness_pct: 400 } });
  assert.equal(r.status, 400);
  r = await post(s.base, '/api/control', { service: 'lock.unlock', entity_id: 'lock.front_door' });
  assert.equal(r.status, 400);

  r = await post(s.base, '/api/control', { service: 'light.turn_on', entity_id: 'light.kitchen', data: { brightness_pct: 40 } });
  assert.equal(r.status, 200);
  await waitFor(() => s.ha!.states.get('light.kitchen')!.attributes.brightness === 102);
  r = await post(s.base, '/api/control', { service: 'climate.set_temperature', entity_id: 'climate.living', data: { temperature: 22.5 } });
  assert.equal(r.status, 200);
  await waitFor(() => s.ha!.states.get('climate.living')!.attributes.temperature === 22.5);
  r = await post(s.base, '/api/control', { service: 'scene.turn_on', entity_id: 'scene.leaving' });
  assert.equal(r.status, 200);

  const dash = (await (await fetch(`${s.base}/api/dashboard`)).json()) as any;
  assert.equal(dash.entities['light.kitchen'].brightness_pct, 40);
  assert.equal(dash.entities['light.kitchen'].dimmable, true);
  assert.ok(!JSON.stringify(dash).includes('supported_color_modes'), 'raw attributes never leak');
  assert.equal(dash.entities['light.kitchen'].color, false);

  // colour: only lights that report a colour mode get the picker; the value reaches HA unchanged
  s.config.trustIngress = true;
  await post(s.base, '/api/admin/bindings', { entity_id: 'light.bedroom' });
  s.config.trustIngress = false;
  r = await post(s.base, '/api/control', { service: 'light.turn_on', entity_id: 'light.bedroom', data: { rgb_color: [255, 0, 300] } });
  assert.equal(r.status, 400);
  r = await post(s.base, '/api/control', { service: 'light.turn_on', entity_id: 'light.bedroom', data: { rgb_color: [255, 80, 0] } });
  assert.equal(r.status, 200);
  await waitFor(() => s.ha!.states.get('light.bedroom')!.state === 'on');
  const bed = ((await (await fetch(`${s.base}/api/dashboard`)).json()) as any).entities['light.bedroom'];
  assert.equal(bed.color, true);
  assert.deepEqual(bed.rgb, [255, 80, 0]);
  // warm / cool white: the light's own kelvin range; k only in the color_temp mode; kitchen has none
  assert.deepEqual(bed.ct, { min: 2200, max: 6500, k: null });
  assert.equal(dash.entities['light.kitchen'].ct, undefined);
  r = await post(s.base, '/api/control', { service: 'light.turn_on', entity_id: 'light.bedroom', data: { color_temp_kelvin: 900 } });
  assert.equal(r.status, 400);
  r = await post(s.base, '/api/control', { service: 'light.turn_on', entity_id: 'light.bedroom', data: { color_temp_kelvin: 2700 } });
  assert.equal(r.status, 200);
  await waitFor(() => s.ha!.states.get('light.bedroom')!.attributes.color_mode === 'color_temp');
  const warm = ((await (await fetch(`${s.base}/api/dashboard`)).json()) as any).entities['light.bedroom'];
  assert.deepEqual(warm.ct, { min: 2200, max: 6500, k: 2700 });
  assert.equal(warm.rgb, null, 'white mode: no colour picked');
  assert.ok(!JSON.stringify(warm).includes('color_temp_kelvin'), 'raw attributes never leak');

  // rate limit: 30 calls / 10 s (3 already used above plus rejected ones do not count)
  let last = 0;
  for (let i = 0; i < 35; i++) {
    last = (await post(s.base, '/api/control', { service: 'light.toggle', entity_id: 'light.kitchen' })).status;
  }
  assert.equal(last, 429);
  await s.stop();
});

test('sse: bound entity changes are pushed, unbound ones are not', async () => {
  const s = await startStack();
  await post(s.base, '/api/admin/bindings', { entity_id: 'switch.coffee' });
  const ctrl = new AbortController();
  const res = await fetch(`${s.base}/api/events`, { signal: ctrl.signal });
  let text = '';
  const pump = (async () => {
    const dec = new TextDecoder();
    try {
      const reader = res.body!.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        text += dec.decode(value);
      }
    } catch { /* aborted */ }
  })();
  await waitFor(() => text.includes('event: hello'));
  s.fake.setState('light.living', 'on'); // unbound
  s.fake.setState('switch.coffee', 'on'); // bound
  await waitFor(() => text.includes('event: entity') && text.includes('"entity_id":"switch.coffee"'));
  assert.ok(!text.includes('"entity_id":"light.living"'));
  await post(s.base, '/api/admin/bindings', { entity_id: 'light.bedroom' });
  await waitFor(() => text.includes('event: bindings'));
  ctrl.abort();
  await pump;
  await s.stop();
});
