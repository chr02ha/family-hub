// Minimal MQTT publisher (QoS 0, retained messages, last will, keepalive, reconnect).
// SECURITY: credentials come from the Supervisor services API or env and live in memory only;
// they are never logged (logger also redacts any "password"/"token" key). TLS verifies the broker.
import { EventEmitter } from 'node:events';
import { connect as netConnect } from 'node:net';
import type { Socket } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import type { Logger } from '../logger.ts';
import { errorMessage } from '../logger.ts';
import { CONNACK, PINGRESP, PacketReader, encodeConnect, encodeDisconnect, encodePingreq, encodePublish } from './packets.ts';

export interface MqttOptions {
  host: string;
  port: number;
  tls: boolean;
  username?: string;
  password?: string;
  clientId: string;
  will: { topic: string; payload: string; retain: boolean };
  log: Logger;
  keepaliveS?: number;
}

export class MqttClient extends EventEmitter {
  connected = false;
  #o: MqttOptions;
  #sock: Socket | null = null;
  #stopped = true;
  #backoff = 2000;
  #retry: NodeJS.Timeout | null = null;
  #ping: NodeJS.Timeout | null = null;
  #awaitingPong = false;

  constructor(o: MqttOptions) {
    super();
    this.#o = o;
  }

  start(): void {
    this.#stopped = false;
    this.#connect();
  }

  /** Graceful stop: sends DISCONNECT (so the will is NOT published) after the caller's last messages. */
  stop(): void {
    this.#stopped = true;
    if (this.#retry) clearTimeout(this.#retry);
    if (this.#ping) clearInterval(this.#ping);
    const s = this.#sock;
    this.#sock = null;
    if (s && this.connected) s.end(encodeDisconnect());
    else s?.destroy();
    this.#setConnected(false);
  }

  publish(topic: string, payload: string, retain = true): boolean {
    if (!this.connected || !this.#sock) return false;
    this.#sock.write(encodePublish(topic, payload, retain));
    return true;
  }

  #setConnected(v: boolean): void {
    if (this.connected === v) return;
    this.connected = v;
    this.emit('status', v);
  }

  #connect(): void {
    const { host, port } = this.#o;
    const sock = this.#o.tls ? tlsConnect({ host, port, servername: host }) : netConnect({ host, port });
    this.#sock = sock;
    const reader = new PacketReader();
    sock.setNoDelay(true);
    sock.on(this.#o.tls ? 'secureConnect' : 'connect', () => {
      sock.write(
        encodeConnect({
          clientId: this.#o.clientId,
          username: this.#o.username,
          password: this.#o.password,
          keepaliveS: this.#o.keepaliveS ?? 60,
          will: this.#o.will,
        }),
      );
    });
    sock.on('data', (chunk: Buffer) => {
      let packets;
      try {
        packets = reader.push(chunk);
      } catch (e) {
        this.#o.log.warn('mqtt protocol error', { error: errorMessage(e) });
        sock.destroy();
        return;
      }
      for (const p of packets) {
        if (p.type === CONNACK) {
          const rc = p.body[1] ?? 255;
          if (rc !== 0) {
            this.#o.log.error('mqtt broker refused the connection', { code: rc });
            sock.destroy();
            return;
          }
          this.#backoff = 2000;
          this.#startPing(sock);
          this.#setConnected(true);
          this.#o.log.info('mqtt connected', { host });
        } else if (p.type === PINGRESP) {
          this.#awaitingPong = false;
        }
      }
    });
    sock.on('error', (e) => this.#o.log.debug('mqtt socket error', { error: errorMessage(e) }));
    sock.on('close', () => {
      if (sock !== this.#sock) return;
      this.#sock = null;
      if (this.#ping) clearInterval(this.#ping);
      if (this.connected) this.#o.log.warn('mqtt disconnected');
      this.#setConnected(false);
      if (this.#stopped) return;
      const delay = this.#backoff * (0.8 + Math.random() * 0.4);
      this.#backoff = Math.min(this.#backoff * 2, 60_000);
      this.#retry = setTimeout(() => this.#connect(), delay);
      this.#retry.unref();
    });
  }

  #startPing(sock: Socket): void {
    if (this.#ping) clearInterval(this.#ping);
    this.#awaitingPong = false;
    const every = ((this.#o.keepaliveS ?? 60) * 1000) / 2;
    this.#ping = setInterval(() => {
      if (this.#awaitingPong) {
        sock.destroy(); // broker went silent
        return;
      }
      this.#awaitingPong = true;
      sock.write(encodePingreq());
    }, every);
    this.#ping.unref();
  }
}
