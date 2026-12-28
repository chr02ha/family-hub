// Free grid layout (edit mode): the layout is a setting; the server only accepts well-formed grids.
import assert from 'node:assert/strict';
import test from 'node:test';
import { GRID_COLS, GRID_ROWS, scaleLayout, validateLayout } from '../server/layout.ts';
import { migrate, openDb } from '../server/db.ts';
import { startStack } from './helpers.ts';
import { validateSettingsPatch } from '../server/settings.ts';

const H = { 'content-type': 'application/json', 'x-fh': '1' };

test('layout: refuses malformed grids (unknown blocks/pages, out of bounds, bad numbers, too many)', () => {
  const bad: unknown[] = [
    null,
    [],
    'x',
    { foo: {} },
    { global: [] },
    { global: { clock: [0, 0, 6] } },
    { global: { clock: [0, 0, 6, 0] } }, // zero height
    { global: { clock: [-1, 0, 6, 3] } },
    { global: { clock: [44, 0, 6, 3] } }, // past the right edge
    { global: { clock: [0, 29, 6, 3] } }, // past the bottom
    { global: { clock: [0.5, 0, 6, 3] } },
    { global: { clock: ['0', 0, 6, 3] } },
    { global: { nope: [0, 0, 6, 3] } },
    { global: { __proto__: [0, 0, 1, 1] } },
    { pages: { settings: {} } },
    { pages: { home: { 'family.members': [6, 1, 4, 4] } } }, // block of another page
    { pages: { home: { 'plan:abc': [6, 1, 4, 4] } } },
    { pages: { home: { 'plan:0': [6, 1, 4, 4] } } },
    { pages: { home: Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`plan:${i + 1}`, [0, 0, 1, 1]])) } },
  ];
  for (const b of bad) assert.equal(validateLayout(b), null, JSON.stringify(b));
  const ok = validateLayout({ global: { clock: [0, 0, 6, 4] }, pages: { home: { 'home.stats': [6, 11, 18, 4], 'plan:7': [6, 3, 9, 8] }, notes: {} } });
  assert.deepEqual(ok, { global: { clock: [0, 0, 6, 4] }, pages: { home: { 'home.stats': [6, 11, 18, 4], 'plan:7': [6, 3, 9, 8] }, notes: {} } });
  assert.deepEqual(validateLayout({ global: { tools: [GRID_COLS - 2, GRID_ROWS - 1, 2, 1] } }), { global: { tools: [46, 29, 2, 1] }, pages: {} });
});

