// SECURITY regression tests: PIN brute force via parallel requests, DNS rebinding via Host.
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { test } from 'node:test';
import { parseAllowedHosts } from '../server/config.ts';
import { LoginLimiter } from '../server/pin.ts';
import { startStack } from './helpers.ts';

const H = { 'content-type': 'application/json', 'x-fh': '1' };

/** fetch() cannot set Host, so use node:http directly. */
function getWithHost(base: string, path: string, host: string | null, cookie = ''): Promise<number> {
  const u = new URL(base);
  return new Promise((resolve, reject) => {
    const req = request({ host: u.hostname, port: u.port, path, method: 'GET', setHost: host !== null, headers: { ...(host === null ? {} : { host }), ...(cookie ? { cookie } : {}) } }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
    req.end();
  });
}

test('login limiter: attempts are reserved before the async check, so parallel ones cannot exceed the budget', () => {
  let t = 0;
  const l = new LoginLimiter({ policy: { maxAttempts: 5, lockMs: 5 * 60_000, maxLockMs: 24 * 3600_000 }, now: () => t });
  for (let i = 0; i < 5; i++) assert.equal(l.tryBegin(), true);
  assert.equal(l.tryBegin(), false); // 5 in flight: no 6th, even before any result is known
  for (let i = 0; i < 5; i++) l.finish(false);
  assert.ok(l.remainingLockMs() > 0);
  assert.equal(l.tryBegin(), false);
  t += 5 * 60_000 + 1;
  assert.equal(l.tryBegin(), true);
  l.finish(true);
  assert.equal(l.tryBegin(), true); // success resets the budget
  l.finish(false);
});

test('http: a parallel burst of logins verifies at most 10 PINs and never lets the right one through', async () => {
  const s = await startStack();
  try {
    // Test-only PIN, set at runtime against an in-memory DB.
    await fetch(`${s.base}/api/admin/pin`, { method: 'POST', headers: H, body: JSON.stringify({ pin: '482165' }) });
    s.config.trustIngress = false; // attacker is a direct (LAN) client
    const pins = Array.from({ length: 40 }, (_, i) => (i === 25 ? '482165' : String(1000 + i)));
    const statuses = await Promise.all(
      pins.map((pin) =>
        fetch(`${s.base}/api/admin/login`, { method: 'POST', headers: H, body: JSON.stringify({ pin }) }).then((r) => r.status),
      ),
    );
    assert.ok(!statuses.includes(200), 'right PIN must not be accepted inside a brute-force burst');
    assert.ok(statuses.filter((x) => x === 401).length <= 10, `verified too many: ${statuses.join(',')}`);
    assert.equal(statuses.filter((x) => x === 429).length + statuses.filter((x) => x === 401).length, 40);
  } finally {
    await s.stop();
  }
});

test('http: direct clients with a foreign Host (DNS rebinding) are refused; local names are accepted', async () => {
  const s = await startStack();
  try {
    s.config.trustIngress = false;
    s.config.allowedHosts = ['hub.example.net'];
    for (const host of ['evil.example.com', 'evil.example.com:8100', '127.0.0.1.nip.io', 'localhost.evil.com']) {
      assert.equal(await getWithHost(s.base, '/api/bootstrap', host), 403, host);
      assert.equal(await getWithHost(s.base, '/', host), 403, host);
    }
    // Node itself answers 400 to HTTP/1.1 without Host; either way it never reaches the app.
    assert.ok([400, 403].includes(await getWithHost(s.base, '/api/bootstrap', null)), 'missing Host');
    for (const host of ['127.0.0.1:8100', '192.168.1.20:8100', '[::1]:8100', 'localhost:8100', 'homeassistant.local:8100', 'homeassistant:8100', 'pi.home.arpa', 'HUB.example.net:8100']) {
      assert.equal(await getWithHost(s.base, '/api/bootstrap', host, s.screenCookie), 200, host);
    }
  } finally {
    await s.stop();
  }
});

test('http: ingress (Supervisor peer) is not subject to the Host check', async () => {
  const s = await startStack();
  try {
    s.config.trustIngress = true;
    assert.equal(await getWithHost(s.base, '/api/bootstrap', 'my-ha.example.org'), 200);
  } finally {
    await s.stop();
  }
});

test('config: allowed hosts from env and add-on options are normalised and validated', () => {
  assert.deepEqual(
    parseAllowedHosts(' Hub.Example.net ,bad host,', ['pi.lan', 'x'.repeat(300), 42, 'hub.example.net', '-bad.lan']),
    ['hub.example.net', 'pi.lan'],
  );
  assert.deepEqual(parseAllowedHosts(undefined, undefined), []);
});
