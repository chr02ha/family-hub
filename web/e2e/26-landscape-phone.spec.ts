import { expect, test, type Page } from '@playwright/test';
import { call, isKiosk } from './helpers';

// iPhone held sideways: wider than the 768 px phone breakpoint, but too short for the wall grid. Chromium emulation
// (CI has no WebKit), with real touch events.
test.use({
  viewport: { width: 874, height: 402 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
});

async function drag(page: Page, x: number, y: number, dy: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 12; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (dy * i) / 12 }] });
    await page.waitForTimeout(16);
  }
  // Hold still before lifting: no momentum scroll, during which the next tap would only stop the page.
  await page.waitForTimeout(150);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + dy }] });
  await page.waitForTimeout(150);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

test('landscape phone: every page uses the phone layout and scrolls with a finger', async ({ page, request }, info) => {
  test.skip(isKiosk(info), 'phone layout through Ingress');
  const settings = await call(request, 'PUT', '/settings', { modules: { family: true, agenda: true, notes: true, home: true }, layout: null });
  expect(settings.status()).toBe(200);
  await page.goto('./');
  const tabs = page.locator('nav.pages button.tabbtn');
  await expect(tabs.first()).toBeVisible();
  const count = await tabs.count();
  expect(count).toBeGreaterThan(1);

  for (let i = 0; i < count; i++) {
    await tabs.nth(i).tap();
    await expect(tabs.nth(i)).toHaveAttribute('aria-current', 'page');
    // Make the page longer than the screen whatever it holds, then start from its top.
    await page.addStyleTag({ content: 'main.stage { padding-bottom: 150vh !important; }' });
    await page.evaluate(() => window.scrollTo(0, 0));
    await drag(page, 437, 300, -200);
    await expect.poll(() => page.evaluate(() => window.scrollY), { message: `page ${i + 1} scrolls` }).toBeGreaterThan(50);
    const nav = (await page.locator('nav.pages').boundingBox())!;
    expect(nav.y + nav.height).toBeGreaterThan(398); // the bar stays at the bottom edge
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(874);
  }
});
