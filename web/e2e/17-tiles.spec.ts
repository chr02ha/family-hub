// Device tiles share their block in a grid of their own, an item can be made small / wide / large, a player shows its
// cover (not black), and arrange mode has "Fill the space". COMPLIANCE: invented names only.
import { expect, test } from '@playwright/test';
import { fakeHa } from './fake';
import { call, isKiosk, shot } from './helpers';

test('device tiles: they fill the block, an item can be made large, the player shows its cover, "Fill the space" grows the blocks', async ({ page, request }, info) => {
  test.skip(isKiosk(info), 'set up through the API on Ingress (same rendering on the wall)');
  const set = async (body: Record<string, unknown>) => {
    const r = await call(request, 'PUT', '/settings', body);
    expect(r.status(), await r.text()).toBe(200);
  };
  const g = (await (await call(request, 'POST', '/admin/groups', { name: 'Probe', style: 'tiles' })).json()) as { id: number };
  const block = `group:${g.id}`;
  try {
    for (const entity_id of ['light.living', 'switch.coffee', 'media_player.kitchen_speaker']) {
      const r = await call(request, 'POST', '/admin/bindings', { entity_id, group: g.id });
      expect(r.status(), await r.text()).toBe(201);
    }
    await fakeHa.setState(request, 'media_player.kitchen_speaker', 'paused');
    await set({ page_info: [{ id: 'p6', name: 'Plăci', icon: 'flower' }] });
    await set({ layout: { global: {}, pages: { p6: { [block]: [14, 6, 14, 10] } }, off: { home: [block] }, add: { p6: [block] } } });
    await page.goto('./');
    await page.locator('nav.pages .tabbtn').filter({ hasText: 'Plăci' }).click();
    const grid = page.locator(`[data-block="${block}"] .tgrid`);
    await expect(grid.locator('.cell')).toHaveCount(3);

    // The tiles cover the grid: no scroll, every cell inside it, together nearly its whole area.
    const cover = await grid.evaluate((e) => {
      const box = e.getBoundingClientRect();
      const cells = [...e.querySelectorAll(':scope > .cell')].map((c) => c.getBoundingClientRect());
      return {
        inside: cells.every((c) => c.top >= box.top - 1 && c.bottom <= box.bottom + 1 && c.left >= box.left - 1 && c.right <= box.right + 1),
        share: cells.reduce((s, c) => s + c.width * c.height, 0) / (box.width * box.height),
        scroll: e.scrollHeight > e.clientHeight + 1,
      };
    });
    expect(cover.inside).toBe(true);
    expect(cover.scroll).toBe(false);
    expect(cover.share).toBeGreaterThan(0.6);

    // A player with a cover: the cover fills the tile (not a black card); off = paper, no cover.
    const player = grid.locator('.rich.media');
    await expect(player).toHaveClass(/cover/);
    await expect.poll(() => player.locator('img.bgart').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    await shot(page, info, '80-tiles');
    await fakeHa.setState(request, 'media_player.kitchen_speaker', 'off');
    await expect(player).not.toHaveClass(/cover/);
    await expect(player.locator('img.bgart')).toHaveCount(0);
    const bg = await player.evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(bg).not.toBe('rgb(0, 0, 0)');
    await fakeHa.setState(request, 'media_player.kitchen_speaker', 'paused');

    // The item pencil: "Large" = two by two cells.
    await page.locator('.tools button.pen').click();
    await grid.getByRole('button', { name: 'Editează „Lumină living”' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByRole('radio', { name: 'Mare' }).click();
    await dlg.getByRole('button', { name: 'Salvează' }).click();
    await expect(dlg).toHaveCount(0);
    const living = grid.locator('.cell').filter({ hasText: 'Lumină living' });
    await expect.poll(() => living.evaluate((e) => [e.style.gridColumn, e.style.gridRow].join('|'))).toMatch(/span 2.*\|.*span 2/);
    const d = (await (await request.get('./api/dashboard')).json()) as { bindings: Array<{ entity_id: string; group_id: number; size: string | null }> };
    expect(d.bindings.find((b) => b.group_id === g.id && b.entity_id === 'light.living')?.size).toBe('l');

    // Arrange mode: "Fill the space" grows the page's block over the empty cells around it (saved).
    await page.getByRole('button', { name: /Aranjează widgeturile/ }).first().click();
    const before = (await page.locator(`[data-block="${block}"]`).boundingBox())!;
    await page.getByRole('button', { name: 'Umple spațiul' }).click();
    await expect.poll(async () => (await page.locator(`[data-block="${block}"]`).boundingBox())!.width * (await page.locator(`[data-block="${block}"]`).boundingBox())!.height)
      .toBeGreaterThan(before.width * before.height * 1.5);
    await expect.poll(async () => {
      const s = (await (await request.get('./api/bootstrap')).json()) as { settings: { layout: { pages: Record<string, Record<string, number[]>> } } };
      const r = s.settings.layout.pages.p6[block];
      return r[2] * r[3];
    }).toBeGreaterThan(14 * 10);
    await shot(page, info, '81-tiles-filled');
  } finally {
    await set({ layout: null, page_info: [] });
    await call(request, 'DELETE', `/admin/groups/${g.id}`);
  }
});
