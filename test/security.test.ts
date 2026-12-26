// SECURITY regression tests: PIN brute force via parallel requests, DNS rebinding via Host.
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { test } from 'node:test';
import { parseAllowedHosts, parseTrustedProxies } from '../server/config.ts';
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

test('config: trusted proxies from env and add-on options accept IP literals only', () => {
  assert.deepEqual(
    parseTrustedProxies(' 127.0.0.1 , ::ffff:192.168.1.2, *, nginx.local, 10.0.0.0/24', ['[2001:db8::1]', '127.0.0.1', 42, 'bad']),
    ['127.0.0.1', '192.168.1.2', '2001:db8::1'],
  );
  assert.deepEqual(parseTrustedProxies(undefined, undefined), []);
});

test('http: forwarded headers are ignored when the peer is not in TRUST_PROXY', async () => {
  const s = await startStack();
  try {
    await fetch(`${s.base}/api/admin/pin`, { method: 'POST', headers: H, body: JSON.stringify({ pin: '482165' }) });
    s.config.trustIngress = false;
    s.config.trustedProxies = [];

    const startRes = await fetch(`${s.base}/api/pair/start`, {
      method: 'POST',
      headers: { ...H, cookie: 'none=1', 'x-forwarded-for': '192.168.50.10', 'x-forwarded-proto': 'https' },
      body: '{}',
    });
    const start = (await startRes.json()) as { code: string; secret: string };
    const reqInfo = (await (await fetch(`${s.base}/api/pair/request?code=${start.code}`, {
      headers: { cookie: 'none=1', 'x-forwarded-for': '192.168.50.10' },
    })).json()) as { address: string };
    assert.equal(reqInfo.address, '127.0.0.1');

    assert.equal((await fetch(`${s.base}/api/pair/approve`, {
      method: 'POST',
      headers: { ...H, cookie: 'none=1' },
      body: JSON.stringify({ code: start.code, pin: '482165' }),
    })).status, 200);
    const pollRes = await fetch(`${s.base}/api/pair/poll`, {
      method: 'POST',
      headers: { ...H, cookie: 'none=1', 'x-forwarded-proto': 'https' },
      body: JSON.stringify({ secret: start.secret }),
    });
    assert.equal(pollRes.status, 200);
    assert.doesNotMatch(pollRes.headers.get('set-cookie') ?? '', /; Secure/);
  } finally {
    await s.stop();
  }
});

test('http: TRUST_PROXY uses right-to-left X-Forwarded-For and X-Forwarded-Proto, never affecting ingress actor', async () => {
  const s = await startStack();
  try {
    await fetch(`${s.base}/api/admin/pin`, { method: 'POST', headers: H, body: JSON.stringify({ pin: '482165' }) });
    // Even with trustIngress=true, spoofing X-Forwarded-For to match ingressPeer must NEVER grant ingress access.
    s.config.trustIngress = true;
    s.config.ingressPeer = '10.99.99.99';
    s.config.trustedProxies = ['127.0.0.1', '10.0.0.2'];

    const spoofedIngress = await fetch(`${s.base}/api/bootstrap`, {
      headers: { cookie: 'none=1', 'x-forwarded-for': '10.99.99.99' },
    });
    assert.equal(spoofedIngress.status, 401);

    // Client behind trusted proxy chain: spoofed leftmost IP (1.2.3.4) is ignored; rightmost non-proxy IP wins.
    const startRes = await fetch(`${s.base}/api/pair/start`, {
      method: 'POST',
      headers: { ...H, cookie: 'none=1', 'x-forwarded-for': '1.2.3.4, 192.168.50.25, 10.0.0.2' },
      body: '{}',
    });
    const start = (await startRes.json()) as { code: string; secret: string };
    const reqInfo = (await (await fetch(`${s.base}/api/pair/request?code=${start.code}`, {
      headers: { cookie: 'none=1' },
    })).json()) as { address: string };
    assert.equal(reqInfo.address, '192.168.50.25');

    // Separate forwarded clients get independent MAX_PENDING_PER_ADDRESS budgets.
    const otherCodes: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await fetch(`${s.base}/api/pair/start`, {
        method: 'POST',
        headers: { ...H, cookie: 'none=1', 'x-forwarded-for': '192.168.50.26' },
        body: '{}',
      });
      otherCodes.push(((await r.json()) as { code: string }).code);
    }
    assert.equal((await fetch(`${s.base}/api/pair/request?code=${start.code}`, { headers: { cookie: 'none=1' } })).status, 200);
    assert.equal(otherCodes.length, 3);

    // X-Forwarded-Proto: https marks screen cookies Secure (and appended "https, http" does not).
    assert.equal((await fetch(`${s.base}/api/pair/approve`, {
      method: 'POST',
      headers: { ...H, cookie: 'none=1', 'x-forwarded-for': '192.168.50.30' },
      body: JSON.stringify({ code: start.code, pin: '482165' }),
    })).status, 200);
    const pollHttps = await fetch(`${s.base}/api/pair/poll`, {
      method: 'POST',
      headers: { ...H, cookie: 'none=1', 'x-forwarded-for': '192.168.50.25', 'x-forwarded-proto': 'https' },
      body: JSON.stringify({ secret: start.secret }),
    });
    assert.equal(pollHttps.status, 200);
    assert.match(pollHttps.headers.get('set-cookie') ?? '', /; Secure$/);

    const staleHttps = await fetch(`${s.base}/api/bootstrap`, {
      headers: { cookie: 'fh_screen=stale', 'x-forwarded-proto': 'https' },
    });
    assert.equal(staleHttps.status, 401);
    assert.equal(staleHttps.headers.get('set-cookie'), 'fh_screen=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict; Secure');

    const spoofedProto = await fetch(`${s.base}/api/bootstrap`, {
      headers: { cookie: 'fh_screen=stale', 'x-forwarded-proto': 'https, http' },
    });
    assert.equal(spoofedProto.status, 401);
    assert.equal(spoofedProto.headers.get('set-cookie'), 'fh_screen=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict');

    // Per-device PIN lockouts are isolated per forwarded client IP behind the proxy.
    for (let i = 0; i < 10; i++) {
      await fetch(`${s.base}/api/admin/login`, {
        method: 'POST',
        headers: { ...H, 'x-forwarded-for': '192.168.50.40' },
        body: JSON.stringify({ pin: '000000' }),
      });
    }
    const lockedClient = await fetch(`${s.base}/api/admin/login`, {
      method: 'POST',
      headers: { ...H, 'x-forwarded-for': '192.168.50.40' },
      body: JSON.stringify({ pin: '482165' }),
    });
    assert.equal(lockedClient.status, 429);
    const otherClient = await fetch(`${s.base}/api/admin/login`, {
      method: 'POST',
      headers: { ...H, 'x-forwarded-for': '192.168.50.41' },
      body: JSON.stringify({ pin: '482165' }),
    });
    assert.equal(otherClient.status, 200);
  } finally {
    await s.stop();
  }
});
