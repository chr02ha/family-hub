import { expect, test, type APIRequestContext, type TestInfo } from '@playwright/test';
import { call, ensureKioskPin, isKiosk } from './helpers';

async function adminToken(request: APIRequestContext, info: TestInfo): Promise<string | undefined> {
  if (!isKiosk(info)) return undefined;
  const response = await call(request, 'POST', '/admin/login', { pin: ensureKioskPin() });
  return ((await response.json()) as { token: string }).token;
}

async function mobileSettings(request: APIRequestContext, info: TestInfo, settings: Record<string, unknown>): Promise<void> {
  const token = await adminToken(request, info);
  const response = await call(request, 'PUT', '/settings', settings, token);
  expect(response.ok(), await response.text()).toBeTruthy();
}

test('mobile Advent uses compact, non-overlapping doors in portrait', async ({ page, request }, info) => {
  await mobileSettings(request, info, {
    modules: { family: true, agenda: true, notes: true, home: true, advent: true },
    advent: { month: new Date().getMonth() + 1, from: 1, to: 31, members: null, auto: false },
    layout: null,
  });
  try {
    await page.setViewportSize({ width: 402, height: 874 });
    await page.goto('./');
    await page.locator('nav.pages .tabbtn').filter({ hasText: /Advent/ }).click();
    const calendar = page.locator('[data-block="advent.calendar"]');
    const payload = (await (await request.get('./api/advent')).json()) as { today: string; calendars: number[] };
    const door = Number(payload.today.slice(8, 10));
    const opened = await call(request, 'POST', '/advent/open', { day: door, member_id: payload.calendars[0] });
    expect(opened.ok(), await opened.text()).toBeTruthy();
    const doors = calendar.locator('button.door');
    await expect(doors.nth(door - 1).locator('.txt')).toBeAttached();
    await expect(doors.nth(door - 1).locator('.txt')).toBeHidden();
    const boxes = await doors.evaluateAll((items) => items.map((item) => {
      const r = item.getBoundingClientRect();
      return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    }));
    for (const box of boxes) expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      expect(a.right <= b.x + 0.5 || b.right <= a.x + 0.5 || a.bottom <= b.y + 0.5 || b.bottom <= a.y + 0.5,
        `calendar doors ${i + 1} and ${j + 1} overlap`).toBeTruthy();
    }
  } finally {
    await mobileSettings(request, info, { modules: { advent: false }, layout: null });
  }
});

test('mobile NVR and camera widget open immersive views that cover the HA viewport', async ({ page, request }, info) => {
  const token = await adminToken(request, info);
  const groupResponse = await call(request, 'POST', '/admin/groups', { name: 'Camere mobile', style: 'tiles' }, token);
  expect(groupResponse.ok(), await groupResponse.text()).toBeTruthy();
  const group = ((await groupResponse.json()) as { id: number }).id;
  const binding = await call(request, 'POST', '/admin/bindings', { entity_id: 'camera.gate', group }, token);
  expect(binding.ok(), await binding.text()).toBeTruthy();
  await mobileSettings(request, info, {
    modules: { family: true, agenda: true, notes: true, home: true, nvr: true, advent: false },
    nvr_cameras: ['camera.gate'],
    page_info: [{ id: 'p5', name: 'Camere widget', icon: 'camera' }],
    layout: { global: {}, pages: {}, off: { home: [`group:${group}`] }, add: { p5: [`group:${group}`] } },
  });
  try {
    await page.setViewportSize({ width: 402, height: 874 });
    await page.goto('./');
    const nvrButton = page.locator('nav.pages button.nav-nvr');
    await expect(nvrButton).toBeVisible();
    await nvrButton.click();
    const nvr = page.locator('.nvr');
    await expect(nvr).toBeVisible();
    await expect.poll(() => nvr.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return Math.abs(r.width - innerWidth) < 1 && Math.abs(r.height - innerHeight) < 1;
    })).toBe(true);
    await nvr.getByRole('button', { name: 'Închide' }).click();
    await page.locator('nav.pages .tabbtn').filter({ hasText: 'Camere widget' }).click();
    await page.locator('.rich.cam').click();
    const camera = page.locator('.camfull');
    await expect(camera).toBeVisible();
    await expect.poll(() => camera.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return Math.abs(r.width - innerWidth) < 1 && Math.abs(r.height - innerHeight) < 1;
    })).toBe(true);
    await expect.poll(() => camera.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await camera.getByRole('button', { name: 'Închide' }).click();
  } finally {
    await call(request, 'DELETE', `/admin/groups/${group}`, undefined, token);
    await mobileSettings(request, info, { modules: { nvr: false, advent: false }, nvr_cameras: [], page_info: [], layout: null });
    if (token) await call(request, 'POST', '/admin/logout', {}, token);
  }
});

test('pulling down at the top of mobile Home refreshes the dashboard', async ({ page, request }, info) => {
  await mobileSettings(request, info, { modules: { family: true, agenda: true, notes: true, home: true, nvr: false, advent: false }, layout: null });
  try {
    await page.setViewportSize({ width: 402, height: 874 });
    await page.goto('./');
    await page.evaluate(() => {
      document.body.style.minHeight = '220vh';
      window.scrollTo(0, 0);
    });
    const reloaded = page.waitForNavigation({ waitUntil: 'domcontentloaded' });
    await page.mouse.move(150, 240);
    await page.mouse.down();
    await page.mouse.move(150, 360, { steps: 4 });
    await page.mouse.up();
    await reloaded;
    await expect(page.locator('main.stage')).toBeVisible();
  } finally {
    await mobileSettings(request, info, { layout: null });
  }
});
