// Screen pairing: a direct (LAN) browser sees nothing until a parent approves it, like signing a TV in.
//
// SECURITY
// - The new screen asks for a pairing: it gets a short code (shown on screen, also in the QR) and a
//   secret that never leaves it. The code only lets someone APPROVE the request; only the holder of
//   the secret can collect the screen token.
// - Approval needs the parent: HA ingress, a PIN session, or the PIN itself (same limiter as login, separate budget for unpaired devices).
// - The token lives in an HttpOnly, SameSite=Strict cookie (so <img> / EventSource carry it); the
//   database keeps only its SHA-256. Pending requests are in memory only and expire.
// COMPLIANCE (data minimisation): per screen only a device label, its LAN address and two dates.
// Screens are not part of backups: a restore keeps the screens this hub already has; a fresh install has none.
import { createHash, randomBytes, randomInt } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { TLSSocket } from 'node:tls';
import { cleanLabel } from './bindings.ts';
import type { Db } from './db.ts';
import { HttpError, readJson, sendJson, windowLimiter } from './http-util.ts';
import type { Logger } from './logger.ts';

export const SCREEN_COOKIE = 'fh_screen';
const COOKIE_MAX_AGE_S = 400 * 24 * 3600; // the longest browsers keep a cookie; renewed on every load
export const PAIR_TTL_MS = 5 * 60_000;
const MAX_SCREENS = 50;
const MAX_PENDING = 30;
const MAX_PENDING_PER_ADDRESS = 3;
const SEEN_EVERY_MS = 3600_000;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
const CODE_LENGTH = 6;

interface Pending {
  code: string;
  secretHash: string;
  address: string;
  device: string;
  expires: number;
  approved: boolean;
}

export interface ScreenInfo {
  id: number;
  name: string;
  address: string;
  created_at: string;
  last_seen_at: string;
}

const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');

function cookieToken(req: IncomingMessage): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === SCREEN_COOKIE) {
      const value = part.slice(at + 1).trim();
      return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
    }
  }
  return null;
}

function hasScreenCookie(req: IncomingMessage): boolean {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === SCREEN_COOKIE && part.slice(at + 1).trim() !== '') {
      return true;
    }
  }
  return false;
}

