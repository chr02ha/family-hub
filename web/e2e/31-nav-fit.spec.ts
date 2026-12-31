// The wall's tab bar on low screens: tabs keep 44 px and nothing of the bar is cut by its grid block.
import { expect, test } from '@playwright/test';

for (const viewport of [{ width: 1280, height: 700 }, { width: 1024, height: 600 }]) {
  test(`tab bar is not cut at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('./');
    await expect(page.locator('nav.pages .tabbtn').first()).toBeVisible();
    const problems = await page.evaluate(() => {
      const nav = document.querySelector('nav.pages')!;
      const bar = nav.getBoundingClientRect();
      const out: string[] = [];
      if (nav.scrollHeight > nav.clientHeight + 1) out.push('the bar scrolls vertically');
      for (let e = nav.parentElement; e && !e.classList.contains('grid'); e = e.parentElement) {
        const s = getComputedStyle(e);
        const r = e.getBoundingClientRect();
        if (s.overflowY !== 'visible' && (bar.top < r.top - 1 || bar.bottom > r.bottom + 1)) out.push(`clipped by .${e.className}`);
      }
      for (const tab of nav.querySelectorAll('.tabbtn')) {
        const r = tab.getBoundingClientRect();
        if (r.height < 43.5) out.push(`tab ${Math.round(r.height)} px high`);
        if (r.top < bar.top - 1 || r.bottom > bar.bottom + 1) out.push('a tab sticks out of the bar');
      }
      return out;
    });
    expect(problems).toEqual([]);
  });
}
