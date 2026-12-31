// A floor plan's devices by room: its button on the wall, a swipe only on the whole screen, a setting, two columns on phones.
import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { call, ensureKioskPin, isKiosk, smallTargets } from './helpers';

async function token(request: APIRequestContext, info: TestInfo): Promise<string | undefined> {
  if (!isKiosk(info)) return undefined;
  const r = await call(request, 'POST', '/admin/login', { pin: ensureKioskPin() });
  return ((await r.json()) as { token: string }).token;
}

async function swipeVertical(page: Page, selector: string, dy: number): Promise<void> {
  await page.locator(selector).first().evaluate((target, dy) => {
    const box = target.getBoundingClientRect();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const touch = (at: number) => new Touch({ identifier: 1, target, clientX: x, clientY: at });
    const fire = (type: string, at: number, down: boolean) =>
      target.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: down ? [touch(at)] : [], changedTouches: [touch(at)] }));
    fire('touchstart', y, true);
    fire('touchmove', y + dy / 2, true);
    fire('touchmove', y + dy, true);
    fire('touchend', y + dy, false);
  }, dy);
}

test('devices by room: button on the plan, swipe on the whole screen only, can be switched off', async ({ page, request }, info) => {
  const tk = await token(request, info);
  // Its own plan, imported from the fake HA; earlier specs may have left none.
  const headers = tk ? { 'x-admin-token': tk } : undefined;
  const sources = (await (await request.get('./api/admin/plans/sources', { headers })).json()) as { dashboards: Array<{ url_path: string | null; title: string }> };
  const hubDashboard = sources.dashboards.find((d) => d.title === 'GoogleHub')!;
  const before = ((await (await request.get('./api/dashboard')).json()) as { plans: Array<{ id: number }> }).plans;
  for (const p of before) await call(request, 'DELETE', `/admin/plans/${p.id}`, undefined, tk);
  const imported = await call(request, 'POST', '/admin/plans/import', { dashboard: hubDashboard.url_path, card: 0, name: 'Parter' }, tk);
  expect(imported.status(), await imported.text()).toBe(201);
  const planId = ((await imported.json()) as { id: number }).id;
  // A layout of its own: whatever earlier specs moved, renamed or hid, the plan is on the first page.
  const saved = ((await (await request.get('./api/bootstrap')).json()) as { settings: Record<string, unknown> }).settings;
  const set = await call(request, 'PUT', '/settings', {
    pages_order: [], page_info: [],
    layout: { global: { nav: [12, 0, 36, 2], tools: [0, 26, 12, 4] }, pages: { home: { [`plan:${planId}`]: [12, 2, 36, 28] } } },
  }, tk);
  expect(set.status(), await set.text()).toBe(200);
  await page.goto('./');
  await page.locator('nav.pages .tabbtn').first().click();
  const plan = page.locator('figure.cell').first();
  await page.waitForTimeout(3000);
  const boot = (await (await request.get('./api/bootstrap')).json()) as { settings: Record<string, unknown> };
  const dashNow = (await (await request.get('./api/dashboard')).json()) as { plans: Array<{ id: number; items: unknown[] }> };
  console.log('DIAG', planId, JSON.stringify(dashNow.plans.map((p) => [p.id, p.items.length])), JSON.stringify([boot.settings.layout, boot.settings.pages_order]));
  console.log('DIAG', JSON.stringify(await page.evaluate(() => ({
    blocks: [...document.querySelectorAll('[data-block]')].map((e) => [e.getAttribute('data-block'), e.querySelector('.body')?.innerHTML.slice(0, 160)]),
    tabs: [...document.querySelectorAll('nav.pages .tabbtn')].map((e) => e.getAttribute('aria-label') ?? e.textContent),
    text: document.body.innerText.slice(0, 300), size: [innerWidth, innerHeight] }))));
  await expect(plan).toBeVisible();
  const open = plan.getByRole('button', { name: /^Întrerupătoare pe camere/ });
  await expect(open).toBeVisible();

  // On the wall a swipe over the plan leaves it as it is.
  await swipeVertical(page, 'figure.cell .stage', 160);
  await expect(page.locator('.rooms-view')).toHaveCount(0);

  // The button does switch, both ways.
  await open.click();
  await expect(page.locator('.rooms-view')).toBeVisible();
  await page.waitForTimeout(400);
  await page.locator('.rooms-view').getByRole('button', { name: /^Înapoi la planul grafic/ }).click();
  await expect(page.locator('.rooms-view')).toHaveCount(0);

  // On the whole screen a swipe switches.
  await plan.getByRole('button', { name: /pe tot ecranul$/ }).click();
  const full = page.locator('.planfull');
  await expect(full.locator('figure.cell')).toBeVisible();
  await swipeVertical(page, '.planfull figure.cell .stage', -160);
  await expect(full.locator('.rooms-view')).toBeVisible();
  await page.waitForTimeout(400);
  await swipeVertical(page, '.planfull .rooms-header', 160);
  await expect(full.locator('.rooms-view')).toHaveCount(0);

  // Phone: tiles sit side by side.
  await page.waitForTimeout(400);
  await page.setViewportSize({ width: 390, height: 844 });
  await swipeVertical(page, '.planfull figure.cell .stage', -160);
  const pair = full.locator('.room-card.span2:not(.broad) .tile-slot');
  if (await pair.count()) {
    const [a, b] = [(await pair.nth(0).boundingBox())!, (await pair.nth(1).boundingBox())!];
    expect(Math.abs(a.y - b.y)).toBeLessThan(2);
  }
  expect(await smallTargets(page)).toEqual([]);
  await page.keyboard.press('Escape');

  // Switched off in the settings: no button, no swipe.
  try {
    expect((await call(request, 'PUT', '/settings', { plan_rooms_enabled: false }, tk)).status()).toBe(200);
    await page.setViewportSize({ width: 1920, height: 1200 });
    await page.reload();
    await page.locator('nav.pages .tabbtn').first().click();
    await expect(plan).toBeVisible();
    await expect(open).toHaveCount(0);
    await plan.getByRole('button', { name: /pe tot ecranul$/ }).click();
    await swipeVertical(page, '.planfull figure.cell .stage', -160);
    await expect(full.locator('.rooms-view')).toHaveCount(0);
  } finally {
    await call(request, 'PUT', '/settings', { plan_rooms_enabled: true }, tk);
    await call(request, 'DELETE', `/admin/plans/${planId}`, undefined, tk);
    await call(request, 'PUT', '/settings', { pages_order: saved.pages_order, page_info: saved.page_info, layout: saved.layout }, tk);
    if (tk) await call(request, 'POST', '/admin/logout', {}, tk);
  }
});
