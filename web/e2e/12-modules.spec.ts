// Automatic ticks under Admin → Family; every module on / off (Admin → General → Modules); virtual
// buttons (a sensor / device state, + another one and a time window → a wall action, like the physical buttons).
import { expect, test, type APIRequestContext, type TestInfo } from '@playwright/test';
import { fakeHa } from './fake';
import { adminSection, adminTab, call, closeSheet, ensureKioskPin, isKiosk, openAdmin, shot } from './helpers';

async function put(request: APIRequestContext, info: TestInfo, body: Record<string, unknown>): Promise<void> {
  let tk: string | undefined;
  if (isKiosk(info)) tk = ((await (await call(request, 'POST', '/admin/login', { pin: ensureKioskPin() })).json()) as { token: string }).token;
  const r = await call(request, 'PUT', '/settings', body, tk);
  expect(r.ok(), await r.text()).toBeTruthy();
  if (tk) await call(request, 'POST', '/admin/logout', {}, tk);
}
const ALL_ON = { family: true, agenda: true, notes: true, home: true, nvr: true };
const tabs = (page: import('@playwright/test').Page) => page.locator('nav.pages');

test('modules: off = no page tab, no Admin tab, no widgets elsewhere, no camera button; the last page module cannot go', async ({ page, request }, info) => {
  test.skip(isKiosk(info), 'Admin on Ingress (the wall shows the same through the settings)');
  await put(request, info, { modules: ALL_ON, nvr_cameras: ['camera.gate'], layout: { global: {}, pages: {}, add: { agenda: ['notes.shopping'] } } });
  try {
    await page.goto('./');
    await expect(tabs(page).getByRole('button', { name: /Notițe/ })).toBeVisible();
    await openAdmin(page, info);
    await adminTab(page, /Sistem/);
    await adminSection(page, /^Module/);
    const dlg = page.getByRole('dialog');
    await shot(page, info, '60-modules');
    await dlg.getByRole('switch', { name: 'Familie (sarcini, puncte)' }).click();
    await expect(dlg.getByRole('tab', { name: 'Familie' })).toHaveCount(0);
    await dlg.getByRole('switch', { name: 'Notițe' }).click();
    await dlg.getByRole('switch', { name: 'Camere (NVR)' }).click();
    await expect(dlg.getByRole('switch', { name: 'Camere (NVR)' })).toHaveAttribute('aria-checked', 'false');
    await closeSheet(page);
    await expect(tabs(page).getByRole('button', { name: /Notițe/ })).toHaveCount(0);
    await expect(tabs(page).getByRole('button', { name: /Familie/ })).toHaveCount(0);
    await expect(page.locator('.tools').getByRole('button', { name: 'Camere' })).toHaveCount(0);
    // a Notes block added on Agenda is gone too (Agenda is shown: the only page with content left on a fresh run, else chosen)
    const ag = tabs(page).getByRole('button', { name: /Agendă/ });
    if (await ag.count()) await ag.click();
    await expect(page.locator('h1').filter({ hasText: 'Agendă' })).toHaveCount(1);
    await expect(page.locator('[data-block="notes.shopping"]')).toHaveCount(0);
    // Agenda + Home left: turning Home off leaves Agenda, which cannot be turned off
    await openAdmin(page, info);
    await adminTab(page, /Sistem/);
    await adminSection(page, /^Module/);
    await dlg.getByRole('switch', { name: 'Casă (dispozitive, planuri)' }).click();
    await expect(dlg.getByRole('switch', { name: 'Agendă' })).toBeDisabled();
    await expect(dlg.getByText('Cel puțin o pagină rămâne pornită.')).toBeVisible();
    await closeSheet(page);
    await expect(tabs(page).getByRole('button', { name: /Casă/ })).toHaveCount(0);
  } finally {
    await put(request, info, { modules: ALL_ON, nvr_cameras: [], layout: null });
  }
});

