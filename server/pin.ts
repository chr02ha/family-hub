// SECURITY: parent PIN handling.
// - PIN is stored only as a salted scrypt hash (never plain text, never logged).
// - Wrong PINs lock the address and, at a higher count, everybody; each lock is longer than the last.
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

/** A PIN being set now. Older, shorter ones keep working until changed. */
export function isValidNewPin(pin: unknown): pin is string {
  return isValidPinFormat(pin) && pin.length >= 6;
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

export interface LockPolicy {
  /** Wrong PINs from one address before it is locked. Everybody together gets three times as many. */
  maxAttempts: number;
  /** First lock; each further one doubles, up to `maxLockMs`. */
  lockMs: number;
  maxLockMs: number;
}

export const DEFAULT_LOCK_POLICY: LockPolicy = { maxAttempts: 10, lockMs: 15 * 60_000, maxLockMs: 24 * 3600_000 };

/**
 * `paired`: the request comes from a paired screen; `open`: from anyone on the LAN (approving a pairing).
 * Separate budgets, so a stranger cannot lock the parents out of the wall.
 */
export type LockScope = 'paired' | 'open';

interface Bucket {
  fails: number;
  /** Locks so far: decides how long the next one is. */
  level: number;
  lockedUntil: number;
  lastFail: number;
}
export type LockState = Record<string, Bucket>;

const GLOBAL_FACTOR = 3;
const MAX_BUCKETS = 500;

// SECURITY: verifying a PIN is async (scrypt), so the budget must be reserved BEFORE the check.
// Otherwise a burst of parallel requests all pass the lock check and the whole PIN space can
// be tried before the first failure is recorded. Use tryBegin()/finish() around every check.
// The state is saved (without the PIN), so restarting the add-on does not give a fresh budget.
export class LoginLimiter {
  #buckets = new Map<string, Bucket>();
  #inflight = new Map<string, number>();
  #policy: LockPolicy;
  #now: () => number;
  #save: (state: LockState) => void;

  constructor(opts: { policy?: LockPolicy; now?: () => number; load?: unknown; save?: (state: LockState) => void } = {}) {
    this.#policy = opts.policy ?? DEFAULT_LOCK_POLICY;
    this.#now = opts.now ?? Date.now;
    this.#save = opts.save ?? (() => {});
    if (typeof opts.load === 'object' && opts.load !== null) {
      for (const [key, v] of Object.entries(opts.load as LockState)) {
        if ([v?.fails, v?.level, v?.lockedUntil, v?.lastFail].every(Number.isFinite)) this.#buckets.set(key, { ...v });
      }
    }
  }

  #keys(scope: LockScope, address: string): Array<[string, number]> {
    return [
      [`${scope}:${address}`, this.#policy.maxAttempts],
      [`${scope}:*`, this.#policy.maxAttempts * GLOBAL_FACTOR],
    ];
  }

  /** The bucket with old history forgotten and the lock never longer than the current policy allows. */
  #bucket(key: string): Bucket | undefined {
    const b = this.#buckets.get(key);
    if (!b) return undefined;
    const t = this.#now();
    b.lockedUntil = Math.min(b.lockedUntil, t + this.#policy.maxLockMs);
    if (t - Math.max(b.lockedUntil, b.lastFail) > this.#policy.maxLockMs) {
      this.#buckets.delete(key);
      return undefined;
    }
    return b;
  }

  remainingLockMs(scope: LockScope = 'paired', address = ''): number {
    return Math.max(0, ...this.#keys(scope, address).map(([key]) => (this.#bucket(key)?.lockedUntil ?? 0) - this.#now()));
  }

  /** Reserves one attempt. False when locked or when pending + failed attempts already fill a budget. */
  tryBegin(scope: LockScope = 'paired', address = ''): boolean {
    if (this.remainingLockMs(scope, address) > 0) return false;
    const keys = this.#keys(scope, address);
    if (keys.some(([key, max]) => (this.#bucket(key)?.fails ?? 0) + (this.#inflight.get(key) ?? 0) >= max)) return false;
    for (const [key] of keys) this.#inflight.set(key, (this.#inflight.get(key) ?? 0) + 1);
    return true;
  }

  /**
   * Releases a reservation made by tryBegin() and records its outcome. Call exactly once.
   * Returns how long the lock is when this failure started one, else 0.
   */
  finish(ok: boolean, scope: LockScope = 'paired', address = ''): number {
    let started = 0;
    const t = this.#now();
    for (const [key, max] of this.#keys(scope, address)) {
      const n = (this.#inflight.get(key) ?? 1) - 1;
      if (n > 0) this.#inflight.set(key, n);
      else this.#inflight.delete(key);
      if (ok) {
        this.#buckets.delete(key);
        continue;
      }
      let b = this.#bucket(key);
      if (!b) {
        this.#makeRoom();
        this.#buckets.set(key, (b = { fails: 0, level: 0, lockedUntil: 0, lastFail: t }));
      }
      b.lastFail = t;
      b.fails++;
      // A lower limit than when these were counted still locks.
      if (b.fails >= max) {
        const ms = Math.min(this.#policy.lockMs * 2 ** b.level, this.#policy.maxLockMs);
        b.lockedUntil = t + ms;
        b.level++;
        b.fails = 0;
        started = Math.max(started, ms);
      }
    }
    this.#persist();
    return started;
  }

  /** A new PIN was set (only a parent can): everyone starts over. */
  reset(): void {
    this.#buckets.clear();
    this.#persist();
  }

  #makeRoom(): void {
    if (this.#buckets.size < MAX_BUCKETS) return;
    const t = this.#now();
    for (const [key, b] of this.#buckets) {
      if (!key.endsWith(':*') && b.lockedUntil <= t) {
        this.#buckets.delete(key);
        return;
      }
    }
  }

  #persist(): void {
    this.#save(Object.fromEntries(this.#buckets));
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
