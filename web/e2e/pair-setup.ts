// Registers the kiosk project's screen cookie (playwright.config.ts) in the kiosk backend's temp DB,
// as if a parent had paired that wall screen. Runs after the servers, so the schema exists.
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';

export default function setup(): void {
  // The specs read Romanian labels; the app's own default is English.
  for (const actor of ['ingress', 'kiosk']) {
    const code = `
      import { openDb } from ${JSON.stringify(join(resolve(import.meta.dirname, '../../server'), 'db.ts'))};
      import { writeSettings } from ${JSON.stringify(join(resolve(import.meta.dirname, '../../server'), 'settings.ts'))};
      const db = openDb(process.env.DB_FILE);
      writeSettings(db, { language: 'ro' });
      db.close();`;
    execFileSync(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', '--input-type=module', '-e', code], {
      env: { ...process.env, DB_FILE: join(process.env.FH_E2E_DATA!, actor, 'family-hub.db') },
    });
  }
  const dataRoot = process.env.FH_E2E_DATA!;
  const server = resolve(import.meta.dirname, '../../server');
  const code = `
    import { createHash } from 'node:crypto';
    import { openDb } from ${JSON.stringify(join(server, 'db.ts'))};
    const db = openDb(process.env.DB_FILE);
    const at = new Date().toISOString();
    db.prepare('INSERT INTO screens (name, address, token_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)')
      .run('e2e wall', '127.0.0.1', createHash('sha256').update(process.env.FH_E2E_SCREEN).digest('hex'), at, at);
    db.close();`;
  execFileSync(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', '--input-type=module', '-e', code], {
    env: { ...process.env, DB_FILE: join(dataRoot, 'kiosk', 'family-hub.db') },
  });
}
