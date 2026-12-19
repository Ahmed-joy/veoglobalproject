// Admin-loaded exam sessions (2026-12-17).
//
// Admin Panel loads sessions in the backend with selected Active,
// credit-less candidates. Only rows the live resolver actually read
// are saved (source=admin_centre_store in exam_sessions, with
// occupation/searchCity/date/centre/time/seats/language/collectedAt
// provenance). Agent Exam Booking may show those loaded rows for the
// exact occupation + search city + date + language, but a loaded
// row is never itself bookable: selecting it must run the agent
// candidate's live resolver and match exact centre + start time
// before Reserve Preview. The loaded key below is a VEO row key,
// never a Qiwa session id, and must never be sent to Qiwa.
//
// Static pacc_collect rows are a different source: candidate-free
// centre search only, never admin-loaded and never bookable here.

import {
  ADMIN_CENTRE_STORE_SOURCE,
  freshLearnedSeats,
  occupationAliases,
} from "./centre-search";

export const ADMIN_LOADED_SOURCE = ADMIN_CENTRE_STORE_SOURCE;
export const ADMIN_LOADED_KEY_PREFIX = "admin-loaded:";

export type LoadedSessionRowLike = {
  id?: number | null;
  session: string;
  testCenterName: string | null;
  testCenterId?: number | null;
  centreCity?: string | null;
  centreAddress?: string | null;
  occupationId: string | null;
  occupationName?: string | null;
  categoryId: number | null;
  city: string | null;
  searchCity?: string | null;
  date: string | null;
  time: string | null;
  language: string | null;
  availableSeats: number | null;
  seatsUpdatedAt?: Date | number | null;
  source: string | null;
  updatedAt: Date | number | null;
};

export type LoadedExamSession = {
  // VEO-only key (admin-loaded:<exam_sessions row id>). Never Qiwa.
  key: string;
  occupationId: string | null;
  occupationName: string | null;
  categoryId: number | null;
  searchCity: string;
  centreName: string;
  centreCity: string | null;
  centreAddress: string | null;
  date: string;
  time: string;
  availableSeats: number | null;
  language: string | null;
  source: typeof ADMIN_LOADED_SOURCE;
  collectedAt: string | null;
  ageHours: number | null;
  fresh: boolean;
};

const norm = (v: string | null | undefined) =>
  (v ?? "").trim().toLowerCase().replace(/\s+/g, " ");

export function loadedSessionStartMinutes(
  v: string | null | undefined,
): number | null {
  const m = (v ?? "").trim().match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!m) return null;
  let h = Number(m[1]);
  if (m[3]) {
    h = h % 12;
    if (m[3].toUpperCase() === "PM") h += 12;
  }
  if (h > 23 || Number(m[2]) > 59) return null;
  return h * 60 + Number(m[2]);
}

function collectedMs(row: LoadedSessionRowLike): number | null {
  const t =
    row.updatedAt instanceof Date ? row.updatedAt.getTime() : row.updatedAt;
  return typeof t === "number" && Number.isFinite(t) ? t : null;
}

function toLoaded(
  row: LoadedSessionRowLike,
  now: number,
): LoadedExamSession | null {
  if (row.source !== ADMIN_LOADED_SOURCE) return null;
  // A loaded row must come from a live read that proved a numeric
  // Qiwa session + centre + time. Placeholder/static rows prove
  // nothing bookable and stay out.
  if (!/^\d+$/.test(row.session)) return null;
  if (!row.testCenterName?.trim() || !row.time?.trim() || !row.date)
    return null;
  const searchCity = (row.searchCity ?? row.city ?? "").trim();
  if (!searchCity) return null;
  const t = collectedMs(row);
  const ageHours =
    t === null ? null : Math.max(0, Math.round((now - t) / 360000) / 10);
  return {
    key: `${ADMIN_LOADED_KEY_PREFIX}${row.id ?? row.session}`,
    occupationId: row.occupationId,
    occupationName: row.occupationName?.trim() || null,
    categoryId: row.categoryId,
    searchCity,
    centreName: row.testCenterName.trim(),
    // Centre city is display data only; never borrow search city.
    centreCity: row.centreCity?.trim() || null,
    centreAddress: row.centreAddress?.trim() || null,
    date: row.date,
    time: row.time.trim(),
    // Stale seat counts are hidden; centre/time may still show
    // until the exam date passes, labelled by collected age.
    availableSeats: freshLearnedSeats(
      row.availableSeats,
      row.seatsUpdatedAt ?? row.updatedAt,
      now,
    ),
    language: row.language?.trim() || null,
    source: ADMIN_LOADED_SOURCE,
    collectedAt: t === null ? null : new Date(t).toISOString(),
    ageHours,
    // fresh = seat count still inside the 30-minute window.
    // Centre/time may show longer, labelled seats stale/unknown.
    fresh:
      freshLearnedSeats(row.availableSeats, row.seatsUpdatedAt ?? row.updatedAt, now) !== null,
  };
}

