// Browser-response minimization helpers.
//
// The browser necessarily receives the data its UI renders, and a
// logged-in user can inspect that data. These helpers therefore do
// not pretend responses are invisible. They keep secrets, upstream
// payloads and raw Qiwa session identifiers server-side, expose only
// short-lived opaque selection references, return generic errors,
// and slow bulk scraping with authenticated rate limits.

export interface SelectionContext {
  kind: "live" | "loaded" | "search" | "verified" | "candidate";
  userId: number;
  credentialId?: number;
  occupationId?: string;
  categoryId?: number;
  city?: string;
  date?: string;
  languageCode?: string;
  sessionId?: string;
  loadedRowId?: number;
  flow?: "prometric" | "targeted";
  examId?: string | null;
  siteId?: string | null;
  siteCity?: string | null;
  durationRaw?: number | null;
  startAt?: string | null;
  countryId?: number | null;
  testCenterName?: string | null;
  testCenterAddress?: string | null;
  testCenterCity?: string | null;
  availableSeats?: number | null;
  loadBalancer?: boolean;
  collectedOnly?: boolean;
  centreName?: string;
  time?: string;
}

interface SelectionRecord {
  context: SelectionContext;
  expiresAt: number;
  usedAt: number | null;
}

const SELECTION_TTL_MS = 15 * 60 * 1000;
const MAX_SELECTION_REFS = 5000;
const selectionRefs = new Map<string, SelectionRecord>();

function pruneSelectionRefs(now = Date.now()): void {
  for (const [ref, record] of selectionRefs) {
    if (record.expiresAt <= now) selectionRefs.delete(ref);
  }
  while (selectionRefs.size > MAX_SELECTION_REFS) {
    const oldest = selectionRefs.keys().next().value as string | undefined;
    if (!oldest) break;
    selectionRefs.delete(oldest);
  }
}

export function issueSelectionRef(
  context: SelectionContext,
  now = Date.now(),
): string {
  pruneSelectionRefs(now);
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const ref = `sel_${Buffer.from(bytes).toString("base64url")}`;
  selectionRefs.set(ref, {
    context: { ...context },
    expiresAt: now + SELECTION_TTL_MS,
    usedAt: null,
  });
  return ref;
}

export function resolveSelectionRef(
  ref: string,
  expected: { userId: number; kinds?: SelectionContext["kind"][] },
  now = Date.now(),
): SelectionContext {
  pruneSelectionRefs(now);
  const record = selectionRefs.get(ref);
  if (
    !record ||
    record.expiresAt <= now ||
    record.usedAt !== null ||
    record.context.userId !== expected.userId ||
    (expected.kinds && !expected.kinds.includes(record.context.kind))
  ) {
    throw new Error(
      "This session selection expired. Search the sessions again and select a fresh session.",
    );
  }
  return { ...record.context };
}

export function markSelectionRefUsed(ref: string, now = Date.now()): void {
  const record = selectionRefs.get(ref);
  if (record) record.usedAt = now;
}

export function selectionRefCountForTest(): number {
  pruneSelectionRefs();
  return selectionRefs.size;
}

const SENSITIVE_TEXT =
  /(bearer\s+[a-z0-9._-]+|password|otp|secret|api[_-]?key|authorization|stack trace|sql|sqlite|drizzle|node_modules|\/home\/|https?:\/\/|\b[a-z0-9-]+\.(?:sa|com|net|app)\b|individual_labor_space|visitor_space|prometric_scheduling|exam_reservations|exam_sessions|reservation_credits|diagnostics?:|response keys|create keys|scanner http|available_dates|temporary preview|payment lookup|reservation detail)/i;

