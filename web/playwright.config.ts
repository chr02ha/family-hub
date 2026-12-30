// End-to-end tests: Chromium at the wall screen's 1920x1200, against the real backend serving the
// production build, and the fake HA. Two backends = two actors:
//   ingress (trusted peer, admin without PIN) and kiosk (direct, admin needs the PIN).
// SECURITY: the fake HA token is random per run (never hardcoded); every server binds 127.0.0.1.
// Ports differ from the live dev stack (8123/8099/8100/5173/5174) so both can run at once.
import { defineConfig, devices } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// The config is evaluated again in every worker; env vars set here are inherited by the workers,
// so all of them see the same token and data dirs as the servers started by the runner.
process.env.FH_E2E_TOKEN ??= randomBytes(16).toString('hex');
process.env.FH_E2E_DATA ??= mkdtempSync(join(tmpdir(), 'fh-e2e-'));
// The kiosk project is a paired wall screen (e2e/pair-setup.ts registers this token); random per run.
process.env.FH_E2E_SCREEN ??= randomBytes(32).toString('base64url');
const pairedWall = {
  cookies: [{ name: 'fh_screen', value: process.env.FH_E2E_SCREEN, domain: '127.0.0.1', path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Strict' as const }],
  origins: [],
};

/** Solid-gradient PNG (no people, no metadata) so the photo frame has something to show. */
function png(w: number, h: number, hue: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer): number => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const o = y * (w * 3 + 1);
    for (let x = 0; x < w; x++) {
      raw[o + 1 + x * 3] = (hue + (x * 120) / w) & 0xff;
      raw[o + 2 + x * 3] = (80 + (y * 120) / h) & 0xff;
      raw[o + 3 + x * 3] = (200 - hue / 2) & 0xff;
    }
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const photos = join(process.env.FH_E2E_DATA, 'photos');
if (!process.env.FH_E2E_PHOTOS) {
  process.env.FH_E2E_PHOTOS = photos;
  mkdirSync(photos, { recursive: true });
  writeFileSync(join(photos, 'a.png'), png(1600, 1000, 40));
  writeFileSync(join(photos, 'b.png'), png(800, 1200, 120));
  writeFileSync(join(photos, 'c.png'), png(1600, 1000, 200));
}

const portBase = Number(process.env.FH_E2E_PORT_BASE ?? 8199);
if (!Number.isInteger(portBase) || portBase < 1024 || portBase > 65509) throw new Error('FH_E2E_PORT_BASE must be an integer from 1024 to 65509');
export const PORTS = { fakeHa: portBase + 24, ingress: portBase, kiosk: portBase + 1 } as const;

const app = resolve(import.meta.dirname, '..');
const node = `"${process.execPath}" --experimental-strip-types --disable-warning=ExperimentalWarning`;
const common = {
  HA_URL: `http://127.0.0.1:${PORTS.fakeHa}`,
  HA_TOKEN: process.env.FH_E2E_TOKEN,
  HOST: '127.0.0.1',
  STATIC_DIR: resolve(import.meta.dirname, 'dist'),
  LOG_LEVEL: 'warn',
  PHOTOS_DIR: photos,
};

export default defineConfig({
  testDir: './e2e',
  testIgnore: '**/ui-audit.spec.ts',
  outputDir: './test-results',
  globalSetup: './e2e/pair-setup.ts',
  globalTeardown: './e2e/teardown.ts',
  fullyParallel: false,
  workers: 1, // one shared fake HA and one DB per actor: tests run in order
  retries: 0,
  timeout: 30_000,
  reporter: [['list']],
  use: {
    viewport: { width: 1920, height: 1200 },
    deviceScaleFactor: 1,
    locale: 'ro-RO',
    timezoneId: 'Europe/Bucharest',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: `${node} dev/fake-ha.ts`,
      cwd: app,
      env: { PORT: String(PORTS.fakeHa), FAKE_HA_HOST: '127.0.0.1', FAKE_HA_TOKEN: process.env.FH_E2E_TOKEN, FAKE_HA_CONTROL: '1' },
      port: PORTS.fakeHa,
      reuseExistingServer: false,
    },
    {
      command: `${node} server/main.ts`,
      cwd: app,
      env: { ...common, PORT: String(PORTS.ingress), DATA_DIR: join(process.env.FH_E2E_DATA, 'ingress'), FRAME_CACHE_DIR: join(process.env.FH_E2E_DATA, 'frame-ingress'), TRUST_INGRESS: 'true', INGRESS_PEER: '127.0.0.1', MCP_ENABLED: 'true' },
      url: `http://127.0.0.1:${PORTS.ingress}/api/health`,
      reuseExistingServer: false,
    },
    {
      command: `${node} server/main.ts`,
      cwd: app,
      env: { ...common, PORT: String(PORTS.kiosk), DATA_DIR: join(process.env.FH_E2E_DATA, 'kiosk'), FRAME_CACHE_DIR: join(process.env.FH_E2E_DATA, 'frame-kiosk'), TRUST_INGRESS: 'false', SCREEN_ADMIN: 'true', PIN_MAX_ATTEMPTS: '5', PIN_LOCK_MINUTES: '5' },
      url: `http://127.0.0.1:${PORTS.kiosk}/api/health`,
      reuseExistingServer: false,
    },
  ],
  projects: [
    { name: 'ingress', use: { ...devices['Desktop Chrome'], viewport: { width: 1920, height: 1200 }, baseURL: `http://127.0.0.1:${PORTS.ingress}/` } },
    { name: 'kiosk', use: { ...devices['Desktop Chrome'], viewport: { width: 1920, height: 1200 }, baseURL: `http://127.0.0.1:${PORTS.kiosk}/`, storageState: pairedWall } },
  ],
});
