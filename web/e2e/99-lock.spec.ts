// 5 wrong PINs lock the wall for 5 minutes. Runs last (file name):
// the lock is global on the kiosk backend, so no later kiosk test could log in.
import { expect, test } from '@playwright/test';
import { ensureKioskPin, isKiosk, shot, typePin } from './helpers';

test('kiosk: 5 wrong PINs show the lock message; even the right PIN is refused while locked', async ({ page }, info) => {
  test.skip(!isKiosk(info), 'wall only');
  const pin = ensureKioskPin();
  const wrong = String((Number(pin) + 7) % 1000000).padStart(6, '0');
  await page.goto('./');
  await page.locator('.tools button').first().click();
  for (let i = 0; i < 5; i++) {
    await typePin(page, wrong);
    await expect(page.getByRole('alert')).not.toBeEmpty();
  }
  // Live m:ss countdown from the first locked answer; the keys are disabled meanwhile.
  const alert = page.getByRole('alert');
  await expect(alert).toHaveText(/^Prea multe încercări\. Încearcă din nou peste [45]:\d{2}\.$/);
  const first = await alert.textContent();
  await expect(alert).not.toHaveText(first!, { timeout: 3000 }); // it ticks
  await expect(page.getByRole('dialog').getByRole('button', { name: '1', exact: true })).toBeDisabled();
  await shot(page, info, '99-locked');
  // The server enforces the lock, whatever the browser shows: even the right PIN is refused.
  const r = await page.request.post('./api/admin/login', { headers: { 'x-fh': '1' }, data: { pin } });
  expect(r.status()).toBe(429);
  await expect(page.getByRole('tablist')).toHaveCount(0);
});
