// Temporary: walks every page and dialog, saves screenshots and automatic findings for a manual UI review.
import { test, type APIRequestContext, type Page } from '@playwright/test';
import { appendFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { PORTS } from '../playwright.config';
import { axeSerious, call, clipped, smallTargets, smallText } from './helpers';
import { fakeHa } from './fake';

const OUT = resolve(import.meta.dirname, '../review-out');
mkdirSync(OUT, { recursive: true });
const note = (o: unknown) => appendFileSync(`${OUT}/report.jsonl`, `${JSON.stringify(o)}\n`);
const sizes = { wall: [1920, 1200], laptop: [1280, 720], hub: [1024, 600], tablet: [800, 1280], phone: [390, 844] } as const;
let errors: string[] = [];

async function snap(page: Page, name: string): Promise<void> {
  try {
    await page.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 55 });
    const hscroll = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    note({ name, hscroll, clipped: (await clipped(page)).slice(0, 12), small: (await smallTargets(page)).slice(0, 12),
      text: (await smallText(page, 12)).slice(0, 8), axe: (await axeSerious(page)).slice(0, 8), errors: errors.splice(0).slice(0, 5) });
  } catch (e) {
    note({ name, failed: String(e).slice(0, 200) });
  }
}

async function send(request: APIRequestContext, method: 'POST' | 'PUT' | 'PATCH', path: string, data: unknown): Promise<any> {
  const r = await call(request, method, path, data);
  if (!r.ok()) note({ seed: `${method} ${path}`, status: r.status(), sent: JSON.stringify(data).slice(0, 80), body: (await r.text()).slice(0, 160) });
  return r.ok() ? r.json() : null;
}

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

test.describe.configure({ mode: 'serial' });

test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  page.setDefaultTimeout(4000);
});

