// Floor plans on the Home page: import from the fake HA's "GoogleHub" dashboard,
// icon row above the plans, taps on plan items, edit mode (add / move / remove an item).
import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { fakeHa } from './fake';
import { adminSection, adminTab, call, clipped, closeSheet, ensureKioskPin, isKiosk, openAdmin, shot, smallTargets, typePin } from './helpers';

async function token(request: APIRequestContext, info: TestInfo): Promise<string | undefined> {
  if (!isKiosk(info)) return undefined;
  const r = await call(request, 'POST', '/admin/login', { pin: ensureKioskPin() });
  return ((await r.json()) as { token: string }).token;
}

async function layoutOk(page: Page): Promise<void> {
  const scroll = await page.evaluate(() => ({ w: document.documentElement.scrollWidth - innerWidth, h: document.documentElement.scrollHeight - innerHeight }));
  expect(scroll, 'page scroll').toEqual({ w: 0, h: 0 });
  expect(await clipped(page), 'clipped content').toEqual([]);
  expect(await smallTargets(page), 'touch targets < 44 px').toEqual([]);
}

const home = (page: Page) => page.locator('nav.pages button').filter({ hasText: 'Casă' }).click();

test('plans: import from HA, icon row above two plans, plan items control devices', async ({ page, request }, info) => {
  const tk = await token(request, info);
  // A sensor value and a TV in the icon row (the lights etc. were bound by earlier specs).
  for (const entity_id of ['sensor.living_temperature', 'media_player.tv']) {
    const r = await call(request, 'POST', '/admin/bindings', { entity_id }, tk);
    expect([201, 409]).toContain(r.status());
  }
  // With plans the devices widget shows icons in one row (Admin choice per widget; legacy databases migrate that way).
  const dev = ((await (await request.get('./api/dashboard')).json()) as { groups: Array<{ id: number }> }).groups[0]!;
  expect((await call(request, 'PATCH', `/admin/groups/${dev.id}`, { style: 'icons' }, tk)).status()).toBe(200);
  if (isKiosk(info)) {
    // The wall imports through the API (the admin UI flow is driven on the ingress project).
    const src = (await (await request.get('./api/admin/plans/sources', { headers: { 'x-admin-token': tk! } })).json()) as { dashboards: Array<{ url_path: string | null; title: string }> };
    const hub = src.dashboards.find((d) => d.title === 'GoogleHub')!;
    for (const [card, name] of [[0, 'Parter'], [1, 'Etaj']] as const) {
      const r = await call(request, 'POST', '/admin/plans/import', { dashboard: hub.url_path, card, name }, tk);
      expect(r.status(), await r.text()).toBe(201);
    }
    await call(request, 'POST', '/admin/logout', {}, tk);
    await page.goto('./');
  } else {
    await page.goto('./');
    await openAdmin(page, info);
    await adminTab(page, /Casă/);
    await adminSection(page, /Planuri/);
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Importă din Home Assistant' }).click();
    await expect(dialog.getByText('GoogleHub')).toBeVisible();
    await expect(dialog.getByText('Imaginea nu poate fi importată')).toHaveCount(2); // external URL and SVG are refused up front
    const imports = dialog.getByRole('button', { name: 'Importă', exact: true });
    await imports.nth(0).click();
    await expect(dialog.getByRole('status')).toContainText('Importat');
    await imports.nth(1).click();
    await expect(dialog.locator('.fh-item strong, .fh-item input').first()).toBeVisible();
    await shot(page, info, '20-plans-admin');
    await closeSheet(page);
  }

  await home(page);
  await expect(page.locator('figure.cell')).toHaveCount(2);
  await expect(page.locator('figure.cell figcaption')).toHaveText(['Parter', 'Etaj']);
  // Icon row: the temperature shows its value, the TV is an icon.
  await expect(page.locator('.chips').getByText('21,4°C')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await layoutOk(page);
  await shot(page, info, '20-plans');

  // A plan item toggles the TV (allowlisted on/off, no data) and lights up.
  await fakeHa.setState(request, 'media_player.tv', 'off', { friendly_name: 'Televizor' });
  const tv = page.locator('figure.cell').first().getByRole('button', { name: /Televizor/ });
  await tv.click();
  await expect.poll(async () => (await fakeHa.calls(request)).some((c) => c.domain === 'media_player' && c.service === 'toggle')).toBe(true);
  await expect(tv).toHaveClass(/on/);

  // Whole screen: the expand button opens one level; devices still work; the level chips / arrows switch.
  const first = await page.locator('figure.cell').first().locator('.block-title').textContent();
  await page.locator('figure.cell').first().getByRole('button', { name: /pe tot ecranul$/ }).click();
  const full = page.locator('.planfull');
  await expect(full.getByRole('heading', { level: 2 })).toHaveText(first ?? '');
  await expect(full.getByRole('button', { name: 'Nivelul următor' }).or(full.getByRole('button', { name: 'Nivelul anterior' }))).toBeVisible();
  await shot(page, info, '20-plan-full');
  const other = full.locator('.lvl').filter({ hasNotText: first ?? '' });
  await other.click();
  await expect(full.getByRole('heading', { level: 2 })).not.toHaveText(first ?? '');
  await page.keyboard.press('Escape');
  await expect(full).toHaveCount(0);
});

test('plans: edit mode adds, moves and removes an item', async ({ page }, info) => {
  await page.goto('./');
  await home(page);
  const pencil = page.locator('.tools button.pen');
  await pencil.click();
  if (isKiosk(info)) await typePin(page, ensureKioskPin());
  await expect(pencil).toHaveAttribute('aria-pressed', 'true');
  const plan = page.locator('figure.cell').nth(1);
  const before = await plan.locator('.anchor').count();
  await plan.getByRole('button', { name: /Adaugă pe Etaj/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Comutatoare', exact: true }).click();
  await dialog.getByRole('button', { name: /Espressor/ }).first().click();
  await dialog.getByRole('radio', { name: 'coffee', exact: true }).click();
  await shot(page, info, '21-plan-item-sheet');
  await dialog.getByRole('button', { name: 'Salvează' }).click();
  await expect(plan.locator('.anchor')).toHaveCount(before + 1);

  // Drag the new item (it starts in the middle) to the top-left quarter.
  const stage = plan.locator('.stage');
  const box = (await stage.boundingBox())!;
  const item = plan.locator('.anchor').last().locator('.item');
  const ib = (await item.boundingBox())!;
  await page.mouse.move(ib.x + ib.width / 2, ib.y + ib.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.25, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => {
    const left = await plan.locator('.anchor').last().evaluate((el) => (el as HTMLElement).style.left);
    return Math.round(parseFloat(left));
  }).toBe(25);
  await page.reload();
  await home(page);
  const left = await page.locator('figure.cell').nth(1).locator('.anchor').last().evaluate((el) => (el as HTMLElement).style.left);
  expect(Math.round(parseFloat(left))).toBe(25); // saved on the server

  // Tap (no drag) opens the editor; remove needs two taps.
  if (!(await pencil.getAttribute('aria-pressed'))?.includes('true')) {
    await pencil.click();
    if (isKiosk(info)) await typePin(page, ensureKioskPin());
  }
  const p2 = page.locator('figure.cell').nth(1);
  await p2.locator('.anchor').last().locator('.item').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Șterge' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Sigur/ }).click();
  await expect(p2.locator('.anchor')).toHaveCount(before);
  await pencil.click();
  await expect(pencil).toHaveAttribute('aria-pressed', 'false');
});

test('free grid: in edit mode every block moves and resizes, others step aside, saved for every screen', async ({ page, request }, info) => {
  await page.goto('./');
  await home(page);
  const blocks = page.locator('[data-block]');
  const rects = () =>
    blocks.evaluateAll((els) => els.map((el) => {
      const r = el.getBoundingClientRect();
      return { id: (el as HTMLElement).dataset.block!, x: r.x, y: r.y, w: r.width, h: r.height };
    }));
  const noOverlap = async (): Promise<void> => {
    const rs = await rects();
    for (const a of rs)
      for (const b of rs)
        if (a.id < b.id) expect(a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1, `${a.id} overlaps ${b.id}`).toBe(true);
  };
  const box = async (id: string) => (await page.locator(`[data-block="${id}"]`).boundingBox())!;
  const pencil = page.locator('.tools button.pen');
  const arrangeBtn = page.getByRole('button', { name: /Aranjează widgeturile/ }).first();
  await expect(page.locator('.gh')).toHaveCount(0); // no handles outside edit mode
  await expect(arrangeBtn).toHaveCount(0); // the arrange switch appears only after the pencil
  await pencil.click();
  if (isKiosk(info)) await typePin(page, ensureKioskPin());
  await expect(page.locator('.gh')).toHaveCount(0); // plain edit mode edits content, not the grid
  await arrangeBtn.click();
  await expect(arrangeBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.gh.move')).toHaveCount(await blocks.count()); // every block can be moved
  await expect(page.locator('.gh.hide')).toHaveCount((await blocks.count()) - 2); // all but tabs and lock/pencil can be hidden

  // Drag the first plan onto the second one: the second steps aside, nothing overlaps.
  const ids = (await rects()).map((r) => r.id).filter((id) => id.startsWith('plan:'));
  expect(ids.length).toBe(2);
  const [p1, p2] = [await box(ids[0]!), await box(ids[1]!)];
  const handle = page.locator(`[data-block="${ids[0]}"] .gh.move`);
  const hb = (await handle.boundingBox())!;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2 + (p2.x - p1.x), hb.y + hb.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await box(ids[0]!)).x)).toBe(Math.round(p2.x));
  await noOverlap();

  // Resize the icon row (the first device widget): two cells narrower and one shorter.
  const devBlock = `group:${((await (await page.request.get('./api/dashboard')).json()) as { groups: Array<{ id: number }> }).groups[0]!.id}`;
  const before = await box(devBlock);
  const cell = (await box('clock')).width / 12; // the clock is 12 cells wide by default (48 x 30 grid)
  const rb = (await page.locator(`[data-block="${devBlock}"] .gh.size`).boundingBox())!;
  await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
  await page.mouse.down();
  await page.mouse.move(rb.x + rb.width / 2 - 2 * cell, rb.y + rb.height / 2 - cell * 0.9, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => (await box(devBlock)).width).toBeLessThan(before.width - cell);
  await noOverlap();

  // Keyboard: arrow keys on a focused handle move the block one cell.
  const clock = await box('clock');
  await page.locator('[data-block="clock"] .gh.move').focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => Math.round((await box('clock')).x)).toBeGreaterThan(Math.round(clock.x));
  await noOverlap();
  await layoutOk(page);
  await shot(page, info, '22-grid-edit');

  // Saved as a setting: the same after a reload (and on every other screen).
  const saved = ((await (await request.get('./api/bootstrap')).json()) as any).settings.layout;
  expect(saved.pages.home[ids[0]!]).toBeTruthy();
  expect(saved.global.clock[0]).toBe(1);
  // (Outside arrange mode an empty alerts / thought block gives its room to the weather: compare the rest.)
  const steady = async () => (await rects()).filter((r) => !['weather', 'quote', 'alerts'].includes(r.id));
  const after = await steady();
  await page.reload();
  await home(page);
  expect(await steady()).toEqual(after);
  await shot(page, info, '22-grid-moved');

  // No reset button: the built-in arrangement comes back through the settings (null layout).
  if ((await pencil.getAttribute('aria-pressed')) !== 'true') {
    await pencil.click();
    if (isKiosk(info)) await typePin(page, ensureKioskPin());
  }
  if ((await arrangeBtn.getAttribute('aria-pressed')) !== 'true') await arrangeBtn.click();
  await expect(page.getByRole('button', { name: 'Aranjament implicit' })).toHaveCount(0);
  const tk = await token(request, info);
  expect((await call(request, 'PUT', '/settings', { layout: null }, tk)).status()).toBe(200);
  await expect.poll(async () => Math.round((await box('clock')).x)).toBe(Math.round(clock.x));
  await expect.poll(async () => ((await (await request.get('./api/bootstrap')).json()) as any).settings.layout).toBeNull();
  await pencil.click();
  await expect(page.locator('.gh')).toHaveCount(0);
});

