// Widgets can be made smaller and their icons / values shrink with them; a plan whose title is hidden
// must still show.
import { expect, test } from '@playwright/test';
import { call, isKiosk, shot } from './helpers';

test('small widgets: device widget tiles fit its block (no zoom); plan icons follow the plan size; a plan without its title still shows', async ({ page, request }, info) => {
  test.skip(isKiosk(info), 'set up through the API on Ingress (same rendering on the wall)');
  const dash = async () => (await (await request.get('./api/dashboard')).json()) as { plans: Array<{ id: number }>; groups: Array<{ id: number }> };
  let created: number | null = null;
  let pid = (await dash()).plans[0]?.id;
  if (!pid) {
    const src = (await (await request.get('./api/admin/plans/sources')).json()) as { dashboards: Array<{ url_path: string | null; title: string }> };
    const hub = src.dashboards.find((d) => d.title === 'GoogleHub')!;
    const r = await call(request, 'POST', '/admin/plans/import', { dashboard: hub.url_path, card: 0, name: 'Parter' });
    expect(r.status(), await r.text()).toBe(201);
    pid = created = ((await r.json()) as { id: number }).id;
  }
  const g = (await (await call(request, 'POST', '/admin/groups', { name: 'Mic', style: 'tiles' })).json()) as { id: number };
  for (const entity_id of ['light.living', 'light.kitchen', 'light.bedroom', 'switch.coffee']) {
    expect([201, 409]).toContain((await call(request, 'POST', '/admin/bindings', { entity_id, group: g.id })).status());
  }
  const set = async (body: Record<string, unknown>) => expect((await call(request, 'PUT', '/settings', body)).status()).toBe(200);
  // Other specs leave widgets on Home: off here, so the two blocks get exactly the cells asked for.
  const d = await dash();
  const others = [...d.groups.filter((x) => x.id !== g.id).map((x) => `group:${x.id}`), ...d.plans.filter((x) => x.id !== pid).map((x) => `plan:${x.id}`)];
  const off = { home: others };
  try {
    // the widget 3 x 3 cells, the plan 8 x 8, the plan's title hidden
    await set({
      layout: { global: {}, off, pages: { home: { [`group:${g.id}`]: [12, 2, 6, 6], [`plan:${pid}`]: [20, 2, 16, 16] } } },
      block_titles: [{ id: `plan:${pid}`, name: null, show: false }],
    });
    await page.goto('./');
    await page.locator('nav.pages button').filter({ hasText: 'Casă' }).click();
    // the plan is there without its title
    const plan = page.locator(`[data-block="plan:${pid}"]`);
    await expect(plan.locator('figcaption')).toHaveCount(0);
    await expect.poll(async () => (await plan.locator('.stage img').boundingBox())?.height ?? 0).toBeGreaterThan(200);
    // the plan is narrower than 45rem: its icons are drawn smaller
    const z = Number(await plan.locator('.item').first().evaluate((e) => getComputedStyle(e).zoom));
    expect(z).toBeLessThan(1);
    expect(z).toBeGreaterThanOrEqual(0.5);
    // Device widgets do not zoom: the tiles share the block in a grid of their own and
    // each shows what its cell holds. Four tiles in 6 x 6 cells: no scroll, every control whole and >= 44 px.
    const body = page.locator(`[data-block="group:${g.id}"] > .body`);
    const grid = body.locator('.tgrid');
    const fits = async () =>
      grid.evaluate((e) => {
        const box = e.getBoundingClientRect();
        const cells = [...e.querySelectorAll<HTMLElement>(':scope > .cell')].map((c) => c.getBoundingClientRect());
        const small = [...e.querySelectorAll<HTMLElement>('button')]
          .map((x) => x.getBoundingClientRect())
          .filter((r) => r.width > 0 && (r.width < 44 || r.height < 44));
        const ok = (
          e.scrollHeight <= e.clientHeight + 1 &&
          cells.length === 4 &&
          cells.every((c) => c.top >= box.top - 1 && c.bottom <= box.bottom + 1 && c.left >= box.left - 1 && c.right <= box.right + 1) &&
          small.length === 0
        );
        return ok ? 'ok' : JSON.stringify({ room: e.getAttribute('data-room'), sh: e.scrollHeight, ch: e.clientHeight, n: cells.length, box, cells, small });
      });
    await expect.poll(fits).toBe('ok');
    await expect(grid).not.toHaveClass(/scroll/);
    await shot(page, info, '70-small-widgets');
    // a big widget: still no scroll, the tiles grow with it
    const tile0 = (await grid.locator('.cell').first().boundingBox())!;
    await set({ layout: { global: {}, off, pages: { home: { [`group:${g.id}`]: [12, 2, 36, 16], [`plan:${pid}`]: [12, 18, 36, 12] } } } });
    await expect.poll(async () => (await grid.locator('.cell').first().boundingBox())!.width).toBeGreaterThan(tile0.width * 1.5);
    await expect.poll(fits).toBe('ok');
    // a 1 x 1 device widget is allowed (its grid scrolls, reachable by keyboard)
    await set({ layout: { global: {}, off, pages: { home: { [`group:${g.id}`]: [12, 2, 2, 2], [`plan:${pid}`]: [16, 2, 20, 16] } } } });
    await expect.poll(async () => (await body.boundingBox())?.width ?? 999).toBeLessThan(100);
    await expect(grid).toHaveClass(/scroll/);
    await expect(grid).toHaveAttribute('tabindex', '0');
  } finally {
    await set({ layout: null, block_titles: [] });
    await call(request, 'DELETE', `/admin/groups/${g.id}`);
    if (created) await call(request, 'DELETE', `/admin/plans/${created}`);
  }
});