test('seed', async ({ page, request }) => {
  // First run, before any data: what a new family sees.
  await page.goto('./');
  await page.waitForTimeout(2500);
  await snap(page, 'first-run-wall');
  await page.setViewportSize({ width: 390, height: 844 });
  await snap(page, 'first-run-phone');

  await send(request, 'PUT', '/settings', { modules: { family: true, agenda: true, notes: true, home: true, nvr: true, advent: true } });
  const members: any[] = [];
  for (const m of [{ name: 'Mama', role: 'parent', color: 'c1', avatar: '🦉' }, { name: 'Ana-Maria', role: 'child', age: 7, color: 'c6', avatar: '🦊' }, { name: 'Radu', role: 'child', age: 10, color: 'c4', avatar: '🐢' }])
    members.push(await send(request, 'POST', '/admin/members', m));
  const [mama, ana, radu] = members;
  const chores: Array<[string, string, string, number[]]> = [['Spălat pe dinți', '🪥', 'morning', [ana?.id, radu?.id]], ['Făcut patul', '🛏️', 'morning', [ana?.id]], ['Teme la matematică și limba română', '📚', 'afternoon', [radu?.id]], ['Strâns jucăriile', '🧸', 'evening', [ana?.id]], ['Dus gunoiul', '🗑️', 'evening', [mama?.id]]];
  for (const [title, icon, part_of_day, assignees] of chores) await send(request, 'POST', '/admin/chores', { title, icon, points: 2, part_of_day, assign_mode: 'each_of', assignees });
  await send(request, 'POST', '/admin/chores', { title: 'Udat florile', icon: '🪴', points: 5, part_of_day: 'afternoon', assign_mode: 'any_of', assignees: [ana?.id, radu?.id] });
  await send(request, 'POST', '/admin/rewards', { member_id: ana?.id, title: 'Înghețată', icon: '🍦', cost: 10 });
  await send(request, 'POST', '/admin/rewards', { member_id: radu?.id, title: 'O oră de jocuri pe calculator', icon: '🎮', cost: 30 });
  for (const text of ['Lapte', 'Pâine', 'Ouă', 'Detergent de rufe pentru culori', 'Mere', 'Cafea']) await send(request, 'POST', '/admin/notes', { kind: 'shopping', text });
  await send(request, 'POST', '/admin/notes', { kind: 'note', text: 'Ședință cu părinții joi la 18:00, sala 12', pinned: true });
  await send(request, 'POST', '/admin/notes', { kind: 'note', text: 'Sunat la instalator' });
  await send(request, 'PUT', '/admin/calendars', { links: [{ entity_id: 'calendar.family' }, { entity_id: 'calendar.ana', member_id: ana?.id }] });
  await send(request, 'POST', '/admin/events', { summary: 'Antrenament de înot', all_day: false, start: `${day(0)}T17:00`, end: `${day(0)}T18:00`, member_id: ana?.id });
  await send(request, 'POST', '/admin/events', { summary: 'Vizită la bunici', all_day: true, start: day(1), end: day(2), member_id: null });
  await send(request, 'POST', '/admin/countdowns', { title: 'Vacanța de schi', icon: '⛷️', date: day(20) });
  const groups: Array<[string, string, string[]]> = [
    ['Lumini și prize', 'tiles', ['light.living', 'light.kitchen', 'light.bedroom', 'light.wled', 'switch.coffee', 'switch.garden_lights']],
    ['Climă', 'tiles', ['climate.living', 'fan.purifier', 'sensor.living_temperature', 'sensor.bedroom_humidity']],
    ['Media și casă', 'tiles', ['media_player.tv', 'media_player.kitchen_speaker', 'vacuum.robot', 'valve.zone_1', 'lock.front_door', 'camera.gate', 'camera.garden']],
    ['Scene', 'tiles', ['scene.leaving', 'scene.goodnight', 'script.story_time']],
  ];
  for (const [name, style, ids] of groups) {
    const g = await send(request, 'POST', '/admin/groups', { name, style });
    for (const entity_id of ids) await send(request, 'POST', '/admin/bindings', { entity_id, group: g?.id });
  }
  const sources = await (await request.get('./api/admin/plans/sources')).json();
  const hub = sources.dashboards.find((d: any) => d.title === 'GoogleHub');
  await send(request, 'POST', '/admin/plans/import', { dashboard: hub.url_path, card: 0, name: 'Parter' });
  await send(request, 'POST', '/admin/plans/import', { dashboard: hub.url_path, card: 1, name: 'Etaj' });
  await send(request, 'POST', '/admin/alert-rules', { entity_id: 'binary_sensor.kids_window', condition: 'state', value: 'on', message: 'Geamul din camera copiilor e deschis', severity: 'warning' });
  await send(request, 'PUT', '/settings', { nvr_cameras: ['camera.gate', 'camera.garden'] });
  await fakeHa.setState(request, 'binary_sensor.kids_window', 'on');
});

async function home(page: Page, size: keyof typeof sizes): Promise<void> {
  const [width, height] = sizes[size];
  await page.setViewportSize({ width, height });
  await page.goto('./');
  await page.locator('nav.pages .tabbtn').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
}
const tab = async (page: Page, i: number) => { await page.locator('nav.pages .tabbtn').nth(i).click({ force: true }); await page.waitForTimeout(1200); };

for (const size of Object.keys(sizes) as Array<keyof typeof sizes>) {
  test(`pages ${size}`, async ({ page }) => {
    await home(page, size);
    const n = await page.locator('nav.pages .tabbtn').count();
    for (let i = 0; i < n; i++) {
      await tab(page, i);
      await snap(page, `page${i}-${size}`);
      // Phones and portrait tablets scroll: what is below the fold.
      if (size === 'phone' || size === 'tablet') {
        for (let s = 1; s <= 3; s++) {
          const more = await page.evaluate((s) => {
            const before = scrollY; scrollTo(0, s * (innerHeight - 100)); return scrollY !== before;
          }, s);
          if (!more) break;
          await page.waitForTimeout(400);
          await snap(page, `page${i}-${size}-s${s}`);
        }
        await page.evaluate(() => scrollTo(0, 0));
      }
    }
  });
}