const screenCookie = (secure: boolean, token: string): string =>
  `${SCREEN_COOKIE}=${token}; Path=/; Max-Age=${COOKIE_MAX_AGE_S}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
const clearScreenCookie = (secure: boolean): string =>
  `${SCREEN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;

/** A short label from the User-Agent ("Android · Chrome"), so a parent can tell screens apart. */
export function deviceLabel(userAgent: string | undefined): string {
  const ua = (userAgent ?? '').slice(0, 400);
  const os = /iPad/.test(ua) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrom(e|ium)\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return [os, browser].filter(Boolean).join(' · ') || '?';
}

const cleanCode = (value: unknown): string =>
  typeof value === 'string' && value.length <= 20 ? value.toUpperCase().replace(/[^A-Z0-9]/g, '') : '';

export interface ScreensDeps {
  db: Db;
  log: Logger;
  now?: () => number;
  language: () => string;
  pinSet: () => boolean;
  isIngress: (req: IncomingMessage) => boolean;
  isAdmin: (req: IncomingMessage) => boolean;
  requireAdmin: (req: IncomingMessage) => void;
  /** Settings changed from Home Assistant only (the screen list). */
  requireFullAdmin: (req: IncomingMessage) => void;
  /** Checks the parent PIN under the login limiter; answers the request itself and returns false when refused. */
  checkPin: (req: IncomingMessage, res: ServerResponse, pin: unknown) => Promise<boolean>;
  /** Resolves the client IP (supports trusted reverse proxies). */
  clientAddress?: (req: IncomingMessage) => string;
  /** True when the client reached the server over HTTPS (direct TLS or trusted proxy). */
  isSecure?: (req: IncomingMessage) => boolean;
  /** Called after the paired screens table changes (pair completed, renamed, or revoked). */
  onChange?: () => void;
}

export function createScreens(deps: ScreensDeps) {
  const { db, log } = deps;
  const now = deps.now ?? Date.now;
  const clientAddress = deps.clientAddress ?? ((req: IncomingMessage) => (req.socket.remoteAddress ?? '').replace(/^::ffff:/, ''));
  const isSecure = deps.isSecure ?? ((req: IncomingMessage) => Boolean((req.socket as TLSSocket).encrypted));
  const pending = new Map<string, Pending>(); // by code
  const open = new Map<number, Set<ServerResponse>>();
  // Per address, so one noisy device cannot use up everyone's budget.
  const perAddress = (max: number) => {
    const limiters = new Map<string, () => boolean>();
    return (address: string): boolean => {
      let allowed = limiters.get(address);
      if (!allowed) {
        if (limiters.size >= 500) limiters.clear(); // bounded memory
        limiters.set(address, (allowed = windowLimiter(max, 60_000, now)));
      }
      return allowed();
    };
  };
  const startAllowed = perAddress(10);
  const lookupAllowed = perAddress(30);
  const pollAllowed = perAddress(120);
  const screenCount = (): number => (db.prepare('SELECT COUNT(*) AS n FROM screens').get() as { n: number }).n;

  const prune = (): void => {
    const t = now();
    for (const [code, p] of pending) if (p.expires <= t) pending.delete(code);
  };

  /** The paired screen behind this request, or null. */
  function identify(req: IncomingMessage): number | null {
    const token = cookieToken(req);
    if (!token) return null;
    const row = db.prepare('SELECT id, last_seen_at FROM screens WHERE token_hash = ?').get(sha256(token)) as
      | { id: number; last_seen_at: string }
      | undefined;
    if (!row) return null;
    if (now() - Date.parse(row.last_seen_at) > SEEN_EVERY_MS) {
      db.prepare('UPDATE screens SET last_seen_at = ? WHERE id = ?').run(new Date(now()).toISOString(), row.id);
    }
    return row.id;
  }

  /** Remembers a screen's open response (live events, camera stream) so revoking can cut it. */
  function track(id: number, res: ServerResponse): void {
    let set = open.get(id);
    if (!set) open.set(id, (set = new Set()));
    set.add(res);
    res.once('close', () => {
      set.delete(res);
      if (!set.size) open.delete(id);
    });
  }

  /** Pushes the cookie's expiry forward while the screen is in use. */
  function renew(req: IncomingMessage, res: ServerResponse): void {
    const token = cookieToken(req);
    if (token && identify(req) !== null) res.setHeader('set-cookie', screenCookie(isSecure(req), token));
  }

  /** Drops a stale or invalid screen cookie when rejecting an unpaired request. */
  function clearIfPresent(req: IncomingMessage, res: ServerResponse): void {
    if (hasScreenCookie(req)) res.setHeader('set-cookie', clearScreenCookie(isSecure(req)));
  }

  function byCode(value: unknown): Pending {
    prune();
    const p = pending.get(cleanCode(value));
    if (!p) throw new HttpError(404, 'code_not_found');
    return p;
  }

  async function route(req: IncomingMessage, res: ServerResponse, method: string, path: string, url: URL): Promise<boolean> {
    const address = clientAddress(req);

    if (method === 'POST' && path === '/api/pair/start') {
      prune();
      if (!startAllowed(address)) throw new HttpError(429, 'rate_limited');
      // One address cannot fill the table: its oldest request makes room for the new one.
      const mine = [...pending.values()].filter((p) => p.address === address);
      if (mine.length >= MAX_PENDING_PER_ADDRESS) pending.delete(mine[0]!.code);
      if (pending.size >= MAX_PENDING) throw new HttpError(429, 'rate_limited');
      let code = '';
      do code = Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
      while (pending.has(code));
      const secret = randomBytes(32).toString('base64url');
      pending.set(code, {
        code,
        secretHash: sha256(secret),
        address,
        device: deviceLabel(req.headers['user-agent']),
        expires: now() + PAIR_TTL_MS,
        approved: false,
      });
      sendJson(res, 200, { code, secret, expires_in_s: PAIR_TTL_MS / 1000, language: deps.language() });
      return true;
    }

    // The new screen waits here. Approved: it (and only it, by the secret) receives the cookie, once.
    if (method === 'POST' && path === '/api/pair/poll') {
      if (!pollAllowed(address)) throw new HttpError(429, 'rate_limited');
      const body = (await readJson(req)) as { secret?: unknown } | null;
      const secret = body?.secret;
      prune();
      const hash = typeof secret === 'string' && secret.length <= 100 ? sha256(secret) : '';
      const p = [...pending.values()].find((x) => x.secretHash === hash);
      if (!p) {
        sendJson(res, 200, { status: 'expired' });
        return true;
      }
      if (!p.approved) {
        sendJson(res, 200, { status: 'pending' });
        return true;
      }
      if (screenCount() >= MAX_SCREENS) throw new HttpError(409, 'too_many_screens');
      pending.delete(p.code);
      const token = randomBytes(32).toString('base64url');
      const at = new Date(now()).toISOString();
      const r = db
        .prepare('INSERT INTO screens (name, address, token_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)')
        .run(p.device, p.address, sha256(token), at, at);
      log.info('screen paired', { id: Number(r.lastInsertRowid) });
      deps.onChange?.();
      res.setHeader('set-cookie', screenCookie(isSecure(req), token));
      sendJson(res, 200, { status: 'approved' });
      return true;
    }

    // What the parent sees before approving.
    if (method === 'GET' && path === '/api/pair/request') {
      if (!lookupAllowed(address)) throw new HttpError(429, 'rate_limited');
      const p = byCode(url.searchParams.get('code'));
      sendJson(res, 200, {
        code: p.code,
        device: p.device,
        address: p.address,
        approved: p.approved,
        needs_pin: !deps.isAdmin(req),
        pin_set: deps.pinSet(),
        language: deps.language(),
      });
      return true;
    }

    if (method === 'POST' && path === '/api/pair/approve') {
      const body = (await readJson(req)) as { code?: unknown; pin?: unknown; name?: unknown } | null;
      const p = byCode(body?.code);
      const name = cleanLabel(body?.name ?? null);
      if (name === undefined) throw new HttpError(400, 'invalid_name');
      if (!deps.isAdmin(req)) {
        if (!deps.pinSet()) throw new HttpError(409, 'pin_not_set');
        if (!(await deps.checkPin(req, res, body?.pin))) return true;
      }
      if (p.approved) throw new HttpError(409, 'already_approved');
      if (screenCount() >= MAX_SCREENS) throw new HttpError(409, 'too_many_screens');
      p.approved = true;
      if (name) p.device = name;
      log.info('screen approved', { actor: deps.isIngress(req) ? 'ingress' : 'direct' });
      sendJson(res, 200, { ok: true, device: p.device });
      return true;
    }

    if (method === 'GET' && path === '/api/admin/screens') {
      deps.requireFullAdmin(req);
      const current = identify(req);
      const rows = db.prepare('SELECT id, name, address, created_at, last_seen_at FROM screens ORDER BY id').all() as unknown as ScreenInfo[];
      sendJson(res, 200, { screens: rows.map((r) => ({ ...r, current: r.id === current })) });
      return true;
    }

    const one = /^\/api\/admin\/screens\/(\d+)$/.exec(path);
    if (one && method === 'PATCH') {
      deps.requireFullAdmin(req);
      const body = (await readJson(req)) as { name?: unknown } | null;
      const name = cleanLabel(body?.name);
      if (!name) throw new HttpError(400, 'invalid_name');
      if (!db.prepare('UPDATE screens SET name = ? WHERE id = ?').run(name, Number(one[1])).changes) throw new HttpError(404, 'not_found');
      deps.onChange?.();
      sendJson(res, 200, { ok: true });
      return true;
    }
    if (one && method === 'DELETE') {
      deps.requireFullAdmin(req);
      const id = Number(one[1]);
      if (!db.prepare('DELETE FROM screens WHERE id = ?').run(id).changes) throw new HttpError(404, 'not_found');
      const cut = [...(open.get(id) ?? [])].filter((r) => r !== res);
      sendJson(res, 200, { ok: true });
      for (const r of cut) r.destroy();
      deps.onChange?.();
      log.info('screen revoked', { id });
      return true;
    }

    return false;
  }

  return { route, identify, track, renew, clearIfPresent };
}
