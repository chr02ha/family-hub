// Notes page backed by HA To-do lists: shopping = "Shopping list",
// post-its = a Local To-do list (created once when missing); pins stay local (uid only).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startStack, waitFor } from './helpers.ts';

const H = { 'content-type': 'application/json', 'x-fh': '1' };
const j = (r: Response): Promise<any> => r.json();

test('todo: the notes list is created once in HA when missing, never when it exists', async () => {
  const s = await startStack({ quotes: true });
  try {
    await waitFor(() => s.fake.createdLists.length === 2);
    assert.deepEqual(s.fake.createdLists, ['Notițe', 'Gândul zilei']);
    let lists: any;
    for (let i = 0; i < 100 && !lists?.notes; i++) {
      lists = (await j(await fetch(`${s.base}/api/notes`))).lists;
      if (!lists.notes) await new Promise((r) => setTimeout(r, 20));
    }
    assert.deepEqual(lists, { shopping: 'todo.shopping_list', notes: 'todo.notite' });
  } finally {
    await s.stop();
  }
  const t = await startStack({ notesList: true, quotes: true });
  try {
    await waitFor(() => t.fake.createdLists.length === 1);
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(t.fake.createdLists, ['Gândul zilei']); // the notes list existed already
  } finally {
    await t.stop();
  }
});

test('todo: notes and shopping items are HA items; the wall only ticks shopping; pins stay local', async () => {
  const s = await startStack({ notesList: true });
  try {
    const call = (method: string, p: string, b?: unknown) => fetch(`${s.base}${p}`, { method, headers: H, body: b === undefined ? undefined : JSON.stringify(b) });
    const shop = () => s.fake.todos.get('todo.shopping_list')!;
    const notesInHa = () => s.fake.todos.get('todo.notite')!;

    const milk = await j(await call('POST', '/api/admin/notes', { kind: 'shopping', text: 'Lapte' }));
    assert.equal(typeof milk.id, 'string');
    assert.deepEqual(shop().map((i) => i.summary), ['Lapte']);
    const key = await j(await call('POST', '/api/admin/notes', { kind: 'note', text: 'Cheia e la vecini', pinned: true }));
    assert.equal(key.pinned, true);
    assert.deepEqual(notesInHa().map((i) => i.summary), ['Cheia e la vecini']);
    assert.equal((await call('POST', '/api/admin/notes', { kind: 'note', text: '' })).status, 400);
    assert.equal((await call('POST', '/api/admin/notes', { kind: 'todo', text: 'x' })).status, 400);
    assert.equal((await call('POST', '/api/admin/notes', { kind: 'note', text: 'x', list: 'todo.other' })).status, 400); // a browser never names a list

    // the pin is ours (not in HA): the photo frame gets the text through /api/agenda
    assert.ok(!JSON.stringify([...s.fake.todos.values()]).includes('pinned'));
    assert.deepEqual((await j(await fetch(`${s.base}/api/agenda`))).pinned.map((n: any) => n.text), ['Cheia e la vecini']);

    // the wall: tick a shopping item (HA status), nothing else without a session
    s.config.trustIngress = false;
    assert.equal((await call('POST', '/api/admin/notes', { kind: 'note', text: 'x' })).status, 401);
    assert.equal((await call('DELETE', `/api/admin/notes/${key.id}`)).status, 401);
    const r = await call('POST', `/api/notes/${milk.id}/toggle`, {});
    assert.equal(r.status, 200);
    assert.equal(shop()[0]!.status, 'completed');
    assert.equal((await call('POST', `/api/notes/${key.id}/toggle`, {})).status, 404); // only shopping items
    assert.equal((await call('POST', '/api/notes/..%2F/toggle', {})).status, 404);
    s.config.trustIngress = true;

    // rename, move to the other list, delete, clear ticked
    assert.equal((await call('PATCH', `/api/admin/notes/${key.id}`, { text: 'Cheia e la Ana' })).status, 200);
    assert.equal(notesInHa()[0]!.summary, 'Cheia e la Ana');
    const moved = await j(await call('PATCH', `/api/admin/notes/${key.id}`, { kind: 'shopping' }));
    assert.equal(moved.kind, 'shopping');
    assert.equal(notesInHa().length, 0);
    assert.deepEqual(shop().map((i) => i.summary), ['Lapte', 'Cheia e la Ana']);
    assert.equal((await call('DELETE', `/api/admin/notes/${moved.id}`)).status, 200);
    assert.equal((await call('PATCH', `/api/admin/notes/${moved.id}`, { text: 'x' })).status, 404);
    assert.equal((await call('POST', '/api/admin/notes/clear-done', {})).status, 200);
    assert.equal(shop().length, 0);
  } finally {
    await s.stop();
  }
});

