import { expect, test } from '@playwright/test';
import { call, isKiosk } from './helpers';

test('mobile vertical scroll changes section only after reaching a page boundary', async ({ page, request }, info) => {
  test.skip(isKiosk(info), 'section navigation uses the mobile Ingress layout');
  const response = await call(request, 'PUT', '/settings', {
    modules: { family: true, agenda: true, notes: true, home: true, advent: true },
    quote_enabled: true,
    layout: null,
  });
  expect(response.status()).toBe(200);

  try {
    await page.setViewportSize({ width: 402, height: 874 });
    await page.goto('./');
    const tabs = page.locator('nav.pages button.tabbtn');
    expect(await tabs.count()).toBeGreaterThan(1);
    const current = page.locator('nav.pages button.tabbtn[aria-current="page"]');
    const firstIndex = await tabs.evaluateAll((items) => items.findIndex((item) => item.getAttribute('aria-current') === 'page'));
    expect(firstIndex).toBeGreaterThanOrEqual(0);

    // Make a tall page fixture so a normal scroll can stop in the middle or at an edge.
    await page.evaluate(() => {
      document.body.style.minHeight = '220vh';
      window.scrollTo(0, 0);
    });
    await page.mouse.wheel(0, 500);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expect(current).toHaveAttribute('aria-current', 'page');

    await page.mouse.wheel(0, 100_000);
    await expect.poll(() => page.evaluate(() => {
      const root = document.scrollingElement ?? document.documentElement;
      return Math.max(root.scrollTop, document.body.scrollTop, window.scrollY) + window.innerHeight >= Math.max(root.scrollHeight, document.body.scrollHeight) - 2;
    })).toBe(true);
    await expect(current).toHaveAttribute('aria-current', 'page');

    // More scroll at the end advances exactly one section and starts it at the top.
    await page.mouse.wheel(0, 120);
    await expect(tabs.nth(firstIndex + 1)).toHaveAttribute('aria-current', 'page');
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.locator('main.stage')).toHaveClass(/mobile-next/);
    await expect(page.locator('main.stage')).not.toHaveClass(/mobile-next/);

    // Wait out the one-gesture cooldown, then scroll up at the top to return to the preceding section and its bottom edge.
    await page.waitForTimeout(150);
    await page.mouse.wheel(0, -120);
    await expect(tabs.nth(firstIndex)).toHaveAttribute('aria-current', 'page');
    await expect.poll(() => page.evaluate(() => {
      const root = document.scrollingElement ?? document.documentElement;
      return Math.max(root.scrollTop, document.body.scrollTop, window.scrollY) + window.innerHeight >= Math.max(root.scrollHeight, document.body.scrollHeight) - 2;
    })).toBe(true);
  } finally {
    const cleanup = await call(request, 'PUT', '/settings', { modules: { family: true, agenda: true, notes: true, home: true, advent: false }, quote_enabled: false, layout: null });
    expect(cleanup.status()).toBe(200);
  }
});
