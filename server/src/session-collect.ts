// All-session collect queue planning (2026-12-16).
// Pure helpers only: actions.ts wires DB + Qiwa. Collection is
// backend/admin only and never gates Exam Booking's date-select
// live resolver; collected rows power candidate-free centre
// search and only enrich booking/reschedule.
//
// Order is deliberate: prove a small set first (popular
// occupations, Dhaka, Qiwa available dates only), then expand
// to every occupation/city/date Qiwa says is available. A combo
// enters the queue only from an available-dates/session-date
// read — never from a guessed calendar.

import {
  ADMIN_CENTRE_STORE_POPULAR,
  BANGLADESH_CITIES,
} from "./centre-search";

export type CollectScope = "small" | "all";
export type CollectQueueStatus =
  | "pending"
  | "running"
  | "done"
  | "no_session"
  | "lock"
  | "rate_limit"
  | "failed"
  | "skipped_fresh";

export type CollectOccupation = {
  id: string;
  name: string;
  categoryId: number | null;
};

export type CollectCombo = {
  occupationId: string;
  occupationName: string;
  categoryId: number;
  city: string;
  date: string;
  phase: 1 | 2;
  priority: number;
};

export const COLLECT_SMALL_MAX_COMBOS = 24;
// Loaded centre/time may stay useful for a day, but seat counts
// move as bookings fill: a done combo is due again after 15
// minutes so collect live-refreshes seats well inside the
// 30-minute display freshness window. The old 24h fresh-skip
// was why a loaded count never decreased.
export const COLLECT_SEAT_REFRESH_MS = 15 * 60 * 1000;
export const COLLECT_FRESH_MS = COLLECT_SEAT_REFRESH_MS;
export const COLLECT_LOCK_RETRY_MS = 10 * 60 * 1000;
export const COLLECT_RATE_RETRY_MS = 30 * 60 * 1000;
export const COLLECT_NO_SESSION_RETRY_MS = 6 * 60 * 60 * 1000;
export const COLLECT_FAILED_RETRY_MS = 60 * 60 * 1000;
// Per-candidate pace after a claimed combo. 1s: each candidate
// is a separate Qiwa account, the resolver run itself is the
// long pole, and lock/rate waits still pause that worker for
// the full retry window — a 5s idle tail per combo only slowed
// 14-30 workers down.
export const COLLECT_PACE_MS = 1_000;

// Prepare runs as a background job in small batches: popular
// occupation categories first (their combos queue + collect +
// show saved within the first batch), then the long tail
// expands behind them. Each batch fetches available-dates for
// a few categories with bounded concurrency and a short
// per-call timeout — Prepare All used to walk every
// category x city sequentially on ONE candidate with the
// default 120s x3-retry API timeout, hanging >5 minutes with
// every button disabled.
export const COLLECT_PREPARE_BATCH_CATEGORIES = 4;
export const COLLECT_PREPARE_FETCH_CONCURRENCY = 4;
export const COLLECT_PREPARE_FETCH_TIMEOUT_MS = 10_000;
export const COLLECT_PREPARE_DEADLINE_MS = 10 * 60 * 1000;

// Popular search cities first (Dhaka hub carries most demand),
// then the rest. Claim order = popular occupation, popular
// city, nearest date.
export const COLLECT_CITY_PRIORITY = [
  "Dhaka", "Chattogram", "Cumilla", "Sylhet", "Rajshahi",
  "Khulna", "Barishal", "Feni", "Nilphamari",
];

export function collectOccupationsForScope(
  occupations: CollectOccupation[],
  scope: CollectScope,
): CollectOccupation[] {
  const usable = occupations.filter(
    (o) => o.id.trim() && o.name.trim() && o.categoryId !== null,
  );
  if (scope === "all") return usable;
  const popularById = new Map(
    ADMIN_CENTRE_STORE_POPULAR.map((o) => [o.id, o]),
  );
  // Known popular mapping wins over a stale cached categoryId:
  // queue category drives language-code resolution, and a wrong
  // cached category made Load and Unload Worker fail no-code.
  const picked = usable
    .filter((o) => popularById.has(o.id))
    .map((o) => ({ ...o, categoryId: popularById.get(o.id)!.categoryId }));
  // Fresh DB before an occupations sync: the static popular
  // mapping is still a real occupation list, not session data.
  return picked.length
    ? picked
    : ADMIN_CENTRE_STORE_POPULAR.map((o) => ({ ...o }));
}

