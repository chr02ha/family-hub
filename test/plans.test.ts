// Floor plans on the Home page: import HA picture-elements cards, edit in Family Hub.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkServiceCall } from '../server/ha/allowlist.ts';
import { mapPictureCard } from '../server/plans.ts';
import { startStack } from './helpers.ts';

const H = { 'content-type': 'application/json', 'x-fh': '1' };
const j = (r: Response): Promise<any> => r.json();

test('media players: on/off/toggle take no data (playback, volume, source: media.test.ts)', () => {
  for (const service of ['media_player.turn_on', 'media_player.turn_off', 'media_player.toggle']) {
    assert.equal(checkServiceCall({ service, entity_id: 'media_player.tv' }).ok, true, service);
  }
  assert.equal(checkServiceCall({ service: 'media_player.play_media', entity_id: 'media_player.tv', data: { media_content_id: 'http://x' } }).ok, false);
  assert.equal(checkServiceCall({ service: 'media_player.toggle', entity_id: 'media_player.tv', data: { source: 'x' } }).ok, false);
  assert.equal(checkServiceCall({ service: 'media_player.toggle', entity_id: 'switch.tv' }).ok, false);
});

test('picture-elements mapping: positions, rotation, styles, attributes, tap; unsupported things are skipped', () => {
  const card = {
    type: 'picture-elements',
    image: '/local/plans/parter.png',
    elements: [
      { type: 'state-label', entity: 'sensor.t', style: { top: '13%', left: '30.7%', background: 'rgba(0,0,0,0.45)' } },
      { type: 'state-icon', icon: 'mdi:lamp', entity: 'light.lamp', tap_action: { action: 'toggle' }, style: { top: '56%', left: '81%', rotate: '90deg' } },
      { type: 'state-icon', icon: 'mdi:lamp', entity: 'light.lamp', tap_action: { action: 'toggle' }, style: { top: '56%', left: '81%', rotate: '90deg' } }, // duplicate
      { type: 'state-icon', entity: 'switch.x', tap_action: { action: 'toggle' }, style: { top: '-89%', left: '4%' } }, // off the image
      { type: 'state-icon', entity: 'switch.y', style: { top: '56.4%', left: '78%', transform: 'rotate(-90deg)' } }, // no tap_action
      { type: 'state-label', entity: 'climate.c', attribute: 'hvac_action', style: { top: '10%', left: '40%', color: 'gray' } },
      { type: 'state-label', entity: 'sensor.z', attribute: 'environment.temperature', style: { top: '67%', left: '66%' } },
      { type: 'state-icon', entity: 'lock.front', tap_action: { action: 'toggle' }, style: { top: '1%', left: '1%' } },
      { type: 'image', image: '/local/x.png', style: { top: '1%', left: '1%' } },
      { type: 'state-icon', entity: 'switch.bad;drop', style: { top: '1%', left: '1%' } },
      { type: 'state-icon', icon: 'javascript:alert(1)', entity: 'switch.q', style: { top: '5%', left: '5%' } },
      { type: 'state-icon', entity: 'media_player.tv', tap_action: { action: 'toggle' }, style: { top: '30%', left: '84%' } },
    ],
  };
  const m = mapPictureCard(card);
  assert.equal(m.image, '/local/plans/parter.png');
  const by = (id: string) => m.items.filter((i) => i.entity_id === id);
  assert.deepEqual(by('sensor.t')[0], { entity_id: 'sensor.t', kind: 'label', icon: null, attribute: null, x: 30.7, y: 13, rotate: 0, tap: 'none', style: 'chip' });
  assert.equal(by('light.lamp').length, 1, 'duplicates collapse');
  assert.deepEqual([by('light.lamp')[0]!.icon, by('light.lamp')[0]!.rotate, by('light.lamp')[0]!.tap], ['mdi:lamp', 90, 'toggle']);
  assert.equal(by('switch.x')[0]!.y, 0, 'clamped onto the image');
  assert.deepEqual([by('switch.y')[0]!.rotate, by('switch.y')[0]!.tap], [-90, 'more']); // HA default tap = more-info
  assert.deepEqual([by('climate.c')[0]!.attribute, by('climate.c')[0]!.style], ['hvac_action', 'plain']);
  assert.equal(by('sensor.z')[0]!.attribute, null, 'unknown attribute dropped: the state is shown');
  assert.equal(by('switch.q')[0]!.icon, null, 'invalid icon name dropped');
  assert.equal(by('media_player.tv')[0]!.tap, 'toggle');
  assert.equal(by('lock.front').length, 0);
  assert.deepEqual([m.skipped, m.clamped, m.dropped], [3, 1, 2]); // lock + image + bad id; switch.x; attribute + icon
});

