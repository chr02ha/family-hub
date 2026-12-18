// Swipe left / right between pages, with the mouse and with touch events.
import { expect, test, type Page } from '@playwright/test';
import { shot } from './helpers';

const active = (page: Page) => page.locator('nav.pages .tab.on .label');
const tabs = (page: Page) => page.locator('nav.pages .tab .label').allTextContents();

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
  await page.goto('./');
  const names = (await tabs(page)).map((s) => s.trim());
  expect(names.length).toBeGreaterThan(1);
  await page.locator('nav.pages .tabbtn').first().click();
  await expect(active(page)).toHaveText(names[0]!);

  await mouseSwipe(page, 40); // too short
  await mouseSwipe(page, -60, 300); // mostly vertical
  await expect(active(page)).toHaveText(names[0]!);
  await mouseSwipe(page, 50); // right on the first page: nothing before it
  await expect(active(page)).toHaveText(names[0]!);

  await mouseSwipe(page, -400);
  await expect(active(page)).toHaveText(names[1]!);
  await mouseSwipe(page, 400);
  await expect(active(page)).toHaveText(names[0]!);

  await touchSwipe(page, -400);
  await expect(active(page)).toHaveText(names[1]!);
  await touchSwipe(page, 400);
  await expect(active(page)).toHaveText(names[0]!);
  await shot(page, test.info(), '30-after-swipe');
});
