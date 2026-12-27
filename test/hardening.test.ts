// Regressions from the security review: leaked descriptors and stream slots, replayed side effects,
// backups too big to restore, a vacuum alert stuck behind a hidden widget.
// COMPLIANCE: test data is invented first names only; tokens are random per run (helpers).
import assert from 'node:assert/strict';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
import { createBackup, restoreBackup } from '../server/backup.ts';
import { updateBinding } from '../server/bindings.ts';
import { createGroup } from '../server/groups.ts';
import { startStack, waitFor } from './helpers.ts';

const H = { 'content-type': 'application/json', 'x-fh': '1' };
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

test('dropped pipelined downloads leak no file descriptors', { skip: !existsSync('/proc/self/fd') }, async () => {
  const s = await startStack({ withHa: false });
  try {
    writeFileSync(join(s.config.staticDir, 'a.js'), Buffer.alloc(400_000));
    const open = (): number => readdirSync('/proc/self/fd').length;
    const before = open();
    const port = Number(new URL(s.base).port);
    for (let i = 0; i < 3; i++) {
      await new Promise<void>((done) => {
        const c = net.connect(port, '127.0.0.1', () => {
          c.pause();
          c.write('GET /a.js HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n'.repeat(100));
          setTimeout(() => { c.destroy(); done(); }, 300);
        });
        c.on('error', () => {});
      });
    }
    await sleep(1000);
    assert.ok(open() - before < 20, `descriptors grew from ${before} to ${open()}`);
  } finally {
    await s.stop();
  }
});

test('camera streams: parallel requests keep to the cap and early leavers give their slot back', async () => {
  const s = await startStack();
  try {
    assert.equal((await fetch(`${s.base}/api/admin/bindings`, { method: 'POST', headers: H, body: JSON.stringify({ entity_id: 'camera.gate' }) })).status, 201);
    const url = `${s.base}/api/camera/camera.gate/stream`;
    const ctrls = Array.from({ length: 30 }, () => new AbortController());
    const results = await Promise.all(ctrls.map((c) => fetch(url, { signal: c.signal })));
    assert.equal(results.filter((r) => r.status === 200).length, 10);
    ctrls.forEach((c) => c.abort());
    // leave before the answer arrives, again and again
    for (let i = 0; i < 15; i++) {
      const c = new AbortController();
      const p = fetch(url, { signal: c.signal }).catch(() => null);
      setTimeout(() => c.abort(), 1);
      await p;
    }
    let status = 0;
    for (let i = 0; i < 50 && status !== 200; i++) {
      await sleep(50);
      const c = new AbortController();
      status = (await fetch(url, { signal: c.signal })).status;
      c.abort();
    }
    assert.equal(status, 200);
  } finally {
    await s.stop();
  }
});

test('tick, undo, tick: the board follows but Home Assistant and parents hear it once a day', async () => {
  const s = await startStack();
  try {
    const post = async (path: string, body: unknown): Promise<any> =>
      (await fetch(`${s.base}${path}`, { method: 'POST', headers: H, body: JSON.stringify(body) })).json();
    const ana = await post('/api/admin/members', { name: 'Ana', color: 'c1', avatar: '🦊', age: 9, role: 'child' });
    const chore = await post('/api/admin/chores', { title: 'Bed', icon: '🛏️', points: 2, part_of_day: 'anytime', assign_mode: 'single', assignees: [ana.id], weekdays: 127 });
    for (let i = 0; i < 4; i++) {
      await post(`/api/family/chores/${chore.id}/complete`, { member_id: ana.id });
      await post(`/api/family/chores/${chore.id}/undo`, { member_id: ana.id });
    }
    const last = await post(`/api/family/chores/${chore.id}/complete`, { member_id: ana.id });
    assert.equal(last.earned, 2);
    await waitFor(() => s.fake.events.length > 0);
    await sleep(200);
    assert.equal(s.fake.events.filter((e) => e.event_type === 'family_hub_chore_completed').length, 1);
  } finally {
    await s.stop();
  }
});

test('a backup with a long points history restores', async () => {
  const s = await startStack({ withHa: false });
  try {
    s.db.prepare("INSERT INTO members (name, color, avatar, age, role, created_at) VALUES ('Ana', 'c1', '🦊', 9, 'child', '2026-01-01')").run();
    const backup = createBackup(s.db, s.config.dataDir);
    const member_id = (s.db.prepare('SELECT id FROM members').get() as { id: number }).id;
    backup.tables.point_ledger = Array.from({ length: 50_001 }, (_, i) => ({
      id: i + 1, member_id, kind: 'earn', amount: 1, ref_type: 'chore', ref_id: String(i), created_at: '2026-01-01T00:00:00.000Z',
    }));
    const restored = restoreBackup(s.db, s.config.dataDir, backup);
    assert.equal(restored.counts.point_ledger, 50_001);
  } finally {
    await s.stop();
  }
});

test('a vacuum alert clears even when its widget was hidden', async () => {
  const s = await startStack();
  try {
    const group = createGroup(s.db, { name: 'Robot' });
    const alerts = async (): Promise<string> => JSON.stringify(await (await fetch(`${s.base}/api/alerts`)).json());
    const added = await fetch(`${s.base}/api/admin/bindings`, { method: 'POST', headers: H, body: JSON.stringify({ entity_id: 'vacuum.robot', group: group.id }) });
    const binding = (await added.json()) as { id: number };
    const before = s.fake.states.get('vacuum.robot')!;
    s.fake.setState('vacuum.robot', 'error', { ...before.attributes, error: 'stuck' });
    for (let i = 0; i < 50 && !(await alerts()).includes('stuck'); i++) await sleep(20);
    assert.match(await alerts(), /stuck/);
    updateBinding(s.db, binding.id, { hidden: true });
    // any settings or widget change recomputes what is watched
    await fetch(`${s.base}/api/admin/bindings`, { method: 'POST', headers: H, body: JSON.stringify({ entity_id: 'switch.coffee', group: group.id }) });
    s.fake.setState('vacuum.robot', 'docked', { ...before.attributes, error: 'none' });
    for (let i = 0; i < 50 && (await alerts()).includes('stuck'); i++) await sleep(20);
    assert.doesNotMatch(await alerts(), /stuck/);
  } finally {
    await s.stop();
  }
});
