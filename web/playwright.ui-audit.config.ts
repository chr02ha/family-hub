// Four local visual smoke profiles: iPhone 16 Pro and 1920x1200 touchscreen,
// each with and without the Home Assistant navigation shell.
import { defineConfig, devices } from '@playwright/test';
import base, { PORTS } from './playwright.config.ts';

const ingress = `http://127.0.0.1:${PORTS.ingress}/`;
const wall = { width: 1920, height: 1200 };
const phone = { width: 402, height: 874 };
const iphone = devices['iPhone 16 Pro'];
const auditDir = import.meta.dirname;

export default defineConfig({
  ...base,
  testDir: `${auditDir}/e2e`,
  testMatch: '**/ui-audit.spec.ts',
  testIgnore: [],
  outputDir: `${auditDir}/test-results/ui-audit`,
  globalSetup: `${auditDir}/e2e/pair-setup.ts`,
  globalTeardown: `${auditDir}/e2e/teardown.ts`,
  projects: [
    {
      name: 'iphone16pro-no-menu',
      use: { browserName: 'chromium', ...iphone, viewport: phone, screen: phone, baseURL: ingress },
    },
    {
      name: 'iphone16pro-ha-menu',
      use: { browserName: 'chromium', ...iphone, viewport: phone, screen: phone, baseURL: ingress },
    },
    {
      name: 'wall-1920x1200-no-menu',
      use: { browserName: 'chromium', viewport: wall, screen: wall, deviceScaleFactor: 1, hasTouch: true, baseURL: ingress },
    },
    {
      name: 'wall-1920x1200-ha-menu',
      use: { browserName: 'chromium', viewport: wall, screen: wall, deviceScaleFactor: 1, hasTouch: true, baseURL: ingress },
    },
  ],
});
