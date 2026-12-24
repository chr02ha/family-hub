import { expect, test } from '@playwright/test';
import { openAdmin } from './helpers';

test('a dialog takes the focus, keeps Tab inside and closes with Escape', async ({ page }, info) => {
  await page.goto('./');
  await openAdmin(page, info);
  const dlg = page.getByRole('dialog').last();
  const inside = () => dlg.evaluate((el) => el.contains(document.activeElement));
  await expect.poll(inside).toBe(true);
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+Tab');
  expect(await inside()).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