test('automatic ticks live under Admin → Family; virtual buttons are added in Admin → Home', async ({ page, request }, info) => {
  test.skip(isKiosk(info), 'Admin on Ingress');
  await put(request, info, { nvr_cameras: ['camera.gate'], triggers: [] });
  try {
    await page.goto('./');
    await openAdmin(page, info);
    const dlg = page.getByRole('dialog');
    await adminTab(page, /Familie/);
    await expect(dlg.getByRole('heading', { name: 'Bifări automate' })).toBeVisible();
    await adminTab(page, /Casă/);
    await expect(dlg.getByText('Bifări automate')).toHaveCount(0);
    await adminSection(page, /Butoane virtuale/);
    const sec = dlg.locator('details.sec[open]').filter({ has: page.locator('summary', { hasText: 'Butoane virtuale' }) });
    const choose = async (label: RegExp, option: RegExp, search?: string): Promise<void> => {
      await sec.getByRole('button', { name: label }).click();
      if (search) await dlg.getByRole('searchbox').fill(search);
      await dlg.getByRole('option', { name: option }).first().click();
    };
    await choose(/^Când:/, /^Persoană/, 'persoana');
    await choose(/^Valoare:/, /pornit \/ detectat/);
    await choose(/^Și dacă:/, /Lumini grădină/, 'lumini');
    await choose(/^A doua valoare:/, /oprit \/ liber/);
    await choose(/^Interval orar:/, /^22:00$/);
    await expect(sec.getByRole('button', { name: /^Până la: 23:00/ })).toBeVisible();
    await choose(/^Face:/, /Deschide camerele/);
    await choose(/^Cameră:/, /Poarta/);
    await shot(page, info, '61-virtual-button-form');
    await sec.getByRole('button', { name: 'Adaugă' }).click();
    await expect(sec.getByText('Persoană este pornit / detectat', { exact: false })).toBeVisible();
    await expect(sec.getByText(/și Lumini grădină este oprit \/ liber · 22:00–23:00 · Deschide camerele \(NVR\): Poarta/)).toBeVisible();
    const s = (await (await request.get('./api/bootstrap')).json()).settings;
    expect(s.triggers).toEqual([{ when: { entity_id: 'binary_sensor.gate_person', op: 'is', value: 'on' }, and: { entity_id: 'switch.garden_lights', op: 'is', value: 'off' }, from: '22:00', to: '23:00', action: 'nvr', chore_id: null, member_id: null, camera_id: 'camera.gate' }]);
  } finally {
    await put(request, info, { triggers: [], nvr_cameras: [] });
  }
});

test('a virtual button on the wall: motion at the gate opens the gate camera alone', async ({ page, request }, info) => {
  test.skip(!isKiosk(info), 'wall only');
  const attrs = { friendly_name: 'Poarta Persoană', device_class: 'occupancy' };
  await fakeHa.setState(request, 'binary_sensor.gate_person', 'off', attrs);
  await put(request, info, {
    nvr_cameras: ['camera.garden', 'camera.gate'],
    triggers: [{ when: { entity_id: 'binary_sensor.gate_person', op: 'is', value: 'on' }, and: null, from: null, to: null, action: 'nvr', chore_id: null, member_id: null, camera_id: 'camera.gate' }],
  });
  try {
    await page.goto('./');
    await expect(page.locator('.tools').getByRole('button', { name: 'Camere' })).toBeVisible();
    // The wall's live link may still be opening: off → on again until it reacts (it fires on the change to "on").
    await expect(async () => {
      await fakeHa.setState(request, 'binary_sensor.gate_person', 'off', attrs);
      await fakeHa.setState(request, 'binary_sensor.gate_person', 'on', attrs);
      await expect(page.locator('.nvr .cam')).toHaveCount(1, { timeout: 1500 });
    }).toPass({ timeout: 10_000 });
    await expect(page.locator('.nvr .cam').first()).toContainText('Poarta');
    await shot(page, info, '62-virtual-button-wall');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.locator('.nvr')).toHaveCount(0);
  } finally {
    await fakeHa.setState(request, 'binary_sensor.gate_person', 'off', attrs);
    await put(request, info, { triggers: [], nvr_cameras: [] });
  }
});
