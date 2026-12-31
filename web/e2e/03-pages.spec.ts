// Every page at 1920x1200 (+ the layout check): seeded through the API, then checked in the browser.
// COMPLIANCE: test data is invented first names / nicknames only.
import { expect, test, type APIRequestContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { fakeHa } from './fake';
import { adminSection, adminTab, call, closeSheet, clipped, ensureKioskPin, isKiosk, shot, smallTargets, typePin } from './helpers';

const seeded = new Set<string>();

async function adminToken(request: APIRequestContext, info: TestInfo): Promise<string | undefined> {
  if (!isKiosk(info)) return undefined;
  const r = await call(request, 'POST', '/admin/login', { pin: ensureKioskPin() });
  expect(r.ok(), await r.text()).toBeTruthy();
  return ((await r.json()) as { token: string }).token;
}

/** Once per backend: a family with long-ish names, chores in every group, notes, sensors, calendars. */
async function seed(request: APIRequestContext, info: TestInfo): Promise<void> {
  if (seeded.has(info.project.name)) return;
  const token = await adminToken(request, info);
  const post = async (path: string, data: unknown) => {
    const r = await call(request, 'POST', path, data, token);
    expect(r.ok(), `${path}: ${await r.text()}`).toBeTruthy();
    return r.json();
  };
  const fam = (await (await request.get('./api/family')).json()) as { members: unknown[] };
  if (fam.members.length === 0) {
    const tata = await post('/admin/members', { name: 'Tata', role: 'parent', color: 'c1', avatar: '🦉' });
    await post('/admin/members', { name: 'Mama', role: 'parent', color: 'c2', avatar: '🚀' });
    const ana = await post('/admin/members', { name: 'Ana', role: 'child', age: 9, color: 'c2', avatar: '🦊' });
    const mira = await post('/admin/members', { name: 'Mirabela', role: 'child', age: 6, color: 'c3', avatar: '🐸' });
    await post('/admin/chores', { title: 'Fă patul', icon: '🛏️', points: 2, part_of_day: 'morning', assign_mode: 'each_of', assignees: [ana.id, mira.id] });
    await post('/admin/chores', { title: 'Teme pentru școală', icon: '📚', points: 5, part_of_day: 'afternoon', assign_mode: 'single', assignees: [ana.id], requires_approval: true });
    await post('/admin/chores', { title: 'Hrănește pisica înainte de cină', icon: '🐱', points: 2, part_of_day: 'evening', assign_mode: 'rotation', rotation_period: 'daily', assignees: [ana.id, mira.id] });
    await post('/admin/chores', { title: 'Duce gunoiul', icon: '🗑️', points: 3, part_of_day: 'evening', assign_mode: 'any_of', assignees: [tata.id, ana.id] });
    await post('/admin/chores', { title: 'Udă florile', icon: '🪴', points: 1, part_of_day: 'evening', assign_mode: 'single', assignees: [tata.id] });
    await post('/admin/rewards', { member_id: ana.id, title: 'Seară de film', icon: '🎬', cost: 20 });
    // Notes are HA To-do items: both backends share the fake HA's lists, so seed them only once.
    // The pin is local to each backend: pin the note there.
    let notes = (await (await request.get('./api/notes')).json()) as { notes: Array<{ id: string; text: string }>; lists: { notes: string | null } };
    for (let i = 0; i < 50 && !notes.lists.notes; i++) {
      await new Promise((r) => setTimeout(r, 100)); // the backend creates the notes list in HA at start
      notes = (await (await request.get('./api/notes')).json()) as typeof notes;
    }
    if (notes.notes.length === 0) {
      for (const text of ['Lapte', 'Pâine integrală', 'Mere', 'Detergent de vase']) await post('/admin/notes', { kind: 'shopping', text });
      await post('/admin/notes', { kind: 'note', text: 'Joi vine instalatorul la 10', pinned: true });
      await post('/admin/notes', { kind: 'note', text: 'Ana are serbare vineri' });
      await post('/admin/notes', { kind: 'note', text: 'Sună la medic pentru programare' });
    } else {
      const fitter = notes.notes.find((n) => n.text.startsWith('Joi vine'));
      if (fitter) expect((await call(request, 'PATCH', `/admin/notes/${fitter.id}`, { pinned: true }, token)).ok()).toBeTruthy();
    }
    // The next Christmas: a fixed date drops off the agenda once it has passed.
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest' }).format(new Date());
    const year = Number(today.slice(0, 4)) + (today.slice(5) > '12-25' ? 1 : 0);
    await post('/admin/countdowns', { title: 'Crăciun', icon: '🎄', date: `${year}-12-25` });
    // Sensor charts are items of a device widget of their own (the first widget = the devices, made by 02-home or here).
    expect([201, 409]).toContain((await call(request, 'POST', '/admin/bindings', { entity_id: 'light.living' }, token)).status());
    const charts = (await (await call(request, 'POST', '/admin/groups', {}, token)).json()) as { id: number };
    for (const entity_id of ['sensor.living_temperature', 'sensor.energy_today', 'sensor.washer_power']) await post('/admin/bindings', { entity_id, group: charts.id, display: 'chart' });
    await post('/admin/alert-rules', { entity_id: 'binary_sensor.kids_window', condition: 'state', value: 'on', for_minutes: 0, message: 'Geamul din camera copiilor e deschis', severity: 'warning', auto_dismiss: true, show_on_frame: true, active: true });
    const r = await call(request, 'PUT', '/admin/calendars', { links: [{ entity_id: 'calendar.family' }, { entity_id: 'calendar.ana', member_id: ana.id }] }, token);
    expect(r.ok(), await r.text()).toBeTruthy();
  }
  // ~8 devices for the layout check (409 = already bound by 02-home).
  for (const entity_id of ['light.living', 'light.kitchen', 'light.bedroom', 'switch.coffee', 'climate.living', 'scene.leaving', 'scene.goodnight']) {
    const r = await call(request, 'POST', '/admin/bindings', { entity_id }, token);
    expect([201, 409], await r.text()).toContain(r.status());
  }
  if (token) await call(request, 'POST', '/admin/logout', {}, token);
  seeded.add(info.project.name);
}

async function goTo(page: Page, label: string): Promise<void> {
  await page.locator('nav.pages button').filter({ hasText: label }).click();
  // Later parts of the day fold into one row; open them so specs do not depend on the time of day.
  if (label === 'Familie') {
    await page.locator('.cardwrap').first().waitFor();
    const shut = page.locator('.fold.shut');
    while ((await shut.count()) > 0) await shut.first().click();
  }
}

/** Layout check: no page scroll, nothing clipped, targets >= 44 px. */
async function layoutOk(page: Page): Promise<void> {
  const scroll = await page.evaluate(() => ({ w: document.documentElement.scrollWidth - innerWidth, h: document.documentElement.scrollHeight - innerHeight }));
  expect(scroll, 'page scroll').toEqual({ w: 0, h: 0 });
  expect(await clipped(page), 'clipped content').toEqual([]);
  expect(await smallTargets(page), 'touch targets < 44 px').toEqual([]);
}

test.beforeEach(async ({ request }, info) => {
  await seed(request, info);
});

for (const [label, name] of [['Familie', 'family'], ['Agendă', 'agenda'], ['Notițe', 'notes'], ['Casă', 'home']] as const) {
  test(`page ${name}: renders at 1920x1200 without scroll, clipping or small targets`, async ({ page }, info) => {
    await page.goto('./');
    await goTo(page, label);
    await page.waitForLoadState('networkidle');
    await layoutOk(page);
    await shot(page, info, `10-${name}`);
  });
}

test('family: a tick marks the chore done; approval chores wait with an hourglass', async ({ page }, info) => {
  await page.goto('./');
  await goTo(page, 'Familie');
  const bed = page.getByRole('button', { name: /Fă patul/ }).first();
  await bed.click();
  await expect(bed).toHaveClass(/done/);
  const homework = page.getByRole('button', { name: /Teme pentru școală/ });
  await homework.click();
  await expect(homework).toHaveClass(/pending/);
  await shot(page, info, '11-family-ticked');
});

test('family: undo toast after a tick; tap on points opens the history (rewards, last points); week dots', async ({ page }, info) => {
  await page.goto('./');
  await goTo(page, 'Familie');
  const chore = page.getByRole('button', { name: /: de făcut\. Atinge când e gata\.$/ }).first();
  const label = (await chore.getAttribute('aria-label')) ?? '';
  await chore.click();
  const toast = page.getByRole('status').filter({ hasText: 'Bifat:' });
  await expect(toast).toBeVisible();
  await page.waitForTimeout(1300); // taps in the first 1.2 s are ignored (a fast next tap must not undo)
  await toast.getByRole('button', { name: 'Anulează' }).click();
  await expect(page.getByRole('button', { name: label, exact: true }).first()).toBeVisible();
  await expect(toast).toHaveCount(0);

  // Points history: Ana has points from earlier ticks (the seed), a reward and the 7 week dots.
  const card = page.locator('.cardwrap').filter({ hasText: 'Ana' });
  await expect(card.locator('.week i')).toHaveCount(7);
  await card.locator('button.points').click();
  const sheet = page.getByRole('dialog', { name: 'Punctele lui Ana' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText('Ultimele puncte')).toBeVisible();
  await shot(page, info, '11-family-history');
  await sheet.getByRole('button', { name: 'Închide' }).click();
  await expect(sheet).toHaveCount(0);
});

test('edit mode: pencil turns red, drag handles appear, notes get tools', async ({ page }, info) => {
  await page.goto('./');
  await goTo(page, 'Notițe');
  const pencil = page.locator('.tools button.pen');
  await pencil.click();
  if (isKiosk(info)) await typePin(page, ensureKioskPin());
  await expect(pencil).toHaveAttribute('aria-pressed', 'true');
  // Red (--danger) while editing is allowed; resolve the token through a probe element.
  const danger = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('span'));
    probe.style.color = 'var(--danger)';
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  });
  await expect(pencil).toHaveCSS('background-color', danger); // filled red button (visible from across the room)
  await expect(page.locator('[data-sort-handle]').first()).toBeVisible();
  await layoutOk(page);
  await shot(page, info, '12-notes-edit');
  for (const [label, name] of [['Familie', 'family'], ['Casă', 'home']] as const) {
    await goTo(page, label);
    await expect(page.locator('[data-sort-handle]').first()).toBeVisible();
    await layoutOk(page);
    await shot(page, info, `12-${name}-edit`);
  }
  await pencil.click();
  await expect(pencil).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-sort-handle]')).toHaveCount(0);
});

