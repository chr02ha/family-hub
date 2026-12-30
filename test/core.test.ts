import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MIGRATIONS, migrate, openDb } from '../server/db.ts';
import { checkServiceCall } from '../server/ha/allowlist.ts';
import { toWsUrl } from '../server/config.ts';
import { AdminSessions, LoginLimiter, hashPin, isValidNewPin, isValidPinFormat, verifyPin } from '../server/pin.ts';
import { parsePinLock, parseTls } from '../server/config.ts';
import { getSecret, readSettings, setSecret, validateSettingsPatch, writeSettings } from '../server/settings.ts';
import { createLogger } from '../server/logger.ts';

test('migrations are idempotent', () => {
  const db = openDb(':memory:');
  assert.equal(migrate(db), MIGRATIONS.length);
  assert.equal(migrate(db), 0);
});

test('settings: defaults, patch, validation, secrets never leak', () => {
  const db = openDb(':memory:');
  migrate(db);
  assert.equal(readSettings(db).language, 'en');
  writeSettings(db, { language: 'en', weather_entity: 'weather.openweathermap' });
  assert.equal(readSettings(db).language, 'en');
  setSecret(db, 'pin_hash', 'x');
  assert.equal(getSecret(db, 'pin_hash'), 'x');
  assert.ok(!JSON.stringify(readSettings(db)).includes('pin_hash'));
  assert.equal(validateSettingsPatch({ language: 'not a code' }).ok, false);
  assert.equal(validateSettingsPatch({ weather_entity: 'light.x' }).ok, false);
  assert.equal(validateSettingsPatch({ hacker: 1 }).ok, false);
  assert.equal(validateSettingsPatch({ weather_entity: null }).ok, true);
  // Thought of the day: on by default, boolean only
  assert.equal(readSettings(db).quote_enabled, true);
  assert.equal(validateSettingsPatch({ quote_enabled: 'yes' }).ok, false);
  assert.equal(validateSettingsPatch({ quote_enabled: false }).ok, true);
});

test('pin: format, hash, verify', async () => {
  assert.ok(isValidPinFormat('1234'));
  assert.ok(!isValidNewPin('12345'));
  assert.ok(isValidNewPin('123456'));
  assert.ok(!isValidPinFormat('12'));
  assert.ok(!isValidPinFormat('12ab'));
  assert.ok(!isValidPinFormat(1234));
  const h = await hashPin('4821');
  assert.ok(h.startsWith('scrypt$'));
  assert.ok(!h.includes('4821'));
  assert.equal(await verifyPin('4821', h), true);
  assert.equal(await verifyPin('4822', h), false);
  assert.equal(await verifyPin('4821', 'garbage'), false);
});

test('login limiter: per address, doubling locks, saved across restarts, forgotten after a quiet day', () => {
  let t = 0;
  let saved: unknown = null;
  const policy = { maxAttempts: 3, lockMs: 1000, maxLockMs: 3000 };
  const make = () => new LoginLimiter({ policy, now: () => t, load: saved, save: (s) => (saved = JSON.parse(JSON.stringify(s))) });
  let l = make();
  const fail = (scope: 'paired' | 'open', address: string): number => {
    assert.ok(l.tryBegin(scope, address));
    return l.finish(false, scope, address);
  };
  assert.deepEqual([fail('open', 'a'), fail('open', 'a'), fail('open', 'a')], [0, 0, 1000]);
  assert.equal(l.tryBegin('open', 'a'), false);
  assert.equal(l.remainingLockMs('open', 'b'), 0); // another address is not affected
  assert.equal(l.remainingLockMs('paired', 'a'), 0); // nor the paired screens
  l = make(); // restart
  assert.equal(l.remainingLockMs('open', 'a'), 1000);
  for (const expected of [2000, 3000, 3000]) {
    t += 3001;
    fail('open', 'a');
    fail('open', 'a');
    assert.equal(fail('open', 'a'), expected);
  }
  t += 3000 + 3001;
  assert.deepEqual([fail('open', 'a'), fail('open', 'a'), fail('open', 'a')], [0, 0, 1000]);
});

test('login limiter: everybody together gets three times one address, separately for paired and unpaired', () => {
  const l = new LoginLimiter({ policy: { maxAttempts: 3, lockMs: 1000, maxLockMs: 3000 }, now: () => 0 });
  for (let i = 0; i < 9; i++) {
    assert.ok(l.tryBegin('open', `addr${i}`), String(i));
    l.finish(false, 'open', `addr${i}`);
  }
  assert.equal(l.tryBegin('open', 'fresh'), false);
  assert.ok(l.tryBegin('paired', 'fresh'));
  l.finish(true, 'paired', 'fresh');
  l.reset();
  assert.ok(l.tryBegin('open', 'fresh'));
});