export function sanitizeBrowserError(message: unknown): string {
  const raw =
    typeof message === "string" && message.trim()
      ? message.replace(/\s+/g, " ").trim()
      : "Request failed. Try again.";
  if (/^invalid input\.?$/i.test(raw)) {
    return "Not resolved — abar try koro.";
  }
  // Keep short, plain operator messages. Anything carrying upstream
  // endpoints, hosts, diagnostics, credentials or implementation
  // detail becomes one generic message; wait/lock guidance that is
  // already plain remains useful and is preserved below.
  if (SENSITIVE_TEXT.test(raw) || raw.length > 420 || raw.startsWith("{")) {
    if (/rate.?limit|try again in|cannot proceed/i.test(raw)) {
      const wait = raw.match(/try again in\s+(\d+)\s+minutes?/i)?.[1];
      return wait
        ? `Qiwa is rate-limiting this account. Wait about ${wait} minute(s), then try again. Nothing was booked or paid.`
        : "Qiwa is rate-limiting this account. Wait a few minutes, then try again. Nothing was booked or paid.";
    }
    if (/pending.*checkout|checkout.*pending|locks this category/i.test(raw)) {
      return "A Qiwa checkout is still pending on this account and temporarily locks this category. Wait about 8-10 minutes, then search again. Nothing was booked or paid.";
    }
    if (/token is expired|session expired|log in again|reboot/i.test(raw)) {
      return "This Qiwa login expired. Reboot the candidate for a fresh code, then try again.";
    }
    if (/captcha|recaptcha/i.test(raw)) {
      return "Qiwa asked for its captcha check. Get the code from the real Qiwa site, then enter it here.";
    }
    if (/wrong email or password|did not accept this login|invalid.*password/i.test(raw)) {
      return "Qiwa did not accept this login. Check the email and password, or get the code from the real Qiwa site.";
    }
    return "The request could not be completed. Try again; if it keeps failing, search again before booking or paying.";
  }
  return raw
    .replace(/\bHTTP\s+\d{3}\b/gi, "Qiwa")
    .replace(/\breservation\s+\d+\b/gi, "the reservation")
    .replace(/\bcredential\s+#?\d+\b/gi, "the candidate");
}

export function browserSecurityHeaders(): Record<string, string> {
  return {
    "cache-control": "no-store, max-age=0",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
  };
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export class ActionRateLimiter {
  private buckets = new Map<string, RateBucket>();

  check(
    key: string,
    limit: number,
    windowMs: number,
    now = Date.now(),
  ): { allowed: boolean; retryAfterSeconds: number } {
    const bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (bucket.count >= limit) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((bucket.resetAt - now) / 1000),
        ),
      };
    }
    bucket.count++;
    if (this.buckets.size > 10000) {
      for (const [k, v] of this.buckets) {
        if (v.resetAt <= now) this.buckets.delete(k);
      }
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

export function actionRateLimit(action: string): {
  limit: number;
  windowMs: number;
} {
  if (["register", "login"].includes(action)) {
    return { limit: 30, windowMs: 15 * 60 * 1000 };
  }
  if (
    /ResolveSessions|CentreSearch|CenterFinder|FixSearch|adminCentreStore(Prepare|RunOnce|Start)|VerifiedCentersScan|RevealCentres|BookingSessions|RescheduleOwnSessions|extractPassportOcr/.test(
      action,
    )
  ) {
    return { limit: 60, windowMs: 60 * 1000 };
  }
  if (/^(list|get|occupationCity|loadedExam|takamolCentreSearchOptions)/.test(action)) {
    return { limit: 300, windowMs: 60 * 1000 };
  }
  return { limit: 600, windowMs: 60 * 1000 };
}

export function capBrowserArrays(value: unknown, cap = 500): unknown {
  if (Array.isArray(value)) {
    return value.slice(0, cap).map((item) => capBrowserArrays(item, cap));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        capBrowserArrays(v, cap),
      ]),
    );
  }
  return value;
}

export function sanitizeBrowserNotes(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeBrowserNotes);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        ["note", "message", "error", "detail"].includes(key) &&
        typeof item === "string"
          ? sanitizeBrowserError(item)
          : sanitizeBrowserNotes(item),
      ]),
    );
  }
  return value;
}
