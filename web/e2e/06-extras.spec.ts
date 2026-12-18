// Weather sheet, clock sheet + kitchen timer, thought of the day ("another" / favourites),
// alerts history, automatic night palette, good-morning screen.
import { expect, test, type APIRequestContext, type TestInfo } from '@playwright/test';
import { fakeHa } from './fake';
import { call, ensureKioskPin, isKiosk, shot } from './helpers';

async function token(request: APIRequestContext, info: TestInfo): Promise<string | undefined> {
  if (!isKiosk(info)) return undefined;
  const r = await call(request, 'POST', '/admin/login', { pin: ensureKioskPin() });
  return ((await r.json()) as { token: string }).token;
}
async function put(request: APIRequestContext, info: TestInfo, patch: Record<string, unknown>): Promise<void> {
  const tk = await token(request, info);
  const r = await call(request, 'PUT', '/settings', patch, tk);
  expect(r.ok(), await r.text()).toBeTruthy();
  if (tk) await call(request, 'POST', '/admin/logout', {}, tk);
}

test('weather and clock sheets: forecast by the hour and day; kitchen timer under the clock', async ({ page, request }, info) => {
  await put(request, info, { weather_entity: 'weather.openweathermap', clock_zone2: 'America/Toronto' });
  await page.goto('./');
  await page.getByRole('button', { name: 'Prognoza pe ore și pe zile' }).click();
  const sheet = page.getByRole('dialog', { name: 'Vremea' });
  await expect(sheet.getByText('Pe ore')).toBeVisible();
  await expect(sheet.getByText('Zilele următoare')).toBeVisible();
  await expect(sheet.locator('.hours li').first()).toBeVisible();
  await shot(page, info, '30-weather-sheet');
  await sheet.getByRole('button', { name: 'Închide' }).click();

  await expect(page.locator('.extra').getByText(/Toronto/)).toBeVisible();
  await page.getByRole('button', { name: /^Ceas:/ }).click();
  const clock = page.getByRole('dialog', { name: 'Ceas' });
  await expect(clock.getByText('Toronto')).toBeVisible();
  await shot(page, info, '31-clock-sheet');
  await clock.getByRole('button', { name: 'Pornește cronometrul pentru 5 minute' }).click();
  await expect(page.locator('.extra .timer')).toHaveText(/⏲ [45]:\d\d/);
  // it counts down every second (not once a minute)
  const t0 = await page.locator('.extra .timer').textContent();
  await expect.poll(() => page.locator('.extra .timer').textContent(), { timeout: 3000 }).not.toBe(t0);
  // and shows, small, on the photo frame while it runs
  await page.locator('.tools').getByRole('button', { name: 'Pornește rama foto' }).click();
  const ft = page.locator('.frame .timer');
  await expect(ft).toHaveText(/⏲ [45]:\d\d/);
  const f0 = await ft.textContent();
  await expect.poll(() => ft.textContent(), { timeout: 3000 }).not.toBe(f0);
  await shot(page, info, '31-frame-timer');
  await page.locator('.frame').click({ position: { x: 960, y: 300 } }); // first touch: the band
  await page.locator('.frame').getByRole('button', { name: 'Înapoi la panou' }).click();
  await expect(page.locator('.frame')).toHaveCount(0);
  await page.waitForTimeout(800); // the touch that closes the frame swallows taps for 0.7 s (by design)
  await page.getByRole('button', { name: /^Ceas:/ }).click();
  await page.getByRole('dialog', { name: 'Ceas' }).getByRole('button', { name: 'Oprește' }).click();
  await expect(page.locator('.extra .timer')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await put(request, info, { clock_zone2: null });
});

test('kitchen timer: rings over the photo frame (the frame stays), the notice uses the right plural form', async ({ page }, info) => {
  await page.clock.install();
  await page.goto('./');
  await page.getByRole('button', { name: /^Ceas:/ }).click();
  await page.getByRole('dialog', { name: 'Ceas' }).getByRole('button', { name: 'Pornește cronometrul pentru un minut' }).click();
  await page.locator('.tools').getByRole('button', { name: 'Pornește rama foto' }).click();
  const frame = page.locator('.frame');
  await expect(frame.locator('.timer')).toHaveText(/⏲ [01]:\d\d/);
  await page.clock.fastForward('01:05');
  const ring = page.getByRole('alertdialog', { name: 'A trecut un minut!' });
  await expect(ring).toBeVisible();
  await expect(frame).toBeVisible(); // the frame stays on
  await expect(frame.locator('.timer')).toHaveCount(0);
  await shot(page, info, '31-frame-ring');
  await ring.getByRole('button', { name: 'OK' }).click();
  await expect(ring).toHaveCount(0);
  await expect(frame).toBeVisible();
});

test('thought of the day: another one (today, this screen) and a favourite', async ({ page }, info) => {
  await page.goto('./');
  const card = page.locator('figure.quote');
  await expect(card.locator('blockquote')).not.toBeEmpty();
  const first = await card.locator('blockquote').textContent();
  await card.getByRole('button', { name: 'Alt gând' }).click();
  await expect(card.locator('blockquote')).not.toHaveText(first ?? '');
  await card.getByRole('button', { name: 'Păstrează la favorite' }).click();
  await expect(card.getByRole('button', { name: 'Gânduri favorite: 1' })).toBeVisible();
  await shot(page, info, '32-quote-actions');
  await card.getByRole('button', { name: 'Gânduri favorite: 1' }).click();
  await page.getByRole('dialog', { name: 'Gânduri favorite' }).getByRole('button', { name: /^Scoate „/ }).click();
  await page.keyboard.press('Escape');
});

test('alerts history: a closed alert is listed when nothing is active', async ({ page, request }, info) => {
  const tk = await token(request, info);
  await fakeHa.setState(request, 'binary_sensor.kids_window', 'off', { friendly_name: 'Geam camera copiilor', device_class: 'window' });
  const r = await call(request, 'POST', '/admin/alert-rules', { entity_id: 'binary_sensor.kids_window', condition: 'state', value: 'on', message: 'Geam deschis (test)', severity: 'info', auto_dismiss: true }, tk);
  expect(r.status()).toBe(201);
  const rule = (await r.json()) as { id: number };
  try {
    await page.goto('./');
    await fakeHa.setState(request, 'binary_sensor.kids_window', 'on', { friendly_name: 'Geam camera copiilor', device_class: 'window' });
    await expect(page.locator('.alerts').getByText('Geam deschis (test)')).toBeVisible();
    await fakeHa.setState(request, 'binary_sensor.kids_window', 'off', { friendly_name: 'Geam camera copiilor', device_class: 'window' });
    const past = page.getByRole('button', { name: /Alerte recente/ });
    // wait until the alert closed (auto-dismiss) instead of checking once (a single check would race the SSE update)
    await expect(page.locator('.alerts').getByText('Geam deschis (test)')).toHaveCount(0);
    await past.click();
    const dlg = page.getByRole('dialog', { name: 'Alerte recente' });
    await expect(dlg.getByText('Geam deschis (test)').first()).toBeVisible();
    await expect(dlg.getByText(/s-a rezolvat singură/).first()).toBeVisible();
    await shot(page, info, '33-alerts-history');
    await page.keyboard.press('Escape');
  } finally {
    await call(request, 'DELETE', `/admin/alert-rules/${rule.id}`, undefined, tk);
    if (tk) await call(request, 'POST', '/admin/logout', {}, tk);
  }
});

test('automatic night palette inside the night window', async ({ page, request }, info) => {
  await put(request, info, { auto_night: true, night_start: '00:00', night_end: '23:59', palette: 'light' });
  try {
    await page.goto('./');
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'night');
  } finally {
    await put(request, info, { auto_night: false, night_start: '23:00', night_end: '07:00' });
  }
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'light');
});

test('good morning: the first touch after the night shows the day at a glance (wall only)', async ({ page }, info) => {
  test.skip(!isKiosk(info), 'the wall only');
  await page.clock.install({ time: new Date('2026-12-17T21:30:00Z') }); // 23:30 in Bucharest
  await page.goto('./');
  await page.mouse.click(5, 600); // a touch during the night
  await page.clock.fastForward('08:00:00'); // 07:30
  const frame = page.locator('.frame');
  if (await frame.count()) {
    await frame.click({ position: { x: 900, y: 600 } });
    await frame.getByRole('button', { name: 'Înapoi la panou' }).click();
  } else await page.mouse.click(5, 600);
  const gm = page.getByRole('dialog', { name: 'Bună dimineața!' });
  await expect(gm).toBeVisible();
  await shot(page, info, '34-good-morning');
  await gm.click();
  await expect(gm).toHaveCount(0);
});
