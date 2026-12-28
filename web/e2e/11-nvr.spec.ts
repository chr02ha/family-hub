// NVR view: a camera button right after the photo frame; cameras chosen in Admin → Home;
// 1 / 2 / 4 / 6 / 8 per screen; next / previous when not all fit; tap one = alone, "Grid" back.
import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { fakeHa } from './fake';
import { adminSection, adminTab, axeSerious, call, clipped, closeSheet, ensureKioskPin, isKiosk, openAdmin, shot, smallTargets } from './helpers';

const CAMS = ['camera.gate', 'camera.garden', 'camera.driveway', 'camera.backyard', 'camera.entrance', 'camera.garage', 'camera.living_room', 'camera.kids_room', 'camera.robot_map'];

async function setCams(request: APIRequestContext, info: TestInfo, ids: string[], more: Record<string, unknown> = {}): Promise<void> {
  let tk: string | undefined;
  if (isKiosk(info)) tk = ((await (await call(request, 'POST', '/admin/login', { pin: ensureKioskPin() })).json()) as { token: string }).token;
  const r = await call(request, 'PUT', '/settings', { nvr_cameras: ids, ...more }, tk);
  expect(r.ok(), await r.text()).toBeTruthy();
  if (tk) await call(request, 'POST', '/admin/logout', {}, tk);
}
const tiles = (page: Page) => page.locator('.nvr .cam');
/** Drags over the camera grid: -1 = finger to the left (next), 1 = to the right (previous). */
async function swipeAcross(page: Page, toward: -1 | 1): Promise<void> {
  const box = (await page.locator('.nvr .grid').boundingBox())!;
  const x = box.x + box.width / 4;
  const y = box.y + box.height / 4;
  const from = toward < 0 ? x + 300 : x;
  await page.mouse.move(from, y);
  await page.mouse.down();
  await page.mouse.move(from + toward * 300, y, { steps: 5 });
  await page.mouse.up();
}