test('config: PIN lock and HTTPS options are bounded', () => {
  assert.deepEqual(parsePinLock({}, {}), { maxAttempts: 10, lockMs: 15 * 60_000, maxLockMs: 24 * 3600_000 });
  assert.deepEqual(parsePinLock({}, { pin_max_attempts: 1000, pin_lock_minutes: 120, pin_lock_max_hours: 1 }), { maxAttempts: 50, lockMs: 7200_000, maxLockMs: 7200_000 });
  assert.equal(parseTls({}, {}), null);
  assert.deepEqual(parseTls({}, { ssl: true, certfile: '../x.pem', keyfile: 'k.pem' }), { port: 8443, certFile: '/ssl/fullchain.pem', keyFile: '/ssl/k.pem' });
});

test('admin sessions expire on inactivity and cap at 5', () => {
  let t = 0;
  const s = new AdminSessions({ idleMs: 1000, now: () => t });
  const a = s.create();
  assert.ok(s.check(a));
  t += 900;
  assert.ok(s.check(a)); // activity refreshes
  t += 1100;
  assert.ok(!s.check(a));
  const first = s.create();
  for (let i = 0; i < 5; i++) s.create();
  assert.ok(!s.check(first)); // evicted
});

test('allowlist: accepts valid, rejects everything else', () => {
  assert.equal(checkServiceCall({ service: 'light.turn_on', entity_id: 'light.living', data: { brightness_pct: 40 } }).ok, true);
  assert.equal(checkServiceCall({ service: 'climate.set_temperature', entity_id: 'climate.living', data: { temperature: 21.5 } }).ok, true);
  // Colour: exactly three integers 0-255, nothing else.
  assert.equal(checkServiceCall({ service: 'light.turn_on', entity_id: 'light.a', data: { rgb_color: [255, 120, 0] } }).ok, true);
  assert.equal(checkServiceCall({ service: 'light.turn_on', entity_id: 'light.a', data: { rgb_color: [0, 0, 0], brightness_pct: 50 } }).ok, true);
  const bad = [
    { service: 'lock.unlock', entity_id: 'lock.front' },
    { service: 'light.turn_on', entity_id: 'switch.x' },
    { service: 'light.turn_on', entity_id: 'light.a', data: { brightness_pct: 101 } },
    { service: 'light.turn_on', entity_id: 'light.a', data: { rgb_color: [1, 2, 256] } },
    { service: 'light.turn_on', entity_id: 'light.a', data: { rgb_color: [1, 2, 3, 4] } },
    { service: 'light.turn_on', entity_id: 'light.a', data: { rgb_color: [1, 2] } },
    { service: 'light.turn_on', entity_id: 'light.a', data: { rgb_color: [1.5, 2, 3] } },
    { service: 'light.turn_on', entity_id: 'light.a', data: { rgb_color: ['1', 2, 3] } },
    { service: 'light.turn_on', entity_id: 'light.a', data: { rgb_color: { r: 1, g: 2, b: 3 } } },
    { service: 'light.turn_on', entity_id: 'light.a', data: { hs_color: [30, 100] } },
    { service: 'light.toggle', entity_id: 'light.a', data: { rgb_color: [1, 2, 3] } },
    { service: 'climate.set_temperature', entity_id: 'climate.a', data: { temperature: 60 } },
    { service: 'light.turn_on', entity_id: ['light.a'] },
    { service: 'light.turn_on', entity_id: 'light.a; drop' },
    null,
  ];
  for (const b of bad) assert.equal(checkServiceCall(b).ok, false, JSON.stringify(b));
});

test('toWsUrl converts http(s) HA urls', () => {
  assert.equal(toWsUrl('http://ha.local:8123'), 'ws://ha.local:8123/api/websocket');
  assert.equal(toWsUrl('https://ha.example/'), 'wss://ha.example/api/websocket');
});

test('logger redacts sensitive keys', () => {
  const lines: string[] = [];
  const log = createLogger('info', (l) => lines.push(l));
  log.info('x', { token: 'abc', pin: '1234', ok: 1 });
  assert.ok(!lines[0]!.includes('abc') && !lines[0]!.includes('1234'));
  assert.ok(lines[0]!.includes('"ok":1'));
});
