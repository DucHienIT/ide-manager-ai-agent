// Who may see the board: this machine always, any other device only after typing the code shown here.

import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/** How long a device that has entered the code is remembered. */
export const DEVICE_TTL_MS = 30 * 86_400_000;

const FREE_TRIES = 5;
const FIRST_LOCK_MS = 60_000;
const MAX_LOCK_MS = 3_600_000;

export interface AccessDeps {
  /** The key saved by an earlier run, so that devices stay signed in across restarts. */
  savedKey: string | null;
  saveKey: (key: string) => void;
  now: () => number;
}

export type Attempt = { ok: true; pass: string } | { ok: false; retryAfterMs: number };

const newCode = (): string => String(randomInt(1_000_000)).padStart(6, '0');
const newKey = (): string => randomBytes(32).toString('hex');

function same(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export class Access {
  /** Six digits, new on every start. Never sent to another device. */
  code = newCode();
  /** Signs the pass a device gets for the right code. Replacing it voids every pass given out. */
  private key: string;
  private readonly deps: AccessDeps;
  private failures = 0;
  private lockedUntil = 0;

  constructor(deps: AccessDeps) {
    this.deps = deps;
    this.key = deps.savedKey ?? newKey();
    if (!deps.savedKey) deps.saveKey(this.key);
  }

  /** Too many wrong tries: codes are refused unread for now. */
  get locked(): boolean {
    return this.deps.now() < this.lockedUntil;
  }

  /**
   * Checks a typed code. Wrong tries are counted for all devices together, because one attacker
   * can hold many addresses. Past the free tries each further miss doubles the wait, up to an
   * hour, which puts guessing six digits out of reach.
   */
  enter(typed: string): Attempt {
    const now = this.deps.now();
    if (this.locked) return { ok: false, retryAfterMs: this.lockedUntil - now };
    if (same(typed.replace(/\s/g, ''), this.code)) {
      this.failures = 0;
      const expires = String(now + DEVICE_TTL_MS);
      return { ok: true, pass: `${expires}.${this.sign(expires)}` };
    }
    this.failures++;
    if (this.failures < FREE_TRIES) return { ok: false, retryAfterMs: 0 };
    const wait = Math.min(MAX_LOCK_MS, FIRST_LOCK_MS * 2 ** (this.failures - FREE_TRIES));
    this.lockedUntil = now + wait;
    return { ok: false, retryAfterMs: wait };
  }

  /** Whether a pass was given out by us, is still valid, and has not been voided. */
  accepts(pass: string | null): boolean {
    const [expires, signature] = (pass ?? '').split('.');
    if (!expires || !signature || !same(signature, this.sign(expires))) return false;
    return Number(expires) > this.deps.now();
  }

  /** New code; every device has to enter it again. Also lifts a lock caused by wrong tries. */
  rotate(): void {
    this.code = newCode();
    this.key = newKey();
    this.failures = 0;
    this.lockedUntil = 0;
    this.deps.saveKey(this.key);
  }

  private sign(expires: string): string {
    return createHmac('sha256', this.key).update(expires).digest('base64url');
  }
}