/** Clicks one button of every kind on each page and saves whatever opens. */
for (const size of ['laptop', 'phone'] as const) {
  test(`dialogs ${size}`, async ({ page }) => {
    await home(page, size);
    const n = await page.locator('nav.pages .tabbtn').count();
    for (let i = 0; i < n; i++) {
      await home(page, size);
      await tab(page, i);
      const keys: string[] = await page.evaluate(() => {
        const seen = new Set<string>();
        document.querySelectorAll<HTMLElement>('main button, main [role=button]').forEach((el) => {
          if (el.closest('nav.pages') || !el.getBoundingClientRect().width) return;
          const cls = [...el.classList].filter((c) => !c.startsWith('svelte-')).join('.');
          const block = el.closest('[data-block]')?.getAttribute('data-block')?.replace(/:\d+/, '') ?? 'x';
          const key = `${block}~${cls}`;
          if (!seen.has(key)) { seen.add(key); el.dataset.review = key; }
        });
        return [...seen];
      });
      for (const [k, key] of keys.slice(0, 22).entries()) {
        try {
          await home(page, size);
          await tab(page, i);
          await page.evaluate(() => {
            const seen = new Set<string>();
            document.querySelectorAll<HTMLElement>('main button, main [role=button]').forEach((el) => {
              if (el.closest('nav.pages') || !el.getBoundingClientRect().width) return;
              const cls = [...el.classList].filter((c) => !c.startsWith('svelte-')).join('.');
              const block = el.closest('[data-block]')?.getAttribute('data-block')?.replace(/:\d+/, '') ?? 'x';
              const key = `${block}~${cls}`;
              if (!seen.has(key)) { seen.add(key); el.dataset.review = key; }
            });
          });
          const el = page.locator(`[data-review="${key}"]`).first();
          await el.click();
          await page.waitForTimeout(900);
          const opened = await page.locator('[role=dialog]').count();
          note({ click: `${size} page${i} ${key}`, opened, label: k });
          if (opened) await snap(page, `dlg-${size}-p${i}-${k}`);
        } catch (e) {
          note({ click: `${size} page${i} ${key}`, failed: String(e).split('\n')[0] });
        }
      }
    }
  });
}

