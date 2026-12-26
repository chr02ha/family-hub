// Shared HTTP helpers (no dependencies). Route modules import these instead of http.ts.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import type { TLSSocket } from 'node:tls';

export const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; " +
    "script-src 'self'; connect-src 'self'; font-src 'self'; frame-ancestors 'self'",
};

export class HttpError extends Error {
  status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

export function sendJson(res: ServerResponse, status: number, body?: unknown): void {
  const payload = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(payload);
}

/** SECURITY: bodies are capped (default 16 KB) so a client cannot exhaust memory. */
export async function readJson(req: IncomingMessage, limit = 16 * 1024): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, 'too_large');
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'bad_json');
  }
}

/** Fixed-window limiter shared by kiosk actions (touch controls, chore taps). */
export function windowLimiter(max: number, windowMs: number, now: () => number = Date.now): () => boolean {
  const log: number[] = [];
  return () => {
    const t = now();
    while (log.length && t - log[0]! > windowMs) log.shift();
    if (log.length >= max) return false;
    log.push(t);
    return true;
  };
}

/** Raw TCP peer address with IPv4-mapped IPv6 prefix stripped. */
export function peerAddress(req: IncomingMessage): string {
  const a = req.socket.remoteAddress ?? '';
  return a.startsWith('::ffff:') ? a.slice(7) : a;
}

/**
 * SECURITY: resolves the real client IP for per-device rate limits, PIN lockouts, and screen
 * labels. Only trusts X-Forwarded-For when the direct TCP peer is in `trustedProxies`, and walks
 * the chain right-to-left so a client behind the proxy cannot spoof an arbitrary leftmost entry.
 * Never use this for ingress actor authentication (use `peerAddress` instead).
 */
export function clientAddressOf(req: IncomingMessage, trustedProxies: readonly string[] = []): string {
  const peer = peerAddress(req);
  if (!trustedProxies.length || !trustedProxies.includes(peer)) return peer;
  const raw = req.headers['x-forwarded-for'];
  const joined = Array.isArray(raw) ? raw.join(',') : (raw ?? '');
  if (!joined || joined.length > 1000) return peer;
  const parts = joined.split(',').slice(-16);
  let lastValid = peer;
  for (let i = parts.length - 1; i >= 0; i--) {
    const trimmed = parts[i]!.trim().replace(/^\[|\]$/g, '');
    const ip = trimmed.startsWith('::ffff:') ? trimmed.slice(7) : trimmed;
    if (!isIP(ip)) return lastValid;
    lastValid = ip;
    if (!trustedProxies.includes(ip)) return ip;
  }
  return lastValid;
}

/**
 * SECURITY: true when the direct socket uses TLS, or when a trusted reverse proxy reports
 * `X-Forwarded-Proto: https` (last value wins if appended). Used for the `Secure` cookie flag.
 */
export function isSecureRequest(req: IncomingMessage, trustedProxies: readonly string[] = []): boolean {
  if ((req.socket as TLSSocket).encrypted) return true;
  if (!trustedProxies.length || !trustedProxies.includes(peerAddress(req))) return false;
  const raw = req.headers['x-forwarded-proto'];
  const joined = Array.isArray(raw) ? raw.join(',') : (raw ?? '');
  const proto = joined.split(',').at(-1)?.trim().toLowerCase();
  return proto === 'https';
}
