// Home features. Refusal cases first: values outside a device's own lists, unbound
// entities, companions of another device, open-ended valves, announcements without a chosen TTS, bad settings.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkServiceCall } from '../server/ha/allowlist.ts';
import { validateSettingsPatch } from '../server/settings.ts';
import { condHolds, inWindow } from '../server/home-config.ts';
import { migrate, openDb } from '../server/db.ts';
import { startStack, waitFor, silentLog } from './helpers.ts';
import { HomeService } from '../server/home.ts';

const H = { 'content-type': 'application/json', 'x-fh': '1' };
const j = (r: Response): Promise<any> => r.json();

test('allowlist: scripts, fans, effects, shuffle / repeat / sound mode, fan speed, select option; valves, TTS, notify never from the browser', () => {
  const ok = (service: string, entity_id: string, data?: unknown) => checkServiceCall({ service, entity_id, data }).ok;
  assert.ok(ok('script.turn_on', 'script.story_time'));
  assert.ok(!ok('script.turn_on', 'script.story_time', { variables: { x: 1 } }));
  assert.ok(!ok('script.reload', 'script.story_time'));
  assert.ok(ok('fan.set_percentage', 'fan.p', { percentage: 40 }));
  assert.ok(!ok('fan.set_percentage', 'fan.p', { percentage: 140 }));
  assert.ok(ok('fan.set_preset_mode', 'fan.p', { preset_mode: 'Auto' }));
  assert.ok(ok('light.turn_on', 'light.wled', { effect: 'Rainbow' }));
  assert.ok(!ok('light.turn_on', 'light.wled', { effect: '' }));
  assert.ok(ok('media_player.shuffle_set', 'media_player.x', { shuffle: true }));
  assert.ok(!ok('media_player.repeat_set', 'media_player.x', { repeat: 'twice' }));
  assert.ok(ok('vacuum.set_fan_speed', 'vacuum.robot', { fan_speed: 'Turbo' }));
  assert.ok(ok('select.select_option', 'select.gate_night_vision', { option: 'on' }));
  for (const s of ['valve.open_valve', 'tts.speak', 'notify.mobile_app_x', 'media_player.join', 'dreame_vacuum.vacuum_clean_segment', 'music_assistant.play_media', 'climate.set_hvac_mode']) {
    assert.ok(!ok(s, `${s.split('.')[0]}.x`), s);
  }
});

test('home settings: shapes refused', () => {
  const p = (body: unknown) => validateSettingsPatch(body).ok;
  assert.ok(p({ energy: { solar: 'sensor.pv_power', load: null } }));
  assert.ok(!p({ energy: { solar: 'light.x' } }));
  assert.ok(!p({ energy: { sun: 'sensor.x' } }));
  assert.ok(!p({ buttons: [{ entity_id: 'event.r', event_type: 'click', action: 'chore', chore_id: null, member_id: null }] }));
  assert.ok(!p({ buttons: [{ entity_id: 'event.r', event_type: 'click', action: 'script', chore_id: null, member_id: null }] }));
  assert.ok(!p({ notify_approvals: ['persistent_notification'] }));
  assert.ok(p({ notify_approvals: ['mobile_app_parent_phone'] }));
  assert.ok(p({ announce_tts: null }) && p({ announce_tts: 'tts.google_translate' }) && !p({ announce_tts: 'media_player.x' }));
  // Settings of features that do not exist (house mode, who is home, appliances, low batteries) are unknown keys.
  assert.ok(!p({ house_mode: 'guests' }) && !p({ presence: [] }) && !p({ appliances: [] }) && !p({ batteries: { enabled: true, threshold: 20, hidden: [] } }));
});

