import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startStack, waitFor, silentLog } from './helpers.ts';
import { HomeService } from '../server/home.ts';

test('restart recovery honours a persisted valve deadline even when HA reports stale closed state', async () => {
  const s = await startStack();
  try {
    s.db.prepare("INSERT INTO settings (key, value) VALUES ('internal:valve_deadlines', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(JSON.stringify({ 'valve.zone_1': Date.now() - 1 }));

    // Simulate HA's cached state still saying closed after an open command was sent before a crash.
    assert.equal(s.fake.states.get('valve.zone_1')?.state, 'closed');
    const closesBefore = s.fake.calls.filter((c) => c.domain === 'valve' && c.service === 'close_valve').length;
    const recovered = new HomeService({
      db: s.db, ha: s.ha, meta: null, log: silentLog, now: () => new Date(),
      broadcast: () => {}, alerts: null, familyChanged: () => {},
    });

    await waitFor(() => s.fake.calls.filter((c) => c.domain === 'valve' && c.service === 'close_valve').length > closesBefore);
    const stored = s.db.prepare("SELECT value FROM settings WHERE key = 'internal:valve_deadlines'").get() as { value: string };
    assert.deepEqual(JSON.parse(stored.value), {});
    recovered.stop();
  } finally {
    await s.stop();
  }
});

test('a failed opening still closes the valve: HA may have acted before the error', async () => {
  const s = await startStack();
  const send = s.ha.callService.bind(s.ha);
  s.ha.callService = (async (...args: Parameters<typeof send>) => {
    if (args[1] === 'open_valve') throw new Error('timeout');
    return send(...args);
  }) as typeof send;
  const home = new HomeService({
    db: s.db, ha: s.ha, meta: null, log: silentLog, now: () => new Date(),
    broadcast: () => {}, alerts: null, familyChanged: () => {},
  });
  try {
    const closes = () => s.fake.calls.filter((c) => c.domain === 'valve' && c.service === 'close_valve').length;
    const before = closes();
    await assert.rejects(home.openValve('valve.zone_1', 5));
    await waitFor(() => closes() > before);
  } finally {
    home.stop();
    await s.stop();
  }
});
