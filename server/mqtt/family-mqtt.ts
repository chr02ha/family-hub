// Publishes family state to Home Assistant through MQTT discovery:
// per member: points, streak, chores left today; global: pending approvals.
// COMPLIANCE: member first names/nicknames become HA device names (the family's own HA). Turning
// `mqtt_enabled` off removes every published entity (empty retained configs). Nothing else leaves.
import type { Db } from '../db.ts';
import type { Logger } from '../logger.ts';
import { board, localDay, localHour, partOfDayAt } from '../family.ts';
import { getInternal, readSettings, setInternal } from '../settings.ts';
import type { MqttClient } from './client.ts';

export const BASE = 'family_hub';
export const STATUS_TOPIC = `${BASE}/status`;
export const STATE_TOPIC = `${BASE}/state`;
const DISCOVERY = 'homeassistant/sensor';
const HUB_DEVICE = { identifiers: ['family_hub'], name: 'Family Hub', manufacturer: 'Family Hub', model: 'Home Assistant add-on' };

interface Deps {
  db: Db;
  log: Logger;
  client: MqttClient;
  now?: () => Date;
  debounceMs?: number;
  tickMs?: number;
}

export class FamilyMqtt {
  #d: Deps;
  #timer: NodeJS.Timeout | null = null;
  #tick: NodeJS.Timeout | null = null;
  #lastState = '';
  #lastDiscovery = '';
  #running = false;

  constructor(d: Deps) {
    this.#d = d;
    d.client.on('status', (up: boolean) => {
      if (up) this.#publishAll();
    });
  }

  /** Starts or stops the broker connection according to the `mqtt_enabled` setting. */
  start(): void {
    this.#tick = setInterval(() => this.#sync(), this.#d.tickMs ?? 60_000);
    this.#tick.unref();
    this.#sync();
  }

  stop(): void {
    if (this.#tick) clearInterval(this.#tick);
    if (this.#timer) clearTimeout(this.#timer);
    if (this.#running) {
      this.#d.client.publish(STATUS_TOPIC, 'offline');
      this.#d.client.stop();
      this.#running = false;
    }
  }

  /** Family data or settings changed: coalesce bursts (a child ticking 3 chores) into one publish. */
  changed(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#sync(true), this.#d.debounceMs ?? 500);
    this.#timer.unref();
  }

  #sync(force = false): void {
    const enabled = readSettings(this.#d.db).mqtt_enabled;
    if (enabled && !this.#running) {
      this.#running = true;
      this.#d.client.start(); // publishes everything once connected
      return;
    }
    if (!enabled && this.#running) {
      this.#removeAll();
      this.#d.client.publish(STATUS_TOPIC, 'offline');
      this.#d.client.stop();
      this.#running = false;
      return;
    }
    if (enabled && this.#d.client.connected) {
      if (force) this.#publishDiscovery();
      this.#publishState(force);
    }
  }

  #snapshot() {
    const s = readSettings(this.#d.db);
    const n = (this.#d.now ?? (() => new Date()))();
    return board(this.#d.db, localDay(n, s.time_zone), partOfDayAt(localHour(n, s.time_zone)));
  }

  #publishAll(): void {
    this.#lastDiscovery = ''; // new connection: the broker may have lost non-persisted retained messages
    this.#publishDiscovery();
    this.#d.client.publish(STATUS_TOPIC, 'online');
    this.#publishState(true);
  }

  #publishDiscovery(): void {
    const b = this.#snapshot();
    const configs = new Map<string, Record<string, unknown>>();
    const common = { state_topic: STATE_TOPIC, availability_topic: STATUS_TOPIC, has_entity_name: true };
    configs.set(`${DISCOVERY}/${BASE}/pending_approvals/config`, {
      ...common, name: 'Pending approvals', unique_id: `${BASE}_pending_approvals`, object_id: `${BASE}_pending_approvals`,
      value_template: '{{ value_json.pending }}', icon: 'mdi:timer-sand', state_class: 'measurement', device: HUB_DEVICE,
    });
    for (const m of b.members) {
      const device = { identifiers: [`${BASE}_member_${m.id}`], name: `Family Hub ${m.name}`, via_device: 'family_hub' };
      const sensors: Array<[string, string, string, string]> = [
        ['points', 'Points', 'mdi:star-circle', 'points'],
        ['streak', 'Streak', 'mdi:fire', 'streak'],
        ['chores_left', 'Chores left today', 'mdi:checkbox-marked-circle-outline', 'left'],
      ];
      for (const [key, name, icon, field] of sensors) {
        const uid = `${BASE}_member_${m.id}_${key}`;
        configs.set(`${DISCOVERY}/${BASE}/member_${m.id}_${key}/config`, {
          ...common, name, unique_id: uid, object_id: uid, icon, state_class: 'measurement', device,
          value_template: `{{ value_json.members['${m.id}'].${field} }}`,
        });
      }
    }
    const fingerprint = JSON.stringify([...configs]);
    if (fingerprint === this.#lastDiscovery) return;
    this.#lastDiscovery = fingerprint;
    const previous = new Set((getInternal(this.#d.db, 'mqtt_topics') as string[] | undefined) ?? []);
    for (const [topic, payload] of configs) this.#d.client.publish(topic, JSON.stringify(payload));
    // Deleted members: an empty retained config removes the entity from HA.
    for (const topic of previous) if (!configs.has(topic)) this.#d.client.publish(topic, '');
    setInternal(this.#d.db, 'mqtt_topics', [...configs.keys()]);
  }

  #publishState(force: boolean): void {
    const b = this.#snapshot();
    const members: Record<string, { points: number; streak: number; left: number }> = {};
    for (const m of b.members) members[String(m.id)] = { points: m.balance, streak: m.streak, left: m.left_today };
    const payload = JSON.stringify({ pending: b.pending, members });
    if (!force && payload === this.#lastState) return;
    this.#lastState = payload;
    this.#d.client.publish(STATE_TOPIC, payload);
  }

  #removeAll(): void {
    const previous = (getInternal(this.#d.db, 'mqtt_topics') as string[] | undefined) ?? [];
    for (const topic of previous) this.#d.client.publish(topic, '');
    this.#d.client.publish(STATE_TOPIC, '');
    setInternal(this.#d.db, 'mqtt_topics', []);
    this.#lastDiscovery = '';
    this.#lastState = '';
  }
}
