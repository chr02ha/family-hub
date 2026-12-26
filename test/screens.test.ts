// SECURITY: an unpaired LAN browser gets nothing; pairing needs the parent; revoking cuts access at once.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deviceLabel } from '../server/screens.ts';
import { startStack, waitFor } from './helpers.ts';

const PIN = '482193'; // test-only, set at runtime against an in-memory DB

/** A browser on the LAN: its own cookie jar (empty = never the test wall's cookie). */
function browser(base: string) {
  let cookie = 'none=1';
  let token = '';
  const call = async (method: string, path: string, body?: unknown, extra: Record<string, string> = {}) => {
    const headers: Record<string, string> = { 'x-fh': '1', cookie, ...extra };
    if (token) headers['x-admin-token'] = token;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0]!;
    const isJson = res.headers.get('content-type')?.startsWith('application/json');
    return { status: res.status, set, data: (isJson ? await res.json() : null) as any, res };
  };
  return { call, login: async (pin: string) => (token = (await call('POST', '/admin/login', { pin })).data.token) };
}

async function lanStack() {
  const s = await startStack();
  const H = { 'content-type': 'application/json', 'x-fh': '1' };
  await fetch(`${s.base}/api/admin/pin`, { method: 'POST', headers: H, body: JSON.stringify({ pin: PIN }) });
  s.config.trustIngress = false; // from here on every request is a direct LAN client
  return s;
}

test('screens: an unpaired browser gets no data at all, only health and pairing', async () => {
  const s = await lanStack();
  try {
    const tv = browser(s.base);
    const gets = ['/bootstrap', '/events', '/dashboard', '/nvr', '/weather', '/weather/week', '/family', '/agenda', '/notes', '/quote', '/frame/next',
      '/camera/camera.front/snapshot', '/camera/camera.front/stream', '/media/media_player.tv/art', '/admin/backup', '/admin/screens', '/nothing-here'];
    for (const path of gets) {
      const r = await tv.call('GET', path);
      assert.equal(r.status, 401, path);
      assert.equal(r.data.error, 'pairing_required', path);
    }
    for (const path of ['/control', '/admin/login', '/admin/pin']) {
      assert.equal((await tv.call('POST', path, { pin: PIN })).data.error, 'pairing_required', path);
    }
    assert.equal((await tv.call('GET', '/health')).status, 200);
    const forged = await fetch(`${s.base}/api/bootstrap`, { headers: { cookie: `fh_screen=${'A'.repeat(43)}` } });
    assert.equal(forged.status, 401);
  } finally {
    await s.stop();
  }
});

test('screens: code + parent PIN pairs that screen only; revoking cuts its live connection', async () => {
  const s = await lanStack();
  try {
    const tv = browser(s.base);
    const phone = browser(s.base);
    const start = (await tv.call('POST', '/pair/start', {})).data;
    assert.match(start.code, /^[A-HJKMNP-Z2-9]{6}$/);
    assert.deepEqual((await tv.call('POST', '/pair/poll', { secret: start.secret })).data, { status: 'pending' });
    // The code alone collects nothing: the token goes to the holder of the secret.
    assert.deepEqual((await phone.call('POST', '/pair/poll', { secret: start.code })).data, { status: 'expired' });

    const seen = (await phone.call('GET', `/pair/request?code=${start.code.toLowerCase()}`)).data;
    assert.equal(seen.needs_pin, true);
    assert.equal(seen.secret, undefined);
    assert.equal((await phone.call('POST', '/pair/approve', { code: start.code })).status, 401);
    assert.equal((await phone.call('POST', '/pair/approve', { code: start.code, pin: '000000' })).data.error, 'wrong_pin');
    assert.equal((await phone.call('POST', '/pair/approve', { code: start.code, pin: PIN })).status, 200);

    const done = await tv.call('POST', '/pair/poll', { secret: start.secret });
    assert.equal(done.data.status, 'approved');
    assert.match(done.set!, /^fh_screen=[\w-]{43}; Path=\/; Max-Age=\d+; HttpOnly; SameSite=Strict$/);
    assert.equal((await tv.call('GET', '/bootstrap')).status, 200);
    // Single use, and approving did not pair the phone.
    assert.deepEqual((await browser(s.base).call('POST', '/pair/poll', { secret: start.secret })).data, { status: 'expired' });
    assert.equal((await phone.call('GET', '/bootstrap')).status, 401);
    // Only the hash is stored.
    const stored = JSON.stringify(s.db.prepare('SELECT * FROM screens').all());
    assert.ok(!stored.includes(done.set!.slice('fh_screen='.length).split(';')[0]!));

    const events = await fetch(`${s.base}/api/events`, { headers: { cookie: done.set!.split(';')[0]! } });
    const reader = events.body!.getReader();
    await reader.read();

    const wallCall = (method: string, path: string, token?: string) =>
      fetch(`${s.base}/api${path}`, { method, headers: { 'x-fh': '1', ...(token ? { 'x-admin-token': token } : {}) } });
    assert.equal((await wallCall('GET', '/admin/screens')).status, 401, 'the list needs the PIN');
    const token = ((await (await fetch(`${s.base}/api/admin/login`, { method: 'POST', headers: { 'x-fh': '1', 'content-type': 'application/json' }, body: JSON.stringify({ pin: PIN }) })).json()) as any).token;
    const list = ((await (await wallCall('GET', '/admin/screens', token)).json()) as any).screens;
    assert.equal(list.length, 2);
    assert.deepEqual(list.map((x: any) => x.current), [true, false]);
    assert.equal((await wallCall('DELETE', `/admin/screens/${list[1].id}`, token)).status, 200);

    assert.equal((await tv.call('GET', '/bootstrap')).status, 401);
    await assert.rejects(async () => {
      for (;;) if ((await reader.read()).done) throw new Error('closed');
    });
  } finally {
    await s.stop();
  }
});

