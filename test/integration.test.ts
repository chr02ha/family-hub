import assert from 'node:assert/strict';
import { test } from 'node:test';
import { silentLog, startStack, waitFor } from './helpers.ts';
import { HaClient } from '../server/ha/client.ts';
import { startFakeHa } from '../dev/fake-ha.ts';

const H = { 'content-type': 'application/json', 'x-fh': '1' };

test('ha client: connects, loads states, receives changes, calls services, reconnects', async () => {
  const s = await startStack({ withHa: true });
  const ha = s.ha!;
  assert.ok(ha.states.has('weather.openweathermap'));
  const seen: string[] = [];
  ha.on('state', (id: string) => seen.push(id));
  s.fake.setState('light.living', 'on');
  await waitFor(() => seen.includes('light.living'));
  assert.equal(ha.states.get('light.living')!.state, 'on');
  await ha.callService('light', 'turn_off', {}, 'light.living');
  await waitFor(() => ha.states.get('light.living')!.state === 'off');

  s.fake.disconnectAll();
  await waitFor(() => !ha.connected);
  await waitFor(() => ha.connected, 6000);
  await s.stop();
});

test('ha client: wrong token never connects', async () => {
  const fake = await startFakeHa({ token: 'right' });
  const ha = new HaClient({ url: `ws://127.0.0.1:${fake.port}/api/websocket`, token: 'wrong', log: silentLog });
  ha.start();
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(ha.connected, false);
  ha.stop();
  await fake.close();
});

