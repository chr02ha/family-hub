// Media players (playback, volume, source, radio presets), robot vacuums and cameras (snapshot every 5 s, full screen
// live stream) in device widgets on a custom outdoor page; bonus chores ticked one after the other are all credited;
// the thought of the day fits a 2-row block.
// COMPLIANCE: invented names only; camera pictures are the fake HA's generated gradients.
import { expect, test, type APIRequestContext, type TestInfo } from '@playwright/test';
import { fakeHa } from './fake';
import { call, ensureKioskPin, isKiosk, shot } from './helpers';

async function token(request: APIRequestContext, info: TestInfo): Promise<string | undefined> {
  if (!isKiosk(info)) return undefined;
  const r = await call(request, 'POST', '/admin/login', { pin: ensureKioskPin() });
  return ((await r.json()) as { token: string }).token;
}

test('custom outdoor page: media player, vacuum and cameras in device widgets', async ({ page, request }, info) => {
  const tk = await token(request, info);
  const mk = async (name: string, style: string, entities: string[], display?: string): Promise<number> => {
    const g = (await (await call(request, 'POST', '/admin/groups', { name, style }, tk)).json()) as { id: number };
    for (const entity_id of entities) {
      const r = await call(request, 'POST', '/admin/bindings', { entity_id, group: g.id, ...(display && entity_id.startsWith('sensor.') ? { display } : {}) }, tk);
      expect(r.status(), await r.text()).toBe(201);
    }
    return g.id;
  };
  const cams = await mk('Camere', 'tiles', ['camera.gate', 'camera.garden']);
  const yard = await mk('Curte', 'tiles', ['media_player.kitchen_speaker', 'vacuum.robot', 'switch.garden_lights']);
  const ids = [cams, yard].map((id) => `group:${id}`);
  let r = await call(request, 'PUT', '/settings', { page_info: [{ id: 'p5', name: 'Afară', icon: 'flower' }] }, tk);
  expect(r.ok(), await r.text()).toBeTruthy();
  r = await call(request, 'PUT', '/settings', { layout: { global: {}, pages: {}, off: { home: ids }, add: { p5: ids } } }, tk);
  expect(r.ok(), await r.text()).toBeTruthy();
  await fakeHa.setState(request, 'media_player.kitchen_speaker', 'paused');
  await fakeHa.setState(request, 'vacuum.robot', 'docked');

  try {
    await page.goto('./');
    await page.locator('nav.pages .tabbtn').filter({ hasText: 'Afară' }).click();
    // Cameras: the snapshot is a real image fetched through the backend.
    const snap = page.locator('.cam img').first();
    await expect(snap).toBeVisible();
    await expect.poll(() => snap.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    await shot(page, info, '40-afara');
    await expect(page.getByRole('button', { name: /^Robot aspirator .*deschide comenzile$/ })).toBeVisible();

    // Media: play from the tile, then the sheet: volume, source, radio preset.
    await page.getByRole('button', { name: 'Pornește redarea' }).first().click();
    await expect.poll(async () => (await fakeHa.calls(request)).some((c) => c.service === 'media_play_pause')).toBeTruthy();
    await page.getByRole('button', { name: /^Boxă bucătărie .*deschide comenzile$/ }).click();
    const sheet = page.getByRole('dialog').filter({ has: page.getByRole('slider', { name: 'Volum' }) });
    await expect(sheet).toBeVisible();
    await sheet.getByRole('slider', { name: 'Volum' }).fill('60');
    await expect.poll(async () => (await fakeHa.calls(request)).find((c) => c.service === 'volume_set')?.data.volume_level).toBe(0.6);
    await sheet.getByRole('button', { name: 'Bluetooth' }).click();
    await expect.poll(async () => (await fakeHa.calls(request)).find((c) => c.service === 'select_source')?.data.source).toBe('Bluetooth');
    await sheet.getByRole('button', { name: 'Ascultă Magic FM' }).click();
    await expect.poll(async () => (await fakeHa.calls(request)).find((c) => c.domain === 'music_assistant' && c.service === 'play_media')?.data.media_id).toMatch(/^https:\/\/live\.magicfm\.ro\//);
    await shot(page, info, '41-media-sheet');
    await sheet.getByRole('button', { name: 'Închide' }).click();

    // Vacuum: start from the tile, back to base from the sheet.
    await page.locator('.rich.vac').getByRole('button', { name: 'Pornește' }).click();
    await expect.poll(async () => (await fakeHa.calls(request)).some((c) => c.domain === 'vacuum' && c.service === 'start')).toBeTruthy();
    await page.locator('.rich.vac .main').click();
    const vac = page.getByRole('dialog').filter({ hasText: 'baterie' });
    await expect(vac.locator('.st b')).toHaveText('Curăță');
    await vac.getByRole('button', { name: 'La bază' }).click();
    await expect.poll(async () => (await fakeHa.calls(request)).some((c) => c.service === 'return_to_base')).toBeTruthy();
    // Compact: the commands are icons only, the power is one dropdown.
    await expect(vac.locator('.acts')).toHaveText('');
    const power = vac.getByRole('button', { name: /^Putere:/ });
    // Both projects share the fake HA: pick a value other than the current one.
    const next = (await power.getAttribute('aria-label'))!.includes('Turbo') ? 'Strong' : 'Turbo';
    await power.click();
    await vac.getByRole('option', { name: next }).getByRole('button').click();
    await expect.poll(async () => (await fakeHa.calls(request)).find((c) => c.service === 'set_fan_speed')?.data.fan_speed).toBe(next);
    await shot(page, info, '42-vacuum-sheet');
    await vac.getByRole('button', { name: 'Închide' }).click();

    // Camera full screen: live MJPEG for the camera with a stream.
    await page.getByRole('button', { name: /: deschide camera$/ }).first().click();
    const full = page.locator('.camfull');
    await expect(full.getByText('live')).toBeVisible();
    await expect.poll(() => full.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    await expect(full.locator('img')).toHaveAttribute('src', /\/stream$/);
    await shot(page, info, '43-camera-full');
    // From one camera to the next without closing: the buttons and the arrow keys.
    const first = (await full.getAttribute('aria-label'))!;
    await full.getByRole('button', { name: 'Camerele următoare' }).click();
    await expect(full).not.toHaveAttribute('aria-label', first);
    await page.keyboard.press('ArrowLeft');
    await expect(full).toHaveAttribute('aria-label', first);
    await page.keyboard.press('Escape');
    await expect(full).toHaveCount(0);
  } finally {
    for (const id of [cams, yard]) await call(request, 'DELETE', `/admin/groups/${id}`, undefined, tk);
    await call(request, 'PUT', '/settings', { page_info: [], layout: null }, tk);
    if (tk) await call(request, 'POST', '/admin/logout', {}, tk);
  }
});

test('bonus chores ticked quickly one after the other are all credited', async ({ page, request }, info) => {
  const tk = await token(request, info);
  const fam = (await (await request.get('./api/family')).json()) as { members: Array<{ id: number; name: string; balance: number }> };
  if (fam.members.length === 0) {
    const m = await call(request, 'POST', '/admin/members', { name: 'Radu', role: 'child', age: 10, color: 'c4', avatar: '🐢' }, tk);
    fam.members.push({ ...((await m.json()) as { id: number; name: string }), balance: 0 });
  }
  const who = fam.members[0]!;
  const made: number[] = [];
  for (const title of ['Strânge jucăriile', 'Duce sticlele']) {
    const c = (await (await call(request, 'POST', '/admin/chores', { title, icon: '⭐', points: 2, part_of_day: 'morning', assign_mode: 'any_of', assignees: [who.id] }, tk)).json()) as { id: number };
    made.push(c.id);
  }
  try {
    await page.goto('./');
    await page.locator('nav.pages button').filter({ hasText: 'Familie' }).click();
    const before = who.balance;
    // The second tap lands where the undo toast of the first one shows up: it must not undo it.
    await page.getByRole('button', { name: `${who.name} face: Strânge jucăriile` }).click();
    await page.getByRole('button', { name: `${who.name} face: Duce sticlele` }).click();
    await page.getByRole('status').filter({ hasText: 'Bifat:' }).getByRole('button', { name: 'Anulează' }).click(); // a stray tap right away
    await expect.poll(async () => {
      const f = (await (await request.get('./api/family')).json()) as typeof fam;
      return f.members.find((m) => m.id === who.id)!.balance - before;
    }).toBe(4);
  } finally {
    for (const id of made) await call(request, 'DELETE', `/admin/chores/${id}`, undefined, tk);
    if (tk) await call(request, 'POST', '/admin/logout', {}, tk);
  }
});

test('thought of the day: the whole text fits a 2-row block', async ({ page, request }, info) => {
  const tk = await token(request, info);
  const r = await call(request, 'PUT', '/settings', { quote_enabled: true, layout: { global: { quote: [0, 18, 12, 4] }, pages: {} } }, tk);
  expect(r.ok(), await r.text()).toBeTruthy();
  try {
    await page.goto('./');
    const q = page.locator('figure.quote blockquote');
    await expect(q).not.toBeEmpty();
    await expect.poll(() => q.evaluate((b) => b.scrollHeight - b.clientHeight)).toBeLessThanOrEqual(1);
    await shot(page, info, '44-quote-small');
  } finally {
    await call(request, 'PUT', '/settings', { layout: null }, tk);
    if (tk) await call(request, 'POST', '/admin/logout', {}, tk);
  }
});
