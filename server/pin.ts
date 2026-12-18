// SECURITY: parent PIN handling.
// - PIN is stored only as a salted scrypt hash (never plain text, never logged).
// - Login attempts are rate limited (global, because direct-port clients share one LAN).
// - Admin sessions live in memory only and expire after inactivity.
// COMPLIANCE: the PIN is an authentication secret, not personal data; it is excluded from
// backups' readable content because only the hash is persisted in /data.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt) as (
  pw: string,
  salt: Buffer,
  keylen: number,
  opts: { N: number; r: number; p: number },
) => Promise<Buffer>;

const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 32;

export function isValidPinFormat(pin: unknown): pin is string {
  return typeof pin === 'string' && /^\d{4,8}$/.test(pin);
}

export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(pin, salt, KEYLEN, { N, r: R, p: P });
  return ['scrypt', N, R, P, salt.toString('base64'), hash.toString('base64')].join('$');
}

export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, saltB64, hashB64] = stored.split('$');
  if (alg !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scryptAsync(pin, Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// SECURITY: verifying a PIN is async (scrypt), so the budget must be reserved BEFORE the check.
// Otherwise a burst of parallel requests all pass the lock check and the whole 4-digit space can
// be tried before the first failure is recorded. Use tryBegin()/finish() around every check.
export class LoginLimiter {
  #fails = 0;
  #inflight = 0;
  #lockedUntil = 0;
  #max: number;
  #lockMs: number;
  #now: () => number;

  constructor(opts: { maxFails?: number; lockMs?: number; now?: () => number } = {}) {
    this.#max = opts.maxFails ?? 5;
    this.#lockMs = opts.lockMs ?? 5 * 60_000;
    this.#now = opts.now ?? Date.now;
  }

  remainingLockMs(): number {
    return Math.max(0, this.#lockedUntil - this.#now());
  }

  /** Reserves one attempt. False when locked or when pending + failed attempts already fill the budget. */
  tryBegin(): boolean {
    if (this.remainingLockMs() > 0) return false;
    if (this.#fails + this.#inflight >= this.#max) return false;
    this.#inflight++;
    return true;
  }

  /** Releases a reservation made by tryBegin() and records its outcome. Call exactly once. */
  finish(ok: boolean): void {
    this.#inflight = Math.max(0, this.#inflight - 1);
    if (ok) this.recordSuccess();
    else this.recordFailure();
  }

  recordFailure(): void {
    this.#fails++;
    if (this.#fails >= this.#max) {
      this.#lockedUntil = this.#now() + this.#lockMs;
      this.#fails = 0;
    }
  }

  recordSuccess(): void {
    this.#fails = 0;
    this.#lockedUntil = 0;
  }
}

export class AdminSessions {
  #sessions = new Map<string, number>(); // token -> last seen (ms)
  #idleMs: number;
  #now: () => number;

  constructor(opts: { idleMs?: number; now?: () => number } = {}) {
    this.#idleMs = opts.idleMs ?? 5 * 60_000;
    this.#now = opts.now ?? Date.now;
  }

  get idleMs(): number {
    return this.#idleMs;
  }

  #prune(): void {
    const t = this.#now();
    for (const [token, seen] of this.#sessions) if (t - seen > this.#idleMs) this.#sessions.delete(token);
  }

  create(): string {
    this.#prune();
    while (this.#sessions.size >= 5) {
      const oldest = this.#sessions.keys().next().value as string;
      this.#sessions.delete(oldest);
    }
    const token = randomBytes(32).toString('base64url');
    this.#sessions.set(token, this.#now());
    return token;
  }

  check(token: string | undefined): boolean {
    if (!token) return false;
    const seen = this.#sessions.get(token);
    if (seen === undefined) return false;
    if (this.#now() - seen > this.#idleMs) {
      this.#sessions.delete(token);
      return false;
    }
    this.#sessions.set(token, this.#now());
    return true;
  }

  revoke(token: string | undefined): void {
    if (token) this.#sessions.delete(token);
  }

  clear(): void {
    this.#sessions.clear();
  }
}