test('layout: stored through the settings (admin only), shared by every screen; page order validated', async () => {
  const s = await startStack();
  try {
    const put = (body: unknown) => fetch(`${s.base}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify(body) });
    assert.equal((await put({ layout: { global: { clock: [0, 0, 50, 4] } } })).status, 400);
    assert.equal((await put({ pages_order: ['home', 'home'] })).status, 400);
    assert.equal((await put({ pages_order: ['home', 'settings'] })).status, 400);
    assert.equal((await put({ pages_order: 'home' })).status, 400);
    const layout = { global: { clock: [0, 0, 6, 4], weather: [0, 4, 6, 3] }, pages: { notes: { 'notes.shopping': [6, 1, 9, 14], 'notes.postits': [15, 1, 9, 14] } } };
    assert.equal((await put({ layout, pages_order: ['notes', 'home'] })).status, 200);
    const boot = (await (await fetch(`${s.base}/api/bootstrap`)).json()) as any;
    assert.deepEqual(boot.settings.layout, layout);
    assert.deepEqual(boot.settings.pages_order, ['notes', 'home']);
    assert.equal((await put({ layout: null })).status, 200); // null = default layout again
    assert.equal(((await (await fetch(`${s.base}/api/bootstrap`)).json()) as any).settings.layout, null);
    // The wall without an admin session cannot change it.
    s.config.trustIngress = false;
    assert.equal((await put({ layout })).status, 401);
  } finally {
    await s.stop();
  }
});

test('layout widgets: turn blocks off and add blocks of other pages; refuses unknown, duplicate or locked ones', () => {
  const bad: unknown[] = [
    { off: [] },
    { off: { global: ['nav'] } }, // the page tabs can never be turned off (no way back)
    { off: { global: ['tools'] } }, // nor the lock + pencil
    { off: { global: ['nope'] } },
    { off: { global: 'clock' } },
    { off: { notes: ['notes.shopping', 'notes.shopping'] } }, // duplicate
    { off: { notes: ['agenda.next'] } }, // not a block of this page (that would be "add")
    { off: { settings: [] } },
    { off: { __proto__: ['x'] } },
    { add: { home: ['home.stats'] } }, // already native here
    { add: { home: ['clock'] } }, // global blocks are on every page already
    { add: { home: ['notes.nope'] } },
    { add: { notes: ['plan:x'] } },
    { add: { notes: ['family.members', 'family.members'] } },
    { add: { global: ['notes.shopping'] } },
    { add: { notes: Array.from({ length: 41 }, (_, i) => `plan:${i + 1}`) } },
    { pages: { home: { 'notes.shopping': [6, 1, 4, 4] } } }, // a foreign block needs to be added first
  ];
  for (const b of bad) assert.equal(validateLayout(b), null, JSON.stringify(b));
  const ok = {
    global: {},
    pages: { home: { 'notes.shopping': [6, 1, 6, 6], 'plan:3': [12, 1, 12, 14] }, notes: { 'notes.postits': [6, 1, 18, 14] } },
    off: { global: ['clock', 'quote'], notes: ['notes.shopping'], home: ['plan:9'] },
    add: { home: ['notes.shopping'], agenda: ['plan:3', 'home.stats'] },
  };
  assert.deepEqual(validateLayout(ok), ok);
});

test('pages: rename built-in pages, create custom pages with added widgets; refusals; deleting one prunes its layout', async () => {
  const s = await startStack();
  try {
    const put = (body: unknown) => fetch(`${s.base}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify(body) });
    const boot = async () => ((await (await fetch(`${s.base}/api/bootstrap`)).json()) as any).settings;
    const P = (id: string, name: string | null, icon: string | null = null) => ({ id, name, icon });
    // Refusals first.
    for (const page_info of [
      'x',
      [P('settings', 'X')], // unknown page id
      [P('p0', 'X')], // custom ids start at p1
      [P('p1', null)], // a custom page needs a name
      [P('p1', '   ')],
      [P('p1', 'a'.repeat(25))],
      [P('p1', 'Tab\u0007')], // control characters
      [P('p1', 'X'), P('p1', 'Y')], // duplicate
      [P('family', 'X', '<svg>')], // icon key pattern
      [{ id: 'p1', name: 'X' }], // missing key
      [{ id: 'p1', name: 'X', icon: null, extra: 1 }],
      Array.from({ length: 9 }, (_, i) => P(`p${i + 1}`, `Pagina ${i + 1}`)), // more than 8 custom pages
    ]) assert.equal((await put({ page_info })).status, 400, JSON.stringify(page_info).slice(0, 80));
    // A layout or tab order naming a page that does not exist.
    assert.equal((await put({ layout: { global: {}, pages: { p1: {} } } })).status, 400);
    assert.equal((await put({ pages_order: ['p1', 'home'] })).status, 400);

    // Rename a built-in page, create one page with two widgets of other pages, in one go.
    const page_info = [P('family', 'Copiii', 'heart'), P('p1', 'Bucătărie', 'silverware')];
    const layout = {
      global: {},
      pages: { p1: { 'notes.shopping': [6, 1, 9, 14], 'agenda.next': [15, 1, 9, 6] } },
      add: { p1: ['notes.shopping', 'agenda.next'] },
    };
    assert.equal((await put({ page_info, layout, pages_order: ['p1', 'family'] })).status, 200);
    let st = await boot();
    assert.deepEqual(st.page_info, page_info);
    assert.deepEqual(st.layout.pages.p1, layout.pages.p1);
    assert.deepEqual(st.pages_order, ['p1', 'family']);
    // A custom page has no blocks of its own: nothing to turn off there, and only added blocks have a place.
    assert.equal((await put({ layout: { ...layout, off: { p1: ['notes.shopping'] } } })).status, 400);
    assert.equal((await put({ layout: { ...layout, pages: { p1: { 'home.stats': [0, 0, 6, 6] } } } })).status, 400);
    // Names are trimmed.
    assert.equal((await put({ page_info: [P('family', '  Copiii  ', 'heart'), P('p1', 'Bucătărie', 'silverware')] })).status, 200);
    assert.equal((await boot()).page_info[0].name, 'Copiii');

    // Deleting the page alone: its layout entries and tab position go with it, the rest stays.
    assert.equal((await put({ page_info: [P('family', 'Copiii', 'heart')] })).status, 200);
    st = await boot();
    assert.equal(st.layout.pages.p1, undefined);
    assert.equal(st.layout.add?.p1, undefined);
    assert.deepEqual(st.pages_order, ['family']);
    // The wall without an admin session cannot change pages.
    s.config.trustIngress = false;
    assert.equal((await put({ page_info: [] })).status, 401);
  } finally {
    await s.stop();
  }
});