test('NVR: cameras chosen in Admin → Home; the camera button opens the grid; 1-8 per screen, next / previous, one alone', async ({ page, request }, info) => {
  test.setTimeout(120_000);
  await setCams(request, info, []);
  await page.goto('./');
  const button = page.locator('.tools').getByRole('button', { name: 'Camere' });
  await expect(button).toHaveCount(0); // nothing chosen: no button

  // Admin → Home → Cameras (NVR): the switches (hidden cameras never listed); the order = the order switched on
  await openAdmin(page, info);
  await adminTab(page, /Casă/);
  await adminSection(page, /Camere \(NVR\)/);
  const sec = page.getByRole('dialog').locator('details.sec[open]');
  await expect(sec.getByText('Cameră ascunsă')).toHaveCount(0);
  await sec.getByRole('switch', { name: 'Grădina' }).click();
  await expect(sec.getByRole('switch', { name: 'Grădina' })).toHaveAttribute('aria-checked', 'true');
  await sec.getByRole('switch', { name: 'Poarta' }).click();
  await expect(sec.getByText('2. Poarta')).toBeVisible();
  // first view when it opens: all cameras by default
  await expect(sec.getByRole('button', { name: /La deschidere/ })).toContainText('Toate camerele (maxim)');
  await shot(page, info, '13-nvr-admin');
  await closeSheet(page);
  await expect(button).toBeVisible();

  // the button sits right after the photo frame button
  const order = await page.locator('.tools button').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label')));
  expect(order.indexOf('Camere')).toBe(order.findIndex((l) => /ram/i.test(l ?? '')) + 1);

  // two cameras: small pictures by default (HA scales them: w=640), each shown once it arrived; no live stream
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/camera/')) asked.push(r.url()); });
  await button.click();
  await expect(tiles(page)).toHaveCount(2);
  await expect(tiles(page).nth(0)).toContainText('Grădina');
  for (const k of [0, 1]) {
    await expect(tiles(page).nth(k).locator('img')).toHaveAttribute('src', /^blob:/);
    await expect.poll(() => tiles(page).nth(k).locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  }
  expect(asked.some((u) => u.includes('/stream'))).toBe(false);
  expect(asked.every((u) => /\/snapshot\?w=640$/.test(u))).toBe(true);
  // HD on demand: the camera with a stream goes live (full size), the other one gets full-size pictures
  const hd = page.locator('.nvr').getByRole('button', { name: 'Rezoluție mare (live)' });
  await hd.click();
  await expect(hd).toHaveAttribute('aria-pressed', 'true');
  await expect(tiles(page).nth(1).locator('img')).toHaveAttribute('src', /\/api\/camera\/camera\.gate\/stream/);
  await expect(tiles(page).nth(1)).toContainText('live');
  await expect.poll(() => tiles(page).nth(1).locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await expect.poll(() => asked.some((u) => /camera\.garden\/snapshot$/.test(u))).toBe(true);
  await hd.click();
  await expect(tiles(page).nth(1).locator('img')).toHaveAttribute('src', /^blob:/);
  await expect(page.locator('.nvr .fh-seg button')).toHaveText(['1', '2']); // only the sizes that make sense
  await page.locator('.nvr').getByRole('button', { name: 'Închide' }).click();
  await expect(page.locator('.nvr')).toHaveCount(0);

  // nine cameras
  await setCams(request, info, CAMS);
  await page.reload();
  await page.locator('.tools').getByRole('button', { name: 'Camere' }).click();
  await expect(tiles(page)).toHaveCount(8); // default: as many as fit (8)
  const seg = page.locator('.nvr .fh-seg');
  await expect(seg.locator('button')).toHaveText(['1', '2', '4', '6', '8']);
  for (const [n, shown] of [[8, 8], [6, 6], [4, 4], [2, 2], [1, 1]] as const) {
    await seg.getByRole('button', { name: `${n} pe ecran` }).click();
    await expect(tiles(page)).toHaveCount(shown);
    // without HD: pictures only, never a stream
    await expect(tiles(page).locator('img').first()).toHaveAttribute('src', /^blob:/);
    const srcs = await tiles(page).locator('img').evaluateAll((els) => els.map((e) => e.getAttribute('src') ?? ''));
    expect(srcs.some((x) => x.includes('/stream'))).toBe(false);
    if (n === 8) {
      expect(await clipped(page)).toEqual([]);
      expect(await smallTargets(page)).toEqual([]);
      expect(await axeSerious(page)).toEqual([]);
      await shot(page, info, '13-nvr-8');
    }
  }
  // 4 per screen: 1-4, 5-8, 9 (alone), then back to 1-4
  await seg.getByRole('button', { name: '4 pe ecran' }).click();
  const bar = page.locator('.nvr .bar');
  await expect(bar).toContainText('1–4 din 9');
  await page.locator('.nvr').getByRole('button', { name: 'Camerele următoare' }).click();
  await expect(bar).toContainText('5–8 din 9');
  await expect(tiles(page).first()).toContainText('Intrare');
  await page.locator('.nvr').getByRole('button', { name: 'Camerele următoare' }).click();
  await expect(tiles(page)).toHaveCount(1);
  await expect(bar).toContainText('9 din 9');
  await page.locator('.nvr').getByRole('button', { name: 'Camerele următoare' }).click();
  await expect(bar).toContainText('1–4 din 9');
  await page.locator('.nvr').getByRole('button', { name: 'Camerele anterioare' }).click();
  await expect(bar).toContainText('9 din 9');
  await page.keyboard.press('ArrowRight');
  await expect(bar).toContainText('1–4 din 9');
  // a swipe (here a mouse drag) pages too, without opening the camera it ends on
  await swipeAcross(page, -1);
  await expect(bar).toContainText('5–8 din 9');
  await expect(tiles(page)).toHaveCount(4);
  await swipeAcross(page, 1);
  await expect(bar).toContainText('1–4 din 9');
  await expect(tiles(page)).toHaveCount(4);

  // tap one: it alone, live; "Grid" goes back to the same four
  await tiles(page).nth(2).getByRole('button').click();
  await expect(tiles(page)).toHaveCount(1);
  await expect(tiles(page).first()).toContainText('Alee');
  await expect(bar).toContainText('3 din 9');
  await expect(tiles(page).first().locator('img')).toHaveAttribute('src', /^blob:/); // the old picture until the big one came
  await expect.poll(() => asked.some((u) => /camera\.driveway\/snapshot\?w=1280$/.test(u))).toBe(true); // alone: 1280 px
  await shot(page, info, '13-nvr-alone');
  // one camera alone: a swipe goes to the next one and back
  await swipeAcross(page, -1);
  await expect(bar).toContainText('4 din 9');
  await swipeAcross(page, 1);
  await expect(bar).toContainText('3 din 9');
  await page.locator('.nvr').getByRole('button', { name: 'Grilă' }).click();
  await expect(tiles(page)).toHaveCount(4);
  await expect(bar).toContainText('1–4 din 9');

  // a choice made here lasts until the view closes; it opens again as the settings say
  await page.locator('.nvr').getByRole('button', { name: 'Închide' }).click();
  await page.locator('.tools').getByRole('button', { name: 'Camere' }).click();
  await expect(tiles(page)).toHaveCount(8);
  await page.keyboard.press('Escape');
  await expect(page.locator('.nvr')).toHaveCount(0);
  await setCams(request, info, CAMS, { nvr_layout: 2 });
  await page.locator('.tools').getByRole('button', { name: 'Camere' }).click();
  await expect(tiles(page)).toHaveCount(2);
  await expect(page.locator('.nvr .fh-seg button.on')).toHaveText('2');
  await page.keyboard.press('Escape');

  await setCams(request, info, [], { nvr_layout: 'all' });
});

test('NVR: a physical button (the doorbell) opens the cameras, one camera alone; another press shows the grid', async ({ page, request }, info) => {
  const remote = { friendly_name: 'Telecomandă', device_class: 'button', event_types: ['click', 'double'] };
  const press = (type: string) => fakeHa.setState(request, 'event.remote_button', new Date().toISOString(), { ...remote, event_type: type });
  await setCams(request, info, ['camera.garden', 'camera.gate', 'camera.driveway'], {
    buttons: [
      { entity_id: 'event.remote_button', event_type: 'click', action: 'nvr', chore_id: null, member_id: null, camera_id: 'camera.gate' },
      { entity_id: 'event.remote_button', event_type: 'double', action: 'nvr', chore_id: null, member_id: null, camera_id: null },
    ],
  });
  try {
    await page.goto('./');
    if (info.project.name === 'ingress') {
      // Ingress: the button list shows what each press does; only the wall reacts to presses.
      await openAdmin(page, info);
      await adminTab(page, /Casă/);
      await adminSection(page, /Butoane fizice/);
      const sec = page.getByRole('dialog').locator('details.sec[open]');
      await expect(sec.getByText('Deschide camerele (NVR): Poarta')).toBeVisible();
      await expect(sec.getByText('Deschide camerele (NVR): Toate camerele (grilă)')).toBeVisible();
      await closeSheet(page);
      return;
    }
    await expect(page.locator('.tools').getByRole('button', { name: 'Camere' })).toBeVisible();
    // The live link to the backend may still be opening right after the page loads: press until the wall reacts
    // (a second press shows the same camera).
    await expect(async () => {
      await press('click');
      await expect(tiles(page)).toHaveCount(1, { timeout: 1500 });
    }).toPass({ timeout: 10_000 });
    await expect(tiles(page).first()).toContainText('Poarta');
    await expect(page.locator('.nvr').getByRole('button', { name: 'Grilă' })).toBeVisible();
    await shot(page, info, '13-nvr-doorbell');
    await press('double');
    await expect(tiles(page)).toHaveCount(3);
    await page.keyboard.press('Escape');
    await expect(page.locator('.nvr')).toHaveCount(0);
  } finally {
    await setCams(request, info, [], { buttons: [] });
  }
});

test('NVR: a live stream that never sends a picture falls back to snapshots', async ({ page, request }, info) => {
  await setCams(request, info, ['camera.gate']);
  // Never answered: the browser sees neither a frame nor an error.
  await page.route('**/api/camera/camera.gate/stream*', () => {});
  await page.goto('./');
  await page.locator('.tools').getByRole('button', { name: 'Camere' }).click();
  await page.locator('.nvr').getByRole('button', { name: 'Rezoluție mare (live)' }).click();
  await expect(tiles(page)).not.toContainText('● live');
  await expect(tiles(page)).toContainText('Live indisponibil acum', { timeout: 15_000 });
  await expect(tiles(page).locator('img')).toHaveAttribute('src', /^blob:/);
  await setCams(request, info, []);
});
