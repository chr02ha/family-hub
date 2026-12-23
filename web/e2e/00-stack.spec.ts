// Stack smoke test: needs no browser (APIRequestContext only), so it also runs where Chromium
// cannot be downloaded. Proves the webServer wiring, the two actors and the fake HA control API.
import { expect, test } from '@playwright/test';
import { PORTS } from '../playwright.config';
import { fakeHa } from './fake';

test('stack: actor matches the project, HA connected, fresh DB', async ({ request }, info) => {
  const r = await request.get('./api/bootstrap');
  expect(r.ok()).toBeTruthy();
  const b = await r.json();
  expect(b.actor).toBe(info.project.name === 'ingress' ? 'ingress' : 'direct');
  expect(b.ha).toEqual({ configured: true, connected: true });
  expect(b.pinSet).toBe(false);
  expect(b.admin).toBe(info.project.name === 'ingress');
});

test('stack: fake HA control API refuses a wrong token', async ({ request }) => {
  const r = await request.get(`http://127.0.0.1:${PORTS.fakeHa}/__fake/calls`, { headers: { 'x-fake-ha-token': 'wrong' } });
  expect(r.status()).toBe(401);
});

test('stack: failing HA call surfaces as 502 and is recorded', async ({ request }, info) => {
  test.skip(info.project.name !== 'ingress', 'binding a device needs admin');
  await fakeHa.reset(request);
  const add = await request.post('./api/admin/bindings', { headers: { 'x-fh': '1' }, data: { entity_id: 'switch.coffee' } });
  expect([201, 409]).toContain(add.status());
  await fakeHa.failNext(request, 'switch.toggle');
  const bad = await request.post('./api/control', { headers: { 'x-fh': '1' }, data: { service: 'switch.toggle', entity_id: 'switch.coffee' } });
  expect(bad.status()).toBe(502);
  const good = await request.post('./api/control', { headers: { 'x-fh': '1' }, data: { service: 'switch.toggle', entity_id: 'switch.coffee' } });
  expect(good.status()).toBe(200);
  const calls = (await fakeHa.calls(request)).filter((c) => c.service === 'toggle');
  expect(calls).toHaveLength(2);
});