test('block titles: optional name + visibility per page block; refuses globals, device widgets, bad text', async () => {
  const s = await startStack();
  try {
    const put = (body: unknown, h: Record<string, string> = H) => fetch(`${s.base}/api/settings`, { method: 'PUT', headers: h, body: JSON.stringify(body) });
    const T = (id: string, name: string | null, show = true) => ({ id, name, show });
    for (const block_titles of [
      'x',
      [T('clock', 'Ceas')], // global blocks: never
      [T('nav', null)],
      [T('group:1', 'X')], // device widgets have their own name
      [T('home.devices', 'X')], // legacy ids
      [T('__proto__', 'X')],
      [T('notes.shopping', '  ')],
      [T('notes.shopping', 'a'.repeat(41))],
      [T('notes.shopping', 'Lidl\u0000')],
      [T('notes.shopping', 'A'), T('notes.shopping', 'B')], // duplicate
      [{ id: 'notes.shopping', name: 'X', show: 'yes' }],
      [{ id: 'notes.shopping', name: 'X' }],
      [{ id: 'notes.shopping', name: 'X', show: true, html: '<b>' }],
      Array.from({ length: 61 }, (_, i) => T(`plan:${i + 1}`, null)),
    ]) assert.equal((await put({ block_titles })).status, 400, JSON.stringify(block_titles).slice(0, 80));
    const ok = [T('notes.shopping', ' Cumpărături Lidl '), T('agenda.next', 'Azi'), T('family.shared', null, false), T('plan:3', null, false)];
    assert.equal((await put({ block_titles: ok })).status, 200);
    const st = ((await (await fetch(`${s.base}/api/bootstrap`)).json()) as any).settings;
    assert.deepEqual(st.block_titles[0], T('notes.shopping', 'Cumpărături Lidl'));
    assert.equal(st.block_titles.length, 4);
  } finally {
    await s.stop();
  }
});

