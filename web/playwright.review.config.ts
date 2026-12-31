import { defineConfig } from '@playwright/test';
import base, { PORTS } from './playwright.config.ts';

export default defineConfig({
  ...base,
  testDir: `${import.meta.dirname}/e2e`,
  testMatch: '**/review-tour.spec.ts',
  testIgnore: [],
  outputDir: `${import.meta.dirname}/test-results/review`,
  globalSetup: `${import.meta.dirname}/e2e/pair-setup.ts`,
  globalTeardown: `${import.meta.dirname}/e2e/teardown.ts`,
  timeout: 420_000,
  projects: [{ name: 'tour', use: { browserName: 'chromium', hasTouch: true, viewport: { width: 1920, height: 1200 }, baseURL: `http://127.0.0.1:${PORTS.ingress}/` } }],
});
