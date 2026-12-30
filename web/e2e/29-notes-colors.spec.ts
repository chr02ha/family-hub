// Line breaks in post-its, a free accent colour, and Advent doors in the child's own colour by default.
// COMPLIANCE: invented names only.
import { expect, test, type APIRequestContext, type TestInfo } from '@playwright/test';
import { adminTab, call, closeSheet, ensureKioskPin, isKiosk, openAdmin, shot, typePin } from './helpers';

async function admin<T>(request: APIRequestContext, info: TestInfo, f: (tk: string | undefined) => Promise<T>): Promise<T> {
  let tk: string | undefined;
  if (isKiosk(info)) tk = ((await (await call(request, 'POST', '/admin/login', { pin: ensureKioskPin() })).json()) as { token: string }).token;
  try {
    return await f(tk);
  } finally {
    if (tk) await call(request, 'POST', '/admin/logout', {}, tk);
  }
}
async function settings(request: APIRequestContext, info: TestInfo, body: unknown): Promise<void> {
  await admin(request, info, async (tk) => {
    const r = await call(request, 'PUT', '/settings', body, tk);
    expect(r.ok(), await r.text()).toBeTruthy();
  });
}

test('a post-it keeps its line breaks', async ({ page, request }, info) => {
  const tag = `${info.project.name} ${Date.now() % 100000}`;
  await page.goto('./');
  await page.locator('nav.pages .tabbtn').filter({ hasText: 'Notițe' }).click();
  const pencil = page.locator('.tools button.pen');
  await pencil.click();
  if (isKiosk(info)) await typePin(page, ensureKioskPin());
  await page.locator('section', { has: page.locator('.postits') }).first().getByRole('button', { name: /Adaugă$/ }).first().click();
  const box = page.locator('.editor textarea');
  await box.fill(`Luni ${tag}`);
  // The wall types the new line on its own keyboard, ingress with Enter.
  if (isKiosk(info)) await page.getByRole('group', { name: 'Tastatură pe ecran' }).getByRole('button', { name: 'Rând nou' }).click();
  else await box.press('Enter');
  await box.pressSequentially('gunoi');
  await expect(box).toHaveValue(`Luni ${tag}\ngunoi`);
  await page.locator('.editor').getByRole('button', { name: 'Salvează' }).click();
  const note = page.locator('.postit', { hasText: tag });
  await expect(note.locator('.ptext')).toHaveText(`Luni ${tag}\ngunoi`, { useInnerText: true });
  await shot(page, info, '95-note-lines');
  await pencil.click();
  await admin(request, info, async (tk) => {
    const all = ((await (await request.get('./api/notes')).json()) as { notes: Array<{ id: string; text: string }> }).notes;
    for (const n of all.filter((x) => x.text.includes(tag))) await call(request, 'DELETE', `/admin/notes/${n.id}`, undefined, tk);
  });
});

test('any accent colour can be chosen, with a readable ink on it', async ({ page, request }, info) => {
  const root = page.locator('html');
  const ink = () => root.evaluate((el) => el.style.getPropertyValue('--on-lit'));
  try {
    await page.goto('./');
    await settings(request, info, { accent: '#123456' });
    await expect(root).toHaveAttribute('data-accent', 'custom');
    expect(await root.evaluate((el) => getComputedStyle(el).getPropertyValue('--lit').trim())).toBe('#123456');
    expect(await ink()).toBe('#ffffff');
    await settings(request, info, { accent: '#ffee88' });
    await expect.poll(ink).toBe('#000000');
    // Three presets are offered; an older stored one shows in the free picker.
    await settings(request, info, { accent: 'teal' });
    await expect(root).toHaveAttribute('data-accent', 'teal');
    await openAdmin(page, info);
    const group = page.getByRole('dialog').getByRole('radiogroup', { name: 'Culoare de accent' });
    await expect(group.getByRole('radio')).toHaveCount(3);
    await expect(group.locator('input[type="color"]')).toHaveValue('#19b3a6');
    await expect(group.locator('input[type="color"]')).toHaveClass(/\bon\b/);
    await closeSheet(page);
  } finally {
    await settings(request, info, { accent: 'amber' });
  }
  await expect(root).toHaveAttribute('data-accent', 'amber');
  expect(await ink()).toBe('');
});

test('advent: with no colour chosen, a child\'s doors have the child\'s colour', async ({ page, request }, info) => {
  const month = new Date().getMonth() + 1;
  const id = await admin(request, info, async (tk) => {
    const r = await call(request, 'POST', '/admin/members', { name: 'Ilinca', role: 'child', age: 7, color: 'c6', avatar: '🦊' }, tk);
    expect(r.ok(), await r.text()).toBeTruthy();
    return ((await r.json()) as { id: number }).id;
  });
  try {
    await settings(request, info, { modules: { advent: true }, advent: { month, from: 1, to: 31, members: [id], colors: {} } });
    await page.goto('./');
    await page.locator('nav.pages').getByRole('button', { name: /Advent/ }).click();
    const board = page.locator('[data-block="advent.calendar"] .board');
    const dc = () => board.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--dc'));
    await expect.poll(dc).toBe('var(--m-c6)');
    // An explicit "accent" still wins.
    await settings(request, info, { advent: { colors: { [id]: 'accent' } } });
    await expect.poll(dc).toBe('');
  } finally {
    await settings(request, info, { modules: { advent: false }, advent: { members: null, colors: {} } });
    await admin(request, info, async (tk) => { await call(request, 'DELETE', `/admin/members/${id}`, undefined, tk); });
  }
});

test('settings on a screen without full admin: no System tab, no Home Assistant sections, a note where they are', async ({ page }, info) => {
  test.skip(!isKiosk(info), 'the wall (the server rules are covered by test/full-admin.test.ts)');
  ensureKioskPin();
  // The e2e wall runs with the opt-in; here the browser is told it does not have it.
  await page.route('**/api/bootstrap', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), full_admin: false } });
  });
  await page.goto('./');
  await openAdmin(page, info);
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('Setări ecran', { exact: true })).toBeVisible();
  await expect(dlg.getByRole('tab', { name: 'Sistem' })).toHaveCount(0);
  await expect(dlg.getByText('Mai multe setări în Home Assistant.')).toBeVisible();
  // explanations only on demand
  const hint = dlg.locator('.help').first();
  await expect(hint).toBeHidden();
  await dlg.getByRole('button', { name: 'Arată explicațiile' }).click();
  await expect(hint).toBeVisible();
  await adminTab(page, /Casă/);
  await expect(dlg.locator('details.sec.ha')).toHaveCount(0);
  await shot(page, info, '96-screen-settings');
  await closeSheet(page);
});