test('settings: hour cycle is 12 or 24 (an old "auto" becomes 24); accent is a preset or a hex colour', async () => {
  const s = await startStack();
  try {
    const put = (body: unknown) => fetch(`${s.base}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify(body) });
    const boot = async () => ((await (await fetch(`${s.base}/api/bootstrap`)).json()) as any).settings;
    assert.equal((await boot()).hour_cycle, 'h23');
    assert.equal((await boot()).accent, 'amber');
    for (const body of [{ hour_cycle: 'h24' }, { hour_cycle: 12 }, { accent: '#ff00' }, { accent: '#ff0000;}' }, { accent: '#gg0000' }, { accent: 'red; x' }, { accent: null }]) assert.equal((await put(body)).status, 400, JSON.stringify(body));
    assert.equal((await put({ hour_cycle: 'h12', accent: 'teal' })).status, 200);
    assert.deepEqual([(await boot()).hour_cycle, (await boot()).accent], ['h12', 'teal']);
    assert.equal((await put({ accent: '#AB12cd' })).status, 200);
    assert.equal((await boot()).accent, '#ab12cd');
    assert.equal((await put({ hour_cycle: 'auto' })).status, 200);
    assert.equal((await boot()).hour_cycle, 'h23');
    s.db.prepare("UPDATE settings SET value = '\"auto\"' WHERE key = 'hour_cycle'").run();
    assert.equal((await boot()).hour_cycle, 'h23');
  } finally {
    await s.stop();
  }
});

test('settings: agenda view, automatic night palette, return home, second clock zone: refusals first', async () => {
  const s = await startStack();
  try {
    const put = (b: unknown) => fetch(`${s.base}/api/settings`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-fh': '1' }, body: JSON.stringify(b) });
    for (const bad of [
      { agenda_view: 'month' }, { agenda_view: null }, { auto_night: 'yes' }, { home_return_minutes: -1 }, { home_return_minutes: 61 },
      { home_return_minutes: 2.5 }, { clock_zone2: 'Mars/Base' }, { clock_zone2: 5 }, { clock_zone2: '' }, { good_morning: 1 }, { frame_on_this_day: 'no' }, { frame_albums: 'vara' },
    ]) assert.equal((await put(bad)).status, 400, JSON.stringify(bad));
    const r = await (await put({ agenda_view: 'week', auto_night: true, home_return_minutes: 10, clock_zone2: 'America/Toronto', good_morning: false })).json();
    assert.equal(r.good_morning, false);
    assert.equal(r.agenda_view, 'week');
    assert.equal(r.auto_night, true);
    assert.equal(r.home_return_minutes, 10);
    assert.equal(r.clock_zone2, 'America/Toronto');
    assert.equal((await (await put({ clock_zone2: null })).json()).clock_zone2, null);
  } finally {
    await s.stop();
  }
});

test('finer grid: 48 x 30; migration 18 doubles a stored 24 x 15 layout; scaleLayout leaves odd shapes alone', () => {
  assert.equal(GRID_COLS, 48);
  assert.equal(GRID_ROWS, 30);
  const old = { global: { clock: [0, 0, 6, 2], nav: [6, 0, 18, 1] }, pages: { home: { 'plan:1': [6, 1, 18, 14] } }, off: { home: ['group:2'] }, add: { notes: ['family.members'] } };
  const db = openDb(':memory:');
  migrate(db, 17);
  db.prepare(`INSERT INTO settings (key, value) VALUES ('layout', ?)`).run(JSON.stringify(old));
  migrate(db);
  const now = JSON.parse((db.prepare(`SELECT value FROM settings WHERE key = 'layout'`).get() as { value: string }).value);
  assert.deepEqual(now, { global: { clock: [0, 0, 12, 4], nav: [12, 0, 36, 2] }, pages: { home: { 'plan:1': [12, 2, 36, 28] } }, off: { home: ['group:2'] }, add: { notes: ['family.members'] } });
  assert.ok(validateLayout(now));
  // a null layout stays null; nonsense passes through untouched (the validator refuses it later)
  const db2 = openDb(':memory:');
  migrate(db2, 17);
  db2.prepare(`INSERT INTO settings (key, value) VALUES ('layout', 'null')`).run();
  migrate(db2);
  assert.equal((db2.prepare(`SELECT value FROM settings WHERE key = 'layout'`).get() as { value: string }).value, 'null');
  assert.deepEqual(scaleLayout({ global: { clock: 'x' }, pages: 5 }, 2), { global: { clock: 'x' }, pages: 5 });
  assert.equal(scaleLayout('x', 2), 'x');
});

test('photo widget: belongs to no page, can be added to any page and sized; its look is validated', () => {
  const v = (l: unknown) => validateLayout(l, ['p1']) !== null;
  assert.ok(v({ global: {}, pages: { family: { photo: [12, 2, 10, 8] } }, add: { family: ['photo'] } }));
  assert.ok(v({ global: {}, pages: { p1: { photo: [12, 2, 36, 28] } }, add: { p1: ['photo'] } }));
  assert.ok(!v({ global: {}, pages: { family: { photo: [12, 2, 10, 8] } } }), 'placed only once added');
  assert.ok(!v({ global: { photo: [0, 0, 4, 4] }, pages: {} }), 'not a global block');
  assert.ok(!v({ global: {}, pages: {}, off: { family: ['photo'] } }), 'nothing to turn off: it is removed from add');
  assert.ok(!v({ global: {}, pages: {}, add: { family: ['photo', 'photo'] } }));
  const p = (b: unknown) => validateSettingsPatch(b).ok;
  assert.ok(p({ photo_widget: { border: 'wood' } }) && p({ photo_widget: { interval_s: 10, fit: 'contain' } }) && p({ photo_widget: { border: 'none' } }));
  assert.ok(!p({ photo_widget: { border: 'gold' } }) && !p({ photo_widget: { interval_s: 5 } }) && !p({ photo_widget: { interval_s: 601 } }));
  assert.ok(!p({ photo_widget: { fit: 'fill' } }) && !p({ photo_widget: { colour: 'red' } }) && !p({ photo_widget: null }));
  assert.ok(p({ block_titles: [{ id: 'photo', name: 'Vacanțe', show: true }] }));
});

test('photo frame items: built-ins and dashboard values only, bounded', () => {
  assert.equal(validateSettingsPatch({ frame_items: ['weather', 'event', 'shopping', 'b:12'] }).ok, true);
  assert.equal(validateSettingsPatch({ frame_items: [] }).ok, true);
  for (const bad of [['sensor.secret'], ['b:0'], ['weather', 'weather'], ['b:1', 'b:2', 'b:3', 'b:4', 'b:5', 'b:6', 'b:7'], 'weather']) {
    assert.equal(validateSettingsPatch({ frame_items: bad }).ok, false, JSON.stringify(bad));
  }
});