test('plans: import from an HA dashboard (admin only), image checks, wall view, items CRUD, control of plan entities', async () => {
  const s = await startStack();
  try {
    const call = (method: string, p: string, b?: unknown) => fetch(`${s.base}${p}`, { method, headers: H, body: b === undefined ? undefined : JSON.stringify(b) });

    // sources: dashboards with their picture-elements cards (image + element count only)
    const src = await j(await call('GET', '/api/admin/plans/sources'));
    const hub = src.dashboards.find((d: any) => d.title === 'GoogleHub');
    assert.ok(hub);
    assert.deepEqual(hub.cards.map((c: any) => c.image), ['/local/plans/parter.png', '/local/plans/etaj.png', 'https://evil.example/x.png', '/local/plans/notimage.png', '/local/plans/logo.svg']);

    // refusals: wall without session, external image, not an image, svg, unknown card
    s.config.trustIngress = false;
    assert.equal((await call('GET', '/api/admin/plans/sources')).status, 401);
    assert.equal((await call('POST', '/api/admin/plans/import', { dashboard: hub.url_path, card: 0, name: 'Parter' })).status, 401);
    s.config.trustIngress = true;
    assert.equal((await call('POST', '/api/admin/plans/import', { dashboard: hub.url_path, card: 2, name: 'x' })).status, 400);
    assert.equal((await call('POST', '/api/admin/plans/import', { dashboard: hub.url_path, card: 3, name: 'x' })).status, 415);
    assert.equal((await call('POST', '/api/admin/plans/import', { dashboard: hub.url_path, card: 4, name: 'x' })).status, 415);
    assert.equal((await call('POST', '/api/admin/plans/import', { dashboard: hub.url_path, card: 99, name: 'x' })).status, 404);
    assert.equal((await call('POST', '/api/admin/plans/import', { dashboard: 'nope', card: 0, name: 'x' })).status, 404);
    assert.equal((await call('POST', '/api/admin/plans/import', { dashboard: hub.url_path, card: 0, name: '' })).status, 400);

    const imp = await call('POST', '/api/admin/plans/import', { dashboard: hub.url_path, card: 0, name: 'Parter' });
    assert.equal(imp.status, 201);
    const parter = await j(imp);
    assert.ok(parter.skipped >= 1); // the lock
    assert.equal((await call('POST', '/api/admin/plans/import', { dashboard: hub.url_path, card: 1, name: 'Etaj' })).status, 201);

    // the wall sees the plans, their items and a minimal view of every plan entity
    let dash = await j(await fetch(`${s.base}/api/dashboard`));
    assert.deepEqual(dash.plans.map((p: any) => p.name), ['Parter', 'Etaj']);
    const p0 = dash.plans[0];
    assert.ok(p0.items.some((i: any) => i.entity_id === 'media_player.tv' && i.tap === 'toggle'));
    assert.ok(!p0.items.some((i: any) => i.entity_id.startsWith('lock.')));
    assert.deepEqual(dash.entities['sensor.living_temperature'], { entity_id: 'sensor.living_temperature', kind: 'sensor', name: 'Temperatură living', state: '21.4', unit: '°C', device_class: 'temperature' });
    assert.equal(dash.entities['media_player.tv'].kind, 'media_player');
    assert.ok(!JSON.stringify(dash).includes('state_class'), 'no raw attributes');

    // image: public for the wall, right type, nosniff; unknown id 404
    const img = await fetch(`${s.base}${p0.image.replace(/^\./, '')}`);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/png');
    assert.equal(img.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await fetch(`${s.base}/api/plans/999/image`)).status, 404);

    // control: plan entities with a tap action, from the wall, without being in the device list
    s.config.trustIngress = false;
    assert.equal((await call('POST', '/api/control', { service: 'media_player.toggle', entity_id: 'media_player.tv' })).status, 200);
    assert.ok(s.fake.calls.some((c) => c.domain === 'media_player' && c.service === 'toggle'));
    assert.equal((await call('POST', '/api/control', { service: 'switch.toggle', entity_id: 'switch.unplanned' })).status, 403);
    // items cannot be changed from the wall without a session
    assert.equal((await call('POST', `/api/admin/plans/${p0.id}/items`, { entity_id: 'switch.coffee', kind: 'icon', x: 50, y: 50 })).status, 401);
    s.config.trustIngress = true;

    // items: validation first, then add / move / restyle / delete
    const bad = [
      { entity_id: 'lock.front_door', kind: 'icon', x: 5, y: 5 },
      { entity_id: 'switch.coffee_child_lock', kind: 'icon', x: 5, y: 5 },
      { entity_id: 'switch.coffee', kind: 'icon', x: 101, y: 5 },
      { entity_id: 'switch.coffee', kind: 'blink', x: 5, y: 5 },
      { entity_id: 'switch.coffee', kind: 'icon', x: 5, y: 5, icon: 'mdi:<svg>' },
      { entity_id: 'switch.coffee', kind: 'icon', x: 5, y: 5, extra: 1 },
      { entity_id: 'sensor.living_temperature', kind: 'label', x: 5, y: 5, attribute: 'friendly_name' },
      { entity_id: 'sensor.living_temperature', kind: 'icon', x: 5, y: 5, tap: 'toggle' },
    ];
    for (const b of bad) assert.equal((await call('POST', `/api/admin/plans/${p0.id}/items`, b)).status, 400, JSON.stringify(b));
    const added = await j(await call('POST', `/api/admin/plans/${p0.id}/items`, { entity_id: 'switch.coffee', kind: 'icon', icon: 'mdi:coffee', x: 50, y: 40, tap: 'toggle' }));
    assert.equal(added.icon, 'mdi:coffee');
    let r = await call('PATCH', `/api/admin/plans/${p0.id}/items/${added.id}`, { x: 12.5, y: 80, rotate: 90 });
    assert.deepEqual(((await j(r)) as any).x, 12.5);
    assert.equal((await call('PATCH', `/api/admin/plans/${p0.id}/items/${added.id}`, { rotate: 45 })).status, 400); // quarter turns only
    r = await call('DELETE', `/api/admin/plans/${p0.id}/items/${added.id}`);
    assert.equal(r.status, 200);
    assert.equal((await call('PATCH', `/api/admin/plans/${p0.id}/items/${added.id}`, { x: 1 })).status, 404);

    // rename, order, delete (items and the image file go with it)
    assert.equal((await call('PATCH', `/api/admin/plans/${p0.id}`, { name: 'Parter casă' })).status, 200);
    assert.equal((await call('PUT', '/api/admin/plans-order', { ids: [dash.plans[1].id, p0.id] })).status, 200);
    dash = await j(await fetch(`${s.base}/api/dashboard`));
    assert.deepEqual(dash.plans.map((p: any) => p.name), ['Etaj', 'Parter casă']);
    assert.equal((await call('DELETE', `/api/admin/plans/${p0.id}`)).status, 200);
    assert.equal((await fetch(`${s.base}/api/plans/${p0.id}/image`)).status, 404);
    s.config.trustIngress = false;
    assert.equal((await call('POST', '/api/control', { service: 'media_player.toggle', entity_id: 'media_player.tv' })).status, 403, 'no longer on any plan');
  } finally {
    await s.stop();
  }
});