test('screens: the PIN cannot be guessed through pairing, and a stranger does not lock the wall out', async () => {
  const s = await lanStack();
  try {
    const tv = browser(s.base);
    const { code } = (await tv.call('POST', '/pair/start', {})).data;
    const statuses = await Promise.all(Array.from({ length: 30 }, (_, i) => tv.call('POST', '/pair/approve', { code, pin: String(100000 + i) }).then((r) => r.status)));
    assert.ok(statuses.filter((x) => x === 401).length <= 10, statuses.join(','));
    assert.equal((await tv.call('POST', '/pair/approve', { code, pin: PIN })).data.error, 'locked');
    // The paired wall has its own budget: the parent still gets in there.
    const wall = await fetch(`${s.base}/api/admin/login`, { method: 'POST', headers: { 'x-fh': '1', 'content-type': 'application/json' }, body: JSON.stringify({ pin: PIN }) });
    assert.equal(wall.status, 200);
    // And the parents are told.
    await waitFor(() => s.fake.calls.some((c: any) => c.domain === 'persistent_notification' && c.service === 'create'));
  } finally {
    await s.stop();
  }
});

test('screens: no PIN yet -> only Home Assistant can approve; codes expire; one address cannot fill the table', async () => {
  let t = Date.parse('2026-12-24T12:00:00Z');
  const s = await startStack({ now: () => new Date(t) });
  try {
    s.config.trustIngress = false;
    const tv = browser(s.base);
    const first = (await tv.call('POST', '/pair/start', {})).data;
    assert.equal((await tv.call('POST', '/pair/approve', { code: first.code, pin: PIN })).data.error, 'pin_not_set');
    s.config.trustIngress = true; // the Home Assistant admin
    assert.equal((await tv.call('POST', '/pair/approve', { code: first.code })).status, 200);
    s.config.trustIngress = false;

    const later = (await tv.call('POST', '/pair/start', {})).data;
    t += 5 * 60_000 + 1;
    assert.deepEqual((await tv.call('POST', '/pair/poll', { secret: later.secret })).data, { status: 'expired' });
    assert.equal((await tv.call('GET', `/pair/request?code=${later.code}`)).status, 404);

    const codes: string[] = [];
    for (let i = 0; i < 4; i++) codes.push((await tv.call('POST', '/pair/start', {})).data.code);
    assert.equal((await tv.call('GET', `/pair/request?code=${codes[0]}`)).status, 404);
    assert.equal((await tv.call('GET', `/pair/request?code=${codes[3]}`)).status, 200);
    t += 61_000;
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await tv.call('POST', '/pair/start', {})).status);
    assert.deepEqual(statuses.slice(9), [200, 429, 429]);
    const noCsrf = await fetch(`${s.base}/api/pair/start`, { method: 'POST' });
    assert.equal(noCsrf.status, 403);
  } finally {
    await s.stop();
  }
});

test('screens: a parent can name a screen at approval and rename it; bad names are refused', async () => {
  const s = await startStack();
  try {
    const tv = browser(s.base); // ingress (trusted peer): no PIN needed
    const start = (await tv.call('POST', '/pair/start', {})).data;
    assert.equal((await tv.call('POST', '/pair/approve', { code: start.code, name: 'x'.repeat(41) })).status, 400);
    assert.equal((await tv.call('POST', '/pair/approve', { code: start.code, name: '  Bucătărie ' })).status, 200);
    await tv.call('POST', '/pair/poll', { secret: start.secret });
    const last = async () => (await tv.call('GET', '/admin/screens')).data.screens.at(-1);
    const added = await last();
    assert.equal(added.name, 'Bucătărie');
    assert.equal((await tv.call('PATCH', `/admin/screens/${added.id}`, { name: 'Hol' })).status, 200);
    assert.equal((await last()).name, 'Hol');
    assert.equal((await tv.call('PATCH', `/admin/screens/${added.id}`, { name: ' ' })).status, 400);
    assert.equal((await tv.call('PATCH', '/admin/screens/9999', { name: 'Hol' })).status, 404);
    s.config.trustIngress = false;
    assert.equal((await tv.call('PATCH', `/admin/screens/${added.id}`, { name: 'Alt' })).status, 401);
  } finally {
    await s.stop();
  }
});

test('screens: device label', () => {
  assert.equal(deviceLabel('Mozilla/5.0 (Linux; Android 16; SM-S948B) AppleWebKit/537.36 Chrome/142.0 Mobile Safari/537.36'), 'Android · Chrome');
  assert.equal(deviceLabel('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Safari/604.1'), 'iPad · Safari');
  assert.equal(deviceLabel(undefined), '?');
});
