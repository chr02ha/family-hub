// Fake MQTT broker for tests: accepts CONNECT (checks credentials), records PUBLISH, keeps the
// retained map (empty payload deletes, like Mosquitto), publishes the will on abrupt disconnect.
// SECURITY: credentials are supplied by the caller (random per test); there is no default.
import { createServer } from 'node:net';
import type { Socket } from 'node:net';
import {
  CONNECT, DISCONNECT, PINGREQ, PUBLISH, PacketReader, encodeConnack, encodePingresp, parseConnect, parsePublish,
} from '../server/mqtt/packets.ts';

export interface FakeMqtt {
  port: number;
  retained: Map<string, string>;
  messages: Array<{ topic: string; payload: string; retain: boolean }>;
  connects: number;
  refused: number;
  dropClients(): void;
  close(): Promise<void>;
}

export async function startFakeMqtt(opts: { username: string; password: string }): Promise<FakeMqtt> {
  const sockets = new Set<Socket>();
  const fake: FakeMqtt = {
    port: 0,
    retained: new Map(),
    messages: [],
    connects: 0,
    refused: 0,
    dropClients() {
      for (const s of sockets) s.destroy();
    },
    close: () =>
      new Promise((done) => {
        for (const s of sockets) s.destroy();
        server.close(() => done());
      }),
  };
  const deliver = (topic: string, payload: string, retain: boolean): void => {
    fake.messages.push({ topic, payload, retain });
    if (retain) {
      if (payload === '') fake.retained.delete(topic);
      else fake.retained.set(topic, payload);
    }
  };

  const server = createServer((sock) => {
    sockets.add(sock);
    const reader = new PacketReader();
    let will: { topic: string; payload: string; retain: boolean } | undefined;
    let graceful = false;
    sock.on('data', (chunk: Buffer) => {
      for (const p of reader.push(chunk)) {
        if (p.type === CONNECT) {
          const c = parseConnect(p.body);
          if (c.username !== opts.username || c.password !== opts.password) {
            fake.refused++;
            sock.end(encodeConnack(5)); // not authorized
            return;
          }
          fake.connects++;
          will = c.will;
          sock.write(encodeConnack(0));
        } else if (p.type === PUBLISH) {
          const m = parsePublish(p);
          deliver(m.topic, m.payload, m.retain);
        } else if (p.type === PINGREQ) {
          sock.write(encodePingresp());
        } else if (p.type === DISCONNECT) {
          graceful = true;
          sock.end();
        }
      }
    });
    sock.on('error', () => {});
    sock.on('close', () => {
      sockets.delete(sock);
      if (!graceful && will) deliver(will.topic, will.payload, will.retain);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  fake.port = (server.address() as { port: number }).port;
  return fake;
}