test('device row: sensors and media players can be added; a binding can carry an icon', async () => {
  const s = await startStack();
  try {
    const call = (method: string, p: string, b?: unknown) => fetch(`${s.base}${p}`, { method, headers: H, body: b === undefined ? undefined : JSON.stringify(b) });
    const sensor = await j(await call('POST', '/api/admin/bindings', { entity_id: 'sensor.living_temperature' }));
    assert.equal(sensor.kind, 'sensor');
    const tv = await j(await call('POST', '/api/admin/bindings', { entity_id: 'media_player.tv' }));
    assert.equal(tv.kind, 'media_player');
    assert.equal((await call('POST', '/api/admin/bindings', { entity_id: 'weather.openweathermap' })).status, 400);
    assert.equal((await call('PATCH', `/api/admin/bindings/${tv.id}`, { icon: 'mdi:television' })).status, 200);
    assert.equal((await call('PATCH', `/api/admin/bindings/${tv.id}`, { icon: 'tv' })).status, 400);
    assert.equal((await call('PATCH', `/api/admin/bindings/${tv.id}`, { icon: null })).status, 200);
    const dash = await j(await fetch(`${s.base}/api/dashboard`));
    assert.equal(dash.entities['sensor.living_temperature'].unit, '°C');
    assert.equal(dash.bindings.find((b: any) => b.id === tv.id).icon, null);
    // a sensor in the row is never controllable
    s.config.trustIngress = false;
    assert.equal((await call('POST', '/api/control', { service: 'switch.toggle', entity_id: 'sensor.living_temperature' })).status, 400);
  } finally {
    await s.stop();
  }
});

