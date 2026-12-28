// A screen that was never paired sees only the pairing screen; a parent's phone approves it with the PIN;
// removing it in Admin sends it back.
import { expect, test } from '@playwright/test';
import { adminSection, adminTab, ensureKioskPin, isKiosk, openAdmin, shot, typePin } from './helpers';

const nobody = { cookies: [], origins: [] };

test('pairing: unpaired screen -> phone approves with the PIN -> dashboard -> removed', async ({ browser, page }, info) => {
  test.skip(!isKiosk(info), 'direct access only');
  const baseURL = info.project.use.baseURL as string;
  const tv = await browser.newContext({ baseURL, storageState: nobody, viewport: { width: 1920, height: 1200 } });
  const phone = await browser.newContext({ baseURL, storageState: nobody, viewport: { width: 402, height: 874 }, hasTouch: true });
  try {
    const screen = await tv.newPage();
    let loads = 0;
    screen.on('load', () => {
      loads += 1;
    });
    await screen.goto('./');
    await expect(screen.getByRole('heading', { name: /Asociază acest ecran|Pair this screen/ })).toBeVisible();
    expect(loads).toBe(1);
    expect(screen.url()).not.toContain('#unpaired');
    await expect(screen.locator('.clock')).toHaveCount(0);
    expect((await tv.request.get('./api/dashboard')).status()).toBe(401);
    const code = (await screen.getByTestId('pair-code').innerText()).replace('-', '');
    await expect(screen.getByRole('img', { name: /Cod QR|QR code/ })).toBeVisible();
    await shot(screen, info, '27-pairing-screen');

    const approve = await phone.newPage();
    await approve.goto(`./#pair=${code}`);
    await expect(approve.getByRole('heading', { name: /Aprobi acest ecran|Approve this screen/ })).toBeVisible();
    await approve.getByRole('textbox', { name: /Numele ecranului|Screen name/ }).fill('Ecran hol');
    await shot(approve, info, '27-pairing-phone');
    for (const d of ensureKioskPin()) await approve.getByRole('button', { name: d, exact: true }).click();
    await approve.getByRole('button', { name: 'OK', exact: true }).click();
    await expect(approve.getByRole('heading', { name: /Ecran aprobat|Screen approved/ })).toBeVisible();
    // No way from here to the phone's own pairing screen; approving did not pair the phone.
    await expect(approve.getByRole('button')).toHaveCount(0);
    expect((await phone.request.get('./api/bootstrap')).status()).toBe(401);
    await expect(screen.locator('.clock')).toBeVisible({ timeout: 10_000 });

    await page.goto('./');
    await openAdmin(page, info);
    await adminTab(page, /Sistem|System/);
    await adminSection(page, /Ecrane|Screens/);
    // The newest screen is the one just paired, under the name given at approval.
    const row = page.getByRole('dialog').locator('li').filter({ hasText: /activ |last active/ }).last(); // still matches once armed
    await expect(row).toContainText('Ecran hol');
    await row.getByRole('button', { name: /Redenumește|Rename/ }).click();
    const renaming = page.getByRole('dialog').locator('li').last();
    await renaming.getByRole('textbox').fill('Ecran bucătărie');
    await renaming.getByRole('button', { name: /Salvează|Save/ }).click();
    await expect(row).toContainText('Ecran bucătărie');
    await row.getByRole('button', { name: /Elimină ecranul|Remove screen/ }).click();
    await row.getByRole('button', { name: /Confirmă|Confirm/ }).click();
    await expect(screen.getByRole('heading', { name: /Asociază acest ecran|Pair this screen/ })).toBeVisible({ timeout: 15_000 });
  } finally {
    await tv.close();
    await phone.close();
  }
});

test('pairing: from Home Assistant the code is typed in Admin, no PIN', async ({ page, request }, info) => {
  test.skip(isKiosk(info), 'ingress only');
  const start = await (await request.post('./api/pair/start', { headers: { 'x-fh': '1' }, data: {} })).json();
  await page.goto('./');
  await openAdmin(page, info);
  await adminTab(page, /Sistem|System/);
  await adminSection(page, /Ecrane|Screens/);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: /Codul de pe ecran|Code on the screen/ }).fill(start.code);
  await dialog.getByRole('textbox', { name: /Numele ecranului|Screen name/ }).fill('Tabletă living');
  await dialog.getByRole('button', { name: /Adaugă ecranul|Add screen/ }).click();
  await expect(dialog.getByRole('status')).toHaveText(/Ecran aprobat|Screen approved/);
  const done = await request.post('./api/pair/poll', { headers: { 'x-fh': '1' }, data: { secret: start.secret } });
  expect((await done.json()).status).toBe('approved');
  // The list refreshes live over SSE as soon as the new screen claims its token.
  const added = dialog.locator('li').filter({ hasText: 'Tabletă living' }).last();
  await expect(added).toBeVisible();
  await added.getByRole('button', { name: /Elimină ecranul|Remove screen/ }).click();
  await added.getByRole('button', { name: /Confirmă|Confirm/ }).click();
  await expect(added).toHaveCount(0);
});

test('screens admin: load error shows retry button and recovers', async ({ page }, info) => {
  test.skip(isKiosk(info), 'ingress only');
  let failOnce = true;
  await page.route('**/api/admin/screens', async (route) => {
    if (failOnce) {
      failOnce = false;
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'internal' }) });
    } else {
      await route.continue();
    }
  });
  await page.goto('./');
  await openAdmin(page, info);
  await adminTab(page, /Sistem|System/);
  await adminSection(page, /Ecrane|Screens/);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText(/Nu am putut încărca datele|The data could not be loaded/);
  await dialog.getByRole('button', { name: /Reîncearcă|Try again/ }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});