function dedupeLoaded(rows: LoadedExamSession[]): LoadedExamSession[] {
  const seen = new Set<string>();
  const out: LoadedExamSession[] = [];
  for (const r of rows) {
    const start = loadedSessionStartMinutes(r.time);
    const key = [
      r.occupationId ?? "",
      norm(r.searchCity),
      r.date,
      norm(r.language),
      norm(r.centreName),
      start === null ? norm(r.time) : String(start),
    ].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (loadedSessionStartMinutes(a.time) ?? 9999) -
        (loadedSessionStartMinutes(b.time) ?? 9999) ||
      a.centreName.localeCompare(b.centreName),
  );
}

function seatMs(row: LoadedSessionRowLike): number {
  const t =
    row.seatsUpdatedAt instanceof Date
      ? row.seatsUpdatedAt.getTime()
      : row.seatsUpdatedAt;
  return typeof t === "number" && Number.isFinite(t) ? t : 0;
}

function freshestFirst(
  rows: LoadedSessionRowLike[],
): LoadedSessionRowLike[] {
  // Duplicate centre/time rows: the newest SEAT observation wins,
  // not the newest row touch — a partial learn/collect re-save
  // touching an old-count row must not resurrect its seats.
  return [...rows].sort(
    (a, b) =>
      seatMs(b) - seatMs(a) || (collectedMs(b) ?? 0) - (collectedMs(a) ?? 0),
  );
}

/**
 * Agent-facing loaded rows for one exact booking combo. Qiwa
 * sessions are category sessions: a row learned under another
 * occupation in the SAME category (e.g. Kitchen Worker 2062 and
 * Worker to clean kitchen appliances 2096, both category 29) is
 * the same dated session pool, so occupation alias OR exact
 * category matches. Exact search city (centre city never
 * filters), exact date, exact exam-engine language code (a row
 * learned without a language still shows; selecting it must
 * live-verify exact centre+time before Reserve/credit). Past
 * dates expire.
 */
export function buildLoadedExamSessions(
  rows: LoadedSessionRowLike[],
  q: {
    occupationId: string;
    categoryId?: number | null;
    city: string;
    date: string;
    languageCode: string;
  },
  now: number,
  today: string,
): LoadedExamSession[] {
  if (q.date < today) return [];
  const loaded: LoadedExamSession[] = [];
  for (const row of freshestFirst(rows)) {
    const occupationMatch =
      row.occupationId !== null &&
      occupationAliases(q.occupationId).includes(row.occupationId.trim());
    const categoryMatch =
      q.categoryId !== null && q.categoryId !== undefined &&
      row.categoryId !== null && Number(row.categoryId) === q.categoryId;
    if (!occupationMatch && !categoryMatch) continue;
    if (norm(row.searchCity ?? row.city) !== norm(q.city)) continue;
    if (row.date !== q.date) continue;
    if (row.language?.trim() && norm(row.language) !== norm(q.languageCode)) continue;
    const item = toLoaded(row, now);
    if (item) loaded.push(item);
  }
  return dedupeLoaded(loaded);
}

/** Admin-facing saved loaded-session list (future dates only). */
export function buildAdminLoadedSessionList(
  rows: LoadedSessionRowLike[],
  now: number,
  today: string,
  limit = 200,
): LoadedExamSession[] {
  const loaded: LoadedExamSession[] = [];
  for (const row of freshestFirst(rows)) {
    if (!row.date || row.date < today) continue;
    const item = toLoaded(row, now);
    if (item) loaded.push(item);
  }
  return dedupeLoaded(loaded).slice(0, Math.max(0, limit));
}

export type LoadedSessionGroup = {
  occupationId: string | null;
  occupationName: string | null;
  searchCity: string;
  date: string;
  count: number;
  fresh: number;
  stale: number;
};

export function groupLoadedSessions(
  sessions: LoadedExamSession[],
): LoadedSessionGroup[] {
  const byKey = new Map<string, LoadedSessionGroup>();
  for (const s of sessions) {
    const key = `${s.occupationId ?? ""}|${norm(s.searchCity)}|${s.date}`;
    const group =
      byKey.get(key) ??
      ({
        occupationId: s.occupationId,
        occupationName: s.occupationName,
        searchCity: s.searchCity,
        date: s.date,
        count: 0,
        fresh: 0,
        stale: 0,
      } satisfies LoadedSessionGroup);
    group.count++;
    if (s.fresh) group.fresh++;
    else group.stale++;
    byKey.set(key, group);
  }
  return [...byKey.values()].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.occupationName ?? "").localeCompare(b.occupationName ?? "") ||
      a.searchCity.localeCompare(b.searchCity),
  );
}

export function isAdminLoadedKey(value: string | null | undefined): boolean {
  return (value ?? "").startsWith(ADMIN_LOADED_KEY_PREFIX);
}
