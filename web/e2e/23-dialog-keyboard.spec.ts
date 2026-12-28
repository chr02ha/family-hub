import { expect, test } from '@playwright/test';
import { adminSection, adminTab, call, isKiosk, openAdmin } from './helpers';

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

test('two module switches tapped before the first save returns both stick', async ({ page, request }, info) => {
  test.skip(isKiosk(info), 'Admin on Ingress is enough');
  const modules = async () => ((await (await request.get('./api/bootstrap')).json()) as { settings: { modules: Record<string, boolean> } }).settings.modules;
  const before = await modules();
  try {
    expect((await call(request, 'PUT', '/settings', { modules: { notes: true, nvr: true } })).ok()).toBeTruthy();
    await page.goto('./');
    await openAdmin(page, info);
    await adminTab(page, /Sistem/);
    await adminSection(page, /^Module/);
    // Slow saves: the second tap happens while the first is still on its way.
    await page.route('**/api/settings', async (route) => {
      await new Promise((ok) => setTimeout(ok, 500));
      await route.continue();
    });
    const dlg = page.getByRole('dialog');
    await dlg.getByRole('switch', { name: 'Notițe' }).click();
    await dlg.getByRole('switch', { name: 'Camere (NVR)' }).click();
    await expect.poll(async () => { const m = await modules(); return [m.notes, m.nvr]; }).toEqual([false, false]);
  } finally {
    await page.unrouteAll({ behavior: 'wait' });
    await call(request, 'PUT', '/settings', { modules: before });
  }
});
