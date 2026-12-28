// Advent calendar: a module (off by default) with its own page; the month as a calendar, one
// door per day that opens only with a tap and only from its day on; texts edited in edit mode; the wall never receives
// the text of a door whose day has not come. The doors are set to the current month so the spec runs on any date.
import { expect, test, type APIRequestContext, type TestInfo } from '@playwright/test';
import { adminSection, adminTab, call, closeSheet, ensureKioskPin, isKiosk, openAdmin, shot, typePin } from './helpers';

async function admin<T>(request: APIRequestContext, info: TestInfo, f: (tk: string | undefined) => Promise<T>): Promise<T> {
  let tk: string | undefined;
  if (isKiosk(info)) tk = ((await (await call(request, 'POST', '/admin/login', { pin: ensureKioskPin() })).json()) as { token: string }).token;
  try {
    return await f(tk);
  } finally {
    if (tk) await call(request, 'POST', '/admin/logout', {}, tk);
  }
}
async function put(request: APIRequestContext, info: TestInfo, path: string, body: unknown): Promise<void> {
  await admin(request, info, async (tk) => {
    const r = await call(request, 'PUT', path, body, tk);
    expect(r.ok(), await r.text()).toBeTruthy();
  });
}

test('advent: a page of doors; today opens with a tap, the next ones stay shut and empty; edit mode changes a text', async ({ page, request }, info) => {
  // Use the browser's configured timezone (Europe/Bucharest), not the runner's UTC date.
  const { today, dim, month } = await page.evaluate(() => {
    const now = new Date();
    return { today: now.getDate(), dim: new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(), month: now.getMonth() + 1 };
  });
  const tomorrow = today < dim ? today + 1 : null;
  await put(request, info, '/settings', { modules: { advent: true }, advent: { month, from: 1, to: 31, members: [], auto: true } });
  if (tomorrow) await put(request, info, `/admin/advent/doors/${tomorrow}`, { text: 'Secretul de mâine', icon: '🎄' });
  try {
    await page.goto('./');
    await page.locator('nav.pages').getByRole('button', { name: /Advent/ }).click();
    const doors = page.locator('[data-block="advent.calendar"] button.door');
    await expect(doors).toHaveCount(dim);
    // SECURITY: a future text never reaches the wall (kiosk = no admin session).
    if (tomorrow && isKiosk(info)) expect(await page.content()).not.toContain('Secretul de mâine');
    // a future door stays shut and says when it opens
    if (tomorrow) {
      const next = page.getByRole('button', { name: `Ușa ${tomorrow}, încă închisă` });
      await next.click();
      await expect(page.getByRole('status').filter({ hasText: `Ușa ${tomorrow} se deschide mâine.` })).toBeVisible();
    }
    // today's door: a tap opens it, then it shows its text; another tap shows it large
    const door = page.getByRole('button', { name: `Ușa ${today}, deschide-o` });
    await expect(door).toHaveClass(/ready/);
    await shot(page, info, '90-advent');
    await door.click();
    const opened = page.getByRole('button', { name: `Ușa ${today}: Surpriza zilei ${today}` });
    await expect(opened).toBeVisible();
    await opened.click();
    const dlg = page.getByRole('dialog', { name: `Ușa ${today}` });
    await expect(dlg.getByText(`Surpriza zilei ${today}`)).toBeVisible();
    await dlg.getByRole('button', { name: 'Închide' }).click();

    // edit mode: tap a door = its editor (text + icon)
    const pencil = page.locator('.tools button.pen');
    await pencil.click();
    if (isKiosk(info)) await typePin(page, ensureKioskPin());
    await expect(pencil).toHaveAttribute('aria-pressed', 'true');
    if (tomorrow) await expect(page.getByRole('button', { name: `Editează ușa ${tomorrow}`, exact: true })).toContainText('Secretul de mâine');
    await page.getByRole('button', { name: 'Editează ușa 1', exact: true }).click();
    const ed = page.getByRole('dialog', { name: 'Editează ușa 1', exact: true });
    await ed.getByLabel('Ce e în spatele ușii').fill('Facem fursecuri');
    await ed.getByRole('button', { name: '🍪' }).click();
    await ed.getByRole('button', { name: 'Salvează' }).click();
    await expect(ed).toHaveCount(0);
    await pencil.click();
    await expect(pencil).toHaveAttribute('aria-pressed', 'false');
    if (today !== 1) {
      await page.getByRole('button', { name: 'Ușa 1, deschide-o' }).click();
      await expect(page.getByRole('button', { name: 'Ușa 1: Facem fursecuri' })).toContainText('🍪');
    }
    await page.waitForTimeout(1000); // the door leaf finished swinging
    await shot(page, info, '91-advent-open');
  } finally {
    await put(request, info, '/settings', { modules: { advent: false }, advent: { members: null } });
    await put(request, info, '/admin/advent/doors/1', { text: null, icon: null });
  }
});

