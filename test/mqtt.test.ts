// MQTT discovery towards Home Assistant (zero-dependency client against a fake broker).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startFakeMqtt } from '../dev/fake-mqtt.ts';
import { migrate, openDb } from '../server/db.ts';
import { completeChore, createChore, createMember, deleteMember, localDay, validateChore, validateMember } from '../server/family.ts';
import { createLogger } from '../server/logger.ts';
import { MqttClient } from '../server/mqtt/client.ts';
import { FamilyMqtt, STATE_TOPIC, STATUS_TOPIC } from '../server/mqtt/family-mqtt.ts';
import { PacketReader, encodeConnect, encodePublish, parseConnect, parsePublish } from '../server/mqtt/packets.ts';
import { writeSettings } from '../server/settings.ts';
import { parseMqttUrl } from '../server/config.ts';
import { randomToken, waitFor } from './helpers.ts';

test('mqtt codec: connect and publish round-trip, split chunks, size cap', () => {
  const pw = randomToken();
  const c = parseConnect(new PacketReader().push(encodeConnect({ clientId: 'x', username: 'u', password: pw, keepaliveS: 30, will: { topic: 't', payload: 'offline', retain: true } }))[0]!.body);
  assert.deepEqual(c, { clientId: 'x', username: 'u', password: pw, keepaliveS: 30, will: { topic: 't', payload: 'offline', retain: true } });
  const big = encodePublish('a/b', 'é'.repeat(300), true); // multi-byte remaining length
  const r = new PacketReader();
  assert.equal(r.push(big.subarray(0, 3)).length, 0);
  const [p] = r.push(big.subarray(3));
  assert.deepEqual(parsePublish(p!), { topic: 'a/b', payload: 'é'.repeat(300), retain: true });
  assert.throws(() => new PacketReader(10).push(encodePublish('t', 'x'.repeat(50), false)), /too_large/);
  assert.deepEqual(parseMqttUrl('mqtts://broker.local'), { host: 'broker.local', port: 8883, tls: true });
  assert.equal(parseMqttUrl('http://x'), null);
});

async function setup() {
  const username = 'fh';
  const password = randomToken();
  const broker = await startFakeMqtt({ username, password });
  const db = openDb(':memory:');
  migrate(db);
  const lines: string[] = [];
  const log = createLogger('debug', (l) => lines.push(l));
  const mk = (pw = password) =>
    new MqttClient({ host: '127.0.0.1', port: broker.port, tls: false, username, password: pw, clientId: 'family_hub', will: { topic: STATUS_TOPIC, payload: 'offline', retain: true }, log, keepaliveS: 5 });
  return { broker, db, lines, mk, password };
}

test('mqtt discovery: sensors per member, live state, removal on delete and on disable, will on crash', async () => {
  const { broker, db, mk } = await setup();
  const client = mk();
  const fm = new FamilyMqtt({ db, log: createLogger('error', () => {}), client, debounceMs: 10, tickMs: 60_000 });
  try {
    const ana = createMember(db, (validateMember({ name: 'Ana', role: 'child', age: 9, color: 'c1', avatar: '🦊' }) as any).value);
    const chore = createChore(db, (validateChore(db, { title: 'Pat', icon: '🛏️', points: 3, part_of_day: 'morning', assign_mode: 'single', assignees: [ana.id] }) as any).value, '2026-01-01');
    fm.start();
    await waitFor(() => broker.retained.get(STATUS_TOPIC) === 'online');
    const cfgTopic = `homeassistant/sensor/family_hub/member_${ana.id}_points/config`;
    const cfg = JSON.parse(broker.retained.get(cfgTopic)!);
    assert.equal(cfg.device.name, 'Family Hub Ana');
    assert.equal(cfg.state_topic, STATE_TOPIC);
    assert.ok(broker.retained.has('homeassistant/sensor/family_hub/pending_approvals/config'));
    assert.deepEqual(JSON.parse(broker.retained.get(STATE_TOPIC)!).members[String(ana.id)], { points: 0, streak: 0, left: 1 });

    completeChore(db, chore.id, ana.id, localDay(new Date(), 'Europe/Bucharest'));
    fm.changed();
    await waitFor(() => JSON.parse(broker.retained.get(STATE_TOPIC)!).members[String(ana.id)].points === 3);
    assert.equal(JSON.parse(broker.retained.get(STATE_TOPIC)!).members[String(ana.id)].left, 0);

    deleteMember(db, ana.id);
    fm.changed();
    await waitFor(() => !broker.retained.has(cfgTopic));

    writeSettings(db, { mqtt_enabled: false });
    fm.changed();
    await waitFor(() => !broker.retained.has('homeassistant/sensor/family_hub/pending_approvals/config'));
    await waitFor(() => broker.retained.get(STATUS_TOPIC) === 'offline' && !client.connected);

    writeSettings(db, { mqtt_enabled: true });
    fm.changed();
    await waitFor(() => broker.retained.get(STATUS_TOPIC) === 'online');
    broker.dropClients(); // crash without DISCONNECT -> broker publishes the will
    await waitFor(() => broker.retained.get(STATUS_TOPIC) === 'offline');
    await waitFor(() => broker.retained.get(STATUS_TOPIC) === 'online', 8000); // reconnects by itself
  } finally {
    fm.stop();
    await broker.close();
  }
});

test('mqtt: wrong credentials never connect and the password never reaches the logs', async () => {
  const { broker, lines, mk } = await setup();
  const wrong = randomToken();
  const client = mk(wrong);
  try {
    client.start();
    await waitFor(() => broker.refused > 0);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(client.connected, false);
    assert.ok(lines.some((l) => l.includes('refused')));
    assert.ok(!lines.join('\n').includes(wrong));
  } finally {
    client.stop();
    await broker.close();
  }
});
