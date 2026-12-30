// Swipe left / right between pages, with the mouse and with touch events.
import { expect, test, type Page } from '@playwright/test';
import { shot } from './helpers';

const active = (page: Page) => page.locator('nav.pages .tab.on .label');
const tabs = (page: Page) => page.locator('nav.pages .tabbtn').evaluateAll((els) => els.map((el) => el.querySelector('.label')?.textContent?.trim() ?? el.getAttribute('aria-label') ?? ''));

async function mouseSwipe(page: Page, dx: number, dy = 0): Promise<void> {
  const box = (await page.locator('.stage').boundingBox())!;
  // Start in the page area (right of the side column), on empty wall where possible.
  const x = box.x + box.width * 0.62;
  const y = box.y + box.height * 0.93;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
}

async function touchSwipe(page: Page, dx: number): Promise<void> {
  await page.evaluate((dx) => {
    const target = document.elementFromPoint(innerWidth * 0.62, innerHeight * 0.93)!;
    const at = (x: number) => new Touch({ identifier: 1, target, clientX: x, clientY: innerHeight * 0.93 });
    const x0 = innerWidth * 0.62;
    target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [at(x0)], changedTouches: [at(x0)] }));
    target.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [at(x0 + dx)] }));
  }, dx);
}

test('swipe: left = next page, right = previous; vertical or short moves do nothing; touch works too', async ({ page }) => {
  const bootstrap = page.waitForResponse((response) => response.url().includes('/api/bootstrap') && response.ok());
  await page.goto('./');
  await bootstrap; // Read tab order only after the persisted settings have hydrated.
  const names = await tabs(page);
  expect(names.length).toBeGreaterThan(1);
  const firstTab = page.locator('nav.pages .tabbtn').first();
  const firstName = (await firstTab.getAttribute('aria-label')) ?? names[0]!;
  const secondName = names[1]!;
  await firstTab.click();
  await expect(active(page)).toHaveText(firstName);

  await mouseSwipe(page, 40); // too short
  await mouseSwipe(page, -60, 300); // mostly vertical
  await expect(active(page)).toHaveText(firstName);
  await mouseSwipe(page, 50); // right on the first page: nothing before it
  await expect(active(page)).toHaveText(firstName);

  await mouseSwipe(page, -400);
  await expect(active(page)).toHaveText(secondName);
  await mouseSwipe(page, 400);
  await expect(active(page)).toHaveText(firstName);

  await touchSwipe(page, -400);
  await expect(active(page)).toHaveText(secondName);
  await touchSwipe(page, 400);
  await expect(active(page)).toHaveText(firstName);
  await shot(page, test.info(), '30-after-swipe');
});

async function touchGesture(
  page: Page,
  opts: { x0: number; y0: number; dx: number; dy: number; end: 'touchend' | 'touchcancel' },
): Promise<void> {
  await page.evaluate(({ x0, y0, dx, dy, end }) => {
    const target = document.elementFromPoint(x0, y0) ?? document.querySelector('main.stage')!;
    const makeTouch = (x: number, y: number) => new Touch({ identifier: 1, target, clientX: x, clientY: y });
    target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [makeTouch(x0, y0)], changedTouches: [makeTouch(x0, y0)] }));
    const steps = 4;
    for (let i = 1; i <= steps; i++) {
      const mx = x0 + (dx * i) / steps;
      const my = y0 + (dy * i) / steps;
      target.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, touches: [makeTouch(mx, my)], changedTouches: [makeTouch(mx, my)] }));
    }
    const endTouch = makeTouch(x0 + dx, y0 + dy);
    target.dispatchEvent(new TouchEvent(end, { bubbles: true, touches: [], changedTouches: [endTouch] }));
  }, opts);
}

test('mobile swipe: thumb arc, touchcancel recovery, edge-back guard, pinch-zoom, and root overscroll containment', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  const bootstrap = page.waitForResponse((response) => response.url().includes('/api/bootstrap') && response.ok());
  await page.goto('./');
  await bootstrap; // Wait for persisted page order and settings before reading or clicking tabs.
  const names = (await page.locator('nav.pages .tabbtn').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')?.trim() ?? '')));
  expect(names.length).toBeGreaterThan(1);
  const firstName = names[0]!;
  const secondName = names[1]!;

  await page.locator('nav.pages .tabbtn').first().click();
  await expect(active(page)).toHaveText(firstName);

  // Diagonal thumb arc (|dx| / |dy| = 1.5 passes 1.35 while failing the previous 1.8 threshold).
  await touchGesture(page, { x0: 260, y0: 420, dx: -90, dy: 60, end: 'touchend' });
  await expect(active(page)).toHaveText(secondName);
  await touchGesture(page, { x0: 140, y0: 420, dx: 90, dy: -60, end: 'touchend' });
  await expect(active(page)).toHaveText(firstName);

  // Horizontal touchcancel recovers the swipe when away from the edge.
  await touchGesture(page, { x0: 260, y0: 420, dx: -95, dy: 12, end: 'touchcancel' });
  await expect(active(page)).toHaveText(secondName);

  // Edge-back guard: touchcancel starting within 24 px of the left edge must NOT switch back.
  await touchGesture(page, { x0: 8, y0: 420, dx: 95, dy: 4, end: 'touchcancel' });
  await expect(active(page)).toHaveText(secondName);

  // Vertical touchcancel must NOT switch pages or trigger a reload.
  await touchGesture(page, { x0: 200, y0: 200, dx: 6, dy: 120, end: 'touchcancel' });
  await expect(active(page)).toHaveText(secondName);

  // CSS guarantees: inner blocks release scroll chaining, root keeps overscroll-behavior-y: contain, pinch-zoom stays enabled.
  const styles = await page.evaluate(() => {
    const stage = document.querySelector('main.stage')!;
    return {
      rootOverscrollY: getComputedStyle(document.documentElement).overscrollBehaviorY,
      bodyOverscrollY: getComputedStyle(document.body).overscrollBehaviorY,
      stageOverscrollY: getComputedStyle(stage).overscrollBehaviorY,
      stageTouchAction: getComputedStyle(stage).touchAction,
    };
  });
  expect(styles.rootOverscrollY).toBe('contain');
  expect(styles.bodyOverscrollY).toBe('contain');
  expect(styles.stageOverscrollY).toBe('auto');
  expect(styles.stageTouchAction).toContain('pan-y');
  expect(styles.stageTouchAction).toContain('pinch-zoom');
});
