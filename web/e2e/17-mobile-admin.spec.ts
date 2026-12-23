import { expect, test } from '@playwright/test';
import { closeSheet, openAdmin } from './helpers';

test('admin sections use a dropdown on mobile and tabs on desktop', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await openAdmin(page, info);

  const dialog = page.getByRole('dialog');
  const section = dialog.getByLabel('Secțiune de administrare');
  await expect(section).toBeVisible();
  await expect(dialog.locator('.tabs')).toBeHidden();
  await section.selectOption('home');
  await expect(section).toHaveValue('home');
  await expect(dialog.locator('.tabs [role="tab"][aria-selected="true"]')).toHaveText('Casă');

  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(dialog.locator('.tabs')).toBeVisible();
  await expect(section).toBeHidden();
  await expect(dialog.getByRole('tab', { name: 'Casă' })).toHaveAttribute('aria-selected', 'true');
  await closeSheet(page);
});