test('plan rooms: admin only, rectangle inside the image, offered sensors only; shown with the plan, never controlled', async () => {
  const s = await startStack();
  try {
    const call = (method: string, p: string, b?: unknown) => fetch(`${s.base}${p}`, { method, headers: H, body: b === undefined ? undefined : JSON.stringify(b) });
    const src = await j(await call('GET', '/api/admin/plans/sources'));
    const hub = src.dashboards.find((d: any) => d.title === 'GoogleHub');
    const plan = await j(await call('POST', '/api/admin/plans/import', { dashboard: hub.url_path, card: 0, name: 'Parter' }));
    const url = `/api/admin/plans/${plan.id}/rooms`;
    const ok = { name: 'Living', x: 10, y: 10, w: 30, h: 40, temp_entity: 'sensor.living_temperature', hum_entity: null };

    // ---- refusals
    s.config.trustIngress = false;
    assert.equal((await call('POST', url, ok)).status, 401);
    s.config.trustIngress = true;
    for (const bad of [
      { ...ok, name: '' }, { ...ok, name: 'x'.repeat(25) }, { ...ok, x: -1 }, { ...ok, w: 1 }, { ...ok, x: 80, w: 30 }, { ...ok, y: 70, h: 40 },
      { ...ok, temp_entity: 'light.living' }, { ...ok, temp_entity: 'sensor.Bad' }, { ...ok, extra: 1 }, { ...ok, x: '10' },
    ]) assert.equal((await call('POST', url, bad)).status, 400, JSON.stringify(bad));
    assert.equal((await call('POST', url, { ...ok, temp_entity: 'sensor.coffee_linkquality' })).status, 400, 'diagnostic: not offered');
    assert.equal((await call('POST', `/api/admin/plans/999/rooms`, ok)).status, 404);

    // ---- CRUD
    const room = await j(await call('POST', url, ok));
    assert.equal(room.name, 'Living');
    const dash = await j(await fetch(`${s.base}/api/dashboard`));
    const p = dash.plans.find((x: any) => x.id === plan.id);
    assert.deepEqual(p.rooms.map((r: any) => [r.name, r.temp_entity]), [['Living', 'sensor.living_temperature']]);
    assert.ok(dash.entities['sensor.living_temperature'], 'the room sensor is visible');
    const moved = await j(await call('PATCH', `${url}/${room.id}`, { x: 20, hum_entity: 'sensor.bedroom_humidity' }));
    assert.deepEqual([moved.x, moved.w, moved.hum_entity], [20, 30, 'sensor.bedroom_humidity']);
    assert.equal((await call('PATCH', `${url}/${room.id}`, { w: 90 })).status, 400, 'still inside the image');
    // a room sensor is display-only: the wall cannot call services on it
    assert.equal((await call('POST', '/api/control', { entity_id: 'sensor.living_temperature', service: 'turn_on' })).status === 200, false);
    assert.equal((await call('DELETE', `${url}/${room.id}`)).status, 200);
    assert.equal((await call('DELETE', `${url}/${room.id}`)).status, 404);
  } finally {
    await s.stop();
  }
});

