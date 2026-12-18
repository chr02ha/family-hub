// Weather entity, device picker, controls, HA disconnect.
import { expect, test, type Page } from '@playwright/test';
import { fakeHa } from './fake';
import { adminSection, adminTab, call, closeSheet, ensureKioskPin, isKiosk, openAdmin, shot, typePin } from './helpers';

async function goHome(page: Page): Promise<void> {
  const nav = page.locator('nav.pages button').filter({ hasText: 'Casă' });
  // The tab appears once the dashboard has loaded; a single page has no navigation at all.
  if (await nav.waitFor({ timeout: 5000 }).then(() => true, () => false)) await nav.click();
}

async function pickWeather(page: Page, name: string): Promise<void> {
  await adminTab(page, /General/);
  await adminSection(page, 'Home Assistant');
  // A dropdown: open it, then choose the row.
  await page.getByRole('dialog').getByRole('button', { name: /^Entitate de vreme:/ }).click();
  await page.getByRole('dialog').getByRole('option', { name }).getByRole('button').click();
}

test('weather: hourly entity shows the sentence, daily-only entity hides it', async ({ page, request }, info) => {
  await fakeHa.reset(request);
  await page.goto('./');
  await openAdmin(page, info);
  await pickWeather(page, 'OpenWeatherMap');
  await closeSheet(page);
  const card = page.locator('.weather');
  await expect(card.locator('.temp')).toHaveText(/^-?\d+°$/);
  await expect(card.locator('.cond')).not.toBeEmpty();
  await expect(card.locator('.range')).toContainText('max');
  await expect(card.locator('.sentence')).toBeVisible();
  await shot(page, info, '04-weather-hourly');

  await openAdmin(page, info);
  await pickWeather(page, 'Forecast Home');
  await closeSheet(page);
  await expect(card.locator('.sentence')).toHaveCount(0);
  await expect(card.locator('.range')).toContainText('max');
  await shot(page, info, '04-weather-daily');
});

test('devices: the widget "+" (edit mode) filters by type and room, never lists hidden entities or locks; the item sheet removes', async ({ page, request }, info) => {
  // Items live in device widgets: a fresh DB has none until the first one is made (00-stack may have made it on ingress).
  const groups = ((await (await request.get('./api/dashboard')).json()) as { groups: unknown[] }).groups;
  if (groups.length === 0) {
    const tk = isKiosk(info) ? ((await (await call(request, 'POST', '/admin/login', { pin: ensureKioskPin() })).json()) as { token: string }).token : undefined;
    expect((await call(request, 'POST', '/admin/groups', {}, tk)).status()).toBe(201);
    if (tk) await call(request, 'POST', '/admin/logout', {}, tk);
  }
  await page.goto('./');
  await goHome(page);
  const pencil = page.locator('.tools button.pen');
  await pencil.click();
  if (isKiosk(info)) await typePin(page, ensureKioskPin());
  const group = page.locator('section.group').first();
  const addBtn = group.getByRole('button', { name: /^Adaugă în „/ });
  await addBtn.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Ascunsă')).toHaveCount(0);
  await expect(dialog.getByText('Ușa de la intrare')).toHaveCount(0);
  await expect(dialog.getByText('lock.front_door')).toHaveCount(0);

  const row = (name: string) => dialog.locator('li').filter({ hasText: name });
  // Adds only what is missing: earlier specs (00-stack) may already have bound a device.
  const ensureAdded = async (name: string) => {
    const b = row(name).getByRole('button');
    if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click();
    await expect(b).toHaveAttribute('aria-pressed', 'true');
  };
  await dialog.locator('.chips').first().getByRole('button', { name: 'Lumini' }).click();
  await dialog.locator('.chips').nth(1).getByRole('button', { name: 'Living' }).click();
  await expect(dialog.locator('li')).toHaveCount(1);
  await ensureAdded('Lumină living');
  await dialog.locator('.chips').nth(1).getByRole('button', { name: 'Toate' }).click();
  await ensureAdded('Lumină bucătărie');
  await dialog.locator('.chips').first().getByRole('button', { name: 'Toate' }).click();
  for (const name of ['Espressor', 'Termostat living', 'Plecăm de acasă', 'Noapte bună']) await ensureAdded(name);
  await shot(page, info, '05-picker');
  await dialog.getByRole('button', { name: 'Gata' }).click();
  await expect(dialog).toHaveCount(0);

  // Remove one scene through its pencil (two taps), then add it again.
  const items = async () => ((await (await request.get('./api/dashboard')).json()) as { bindings: unknown[] }).bindings.length;
  const before = await items();
  await group.getByRole('button', { name: 'Editează „Noapte bună”' }).click();
  await dialog.getByRole('button', { name: 'Scoate din widget' }).click();
  await dialog.getByRole('button', { name: 'Sigur? Apasă din nou' }).click();
  await expect.poll(items).toBe(before - 1);
  await addBtn.click();
  await ensureAdded('Noapte bună');
  await dialog.getByRole('button', { name: 'Gata' }).click();
  await expect.poll(items).toBe(before);
  await shot(page, info, '05-bindings');
  await pencil.click();
});