test('todo: items added elsewhere (HA app) appear live; a pin goes when its item goes', async () => {
  const s = await startStack({ notesList: true });
  try {
    const uid = s.fake.addTodo('todo.shopping_list', 'Pâine');
    const ids = async () => (await j(await fetch(`${s.base}/api/notes`))).notes.map((n: any) => n.id);
    for (let i = 0; i < 100 && !(await ids()).includes(uid); i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok((await ids()).includes(uid));
    const n = await j(await fetch(`${s.base}/api/admin/notes`, { method: 'POST', headers: H, body: JSON.stringify({ kind: 'note', text: 'Bilet', pinned: true }) }));
    assert.equal(s.db.prepare('SELECT COUNT(*) AS c FROM todo_pins').get()!.c, 1);
    // removed in the HA app: the push prunes the local pin
    s.fake.todos.set('todo.notite', []);
    s.fake.addTodo('todo.notite', 'Altceva');
    await waitFor(() => (s.db.prepare('SELECT COUNT(*) AS c FROM todo_pins').get() as { c: number }).c === 0);
    assert.ok(!(await ids()).includes(n.id));
    // a note ticked in the HA app leaves the wall
    const done = s.fake.addTodo('todo.notite', 'Făcut', 'completed');
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(!(await ids()).includes(done));
  } finally {
    await s.stop();
  }
});

test('todo: order is kept in HA per list; reorder is admin only and must list every item', async () => {
  const s = await startStack({ notesList: true });
  try {
    const post = (b: unknown) => fetch(`${s.base}/api/admin/notes`, { method: 'POST', headers: H, body: JSON.stringify(b) }).then(j);
    const a = await post({ kind: 'shopping', text: 'Lapte' });
    const b = await post({ kind: 'shopping', text: 'Pâine' });
    const c = await post({ kind: 'note', text: 'Bilet' });
    const order = (ids: unknown) => fetch(`${s.base}/api/admin/notes-order`, { method: 'PUT', headers: H, body: JSON.stringify({ ids }) });
    const list = async () => (await j(await fetch(`${s.base}/api/notes`))).notes.map((n: any) => n.id);
    assert.deepEqual(await list(), [a.id, b.id, c.id]);
    assert.equal((await order([b.id, a.id])).status, 409); // missing one
    assert.equal((await order([1])).status, 400);
    assert.equal((await order([c.id, b.id, a.id])).status, 200);
    assert.deepEqual(s.fake.todos.get('todo.shopping_list')!.map((i) => i.uid), [b.id, a.id]); // moved in HA
    assert.deepEqual(await list(), [b.id, a.id, c.id]); // shopping list first, then the notes
    s.config.trustIngress = false;
    assert.equal((await order([a.id, b.id, c.id])).status, 401);
  } finally {
    await s.stop();
  }
});

test('todo: the lists can be chosen in settings; read-only lists refuse writes', async () => {
  const s = await startStack({ notesList: true });
  try {
    const put = (b: unknown) => fetch(`${s.base}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify(b) });
    assert.equal((await put({ todo_notes: 'light.living' })).status, 400);
    assert.equal((await put({ todo_notes: 'todo.read_only' })).status, 200);
    let notes: any;
    for (let i = 0; i < 100; i++) {
      notes = await j(await fetch(`${s.base}/api/notes`));
      if (notes.lists.notes === 'todo.read_only' && notes.notes.length) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.deepEqual(notes.notes.map((n: any) => n.text), ['Nu se poate schimba']);
    const r = await fetch(`${s.base}/api/admin/notes`, { method: 'POST', headers: H, body: JSON.stringify({ kind: 'note', text: 'x' }) });
    assert.equal(r.status, 409);
    assert.equal((await r.json()).error, 'todo_not_supported');
    // HA down: 503, not a crash
    assert.equal((await put({ todo_notes: 'todo.missing' })).status, 200);
    assert.equal((await fetch(`${s.base}/api/admin/notes`, { method: 'POST', headers: H, body: JSON.stringify({ kind: 'note', text: 'x' }) })).status, 503);
  } finally {
    await s.stop();
  }
});

test('todo: the quotes list is created and filled once from the fixed list; one open item per day', async () => {
  let now = new Date('2026-12-16T10:00:00Z');
  const s = await startStack({ notesList: true, quotes: true, now: () => now });
  try {
    const { QUOTES } = await import('../server/quotes.ts');
    await waitFor(() => (s.fake.todos.get('todo.gandul_zilei')?.length ?? 0) === QUOTES.length, 10_000);
    const list = s.fake.todos.get('todo.gandul_zilei')!;
    assert.deepEqual(list.map((i) => i.summary), QUOTES.map((q) => q.en)); // family language (English by default), fixed order
    const quote = async () => (await j(await fetch(`${s.base}/api/quote`))).text as string | null;
    let today: string | null = null;
    for (let i = 0; i < 100 && !today; i++) {
      today = await quote();
      if (!today) await new Promise((r) => setTimeout(r, 20));
    }
    assert.ok(QUOTES.some((q) => q.ro === today));
    assert.equal(await quote(), today, 'same thought all day');
    // "Another one": skip = the next open item, refusals first.
    for (const bad of ['-1', 'x', '100', '1.5']) assert.equal((await fetch(`${s.base}/api/quote?skip=${bad}`)).status, 400, bad);
    const other = (await j(await fetch(`${s.base}/api/quote?skip=1`))).text;
    assert.ok(other && other !== today);
    assert.equal(await quote(), today, 'skipping does not change the day\'s thought');
    now = new Date('2026-12-17T10:00:00Z');
    const tomorrow = await quote();
    assert.notEqual(tomorrow, today);
    // ticked in the HA app = skipped
    list.find((i) => i.summary === tomorrow)!.status = 'completed';
    s.fake.addTodo('todo.gandul_zilei', 'Un gând nou de la părinți');
    for (let i = 0; i < 100 && (await quote()) === tomorrow; i++) await new Promise((r) => setTimeout(r, 20));
    assert.notEqual(await quote(), tomorrow);
    // emptied on purpose: never refilled; turned off: nothing shown
    s.fake.todos.set('todo.gandul_zilei', []);
    s.fake.addTodo('todo.gandul_zilei', 'Singurul gând');
    for (let i = 0; i < 100 && (await quote()) !== 'Singurul gând'; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(await quote(), 'Singurul gând');
    assert.equal(s.fake.createdLists.length, 1);
    await fetch(`${s.base}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify({ quote_enabled: false }) });
    assert.equal(await quote(), null);
    assert.equal((await fetch(`${s.base}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify({ todo_quotes: 'calendar.x' }) })).status, 400);
  } finally {
    await s.stop();
  }
});

test('todo: post-its are placed freely (x / y steps), admin only, validated, kept by a look change, pruned with the item', async () => {
  const s = await startStack({ notesList: true });
  try {
    const call = (method: string, p: string, b?: unknown) => fetch(`${s.base}${p}`, { method, headers: H, body: b === undefined ? undefined : JSON.stringify(b) });
    const a = await j(await call('POST', '/api/admin/notes', { kind: 'note', text: 'Unu' }));
    const b = await j(await call('POST', '/api/admin/notes', { kind: 'note', text: 'Doi' }));
    const milk = await j(await call('POST', '/api/admin/notes', { kind: 'shopping', text: 'Lapte' }));
    const places = (body: unknown) => call('PUT', '/api/admin/notes-places', body);

    // refusals first
    for (const bad of [null, [], {}, { places: [] }, { places: 'x' }, { places: [{ id: a.id, x: 0 }] }, { places: [{ id: a.id, x: -1, y: 0 }] },
      { places: [{ id: a.id, x: 100, y: 0 }] }, { places: [{ id: a.id, x: 0, y: 1000 }] }, { places: [{ id: a.id, x: 1.5, y: 0 }] },
      { places: [{ id: a.id, x: null, y: null }] }, { places: [{ id: a.id, x: 0, y: 0, w: 2 }] }, { places: [{ id: '../x', x: 0, y: 0 }] },
      { places: [{ id: a.id, x: 0, y: 0 }, { id: a.id, x: 1, y: 1 }] }, { places: [{ id: a.id, x: 0, y: 0 }], extra: 1 }]) {
      assert.equal((await places(bad)).status, 400, JSON.stringify(bad));
    }
    assert.equal((await places({ places: Array.from({ length: 201 }, (_, i) => ({ id: `n${i}`, x: 0, y: 0 })) })).status, 400);
    assert.equal((await places({ places: [{ id: milk.id, x: 0, y: 0 }] })).status, 400); // only post-its
    assert.equal((await places({ places: [{ id: 'nope', x: 0, y: 0 }] })).status, 404);
    assert.equal((await call('POST', '/api/admin/notes-places', { places: [{ id: a.id, x: 0, y: 0 }] })).status, 405);
    s.config.trustIngress = false;
    assert.equal((await places({ places: [{ id: a.id, x: 0, y: 0 }] })).status, 401);
    s.config.trustIngress = true;
    // the look PUT: x / y together, in range
    const AUTO = { color: null, fold: null, w: null, h: null };
    for (const bad of [{ ...AUTO, x: 1 }, { ...AUTO, x: 1, y: -1 }, { ...AUTO, x: 1, y: null }, { ...AUTO, x: 'a', y: 0 }]) {
      assert.equal((await call('PUT', `/api/admin/notes/${a.id}/look`, bad)).status, 400, JSON.stringify(bad));
    }

    // stored locally, both at once (nothing changes on a refused list)
    assert.equal((await places({ places: [{ id: a.id, x: 3, y: 0 }, { id: b.id, x: 0, y: 7 }] })).status, 200);
    const get = async (id: string) => (await j(await fetch(`${s.base}/api/notes`))).notes.find((n: any) => n.id === id);
    assert.deepEqual((await get(a.id)).look, { ...AUTO, x: 3, y: 0 });
    assert.deepEqual((await get(b.id)).look, { ...AUTO, x: 0, y: 7 });
    assert.equal((await places({ places: [{ id: a.id, x: 5, y: 5 }, { id: milk.id, x: 0, y: 0 }] })).status, 400);
    assert.deepEqual((await get(a.id)).look, { ...AUTO, x: 3, y: 0 });
    assert.ok(!JSON.stringify([...s.fake.todos.values()]).includes('"x"'));
    // a look change without x / y keeps the place; with null clears it
    await call('PUT', `/api/admin/notes/${a.id}/look`, { ...AUTO, color: 2 });
    assert.deepEqual((await get(a.id)).look, { ...AUTO, color: 2, x: 3, y: 0 });
    await call('PUT', `/api/admin/notes/${a.id}/look`, { ...AUTO, x: null, y: null });
    assert.equal((s.db.prepare('SELECT COUNT(*) AS c FROM todo_note_looks WHERE uid = ?').get(a.id) as { c: number }).c, 0);
    // pruned with the item
    s.fake.todos.set('todo.notite', []);
    s.fake.addTodo('todo.notite', 'Altceva');
    await waitFor(() => (s.db.prepare('SELECT COUNT(*) AS c FROM todo_note_looks').get() as { c: number }).c === 0);
  } finally {
    await s.stop();
  }
});

test('todo: a post-it look (colour, fold, size) is local by uid, admin only, validated, pruned with the item', async () => {
  const s = await startStack({ notesList: true });
  try {
    const call = (method: string, p: string, b?: unknown) => fetch(`${s.base}${p}`, { method, headers: H, body: b === undefined ? undefined : JSON.stringify(b) });
    const note = await j(await call('POST', '/api/admin/notes', { kind: 'note', text: 'Bilet' }));
    const milk = await j(await call('POST', '/api/admin/notes', { kind: 'shopping', text: 'Lapte' }));
    const AUTO = { color: null, fold: null, w: null, h: null };
    assert.deepEqual(note.look, { ...AUTO, x: null, y: null }); // automatic until chosen
    assert.equal(milk.look, undefined);
    const look = (id: string, b: unknown) => call('PUT', `/api/admin/notes/${id}/look`, b);

    // refusals first
    for (const bad of [null, [], { ...AUTO, color: 0 }, { ...AUTO, color: 7 }, { ...AUTO, color: 1.5 }, { ...AUTO, fold: 'yes' },
      { ...AUTO, w: 1, h: 4 }, { ...AUTO, w: 25, h: 4 }, { ...AUTO, w: 4, h: 0 }, { ...AUTO, w: 4, h: null }, { ...AUTO, w: 4.5, h: 4 },
      { color: null, fold: null, w: null }, { ...AUTO, text: 'x' }]) {
      assert.equal((await look(note.id, bad)).status, 400, JSON.stringify(bad));
    }
    assert.equal((await look(milk.id, { ...AUTO, color: 1 })).status, 400); // only post-its
    assert.equal((await look('nope', { ...AUTO, color: 1 })).status, 404);
    s.config.trustIngress = false;
    assert.equal((await look(note.id, { ...AUTO, color: 1 })).status, 401);
    s.config.trustIngress = true;

    // stored locally, never in HA
    const r = await j(await look(note.id, { color: 6, fold: false, w: 2, h: 24 }));
    assert.deepEqual(r.look, { color: 6, fold: false, w: 2, h: 24, x: null, y: null });
    const listed = (await j(await fetch(`${s.base}/api/notes`))).notes.find((n: any) => n.id === note.id);
    assert.deepEqual(listed.look, { color: 6, fold: false, w: 2, h: 24, x: null, y: null });
    assert.ok(!JSON.stringify([...s.fake.todos.values()]).includes('"w"'));
    // back to automatic = no row
    await look(note.id, AUTO);
    assert.equal((s.db.prepare('SELECT COUNT(*) AS c FROM todo_note_looks').get() as { c: number }).c, 0);
    await look(note.id, { ...AUTO, color: 2 });
    // the item goes in HA: the look goes too
    s.fake.todos.set('todo.notite', []);
    s.fake.addTodo('todo.notite', 'Altceva');
    await waitFor(() => (s.db.prepare('SELECT COUNT(*) AS c FROM todo_note_looks').get() as { c: number }).c === 0);
  } finally {
    await s.stop();
  }
});

test('todo: migration 10 copies the old post-it sizes (1-3 cells) into fine steps', async () => {
  const { openDb, migrate } = await import('../server/db.ts');
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'fh-look-'));
  try {
    const db = openDb(join(dir, 'x.db'));
    migrate(db, 9);
    db.prepare('INSERT INTO todo_looks (uid, color, fold, w, h) VALUES (?, ?, ?, ?, ?)').run('a', 3, 1, 2, 3);
    db.prepare('INSERT INTO todo_looks (uid, color, fold, w, h) VALUES (?, ?, ?, ?, ?)').run('b', null, 0, 1, 1);
    db.close();
    const db2 = openDb(join(dir, 'x.db'));
    migrate(db2);
    assert.deepEqual(db2.prepare('SELECT uid, color, fold, w, h FROM todo_note_looks ORDER BY uid').all().map((r) => ({ ...r })), [
      { uid: 'a', color: 3, fold: 1, w: 12, h: 18 },
      { uid: 'b', color: null, fold: 0, w: null, h: null },
    ]);
    db2.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('todo: a post-it "until" day is the HA due date; refusals first; shopping items never get one', async () => {
  const s = await startStack({ notesList: true });
  try {
    const call = (method: string, p: string, b?: unknown) => fetch(`${s.base}${p}`, { method, headers: H, body: b === undefined ? undefined : JSON.stringify(b) });
    const until = async (cond: () => Promise<boolean>): Promise<void> => {
      for (let k = 0; k < 150; k++) if (await cond()) return; else await new Promise((r) => setTimeout(r, 20));
      throw new Error('timeout');
    };
    await until(async () => (await j(await fetch(`${s.base}/api/notes`))).lists.notes === 'todo.notite');
    // ---- refusals
    for (const due of ['2026-13-01', '2026-02-30', 'mâine', 20261224, '2026-1-2', '2026-12-24T10:00']) {
      assert.equal((await call('POST', '/api/admin/notes', { kind: 'note', text: 'X', due })).status, 400, String(due));
    }
    assert.equal((await call('POST', '/api/admin/notes', { kind: 'shopping', text: 'Lapte', due: '2026-12-24' })).status, 400);
    s.config.trustIngress = false;
    assert.equal((await call('POST', '/api/admin/notes', { kind: 'note', text: 'X', due: '2026-12-24' })).status, 401);
    s.config.trustIngress = true;

    // ---- set, change, clear
    const n = await j(await call('POST', '/api/admin/notes', { kind: 'note', text: 'Serbare', due: '2026-12-24' }));
    assert.equal(n.due, '2026-12-24');
    assert.equal(s.fake.todos.get('todo.notite')!.find((i) => i.uid === n.id)!.due, '2026-12-24');
    let r = await j(await call('PATCH', `/api/admin/notes/${n.id}`, { due: '2026-12-27' }));
    assert.equal(r.due, '2026-12-27');
    r = await j(await call('PATCH', `/api/admin/notes/${n.id}`, { text: 'Serbare Ana' })); // due kept when not sent
    assert.equal(r.due, '2026-12-27');
    r = await j(await call('PATCH', `/api/admin/notes/${n.id}`, { due: null }));
    assert.equal(r.due, null);
    assert.equal(s.fake.todos.get('todo.notite')!.find((i) => i.uid === n.id)!.due, undefined);
    const shop = await j(await call('POST', '/api/admin/notes', { kind: 'shopping', text: 'Pâine' }));
    assert.equal((await call('PATCH', `/api/admin/notes/${shop.id}`, { due: '2026-12-24' })).status, 400);
    // the wall sees it
    await call('PATCH', `/api/admin/notes/${n.id}`, { due: '2026-12-24' });
    await until(async () => (await j(await fetch(`${s.base}/api/notes`))).notes.some((x: any) => x.id === n.id && x.due === '2026-12-24'));
  } finally {
    await s.stop();
  }
});

test('todo: a post-it keeps its line breaks; a shopping item stays on one line', async () => {
  const s = await startStack({ notesList: true });
  try {
    const call = (method: string, p: string, b?: unknown) => fetch(`${s.base}${p}`, { method, headers: H, body: b === undefined ? undefined : JSON.stringify(b) });
    const note = await j(await call('POST', '/api/admin/notes', { kind: 'note', text: ' Luni: gunoi \r\n\n\n\nMarți: \u202esport\n', pinned: true }));
    assert.equal(note.text, 'Luni: gunoi\n\nMarți: sport');
    assert.equal(s.fake.todos.get('todo.notite')![0]!.summary, note.text);
    assert.deepEqual((await j(await fetch(`${s.base}/api/agenda`))).pinned.map((n: any) => n.text), [note.text]);
    const shop = await j(await call('POST', '/api/admin/notes', { kind: 'shopping', text: 'Lapte\nouă' }));
    assert.equal(shop.text, 'Lapte ouă');
    for (const text of ['\n \n', 'a\nb\nc\nd\ne\nf\ng\nh\ni', 'x'.repeat(100) + '\n' + 'y'.repeat(40)]) {
      assert.equal((await call('POST', '/api/admin/notes', { kind: 'note', text })).status, 400, JSON.stringify(text));
    }
  } finally {
    await s.stop();
  }
});