export function collectCitiesForScope(scope: CollectScope): string[] {
  return scope === "small" ? ["Dhaka"] : [...BANGLADESH_CITIES];
}

export function collectAvailableKey(
  occupationId: string,
  city: string,
): string {
  return `${occupationId}|${city.trim().toLowerCase()}`;
}

// Build queue combos from available dates actually read from
// Qiwa. Small scope is capped; all scope keeps every available
// combo, ordered popular-first, nearest date, then city/name so
// expansion still proves useful rows before the long tail.
export function buildCollectPlan(args: {
  occupations: CollectOccupation[];
  cities: string[];
  availableDates: Record<string, string[]>;
  today: string;
  scope: CollectScope;
}): CollectCombo[] {
  const popularRank = new Map(
    ADMIN_CENTRE_STORE_POPULAR.map((o, i) => [o.id, i]),
  );
  const combos: CollectCombo[] = [];
  const seen = new Set<string>();
  for (const occ of collectOccupationsForScope(args.occupations, args.scope)) {
    if (occ.categoryId === null) continue;
    for (const city of args.cities) {
      const dates = [
        ...new Set(
          args.availableDates[collectAvailableKey(occ.id, city)] ?? [],
        ),
      ]
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d > args.today)
        .sort();
      for (const date of dates) {
        const key = `${occ.id}|${city.toLowerCase()}|${date}`;
        if (seen.has(key)) continue;
        seen.add(key);
        combos.push({
          occupationId: occ.id,
          occupationName: occ.name,
          categoryId: occ.categoryId,
          city,
          date,
          phase: args.scope === "small" ? 1 : 2,
          priority: 0,
        });
      }
    }
  }
  const cityRank = new Map(
    COLLECT_CITY_PRIORITY.map((c, i) => [c.toLowerCase(), i]),
  );
  combos.sort((a, b) => {
    const pa = popularRank.get(a.occupationId) ?? 999;
    const pb = popularRank.get(b.occupationId) ?? 999;
    const ca = cityRank.get(a.city.toLowerCase()) ?? 999;
    const cb = cityRank.get(b.city.toLowerCase()) ?? 999;
    return (
      pa - pb ||
      ca - cb ||
      a.date.localeCompare(b.date) ||
      a.occupationName.localeCompare(b.occupationName) ||
      a.city.localeCompare(b.city)
    );
  });
  const capped =
    args.scope === "small"
      ? combos.slice(0, COLLECT_SMALL_MAX_COMBOS)
      : combos;
  return capped.map((c, i) => ({ ...c, priority: i }));
}

export type CollectQueueRowLike = {
  status: string;
  phase: number;
  priority: number;
  nextRunAt: number | null;
  savedCount: number;
  expectedCount?: number;
  missingCount?: number;
  collectedAt: number | null;
  date: string;
};

export function collectQueueCounters(
  rows: CollectQueueRowLike[],
  now: number,
): {
  queueTotal: number;
  queuePending: number;
  queueDone: number;
  queueNoSession: number;
  queueLock: number;
  queueRateLimit: number;
  queueFailed: number;
  queueSkippedFresh: number;
  queueSaved: number;
  queueExpected: number;
  queueMissing: number;
  queueMissingCombos: number;
  queueDue: number;
} {
  const count = (s: CollectQueueStatus) =>
    rows.filter((r) => r.status === s).length;
  return {
    queueTotal: rows.length,
    queuePending: count("pending") + count("running"),
    queueDone: count("done"),
    queueNoSession: count("no_session"),
    queueLock: count("lock"),
    queueRateLimit: count("rate_limit"),
    queueFailed: count("failed"),
    queueSkippedFresh: count("skipped_fresh"),
    queueSaved: rows.reduce((n, r) => n + Math.max(0, r.savedCount || 0), 0),
    queueExpected: rows.reduce((n, r) => n + Math.max(0, r.expectedCount || 0), 0),
    queueMissing: rows.reduce((n, r) => n + Math.max(0, r.missingCount || 0), 0),
    queueMissingCombos: rows.filter((r) => (r.missingCount || 0) > 0).length,
    queueDue: rows.filter((r) => collectRowDue(r, now)).length,
  };
}

export function collectRowDue(row: CollectQueueRowLike, now: number): boolean {
  if (row.status === "running") return false;
  if (row.status === "done" || row.status === "skipped_fresh") {
    return (
      row.collectedAt !== null && now - row.collectedAt >= COLLECT_FRESH_MS
    );
  }
  return row.nextRunAt === null || row.nextRunAt <= now;
}

