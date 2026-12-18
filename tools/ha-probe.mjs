#!/usr/bin/env node
// Read-only probe of a REAL Home Assistant, to check the API assumptions before
// Family Hub talks to it. Run on a machine that can reach HA (Node >= 22, no dependencies):
//
//   export HA_URL=http://<YOUR_HA_IP>:8123
//   read -rs HA_TOKEN && export HA_TOKEN      # long-lived token, typed (not echoed, not in shell history)
//   node tools/ha-probe.mjs
//
// SECURITY: the token comes only from the environment and is never printed. Nothing is written to HA:
// only get_states, registry lists, weather.get_forecasts (returns data, changes nothing), statistics,
// a 20 s state_changed subscription and REST GET /api/calendars/<entity>.
// COMPLIANCE: the output is meant to be shareable (e.g. in a bug report), so it contains only counts, shapes, key names
// and feature bits: no entity ids, names, areas, event summaries or sensor values.

const url = (process.env.HA_URL ?? '').replace(/\/+$/, '');
const token = process.env.HA_TOKEN ?? '';
if (!/^https?:\/\//.test(url) || !token) {
  console.error('Set HA_URL (http://<YOUR_HA_IP>:8123) and HA_TOKEN in the environment first.');
  process.exit(2);
}
const wsUrl = url.replace(/^http/, 'ws') + '/api/websocket';
const out = (k, v) => console.log(`${k.padEnd(28)} ${typeof v === 'string' ? v : JSON.stringify(v)}`);
const keysOf = (o) => (o && typeof o === 'object' ? Object.keys(o).sort() : typeof o);

let nextId = 1;
const pending = new Map();
let eventCount = 0;
const ws = new WebSocket(wsUrl);
const ready = new Promise((resolve, reject) => {
  ws.onerror = () => reject(new Error('websocket error (address / network?)'));
  ws.onmessage = (m) => {
    const msg = JSON.parse(String(m.data));
    if (msg.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: token }));
    else if (msg.type === 'auth_ok') resolve(msg.ha_version);
    else if (msg.type === 'auth_invalid') reject(new Error('auth_invalid (token wrong or revoked)'));
    else if (msg.type === 'event') eventCount++;
    else if (msg.type === 'result' && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  };
});
function cmd(body, timeoutMs = 20_000) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, ...body }));
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve({ success: false, error: { code: 'timeout' } }), timeoutMs);
    pending.set(id, (m) => {
      clearTimeout(t);
      resolve(m);
    });
  });
}
const status = (r) => (r.success ? 'ok' : `error ${r.error?.code ?? '?'}`);

try {
  out('ha_version', await ready);

  const states = await cmd({ type: 'get_states' });
  if (!states.success) throw new Error(`get_states ${status(states)}`);
  const all = states.result;
  const byDomain = {};
  for (const s of all) byDomain[s.entity_id.split('.')[0]] = (byDomain[s.entity_id.split('.')[0]] ?? 0) + 1;
  out('entities', all.length);
  out('entities per domain', Object.fromEntries(Object.entries(byDomain).sort((a, b) => b[1] - a[1])));
  const ofDomain = (d) => all.filter((s) => s.entity_id.startsWith(`${d}.`));

  const modes = {};
  for (const l of ofDomain('light')) for (const m of l.attributes.supported_color_modes ?? ['(none)']) modes[m] = (modes[m] ?? 0) + 1;
  out('light color modes', modes);
  out('lights with rgb_color attr', ofDomain('light').filter((l) => 'rgb_color' in l.attributes).length);
  out('climate attr keys (1st)', keysOf(ofDomain('climate')[0]?.attributes));

  for (const [i, w] of ofDomain('weather').entries()) {
    const f = Number(w.attributes.supported_features ?? 0);
    out(`weather #${i + 1} features`, { daily: !!(f & 1), hourly: !!(f & 2), twice_daily: !!(f & 4), attribution: typeof w.attributes.attribution === 'string' });
    for (const type of ['hourly', 'twice_daily', 'daily']) {
      const r = await cmd({ type: 'call_service', domain: 'weather', service: 'get_forecasts', service_data: { type }, target: { entity_id: w.entity_id }, return_response: true });
      const fc = r.result?.response?.[w.entity_id]?.forecast;
      out(`weather #${i + 1} ${type}`, r.success ? { items: Array.isArray(fc) ? fc.length : 'no forecast array', keys: keysOf(fc?.[0]) } : status(r));
    }
  }

  for (const kind of ['area', 'device', 'entity']) {
    const r = await cmd({ type: `config/${kind}_registry/list` });
    out(`${kind} registry`, r.success ? { items: r.result.length, keys: keysOf(r.result[0]) } : status(r));
  }

  // Statistics: one measurement + one total_increasing sensor, last 24 h, hourly.
  const sensors = ofDomain('sensor');
  for (const cls of ['measurement', 'total_increasing', 'total']) {
    const s = sensors.find((x) => x.attributes.state_class === cls);
    if (!s) {
      out(`statistics ${cls}`, 'no such sensor');
      continue;
    }
    const r = await cmd({
      type: 'recorder/statistics_during_period',
      start_time: new Date(Date.now() - 24 * 3_600_000).toISOString(),
      statistic_ids: [s.entity_id],
      period: 'hour',
      types: ['mean', 'change'],
    });
    const rows = r.result?.[s.entity_id] ?? [];
    out(`statistics ${cls}`, r.success ? { rows: rows.length, keys: keysOf(rows[0]), start_type: typeof rows[0]?.start } : status(r));
  }

  // Calendars: REST read, 14 days. Shape only.
  for (const [i, c] of ofDomain('calendar').entries()) {
    const start = new Date(), end = new Date(Date.now() + 14 * 86_400_000);
    try {
      const r = await fetch(`${url}/api/calendars/${c.entity_id}?start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`, {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      });
      const body = r.ok ? await r.json() : null;
      out(`calendar #${i + 1}`, r.ok
        ? { http: r.status, events: body.length, keys: keysOf(body[0]), start: keysOf(body[0]?.start), supported_features: c.attributes.supported_features ?? null }
        : { http: r.status });
    } catch (e) {
      out(`calendar #${i + 1}`, `error ${e.message}`);
    }
  }

  // Event volume (Zigbee2MQTT can be chatty): count state_changed for 20 s.
  const sub = await cmd({ type: 'subscribe_events', event_type: 'state_changed' });
  out('subscribe_events', status(sub));
  await new Promise((r) => setTimeout(r, 20_000));
  out('state_changed / minute', eventCount * 3);
} catch (e) {
  console.error(`probe failed: ${e.message}`);
  process.exitCode = 1;
} finally {
  ws.close();
}