test('agenda: every member has a column; add icons only in edit mode; an event can also count down (same event)', async ({ page }, info) => {
  await page.goto('./');
  await goTo(page, 'Agendă');
  for (const name of ['Tata', 'Mama', 'Ana', 'Mirabela', 'Familia']) await expect(page.locator('.cols h2').filter({ hasText: name })).toHaveCount(1);

  const addEvent = page.locator('.side').getByRole('button', { name: 'Eveniment nou' });
  await expect(addEvent).toHaveCount(0); // hidden until edit mode
  await page.locator('.tools button.pen').click();
  if (isKiosk(info)) await typePin(page, ensureKioskPin());
  await expect(page.locator('.side').getByRole('button', { name: 'Adaugă numărătoare' })).toBeVisible();
  await addEvent.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Eveniment nou' })).toBeVisible();
  // Mirabela has no calendar of her own: still offered (the shared calendar takes it, tagged).
  for (const name of ['Familia', 'Tata', 'Mama', 'Ana', 'Mirabela']) await expect(dialog.getByRole('button', { name: new RegExp(name) })).toBeEnabled();
  const title = `Dentist ${info.project.name}`; // one fake HA serves both projects
  await dialog.locator('input[maxlength="100"]').fill(title);
  await dialog.getByRole('button', { name: /Mirabela/ }).click();
  // Touch pickers (no native date input: it showed US dates on the wall). Tomorrow 18:00-19:00: moving the
  // start moves the end with it (same length); the time is shown in the family's 24 h clock.
  const startDay = dialog.getByRole('group', { name: 'Începe' }).first();
  const endDay = dialog.getByRole('group', { name: 'Se termină' }).first();
  await startDay.getByRole('button', { name: 'Mâine' }).click();
  await expect(endDay.getByRole('button', { name: 'Mâine' })).toHaveAttribute('aria-pressed', 'true');
  const startTime = dialog.getByRole('group', { name: 'Începe' }).nth(1);
  const endTime = dialog.getByRole('group', { name: 'Se termină' }).nth(1);
  await startTime.getByRole('button', { name: 'O oră mai târziu' }).click();
  await expect(startTime.locator('output')).toHaveText('19:00');
  await expect(endTime.locator('output')).toHaveText('20:00');
  await startTime.getByRole('button', { name: 'O oră mai devreme' }).click();
  await expect(endTime.locator('output')).toHaveText('19:00');
  await endTime.getByRole('button', { name: 'O oră mai devreme' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible(); // end = start: refused before saving
  await expect(dialog.getByRole('button', { name: 'Salvează' })).toBeDisabled();
  await endTime.getByRole('button', { name: 'O oră mai târziu' }).click();
  await startDay.getByRole('button', { name: /^(?!Azi|Mâine)/ }).nth(0).click(); // "other day" opens the month
  await expect(startDay.getByRole('button', { name: 'Luna următoare' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Secunde' }).click();
  await shot(page, info, '14-event-form');
  await dialog.getByRole('button', { name: 'Salvează' }).click();
  await expect(dialog).toHaveCount(0);

  await expect(page.locator('.col').filter({ has: page.locator('h2', { hasText: 'Mirabela' }) }).getByText(title)).toBeVisible();
  const count = page.locator('.side .count').filter({ hasText: title });
  await expect(count).toBeVisible();
  const first = await count.textContent();
  await expect.poll(() => count.textContent(), { timeout: 4000 }).not.toBe(first); // ticks every second
  await layoutOk(page);
  await shot(page, info, '14-agenda-event');
  // It is the event itself: tapping the countdown opens that event, and nothing was copied into countdowns.
  await count.click();
  await expect(dialog.getByRole('heading', { name: title })).toBeVisible();
  await closeSheet(page);

  // Edit mode on: a stored countdown opens for editing; switch the Christmas one to hours.
  await page.locator('.side .count').filter({ hasText: 'Crăciun' }).click();
  await dialog.getByRole('button', { name: 'Ore', exact: true }).click();
  await dialog.getByRole('button', { name: 'Salvează' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.side .count').filter({ hasText: 'Crăciun' })).toContainText('h');

  // Columns per day (shared setting, chosen in edit mode): 7 days, tomorrow holds the dentist with the avatar.
  await page.getByRole('group', { name: 'Coloane' }).getByRole('button', { name: 'Pe zile' }).click();
  await expect(page.locator('.cols.week .col')).toHaveCount(7);
  await expect(page.locator('.cols.week .col').nth(1).getByText(title)).toBeVisible();
  await shot(page, info, '14-agenda-week');
  await page.getByRole('group', { name: 'Coloane' }).getByRole('button', { name: 'Pe membri' }).click();
  await expect(page.locator('.cols.week')).toHaveCount(0);
  await page.locator('.tools button.pen').click(); // Done
});

test('colour bulb: the dimmer sheet offers colours and sends rgb_color', async ({ page, request }, info) => {
  await fakeHa.setState(request, 'light.bedroom', 'off', { friendly_name: 'Lumină dormitor', supported_color_modes: ['color_temp', 'hs'], brightness: null, rgb_color: null, min_color_temp_kelvin: 2200, max_color_temp_kelvin: 6500, color_temp_kelvin: null, color_mode: null });
  await page.goto('./');
  await goTo(page, 'Casă');
  const bed = page.locator('.tile').filter({ hasText: 'Lumină dormitor' });
  await bed.getByRole('button', { name: 'Luminozitate' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Culoarea rgb(40, 90, 255)' }).click();
  await expect.poll(async () => (await fakeHa.calls(request)).some((c) => c.entity_id === 'light.bedroom' && JSON.stringify(c.data.rgb_color) === '[40,90,255]')).toBe(true);
  await expect(dialog.getByRole('button', { name: 'Culoarea rgb(40, 90, 255)' })).toHaveAttribute('aria-pressed', 'true');
  await shot(page, info, '15-colour');
  // Warm / cool white: presets over the light's own range + a warm → cool slider.
  await dialog.getByRole('button', { name: 'Alb de 2200 K' }).click();
  await expect.poll(async () => (await fakeHa.calls(request)).some((c) => c.entity_id === 'light.bedroom' && c.data.color_temp_kelvin === 2200)).toBe(true);
  await expect(dialog.getByRole('button', { name: 'Alb de 2200 K' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('button', { name: 'Culoarea rgb(40, 90, 255)' })).toHaveAttribute('aria-pressed', 'false');
  const slider = dialog.getByRole('slider', { name: 'Alb cald – alb rece' });
  await slider.fill('6500');
  await expect.poll(async () => (await fakeHa.calls(request)).some((c) => c.entity_id === 'light.bedroom' && c.data.color_temp_kelvin === 6500)).toBe(true);
  await shot(page, info, '15-white');
  await closeSheet(page);
  // Plain dimmable lights get no colour and no white section.
  await page.locator('.tile').filter({ hasText: 'Lumină living' }).getByRole('button', { name: 'Luminozitate' }).click();
  await expect(dialog.getByText('Culoare', { exact: true })).toHaveCount(0);
  await expect(dialog.getByText('Alb', { exact: true })).toHaveCount(0);
  await closeSheet(page);
});

test('device widget: "+" in edit mode adds from HA (search, filters, hidden never offered); the item pencil edits and removes', async ({ page, request }, info) => {
  await seed(request, info);
  await page.goto('./');
  await goTo(page, 'Casă');
  const pencil = page.locator('.tools button.pen');
  await pencil.click();
  if (isKiosk(info)) await typePin(page, ensureKioskPin());
  const charts = page.locator('section.group').filter({ has: page.locator('article.tile') }).first();
  await charts.getByRole('button', { name: /^Adaugă în „/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('searchbox')).toBeVisible();
  await expect(dialog.getByText('Espressor Linkquality')).toHaveCount(0); // diagnostic: never offered
  await expect(dialog.getByText('Ușa de la intrare')).toHaveCount(0); // locks: never
  await dialog.getByRole('searchbox').fill('umiditate dorm');
  const row = dialog.locator('li').filter({ hasText: 'Umiditate dormitor' });
  await expect(dialog.locator('li')).toHaveCount(1);
  await expect(row).not.toContainText('sensor.bedroom_humidity'); // no technical id unless two sensors share a name
  await row.getByRole('button', { name: /Adaugă/ }).click();
  await expect(row.getByRole('button')).toHaveAttribute('aria-pressed', 'true');
  expect(await smallTargets(page), 'touch targets < 44 px').toEqual([]);
  await shot(page, info, '03-widget-picker');
  await dialog.getByRole('button', { name: 'Gata' }).click();
  // A widget with only charts adds sensors as charts.
  const tile = charts.locator('article.tile').filter({ hasText: 'Umiditate dormitor' });
  await expect(tile).toHaveCount(1);
  await shot(page, info, '03-widget-added');
  // The item pencil: switch to a value, then remove it (two taps).
  await tile.getByRole('button', { name: 'Editează „Umiditate dormitor”' }).click();
  await expect(dialog.getByRole('radio', { name: 'Grafic', exact: true })).toHaveAttribute('aria-checked', 'true');
  // The period is chosen here, in edit mode (not on the chart itself).
  await dialog.getByRole('button', { name: /^Perioada graficului:/ }).click();
  await dialog.getByRole('option', { name: '1 h' }).click();
  await dialog.getByRole('button', { name: 'Salvează' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(tile.locator('.per')).toHaveText('1 h');
  await expect(tile.locator('button.per')).toHaveCount(0);
  await tile.getByRole('button', { name: 'Editează „Umiditate dormitor”' }).click();
  await dialog.getByRole('button', { name: 'Scoate din widget' }).click();
  await dialog.getByRole('button', { name: 'Sigur? Apasă din nou' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(tile).toHaveCount(0);
  await pencil.click();
});

test('scrolling: no scrollbars anywhere, an overflowing list still scrolls', async ({ page }) => {
  await page.goto('./');
  const widths = await page.evaluate(() => [...document.querySelectorAll('*')].filter((el) => getComputedStyle(el).scrollbarWidth !== 'none').length);
  expect(widths).toBe(0);
  // Every block of the grid scrolls by swipe when its content does not fit (the tab bar may overflow its block instead).
  expect(await page.evaluate(() => [...document.querySelectorAll('[data-block]:not([data-block="nav"]) > .body')].every((el) => getComputedStyle(el).overflowY === 'auto'))).toBe(true);
});

test('kiosk keyboard: types Romanian diacritics into a new shopping item', async ({ page }, info) => {
  test.skip(!isKiosk(info), 'the on-screen keyboard exists only on the wall');
  await page.goto('./');
  await goTo(page, 'Notițe');
  await page.locator('.tools button.pen').click();
  await typePin(page, ensureKioskPin());
  await page.getByRole('button', { name: /Adaugă/ }).first().click();
  const kb = page.getByRole('group', { name: 'Tastatură pe ecran' });
  await expect(kb).toBeVisible();
  await shot(page, info, '13-keyboard');
  // Empty field: one-shot auto capital, so the first key reads 'Ț'.
  for (const k of ['Ț', 'u', 'i', 'c', 'ă']) await kb.getByRole('button', { name: k, exact: true }).click();
  await expect(page.locator('input:focus, textarea:focus')).toHaveValue('Țuică');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Țuică')).toBeVisible();
  await page.locator('.tools button.pen').click();
});

test('notes come from HA To-do lists: an item added in the HA app shows up live; ticks go to HA', async ({ page, request }) => {
  await page.goto('./');
  await goTo(page, 'Notițe');
  const item = `Cafea ${Date.now() % 100000}`;
  await fakeHa.addTodo(request, 'todo.shopping_list', item);
  const row = page.getByRole('button', { name: item });
  await expect(row).toBeVisible(); // pushed by HA (todo/item/subscribe) -> SSE, no reload
  await row.click();
  await expect.poll(async () => (await fakeHa.todos(request))['todo.shopping_list']!.find((i) => i.summary === item)?.status).toBe('completed');
  expect(Object.keys(await fakeHa.todos(request))).toContain('todo.notite'); // created by the backend at start
});

test('notes: a post-it "until" day shows on the note; a ticked shopping item is offered again when adding', async ({ page, request }, info) => {
  await page.goto('./');
  await goTo(page, 'Notițe');
  const text = `Termen ${info.project.name} ${Date.now() % 100000}`;
  await fakeHa.addTodo(request, 'todo.notite', text);
  const bought = `Iaurt ${info.project.name} ${Date.now() % 100000}`;
  await fakeHa.addTodo(request, 'todo.shopping_list', bought);
  const row = page.locator('.row', { hasText: bought });
  await row.locator('button.item').click(); // ticked by anyone at the wall
  await expect(row.locator('button.item')).toHaveAttribute('aria-pressed', 'true');

  const pencil = page.locator('.tools button.pen');
  await pencil.click();
  if (isKiosk(info)) await typePin(page, ensureKioskPin());
  // post-it: "until" -> today chip -> save -> "today" on the note
  const note = page.locator('.postit', { hasText: text });
  await note.locator('.ptext').click();
  const ed = page.locator('.postit.editing');
  await ed.getByRole('button', { name: 'Până la', exact: true }).click();
  await ed.getByRole('button', { name: 'Salvează' }).click();
  await expect(page.locator('.postit', { hasText: text }).locator('.duebadge')).toHaveText('azi');

  // shopping: "+ Add" offers the ticked item; a tap puts it back (unticked), no duplicate
  await page.locator('section', { has: page.locator('.list') }).first().getByRole('button', { name: /Adaugă$/ }).first().click();
  const chip = page.getByRole('button', { name: `Pune din nou pe listă: ${bought}` });
  await expect(chip).toBeVisible();
  await shot(page, info, '12-notes-suggest');
  await chip.click();
  await expect(page.locator('.row', { hasText: bought }).locator('button.item')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.row', { hasText: bought })).toHaveCount(1);
  await pencil.click();
});

/** Waits until a note has stopped moving: places are saved and the list re-laid out after the look is stored. */
async function steady(note: Locator): Promise<void> {
  let last = '';
  await expect.poll(async () => {
    const now = JSON.stringify(await note.boundingBox());
    const same = now === last;
    last = now;
    return same;
  }, { intervals: [300] }).toBe(true);
}

/**
 * Deletes a post-it through its editor (two taps). The board can re-render under the pointer while earlier changes
 * arrive, closing or moving the editor, so start over until the server no longer has the note.
 */
async function deleteNote(page: Page, request: APIRequestContext, note: Locator, text: string): Promise<void> {
  // Asked from the server: in the editor the text sits in a textarea, so the note locator does not match it.
  const stored = async (): Promise<boolean> => ((await (await request.get('./api/notes')).json()).notes as Array<{ text: string }>).some((n) => n.text === text);
  const editor = page.locator('.postit.editing');
  await expect(async () => {
    if (await stored()) {
      if (!(await editor.count())) {
        await steady(note);
        await note.locator('button.ptext').click({ timeout: 2000 });
      }
      const del = editor.getByRole('button', { name: 'Șterge' });
      await del.click({ timeout: 2000 });
      if (await stored()) await del.click({ timeout: 2000 });
    }
    await expect.poll(stored, { timeout: 2000 }).toBe(false);
  }).toPass({ timeout: 20_000 });
  await expect(note).toHaveCount(0);
}

test('post-its: resize down to what the text needs (drag + arrow keys); tap opens colour, fold, pin, delete', async ({ page, request }, info) => {
  test.slow(); // several round trips through the board
  await page.goto('./');
  await goTo(page, 'Notițe');
  const text = `Bilet ${info.project.name} ${Date.now() % 100000}`;
  await fakeHa.addTodo(request, 'todo.notite', text);
  const note = page.locator('.postit', { hasText: text });
  await expect(note).toBeVisible();
  // colour, fold and size only (the place is checked in the next test)
  const look = async () => {
    const l = ((await (await request.get('./api/notes')).json()).notes as Array<{ text: string; look: Record<string, unknown> }>).find((n) => n.text === text)?.look;
    return l && { color: l.color, fold: l.fold, w: l.w, h: l.h };
  };
  expect(await look()).toEqual({ color: null, fold: null, w: null, h: null }); // default size
  const pencil = page.locator('.tools button.pen');
  await pencil.click();
  if (isKiosk(info)) await typePin(page, ensureKioskPin());
  const handle = note.locator('.presize');
  await handle.scrollIntoViewIfNeeded();
  // keyboard: one step wider, then one taller (default 6 x 6 steps)
  await handle.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(look).toEqual({ color: null, fold: null, w: 7, h: 6 });
  await page.keyboard.press('ArrowDown');
  await expect.poll(look).toEqual({ color: null, fold: null, w: 7, h: 7 });
  // drag the corner onto the top-left: the note stops where the text still fits (and never below 2 steps)
  // The place is stored after the size: measure only once the note has its stored place and has stopped moving.
  await expect.poll(async () => ((await (await request.get('./api/notes')).json()).notes as Array<{ text: string; look: { x: number | null } }>).find((n) => n.text === text)?.look?.x ?? null).not.toBeNull();
  await note.scrollIntoViewIfNeeded();
  await steady(note);
  const before = (await note.boundingBox())!;
  const hb = (await handle.boundingBox())!;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + 5, before.y + 5, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => {
    const size = (await look()) as { w: number; h: number };
    return size.w * size.h;
  }).toBeLessThan(49);
  const small = (await look()) as { w: number; h: number };
  expect(small.w).toBeGreaterThanOrEqual(2);
  expect(small.h).toBeGreaterThanOrEqual(2);
  const after = (await note.boundingBox())!;
  expect(after.width * after.height).toBeLessThan((before.width * before.height) / 2);
  const fit = async () => note.locator('.ptext').evaluate((p) => p.scrollHeight <= p.clientHeight + 1 && p.scrollWidth <= p.clientWidth + 1);
  expect(await fit()).toBe(true);
  // one step smaller than that is refused with the keys
  await handle.focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(300);
  const tight = (await look()) as { w: number; h: number };
  expect(tight.w * tight.h).toBeGreaterThanOrEqual(4);
  expect(await fit()).toBe(true);
  await layoutOk(page);
  await shot(page, info, '12-notes-resized');
  // tap the note: colour + fold in its editor
  await note.locator('button.ptext').click();
  const editor = page.locator('.postit.editing');
  await editor.getByRole('button', { name: 'Lila' }).click();
  const fold = editor.getByRole('button', { name: 'Îndoitură' });
  const was = (await fold.getAttribute('aria-pressed')) === 'true';
  await fold.click();
  await shot(page, info, '12-notes-look');
  await editor.getByRole('button', { name: 'Salvează' }).click();
  await expect.poll(look).toEqual({ ...tight, color: 6, fold: !was });
  await expect(note).toHaveClass(/c6/);
  await expect(note).toHaveClass(was ? /^(?!.*\bfold\b)/ : /\bfold\b/);
  // delete lives in the editor too (two taps)
  await deleteNote(page, request, note, text);
  await pencil.click();
});

test('post-its move freely (drag + arrow keys): the others step aside, never overlap, holes are filled', async ({ page, request }, info) => {
  test.slow(); // several round trips through the board
  await page.goto('./');
  await goTo(page, 'Notițe');
  const tag = `${info.project.name} ${Date.now() % 100000}`;
  const texts = [`Unu ${tag}`, `Doi ${tag}`, `Trei ${tag}`];
  for (const x of texts) await fakeHa.addTodo(request, 'todo.notite', x);
  const notes = texts.map((x) => page.locator('.postit', { hasText: x }));
  for (const n of notes) await expect(n).toBeVisible();
  const pencil = page.locator('.tools button.pen');
  await pencil.click();
  if (isKiosk(info)) await typePin(page, ensureKioskPin());
  const place = async (x: string) => {
    const l = ((await (await request.get('./api/notes')).json()).notes as Array<{ text: string; look: { x: number | null; y: number | null } }>).find((n) => n.text === x)?.look;
    return l && { x: l.x, y: l.y };
  };
  // drag the last one onto the top-left corner of the block
  const list = page.locator('.postits');
  await list.evaluate((u) => (u.scrollTop = 0));
  const lb = (await list.boundingBox())!;
  const last = notes[2]!;
  await last.scrollIntoViewIfNeeded();
  const grip = last.locator('.phandle');
  const nb = (await last.boundingBox())!;
  const gb = (await grip.boundingBox())!;
  await page.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2);
  await page.mouse.down();
  // the grip sits at the note's top right: keep that offset so the note's top-left lands on the block's top-left
  const ox = gb.x + gb.width / 2 - nb.x;
  const oy = gb.y + gb.height / 2 - nb.y;
  await list.evaluate((u) => (u.scrollTop = 0));
  await page.mouse.move(lb.x + ox + 4, lb.y + oy + 4, { steps: 15 });
  await page.mouse.up();
  await expect.poll(() => place(texts[2]!)).toEqual({ x: 0, y: 0 });
  // every note has a place now (stored), none overlaps, and HA keeps the reading order (the moved one first)
  const boxes = await page.locator('.postit').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i]!, b = boxes[j]!;
    const overlap = a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
    expect(overlap, `notes ${i} and ${j} overlap`).toBe(false);
  }
  for (const x of texts) expect((await place(x))?.x).not.toBeNull();
  await expect.poll(async () => ((await (await request.get('./api/notes')).json()).notes as Array<{ kind: string; text: string }>).filter((n) => n.kind === 'note')[0]?.text).toBe(texts[2]);
  await layoutOk(page);
  await shot(page, info, '12-notes-moved');
  // arrow keys: down = below the note under it (notes rise by themselves, so the one under it takes the top)
  await grip.focus();
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await place(texts[2]!))?.y).toBeGreaterThan(0);
  // gravity: no note floats with a hole above it (each touches the top or a note above it)
  const rects = await page.locator('.postit').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, w: r.width, b: r.bottom })));
  const top = Math.min(...rects.map((r) => r.y));
  for (const r of rects) {
    if (r.y - top < 2) continue;
    const above = rects.filter((o) => o.x < r.x + r.w - 1 && r.x < o.x + o.w - 1 && o.b <= r.y + 1);
    expect(above.length, 'a note floats with a hole above it').toBeGreaterThan(0);
    expect(Math.min(...above.map((o) => r.y - o.b))).toBeLessThan(40); // the step gap only (1.2rem = 19 px)
  }
  // clean up (later screenshots compare the Notes page): delete the three notes in their editor (two taps)
  for (const [i, n] of notes.entries()) await deleteNote(page, request, n, texts[i]!);
  await pencil.click();
});

test('Admin → System: download a backup, change something, restore it (page reloads with the old data)', async ({ page }, info) => {
  await page.goto('./');
  await page.locator('.tools button').first().click();
  if (isKiosk(info)) {
    await typePin(page, ensureKioskPin());
    // the wall only explains where backups are made (no personal-data file left on the kiosk)
    await adminTab(page, /Sistem/);
    await adminSection(page, 'Backup și restaurare');
    await expect(page.getByText('Backup-ul se face din Home Assistant')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Descarcă backup' })).toHaveCount(0);
    await closeSheet(page);
    return;
  }
  const palette = ((await (await page.request.get('./api/bootstrap')).json()) as { settings: { palette: string } }).settings.palette;
  await adminTab(page, /Sistem/);
  await adminSection(page, 'Backup și restaurare');
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descarcă backup' }).click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/^family-hub-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const path = info.outputPath('backup.json');
  await file.saveAs(path);
  await shot(page, info, '15-backup');
  // change the palette, then restore the file
  const other = palette === 'contrast' ? 'Noapte' : 'Contrast mare';
  await adminTab(page, /^Ecran$/);
  await page.getByRole('button', { name: /^Temă:/ }).click(); // a dropdown
  await page.getByRole('option', { name: other, exact: true }).getByRole('button').click();
  await expect.poll(async () => ((await (await page.request.get('./api/bootstrap')).json()) as { settings: { palette: string } }).settings.palette).not.toBe(palette);
  await adminTab(page, /Sistem/);
  await adminSection(page, 'Backup și restaurare');
  await page.locator('input[type=file]').setInputFiles(path);
  await expect(page.getByText(/^Backup din /)).toBeVisible();
  const go = page.getByRole('button', { name: 'Înlocuiește tot cu acest backup' });
  await go.click();
  await page.getByRole('button', { name: 'Sigur? Datele de acum se înlocuiesc' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Restaurat' })).toBeVisible();
  await page.waitForEvent('load');
  await expect.poll(async () => ((await (await page.request.get('./api/bootstrap')).json()) as { settings: { palette: string } }).settings.palette).toBe(palette);
  await expect(page.locator('html')).toHaveAttribute('data-palette', palette);
});

test('photo frame: starts after the idle time, shows the overlay, a touch returns to the dashboard', async ({ page }, info) => {
  test.skip(!isKiosk(info), 'the frame runs only on the wall');
  const frameIdle = ((await (await page.request.get('./api/bootstrap')).json()) as { settings: { frame_idle_minutes: number } }).settings.frame_idle_minutes;
  await page.clock.install();
  await page.goto('./');
  await page.clock.fastForward(`${String(frameIdle + 1).padStart(2, '0')}:05`);
  const frame = page.locator('.frame');
  await expect(frame).toBeVisible({ timeout: 10_000 });
  await expect(frame.locator('img')).toBeVisible({ timeout: 10_000 });
  await shot(page, info, '14-frame');
  // A touch shows the band (next photo / back), which hides again after 3 s.
  await frame.click({ position: { x: 900, y: 600 } });
  const band = frame.getByRole('toolbar');
  await expect(band.getByRole('button', { name: 'Poza următoare' })).toBeVisible();
  await shot(page, info, '14-frame-band');
  await band.getByRole('button', { name: 'Înapoi la panou' }).click();
  await expect(frame).toHaveCount(0);
});

test('phone (Ingress, 390x844): one column, bottom navigation, no sideways scroll, targets >= 44 px', async ({ page }, info) => {
  test.skip(isKiosk(info), 'phones reach the app through Ingress');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  const nav = page.locator('nav.pages');
  const tabs = nav.locator('button.tabbtn');
  await expect(tabs).toHaveCount(4);
  await expect.poll(() => nav.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  for (const tab of await tabs.all()) {
    await expect(tab).toHaveAttribute('aria-label', /.+/);
    await expect(tab.locator('.pi')).toBeVisible();
    await expect(tab.locator('.label')).toBeHidden();
  }
  for (const [label, name] of [['Familie', 'family'], ['Agendă', 'agenda'], ['Notițe', 'notes'], ['Casă', 'home']] as const) {
    await goTo(page, label);
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name}: sideways scroll`).toBe(0);
    expect(await smallTargets(page), `${name}: touch targets`).toEqual([]);
    await page.screenshot({ path: `e2e/screenshots/${info.project.name}-15-phone-${name}.png`, fullPage: true });
  }
});
