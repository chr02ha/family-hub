import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

test('Family Hub stays usable in the requested screen and HA-menu profiles', async ({ page }, info) => {
  const project = info.project.name;
  const withMenu = project.endsWith('-ha-menu');
  const phone = project.startsWith('iphone16pro');
  const baseURL = info.project.use.baseURL as string;
  const runtimeErrors: string[] = [];
  const failedRequests: string[] = [];
  page.on('pageerror', (error) => runtimeErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') runtimeErrors.push(message.text());
  });
  page.on('requestfailed', (request) => failedRequests.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText ?? 'failed'}`));

  if (withMenu) {
    // Keep the shell and iframe same-origin so the app's normal frame policy applies.
    await page.goto(baseURL);
    const shell = `<aside class="ha-menu" aria-label="Simulated Home Assistant menu">${phone ? 'Home Assistant menu' : 'HA'}</aside><main><iframe title="Family Hub" src="${baseURL}"></iframe></main>`;
    await page.setContent(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>
      *{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden;font:14px sans-serif}
      body{display:flex;background:#f3f4f6}.ha-menu{position:relative;z-index:2;flex:0 0 56px;display:grid;place-items:center;overflow:hidden;background:#18212b;color:#fff;writing-mode:vertical-rl}
      main{min-width:0;min-height:0;flex:1}iframe{display:block;width:100%;height:100%;border:0}
      @media(max-width:767px){body{display:flex;flex-direction:column}main{order:1;flex:1} .ha-menu{order:2;flex:0 0 56px;width:100%;writing-mode:horizontal-tb}}
    </style></head><body>${shell}</body></html>`);
  } else {
    await page.goto(baseURL);
  }

  const frame = withMenu ? page.frameLocator('iframe[title="Family Hub"]') : page;
  await expect(frame.locator('nav.pages')).toBeVisible({ timeout: 20_000 });
  await expect(frame.locator('main.stage')).toBeVisible();

  const shellGeometry = await page.evaluate(() => {
    const frame = document.querySelector('iframe');
    const menu = document.querySelector('.ha-menu');
    const rect = (element: Element | null) => {
      if (!element) return null;
      const r = element.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
    };
    return { viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio }, frame: rect(frame), menu: rect(menu) };
  });
  const appGeometry = await (withMenu ? page.frames()[1]!.evaluate(() => {
    const nav = document.querySelector('nav.pages');
    const stage = document.querySelector('main.stage');
    const rect = (element: Element | null) => {
      if (!element) return null;
      const r = element.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
    };
    return {
      viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
      document: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
      nav: rect(nav), navPaddingBottom: nav ? parseFloat(getComputedStyle(nav).paddingBottom) : null, embedded: document.documentElement.dataset.embedded, stage: rect(stage),
      tabs: [...document.querySelectorAll('nav.pages button.tabbtn .label')].map((e) => e.textContent?.trim()),
      blocks: [...document.querySelectorAll('[data-block]')].map((e) => ({ id: e.getAttribute('data-block'), rect: rect(e) })),
    };
  }) : page.evaluate(() => {
    const nav = document.querySelector('nav.pages');
    const stage = document.querySelector('main.stage');
    const rect = (element: Element | null) => {
      if (!element) return null;
      const r = element.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
    };
    return {
      viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
      document: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
      nav: rect(nav), navPaddingBottom: nav ? parseFloat(getComputedStyle(nav).paddingBottom) : null, embedded: document.documentElement.dataset.embedded, stage: rect(stage),
      tabs: [...document.querySelectorAll('nav.pages button.tabbtn .label')].map((e) => e.textContent?.trim()),
      blocks: [...document.querySelectorAll('[data-block]')].map((e) => ({ id: e.getAttribute('data-block'), rect: rect(e) })),
    };
  }));

  expect(appGeometry.viewport.width, 'Family Hub should fill its assigned shell width').toBeGreaterThan(0);
  expect(appGeometry.document.width, 'The app must not create horizontal document overflow').toBeLessThanOrEqual(appGeometry.viewport.width);
  expect(appGeometry.nav, 'Primary navigation should be present').not.toBeNull();
  if (!phone) {
    const navFits = await frame.locator('nav.pages').evaluate((nav) => nav.scrollWidth <= nav.clientWidth);
    expect(navFits, 'Wall navigation tabs should fit inside the available navigation block without being clipped').toBe(true);
  }
  if (phone) {
    expect(appGeometry.nav!.bottom, 'Phone navigation should remain reachable at the bottom of its app viewport').toBeLessThanOrEqual(appGeometry.viewport.height + 2);
    expect(appGeometry.embedded, 'The mobile app should detect the simulated HA Ingress iframe').toBe(withMenu ? 'true' : 'false');
    if (withMenu) expect(appGeometry.navPaddingBottom, 'The HA shell owns the bottom safe area outside the iframe').toBeLessThanOrEqual(8);
  }

  const tabs = frame.locator('nav.pages button.tabbtn');
  const tabCount = await tabs.count();
  if (tabCount > 1) {
    await tabs.last().tap();
    await expect(frame.locator('nav.pages button.tabbtn[aria-current="page"]')).toHaveCount(1);
  }

  const evidencePath = info.outputPath(`${project}.png`);
  mkdirSync(dirname(evidencePath), { recursive: true });
  await page.screenshot({ path: evidencePath, fullPage: true });
  const evidence = { project, withMenu, phone, shellGeometry, appGeometry, tabCount, runtimeErrors, failedRequests, screenshot: evidencePath };
  writeFileSync(info.outputPath(`${project}.json`), JSON.stringify(evidence, null, 2));

  expect(runtimeErrors, 'No uncaught browser errors or console errors').toEqual([]);
  expect(failedRequests, 'No failed local or asset requests').toEqual([]);
});