test('home features end to end: views, list checks, companions, rooms, valves, announcements, automations', async () => {
  const s = await startStack();
  try {
    const req = (m: string, p: string, b?: unknown) => fetch(`${s.base}${p}`, { method: m, headers: H, body: b === undefined ? undefined : JSON.stringify(b) });
    const post = (p: string, b: unknown) => req('POST', p, b);
    const control = (service: string, entity_id: string, data?: unknown) => post('/api/control', { service, entity_id, data });
    const settings = async (b: unknown) => assert.equal((await req('PUT', '/api/settings', b)).status, 200, JSON.stringify(b).slice(0, 80));
    const bindings: Record<string, number> = {};
    for (const entity_id of ['script.story_time', 'fan.purifier', 'light.wled', 'vacuum.robot', 'camera.gate', 'valve.zone_1', 'media_player.kitchen_speaker']) {
      const r = await post('/api/admin/bindings', { entity_id });
      assert.equal(r.status, 201, entity_id);
      bindings[entity_id] = (await j(r)).id;
    }
    assert.equal((await post('/api/admin/bindings', { entity_id: 'person.parent_one' })).status, 400, 'persons are never offered');

    // Views (translations arrive with the registry facts).
    let d: any;
    await waitFor(() => false, 300).catch(() => {});
    for (let i = 0; i < 30; i++) {
      d = await j(await fetch(`${s.base}/api/dashboard`));
      if (d.entities['vacuum.robot'].state_text) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    // The assertions below read Romanian state names. Switch once the first (English) load is done.
    await settings({ language: 'ro' });
    for (let i = 0; i < 30 && d.entities['vacuum.robot'].state_text !== 'Andocat'; i++) {
      await new Promise((r) => setTimeout(r, 100));
      d = await j(await fetch(`${s.base}/api/dashboard`));
    }
    const vac = d.entities['vacuum.robot'];
    assert.equal(vac.state_text, 'Andocat');
    assert.deepEqual(vac.rooms, [{ id: 1, name: 'Bucătărie' }, { id: 2, name: 'Living' }]);
    assert.equal(vac.map, 'camera.robot_map');
    assert.deepEqual(vac.parts, { main_brush: 64, side_brush: 12, filter: 80 });
    assert.deepEqual(vac.fan_speeds, ['Silent', 'Standard', 'Strong', 'Turbo']);
    assert.deepEqual(d.entities['light.wled'].effects, ['Solid', 'Rainbow', 'Fireworks']);
    assert.deepEqual(d.entities['fan.purifier'].presets, ['Auto', 'Silent', 'Favorite']);
    assert.ok(d.entities['camera.robot_map'], 'the map comes with the vacuum');
    assert.equal((await fetch(`${s.base}/api/camera/camera.robot_map/snapshot`)).status, 200);

    s.config.trustIngress = false; // the wall from here on (admin calls below switch back)
    assert.equal((await control('script.turn_on', 'script.story_time')).status, 200);
    assert.equal((await control('light.turn_on', 'light.wled', { effect: 'Disco' })).status, 400, 'not in the effect list');
    assert.equal((await control('light.turn_on', 'light.wled', { effect: 'Rainbow' })).status, 200);
    assert.equal((await control('fan.set_preset_mode', 'fan.purifier', { preset_mode: 'Turbo' })).status, 400);
    assert.equal((await control('fan.set_preset_mode', 'fan.purifier', { preset_mode: 'Silent' })).status, 200);
    assert.equal((await control('vacuum.set_fan_speed', 'vacuum.robot', { fan_speed: 'Max' })).status, 400);
    assert.equal((await control('media_player.select_sound_mode', 'media_player.kitchen_speaker', { sound_mode: 'Voce' })).status, 200);

    // Rooms: only ids on the map.
    assert.equal((await post('/api/vacuum/rooms', { entity_id: 'vacuum.robot', rooms: [9] })).status, 400);
    assert.equal((await post('/api/vacuum/rooms', { entity_id: 'vacuum.robot', rooms: [2] })).status, 200);
    assert.deepEqual(s.fake.calls.find((c) => c.service === 'vacuum_clean_segment')?.data, { segments: [2] });

    // Camera companions: the night-vision select is controllable only once linked; links only to the same device.
    assert.equal((await control('select.select_option', 'select.gate_night_vision', { option: 'on' })).status, 403);
    s.config.trustIngress = true;
    assert.equal((await req('PATCH', `/api/admin/bindings/${bindings['camera.gate']}`, { links: { privacy: 'switch.garden_lights' } })).status, 400, 'another device');
    assert.equal((await req('PATCH', `/api/admin/bindings/${bindings['camera.gate']}`, { links: { privacy: 'switch.gate_privacy', night: 'select.gate_night_vision', trigger: 'binary_sensor.gate_person' } })).status, 200);
    const comp = await j(await fetch(`${s.base}/api/admin/home/companions/camera.gate`));
    assert.deepEqual(comp.switches.map((x: any) => x.entity_id), ['switch.gate_privacy']);
    s.config.trustIngress = false;
    assert.equal((await control('select.select_option', 'select.gate_night_vision', { option: 'nope' })).status, 400);
    assert.equal((await control('select.select_option', 'select.gate_night_vision', { option: 'on' })).status, 200);
    assert.equal((await control('switch.turn_on', 'switch.gate_privacy')).status, 200);

    // Valves: bounded duration; opening is parent-only, but closing remains a fail-safe wall action.
    assert.equal((await post('/api/valve', { entity_id: 'valve.zone_1', minutes: 61 })).status, 400);
    assert.equal((await post('/api/valve', { entity_id: 'valve.other', minutes: 5 })).status, 403);
    assert.equal((await post('/api/valve', { entity_id: 'valve.zone_1', minutes: 5 })).status, 401, 'paired kiosk is not Admin');
    assert.equal((await fetch(`${s.base}/api/valve`, { method: 'POST', headers: { ...H, cookie: 'unpaired=1' }, body: JSON.stringify({ entity_id: 'valve.zone_1', minutes: 5 }) })).status, 401, 'unpaired kiosk is refused');
    assert.equal((await post('/api/valve', { entity_id: 'valve.zone_1', minutes: 0 })).status, 200, 'close is available without Admin');

    // Ingress is an Admin principal; a direct screen can obtain a short-lived Admin session with the PIN.
    s.config.trustIngress = true;
    assert.equal((await post('/api/valve', { entity_id: 'valve.zone_1', minutes: 5 })).status, 200, 'Ingress Admin can open');
    assert.equal(s.fake.states.get('valve.zone_1')!.state, 'open');
    s.config.trustIngress = false;
    assert.equal((await fetch(`${s.base}/api/admin/pin`, { method: 'POST', headers: H, body: JSON.stringify({ pin: '482165' }) })).status, 403, 'direct screen cannot set the first PIN');
    s.config.trustIngress = true;
    assert.equal((await fetch(`${s.base}/api/admin/pin`, { method: 'POST', headers: H, body: JSON.stringify({ pin: '482165' }) })).status, 200);
    s.config.trustIngress = false;
    const login = await j(await fetch(`${s.base}/api/admin/login`, { method: 'POST', headers: H, body: JSON.stringify({ pin: '482165' }) }));
    assert.equal((await fetch(`${s.base}/api/valve`, { method: 'POST', headers: { ...H, 'x-admin-token': login.token }, body: JSON.stringify({ entity_id: 'valve.zone_1', minutes: 5 }) })).status, 200, 'PIN Admin can open');

    // Simulate process restart: an overdue deadline restored from SQLite closes an already-open valve.
    s.db.prepare("INSERT INTO settings (key, value) VALUES ('internal:valve_deadlines', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(JSON.stringify({ 'valve.zone_1': Date.now() - 1 }));
    const recovered = new HomeService({
      db: s.db, ha: s.ha, meta: null, log: silentLog, now: () => new Date(),
      broadcast: () => {}, alerts: null, familyChanged: () => {}, valveRetryMs: 20,
    });
    await waitFor(() => s.fake.states.get('valve.zone_1')?.state === 'closed');
    recovered.stop();

    // Announcements: a TTS engine must be chosen; text checked; bound speakers only.
    assert.equal((await post('/api/media/announce', { entity_ids: ['media_player.kitchen_speaker'], message: 'La masă!' })).status, 409);
    s.config.trustIngress = true;
    await settings({ announce_tts: 'tts.google_translate', notify_approvals: ['mobile_app_parent_phone'] });
    s.config.trustIngress = false;
    assert.equal((await post('/api/media/announce', { entity_ids: ['media_player.tv'], message: 'La masă!' })).status, 403);
    assert.equal((await post('/api/media/announce', { entity_ids: ['media_player.kitchen_speaker'], message: '' })).status, 400);
    assert.equal((await post('/api/media/announce', { entity_ids: ['media_player.kitchen_speaker'], message: 'La masă!' })).status, 200);
    assert.deepEqual(s.fake.calls.find((c) => c.service === 'speak')?.data, { media_player_entity_id: ['media_player.kitchen_speaker'], message: 'La masă!', cache: false });
    assert.equal((await post('/api/media/join', { entity_id: 'media_player.kitchen_speaker', members: ['media_player.tv'] })).status, 403);

    assert.equal((await fetch(`${s.base}/api/batteries`)).status, 404, 'low batteries were removed');

    // Automations: approval notification, toothbrush tick.
    s.config.trustIngress = true;
    const kid = await j(await post('/api/admin/members', { name: 'Ana', role: 'child', age: 9, color: 'c2', avatar: '🦊' }));
    const brush = await j(await post('/api/admin/chores', { title: 'Spălat pe dinți', icon: '🪥', points: 1, part_of_day: 'morning', assign_mode: 'single', assignees: [kid.id] }));
    const homework = await j(await post('/api/admin/chores', { title: 'Teme', icon: '📚', points: 2, part_of_day: 'morning', assign_mode: 'single', assignees: [kid.id], requires_approval: true }));
    await settings({
      auto_ticks: [{ entity_id: 'sensor.toothbrush_time', min: 120, chore_id: brush.id, member_id: kid.id }],
    });
    s.config.trustIngress = false;
    let board = await j(await fetch(`${s.base}/api/family`));
    assert.equal((await post(`/api/family/chores/${homework.id}/complete`, { member_id: kid.id })).status, 200);
    await waitFor(() => s.fake.calls.some((c) => c.domain === 'notify' && c.service === 'mobile_app_parent_phone'));
    const note = s.fake.calls.find((c) => c.domain === 'notify')!;
    assert.ok(!String(note.data.message).includes('Ana'), 'no child name in the phone notification');
    s.fake.setState('sensor.toothbrush_time', '130', s.fake.states.get('sensor.toothbrush_time')!.attributes);
    for (let i = 0; i < 30; i++) {
      board = await j(await fetch(`${s.base}/api/family`));
      if (board.chores.find((c: any) => c.id === brush.id)?.slots[0].status === 'done') break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const brushed = board.chores.find((c: any) => c.id === brush.id);
    assert.equal(brushed.slots[0].status, 'done', 'the toothbrush ticked it');

    // Persons never reach the browser.
    d = await j(await fetch(`${s.base}/api/dashboard`));
    assert.equal(d.entities['person.parent_one'], undefined);
  } finally {
    await s.stop();
  }
});

test('valve deadline expiry closes the valve automatically', async () => {
  const s = await startStack();
  const home = new HomeService({
    db: s.db, ha: s.ha, meta: null, log: silentLog, now: () => new Date(),
    broadcast: () => {}, alerts: null, familyChanged: () => {}, valveRetryMs: 20,
  });
  try {
    // A short service-level deadline exercises the same persisted-deadline timer path as a bounded API opening.
    await home.openValve('valve.zone_1', 0.001);
    await waitFor(() => s.fake.states.get('valve.zone_1')?.state === 'closed');
    await waitFor(() => (s.db.prepare("SELECT value FROM settings WHERE key = 'internal:valve_deadlines'").get() as { value: string }).value === '{}');
  } finally {
    home.stop();
    await s.stop();
  }
});

test('migration 15: stored house mode and person -> member links are deleted (feature removed, data minimization)', () => {
  const db = openDb(':memory:');
  migrate(db, 14);
  const put = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
  put.run('presence', JSON.stringify([{ person: 'person.a', member_id: 1 }]));
  put.run('house_mode', JSON.stringify('guests'));
  put.run('language', JSON.stringify('ro'));
  migrate(db);
  const keys = db.prepare('SELECT key FROM settings ORDER BY key').all().map((r) => (r as { key: string }).key);
  assert.deepEqual(keys, ['language']);
  db.close();
});

test('migration 16: stored appliances, low-battery settings and the appliance flag are deleted (features removed)', () => {
  const db = openDb(':memory:');
  migrate(db, 15);
  const put = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
  put.run('appliances', JSON.stringify([{ name: 'x', state: 'sensor.a', remaining: null, progress: null, chore_id: null }]));
  put.run('batteries', JSON.stringify({ enabled: true, threshold: 20, hidden: [] }));
  put.run('internal:appliance_fired', JSON.stringify({ 1: '2026-12-17' }));
  put.run('language', JSON.stringify('ro'));
  migrate(db);
  const keys = db.prepare('SELECT key FROM settings ORDER BY key').all().map((r) => (r as { key: string }).key);
  assert.deepEqual(keys, ['language']);
  db.close();
});

test('physical button → NVR: the grid or one NVR camera (e.g. the doorbell); the camera must be an NVR camera', async () => {
  // shapes first (pure)
  const p = (buttons: unknown) => validateSettingsPatch({ buttons }).ok;
  const B = { entity_id: 'event.remote_button', event_type: 'click', chore_id: null, member_id: null };
  assert.ok(p([{ ...B, action: 'nvr', camera_id: null }]));
  assert.ok(p([{ ...B, action: 'nvr', camera_id: 'camera.gate' }]));
  assert.ok(p([{ ...B, action: 'nvr' }]));
  for (const bad of [{ ...B, action: 'nvr', camera_id: 'light.x' }, { ...B, action: 'frame', camera_id: 'camera.gate' }, { ...B, action: 'nvr', camera_id: 5 }]) {
    assert.ok(!p([bad]), JSON.stringify(bad));
  }
  const s = await startStack();
  try {
    const put = (b: unknown) => fetch(`${s.base}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify(b) });
    assert.equal((await put({ nvr_cameras: ['camera.gate'] })).status, 200);
    // only an NVR camera (the wall may fetch only those); and it cannot leave the NVR list while a button uses it
    assert.equal((await put({ buttons: [{ ...B, action: 'nvr', camera_id: 'camera.garden' }] })).status, 400);
    assert.equal((await put({ buttons: [{ ...B, action: 'nvr', camera_id: 'camera.gate' }, { ...B, event_type: 'double', action: 'nvr', camera_id: null }] })).status, 200);
    const r = await put({ nvr_cameras: [] });
    assert.equal(r.status, 400);
    assert.equal(((await r.json()) as { error: string }).error, 'camera_in_button');
    s.config.trustIngress = false;
    assert.equal((await put({ buttons: [] })).status, 401);
    s.config.trustIngress = true;

    // a press → SSE "wall" with that camera; a double press → the grid
    const ctrl = new AbortController();
    const sse = await fetch(`${s.base}/api/events`, { signal: ctrl.signal });
    const reader = sse.body!.getReader();
    let text = '';
    const until = async (re: RegExp): Promise<void> => {
      const end = Date.now() + 5000;
      while (!re.test(text) && Date.now() < end) text += new TextDecoder().decode((await reader.read()).value ?? new Uint8Array());
      assert.match(text, re);
    };
    await until(/event: hello/);
    const attrs = s.fake.states.get('event.remote_button')!.attributes;
    s.fake.setState('event.remote_button', '2026-12-18T09:00:00.000+00:00', { ...attrs, event_type: 'click' });
    await until(/event: wall\ndata: \{"action":"nvr","camera":"camera.gate"\}/);
    s.fake.setState('event.remote_button', '2026-12-18T09:00:05.000+00:00', { ...attrs, event_type: 'double' });
    await until(/event: wall\ndata: \{"action":"nvr","camera":null\}/);
    ctrl.abort();
    await reader.cancel().catch(() => {});
  } finally {
    await s.stop();
  }
});

test('modules + virtual buttons: shapes, edge + conditions, actions of a module that is off do nothing, NVR off = no NVR cameras', async () => {
  // pure: conditions and the time window
  assert.ok(condHolds({ entity_id: 'sensor.x', op: 'above', value: 5 }, '6'));
  assert.ok(!condHolds({ entity_id: 'sensor.x', op: 'above', value: 5 }, 'unavailable'));
  assert.ok(!condHolds({ entity_id: 'sensor.x', op: 'below', value: 5 }, ''));
  assert.ok(condHolds({ entity_id: 'binary_sensor.x', op: 'is', value: 'on' }, 'on'));
  assert.ok(!condHolds({ entity_id: 'binary_sensor.x', op: 'not', value: 'on' }, 'unknown'));
  assert.ok(inWindow('23:30', '22:00', '06:00') && inWindow('05:59', '22:00', '06:00') && !inWindow('06:00', '22:00', '06:00'));
  assert.ok(inWindow('08:00', '07:00', '09:00') && !inWindow('09:00', '07:00', '09:00'));
  // shapes
  const p = (b: unknown) => validateSettingsPatch(b);
  const W = { entity_id: 'binary_sensor.gate_person', op: 'is', value: 'on' };
  const T = { when: W, and: null, from: null, to: null, action: 'nvr', chore_id: null, member_id: null, camera_id: 'camera.gate' };
  assert.ok(p({ triggers: [T] }).ok);
  assert.ok(p({ triggers: [{ ...T, from: '22:00', to: '06:00', and: { entity_id: 'sensor.outdoor_temperature', op: 'below', value: 0 } }] }).ok);
  for (const bad of [
    { ...T, from: '22:00' }, { ...T, from: '25:00', to: '06:00' }, { ...T, from: '06:00', to: '06:00' },
    { ...T, when: { ...W, op: 'above', value: 'x' } }, { ...T, when: { ...W, op: 'is', value: '' } }, { ...T, when: { ...W, op: 'gt' } },
    { ...T, when: { ...W, entity_id: 'not an id' } }, { ...T, action: 'scene' }, { ...T, action: 'frame' }, { ...T, extra: 1 },
    { ...T, action: 'chore', camera_id: null }, { ...T, and: { entity_id: 'sensor.x', op: 'is' } },
  ]) assert.ok(!p({ triggers: [bad] }).ok, JSON.stringify(bad));
  assert.ok(!p({ triggers: Array(21).fill(T) }).ok);
  assert.ok(p({ modules: { nvr: false } }).ok);
  for (const bad of [{ nvr: 1 }, { other: true }, [], null]) assert.equal((p({ modules: bad }) as { error?: string }).error, 'invalid_modules');
  assert.equal((p({ modules: { family: false, agenda: false, notes: false, home: false } }) as { error?: string }).error, 'no_page_module');

  const s = await startStack();
  try {
    const put = (b: unknown) => fetch(`${s.base}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify(b) });
    assert.equal((await put({ nvr_cameras: ['camera.gate'] })).status, 200);
    // refusals: an entity the picker does not offer (hidden / config / missing), a camera outside the NVR list, the kiosk
    for (const id of ['light.hidden_one', 'switch.coffee_child_lock', 'sensor.nope']) {
      assert.equal((await put({ triggers: [{ ...T, when: { ...W, entity_id: id } }] })).status, 400, id);
      assert.equal((await put({ triggers: [{ ...T, and: { ...W, entity_id: id } }] })).status, 400, id);
    }
    assert.equal((await put({ triggers: [{ ...T, camera_id: 'camera.garden' }] })).status, 400);
    s.config.trustIngress = false;
    assert.equal((await put({ triggers: [T] })).status, 401);
    assert.equal((await put({ modules: { nvr: false } })).status, 401);
    s.config.trustIngress = true;
    // gate person → gate camera, only while the garden lights are off; a window that is never now: nothing
    const later = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Bucharest', hour: '2-digit', hourCycle: 'h23' }).format(new Date());
    const h = (n: number) => `${String((Number(later) + n) % 24).padStart(2, '0')}:00`;
    assert.equal((await put({ triggers: [
      { ...T, and: { entity_id: 'switch.garden_lights', op: 'is', value: 'off' } },
      { ...T, action: 'frame', camera_id: null, from: h(2), to: h(3) },
    ] })).status, 200);
    const t2 = await j(await fetch(`${s.base}/api/bootstrap`));
    assert.equal(t2.settings.triggers.length, 2);
    assert.deepEqual(t2.settings.modules, { family: true, agenda: true, notes: true, home: true, nvr: true, advent: false });
    // removing the camera a trigger uses is refused
    assert.equal((await j(await put({ nvr_cameras: [] }))).error, 'camera_in_button');

    const ctrl = new AbortController();
    const sse = await fetch(`${s.base}/api/events`, { signal: ctrl.signal });
    const reader = sse.body!.getReader();
    let text = '';
    // One pump appends everything that arrives; `read` only waits.
    void (async () => {
      for (;;) {
        const r = await reader.read().catch(() => ({ done: true, value: undefined }));
        if (r.done) return;
        text += new TextDecoder().decode(r.value);
      }
    })();
    const read = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));
    await read(300);
    const set = (id: string, state: string) => s.fake.setState(id, state, s.fake.states.get(id)!.attributes);
    set('binary_sensor.gate_person', 'on');
    await read(600);
    assert.match(text, /event: wall\ndata: \{"action":"nvr","camera":"camera.gate"\}/);
    assert.doesNotMatch(text, /"action":"frame"/); // outside its window
    // still on: no second fire (an edge, not a level)
    text = '';
    s.fake.setState('binary_sensor.gate_person', 'on', { ...s.fake.states.get('binary_sensor.gate_person')!.attributes, x: 1 });
    await read(400);
    assert.doesNotMatch(text, /event: wall/);
    // the other condition fails: nothing
    set('binary_sensor.gate_person', 'off');
    set('switch.garden_lights', 'on');
    set('binary_sensor.gate_person', 'on');
    await read(500);
    assert.doesNotMatch(text, /event: wall/);
    // the NVR module off: no wall action, no NVR cameras for the wall (list empty, pictures refused)
    set('switch.garden_lights', 'off');
    set('binary_sensor.gate_person', 'off');
    assert.equal((await put({ modules: { nvr: false } })).status, 200);
    set('binary_sensor.gate_person', 'on');
    await read(500);
    assert.doesNotMatch(text, /event: wall/);
    assert.deepEqual((await j(await fetch(`${s.base}/api/nvr`))).cameras, []);
    assert.equal((await fetch(`${s.base}/api/camera/camera.gate/snapshot`)).status, 403);
    assert.equal((await put({ modules: { nvr: true } })).status, 200);
    assert.equal((await fetch(`${s.base}/api/camera/camera.gate/snapshot`)).status, 200);
    ctrl.abort();
    await reader.cancel().catch(() => {});
  } finally {
    await s.stop();
  }
});
