// Removes this run's temporary DBs (they hold a PIN hash; COMPLIANCE: no personal data in e2e).
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

export default function teardown(): void {
  const dir = process.env.FH_E2E_DATA;
  if (dir && dir.startsWith(tmpdir())) rmSync(dir, { recursive: true, force: true });
}