test('media player view: what is playing, one capped line, nothing when off', async () => {
  const { entityView } = await import('../server/dashboard.ts');
  const v = (state: string, a: Record<string, unknown>) => entityView({ entity_id: 'media_player.tv', state, attributes: { friendly_name: 'TV', ...a } } as any).playing;
  assert.equal(v('playing', { media_title: 'Song', media_artist: 'Band' }), 'Song – Band');
  assert.equal(v('playing', { media_title: 'x'.repeat(200) })!.length, 60);
  assert.equal(v('on', { app_name: 'Netflix', source: 'HDMI 1' }), 'Netflix');
  assert.equal(v('on', { source: 'HDMI\u0007 1' }), 'HDMI 1');
  assert.equal(v('off', { media_title: 'Song' }), null);
  assert.equal(v('on', {}), null);
});

test('robot vacuum on a plan: default tap = its sheet, no toggle; commands and its map only while it has a tap action', async () => {
  const s = await startStack();
  try {
    const call = (method: string, p: string, b?: unknown) => fetch(`${s.base}${p}`, { method, headers: H, body: b === undefined ? undefined : JSON.stringify(b) });
    const src = await j(await call('GET', '/api/admin/plans/sources'));
    const hub = src.dashboards.find((d: any) => d.title === 'GoogleHub');
    const plan = await j(await call('POST', '/api/admin/plans/import', { dashboard: hub.url_path, card: 0, name: 'Parter' }));
    const wall = async (): Promise<number[]> => {
      s.config.trustIngress = false;
      try {
        return [
          (await call('POST', '/api/control', { service: 'vacuum.start', entity_id: 'vacuum.robot' })).status,
          (await fetch(`${s.base}/api/camera/camera.robot_map/snapshot`)).status,
        ];
      } finally {
        s.config.trustIngress = true;
      }
    };
    assert.deepEqual(await wall(), [403, 403], 'not on a plan yet');
    assert.equal((await call('POST', `/api/admin/plans/${plan.id}/items`, { entity_id: 'vacuum.robot', kind: 'icon', x: 30, y: 30, tap: 'toggle' })).status, 400);
    const quiet = await j(await call('POST', `/api/admin/plans/${plan.id}/items`, { entity_id: 'vacuum.robot', kind: 'icon', x: 30, y: 30, tap: 'none' }));
    assert.deepEqual(await wall(), [403, 403], 'shown only: nothing to control');
    assert.equal((await call('DELETE', `/api/admin/plans/${plan.id}/items/${quiet.id}`)).status, 200);
    const item = await j(await call('POST', `/api/admin/plans/${plan.id}/items`, { entity_id: 'vacuum.robot', kind: 'icon', x: 30, y: 30 }));
    assert.equal(item.tap, 'more');
    assert.deepEqual(await wall(), [200, 200]);
    assert.ok(s.fake.calls.some((c) => c.domain === 'vacuum' && c.service === 'start'));
    const dash = await j(await fetch(`${s.base}/api/dashboard`));
    assert.equal(dash.entities['vacuum.robot'].map, 'camera.robot_map');
  } finally {
    await s.stop();
  }
});
