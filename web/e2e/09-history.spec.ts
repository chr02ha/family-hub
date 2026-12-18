// Long press = HA's "more info": the history of a value or an on / off thing, on device widgets,
// charts and floor plans. A long press never also toggles; a tap on a sensor (nothing to switch) opens the same sheet.
import { expect, test, type APIRequestContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { fakeHa } from './fake';
import { call, ensureKioskPin, isKiosk, shot } from './helpers';

async function token(request: APIRequestContext, info: TestInfo): Promise<string | undefined> {
  if (!isKiosk(info)) return undefined;
  const r = await call(request, 'POST', '/admin/login', { pin: ensureKioskPin() });
  return ((await r.json()) as { token: string }).token;
}

async function hold(page: Page, el: Locator): Promise<void> {
  const b = (await el.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + Math.min(b.height / 2, 30));
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
}

test('history: long press on a light, a tap on a window sensor, a chart with periods, a plan value', async ({ page, request }, info) => {
  const tk = await token(request, info);
  const g = (await (await call(request, 'POST', '/admin/groups', { name: 'Istoric', style: 'tiles' }, tk)).json()) as { id: number };
  let planId: number | null = null;
  try {
    for (const b of [{ entity_id: 'light.living' }, { entity_id: 'binary_sensor.kids_window' }, { entity_id: 'sensor.outdoor_temperature', display: 'chart' }]) {
      const r = await call(request, 'POST', '/admin/bindings', { ...b, group: g.id }, tk);
      expect(r.status(), await r.text()).toBe(201);
    }
    await fakeHa.reset(request);
    await fakeHa.setState(request, 'light.living', 'off', { friendly_name: 'Lumină living', supported_color_modes: ['brightness'], brightness: null });
    await page.goto('./');
    await page.locator('nav.pages button').filter({ hasText: 'Casă' }).click();
    const w = page.locator(`[data-block="group:${g.id}"]`);
    await expect(w).toBeVisible();
    const dlg = page.getByRole('dialog', { name: /^Istoric:/ });

    // Long press on a light: the history, and the light is NOT toggled.
    await hold(page, w.locator('.tile').filter({ hasText: 'Lumină living' }).locator('button.main'));
    await expect(dlg).toBeVisible();
    await expect(dlg.locator('.changes li').first()).toBeVisible();
    expect((await fakeHa.calls(request)).filter((c) => c.domain === 'light')).toEqual([]);
    await dlg.getByRole('button', { name: /Închide|Close/ }).click();

    // A plain tap on a window sensor (nothing to switch): the same sheet, with HA's words; another period.
    await w.locator('.tile').filter({ hasText: 'Geam camera copiilor' }).locator('button.main').click();
    await expect(dlg).toBeVisible();
    await expect(dlg.locator('.changes li').first()).toContainText(/Închis|Closed/);
    await dlg.getByRole('radio', { name: '7 zile' }).click();
    await expect(dlg.getByRole('radio', { name: '7 zile' })).toHaveAttribute('aria-checked', 'true');
    await expect(dlg.getByRole('radio', { name: '30 zile' })).toHaveCount(0); // word states: up to 7 days
    await shot(page, info, '60-history-states');
    await dlg.getByRole('button', { name: /Închide|Close/ }).click();

    // A chart: its period label sits bottom right; long press opens the history with a chart and 4 periods.
    const chart = w.locator('article.tile').filter({ hasText: 'Temperatură afară' });
    const per = chart.locator('.per');
    const [cb, pb] = [(await chart.boundingBox())!, (await per.boundingBox())!];
    expect(pb.y + pb.height).toBeGreaterThan(cb.y + cb.height - 40);
    expect(pb.x + pb.width).toBeGreaterThan(cb.x + cb.width - 40);
    await hold(page, chart.locator('.value'));
    await expect(dlg.locator('svg')).toBeVisible();
    await expect(page.locator('.fsexit')).toHaveCount(0); // the page-wide hold (full screen) leaves entity holds alone
    await expect(dlg.getByRole('radio')).toHaveCount(4);
    await shot(page, info, '61-history-chart');
    await dlg.getByRole('button', { name: /Închide|Close/ }).click();

    // A value on a floor plan (no tap action in HA): a tap shows its history too.
    let dash = (await (await request.get('./api/dashboard')).json()) as { plans: Array<{ id: number }> };
    if (!dash.plans.length) {
      const hub = ((await (await request.get('./api/admin/plans/sources', { headers: tk ? { 'x-admin-token': tk } : {} })).json()) as { dashboards: Array<{ url_path: string }> }).dashboards[0]!;
      const r = await call(request, 'POST', '/admin/plans/import', { dashboard: hub.url_path, card: 0, name: 'Parter' }, tk);
      planId = ((await r.json()) as { id: number }).id;
      await page.reload();
      await page.locator('nav.pages button').filter({ hasText: 'Casă' }).click();
    }
    const item = page.locator('.stage button.item.label').filter({ hasText: /kWh/ }).first();
    await item.click();
    await expect(dlg).toBeVisible();
    await expect(dlg.locator('svg')).toBeVisible();
    await dlg.getByRole('button', { name: /Închide|Close/ }).click();
  } finally {
    await call(request, 'DELETE', `/admin/groups/${g.id}`, undefined, tk);
    if (planId) await call(request, 'DELETE', `/admin/plans/${planId}`, undefined, tk);
  }
});

// A robot vacuum on a floor plan; a long press (or a tap) opens its sheet: state, commands, map.
test('plans: a robot vacuum icon, long press = its sheet with the commands and the map', async ({ page, request }, info) => {
  const tk = await token(request, info);
  let planId: number | null = null;
  let itemId: number | null = null;
  try {
    let dash = (await (await request.get('./api/dashboard')).json()) as { plans: Array<{ id: number }> };
    if (!dash.plans.length) {
      const hub = ((await (await request.get('./api/admin/plans/sources', { headers: tk ? { 'x-admin-token': tk } : {} })).json()) as { dashboards: Array<{ url_path: string }> }).dashboards[0]!;
      planId = ((await (await call(request, 'POST', '/admin/plans/import', { dashboard: hub.url_path, card: 0, name: 'Parter' }, tk)).json()) as { id: number }).id;
      dash = (await (await request.get('./api/dashboard')).json()) as { plans: Array<{ id: number }> };
    }
    const r = await call(request, 'POST', `/admin/plans/${dash.plans[0]!.id}/items`, { entity_id: 'vacuum.robot', kind: 'icon', x: 60, y: 60 }, tk);
    expect(r.status(), await r.text()).toBe(201);
    itemId = ((await r.json()) as { id: number }).id;
    await fakeHa.reset(request);
    await fakeHa.setState(request, 'vacuum.robot', 'docked');
    await page.goto('./');
    await page.locator('nav.pages button').filter({ hasText: 'Casă' }).click();
    const icon = page.locator('.stage button.item').filter({ has: page.locator('svg') }).and(page.locator('[aria-label^="Robot aspirator"]')).first();
    await hold(page, icon);
    const dlg = page.getByRole('dialog');
    await expect(dlg.getByRole('img', { name: 'Hartă' })).toBeVisible();
    await expect.poll(() => dlg.getByRole('img', { name: 'Hartă' }).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    await dlg.getByRole('button', { name: 'Pornește' }).click();
    await expect.poll(async () => (await fakeHa.calls(request)).some((c) => c.domain === 'vacuum' && c.service === 'start')).toBeTruthy();
    await shot(page, info, '62-plan-vacuum');
    await dlg.getByRole('button', { name: 'Închide' }).click();
    await expect(dlg).toHaveCount(0);
    // cleaning: the icon pulses on the plan; a plain tap opens the same sheet
    await fakeHa.setState(request, 'vacuum.robot', 'cleaning');
    await expect(icon).toHaveClass(/pulse/);
    await icon.click();
    await expect(page.getByRole('dialog').getByRole('img', { name: 'Hartă' })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Închide' }).click();
  } finally {
    if (itemId && !planId) {
      const d = (await (await request.get('./api/dashboard')).json()) as { plans: Array<{ id: number }> };
      await call(request, 'DELETE', `/admin/plans/${d.plans[0]!.id}/items/${itemId}`, undefined, tk);
    }
    if (planId) await call(request, 'DELETE', `/admin/plans/${planId}`, undefined, tk);
    if (tk) await call(request, 'POST', '/admin/logout', {}, tk);
  }
});
