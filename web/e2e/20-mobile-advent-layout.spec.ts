import { expect, test } from '@playwright/test';
import { call, isKiosk } from './helpers';

test('mobile Advent calendar keeps a visible month grid', async ({ page, request }, info) => {
  test.skip(isKiosk(info), 'mobile Ingress layout is exercised in the ingress project');
  const now = new Date();
  const response = await call(request, 'PUT', '/settings', {
    modules: { advent: true },
    advent: { month: now.getMonth() + 1, from: 1, to: 31, members: [], auto: true },
    layout: null,
  });
  expect(response.status()).toBe(200);

  try {
    await page.setViewportSize({ width: 402, height: 874 });
    await page.goto('./');
    await page.locator('nav.pages').getByRole('button', { name: /Advent/ }).click();

    const calendar = page.locator('[data-block="advent.calendar"]');
    const monthGrid = calendar.locator('.cq .grid');
    await expect(calendar).toBeVisible();
    await expect(calendar.locator('button.door')).toHaveCount(31);
    await expect.poll(() => monthGrid.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThan(250);
  } finally {
    const cleanup = await call(request, 'PUT', '/settings', { modules: { advent: false }, layout: null });
    expect(cleanup.status()).toBe(200);
  }
});