test('controls: toggle, dimmer, one debounced climate call, scene, failure restores state', async ({ page, request }, info) => {
  await fakeHa.reset(request);
  await page.goto('./');
  await goHome(page);
  // One fake HA serves both projects: start from a known state instead of relying on test order.
  await fakeHa.setState(request, 'light.living', 'off', { friendly_name: 'Lumină living', supported_color_modes: ['brightness'], brightness: null });
  const living = page.locator('.tile').filter({ hasText: 'Lumină living' });
  await expect(living).not.toHaveClass(/\bon\b/);

  await living.locator('.main').click();
  await expect(living).toHaveClass(/\bon\b/); // optimistic, then confirmed over SSE
  await expect.poll(async () => (await fakeHa.calls(request)).filter((c) => c.service === 'toggle').length).toBe(1);

  await living.getByRole('button', { name: 'Luminozitate' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '50%' }).click();
  await expect.poll(async () => (await fakeHa.calls(request)).some((c) => c.service === 'turn_on' && c.data.brightness_pct === 50)).toBe(true);
  await closeSheet(page);

  const before = (await fakeHa.calls(request)).filter((c) => c.service === 'set_temperature').length;
  const more = page.getByRole('button', { name: 'Mai mult' });
  await more.click();
  await more.click();
  await more.click();
  await expect.poll(async () => (await fakeHa.calls(request)).filter((c) => c.service === 'set_temperature').length, { timeout: 5000 }).toBe(before + 1);

  const scene = page.getByRole('region', { name: 'Scene' }).getByRole('button').filter({ hasText: 'Noapte bună' });
  await scene.click();
  // The name stays on the button (with a check) and the activation is announced to screen readers.
  await expect(scene).toHaveClass(/done/);
  await expect(scene).toHaveText('Noapte bună');
  await expect(page.getByRole('region', { name: 'Scene' }).getByRole('status')).toHaveText('Scena „Noapte bună” a fost activată');
  await shot(page, info, '06-controls');

  const coffee = page.locator('.tile').filter({ hasText: 'Espressor' });
  const wasOn = /\bon\b/.test((await coffee.getAttribute('class')) ?? '');
  await fakeHa.failNext(request, 'switch.toggle');
  await coffee.locator('.main').click();
  await expect(page.getByRole('status').filter({ hasText: 'Comanda nu a putut fi trimisă' })).toBeVisible(); // not the scene announcement
  await expect(coffee).toHaveClass(wasOn ? /\bon\b/ : /^(?!.*\bon\b)/);
  await shot(page, info, '06-toast');
});

test('resilience: HA drops and comes back, tiles refresh without reload', async ({ page, request }) => {
  await page.goto('./');
  await goHome(page);
  const kitchen = page.locator('.tile').filter({ hasText: 'Lumină bucătărie' });
  await expect(kitchen).toBeVisible();
  await fakeHa.disconnect(request);
  await fakeHa.setState(request, 'light.kitchen', 'off');
  await expect(kitchen).not.toHaveClass(/\bon\b/, { timeout: 15_000 });
  await fakeHa.setState(request, 'light.kitchen', 'on', { brightness: 128, supported_color_modes: ['brightness'], friendly_name: 'Lumină bucătărie' });
  await expect(kitchen).toHaveClass(/\bon\b/, { timeout: 15_000 });
});

test('offline note: shown next to the lock when HA stays down, gone when it is back', async ({ page, request }) => {
  test.setTimeout(60_000);
  await page.goto('./');
  const note = page.locator('.tools').getByRole('status');
  await expect(note).toHaveCount(0);
  await fakeHa.disconnect(request, 9000);
  await expect(note).toHaveText('Fără Home Assistant', { timeout: 15_000 }); // after the 5 s grace
  await expect(note).toHaveCount(0, { timeout: 30_000 });
});

test('offline note: a lost link to Family Hub itself is shown too, and clears on reconnect', async ({ page, context }, info) => {
  test.setTimeout(60_000);
  await page.goto('./');
  await context.setOffline(true);
  const note = page.locator('.tools').getByRole('status');
  await expect(note).toHaveText('Fără conexiune', { timeout: 15_000 });
  await shot(page, info, '07-offline');
  await context.setOffline(false);
  await expect(note).toHaveCount(0, { timeout: 30_000 });
});
