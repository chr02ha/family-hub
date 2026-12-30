// Shared UI helpers for the browser specs.
import { expect, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { join, resolve } from 'node:path';

export const isKiosk = (info: TestInfo): boolean => info.project.name === 'kiosk';

/** JSON call with the CSRF header every non-GET request needs. */
export async function call(request: APIRequestContext, method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, data?: unknown, token?: string) {
  const headers: Record<string, string> = { 'x-fh': '1' };
  if (token) headers['x-admin-token'] = token;
  return request.fetch(`./api${path}`, { method, headers, data });
}

/** Ingress only: change settings without a PIN. */
export async function setSettings(request: APIRequestContext, patch: Record<string, unknown>): Promise<void> {
  const r = await call(request, 'PUT', '/settings', patch);
  expect(r.ok(), await r.text()).toBeTruthy();
}

let kioskPin: string | null = null;
/**
 * Gives the kiosk backend a PIN, the way an ingress admin would have (the kiosk can never create the first one).
 * SECURITY: random per run, written only into this run's temp DB through the server's own hashing code.
 */
export function ensureKioskPin(): string {
  if (kioskPin) return kioskPin;
  const dataRoot = process.env.FH_E2E_DATA;
  if (!dataRoot) throw new Error('FH_E2E_DATA is set by playwright.config.ts');
  const pin = String(randomInt(100000, 1000000));
  const server = resolve(import.meta.dirname, '../../server');
  const code = `
    import { openDb } from ${JSON.stringify(join(server, 'db.ts'))};
    import { hashPin } from ${JSON.stringify(join(server, 'pin.ts'))};
    import { setSecret } from ${JSON.stringify(join(server, 'settings.ts'))};
    const db = openDb(process.env.DB_FILE);
    setSecret(db, 'pin_hash', await hashPin(process.env.PIN));
    db.close();`;
  execFileSync(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', '--input-type=module', '-e', code], {
    env: { ...process.env, DB_FILE: join(dataRoot, 'kiosk', 'family-hub.db'), PIN: pin },
  });
  kioskPin = pin;
  return pin;
}

export async function typePin(page: Page, pin: string): Promise<void> {
  const dialog = page.getByRole('dialog');
  for (const d of pin) await dialog.getByRole('button', { name: d, exact: true }).click();
  await dialog.getByRole('button', { name: 'OK', exact: true }).click();
}

/** Opens the admin sheet; on the kiosk it logs in with the PIN first. */
export async function openAdmin(page: Page, info: TestInfo): Promise<void> {
  // Not in edit mode: there the settings button gives its place to "arrange".
  await page.locator('.tools').getByRole('button', { name: 'Setări', exact: true }).click();
  if (isKiosk(info)) await typePin(page, ensureKioskPin());
  else {
    // With no PIN yet, the settings first ask for one.
    const later = page.getByRole('dialog').getByRole('button', { name: 'Nu acum' });
    await expect(later.or(page.getByRole('dialog').getByRole('heading', { name: /Setări|Settings/ }))).toBeVisible();
    if (await later.isVisible()) await later.click();
  }
  await expect(page.getByRole('dialog').getByRole('heading', { name: /Setări|Settings/ })).toBeVisible();
  await expect(page.getByRole('dialog').locator('.tabs:visible, .mobile-tabs select:visible')).toBeVisible();
}

export async function adminTab(page: Page, name: RegExp): Promise<void> {
  await page.getByRole('dialog').getByRole('tab', { name }).click();
}

/** Admin → General is split into collapsible sections: open one (no-op when already open). */
export async function adminSection(page: Page, name: string | RegExp): Promise<void> {
  const sec = page.getByRole('dialog').locator('details.sec').filter({ has: page.locator('summary', { hasText: name }) });
  if ((await sec.getAttribute('open')) === null) await sec.locator('summary').click();
  await expect(sec).toHaveAttribute('open', '');
}

export async function closeSheet(page: Page): Promise<void> {
  await page.getByRole('dialog').getByRole('button', { name: /Închide|Close/ }).first().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

export async function shot(page: Page, info: TestInfo, name: string): Promise<void> {
  await page.screenshot({ path: resolve(import.meta.dirname, 'screenshots', `${info.project.name}-${name}.png`) });
}

/** Interactive elements smaller than min x min CSS px, described for the failure message. */
export async function smallTargets(page: Page, min = 44): Promise<string[]> {
  return page.evaluate((m) => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [role=button], [role=tab]')) {
      const s = getComputedStyle(el);
      const b = el.getBoundingClientRect();
      if (s.visibility === 'hidden' || s.display === 'none' || b.width === 0 || b.height === 0) continue;
      if (b.width < m || b.height < m) out.push(`${(el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 30)} ${Math.round(b.width)}x${Math.round(b.height)}`);
    }
    return out;
  }, min);
}

/** Elements whose content is cut (scroll size > box) while overflow is hidden: clipped text or cards. */
export async function clipped(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      const s = getComputedStyle(el);
      // Deliberate multi-line truncation (line-clamp) keeps the full text in aria-label: not a layout bug.
      if (s.display === 'none' || el.closest('svg, .sr-only') || s.webkitLineClamp !== 'none') continue; // .sr-only: hidden on purpose (screen readers)
      const hidX = s.overflowX === 'hidden' || s.overflowX === 'clip';
      const hidY = s.overflowY === 'hidden' || s.overflowY === 'clip';
      if (hidX && el.scrollWidth > el.clientWidth + 1 && el.textContent?.trim()) out.push(`x: ${el.textContent.trim().slice(0, 30)}`);
      if (hidY && el.clientHeight > 40 && el.scrollHeight > el.clientHeight + 2 && !['HTML', 'BODY'].includes(el.tagName))
        out.push(`y: .${String(el.className).split(' ')[0]} ${el.scrollHeight}>${el.clientHeight}`);
    }
    return out;
  });
}

/**
 * axe-core (WCAG 2.0 / 2.1 / 2.2 A + AA) on the current screen. Injected with `page.evaluate`, which
 * the app's CSP does not block (an inline script tag would be, as it should). Returns "rule (impact): target" lines for
 * serious and critical findings only.
 */
export async function axeSerious(page: Page): Promise<string[]> {
  const src = readFileSync(resolve(import.meta.dirname, '../node_modules/axe-core/axe.min.js'), 'utf8');
  await page.evaluate(src);
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: Array<{ id: string; impact: string; nodes: Array<{ target: string[] }> }> }> } }).axe;
    const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] });
    return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').flatMap((v) => v.nodes.slice(0, 3).map((n) => `${v.id} (${v.impact}): ${n.target.join(' ')}`));
  });
}

/** Visible text set below `min` px (the wall's floor is --fs-xs = 16 px). Hidden, aria-hidden and SVG text are skipped. */
export async function smallText(page: Page, min = 16): Promise<string[]> {
  return page.evaluate((m) => {
    const out = new Set<string>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      const tx = n.textContent?.trim();
      if (!el || !tx || el.closest('svg, [aria-hidden="true"], .sr-only')) continue;
      const s = getComputedStyle(el);
      const b = el.getBoundingClientRect();
      if (s.visibility === 'hidden' || s.display === 'none' || b.width === 0 || b.bottom < 0 || b.top > innerHeight) continue;
      const fs = parseFloat(s.fontSize);
      if (fs < m - 0.5) out.add(`${Math.round(fs)}px: ${tx.slice(0, 30)}`);
    }
    return [...out];
  }, min);
}