test('widgets: hide shopping (post-its take the room), add a block of another page, Admin switches', async ({ page, request }, info) => {
  await page.goto('./');
  await page.locator('nav.pages button').filter({ hasText: 'Notițe' }).click();
  const box = async (id: string) => (await page.locator(`[data-block="${id}"]`).boundingBox())!;
  const pencil = page.locator('.tools button.pen');
  await pencil.click();
  if (isKiosk(info)) await typePin(page, ensureKioskPin());
  await page.getByRole('button', { name: /Aranjează widgeturile/ }).first().click();
  const shop = await box('notes.shopping');
  const notes = await box('notes.postits');
  await page.getByRole('button', { name: 'Ascunde: Cumpărături' }).click();
  await expect(page.locator('[data-block="notes.shopping"]')).toHaveCount(0);
  // The post-its grew over the whole room the shopping list left.
  await expect.poll(async () => Math.round((await box('notes.postits')).width)).toBeGreaterThan(Math.round(notes.width + shop.width / 2));
  await shot(page, info, '23-widget-hidden');
  await layoutOk(page);
  let saved = ((await (await request.get('./api/bootstrap')).json()) as any).settings.layout;
  expect(saved.off.notes).toEqual(['notes.shopping']);

  // "+": the sheet lists every widget; show the family members here too (a block of another page).
  await page.getByRole('button', { name: 'Widgeturi', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Widgeturi', exact: true });
  await expect(sheet.getByRole('switch', { name: 'Cumpărături' })).toHaveAttribute('aria-checked', 'false');
  await sheet.getByRole('switch', { name: 'Membrii familiei' }).click();
  await expect(sheet.getByRole('switch', { name: 'Membrii familiei' })).toHaveAttribute('aria-checked', 'true');
  await sheet.getByRole('switch', { name: 'Cumpărături' }).click();
  await expect(sheet.getByRole('switch', { name: 'Cumpărături' })).toHaveAttribute('aria-checked', 'true');
  await shot(page, info, '23-widget-sheet');
  await closeSheet(page);
  await expect(page.locator('[data-block="family.members"]')).toHaveCount(1);
  await expect(page.locator('[data-block="notes.shopping"]')).toHaveCount(1);
  saved = ((await (await request.get('./api/bootstrap')).json()) as any).settings.layout;
  expect(saved.add.notes).toEqual(['family.members']);
  expect(saved.off).toBeUndefined();
  await shot(page, info, '23-widget-added');
  await layoutOk(page);

  // Widgets are chosen on the screen only: Admin → General has no widget list.
  await pencil.click(); // leaves edit (and arrange) mode
  await expect(page.locator('.gh')).toHaveCount(0);
  if (!isKiosk(info)) {
    await openAdmin(page, info);
    await expect(page.locator('summary').filter({ hasText: 'Widgeturi' })).toHaveCount(0);
    await closeSheet(page);
  }
  // Clean up for the other specs.
  const tk = await token(request, info);
  expect((await call(request, 'PUT', '/settings', { layout: null }, tk)).status()).toBe(200);
});

test('device widgets: a new one from the "+" sheet lives on this page only; its pencil changes the look and deletes it', async ({ page, request }, info) => {
  await page.goto('./');
  await page.locator('nav.pages button').filter({ hasText: 'Notițe' }).click();
  const pencil = page.locator('.tools button.pen');
  await pencil.click();
  if (isKiosk(info)) await typePin(page, ensureKioskPin());
  const arrange = page.getByRole('button', { name: /Aranjează widgeturile/ }).first();
  await arrange.click();
  await page.getByRole('button', { name: 'Widgeturi', exact: true }).click();
  await page.getByRole('dialog', { name: 'Widgeturi', exact: true }).getByRole('button', { name: '+ Widget nou de dispozitive' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const dash = (await (await request.get('./api/dashboard')).json()) as { groups: Array<{ id: number }> };
  const id = Math.max(...dash.groups.map((g) => g.id));
  const block = page.locator(`[data-block="group:${id}"]`);
  await expect(block).toHaveCount(1);
  const layout = ((await (await request.get('./api/bootstrap')).json()) as any).settings.layout;
  expect(layout.add.notes).toContain(`group:${id}`);
  expect(layout.off.home).toContain(`group:${id}`); // not also on Home
  await layoutOk(page);
  await arrange.click(); // content reacts again
  await expect(block.getByText('Widget gol', { exact: false })).toBeVisible();
  await shot(page, info, '26-widget-new');
  await block.getByRole('button', { name: 'Editează widgetul „Dispozitive”' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('radio', { name: 'Iconițe' }).click();
  await dlg.getByRole('button', { name: 'Salvează' }).click();
  await expect.poll(async () => ((await (await request.get('./api/dashboard')).json()) as any).groups.find((g: any) => g.id === id)?.style).toBe('icons');
  await block.getByRole('button', { name: 'Editează widgetul „Dispozitive”' }).click();
  await dlg.getByRole('button', { name: 'Șterge widgetul' }).click();
  await dlg.getByRole('button', { name: 'Sigur? Apasă din nou' }).click();
  await expect(block).toHaveCount(0);
  await pencil.click();
  const tk = await token(request, info);
  expect((await call(request, 'PUT', '/settings', { layout: null }, tk)).status()).toBe(200);
});

test('pages: rename a page, create one with widgets (straight into arranging), restore the name, delete it', async ({ page, request }, info) => {
  if (isKiosk(info)) ensureKioskPin(); // before the page loads: it reads "is there a PIN" once
  await page.goto('./');
  const bootSettings = async () => ((await (await request.get('./api/bootstrap')).json()) as any).settings;
  const activeLabel = page.locator('nav.pages .tab.on .label');
  const pencil = page.locator('.tools button.pen');
  await expect(page.getByRole('button', { name: 'Pagină nouă' })).toHaveCount(0); // only in edit mode
  await pencil.click();
  if (isKiosk(info)) await typePin(page, ensureKioskPin());
  await shot(page, info, '24-tabs-edit');

  // The current tab opens its editor: new name + icon.
  // Whichever page is current once loaded (the first one can change while the data arrives).
  const activeTab = page.locator('nav.pages .tab.on .tabbtn');
  await expect(activeTab).toHaveAttribute('aria-label', /^Redenumește pagina: /);
  await activeTab.click();
  const original = (await activeLabel.textContent())!.trim();
  const dlg = page.getByRole('dialog', { name: 'Editează pagina' });
  await dlg.getByLabel('Nume').fill('Copiii noștri');
  await dlg.getByRole('button', { name: 'Inimă' }).click();
  await dlg.getByRole('button', { name: 'Salvează' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(activeLabel).toHaveText('Copiii noștri');

  // A new page: a name is required; then it opens, arranging, with the widget list.
  await page.getByRole('button', { name: 'Pagină nouă' }).click();
  const nd = page.getByRole('dialog', { name: 'Pagină nouă' });
  await nd.getByRole('button', { name: 'Creează pagina' }).click();
  await expect(nd.getByRole('alert')).toContainText('Scrie un nume');
  await nd.getByLabel('Nume').fill('Bucătărie');
  await nd.getByRole('button', { name: 'Tacâmuri' }).click();
  await nd.getByRole('button', { name: 'Creează pagina' }).click();
  await expect(activeLabel).toHaveText('Bucătărie');
  await expect(page.getByRole('button', { name: /Aranjează widgeturile/ }).first()).toHaveAttribute('aria-pressed', 'true');
  const sheet = page.getByRole('dialog', { name: 'Widgeturi', exact: true });
  await expect(sheet).toBeVisible();
  // Blocks of another page: chosen in the dropdown (Family first), here the notes.
  await sheet.getByRole('button', { name: /^Din altă pagină:/ }).click();
  await sheet.getByRole('option', { name: 'Notițe' }).getByRole('button').click();
  await sheet.getByRole('switch', { name: 'Cumpărături' }).click();
  await expect(sheet.getByRole('switch', { name: 'Cumpărături' })).toHaveAttribute('aria-checked', 'true');
  await closeSheet(page);
  // The only widget takes the whole page area.
  const area = (await page.locator('[data-block="notes.shopping"]').boundingBox())!;
  expect(area.width).toBeGreaterThan(1920 * 0.6);
  let st = await bootSettings();
  const custom = st.page_info.find((p: any) => p.name === 'Bucătărie');
  expect(custom.id).toMatch(/^p\d+$/);
  expect(st.layout.add[custom.id]).toEqual(['notes.shopping']);
  await shot(page, info, '24-new-page');
  await layoutOk(page);

  // Back to the renamed page: its original name and icon again.
  await page.locator('nav.pages .tabbtn').filter({ hasText: 'Copiii noștri' }).click();
  await page.getByRole('button', { name: 'Redenumește pagina: Copiii noștri' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Numele și iconița inițiale' }).click();
  await expect(activeLabel).toHaveText(original);

  // Delete the new page (two taps): its layout goes with it.
  await page.locator('nav.pages .tabbtn').filter({ hasText: 'Bucătărie' }).click();
  await page.getByRole('button', { name: 'Redenumește pagina: Bucătărie' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Șterge pagina' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Sigur\? Widgeturile rămân/ }).click();
  await expect(page.locator('nav.pages .tabbtn').filter({ hasText: 'Bucătărie' })).toHaveCount(0);
  st = await bootSettings();
  expect(st.page_info).toEqual([]);
  expect(st.layout?.add?.[custom.id]).toBeUndefined();
  await pencil.click();
  await shot(page, info, '24-tabs');
  const tk = await token(request, info);
  expect((await call(request, 'PUT', '/settings', { layout: null }, tk)).status()).toBe(200);
});

test('names: hide a device name and a chart title (edit mode item sheets); hidden names stay struck through in edit mode', async ({ page, request }, info) => {
  const tk = await token(request, info);
  await page.goto('./');
  await home(page);
  const dashData = (await (await request.get('./api/dashboard')).json()) as any;
  const b = dashData.bindings.find((x: any) => x.entity_id === 'sensor.living_temperature' && x.display !== 'chart');
  const name: string = b.label ?? dashData.entities[b.entity_id].name;
  const chip = page.locator(`.chip[data-sort-id="${b.id}"]`);
  await expect(chip.locator('.cap')).toHaveText(name);

  // Edit mode: a tap on the icon opens its sheet with the name switch; the hidden name then shows struck through.
  const pencil = page.locator('.tools button.pen');
  await pencil.click();
  if (isKiosk(info)) await typePin(page, ensureKioskPin());
  await chip.locator('button.ic').click();
  await page.getByRole('dialog').getByRole('switch', { name: `Arată numele: ${name}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Salvează' }).click();
  await expect(chip.locator('.cap.name-off')).toHaveText(name);
  // A chart's pencil opens its editor with the same switch.
  const tile = page.locator('article.tile').filter({ has: page.getByRole('button', { name: /^Editează „/ }) }).first();
  const title = (await tile.locator('h2').textContent())!.trim();
  await tile.getByRole('button', { name: `Editează „${title}”` }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('switch', { name: `Arată numele: ${title}` }).click();
  await dlg.getByRole('button', { name: 'Salvează' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(page.locator(`article.tile[aria-label="${title}"] h2.name-off`)).toHaveCount(1);
  await shot(page, info, '25-names-edit');
  await pencil.click();
  await expect(page.locator('article.tile', { hasText: title })).toHaveCount(0); // the title is gone…
  await expect(page.locator(`article.tile[aria-label="${title}"]`)).toHaveCount(1); // …but the chart keeps its name
  await expect(chip.locator('.cap')).toHaveCount(0);
  await expect(chip.locator('button.ic')).toHaveAttribute('aria-label', new RegExp(name)); // still read out
  await shot(page, info, '25-names-hidden');
  await layoutOk(page);

  // Back to shown for the other specs.
  expect((await call(request, 'PATCH', `/admin/bindings/${b.id}`, { show_name: true }, tk)).status()).toBe(200);
  const tiles = (await (await request.get('./api/stats')).json()) as any;
  for (const x of tiles.tiles) expect((await call(request, 'PATCH', `/admin/bindings/${x.id}`, { show_name: true }, tk)).status()).toBe(200);
});

test('widget pencil: every widget has it in edit mode; page widgets get a title (optional name, shown or hidden), global ones settings + hide', async ({ page, request }, info) => {
  await page.goto('./');
  await page.locator('nav.pages button').filter({ hasText: 'Notițe' }).click();
  const pencil = page.locator('.tools button.pen');
  await pencil.click();
  if (isKiosk(info)) await typePin(page, ensureKioskPin());
  // Global widgets have the same pencil; their sheet has settings and "hide", no title.
  await page.locator('[data-block="clock"]').getByRole('button', { name: /^Editează widget-ul:/ }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByLabel('Nume (gol = cel implicit)')).toHaveCount(0);
  await expect(dlg.getByRole('button', { name: 'Ascunde widget-ul de pe toate paginile' })).toBeVisible();
  await shot(page, info, '27-widget-sheet-clock');
  await dlg.getByRole('button', { name: 'Închide' }).click();
  for (const id of ['weather', 'quote']) await expect(page.locator(`[data-block="${id}"]`).getByRole('button', { name: /^Editează widget-ul:/ })).toHaveCount(1);
  const shop = page.locator('[data-block="notes.shopping"]');
  await shop.getByRole('button', { name: 'Editează widget-ul: Cumpărături' }).click();
  await expect(dlg.getByRole('button', { name: 'Ascunde widget-ul de pe această pagină' })).toBeVisible();
  await dlg.getByLabel('Nume (gol = cel implicit)').fill('Lidl');
  await dlg.getByRole('button', { name: 'Salvează' }).click();
  await expect(shop.locator('h2')).toHaveText('Lidl');

  // Agenda "next up" has no heading of its own: the pencil sits in a title row shown only in edit mode until asked.
  await page.locator('nav.pages button').filter({ hasText: 'Agendă' }).click();
  const next = page.locator('[data-block="agenda.next"]');
  await expect(next.locator('header.bt h2.name-off')).toHaveCount(1);
  await next.getByRole('button', { name: /^Editează widget-ul:/ }).click();
  await dlg.getByRole('switch', { name: 'Arată titlul' }).click();
  await dlg.getByRole('button', { name: 'Salvează' }).click();
  await expect(next.locator('header.bt h2:not(.name-off)')).toHaveCount(1);
  await shot(page, info, '27-titles-edit');
  await pencil.click();
  await expect(next.locator('header.bt h2')).toHaveCount(1); // stays on the wall
  await page.locator('nav.pages button').filter({ hasText: 'Notițe' }).click();
  await expect(page.locator('[data-block="notes.shopping"] h2')).toHaveText('Lidl');
  await layoutOk(page);
  const st = ((await (await request.get('./api/bootstrap')).json()) as any).settings;
  expect(st.block_titles).toEqual([{ id: 'notes.shopping', name: 'Lidl', show: true }, { id: 'agenda.next', name: null, show: true }]);
  const tk = await token(request, info);
  expect((await call(request, 'PUT', '/settings', { block_titles: [] }, tk)).status()).toBe(200);
  await expect(page.locator('[data-block="notes.shopping"] h2')).toContainText('Cumpărături');
});

test('chart period chips, all lights, thermostat presets, plan rooms (lights off with confirmation) and a pulsing door sensor', async ({ page, request }, info) => {
  const tk = await token(request, info);
  const data = (await (await request.get('./api/dashboard')).json()) as any;
  const g = data.groups[0];
  for (const entity_id of ['light.living', 'light.kitchen', 'climate.living']) {
    const r = await call(request, 'POST', '/admin/bindings', { entity_id, group: g.id }, tk);
    expect([201, 409]).toContain(r.status());
  }
  const fresh = (await (await request.get('./api/dashboard')).json()) as any;
  const clim = fresh.bindings.find((b: any) => b.entity_id === 'climate.living' && b.group_id === g.id);
  expect((await call(request, 'PATCH', `/admin/bindings/${clim.id}`, { presets: [19, 21.5] }, tk)).status()).toBe(200);
  const plan = fresh.plans.find((p: any) => p.items.some((i: any) => i.entity_id === 'light.living'));
  const room = await call(request, 'POST', `/admin/plans/${plan.id}/rooms`, { name: 'Living', x: 60, y: 40, w: 40, h: 40, temp_entity: 'sensor.living_temperature' }, tk);
  expect(room.status(), await room.text()).toBe(201);
  const door = await call(request, 'POST', `/admin/plans/${plan.id}/items`, { entity_id: 'binary_sensor.kids_window', kind: 'icon', icon: null, attribute: null, x: 10, y: 80, rotate: 0, tap: 'none', style: 'plain' }, tk);
  expect(door.status(), await door.text()).toBe(201);
  await fakeHa.setState(request, 'light.living', 'on', { friendly_name: 'Lumină living', brightness: 200, supported_color_modes: ['brightness'] });
  await fakeHa.setState(request, 'light.kitchen', 'off', { friendly_name: 'Lumină bucătărie', supported_color_modes: ['brightness'] });
  await fakeHa.setState(request, 'binary_sensor.kids_window', 'on', { friendly_name: 'Geam camera copiilor', device_class: 'window' });
  await fakeHa.reset(request);
  await page.goto('./');
  await home(page);

  // Room: name + temperature inside; a tap asks, "Turn off" turns off only the lit light inside it.
  const r = page.locator('figure.cell .room').filter({ hasText: 'Living' });
  await expect(r).toContainText('21,4°C');
  await expect(page.locator('figure.cell .item.pulse')).toHaveCount(1);
  await r.locator('.rlabel').click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('Sting cele 1 lumini');
  await shot(page, info, '26-room-lights');
  await dlg.getByRole('button', { name: 'Stinge' }).click();
  await expect.poll(async () => (await fakeHa.calls(request)).filter((c) => c.service === 'turn_off').map((c) => c.data.entity_id ?? c.entity_id)).toEqual(['light.living']);

  // All lights: everything off now -> the title button turns them on.
  await fakeHa.reset(request);
  const all = page.locator('.alllights').first();
  const turnOn = (await all.getAttribute('aria-pressed')) === 'false';
  await all.click();
  await expect.poll(async () => (await fakeHa.calls(request)).filter((c) => c.service === (turnOn ? 'turn_on' : 'turn_off')).length).toBeGreaterThanOrEqual(1);
  await expect(all).toHaveAttribute('aria-pressed', turnOn ? 'true' : 'false');

  // Thermostat presets (icon row -> sheet, or the card): one tap sends the temperature at once.
  await fakeHa.reset(request);
  const chip = page.locator('.chips').getByRole('button', { name: /Living.*°|Termostat/ }).first();
  if (await page.locator('.presets button').count() === 0 && (await chip.count())) await chip.click();
  await page.getByRole('button', { name: /21,5/ }).first().click();
  await expect.poll(async () => (await fakeHa.calls(request)).find((c) => c.service === 'set_temperature')?.data.temperature).toBe(21.5);
  if (await page.getByRole('dialog').count()) await page.keyboard.press('Escape').catch(() => {});
  if (await page.getByRole('dialog').count()) await page.getByRole('dialog').getByRole('button', { name: 'Închide' }).click();

  // Chart period: only a label on the wall; it is chosen in the item sheet (edit mode, 03-pages).
  await expect(page.locator('button.per')).toHaveCount(0);
  await layoutOk(page);

  // Clean up for the other specs.
  const rid = ((await room.json()) as any).id;
  expect((await call(request, 'DELETE', `/admin/plans/${plan.id}/rooms/${rid}`, {}, tk)).status()).toBe(200);
  expect((await call(request, 'DELETE', `/admin/plans/${plan.id}/items/${((await door.json()) as any).id}`, {}, tk)).status()).toBe(200);
  expect((await call(request, 'PATCH', `/admin/bindings/${clim.id}`, { presets: null }, tk)).status()).toBe(200);
  await fakeHa.setState(request, 'light.kitchen', 'on', { friendly_name: 'Lumină bucătărie', supported_color_modes: ['brightness'], brightness: 204 });
  await fakeHa.setState(request, 'light.living', 'off', { friendly_name: 'Lumină living', supported_color_modes: ['brightness'], brightness: null });
  if (tk) await call(request, 'POST', '/admin/logout', {}, tk);
});
