// Settings with a large impact are changed from Home Assistant only: a PIN on a screen is not enough,
// unless the install opts in (SCREEN_ADMIN).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../server/config.ts';
import { startStack } from './helpers.ts';

const H = { 'content-type': 'application/json', 'x-fh': '1' };

test('full admin: a screen with the PIN is refused the HA-only settings and keeps the everyday ones', async () => {
  const s = await startStack();
  try {
    const call = (method: string, path: string, body?: unknown, token?: string) =>
      fetch(`${s.base}/api${path}`, { method, headers: { ...H, ...(token ? { 'x-admin-token': token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const boot = async (token?: string) => (await (await call('GET', '/bootstrap', undefined, token)).json()) as { full_admin: boolean };
    assert.equal((await call('POST', '/admin/pin', { pin: '482165' })).status, 200);
    assert.equal((await boot()).full_admin, true);

    s.config.trustIngress = false;
    const token = ((await (await call('POST', '/admin/login', { pin: '482165' })).json()) as { token: string }).token;
    assert.equal((await boot(token)).full_admin, false);

    const refused: Array<[string, string, unknown?]> = [
      ['GET', '/admin/backup'],
      ['POST', '/admin/restore', {}],
      ['GET', '/admin/screens'],
      ['DELETE', '/admin/screens/1'],
      ['GET', '/admin/mcp/credentials'],
      ['GET', '/admin/calendars'],
      ['GET', '/admin/alert-rules'],
      ['POST', '/admin/plans/import', {}],
      ['GET', '/admin/plans/sources'],
      ['DELETE', '/admin/plans/1'],
      ['POST', '/admin/members', { name: 'Radu', role: 'child', age: 9, color: 'c2', avatar: '🐢' }],
      ['DELETE', '/admin/members/1'],
      ...['weather_entity', 'time_zone', 'mqtt_enabled', 'todo_notes', 'modules', 'radio_presets', 'nvr_cameras', 'buttons', 'triggers', 'auto_ticks', 'notify_approvals', 'announce_tts']
        .map((key): [string, string, unknown] => ['PUT', '/settings', { [key]: key === 'time_zone' ? 'UTC' : key === 'modules' ? { nvr: false } : key === 'mqtt_enabled' ? false : key === 'weather_entity' || key === 'todo_notes' || key === 'announce_tts' ? null : [] }]),
    ];
    for (const [method, path, body] of refused) {
      const r = await call(method, path, body, token);
      assert.equal(r.status, 403, `${method} ${path} ${JSON.stringify(body)}`);
      assert.equal(((await r.json()) as { error: string }).error, 'ha_admin_required');
      // Without the PIN it is still "log in first".
      assert.equal((await call(method, path, body)).status, 401, `${method} ${path} without PIN`);
    }
    // Looks and the photo frame stay on the screen; one refused key refuses the whole change.
    assert.equal((await call('PUT', '/settings', { language: 'en', accent: '#112233', frame_enabled: false }, token)).status, 200);
    assert.equal((await call('PUT', '/settings', { language: 'ro', modules: { nvr: false } }, token)).status, 403);

    // Opted in (no Ingress, e.g. plain Docker): the PIN is enough.
    s.config.screenAdmin = true;
    assert.equal((await boot(token)).full_admin, true);
    assert.equal((await call('GET', '/admin/screens', undefined, token)).status, 200);
    assert.equal((await call('PUT', '/settings', { modules: { nvr: false } }, token)).status, 200);
  } finally {
    await s.stop();
  }
});

test('full admin: screens get it only when the install asks for it', () => {
  assert.equal(loadConfig({ OPTIONS_FILE: '/nonexistent' }).screenAdmin, false);
  assert.equal(loadConfig({ OPTIONS_FILE: '/nonexistent', SCREEN_ADMIN: 'true' }).screenAdmin, true);
});
