import { expect, test, type Page } from '@playwright/test';
import { isKiosk } from './helpers';

test.use({ viewport: { width: 402, height: 874 }, hasTouch: true });

const current = (page: Page) => page.locator('nav.pages button.tabbtn[aria-current="page"]');

/** A one-finger gesture the browser takes over (touchcancel), as Android does mid-swipe. */
async function cancelled(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  await page.locator('main.stage').evaluate((node, [a, b]) => {
    const fire = (type: string, [x, y]: number[], down: boolean): void => {
      const touch = new Touch({ identifier: 1, target: node, clientX: x!, clientY: y! });
      node.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: down ? [touch] : [], changedTouches: [touch] }));
    };
    fire('touchstart', a!, true);
    fire('touchmove', b!, true);
    fire('touchcancel', b!, false);
  }, [from, to]);
}

test('phone: a cancelled sideways swipe changes page; an edge or downward one does nothing', async ({ page }, info) => {
  test.skip(isKiosk(info), 'phone layout through Ingress');
  await page.goto('./');
  await expect(current(page)).toBeVisible();
  const first = (await current(page).getAttribute('aria-label'))!;
  await page.evaluate(() => ((window as unknown as { mark: boolean }).mark = true));

  await cancelled(page, [200, 300], [205, 500]); // downward at the top of the first page: no reload
  await cancelled(page, [10, 300], [200, 300]); // from the screen edge: the system's back gesture
  await page.waitForTimeout(500);
  await expect(current(page)).toHaveAttribute('aria-label', first);
  expect(await page.evaluate(() => (window as unknown as { mark?: boolean }).mark)).toBe(true);

  await cancelled(page, [300, 300], [150, 305]);
  await expect(current(page)).not.toHaveAttribute('aria-label', first);
});

test('phone: no browser pull-to-refresh, two-finger zoom stays possible', async ({ page }, info) => {
  test.skip(isKiosk(info), 'phone layout through Ingress');
  await page.goto('./');
  await expect(page.locator('main.stage')).toBeVisible();
  const style = (selector: string, property: string) =>
    page.locator(selector).evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property);
  expect(await style('html', 'overscroll-behavior-y')).toBe('contain');
  expect(await style('main.stage', 'touch-action')).toContain('pinch-zoom');
  expect(await style('nav.pages', 'touch-action')).toContain('pinch-zoom');
});
