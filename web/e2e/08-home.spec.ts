// Admin → Home (same look as General), energy / car on the wall, entity choices with a search field, and the
// device sheets (vacuum rooms, purifier presets, timed valve). House mode and "who is home" do not exist.
// COMPLIANCE: invented names only.
import { expect, test, type APIRequestContext, type TestInfo } from '@playwright/test';
import { fakeHa } from './fake';
import { adminTab, call, closeSheet, ensureKioskPin, isKiosk, openAdmin, shot, typePin } from './helpers';

async function token(request: APIRequestContext, info: TestInfo): Promise<string | undefined> {
  if (!isKiosk(info)) return undefined;
  const r = await call(request, 'POST', '/admin/login', { pin: ensureKioskPin() });
  return ((await r.json()) as { token: string }).token;
}

const RESET = {
  energy: { solar: null, load: null, grid: null, battery_soc: null, battery_power: null, forecast_today: null, forecast_tomorrow: null },
  car: { range: null, level: null, locked: null, mileage: null },
};

test('Admin → Home looks like General; energy and car on the wall; removed features are gone', async ({ page, request }, info) => {
  const tk = await token(request, info);
  let r = await call(request, 'PUT', '/settings', {
    energy: { ...RESET.energy, solar: 'sensor.pv_power', load: 'sensor.load_power', grid: 'sensor.grid_power', battery_soc: 'sensor.battery_soc' },
    car: { ...RESET.car, level: 'sensor.car_battery', range: 'sensor.car_range', locked: 'binary_sensor.car_lock' },
  }, tk);
  expect(r.ok(), await r.text()).toBeTruthy();
  await fakeHa.setState(request, 'sensor.pv_power', '2400', { friendly_name: 'Solar', unit_of_measurement: 'W', device_class: 'power' });

  try {
    await page.goto('./');
    await openAdmin(page, info);
    await adminTab(page, /^Casă$/);
    const dlg = page.getByRole('dialog');
    await expect(dlg.locator('details.sec.ha').first()).toHaveAttribute('open', ''); // the first Home Assistant section open
    // Energy / car sensors are chosen from their widget's pencil (test below), not here.
    for (const gone of ['Energie', 'Mașina']) await expect(dlg.locator('details.sec summary', { hasText: gone })).toHaveCount(0);
    // Same look as General: collapsible sections with a bold summary row; no house mode, no who is home.
    await expect(dlg.getByRole('radio', { name: 'Plecați' })).toHaveCount(0);
    for (const gone of ['Cine e acasă', 'Electrocasnice', 'Baterii descărcate']) await expect(dlg.locator('details.sec summary', { hasText: gone })).toHaveCount(0);
    expect(await dlg.locator('details.sec summary').first().evaluate((e) => getComputedStyle(e).fontStyle)).toBe('normal');
    expect((await call(request, 'PUT', '/settings', { house_mode: 'away' }, tk)).status()).toBe(400);
    await shot(page, info, '50-admin-casa');
    await dlg.getByRole('button', { name: /Închide|Close/ }).first().click();

    await page.locator('nav.pages .tabbtn').filter({ hasText: 'Casă' }).click();
    const energy = page.getByRole('region', { name: 'Energie' });
    await expect(energy).toContainText('2,4 kW');
    await expect(energy).toContainText('Trimis în rețea');
    await expect(energy).toContainText('mașina de spălat'); // 1.5 kW spare -> advice
    await expect(page.getByRole('region', { name: 'Mașina' })).toContainText('Încuiată');
    await expect(page.getByRole('region', { name: 'Baterii descărcate' })).toHaveCount(0);
    await shot(page, info, '51-home-extras');
    // A long press on a value = its history, never full screen; a tap does the same.
    const solar = energy.getByRole('button', { name: /Panouri|Solar/ });
    const b = (await solar.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(800);
    await page.mouse.up();
    const hist = page.getByRole('dialog', { name: /^Istoric:/ });
    await expect(hist).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ieși din ecran complet' })).toHaveCount(0);
    await hist.getByRole('button', { name: /Închide|Close/ }).click();
    await page.getByRole('region', { name: 'Mașina' }).getByRole('button', { name: /Încuiată/ }).click();
    await expect(hist).toBeVisible();
    await hist.getByRole('button', { name: /Închide|Close/ }).click();
  } finally {
    await call(request, 'PUT', '/settings', RESET, tk);
  }
});

test('device sheets: vacuum rooms, purifier preset, valve opened for a few minutes', async ({ page, request }, info) => {
  const tk = await token(request, info);
  const g = (await (await call(request, 'POST', '/admin/groups', { name: 'Grădină', style: 'tiles' }, tk)).json()) as { id: number };
  for (const entity_id of ['vacuum.robot', 'fan.purifier', 'valve.zone_1']) {
    const r = await call(request, 'POST', '/admin/bindings', { entity_id, group: g.id }, tk);
    expect(r.status(), await r.text()).toBe(201);
  }
  let r = await call(request, 'PUT', '/settings', { page_info: [{ id: 'p6', name: 'Grădină', icon: 'flower' }] }, tk);
  expect(r.ok(), await r.text()).toBeTruthy();
  r = await call(request, 'PUT', '/settings', { layout: { global: {}, pages: {}, off: { home: [`group:${g.id}`] }, add: { p6: [`group:${g.id}`] } } }, tk);
  expect(r.ok(), await r.text()).toBeTruthy();
  await fakeHa.reset(request);
  await fakeHa.setState(request, 'vacuum.robot', 'docked');

  try {
    await page.goto('./');
    if (isKiosk(info)) {
      // An API-side test token does not authenticate the browser. Opening a valve must require
      // the actual parent PIN session on the wall, while the direct unauthenticated route is denied.
      const denied = await call(request, 'POST', '/valve', { entity_id: 'valve.zone_1', minutes: 15 });
      expect(denied.status()).toBe(401);
    }
    await page.locator('nav.pages .tabbtn').filter({ hasText: 'Grădină' }).click();

    await page.locator('.rich.vac .main').click();
    const vac = page.getByRole('dialog');
    await vac.getByRole('button', { name: 'Bucătărie' }).click();
    await vac.getByRole('button', { name: 'Curăță camerele (1)' }).click();
    await expect.poll(async () => (await fakeHa.calls(request)).find((c) => c.service === 'vacuum_clean_segment')?.data.segments).toEqual([1]);
    await expect(vac).toContainText('Consumabile');
    await shot(page, info, '53-vacuum-rooms');
    await vac.getByRole('button', { name: 'Închide' }).click();

    await page.getByRole('button', { name: /^Purificator .*deschide comenzile$/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Silent' }).click();
    await expect.poll(async () => (await fakeHa.calls(request)).find((c) => c.service === 'set_preset_mode')?.data.preset_mode).toBe('Silent');
    await page.getByRole('dialog').getByRole('button', { name: 'Închide' }).click();

    await page.getByRole('button', { name: /^Zona 1 gazon .*deschide comenzile$/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: '15 min' }).click();
    if (isKiosk(info)) {
      // the wall asks for the parent PIN, then opens; the session does not stay behind
      const pin = page.getByRole('dialog', { name: 'PIN de părinte' });
      for (const d of ensureKioskPin()) await pin.getByRole('button', { name: d, exact: true }).click();
      await pin.getByRole('button', { name: 'OK', exact: true }).click();
      await expect(pin).toHaveCount(0);
    }
    await expect.poll(async () => (await fakeHa.calls(request)).some((c) => c.domain === 'valve' && c.service === 'open_valve')).toBeTruthy();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Oprește apa' })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Oprește apa' }).click();
    await expect.poll(async () => (await fakeHa.calls(request)).some((c) => c.domain === 'valve' && c.service === 'close_valve')).toBeTruthy();
    // Never "Închis" unless HA says so.
    await fakeHa.setState(request, 'valve.zone_1', 'closing');
    await expect(page.getByRole('dialog')).toContainText('Se închide');
    await fakeHa.setState(request, 'valve.zone_1', 'unavailable');
    await expect(page.getByRole('dialog')).toContainText('Indisponibil');
    await expect(page.getByRole('dialog').getByRole('button', { name: '15 min' })).toBeDisabled();
    await page.getByRole('dialog').getByRole('button', { name: 'Închide', exact: true }).click();
  } finally {
    // The fake HA is shared by both projects and reset() only clears calls.
    await fakeHa.setState(request, 'valve.zone_1', 'closed');
    await call(request, 'DELETE', `/admin/groups/${g.id}`, undefined, tk);
    await call(request, 'PUT', '/settings', { page_info: [], layout: null }, tk);
  }
});

test('every widget can be added to any page: empty energy widget on Notes, configured from its own pencil, then hidden', async ({ page, request }, info) => {
  const tk = await token(request, info);
  expect((await call(request, 'PUT', '/settings', RESET, tk)).ok()).toBeTruthy();
  try {
    await page.goto('./');
    await page.locator('nav.pages button').filter({ hasText: 'Notițe' }).click();
    const pencil = page.locator('.tools button.pen');
    await pencil.click();
    if (isKiosk(info)) await typePin(page, ensureKioskPin());
    await page.getByRole('button', { name: /Aranjează widgeturile/ }).first().click();
    await page.getByRole('button', { name: 'Widgeturi', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Widgeturi', exact: true });
    // Listed even without content: energy, car (no sensors yet), countdowns, "anyone" chores (other pages: chosen in the list).
    const fromPage = async (name: string): Promise<void> => {
      await sheet.getByRole('button', { name: /^Din altă pagină:/ }).click();
      await sheet.getByRole('option', { name }).click();
    };
    await fromPage('Agendă');
    await expect(sheet.getByRole('switch', { name: 'Numărători' })).toHaveCount(1);
    await fromPage('Familie');
    await expect(sheet.getByRole('switch', { name: 'Oricine / Bonus' })).toHaveCount(1);
    await fromPage('Casă');
    for (const name of ['Energie', 'Mașina']) await expect(sheet.getByRole('switch', { name })).toHaveCount(1);
    await sheet.getByRole('switch', { name: 'Energie' }).click();
    await expect(sheet.getByRole('switch', { name: 'Energie' })).toHaveAttribute('aria-checked', 'true');
    await closeSheet(page);
    await page.getByRole('button', { name: /Aranjează widgeturile/ }).first().click(); // arranging off: contents react again
    const w = page.locator('[data-block="home.energy"]');
    await expect(w).toContainText('Niciun senzor ales');
    // The same pencil as every widget: title, its own settings (sensors, with search), hide.
    await w.getByRole('button', { name: /^Editează widget-ul:/ }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByRole('button', { name: /^Consum casă:/ }).click();
    // Search: diacritics and case do not matter.
    await dlg.getByRole('searchbox').fill('CONSUM CASA');
    await expect(dlg.getByRole('option', { name: /Solar/ })).toHaveCount(0);
    await shot(page, info, '50b-select-search');
    await dlg.getByRole('option', { name: /Consum casă/ }).click();
    await expect.poll(async () => (await (await request.get('./api/bootstrap')).json()).settings.energy.load).toBe('sensor.load_power');
    await expect(dlg.getByRole('button', { name: 'Consum casă: Consum casă' })).toBeVisible();
    await shot(page, info, '54-widget-sheet-energy');
    await dlg.getByRole('button', { name: 'Ascunde widget-ul de pe această pagină' }).click();
    await expect(w).toHaveCount(0);
    await pencil.click();
  } finally {
    await call(request, 'PUT', '/settings', { ...RESET, layout: null }, tk);
  }
});
