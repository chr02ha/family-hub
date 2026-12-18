// Minimal text-only WebSocket server, used ONLY by the fake Home Assistant for local
// development and tests (the production backend has no WebSocket server at all).
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { Server } from 'node:http';
import type { Duplex } from 'node:stream';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.from([0x80 | opcode, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function decodeFrame(buf: Buffer): { opcode: number; payload: Buffer; consumed: number } | null {
  if (buf.length < 2) return null;
  const opcode = buf[0]! & 0x0f;
  const masked = (buf[1]! & 0x80) !== 0;
  let len = buf[1]! & 0x7f;
  let offset = 2;
  if (len === 126) {
    if (buf.length < 4) return null;
    len = buf.readUInt16BE(2);
    offset = 4;
  } else if (len === 127) {
    if (buf.length < 10) return null;
    len = Number(buf.readBigUInt64BE(2));
    offset = 10;
  }
  const maskLen = masked ? 4 : 0;
  if (buf.length < offset + maskLen + len) return null;
  const mask = masked ? buf.subarray(offset, offset + 4) : null;
  const payload = Buffer.from(buf.subarray(offset + maskLen, offset + maskLen + len));
  if (mask) for (let i = 0; i < payload.length; i++) payload[i] = payload[i]! ^ mask[i % 4]!;
  return { opcode, payload, consumed: offset + maskLen + len };
}

export class WsConn extends EventEmitter {
  #sock: Duplex;
  #buf: Buffer = Buffer.alloc(0);

  constructor(sock: Duplex) {
    super();
    this.#sock = sock;
    sock.on('data', (d: Buffer) => this.#onData(d));
    sock.on('close', () => this.emit('close'));
    sock.on('error', () => sock.destroy());
  }

  send(text: string): void {
    if (!this.#sock.destroyed) this.#sock.write(encodeFrame(0x1, Buffer.from(text, 'utf8')));
  }

  close(): void {
    if (this.#sock.destroyed) return;
    this.#sock.write(encodeFrame(0x8, Buffer.alloc(0)));
    this.#sock.end();
  }

  #onData(d: Buffer): void {
    this.#buf = Buffer.concat([this.#buf, d]);
    for (;;) {
      const f = decodeFrame(this.#buf);
      if (!f) return;
      this.#buf = this.#buf.subarray(f.consumed);
      if (f.opcode === 0x1) this.emit('message', f.payload.toString('utf8'));
      else if (f.opcode === 0x9) this.#sock.write(encodeFrame(0xa, f.payload));
      else if (f.opcode === 0x8) this.close();
    }
  }
}

export function attachWs(server: Server, onConnection: (c: WsConn) => void): void {
  server.on('upgrade', (req, sock) => {
    const key = req.headers['sec-websocket-key'];
    if (typeof key !== 'string') {
      sock.destroy();
      return;
    }
    const accept = createHash('sha1').update(key + GUID).digest('base64');
    sock.write(
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    onConnection(new WsConn(sock));
  });
}
