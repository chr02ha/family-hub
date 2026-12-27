import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setCalendarLinks } from '../server/agenda.ts';
import { addBinding, listBindings, updateBinding } from '../server/bindings.ts';
import { createGroup, deleteGroup, listGroups } from '../server/groups.ts';
import { createMcpCredential, recordMcpAudit } from '../server/mcp/credentials.ts';
import { hardDeniedName } from '../server/mcp/policy.ts';
import { startStack } from './helpers.ts';

function decodeRpc(text: string): any {
  const data = text.split('\n').find((line) => line.startsWith('data: '));
  return JSON.parse(data ? data.slice(6) : text);
}

async function mcpRpc(base: string, token: string, body: unknown, protocol?: string, origin?: string) {
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    accept: 'application/json, text/event-stream',
    'content-type': 'application/json',
  };
  if (protocol) headers['mcp-protocol-version'] = protocol;
  if (origin) headers.origin = origin;
  const response = await fetch(`${base}/mcp`, { method: 'POST', headers, body: JSON.stringify(body) });
  const text = await response.text();
  return { response, data: text ? decodeRpc(text) : null };
}
async function initializeMcp(base: string, token: string): Promise<string> {
  const { response, data } = await mcpRpc(base, token, {
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2026-07-28', capabilities: {}, clientInfo: { name: 'family-hub-test', version: '1.0.0' } },
  });
  assert.equal(response.status, 200);
  assert.equal(data.error, undefined);
  return data.result.protocolVersion;
}

async function client(scopes: Parameters<typeof createMcpCredential>[2] & string[]) {
  const s = await startStack();
  s.config.mcp.enabled = true;
  const cred = createMcpCredential(s.db, 'Helper', scopes);
  const protocol = await initializeMcp(s.base, cred.token);
  const call = async (name: string, args: object = {}) => (await mcpRpc(s.base, cred.token, { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name, arguments: args } }, protocol)).data.result;
  const value = async (name: string, args: object = {}) => JSON.parse((await call(name, args)).content[0].text);
  return { s, cred, call, value };
}
const admin = { 'content-type': 'application/json', 'x-fh': '1' };

test('updating an event through MCP keeps its location and refreshes the wall agenda', async () => {
  const { s, value } = await client(['agenda:read', 'agenda:write']);
  try {
    setCalendarLinks(s.db, [{ entity_id: 'calendar.family', member_id: null }]);
    const titles = async () => ((await (await fetch(`${s.base}/api/agenda`)).json()) as { events: Array<{ summary: string }> }).events.map((e) => e.summary);
    await titles();
    const agenda = await value('get_family_agenda');
    const event = agenda.events.find((e: any) => e.title === 'Excursie');
    assert.ok(event);
    const dinner = agenda.events.find((e: any) => e.title === 'Cină la bunici') ?? event;
    const day = dinner.start.slice(0, 10);
    await value('update_calendar_event', { ref: dinner.ref, summary: 'Cină nouă', all_day: true, start: day, end: day });
    const sent = s.fake.calls.find((c: any) => c.service === 'update') as any;
    if (dinner.title === 'Cină la bunici') assert.equal(sent.data.event.location, 'not forwarded');
    assert.ok((await titles()).includes('Cină nouă'));
  } finally { await s.stop(); }
});

test('status polls are kept with reads, so they cannot push changes out of the audit log', async () => {
  const s = await startStack();
  try {
    recordMcpAudit(s.db, 'c', 'set_light_state', 'devices:control', 'success');
    const insert = s.db.prepare("INSERT INTO mcp_audit (credential_id, tool_name, scope, occurred_at, outcome) VALUES ('c', 'get_dashboard_change', 'dashboard:write', '2030-01-01', 'success')");
    for (let i = 0; i < 5100; i++) insert.run();
    recordMcpAudit(s.db, 'c', 'get_dashboard_change', 'dashboard:write', 'success');
    const count = (tool: string) => (s.db.prepare('SELECT COUNT(*) AS n FROM mcp_audit WHERE tool_name = ?').get(tool) as { n: number }).n;
    assert.equal(count('set_light_state'), 1);
    assert.equal(count('get_dashboard_change'), 5000);
  } finally { await s.stop(); }
});