test('advent: configured in Admin → Advent (who has a calendar, a colour for each); door texts only on the doors', async ({ page, request }, info) => {
  test.skip(isKiosk(info), 'Admin on Ingress');
  const now = new Date();
  await put(request, info, '/settings', { modules: { advent: true }, advent: { month: now.getMonth() + 1, from: 1, to: 31, members: [], auto: true, colors: {} } });
  try {
    await page.goto('./');
    await openAdmin(page, info);
    await adminTab(page, /Familie/);
    await adminSection(page, /^Advent/);
    const dlg = page.getByRole('dialog', { name: /Administrare/ });
    // nobody chosen: one shared calendar, with its own colour
    await dlg.getByRole('button', { name: 'Culoarea ușilor pentru Familia' }).click();
    await dlg.getByRole('radio', { name: 'Culoarea 3' }).click();
    await expect(dlg.getByRole('radiogroup')).toHaveCount(0);
    await expect(dlg.getByRole('button', { name: 'Editează ușa 1', exact: true })).toHaveCount(0);
    await shot(page, info, '92-advent-admin');
    await closeSheet(page);
    await page.locator('nav.pages').getByRole('button', { name: /Advent/ }).click();
    await expect(page.locator('[data-block="advent.calendar"] .board')).toHaveClass(/tint/);
    await expect(page.getByRole('button', { name: /Închide toate ușile/ })).toHaveCount(0);
    await page.waitForTimeout(1000);
    await shot(page, info, '93-advent-colour');
  } finally {
    await put(request, info, '/settings', { modules: { advent: false }, advent: { members: null, colors: {} } });
  }
});

// The calendar resizes like every widget (it may share its page with other widgets later): small, the
// doors stay apart and >= 44 px (the calendar scrolls instead), weekdays shrink to one letter, texts give way to icons.
test('advent: a small calendar keeps its doors apart and touchable', async ({ page, request }, info) => {
  test.skip(isKiosk(info), 'layout set through Ingress');
  const now = new Date();
  await put(request, info, '/settings', {
    modules: { advent: true }, advent: { month: now.getMonth() + 1, from: 1, to: 31, members: [], auto: true },
    layout: { global: {}, pages: { advent: { 'advent.calendar': [12, 2, 10, 8], 'advent.today': [36, 2, 10, 4] } } }, // 10 x 8 = its smallest size
  });
  try {
    await page.goto('./');
    await page.locator('nav.pages').getByRole('button', { name: /Advent/ }).click();
    const cal = page.locator('[data-block="advent.calendar"]');
    await expect(cal.locator('button.door').first()).toBeVisible();
    const boxes = await cal.locator('button.door').evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect()).map((r) => [r.left, r.top, r.width, r.height]));
    for (const [, , w, h] of boxes) expect(Math.min(w, h)).toBeGreaterThanOrEqual(44);
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const [ax, ay, aw, ah] = boxes[i]!;
        const [bx, by, bw, bh] = boxes[j]!;
        expect(ax + aw <= bx + 0.5 || bx + bw <= ax + 0.5 || ay + ah <= by + 0.5 || by + bh <= ay + 0.5, `doors ${i} / ${j} overlap`).toBeTruthy();
      }
    await expect(cal.locator('.days .wn').first()).toBeVisible();
    await expect(cal.locator('.days .wl').first()).toBeHidden();
    await expect(page.locator('[data-block="advent.today"]')).toBeVisible();
    await shot(page, info, '94-advent-small');
  } finally {
    await put(request, info, '/settings', { modules: { advent: false }, layout: null });
  }
});
