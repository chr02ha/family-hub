// Full screen: a long press on a page (its tab, or an empty part of it) shows the page alone, without
// the left column (clock, weather, thought, tools) and the tabs; swipe still changes the page; a corner button (or
// another long press) goes back. No tool button (a hidden feature). Kept per screen.
import { expect, test, type Page } from '@playwright/test';
import { shot } from './helpers';

const h1 = (page: Page) => page.locator('h1.sr-only');
async function hold(page: Page, x: number, y: number): Promise<void> {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
}
async function swipeLeft(page: Page): Promise<void> {
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width * 0.6, height * 0.5);
  await page.mouse.down();
  await page.mouse.move(width * 0.6 - 300, height * 0.5, { steps: 6 });
  await page.mouse.up();
}

test('full screen: a long press on a tab or on the empty page; swipe still works; the corner button and a long press go back', async ({ page }, info) => {
  await page.goto('./');
  const tabs = page.locator('nav.pages .tabbtn');
  expect(await tabs.count()).toBeGreaterThan(1);
  const exit = page.getByRole('button', { name: 'Ieși din ecran complet' });
  try {
    // no tool button: only the long press on a tab
    await expect(page.locator('.tools').getByRole('button', { name: /complet/i })).toHaveCount(0);
    const t0 = (await tabs.first().boundingBox())!;
    await hold(page, t0.x + t0.width / 2, t0.y + t0.height / 2);
    await expect(exit).toBeVisible();
    // the way back: an X bottom right (like the NVR close), no block under it
    const eb = (await exit.boundingBox())!;
    const vp = page.viewportSize()!;
    expect(eb.x + eb.width).toBeGreaterThan(vp.width * 0.9);
    expect(eb.y + eb.height).toBeGreaterThan(vp.height * 0.95);
    const bottom = Math.max(...(await page.locator('.grid > .blk').evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect().bottom))));
    expect(bottom).toBeLessThanOrEqual(eb.y);
    for (const id of ['clock', 'weather', 'tools', 'nav']) await expect(page.locator(`[data-block="${id}"]`)).toHaveCount(0);
    // the page fills the screen
    const blocks = page.locator('.grid > .blk');
    const left = Math.min(...(await blocks.evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect().left))));
    expect(left).toBeLessThan(60);
    await shot(page, info, '80-fullscreen');
    // swipe: the next page, still full screen
    const first = await h1(page).textContent();
    await swipeLeft(page);
    await expect(h1(page)).not.toHaveText(first!);
    await expect(exit).toBeVisible();
    // the dots pick a page too
    const dots = page.locator('.fsdots button');
    expect(await dots.count()).toBeGreaterThan(1);
    await page.waitForTimeout(500); // a tap right after a swipe is swallowed on purpose (400 ms)
    await dots.first().click();
    await expect(h1(page)).toHaveText(first!);
    // the same after a reload (this screen remembers)
    await page.reload();
    await expect(exit).toBeVisible();
    // a long press on an empty spot (the bottom-left corner of the wall) goes back
    const { height } = page.viewportSize()!;
    await hold(page, 8, height - 8);
    await expect(exit).toHaveCount(0);
    await expect(page.locator('[data-block="clock"]')).toHaveCount(1);
    // a long press on a tab: that page, full screen
    const second = tabs.nth(1);
    const name = (await second.locator('.label').textContent())!.trim();
    const b = (await second.boundingBox())!;
    await hold(page, b.x + b.width / 2, b.y + b.height / 2);
    await expect(exit).toBeVisible();
    await expect(h1(page)).toHaveText(name);
    await exit.click();
    await expect(page.locator('[data-block="nav"]')).toHaveCount(1);
  } finally {
    await page.evaluate(() => localStorage.removeItem('fh.fullscreen'));
  }
});

// The post-it step grows with the page, so the notes cover the same share of their block as on the normal screen.
test('full screen: post-its grow with their block', async ({ page }) => {
  await page.goto('./');
  const tab = page.locator('nav.pages button').filter({ hasText: 'Notițe' });
  await tab.click();
  const notes = page.locator('.postits .postit');
  test.skip((await notes.count()) === 0, 'no post-its in this run');
  const share = (): Promise<{ w: number; s: number }> =>
    page.locator('.postits').evaluate((ul) => {
      const box = ul.getBoundingClientRect();
      const right = Math.max(...[...ul.querySelectorAll('.postit')].map((n) => n.getBoundingClientRect().right));
      const w = (ul.querySelector('.postit') as HTMLElement).getBoundingClientRect().width;
      return { w, s: (right - box.left) / box.width };
    });
  const before = await share();
  try {
    const b = (await tab.boundingBox())!;
    await hold(page, b.x + b.width / 2, b.y + b.height / 2);
    await expect(page.getByRole('button', { name: 'Ieși din ecran complet' })).toBeVisible();
    await expect.poll(async () => (await share()).w).toBeGreaterThan(before.w * 1.2);
    // same share of the block's width (the column count is kept; scaling only the step would leave a strip)
    expect(Math.abs((await share()).s - before.s)).toBeLessThan(0.03);
  } finally {
    await page.evaluate(() => localStorage.removeItem('fh.fullscreen'));
  }
});
