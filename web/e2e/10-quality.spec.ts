// UI quality gate: WCAG 2.2 AA with axe-core (serious / critical fail), targets >= 44 px, text
// >= 16 px on the wall, on every built-in page, in edit mode and in Admin; and screenshot baselines of the four pages
// (kiosk only; clock, weather, charts and countdowns masked: they change by the minute).
// Update the baselines after an intended visual change: npx playwright test e2e/10-quality.spec.ts --update-snapshots
import { expect, test, type Page } from '@playwright/test';
import { axeSerious, closeSheet, ensureKioskPin, isKiosk, openAdmin, smallTargets, smallText, typePin } from './helpers';

const PAGES = ['Familie', 'Agendă', 'Notițe', 'Casă'];
const tab = (page: Page, name: string) => page.locator('nav.pages button.tabbtn').filter({ hasText: name }).click();
// The tabs shown depend on what earlier specs created (a fresh database hides empty built-in pages).
const shownPages = async (page: Page): Promise<string[]> => {
  const names = (await page.locator('nav.pages button.tabbtn .label').allInnerTexts()).map((x) => x.trim());
  return PAGES.filter((p) => names.includes(p));
};

test('quality: every page passes axe (WCAG 2.2 AA), 44 px targets and the 16 px text floor', async ({ page }, info) => {
  await page.goto('./');
  await expect(page.locator('nav.pages')).toBeVisible();
  for (const name of await shownPages(page)) {
    await tab(page, name);
    await page.waitForTimeout(400);
    expect(await axeSerious(page), `axe on ${name}`).toEqual([]);
    expect(await smallTargets(page), `targets on ${name}`).toEqual([]);
    expect(await smallText(page), `text on ${name}`).toEqual([]);
  }
  // Edit mode (Home when shown: the busiest edit chrome).
  if ((await shownPages(page)).includes('Casă')) await tab(page, 'Casă');
  await page.locator('.tools button.pen').click();
  if (isKiosk(info)) await typePin(page, ensureKioskPin());
  await page.waitForTimeout(400);
  expect(await axeSerious(page), 'axe in edit mode').toEqual([]);
  expect(await smallTargets(page), 'targets in edit mode').toEqual([]);
  await page.locator('.tools button.pen').click();
  // Admin → General.
  await openAdmin(page, info);
  expect(await axeSerious(page), 'axe in Admin').toEqual([]);
  expect(await smallTargets(page), 'targets in Admin').toEqual([]);
  await closeSheet(page);
});

test('quality: screenshot baselines of the four pages (kiosk)', async ({ page }, info) => {
  test.skip(!isKiosk(info), 'one actor is enough for the look');
  // The baselines are made by the whole suite (`npm run e2e -- --update-snapshots`): the pages hold what earlier specs left.
  // The agenda hides events that have ended, so the browser clock is held at midday: the look must not depend on the run hour.
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest' }).format(new Date());
  await page.clock.setFixedTime(new Date(`${day}T12:15:00+02:00`));
  // The server's clock cannot be held: once today's dinner has ended it is no longer sent, so it is put back.
  await page.route('**/api/agenda', async (route) => {
    const response = await route.fetch();
    type Ev = { summary: string; start: string };
    const body = (await response.json()) as { events: Ev[]; next: { kind: string; event?: Ev } | null };
    if (!body.events.some((e) => e.summary === 'Cină la bunici')) {
      const dinner = {
        calendar: 'calendar.family', uid: 'fake-dinner', recurrence_id: null, summary: 'Cină la bunici',
        start: `${day}T19:00:00.000Z`, end: `${day}T21:00:00.000Z`, all_day: false, tag: null, countdown: null, member_id: null, editable: true,
      };
      body.events.push(dinner);
      // The server picks "next up" from what has not ended: the dinner was that event.
      if (!body.next?.event || Date.parse(body.next.event.start) > Date.parse(dinner.start)) body.next = { kind: 'event', event: dinner };
      body.events.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    }
    await route.fulfill({ response, json: body });
  });
  await page.goto('./');
  await expect(page.locator('nav.pages')).toBeVisible();
  for (const name of await shownPages(page)) {
    await tab(page, name);
    await page.waitForTimeout(600);
    await expect.soft(page).toHaveScreenshot(`page-${name.normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase()}.png`, {
      mask: [page.locator('[data-block="clock"]'), page.locator('[data-block="weather"]'), page.locator('[data-block="quote"]'), page.locator('svg'), page.locator('.count'), page.locator('.next')],
      maxDiffPixelRatio: 0.03,
      animations: 'disabled',
    });
  }
});
