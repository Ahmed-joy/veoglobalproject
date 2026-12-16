// Admin password recovery guardrails.
//
// Recovery is intentionally not an email/username-only reset: this app
// has no verified admin email address. The site owner proves control of
// the deployment with a long secret configured only in the server
// environment (Railway variable VEO_ADMIN_RECOVERY_SECRET). The secret
// is compared server-side, never stored in the database, never returned
// to the browser, and must never be sent through chat or written to logs.

import { createHash, timingSafeEqual } from "node:crypto";

export const ADMIN_RECOVERY_ENV = "VEO_ADMIN_RECOVERY_SECRET";
export const ADMIN_RECOVERY_MIN_SECRET_LENGTH = 32;
export const ADMIN_RECOVERY_MAX_SECRET_LENGTH = 256;
export const ADMIN_RECOVERY_MAX_FAILURES = 5;
export const ADMIN_RECOVERY_GLOBAL_MAX_FAILURES = 25;
export const ADMIN_RECOVERY_WINDOW_MS = 15 * 60 * 1000;
export const ADMIN_RECOVERY_GLOBAL_RATE_LIMIT_KEY = "global";

export function configuredAdminRecoverySecret(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const secret = env[ADMIN_RECOVERY_ENV] ?? "";
  if (
    secret.length < ADMIN_RECOVERY_MIN_SECRET_LENGTH ||
    secret.length > ADMIN_RECOVERY_MAX_SECRET_LENGTH
  ) {
    return null;
  }
  return secret;
}

/** Constant-time text comparison (lengths are hidden by hashing first). */
export function recoverySecretMatches(
  supplied: string,
  configured: string,
): boolean {
  const suppliedDigest = createHash("sha256").update(supplied).digest();
  const configuredDigest = createHash("sha256").update(configured).digest();
  return timingSafeEqual(suppliedDigest, configuredDigest);
}

type FailureBucket = {
  failures: number;
  windowStartedAt: number;
};

/**
 * Small in-memory failure limiter for the public recovery action.
 * Buckets are keyed by client address + normalized username in the
 * action handler, so one address guessing cannot lock out every other
 * address. A successful recovery clears that bucket. Process restart
 * clears buckets too; the long deployment secret remains the real gate.
 */
export class AdminRecoveryRateLimiter {
  private readonly buckets = new Map<string, FailureBucket>();

  constructor(
    private readonly maxFailures = ADMIN_RECOVERY_MAX_FAILURES,
    private readonly windowMs = ADMIN_RECOVERY_WINDOW_MS,
  ) {}

  private current(key: string, now: number): FailureBucket | null {
    const bucket = this.buckets.get(key);
    if (!bucket) return null;
    if (now - bucket.windowStartedAt >= this.windowMs) {
      this.buckets.delete(key);
      return null;
    }
    return bucket;
  }

  isLimited(key: string, now = Date.now()): boolean {
    const bucket = this.current(key, now);
    return bucket !== null && bucket.failures >= this.maxFailures;
  }

  recordFailure(key: string, now = Date.now()): void {
    const bucket = this.current(key, now);
    if (!bucket) {
      this.buckets.set(key, { failures: 1, windowStartedAt: now });
      return;
    }
    bucket.failures += 1;
  }

  clear(key: string): void {
    this.buckets.delete(key);
  }
}

export function adminRecoveryRateLimitKey(
  clientIp: string | undefined,
  username: string,
): string {
  const address = clientIp?.trim() || "unknown-address";
  return `${address}\n${username.trim().toLowerCase()}`;
}