// The tool buttons shrink with their block (>= 44 px) instead of being cut; the block can be 6 x 2, the clock 6 x 2.
test('small clock and tool buttons: 6 x 2 each, buttons whole and touchable, also in edit mode', async ({ page, request }, info) => {
  test.skip(isKiosk(info), 'set up through the API on Ingress (same rendering on the wall)');
  const set = async (body: Record<string, unknown>) => expect((await call(request, 'PUT', '/settings', body)).status()).toBe(200);
  await set({ layout: { global: { clock: [0, 0, 6, 2], tools: [0, 28, 6, 2] }, pages: {} } });
  try {
    await page.goto('./');
    const check = async (): Promise<void> => {
      const block = (await page.locator('[data-block="tools"]').boundingBox())!;
      for (const b of await page.locator('[data-block="tools"] button.tool').all()) {
        const r = (await b.boundingBox())!;
        expect(r.width).toBeGreaterThanOrEqual(44);
        expect(r.y).toBeGreaterThanOrEqual(block.y - 1);
        expect(r.y + r.height).toBeLessThanOrEqual(block.y + block.height + 1);
        expect(r.x + r.width).toBeLessThanOrEqual(block.x + block.width + 1);
      }
    };
    await expect.poll(async () => (await page.locator('[data-block="tools"] button.tool').first().boundingBox())!.width).toBeLessThan(76);
    await check();
    const clock = (await page.locator('[data-block="clock"]').boundingBox())!;
    const time = (await page.locator('[data-block="clock"] .time').first().boundingBox())!;
    expect(time.y + time.height).toBeLessThanOrEqual(clock.y + clock.height + 1);
    await page.locator('.tools button.pen').click();
    await page.getByRole('button', { name: /Aranjează widgeturile/ }).first().click();
    await expect(page.locator('[data-block="tools"] button.tool')).toHaveCount(4); // widgets, fill the space, done, +
    await page.waitForTimeout(300);
    await check();
    await shot(page, info, '73-small-tools');
  } finally {
    await set({ layout: null });
  }
});
