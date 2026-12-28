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
      broadcast: () => {}, alerts: null, familyChanged: () => {}, valveRetryMs: 20,
    });

    await waitFor(() => s.fake.calls.filter((c) => c.domain === 'valve' && c.service === 'close_valve').length > closesBefore);
    await waitFor(() => owed(s) === '{}'); // dropped only after the valve was seen closed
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
    broadcast: () => {}, alerts: null, familyChanged: () => {}, valveRetryMs: 20,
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

const owed = (s: Awaited<ReturnType<typeof startStack>>): string =>
  (s.db.prepare("SELECT value FROM settings WHERE key = 'internal:valve_deadlines'").get() as { value: string }).value;
const service = (s: Awaited<ReturnType<typeof startStack>>) =>
  new HomeService({ db: s.db, ha: s.ha, meta: null, log: silentLog, now: () => new Date(), broadcast: () => {}, alerts: null, familyChanged: () => {}, valveRetryMs: 20 });

test('an "ok" answer is not proof: the close is retried until the valve reports closed (HA skips unavailable ones)', async () => {
  const s = await startStack();
  const send = s.ha.callService.bind(s.ha);
  let reachable = false;
  let closes = 0;
  s.ha.callService = (async (...args: Parameters<typeof send>) => {
    if (args[1] === 'close_valve') {
      closes++;
      if (!reachable) return undefined as Awaited<ReturnType<typeof send>>;
    }
    return send(...args);
  }) as typeof send;
  const home = service(s);
  try {
    await home.openValve('valve.zone_1', 0.001);
    await waitFor(() => closes >= 3);
    assert.notEqual(owed(s), '{}');
    reachable = true;
    await waitFor(() => owed(s) === '{}');
    assert.equal(s.fake.states.get('valve.zone_1')?.state, 'closed');
  } finally {
    home.stop();
    await s.stop();
  }
});

test('a close tapped while HA is still opening wins, and nothing is forgotten too early', async () => {
  const s = await startStack();
  const send = s.ha.callService.bind(s.ha);
  let release = (): void => {};
  const late = new Promise<void>((done) => (release = done));
  s.ha.callService = (async (...args: Parameters<typeof send>) => {
    if (args[1] === 'open_valve') await late;
    return send(...args);
  }) as typeof send;
  const home = service(s);
  try {
    const opening = home.openValve('valve.zone_1', 5);
    await home.closeValve('valve.zone_1');
    await new Promise((done) => setTimeout(done, 80));
    assert.notEqual(owed(s), '{}', 'kept while the opening is unanswered');
    release();
    await opening;
    await waitFor(() => owed(s) === '{}');
    assert.equal(s.fake.states.get('valve.zone_1')?.state, 'closed');
  } finally {
    home.stop();
    await s.stop();
  }
});
