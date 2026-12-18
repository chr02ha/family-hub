// Minimal MQTT 3.1.1 packet codec (QoS 0 only): enough to publish retained discovery/state
// messages to Mosquitto. Shared by the client and the dev/test fake broker. Zero dependencies.

export const CONNECT = 1;
export const CONNACK = 2;
export const PUBLISH = 3;
export const SUBSCRIBE = 8;
export const PINGREQ = 12;
export const PINGRESP = 13;
export const DISCONNECT = 14;

function varint(n: number): Buffer {
  const out: number[] = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) b |= 0x80;
    out.push(b);
  } while (n > 0);
  return Buffer.from(out);
}

function str(s: string): Buffer {
  const b = Buffer.from(s, 'utf8');
  if (b.length > 0xffff) throw new Error('mqtt_string_too_long');
  const len = Buffer.alloc(2);
  len.writeUInt16BE(b.length);
  return Buffer.concat([len, b]);
}

function packet(first: number, body: Buffer): Buffer {
  return Buffer.concat([Buffer.from([first]), varint(body.length), body]);
}

export interface ConnectOptions {
  clientId: string;
  username?: string;
  password?: string;
  keepaliveS: number;
  will?: { topic: string; payload: string; retain: boolean };
}

export function encodeConnect(o: ConnectOptions): Buffer {
  let flags = 0x02; // clean session
  if (o.will) flags |= 0x04 | (o.will.retain ? 0x20 : 0);
  if (o.username !== undefined) flags |= 0x80;
  if (o.password !== undefined) flags |= 0x40;
  const ka = Buffer.alloc(2);
  ka.writeUInt16BE(o.keepaliveS);
  const parts = [str('MQTT'), Buffer.from([4, flags]), ka, str(o.clientId)];
  if (o.will) parts.push(str(o.will.topic), str(o.will.payload));
  if (o.username !== undefined) parts.push(str(o.username));
  if (o.password !== undefined) parts.push(str(o.password));
  return packet(CONNECT << 4, Buffer.concat(parts));
}

export const encodeConnack = (rc: number): Buffer => packet(CONNACK << 4, Buffer.from([0, rc]));

export function encodePublish(topic: string, payload: string, retain: boolean): Buffer {
  return packet((PUBLISH << 4) | (retain ? 1 : 0), Buffer.concat([str(topic), Buffer.from(payload, 'utf8')]));
}

export const encodePingreq = (): Buffer => Buffer.from([PINGREQ << 4, 0]);
export const encodePingresp = (): Buffer => Buffer.from([PINGRESP << 4, 0]);
export const encodeDisconnect = (): Buffer => Buffer.from([DISCONNECT << 4, 0]);

export interface Packet {
  type: number;
  flags: number;
  body: Buffer;
}

/** Incremental parser: feed socket chunks, get whole packets. Rejects oversized packets. */
export class PacketReader {
  #buf = Buffer.alloc(0);
  #max: number;

  constructor(maxBytes = 256 * 1024) {
    this.#max = maxBytes;
  }

  push(chunk: Buffer): Packet[] {
    this.#buf = Buffer.concat([this.#buf, chunk]);
    const out: Packet[] = [];
    for (;;) {
      if (this.#buf.length < 2) break;
      let len = 0;
      let mul = 1;
      let i = 1;
      let complete = false;
      for (; i < 5 && i < this.#buf.length; i++) {
        const b = this.#buf[i]!;
        len += (b & 0x7f) * mul;
        mul *= 128;
        if ((b & 0x80) === 0) {
          complete = true;
          i++;
          break;
        }
      }
      if (!complete) {
        if (i >= 5) throw new Error('mqtt_bad_length');
        break;
      }
      if (len > this.#max) throw new Error('mqtt_packet_too_large');
      if (this.#buf.length < i + len) break;
      const first = this.#buf[0]!;
      out.push({ type: first >> 4, flags: first & 0x0f, body: this.#buf.subarray(i, i + len) });
      this.#buf = this.#buf.subarray(i + len);
    }
    return out;
  }
}

export function readString(buf: Buffer, offset: number): { value: string; next: number } {
  const len = buf.readUInt16BE(offset);
  return { value: buf.subarray(offset + 2, offset + 2 + len).toString('utf8'), next: offset + 2 + len };
}

export interface ParsedConnect {
  clientId: string;
  username?: string;
  password?: string;
  will?: { topic: string; payload: string; retain: boolean };
  keepaliveS: number;
}

export function parseConnect(body: Buffer): ParsedConnect {
  let p = readString(body, 0); // protocol name
  let o = p.next;
  const flags = body[o + 1]!;
  const keepaliveS = body.readUInt16BE(o + 2);
  o += 4;
  p = readString(body, o);
  const out: ParsedConnect = { clientId: p.value, keepaliveS };
  o = p.next;
  if (flags & 0x04) {
    const t = readString(body, o);
    const m = readString(body, t.next);
    out.will = { topic: t.value, payload: m.value, retain: (flags & 0x20) !== 0 };
    o = m.next;
  }
  if (flags & 0x80) {
    p = readString(body, o);
    out.username = p.value;
    o = p.next;
  }
  if (flags & 0x40) {
    p = readString(body, o);
    out.password = p.value;
  }
  return out;
}

export function parsePublish(pkt: Packet): { topic: string; payload: string; retain: boolean } {
  const t = readString(pkt.body, 0);
  const qos = (pkt.flags >> 1) & 3;
  const start = t.next + (qos > 0 ? 2 : 0);
  return { topic: t.value, payload: pkt.body.subarray(start).toString('utf8'), retain: (pkt.flags & 1) === 1 };
}