export function pickNextCollectRow<T extends CollectQueueRowLike>(
  rows: T[],
  now: number,
  today: string,
): T | null {
  return pickNextCollectRows(rows, now, today, 1)[0] ?? null;
}

/**
 * Due combos in claim order for parallel workers. Running rows
 * are never due, so a claimed combo cannot be handed out twice;
 * actions.ts additionally claims with a conditional DB update
 * under a mutex. excludeIds lets one worker skip combos it
 * cannot run (its candidate locked / has credit) while other
 * workers may still claim them.
 */
export function pickNextCollectRows<T extends CollectQueueRowLike & { id?: number }>(
  rows: T[],
  now: number,
  today: string,
  limit: number,
  excludeIds?: ReadonlySet<number>,
): T[] {
  return rows
    .filter(
      (r) =>
        r.date > today &&
        collectRowDue(r, now) &&
        !(r.id !== undefined && excludeIds?.has(r.id)),
    )
    .sort(
      (a, b) =>
        a.phase - b.phase ||
        a.priority - b.priority ||
        a.date.localeCompare(b.date),
    )
    .slice(0, Math.max(0, limit));
}

export function classifyCollectOutcome(args: {
  saved: number;
  expected?: number;
  note: string | null | undefined;
}): { status: CollectQueueStatus; retryMs: number; missing: number } {
  const note = (args.note ?? "").toLowerCase();
  const missing = Math.max(0, (args.expected ?? args.saved) - args.saved);
  if (args.saved > 0 && missing === 0)
    return { status: "done", retryMs: COLLECT_FRESH_MS, missing };
  if (
    /429|rate.?limit|too many|wait 10|try again in \d+ minute/.test(note)
  )
    return { status: "rate_limit", retryMs: COLLECT_RATE_RETRY_MS, missing };
  if (
    /pending.*(checkout|transaction)|checkout lock|lock ache|temporary.*hold|hold limit|seat reservation expired/.test(
      note,
    )
  )
    return { status: "lock", retryMs: COLLECT_LOCK_RETRY_MS, missing };
  if (
    /no session|no available|not resolved|centre save hoi nai|0 session|no centre/.test(
      note,
    )
  )
    return { status: "no_session", retryMs: COLLECT_NO_SESSION_RETRY_MS, missing };
  return { status: missing > 0 ? "pending" : "failed", retryMs: COLLECT_FAILED_RETRY_MS, missing };
}

export function collectWaitMinutes(status: CollectQueueStatus): number {
  if (status === "lock") return COLLECT_LOCK_RETRY_MS / 60000;
  if (status === "rate_limit") return COLLECT_RATE_RETRY_MS / 60000;
  return 0;
}

export type CollectPrepareGroup = {
  categoryId: number;
  occupations: CollectOccupation[];
  popular: boolean;
};

/**
 * Group occupations by category for incremental prepare.
 * Available-dates is a category read (items carry every city),
 * so one fetch per category covers all cities — the old
 * category x city walk repeated the same fetch up to 9x.
 * Popular categories first so the first small batch queues the
 * combos operators actually book; the rest expand in order.
 */
export function orderCollectPrepareGroups(
  occupations: CollectOccupation[],
): CollectPrepareGroup[] {
  const popularRank = new Map(
    ADMIN_CENTRE_STORE_POPULAR.map((o, i) => [o.id, i]),
  );
  const byCategory = new Map<number, CollectOccupation[]>();
  for (const occ of occupations) {
    if (occ.categoryId === null) continue;
    const list = byCategory.get(occ.categoryId) ?? [];
    list.push(occ);
    byCategory.set(occ.categoryId, list);
  }
  const groups = [...byCategory.entries()].map(([categoryId, occs]) => {
    const rank = Math.min(
      ...occs.map((o) => popularRank.get(o.id) ?? 999),
    );
    return {
      categoryId,
      occupations: [...occs].sort(
        (a, b) =>
          (popularRank.get(a.id) ?? 999) - (popularRank.get(b.id) ?? 999) ||
          a.name.localeCompare(b.name),
      ),
      popular: rank < 999,
      rank,
    };
  });
  groups.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.occupations[0]!.name.localeCompare(b.occupations[0]!.name) ||
      a.categoryId - b.categoryId,
  );
  return groups.map(({ categoryId, occupations: occs, popular }) => ({
    categoryId,
    occupations: occs,
    popular,
  }));
}