test('long press', async ({ page }) => {
  for (const size of ['laptop', 'phone'] as const) {
    await home(page, size);
    const n = await page.locator('nav.pages .tabbtn').count();
    for (let i = 0; i < n; i++) {
      await tab(page, i);
      const tiles = page.locator('main .tile');
      for (const j of [0, 4, 9, 13]) {
        try {
          if (j >= (await tiles.count())) continue;
          await tiles.nth(j).scrollIntoViewIfNeeded();
          const b = (await tiles.nth(j).boundingBox())!;
          await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
          await page.mouse.down(); await page.waitForTimeout(800); await page.mouse.up();
          await page.waitForTimeout(700);
          if (await page.locator('[role=dialog]').count()) { await snap(page, `hold-${size}-p${i}-${j}`); await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
        } catch (e) {
          note({ hold: `${size} p${i} ${j}`, failed: String(e).split('\n')[0] });
        }
      }
    }
  }
});

async function openSettings(page: Page): Promise<void> {
  const btn = page.getByRole('button', { name: 'Setări', exact: true }).first();
  if (!(await btn.count())) { note({ noSettingsButton: page.viewportSize(), buttons: await page.locator('.tools button, nav button').evaluateAll((b) => b.map((x) => x.getAttribute('aria-label') ?? x.textContent)) }); await snap(page, `no-settings-${page.viewportSize()!.width}`); return; }
  await btn.scrollIntoViewIfNeeded();
  await btn.click();
  await page.waitForTimeout(800);
  const later = page.getByRole('dialog').getByRole('button', { name: 'Nu acum' });
  if (await later.isVisible()) { await snap(page, `pin-prompt-${page.viewportSize()!.width}`); await later.click(); await page.waitForTimeout(600); }
}

test('settings', async ({ page }) => {
  await home(page, 'laptop');
  await openSettings(page);
  await page.setViewportSize({ width: 1280, height: 2200 });
  const tabs = page.getByRole('dialog').getByRole('tab');
  const n = await tabs.count();
  note({ settingsTabs: await tabs.allInnerTexts() });
  for (let i = 0; i < n; i++) {
    try {
      await tabs.nth(i).click();
      await page.waitForTimeout(900);
      await snap(page, `set${i}`);
      const secs = page.getByRole('dialog').locator('details.sec');
      const count = await secs.count();
      if (count) {
        for (let s = 0; s < count; s++) {
          await secs.nth(s).evaluate((d) => { d.parentElement!.querySelectorAll('details').forEach((o) => (o.open = o === d)); (d as HTMLDetailsElement).open = true; });
          await page.waitForTimeout(500);
          await snap(page, `set${i}-sec${s}`);
        }
      }
      const add = page.getByRole('dialog').getByRole('button', { name: /^(Adaugă|Nou|Creează|\+)/ }).first();
      if (await add.isVisible()) {
        await add.click();
        await page.waitForTimeout(900);
        await snap(page, `set${i}-add`);
        await home(page, 'laptop'); await openSettings(page); await page.setViewportSize({ width: 1280, height: 2200 });
      }
    } catch (e) {
      note({ settingsTab: i, failed: String(e).split('\n')[0] });
    }
  }
  await home(page, 'phone');
  await openSettings(page).catch((e) => note({ phoneSettings: String(e).slice(0, 300) }));
  await snap(page, 'set-phone');
  const select = page.getByRole('dialog').locator('.mobile-tabs select');
  if (await select.count()) {
    const values = await select.locator('option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
    for (const [i, v] of values.entries()) { await select.selectOption(v); await page.waitForTimeout(700); await snap(page, `set-phone-${i}`); }
  }
});

test('edit mode, idle screens, english, pairing', async ({ page, browser }) => {
  for (const size of ['laptop', 'phone'] as const) {
    await home(page, size);
    try {
      await openSettings(page);
      await snap(page, `settings-top-${size}`);
    } catch (e) { note({ settings: String(e).split('\n')[0] }); }
    await home(page, size);
    const tools = await page.locator('.tools button').evaluateAll((b) => b.map((x) => x.getAttribute('aria-label') ?? x.textContent));
    note({ tools: size, names: tools });
    for (let t = 0; t < tools.length; t++) {
      try {
        await home(page, size);
        await page.locator('.tools button').nth(t).click();
        await page.waitForTimeout(1500);
        await snap(page, `tool-${size}-${t}`);
        // Edit mode: the add-widget sheet and a block's own sheet.
        const add = page.getByRole('button', { name: /Adaugă (un )?(widget|element)|^Adaugă widget/ }).first();
        if (await add.isVisible()) { await add.click(); await page.waitForTimeout(900); await snap(page, `addwidget-${size}`); }
      } catch (e) { note({ tool: `${size} ${t}`, failed: String(e).split('\n')[0] }); }
    }
  }
  await send(page.request, 'PUT', '/settings', { language: 'en' });
  await home(page, 'laptop');
  for (let i = 0; i < (await page.locator('nav.pages .tabbtn').count()); i++) { await tab(page, i); await snap(page, `en-page${i}`); }
  await send(page.request, 'PUT', '/settings', { language: 'ro', palette: 'night' });
  await home(page, 'laptop');
  for (const i of [0, 3]) { try { await tab(page, i); await snap(page, `night-page${i}`); } catch { /* fewer pages */ } }
  await send(page.request, 'PUT', '/settings', { palette: 'contrast' });
  await home(page, 'laptop');
  await snap(page, 'contrast-home');
  await send(page.request, 'PUT', '/settings', { palette: 'light' });
  // A screen that was never paired, and the phone page that approves it.
  for (const [w, h, n] of [[1280, 720, 'laptop'], [390, 844, 'phone']] as const) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'ro-RO' });
    const p = await ctx.newPage();
    await p.goto(`http://127.0.0.1:${PORTS.kiosk}/`);
    await p.waitForTimeout(2500);
    await snap(p, `pairing-${n}`);
    await ctx.close();
  }
});