test('http: bootstrap, csrf guard, pin flow, admin-only settings', async () => {
  const s = await startStack();
  s.config.trustIngress = false; // act as the kiosk (direct)
  let r = await fetch(`${s.base}/api/bootstrap`);
  let b = (await r.json()) as any;
  assert.equal(b.actor, 'direct');
  assert.equal(b.admin, false);
  assert.equal(b.pinSet, false);
  assert.equal(b.ha.connected, true);

  // CSRF: mutating request without X-FH is refused
  r = await fetch(`${s.base}/api/settings`, { method: 'PUT', body: '{}', headers: { 'content-type': 'application/json' } });
  assert.equal(r.status, 403);

  // kiosk cannot create the first PIN
  r = await fetch(`${s.base}/api/admin/pin`, { method: 'POST', headers: H, body: JSON.stringify({ pin: '482165' }) });
  assert.equal(r.status, 403);

  // settings need admin
  r = await fetch(`${s.base}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify({ language: 'en' }) });
  assert.equal(r.status, 401);

  // ingress creates the PIN
  s.config.trustIngress = true;
  r = await fetch(`${s.base}/api/admin/pin`, { method: 'POST', headers: H, body: JSON.stringify({ pin: '482165' }) });
  assert.equal(r.status, 200);

  // back to kiosk: login fails then succeeds
  s.config.trustIngress = false;
  r = await fetch(`${s.base}/api/admin/login`, { method: 'POST', headers: H, body: JSON.stringify({ pin: '0000' }) });
  assert.equal(r.status, 401);
  r = await fetch(`${s.base}/api/admin/login`, { method: 'POST', headers: H, body: JSON.stringify({ pin: '482165' }) });
  assert.equal(r.status, 200);
  const { token } = (await r.json()) as { token: string };

  const A = { ...H, 'x-admin-token': token };
  // The weather source is an integration setting: a screen needs the SCREEN_ADMIN opt-in (see full-admin.test.ts).
  r = await fetch(`${s.base}/api/settings`, { method: 'PUT', headers: A, body: JSON.stringify({ weather_entity: 'weather.openweathermap' }) });
  assert.equal(r.status, 403);
  s.config.screenAdmin = true;
  r = await fetch(`${s.base}/api/settings`, { method: 'PUT', headers: A, body: JSON.stringify({ language: 'en', weather_entity: 'weather.openweathermap' }) });
  assert.equal(r.status, 200);
  r = await fetch(`${s.base}/api/settings`, { method: 'PUT', headers: A, body: JSON.stringify({ weather_entity: 'light.nope' }) });
  assert.equal(r.status, 400);
  r = await fetch(`${s.base}/api/admin/ha-entities?domain=weather`, { headers: A });
  const ents = (await r.json()) as any;
  assert.ok(ents.entities.some((e: any) => e.entity_id === 'weather.openweathermap'));
  r = await fetch(`${s.base}/api/admin/ha-entities?domain=x%27;--`, { headers: A });
  assert.equal(r.status, 400);

  r = await fetch(`${s.base}/api/admin/logout`, { method: 'POST', headers: A });
  r = await fetch(`${s.base}/api/settings`, { method: 'PUT', headers: A, body: '{}' });
  assert.equal(r.status, 401);
  await s.stop();
});

test('http: login lockout after repeated failures', async () => {
  const s = await startStack();
  try {
    s.config.trustIngress = true;
    await fetch(`${s.base}/api/admin/pin`, { method: 'POST', headers: H, body: JSON.stringify({ pin: '482165' }) });
    const statuses: number[] = [];
    let body: { error?: string; retry_after_s?: number } = {};
    for (let i = 0; i < 10; i++) {
      const r = await fetch(`${s.base}/api/admin/login`, { method: 'POST', headers: H, body: JSON.stringify({ pin: '1111' }) });
      statuses.push(r.status);
      body = await r.json();
    }
    // The failure that triggers the lock already answers "locked", so the wall shows the countdown at once.
    assert.deepEqual(statuses, [...Array(9).fill(401), 429]);
    assert.equal(body.error, 'locked');
    assert.ok((body.retry_after_s ?? 0) > 0);
    const r = await fetch(`${s.base}/api/admin/login`, { method: 'POST', headers: H, body: JSON.stringify({ pin: '482165' }) });
    assert.equal(r.status, 429); // even the right PIN is refused while locked
  } finally {
    await s.stop();
  }
});

test('weather: hourly forecast, fallback to daily, not configured', async () => {
  const s = await startStack();
  let w = (await (await fetch(`${s.base}/api/weather`)).json()) as any;
  assert.equal(w.available, false);
  assert.equal(w.reason, 'not_configured');

  await fetch(`${s.base}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify({ weather_entity: 'weather.openweathermap' }) });
  w = (await (await fetch(`${s.base}/api/weather`)).json()) as any;
  assert.equal(w.available, true);
  assert.equal(w.forecastType, 'hourly');
  assert.equal(w.forecast.length, 24);
  assert.equal(w.temperature, 1);
  // Weather sheet: hourly of the card + the 7-day forecast.
  let wk = (await (await fetch(`${s.base}/api/weather/week`)).json()) as any;
  assert.equal(wk.hourly.length, 24);
  assert.ok(wk.daily.length >= 5 && wk.daily.length <= 7); // the fake has 5 days, HA up to 7 are kept
  assert.deepEqual(Object.keys(wk.daily[0]).sort(), ['cond', 'low', 'pp', 't', 'temp']);

  await fetch(`${s.base}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify({ weather_entity: 'weather.forecast_home' }) });
  w = (await (await fetch(`${s.base}/api/weather`)).json()) as any;
  assert.equal(w.forecastType, 'daily'); // daily-only entity
  assert.ok(w.forecast[0].low !== null);
  wk = (await (await fetch(`${s.base}/api/weather/week`)).json()) as any;
  assert.deepEqual([wk.hourly.length, wk.daily.length > 0], [0, true]);
  await s.stop();
});

test('sse: receives ha status and settings events', async () => {
  const s = await startStack();
  const ctrl = new AbortController();
  const res = await fetch(`${s.base}/api/events`, { signal: ctrl.signal });
  assert.equal(res.headers.get('content-type'), 'text/event-stream');
  const reader = res.body!.getReader();
  let text = '';
  const pump = (async () => {
    const dec = new TextDecoder();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        text += dec.decode(value);
      }
    } catch {
      /* aborted */
    }
  })();
  await waitFor(() => text.includes('event: hello'));
  await fetch(`${s.base}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify({ palette: 'night' }) });
  await waitFor(() => text.includes('event: settings') && text.includes('"palette":"night"'));
  s.fake.setState('weather.openweathermap', 'rainy', { temperature: 2, temperature_unit: '°C' });
  await fetch(`${s.base}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify({ weather_entity: 'weather.openweathermap' }) });
  s.fake.setState('weather.openweathermap', 'rainy', { temperature: 3, temperature_unit: '°C' });
  await waitFor(() => text.includes('event: weather') && text.includes('"temperature":3'));
  ctrl.abort();
  await pump;
  await s.stop();
});

test('static: serves index, blocks traversal, no secrets in responses', async () => {
  const s = await startStack();
  let r = await fetch(`${s.base}/`);
  assert.equal(r.status, 200);
  assert.ok((await r.text()).includes('<title>fh</title>'));
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  r = await fetch(`${s.base}/..%2f..%2fetc%2fpasswd`);
  assert.ok([403, 404].includes(r.status));
  r = await fetch(`${s.base}/nope.js`);
  assert.equal(r.status, 404);
  const boot = JSON.stringify(await (await fetch(`${s.base}/api/bootstrap`)).json());
  assert.ok(!boot.includes(s.config.ha.token));
  await s.stop();
});