test('a reorder covers what the client can see, and a proposal cannot hit a widget that reused an id', async () => {
  const { s, cred, value, call } = await client(['dashboard:read', 'dashboard:write']);
  try {
    const group = createGroup(s.db, { name: 'G' });
    const [first, scene, second] = ['light.living', 'scene.film', 'switch.coffee'].map((id) => addBinding(s.db, `g${group.id}`, id));
    const structure = await value('get_dashboard_structure');
    assert.equal(structure.bindings.length, 2);
    const approve = async () => {
      const row = s.db.prepare("SELECT id FROM mcp_dashboard_proposals WHERE credential_id = ? AND status = 'pending'").get(cred.id) as { id: string };
      assert.equal((await fetch(`${s.base}/api/admin/mcp/dashboard-proposals/${row.id}/approve`, { method: 'POST', headers: admin, body: '{}' })).status, 200);
    };
    const reorder = await value('propose_dashboard_changes', { changes: [{ ref: structure.bindings[0].ref, order: 1 }, { ref: structure.bindings[1].ref, order: 0 }] });
    await approve();
    await value('apply_dashboard_changes', { proposal: reorder.proposal });
    assert.deepEqual(listBindings(s.db, `g${group.id}`).map((b) => b.id), [second!.id, scene!.id, first!.id]);

    const hide = await value('propose_dashboard_changes', { changes: [{ ref: structure.groups[0].ref, hidden: true }] });
    await approve();
    deleteGroup(s.db, group.id);
    s.db.prepare("INSERT INTO device_groups (id, name, style, created_at) VALUES (?, 'New', 'tiles', '2030-01-01T00:00:00.000Z')").run(group.id);
    assert.equal((await call('apply_dashboard_changes', { proposal: hide.proposal })).isError, true);
    assert.equal(listGroups(s.db)[0]!.hidden, false);
  } finally { await s.stop(); }
});

test('an empty read allowlist exposes no sensors either', async () => {
  const { s, value } = await client(['devices:read', 'dashboard:read']);
  try {
    addBinding(s.db, 'main', 'sensor.living_temperature');
    assert.equal((await value('get_device_states')).devices.length, 1);
    s.config.mcp.dashboardAllowedDomains = [];
    assert.equal((await value('get_device_states')).devices.length, 0);
    assert.equal((await value('get_dashboard_structure')).bindings.length, 0);
  } finally { await s.stop(); }
});

test('adding a device does not bring a hidden widget back', async () => {
  const s = await startStack();
  try {
    const old = createGroup(s.db, { name: 'Old' });
    const kept = addBinding(s.db, `g${old.id}`, 'light.living');
    updateBinding(s.db, kept.id, { hidden: false });
    s.db.prepare('UPDATE device_groups SET hidden = 1').run();
    assert.equal((await fetch(`${s.base}/api/admin/bindings`, { method: 'POST', headers: admin, body: JSON.stringify({ entity_id: 'light.kitchen' }) })).status, 201);
    const wall = await (await fetch(`${s.base}/api/dashboard`)).json() as { bindings: Array<{ entity_id: string }> };
    assert.deepEqual(wall.bindings.map((b) => b.entity_id), ['light.kitchen']);
  } finally { await s.stop(); }
});

test('camera and hazard switches are never controllable, ordinary rooms and devices still are', () => {
  for (const name of ['switch.camera_power', 'switch.porch_camera', 'switch.garden_cam', 'switch.baby_monitor', 'switch.carbon_monoxide_detector', 'switch.fire_detector', 'switch.water_leak']) {
    assert.equal(hardDeniedName(name), true, name);
  }
  for (const name of ['light.camera_copiilor', 'Bec camera LED', 'media_player.fire_tv', 'switch.fireplace_fan']) assert.equal(hardDeniedName(name), false, name);
});

test('one client cannot hold more than four requests open', async () => {
  const { s, cred } = await client(['home:read']);
  try {
    const { request } = await import('node:http');
    const open = Array.from({ length: 4 }, () => {
      const r = request(`${s.base}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${cred.token}`, 'content-type': 'application/json', 'content-length': '10' } });
      r.on('error', () => {});
      r.write('{');
      return r;
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const status = async () => (await fetch(`${s.base}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${cred.token}`, 'content-type': 'application/json' }, body: '{}' })).status;
    assert.equal(await status(), 429);
    for (const r of open) r.destroy();
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.notEqual(await status(), 429);
  } finally { await s.stop(); }
});
