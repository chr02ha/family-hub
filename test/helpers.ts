import type { PhotoFrame } from '../server/photos.ts';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../server/config.ts';
import { migrate, openDb } from '../server/db.ts';
import { startFakeHa } from '../dev/fake-ha.ts';
import { HaClient } from '../server/ha/client.ts';
import { createApp } from '../server/http.ts';
import { createLogger } from '../server/logger.ts';

export const silentLog = createLogger('error', () => {});

export function randomToken(): string {
  return randomBytes(16).toString('hex');
}

export function waitFor(cond: () => boolean, ms = 3000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (cond()) return resolve();
      if (Date.now() - start > ms) return reject(new Error('waitFor timeout'));
      setTimeout(tick, 10);
    };
    tick();
  });
}

export async function startStack(opts: { weatherFeatures?: number; notesList?: boolean; quotes?: boolean; withHa?: boolean; now?: () => Date; onFamilyChange?: () => void; frame?: PhotoFrame | null } = {}) {
  const token = randomToken();
  const fake = await startFakeHa({ token, weatherFeatures: opts.weatherFeatures, notesList: opts.notesList });
  const db = openDb(':memory:');
  migrate(db);
  // The thought-of-the-day fill (60 add_item calls) runs in the background; only tests that ask for it get it.
  if (!opts.quotes) db.prepare("INSERT INTO settings (key, value) VALUES ('internal:quotes_seeded', 'true')").run();
  const dir = mkdtempSync(join(tmpdir(), 'fh-web-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>fh</title>');
  const config: Config = {
    port: 0,
    host: '127.0.0.1',
    dataDir: dir,
    staticDir: dir,
    logLevel: 'error',
    trustIngress: true,
    ingressPeer: '127.0.0.1', // tests connect from loopback, so loopback plays the Supervisor
    allowedHosts: [],
    ha: { mode: 'standalone', wsUrl: `ws://127.0.0.1:${fake.port}/api/websocket`, restUrl: `http://127.0.0.1:${fake.port}`, token },
  };
  const ha =
    opts.withHa === false
      ? null
      : new HaClient({ url: config.ha.wsUrl, token, log: silentLog, pingIntervalMs: 60_000 });
  ha?.start();
  if (ha) await waitFor(() => ha.connected);
  const app = createApp({ config, db, ha, log: silentLog, now: opts.now, onFamilyChange: opts.onFamilyChange, frame: opts.frame });
  await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  return {
    base,
    fake,
    ha,
    db,
    config,
    async stop() {
      ha?.stop();
      await app.close();
      await fake.close();
      db.close();
    },
  };
}
