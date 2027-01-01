// The built-in layout on wide screens, down to 1024x600: a named scene bar shows its buttons whole, and the page
// tabs do not lie over the page under them.
import { expect, test } from '@playwright/test';
import { call, isKiosk, setSettings } from './helpers';

let group: number | null = null;

test.beforeAll(async ({ request }, info) => {
  if (isKiosk(info)) return;
  await setSettings(request, { layout: null });
  const made = await call(request, 'POST', '/admin/groups', { name: 'Scene' });
  expect(made.status(), await made.text()).toBe(201);
  group = ((await made.json()) as { id: number }).id;
  for (const entity_id of ['scene.leaving', 'scene.goodnight']) {
    const r = await call(request, 'POST', '/admin/bindings', { entity_id, group });
    expect(r.ok(), await r.text()).toBeTruthy();
  }
});

test.afterAll(async ({ request }) => {
  if (group !== null) await call(request, 'DELETE', `/admin/groups/${group}`);
});

for (const viewport of [{ width: 1920, height: 1200 }, { width: 1280, height: 720 }, { width: 1024, height: 600 }, { width: 390, height: 844 }]) {
  test(`home fits at ${viewport.width}x${viewport.height}`, async ({ page }, info) => {
    test.skip(isKiosk(info), 'the layout is the same on a paired screen');
    await page.setViewportSize(viewport);
    await page.goto('./');
    await page.locator('nav.pages').getByRole('button', { name: /^(Casă|Home)$/ }).click();
    const block = page.locator(`[data-block="group:${group}"]`);
    await expect(block.locator('.scene').first()).toBeVisible();
    await expect.poll(() => page.evaluate((id) => {
      const out: string[] = [];
      const body = document.querySelector(`[data-block="group:${id}"] .body`)!.getBoundingClientRect();
      for (const b of document.querySelectorAll(`[data-block="group:${id}"] .scene`)) {
        const r = b.getBoundingClientRect();
        if (r.height < 43.5) out.push(`scene button ${Math.round(r.height)} px high`);
        const bar = b.closest('section')!.getBoundingClientRect();
        if (r.bottom > Math.min(body.bottom, bar.bottom) + 1 || r.top < bar.top - 1) out.push('a scene button is cut');
      }
      const nav = document.querySelector('nav.pages')!.getBoundingClientRect();
      for (const blk of innerWidth < 768 ? [] : document.querySelectorAll('.blk')) {
        const name = blk.getAttribute('data-block')!;
        const r = blk.getBoundingClientRect();
        if (name !== 'nav' && r.left < nav.right && r.right > nav.left && r.top < nav.bottom - 1) out.push(`tabs lie over ${name}`);
      }
      return out;
    }, group)).toEqual([]);
  });
}
