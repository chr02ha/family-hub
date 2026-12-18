// UI speed budget check. Read-only except one tap on a light tile and the Admin sheet.
//
// Budget (Raspberry Pi 5 + 14" 1920x1200 kiosk):
//   first contentful paint < 2000 ms, tap → visible feedback < 100 ms, sheet open (tap → dialog painted) < 250 ms,
//   long tasks during a page switch < 50 ms each.
//
// Dev machine (numbers are NOT the Pi's, only a smoke test):
//   node tools/ui-perf.mjs http://127.0.0.1:8100/
// On the Pi (the real measurement): start the kiosk Chromium with --remote-debugging-port=9222 (localhost only), then from
// the Pi itself (Node + playwright-core): CDP=http://127.0.0.1:9222 node tools/ui-perf.mjs
// SECURITY: never expose the debugging port beyond localhost; it gives full control of the browser.
import { createRequire } from 'node:module';
const require = createRequire(new URL('../web/package.json', import.meta.url));
const { chromium } = require('playwright');

const url = process.argv[2] ?? 'http://127.0.0.1:8100/';
const BUDGET = { fcp: 2000, tap: 100, sheet: 250, longTask: 50 };
const browser = process.env.CDP ? await chromium.connectOverCDP(process.env.CDP) : await chromium.launch();
const page = process.env.CDP ? browser.contexts()[0].pages()[0] : await browser.newPage({ viewport: { width: 1920, height: 1200 }, hasTouch: true });
if (!process.env.CDP) await page.goto(url);
await page.waitForLoadState('networkidle').catch(() => {});

const fcp = await page.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null);
await page.evaluate(() => {
  window.__long = [];
  new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push(e.duration))).observe({ type: 'longtask', buffered: false });
});

// Tap feedback: time from the pointer event to the next painted frame after the tile's class changes.
async function timeToPaint(trigger, changed) {
  return page.evaluate(async ([trig, sel]) => {
    const el = document.querySelector(trig);
    if (!el) return null;
    const t0 = performance.now();
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    el.click();
    for (let i = 0; i < 120; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      if (document.querySelector(sel)) return performance.now() - t0;
    }
    return null;
  }, [trigger, changed]);
}
// Go to the first page that has a device tile.
{
  const t = page.locator('nav.pages button.tabbtn');
  for (let i = 0; i < (await t.count()) && !(await page.locator('.tile button.main').count()); i++) {
    await t.nth(i).click();
    await page.waitForTimeout(300);
  }
}
const tap = await timeToPaint('.tile:not(.on) button.main', '.tile.on, button:active');
const sheet = await timeToPaint('.tools button', '[role=dialog]');
await page.locator('[role=dialog] button.close, [role=dialog] button[aria-label="Închide"], [role=dialog] button[aria-label="Close"]').first().click().catch(() => {});
const tabs = page.locator('nav.pages button.tabbtn');
for (let i = 0; i < (await tabs.count()); i++) await tabs.nth(i).click();
await page.waitForTimeout(500);
const longest = await page.evaluate(() => Math.max(0, ...window.__long));

const row = (name, v, b) => `${name.padEnd(28)} ${v === null ? 'n/a' : `${Math.round(v)} ms`.padEnd(9)} budget ${b} ms  ${v === null ? '?' : v <= b ? 'OK' : 'OVER'}`;
console.log(row('first contentful paint', fcp, BUDGET.fcp));
console.log(row('tap → feedback (light tile)', tap, BUDGET.tap));
console.log(row('tap → sheet painted', sheet, BUDGET.sheet));
console.log(row('longest task (page switch)', longest, BUDGET.longTask));
if (!process.env.CDP) await browser.close();
