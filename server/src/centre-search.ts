// Takamol Center centre search WITHOUT any Qiwa ID login
// (user 2026-12-13 23:33 +06: occupation + city + date search
// shows centre, no ID login).
//
// Qiwa's live centre reveal needs a labour token (probe +
// payment detail), so a no-login search can only show what VEO
// has already verified: the shared learned exam_sessions DB
// (booking/reschedule searches, scanner, import) plus Qiwa's
// public test_centers list (name/address only, no dated
// availability). Nothing here invents a centre, a session, or
// seats, and nothing claims a login happened.
//
// Pure helpers only — actions.ts wires DB + the public endpoint.

export type CentreSearchOccupation = {
  id: string;
  name: string;
  categoryId: number | null;
  // cache = occupations table (synced from Qiwa earlier),
  // learned = derived from verified exam_sessions rows,
  // static = built-in mapping below (user-shown occupation list
  // shape {id, text, category_id, occupation_key}, 2026-12-13).
  source: "cache" | "learned" | "static";
};

// Static fallback so the dropdown works on a fresh DB before any
// Qiwa login has synced the occupations cache. Common SVP
// occupations from the operator's own occupation mapping.
export const STATIC_CENTRE_SEARCH_OCCUPATIONS: CentreSearchOccupation[] = [
  { id: "2061", name: "Load and Unload Worker", categoryId: 159, source: "static" },
  { id: "2063", name: "Offices and Facilities Cleaning Worker", categoryId: 160, source: "static" },
  { id: "2021", name: "Car Driver", categoryId: 52, source: "static" },
  { id: "2121", name: "Water Tanks Cleaner", categoryId: 211, source: "static" },
  { id: "2146", name: "Vehicle Cleaner", categoryId: 209, source: "static" },
  { id: "2119", name: "Farm worker", categoryId: 173, source: "static" },
  { id: "2028", name: "Construction Worker", categoryId: 74, source: "static" },
  { id: "2040", name: "Electrician", categoryId: 28, source: "static" },
  { id: "2018", name: "Tailor", categoryId: 59, source: "static" },
  { id: "2007", name: "Scaffold Laborer", categoryId: 49, source: "static" },
  { id: "2023", name: "Taxi Driver", categoryId: 72, source: "static" },
  { id: "2017", name: "Butcher", categoryId: 62, source: "static" },
  { id: "2010", name: "Chef", categoryId: 53, source: "static" },
  { id: "2038", name: "Store Keeper", categoryId: 58, source: "static" },
  { id: "2081", name: "Warehouse Worker", categoryId: 165, source: "static" },
  { id: "2096", name: "Worker to clean kitchen appliances", categoryId: 29, source: "static" },
  { id: "2033", name: "Workshop Worker", categoryId: 155, source: "static" },
  { id: "2025", name: "Truck Driver", categoryId: 60, source: "static" },
  { id: "2151", name: "Private Car Driver - Musaned", categoryId: 52, source: "static" },
  { id: "2044", name: "Cosmetics and Toiletries Seller", categoryId: 58, source: "static" },
  { id: "2062", name: "Kitchen Worker", categoryId: 29, source: "static" },
  { id: "2076", name: "Concrete Mix Worker", categoryId: 63, source: "static" },
  { id: "2099", name: "Wheelbarrow worker", categoryId: 159, source: "static" },
];

// Bangladesh SVP cities (known from live booking flows).
export const BANGLADESH_CITIES = [
  "Barishal",
  "Chattogram",
  "Cumilla",
  "Dhaka",
  "Feni",
  "Khulna",
  "Nilphamari",
  "Rajshahi",
  "Sylhet",
];

// Qiwa search cities are hubs: a Cumilla search can assign a
// Brahmanbaria/Noakhali centre, Barishal a Madaripur centre
// (observed live 2026-12-15). Centre city is display data, never
// a filter against the search city. Rows learned before
// search_city existed only carry the centre city, so those known
// hub districts still match their hub search.
export const SEARCH_CITY_CENTRE_ALIASES: Record<string, string[]> = {
  cumilla: ["brahmanbaria", "noakhali"],
  barishal: ["madaripur"],
};
export function searchCityMatchesRow(
  row: { city: string | null; searchCity?: string | null },
  wantedCity: string,
): boolean {
  const wanted = wantedCity.trim().toLowerCase();
  if (!wanted) return true;
  const searchCity = (row.searchCity ?? "").trim().toLowerCase();
  if (searchCity) return searchCity === wanted;
  const rowCity = (row.city ?? "").trim().toLowerCase();
  if (!rowCity || rowCity === wanted) return true;
  return (SEARCH_CITY_CENTRE_ALIASES[wanted] ?? []).includes(rowCity);
}

// Seat counts are only ever a positive whole number read from a
// live response. Zero/negative/fractional/garbage is unknown
// (null), never displayed as "0 seats available" or invented.
export function normalizeAvailableSeats(v: unknown): number | null {
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    return (
      normalizeAvailableSeats(o.available_seats) ??
      normalizeAvailableSeats(o.available_seat_count) ??
      normalizeAvailableSeats(o.seats_available) ??
      normalizeAvailableSeats(o.remaining_seats) ??
      normalizeAvailableSeats(o.remaining_seat_count) ??
      normalizeAvailableSeats(o.seats_remaining) ??
      normalizeAvailableSeats(o.available_count) ??
      normalizeAvailableSeats(o.available) ??
      normalizeAvailableSeats(o.remaining) ??
      normalizeAvailableSeats(o.count) ??
      // Nested live shapes: reservation/payment detail carries the
      // count under exam_session, session detail under data.
      normalizeAvailableSeats(o.exam_session) ??
      normalizeAvailableSeats(o.session) ??
      normalizeAvailableSeats(o.data)
    );
  }
  const n =
    typeof v === "number"
      ? v
      : typeof v === "string" && v.trim() !== ""
        ? Number(v.trim())
        : NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.floor(n);
}

// Seat counts move as bookings fill, so a learned count older
// than 30 minutes is stale:
// centre/time may still show, but the seat claim must not be
// presented as current availability.
export const LEARNED_SEATS_FRESH_MS = 30 * 60 * 1000;
export function freshLearnedSeats(
  seats: number | null | undefined,
  updatedAt: Date | number | null | undefined,
  now: number,
): number | null {
  const normalized = normalizeAvailableSeats(seats);
  if (normalized === null) return null;
  const t = updatedAt instanceof Date ? updatedAt.getTime() : updatedAt;
  if (typeof t !== "number" || !Number.isFinite(t)) return null;
  const age = now - t;
  return age >= -5 * 60 * 1000 && age <= LEARNED_SEATS_FRESH_MS
    ? normalized
    : null;
}

// Resolver cache rows are centre-fresh for hours, but seat counts
// only inside the 30-minute window. A cached resolved row whose
// seats are missing/stale must re-run the live resolver (subject
// to the rerun guard) instead of serving "seats stale/unknown"
// for the whole cache window with no live check.
export function cachedSessionsNeedSeatRefresh(
  rows: { resolved?: boolean | number | null; availableSeats?: number | null; resolvedAt?: number | null }[],
  now: number,
): boolean {
  return rows.some(
    (r) =>
      Boolean(r.resolved) &&
      freshLearnedSeats(r.availableSeats, r.resolvedAt, now) === null,
  );
}

// Live seat check target: unresolved rows (centre hunt) plus
// resolved rows with no current seat count. A resolved centre
// learned from DB/cache/probe often carries no live count; the
// read-only session-detail read is how its current seats are
// checked without a booking/payment/credit step.
export function sessionNeedsLiveSeatCheck(
  row: { resolved: boolean; availableSeats: number | null },
  // Select/view/collect refresh: even a count inside the
  // 30-minute window is re-read live, so a seat drop shows
  // instead of the load-time count persisting.
  forceRefresh = false,
): boolean {
  return (
    !row.resolved ||
    forceRefresh ||
    normalizeAvailableSeats(row.availableSeats) === null
  );
}

// Apply one live session-detail read to a resolver row. Seats are
// taken only when the detail centre is unnamed or exactly the
// row's centre — a detail naming another centre proves nothing
// about this row's seats (selected-centre mismatch guard).
export function liveSeatCheckApplies(
  rowCentre: string | null | undefined,
  detailCentre: string | null | undefined,
): boolean {
  const row = (rowCentre ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const detail = (detailCentre ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return !row || !detail || row === detail;
}

// Merge occupation options: cache wins, then learned, then
// static fills gaps. Dedup by id, A-Z.
export function mergeOccupationOptions(
  cached: { id: string; name: string; categoryId: number | null }[],
  learned: { occupationId: string | null; categoryId: number | null }[],
): CentreSearchOccupation[] {
  const byId = new Map<string, CentreSearchOccupation>();
  for (const o of STATIC_CENTRE_SEARCH_OCCUPATIONS) byId.set(o.id, o);
  for (const l of learned) {
    if (!l.occupationId || byId.has(l.occupationId)) continue;
    byId.set(l.occupationId, {
      id: l.occupationId,
      name: `Occupation ${l.occupationId}`,
      categoryId: l.categoryId,
      source: "learned",
    });
  }
  for (const c of cached) {
    if (!c.id || !c.name.trim()) continue;
    byId.set(c.id, { ...c, name: c.name.trim(), source: "cache" });
  }
  return [...byId.values()].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
}

// Exam Booking occupation list: live/cache rows win, but known
// occupations must not disappear when Qiwa truncates one fetch or
// a partial 24h cache was saved. The static mapping is the same
// proven id/category fallback Takamol Center already uses (incl.
// Private Car Driver - Musaned 2151/category 52). If a cached/live
// name is non-Latin (locale variant), keep the known English label
// so the operator can actually find it in the dropdown.
export function mergeBookingOccupationOptions(
  rows: { id: string; name: string; categoryId: number | null }[],
): { id: string; name: string; categoryId: number | null }[] {
  const byId = new Map<string, { id: string; name: string; categoryId: number | null }>();
  for (const o of STATIC_CENTRE_SEARCH_OCCUPATIONS) {
    byId.set(o.id, { id: o.id, name: o.name, categoryId: o.categoryId });
  }
  for (const row of rows) {
    const id = row.id.trim();
    const name = row.name.trim();
    if (!id || !name) continue;
    const known = byId.get(id);
    byId.set(id, {
      id,
      name: known && !/[A-Za-z]/.test(name) ? known.name : name,
      categoryId: row.categoryId ?? known?.categoryId ?? null,
    });
  }
  return [...byId.values()].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
}

function occupationNameValue(v: unknown): string | null {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  return (
    occupationNameValue(o.en) ??
    occupationNameValue(o.name_en) ??
    occupationNameValue(o.english_name) ??
    occupationNameValue(o.name) ??
    occupationNameValue(o.title) ??
    occupationNameValue(o.display_name) ??
    occupationNameValue(o.ar) ??
    occupationNameValue(o.arabic_name)
  );
}

// Occupation name in every shape Qiwa/Pacco have used. A row must
// not be dropped from the list just because its name arrived as a
// localized object or under name_en instead of plain `name`.
export function occupationDisplayName(occ: Record<string, unknown>): string | null {
  return (
    occupationNameValue(occ.english_name) ??
    occupationNameValue(occ.name_en) ??
    occupationNameValue(occ.name) ??
    occupationNameValue(occ.title) ??
    occupationNameValue(occ.display_name) ??
    occupationNameValue(occ.arabic_name)
  );
}

function occupationRowKey(row: Record<string, unknown>): string | null {
  const id = row.id;
  if (typeof id === "number" && Number.isFinite(id)) return String(id);
  if (typeof id === "string" && id.trim()) return id.trim();
  return null;
}

// Merge occupation list pages/fetches by id (later rows win).
// Used when Qiwa caps per_page below pagination.count: the first
// fetch alone is incomplete and must be topped up from pages.
export function mergeOccupationListRows<T extends Record<string, unknown>>(
  existing: T[],
  incoming: T[],
): T[] {
  const byId = new Map<string, T>();
  const noId: T[] = [];
  for (const row of [...existing, ...incoming]) {
    const key = occupationRowKey(row);
    if (key) byId.set(key, row);
    else noId.push(row);
  }
  return [...byId.values(), ...noId];
}

export function occupationListComplete(
  rows: Record<string, unknown>[],
  count: number | null,
): boolean {
  if (count === null || count <= 0) return rows.length > 0;
  const ids = new Set<string>();
  for (const row of rows) {
    const key = occupationRowKey(row);
    if (key) ids.add(key);
  }
  return ids.size >= count;
}

// Pagination block in every key spelling seen across PACC:
// count/total, pages/total_pages/last_page, current/current_page/page.
export function occupationPaginationState(
  data: unknown,
  fallbackPage: number,
): { count: number | null; pages: number | null; current: number } {
  const root =
    data && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null;
  const nested =
    root?.data && typeof root.data === "object" && !Array.isArray(root.data)
      ? (root.data as Record<string, unknown>)
      : null;
  const paginationRaw = root?.pagination ?? nested?.pagination;
  const pagination =
    paginationRaw && typeof paginationRaw === "object" && !Array.isArray(paginationRaw)
      ? (paginationRaw as Record<string, unknown>)
      : null;
  const num = (v: unknown): number | null => {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "") {
      const n = Number(v);
      if (Number.isFinite(n)) return n;
    }
    return null;
  };
  return {
    count: num(pagination?.count) ?? num(pagination?.total),
    pages:
      num(pagination?.pages) ??
      num(pagination?.total_pages) ??
      num(pagination?.last_page),
    current:
      num(pagination?.current) ??
      num(pagination?.current_page) ??
      num(pagination?.page) ??
      fallbackPage,
  };
}

export function mergeCityOptions(dbCities: (string | null)[]): string[] {
  const seen = new Map<string, string>();
  for (const c of [...BANGLADESH_CITIES, ...dbCities]) {
    const name = (c ?? "").trim();
    if (!name) continue;
    if (!seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

export type VerifiedCentreRow = {
  sessionId: string;
  centerName: string;
  centerAddress: string | null;
  centerCity: string | null;
  date: string;
  time: string;
  availableSeats: number | null;
  language: string | null;
  source: string | null;
};

// Exact-date verified sessions first; nearby = other future
// dates (rows arrive future-only, nearest first), labelled by
// their own date in the UI — never presented as the searched
// date.
export function splitVerifiedByDate(
  rows: VerifiedCentreRow[],
  date: string,
  nearbyLimit = 12,
): { exact: VerifiedCentreRow[]; nearby: VerifiedCentreRow[] } {
  const exact = rows.filter((r) => r.date === date);
  const nearby = rows.filter((r) => r.date !== date).slice(0, nearbyLimit);
  return { exact, nearby };
}

export type PublicCentre = {
  name: string;
  address: string | null;
  city: string | null;
};

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}
function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}
function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

// Tolerant parse of Qiwa public GET /visitor_space/test_centers
// (no token, x-tenant-name header). Shapes seen across PACC:
// {test_centers:[...]}, {data:{test_centers:[...]}}, {data:[...]}.
// City filter is case-insensitive when a row carries a city.
export function parsePublicTestCenters(
  data: unknown,
  city: string,
): PublicCentre[] {
  const root = obj(data);
  const list = arr(
    root?.test_centers ??
      obj(root?.data)?.test_centers ??
      root?.data ??
      data,
  );
  const wanted = city.trim().toLowerCase();
  const out: PublicCentre[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const o = obj(item);
    if (!o) continue;
    const name =
      str(o.name) ?? str(o.test_center_name) ?? str(o.center_name);
    if (!name) continue;
    const rowCity = str(o.city) ?? str(o.test_center_city);
    if (wanted && rowCity && rowCity.toLowerCase() !== wanted) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name,
      address: str(o.address) ?? str(o.test_center_address),
      city: rowCity ?? (city.trim() || null),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// DB test_centers rows + public list, dedup by name (DB row
// wins — it may carry the fuller address).
export function mergePublicCentres(
  dbRows: PublicCentre[],
  publicRows: PublicCentre[],
): PublicCentre[] {
  const byName = new Map<string, PublicCentre>();
  for (const r of publicRows) byName.set(r.name.toLowerCase(), r);
  for (const r of dbRows) byName.set(r.name.toLowerCase(), r);
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- session-style results (t2hub Takamol Center) ----------
// User 2026-12-13 23:38 +06: like t2hub's Takamol Center
// option — occupation + date + city gives SESSIONS showing
// centre name + seats, no ID login for the searcher. Results
// are session cards: date, time, centre name, address, seats
// (only recently live-verified seats; older counts stale/unknown), session
// id — exact-date sessions first, then nearby future dates
// labelled with their own dates.
export type CentreSessionCard = VerifiedCentreRow & {
  exactDate: boolean;
  // "7 seats · live verified recently", or stale/unknown — seats are never
  // invented; unknown/zero seats show no seat claim at all.
  seatsLabel: string | null;
};

function sessionTimeMinutes(time: string): number {
  const m = time.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!m) return Number.MAX_SAFE_INTEGER;
  // 24-hour times ("13:00") keep their hour; only AM/PM times
  // wrap through % 12 ("1:00 PM" -> 13).
  let h = Number(m[1]);
  if (m[3]) {
    h = h % 12;
    if (m[3].toUpperCase() === "PM") h += 12;
  }
  return h * 60 + Number(m[2]);
}

export function toSessionCards(
  rows: VerifiedCentreRow[],
  date: string,
): CentreSessionCard[] {
  return rows
    .map((r) => {
      const seats = normalizeAvailableSeats(r.availableSeats);
      return {
        ...r,
        availableSeats: seats,
        exactDate: r.date === date,
        seatsLabel:
          seats !== null
            ? `${seats} seats · live verified recently`
            : "seats stale/unknown — live verify hobe",
      };
    })
    .sort((a, b) =>
      a.exactDate !== b.exactDate
        ? a.exactDate
          ? -1
          : 1
        : a.date !== b.date
          ? a.date < b.date
            ? -1
            : 1
          : sessionTimeMinutes(a.time) !== sessionTimeMinutes(b.time)
            ? sessionTimeMinutes(a.time) - sessionTimeMinutes(b.time)
            : a.centerName.localeCompare(b.centerName),
    );
}

// On an exact-date miss, centre search auto-populates only
// when the operator has configured a reveal candidate (saved
// candidate without credit, confirmed once in the
// Reschedule/Verified section). The searcher still logs in
// with no Qiwa ID; probes run on that candidate, released,
// caps unchanged, no credit/card.
export function shouldAutoScanCentreSearch(
  exactCount: number,
  revealConfigured: boolean,
): boolean {
  return exactCount === 0 && revealConfigured;
}

export function centreSearchNote(args: {
  exactCount: number;
  nearbyCount: number;
  publicCount: number;
  date: string;
  city: string;
  revealConfigured?: boolean;
  autoScanRan?: boolean;
  autoRevealUsed?: boolean;
}): string {
  let base: string;
  if (args.exactCount > 0) {
    base = `${args.exactCount} verified centre session(s) for ${args.date} in ${args.city} — verified earlier by a booking/reschedule search, no Qiwa login used. Seat counts older than 30 minutes are hidden as stale/unknown until live verify.`;
  } else if (args.nearbyCount > 0) {
    base = `No verified centre yet for ${args.date} in ${args.city}. Nearby verified dates are shown below with their own dates. Centres appear here after a booking/reschedule search verifies them; nothing is invented and no Qiwa login was used.`;
  } else if (args.publicCount > 0) {
    base = `No verified centre yet for this occupation in ${args.city} on ${args.date}. The centre list below is Qiwa's public centre list for ${args.city} — names/addresses only, session not verified for this date. Verified centres appear after a booking/reschedule search verifies them.`;
  } else {
    base = `No verified centre yet for this occupation in ${args.city} on ${args.date}, and Qiwa's public centre list did not answer. Centres appear here after a booking/reschedule search verifies them; nothing is invented.`;
  }
  if (args.autoScanRan && args.exactCount > 0) {
    base += args.autoRevealUsed
      ? " Auto reveal ran automatically on a saved candidate without credit (probes released, no credit or card)."
      : " Auto scan ran on the configured reveal candidate (probes released, no credit or card).";
  } else if (args.exactCount === 0 && args.autoScanRan) {
    base +=
      " Auto scan ran (probes released, no credit or card) and the sessions above are what it verified.";
  } else if (args.exactCount === 0 && args.revealConfigured === false) {
    base +=
      " Login a candidate without credit once in Exam Booking and centre search will auto-populate sessions with centre name and seats; verified/imported sessions still show without it.";
  }
  return base;
}

// ---------- auto reveal candidate (just works) ----------
// User 2026-12-13 23:46 +06: occupation + city selected should
// show sessions with centre name and seats — it did not, because
// auto-scan only ran with a manually configured reveal candidate
// and the verified DB was empty. Now an exact-date miss auto-picks
// ANY saved Active candidate of the operator with zero reservation
// credit (configured candidate preferred, balance checks bounded).
export type AutoRevealCandidate = {
  id: number;
  name: string;
  status: string;
  hasToken: boolean;
};

// 14-30 backend candidates are now normal; checking only the
// first 5 could miss the first zero-credit candidate and leave
// credit centre unknown even though a reveal candidate exists.
export const AUTO_REVEAL_MAX_BALANCE_CHECKS = 30;

export function orderAutoRevealCandidates(
  candidates: AutoRevealCandidate[],
  configuredId: number | null,
  maxChecks = AUTO_REVEAL_MAX_BALANCE_CHECKS,
): AutoRevealCandidate[] {
  const usable = candidates.filter(
    (c) => c.status === "Active" && c.hasToken,
  );
  const configured = usable.filter((c) => c.id === configuredId);
  const rest = usable
    .filter((c) => c.id !== configuredId)
    .sort((a, b) => b.id - a.id);
  return [...configured, ...rest].slice(0, Math.max(0, maxChecks));
}

export type AutoRevealPick =
  | { kind: "picked"; candidate: AutoRevealCandidate; checked: number }
  | {
      kind: "none_saved" | "all_credit" | "unconfirmed" | "blocked";
      checked: number;
    };

// Pure pick logic; actions.ts supplies live balance/block checks.
// credits: 0 = usable, >0 = holds credit, null = unconfirmed.
export async function pickAutoRevealCandidate(
  ordered: AutoRevealCandidate[],
  check: (
    c: AutoRevealCandidate,
  ) => Promise<{ credits: number | null; blocked: boolean }>,
): Promise<AutoRevealPick> {
  if (ordered.length === 0) return { kind: "none_saved", checked: 0 };
  let sawCredit = false;
  let sawUnconfirmed = false;
  let sawBlocked = false;
  let checked = 0;
  for (const candidate of ordered) {
    checked++;
    const r = await check(candidate);
    if (r.credits === 0 && !r.blocked)
      return { kind: "picked", candidate, checked };
    if (r.credits === 0 && r.blocked) sawBlocked = true;
    else if (r.credits !== null && r.credits > 0) sawCredit = true;
    else sawUnconfirmed = true;
  }
  return {
    kind: sawCredit
      ? "all_credit"
      : sawBlocked
        ? "blocked"
        : sawUnconfirmed
          ? "unconfirmed"
          : "unconfirmed",
    checked,
  };
}

// ---------- reveal candidate rotation (2026-12-14 01:52) ----------
//
// Qiwa's pending-checkout lock is server-side per account+category
// (~8-10 min, no payment-cancel endpoint) — VEO cannot remove it.
// What VEO CAN do: rotate. If the auto-picked zero-credit candidate
// is lock-tracked for this category, try the next saved zero-credit
// candidate (bounded by the same balance-check cap) instead of
// making the operator wait. The wait banner is only for when every
// usable zero-credit candidate is locked.
export type RevealLockInfo = {
  candidate: AutoRevealCandidate;
  waitMinutes: number;
};

export type AutoRevealRotationPick =
  | {
      kind: "picked";
      candidate: AutoRevealCandidate;
      checked: number;
      locked: RevealLockInfo[];
    }
  | {
      kind: "none_saved" | "all_credit" | "unconfirmed" | "blocked" | "all_locked";
      checked: number;
      locked: RevealLockInfo[];
    };

// check.lockedWaitMinutes > 0 = this candidate+category is inside
// the tracked pending-checkout lock; skip it (no balance call
// needed, no probe into the lock) and rotate to the next candidate.
export async function pickAutoRevealCandidateRotating(
  ordered: AutoRevealCandidate[],
  check: (
    c: AutoRevealCandidate,
  ) => Promise<{
    credits: number | null;
    blocked: boolean;
    lockedWaitMinutes?: number;
  }>,
): Promise<AutoRevealRotationPick> {
  if (ordered.length === 0)
    return { kind: "none_saved", checked: 0, locked: [] };
  const locked: RevealLockInfo[] = [];
  let sawCredit = false;
  let sawUnconfirmed = false;
  let sawBlocked = false;
  let checked = 0;
  for (const candidate of ordered) {
    checked++;
    const r = await check(candidate);
    if (r.lockedWaitMinutes && r.lockedWaitMinutes > 0) {
      locked.push({ candidate, waitMinutes: r.lockedWaitMinutes });
      continue;
    }
    if (r.credits === 0 && !r.blocked)
      return { kind: "picked", candidate, checked, locked };
    if (r.credits === 0 && r.blocked) sawBlocked = true;
    else if (r.credits !== null && r.credits > 0) sawCredit = true;
    else sawUnconfirmed = true;
  }
  if (locked.length > 0 && !sawBlocked)
    return { kind: "all_locked", checked, locked };
  return {
    kind: sawCredit
      ? "all_credit"
      : sawBlocked
        ? "blocked"
        : sawUnconfirmed
          ? "unconfirmed"
          : "unconfirmed",
    checked,
    locked,
  };
}

export function lockedCandidateNames(locked: RevealLockInfo[]): string {
  return locked.map((l) => l.candidate.name).filter(Boolean).join(", ");
}

export function lockedWaitMinutes(locked: RevealLockInfo[]): number {
  if (locked.length === 0) return 0;
  return Math.min(...locked.map((l) => l.waitMinutes));
}

// Merge-first: never create a reveal checkout for a date whose
// centre is already learned. The selected date is probed only
// while session rows on it are still unresolved after the merge;
// covered non-selected dates are skipped outright.
export function shouldProbeScanDate(args: {
  date: string;
  selectedDate?: string | null;
  coveredDates: Set<string>;
  selectedUnresolvedCount?: number;
}): boolean {
  if (!args.coveredDates.has(args.date)) return true;
  return (
    args.date === args.selectedDate &&
    (args.selectedUnresolvedCount ?? 0) > 0
  );
}

export function autoRevealNoneNote(
  kind:
    | "none_saved"
    | "all_credit"
    | "unconfirmed"
    | "blocked"
    | "all_locked",
  locked: RevealLockInfo[] = [],
): string {
  switch (kind) {
    case "none_saved":
      return "No saved candidate to reveal centres with yet — login a candidate without credit once in Exam Booking (Qiwa login, Active), then search here again and sessions with centre name and seats will show automatically. The public centre list below still shows.";
    case "all_credit":
      return "Every saved candidate holds reservation credit, and Qiwa refuses the centre reveal on credit accounts — login a candidate without credit once in Exam Booking, then search here again. The public centre list below still shows.";
    case "blocked":
      return "Saved candidate(s) without credit are probe-blocked — clean up the held reservation in Exam Booking first, then search here again. The public centre list below still shows.";
    case "unconfirmed":
      return "Saved candidate(s) could not be confirmed credit-free (token may be expired — reboot in Exam Booking), so no auto scan ran. The public centre list below still shows.";
    case "all_locked": {
      const names = lockedCandidateNames(locked);
      const wait = lockedWaitMinutes(locked) || 10;
      return `Every saved candidate without credit${names ? ` (${names})` : ""} is inside Qiwa's pending-checkout lock for this category — aro ~${wait} minute wait kore search dao, ba credit chara arekta candidate login koro, reveal rotate kore oitay cholbe. The public centre list below still shows.`;
    }
  }
}

// ---------- reschedule centre recheck (2026-12-14) ----------
//
// Live problem: Reschedule Booking Load Sessions resolved on the
// credit credential, Qiwa refused the payment-detail reveal
// (credit_centre_unknown / Not resolved), and nothing ever ran the
// auto reveal that centre search already had — paccoVerifiedCentersScan
// only used a manually configured reveal candidate, so with none
// configured and credit on the account the probe budget was 0 and
// verified stayed 0 forever. Worse, credit_centre_unknown cache rows
// served as fresh/stable, so even after a scan populated the verified
// DB, Load Sessions could keep showing centre-unknown rows without
// re-checking that DB. Helpers below are the pure, mock-testable core:
// auto-pick ordering excluding the credit credential, the honest
// no-candidate note, exact-match verified merge onto sessions, and
// the Load Sessions auto-reveal trigger predicate.

// Configured candidate preferred, credit credential excluded,
// Active + token only, balance checks bounded (same cap as centre
// search).
export function orderRescheduleRevealCandidates(
  candidates: AutoRevealCandidate[],
  configuredId: number | null,
  excludeId: number | null,
  maxChecks = AUTO_REVEAL_MAX_BALANCE_CHECKS,
): AutoRevealCandidate[] {
  return orderAutoRevealCandidates(
    candidates.filter((c) => c.id !== excludeId),
    configuredId === excludeId ? null : configuredId,
    maxChecks,
  );
}

// Honest blocker note for reschedule/verified scan (no public-list
// claim — that wording belongs to no-login centre search). The
// common live case is all_credit / none_saved: only the credit
// candidate is saved, so the operator must login a zero-credit
// candidate once in Exam Booking.
export function rescheduleAutoRevealNoneNote(
  kind:
    | "none_saved"
    | "all_credit"
    | "unconfirmed"
    | "blocked"
    | "all_locked",
  locked: RevealLockInfo[] = [],
): string {
  switch (kind) {
    case "none_saved":
      return "Centre reveal could not run automatically: no other saved candidate is available to reveal centres with, and Qiwa refuses the centre reveal on this credit account. Login a candidate without credit once in Exam Booking (Qiwa login, Active), then Load Sessions again — reveal will auto-pick that candidate (probes released, no credit or card). Centres already learned still show in the session rows.";
    case "all_credit":
      return "Centre reveal could not run automatically: every other saved candidate also holds reservation credit, and Qiwa refuses the centre reveal on credit accounts. Login a candidate without credit once in Exam Booking, then Load Sessions again — reveal will auto-pick that candidate (probes released, no credit or card). Centres already learned still show in the session rows.";
    case "blocked":
      return "Centre reveal could not run automatically: saved candidate(s) without credit are probe-blocked — clean up the held reservation in Exam Booking first, then Load Sessions again. Centres already learned still show in the session rows; no credit was used.";
    case "unconfirmed":
      return "Centre reveal could not run automatically: saved candidate(s) could not be confirmed credit-free (token may be expired — reboot in Exam Booking), so no reveal probe ran. Centres already learned still show in the session rows; no credit was used.";
    case "all_locked": {
      const names = lockedCandidateNames(locked);
      const wait = lockedWaitMinutes(locked) || 10;
      return `Centre reveal could not run automatically: every saved candidate without credit${names ? ` (${names})` : ""} is inside Qiwa's pending-checkout lock for this category. Aro ~${wait} minute wait kore Scan All Sessions dao, ba credit chara arekta candidate login koro — reveal rotate kore oitay cholbe. Centres already learned still show in the session rows; no credit was used.`;
    }
  }
}

export type VerifiedMergeRow = VerifiedCentreRow & {
  // Placeholder token learned alongside the numeric session id
  // during a reveal probe (exam_sessions.token). Load-balancer
  // session rows carry the placeholder, verified rows the numeric
  // id — the token is the exact bridge between them.
  token?: string | null;
  // Occupation/category/city the row was learned under, when the
  // caller has them. The merge enforces same occupation/category
  // + city whenever these are present, so a nearest-date row can
  // never be borrowed across city or category.
  categoryId?: number | string | null;
  occupationId?: string | number | null;
  city?: string | null;
  searchCity?: string | null;
  // Qiwa test_center id when the learned row carries one
  // (available_dates / temporary-hold rows do); applied onto the
  // session row so Reserve preview can compare centre ids too.
  centerId?: string | null;
};

export type VerifiedMergeSearch = {
  city?: string | null;
  categoryId?: number | null;
  occupationId?: string | null;
};

export type MergeableSession = {
  sessionId: string;
  resolved: boolean;
  source: string;
  centerId: string | null;
  centerName: string | null;
  centerAddress: string | null;
  centerCity: string | null;
  examTime: string | null;
  startAt: string | null;
  availableSeats: number | null;
  reservationId: string | null;
};

// Merge live-learned centres directly onto session rows. LIVE
// DATA ONLY (user 2026-12-14 01:38 +06): imported/old database
// rows and nearest-date mapping were removed — centre must come
// from a live Qiwa reveal exactly like Exam Booking (probe +
// payment detail on a zero-credit candidate, probes released).
// Only rows learned from live reveals in the current DB merge:
// 1. Exact numeric session id / learned placeholder token.
// 2. NOTHING else. Same occupation/category + city + date rows
//    were previously mapped onto remaining unresolved placeholder
//    rows in order (verified_database_date_city) — that borrowed
//    centre was not bound to the placeholder session, so Reserve
//    assigned a different centre than the one selected (live
//    2026-12-19). Borrowed-centre rows from an older cache are
//    stripped back to Not resolved unless an exact match proves
//    the centre for that exact session. Extra rows stay honest
//    unknown; no row used twice. Resolved = centre + time.
const MERGE_FALLBACK_SOURCES = new Set([
  "verified_database_date_city",
  "available_dates_date_city",
  "temporary_hold_assigned_date_city",
]);

export function normalizeCentreName(v: string | null | undefined): string {
  return (v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

// Selected-centre gate (2026-12-19 live bug: operator selected one
// centre, another centre came). A named selection must match the
// actual centre exactly (normalized); an unnamed actual centre is
// a mismatch, never a pass. No selection (credit-centre-unknown)
// cannot mismatch here — that flow is explicitly operator-confirmed.
export function centreSelectionMismatch(
  selected: string | null | undefined,
  actual: string | null | undefined,
): boolean {
  const sel = normalizeCentreName(selected);
  if (!sel || sel === "no name found") return false;
  const act = normalizeCentreName(actual);
  return !act || act === "no name found" || act !== sel;
}

function mergeDayNumber(date: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000;
}

function mergeRowMatchesSearch(
  v: VerifiedMergeRow,
  search: VerifiedMergeSearch | undefined,
): boolean {
  if (!search) return true;
  // Only the SEARCH city filters; centre city (e.g. Brahmanbaria
  // centre under a Cumilla search) is display data.
  if (!searchCityMatchesRow({ city: v.city ?? null, searchCity: v.searchCity ?? null }, search.city ?? "")) return false;
  const categoryKnown =
    v.categoryId !== null &&
    v.categoryId !== undefined &&
    search.categoryId !== null &&
    search.categoryId !== undefined;
  const rowOccupation =
    v.occupationId === null || v.occupationId === undefined
      ? ""
      : String(v.occupationId).trim();
  const occupationKnown = rowOccupation !== "" && Boolean(search.occupationId);
  if (categoryKnown || occupationKnown) {
    const categoryMatch =
      categoryKnown && Number(v.categoryId) === search.categoryId;
    const occupationMatch =
      occupationKnown &&
      occupationAliases(search.occupationId as string).includes(rowOccupation);
    if (!categoryMatch && !occupationMatch) return false;
  }
  return true;
}

export function mergeVerifiedCentresOntoSessions<T extends MergeableSession>(
  sessions: T[],
  verified: VerifiedMergeRow[],
  date: string,
  search?: VerifiedMergeSearch,
  // Row source label for non-DB learned rows (available_dates,
  // temporary_hold_assigned). Exact matches only — dateCitySource
  // is accepted for call-site compatibility and never used to
  // borrow a centre onto a different session.
  opts?: { exactSource?: string; dateCitySource?: string },
): {
  sessions: T[];
  mergedCount: number;
  exactDateVerifiedCount: number;
} {
  const usable = verified.filter((v) => {
    if (v.centerName.trim() === "") return false;
    if (mergeDayNumber(v.date) === null) return false;
    if (!mergeRowMatchesSearch(v, search)) return false;
    return true;
  });
  const byTimeCentre = (a: VerifiedMergeRow, b: VerifiedMergeRow) =>
    sessionTimeMinutes(a.time) !== sessionTimeMinutes(b.time)
      ? sessionTimeMinutes(a.time) - sessionTimeMinutes(b.time)
      : a.centerName !== b.centerName
        ? a.centerName.localeCompare(b.centerName)
        : a.sessionId.localeCompare(b.sessionId);
  const exactDate = usable
    .filter((v) => v.date === date)
    .sort(byTimeCentre);
  // Exact key -> centre, only when unambiguous. The same session
  // id/token learned with two different centres (token reuse,
  // stale mapping) must not guess: that key proves nothing.
  const byKey = new Map<string, VerifiedMergeRow>();
  const ambiguousKeys = new Set<string>();
  for (const v of exactDate) {
    for (const key of [v.sessionId, v.token]) {
      if (!key) continue;
      const prev = byKey.get(key);
      if (!prev) byKey.set(key, v);
      else if (normalizeCentreName(prev.centerName) !== normalizeCentreName(v.centerName)) {
        ambiguousKeys.add(key);
      }
    }
  }
  for (const key of ambiguousKeys) byKey.delete(key);
  let mergedCount = 0;
  const applyVerified = (s: T, v: VerifiedMergeRow, source: string): T => {
    const verifiedTime =
      v.time && v.time.trim() !== "" && v.time.trim() !== "—"
        ? v.time.trim()
        : null;
    const time = verifiedTime ?? s.examTime;
    const resolved = Boolean(v.centerName && (time || s.startAt));
    mergedCount++;
    return {
      ...s,
      centerId: v.centerId ?? s.centerId,
      centerName: v.centerName,
      centerAddress: v.centerAddress ?? s.centerAddress,
      centerCity: v.centerCity ?? s.centerCity,
      examTime: time,
      // A seat count read on this live session wins over a
      // stored verified row; stored seats only fill a live read
      // that carried none (and were freshness-filtered upstream).
      availableSeats: normalizeAvailableSeats(s.availableSeats) ?? normalizeAvailableSeats(v.availableSeats),
      resolved,
      source: resolved
        ? source
        : s.source === "credit_centre_unknown"
          ? s.source
          : source,
    };
  };

  // Exact session/token matches only. A row already resolved
  // from a real reveal keeps its centre. A previous borrowed-
  // centre (fallback-source) row is corrected by an exact match
  // or stripped back to Not resolved — its centre was never
  // bound to this session, so selecting it booked another centre.
  // Live-read sources keep their centre; DB/cache-derived rows
  // are corrected by an exact learned row. Exact example
  // 2026-12-19: cached row showed Bangladesh German TTC while
  // the exact session/draft had been assigned Arkan Al-Taameer —
  // keeping the cached centre made selection != booking.
  const LIVE_CENTRE_SOURCES = new Set([
    "probe_create", "probe_payment", "probe_reservation",
    "probe_reservation_list", "probe_ticket", "session_detail",
    "live_list", "temporary_hold_assigned",
  ]);
  const out = sessions.map((s) => {
    const v = byKey.get(s.sessionId);
    if (
      s.resolved && s.centerName &&
      LIVE_CENTRE_SOURCES.has(s.source) &&
      !MERGE_FALLBACK_SOURCES.has(s.source)
    ) {
      return s;
    }
    if (v) return applyVerified(s, v, opts?.exactSource ?? "verified_database");
    if (MERGE_FALLBACK_SOURCES.has(s.source)) {
      return {
        ...s,
        centerId: null,
        centerName: null,
        centerAddress: null,
        centerCity: null,
        resolved: false,
        source: "unresolved",
      };
    }
    return s;
  });
  return {
    sessions: out,
    mergedCount,
    exactDateVerifiedCount: exactDate.length,
  };
}

// Load Sessions auto-reveal trigger: only in credit context (a
// credit_centre_unknown row proves it, or a positive balance read),
// only while something is still unresolved. Normal Exam Booking
// resolution without credit never probes another candidate.
export function shouldAutoRevealOnLoadSessions(args: {
  sessions: {
    resolved: boolean;
    source: string;
    centerName?: string | null;
  }[];
  credits: number | null;
}): boolean {
  const unresolved = args.sessions.some(
    (s) => !s.resolved && !s.centerName,
  );
  if (!unresolved) return false;
  const creditUnknown = args.sessions.some(
    (s) => !s.resolved && s.source === "credit_centre_unknown",
  );
  return creditUnknown || (args.credits !== null && args.credits > 0);
}

// Occupation mapping: learned rows may carry the occupation_key
// (e.g. Load and Unload Worker 933301) instead of the occupation
// id (2061), or a category id as text. Match any of category /
// occupation id / occupation key; city case-insensitive, a row
// with no city passes (centre city is checked separately).
export const OCCUPATION_KEY_BY_ID: Record<string, string> = {
  "2061": "933301",
  "2099": "933101",
  "2063": "911203",
  "2021": "832201",
  "2121": "912902",
  "2146": "912201",
  "2119": "921101",
  "2028": "931201",
  "2018": "753301",
  "2007": "711901",
  "2023": "832203",
  "2017": "751101",
  "2010": "512001",
  "2038": "522101",
  "2081": "933402",
  "2096": "941201",
  "2033": "932903",
  "2025": "833201",
  "2151": "9141055",
  "2044": "522308",
  "2062": "941202",
  "2076": "931302",
};

export function occupationAliases(occupationId: string): string[] {
  const id = occupationId.trim();
  const key = OCCUPATION_KEY_BY_ID[id];
  const reverse = Object.entries(OCCUPATION_KEY_BY_ID).find(
    ([, k]) => k === id,
  )?.[0];
  return [...new Set([id, key, reverse].filter(Boolean) as string[])];
}

export function verifiedRowMatchesSearch(
  row: {
    categoryId: unknown;
    occupationId: unknown;
    city: string | null;
    searchCity?: string | null;
  },
  search: { categoryId: number; occupationId: string; city?: string },
): boolean {
  const rowCategory = Number(row.categoryId);
  const categoryMatch =
    Number.isFinite(rowCategory) && rowCategory === search.categoryId;
  const rowOccupation =
    row.occupationId === null || row.occupationId === undefined
      ? ""
      : String(row.occupationId).trim();
  const occupationMatch =
    rowOccupation !== "" &&
    occupationAliases(search.occupationId).includes(rowOccupation);
  if (!categoryMatch && !occupationMatch) return false;
  return searchCityMatchesRow(row, search.city ?? "");
}

// ---------- probe language code (exam-engine, never bare ISO) ----------
//
// Live 2026-12-13 23:57 +06 (Dhaka, Car Driver category 52,
// 28-12-2026): Find Exam Center sent no language, the resolver
// defaulted the probe to bare ISO "en", Qiwa answered HTTP 422
// "Exam engine code not found" and centre name never showed.
// Reservation create wants the category's in-person exam-engine
// code (e.g. Bengali LOABB), exactly what Pacco
// extractInPersonLanguages returns (Bengali first). Centre
// search / Fix Search therefore resolve that code server-side
// before probing and never send bare ISO "en"/"bn" when an
// exam-engine code exists.

export type ProbeExamLanguage = {
  code: string;
  languageCode: string;
  name: string;
};

export type ProbeLanguagePick = {
  code: string;
  languageCode: string | null;
  name: string | null;
  // True when the requested value was bare ISO / missing and an
  // exam-engine code was substituted for it.
  substituted: boolean;
  requested: string | null;
};

// Bare ISO language ("en", "bn", "en-us") — never a registered
// exam-engine code. Exam codes seen live are 4-5 letters
// (LOABB, OFFBB, CDBB).
export function isBareIsoLanguage(value: string | null | undefined): boolean {
  if (!value) return false;
  return /^[a-z]{2}(-[a-z]{2})?$/i.test(value.trim());
}

// Pick the language_code a probe/reserve may send. `langs` is
// the category's in-person exam-engine list, Bengali first
// (Pacco extractInPersonLanguages order).
// - Requested exam-engine code (non-ISO, e.g. from Exam
//   Booking's language list): kept as chosen.
// - Requested bare ISO: that language's exam code; if the
//   category has none for it, the Bengali code; then the first
//   other in-person code.
// - Nothing requested (Find Exam Center / centre search have
//   no language picker): Bengali code first, then first code.
// - No exam-engine codes at all: null — caller must stop
//   honestly instead of probing with bare ISO and burning
//   Qiwa's rate limit on a certain 422.
export function pickProbeLanguageCode(
  langs: ProbeExamLanguage[],
  requested: string | null | undefined,
): ProbeLanguagePick | null {
  const req = (requested ?? "").trim() || null;
  if (req && !isBareIsoLanguage(req)) {
    const known = langs.find(
      (l) => l.code.toLowerCase() === req.toLowerCase(),
    );
    return {
      code: known?.code ?? req,
      languageCode: known?.languageCode ?? null,
      name: known?.name ?? null,
      substituted: false,
      requested: req,
    };
  }
  const usable = langs.filter(
    (l) => l.code.trim() !== "" && !isBareIsoLanguage(l.code),
  );
  if (usable.length === 0) return null;
  const wantedIso = req?.toLowerCase().slice(0, 2) ?? null;
  const pick =
    (wantedIso
      ? usable.find((l) => l.languageCode.toLowerCase() === wantedIso)
      : undefined) ??
    usable.find((l) => l.languageCode.toLowerCase() === "bn") ??
    usable[0]!;
  return {
    code: pick.code,
    languageCode: pick.languageCode,
    name: pick.name,
    substituted: true,
    requested: req,
  };
}

export function probeLanguageNote(pick: ProbeLanguagePick): string {
  const label = pick.name
    ? `${pick.name} exam-engine code '${pick.code}'`
    : `exam-engine code '${pick.code}'`;
  return pick.substituted
    ? `Probe language code sent ${pick.code} (${label}${pick.requested ? `, substituted for bare ISO '${pick.requested}'` : ", Bengali-first default — no language was selected"}; Qiwa rejects bare ISO codes with 'Exam engine code not found').`
    : `Probe language code sent ${pick.code} (${label}).`;
}

export function probeLanguageNoneNote(
  requested: string | null | undefined,
): string {
  const req = (requested ?? "").trim();
  return `Probing stopped before it started: no in-person exam-engine code could be read for this occupation category${req ? ` (requested '${req}')` : ""}, and Qiwa rejects bare ISO language codes with HTTP 422 'Exam engine code not found', so no probe was sent and no rate limit was burned. Sessions already resolved are kept; the occupation detail, occupations list, and synced language table were all checked — search again later or pick another occupation.`;
}

// ---------- occupations list payload (exam-engine code source) ----------
//
// Zip truth (PaccCatalogService::fetchOccupationsAndSyncLanguages):
// category.exam_engine_codes ride on the occupations LIST payload
// (GET /individual_labor_space/occupations?per_page=100&page=N&
// locale=en), synced into occupation_languages. The occupation
// DETAIL endpoint does not reliably carry them — live 2026-12-14
// 00:05 +06 (Dhaka Car Driver category 52) probe-language
// resolution read detail + empty synced table, found no code, and
// probing stopped before it started, so centre name never showed.
// Centre search therefore fetches the list once (same source
// booking syncs from) and matches the occupation/category.

type Obj = Record<string, unknown>;

function asObj(v: unknown): Obj | null {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Obj)
    : null;
}

function asNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

// Occupation rows out of a list response, every shape seen:
// {occupations:[...]}, {data:{occupations:[...]}}, {data:[...]},
// bare array.
export function occupationListItems(data: unknown): Obj[] {
  if (Array.isArray(data))
    return data.map(asObj).filter((o): o is Obj => o !== null);
  const root = asObj(data);
  if (!root) return [];
  const nested = asObj(root.data);
  const list = root.occupations ?? nested?.occupations ?? root.data;
  if (!Array.isArray(list)) return [];
  return list.map(asObj).filter((o): o is Obj => o !== null);
}

export function occupationCategoryId(occ: Obj): number | null {
  return asNum(asObj(occ.category)?.id) ?? asNum(occ.category_id);
}

// The category object carrying exam_engine_codes: nested
// `category` normally; tolerate codes riding on the occupation
// row itself.
export function occupationCategory(occ: Obj): Obj | null {
  const cat = asObj(occ.category);
  if (cat) return cat;
  if (Array.isArray(occ.exam_engine_codes) || Array.isArray(occ.prometric_codes))
    return occ;
  return null;
}

function categoryHasCodes(occ: Obj): boolean {
  const cat = occupationCategory(occ);
  return Boolean(
    cat &&
      ((Array.isArray(cat.exam_engine_codes) &&
        cat.exam_engine_codes.length > 0) ||
        (Array.isArray(cat.prometric_codes) &&
          cat.prometric_codes.length > 0)),
  );
}

// Match the searched occupation in the list payload: exact
// occupation id first, then any occupation in the same category
// (codes are per-category). Prefer a row whose category actually
// carries codes.
export function findOccupationForLanguage(
  list: Obj[],
  occupationId: string,
  categoryId: number,
): Obj | null {
  const wantedId = occupationId.trim();
  const byId = list.filter(
    (o) =>
      String(asNum(o.id) ?? o.id ?? "").trim() === wantedId ||
      String(asNum(o.occupation_id) ?? o.occupation_id ?? "").trim() ===
        wantedId,
  );
  const byCategory = list.filter(
    (o) => occupationCategoryId(o) === categoryId,
  );
  return (
    byId.find(categoryHasCodes) ??
    byCategory.find(categoryHasCodes) ??
    byId[0] ??
    byCategory[0] ??
    null
  );
}

// ---------- reschedule centre proper check (2026-12-14 01:40) ----------
//
// Live trail Dhaka 28/29 Dec: auto reveal on the zero-credit
// candidate scanned once, hit the pending-checkout lock, then
// later Load Sessions/Scan All clicks never revealed again —
// Scan All's force flag bypassed the outer guards but NOT the
// scan's own per-date rerun guard, the 5-minute reveal guard was
// set even when the scan probed nothing, the guard (5 min) is
// shorter than the checkout lock (8-10 min) so retries burned
// Qiwa 429s, the selected date was dropped from the scan when
// Qiwa's available-dates list did not contain it, and every Load
// Sessions re-probed the CREDIT account first (payment 429)
// before the reveal ever ran. Pure helpers for the fixes + the
// one clear operator status line.

export type CentreBlocker =
  | "none"
  | "no_zero_credit_candidate"
  | "all_credit"
  | "probe_blocked"
  | "candidate_unconfirmed"
  | "checkout_lock"
  | "rate_limited"
  | "guard_wait"
  | "draft_holds_date"
  | "unknown";

export function scanDateOrder(
  availableDates: string[],
  selectedDate: string | null | undefined,
  coveredDates: Set<string>,
): string[] {
  const missing = availableDates.filter((d) => !coveredDates.has(d));
  // Selected date FIRST even when Qiwa's available-dates list
  // omits it (operator picked it from the date list; dropping it
  // meant the scan revealed other dates and centre never came
  // for the date on screen).
  const head = selectedDate ? [selectedDate] : [];
  return [...head, ...missing.filter((d) => d !== selectedDate)];
}

export function revealWaitMinutes(
  lockUntil: number | null | undefined,
  now: number,
): number {
  if (!lockUntil || lockUntil <= now) return 0;
  return Math.max(1, Math.ceil((lockUntil - now) / 60000));
}

// Cached credit_centre_unknown rows: re-running the resolver on
// the credit account only re-probes an account Qiwa refuses
// payment reveal on (live payment HTTP 429) and piles drafts.
// Skip straight to verified merge + zero-credit reveal when a
// kept draft already exists, or when the operator forced Scan
// All (reveal is the point of the click).
export function shouldSkipCreditResolver(args: {
  rows: { resolved: boolean; source: string }[];
  hasDraft: boolean;
  forceScanAll: boolean;
  // Current balance when the caller read it. A zero-credit booking
  // credential must NEVER be credit-skipped: Qiwa accepts its card
  // payment reveal, so the zip booking order (probe reserve all ->
  // payment reveal -> centre merge) runs on this credential itself,
  // even if cached rows still say credit_centre_unknown from when
  // credit existed. Unknown (null/undefined) keeps the old skip.
  knownCredits?: number | null;
}): boolean {
  if (args.knownCredits === 0) return false;
  const creditUnknown = args.rows.some(
    (r) => !r.resolved && r.source === "credit_centre_unknown",
  );
  // Empty cache must still run the resolver: skipping with no
  // rows served zero sessions and the auto reveal never triggered
  // (it keys off unresolved rows), so Scan All did nothing.
  // Aligned with Exam Booking (2026-12-14 02:16): centre reveal
  // is the Exam Booking resolver run on a zero-credit candidate;
  // the credit credential is excluded from reveal because Qiwa
  // refuses its payment lookup. Re-probing the credit account on
  // Scan All only burns 429s before the reveal. Skip it when a
  // kept draft already exists (preview path ready) or on forced
  // Scan All (reveal is the point of the click). Plain Load
  // Sessions with no draft still runs it once to create the
  // adoptable draft.
  return (
    args.rows.length > 0 &&
    creditUnknown &&
    (args.hasDraft || args.forceScanAll)
  );
}

// Reschedule centre reveal = Exam Booking centre code, aligned
// (2026-12-14 02:16, user: centre dekhanor code exam booking ei
// paba, reschedule er sathe milaite hobe). Exam Booking shows
// centre by running the resolver directly on the selected
// occupation/city/date/language. Reschedule must run that exact
// resolver with those exact parameters — the ONLY differences:
// the reveal credential is a saved zero-credit candidate (credit
// credential excluded, Qiwa refuses its payment reveal) and its
// probe drafts are released, not kept (not the operator's
// booking; preview + credit happen on the credit account after).
// No available-dates fetch, no multi-date loop, no covered-date
// or draft-holds-date skip between the click and the reveal.
export function alignedRevealFinderArgs(args: {
  revealCredentialId: number;
  categoryId: number;
  occupationId: string;
  city: string;
  date: string;
  countryId?: number | null;
  languageCode?: string | null;
}): {
  credentialId: number;
  categoryId: number;
  occupationId: string;
  city: string;
  date: string;
  countryId: number | null;
  languageCode: string | null;
  keepProbeDrafts: false;
} {
  return {
    credentialId: args.revealCredentialId,
    categoryId: args.categoryId,
    occupationId: args.occupationId,
    city: args.city,
    date: args.date,
    countryId: args.countryId ?? null,
    languageCode: args.languageCode ?? null,
    keepProbeDrafts: false,
  };
}

// Live 2026-12-14 13:37 +06 (Dhaka 29 Dec, credit account):
// available_dates sent city-only test_center (no centre name),
// the whole-list temporary hold assigned a session with no
// centre, then probe create answered HTTP 422 "Your seat
// reservation has expired. Please select a session again." —
// the placeholder ids the resolver was probing were stale
// (the temporary hold consumed/expired them). The fix is one
// fresh-session refetch + retry of the whole resolver, never a
// loop: a second expired answer is reported honestly.
export function isSeatReservationExpired(
  status: number,
  message: string | null | undefined,
): boolean {
  return (
    status === 422 &&
    /seat reservation has expired|select a session again/i.test(
      message ?? "",
    )
  );
}

// Pending payment-checkout lock, as Qiwa words it (HTTP 422
// "already a transaction with pending status") and as VEO's own
// diagnostics word it ("payment checkout ... pending ... locks
// this category for about 8-10 minutes"). One detector for the
// retry gate, the post-probe gate and the banner classifier, so
// they can never disagree about whether the lock is present.
export function isPendingCheckoutLockNote(
  note: string | null | undefined,
): boolean {
  const n = note ?? "";
  return (
    /already a transaction with pending status|pending transaction/i.test(n) ||
    (/pending/i.test(n) && /checkout/i.test(n) && /lock/i.test(n))
  );
}

export function shouldRetryExpiredSeat(args: {
  note?: string | null;
  attempt: number;
}): boolean {
  if (args.attempt > 0) return false;
  const note = args.note ?? "";
  // Never re-probe into a pending checkout lock (live 2026-12-14
  // 13:46 +06: expired placeholders + HTTP 422 pending transaction
  // — an immediate whole-resolver retry only burns Qiwa's rate
  // limit against a category locked for ~8-10 minutes). Same for
  // auth/rate-limit stops: the lock note already tells the
  // operator to wait, so the retry must not contradict it.
  if (isPendingCheckoutLockNote(note)) return false;
  if (/HTTP (401|403|429)\b/.test(note)) return false;
  return (
    /HTTP 422\b/.test(note) &&
    /seat reservation has expired|select a session again/i.test(note)
  );
}

export function classifyCentreBlocker(args: {
  pickKind?: string | null;
  note?: string | null;
  lockWaitMinutes?: number;
}): CentreBlocker {
  if (args.lockWaitMinutes && args.lockWaitMinutes > 0)
    return "checkout_lock";
  switch (args.pickKind) {
    case "none_saved":
      return "no_zero_credit_candidate";
    case "all_credit":
      return "all_credit";
    case "blocked":
      return "probe_blocked";
    case "unconfirmed":
      return "candidate_unconfirmed";
  }
  const note = (args.note ?? "").toLowerCase();
  // Pending-transaction 422 is the checkout lock even when the
  // note never says the word "checkout" (raw Qiwa wording).
  if (isPendingCheckoutLockNote(args.note)) return "checkout_lock";
  if (note.includes("http 429") || note.includes("try again later"))
    return "rate_limited";
  if (note.includes("checkout") && note.includes("lock"))
    return "checkout_lock";
  if (note.includes("probe budget") || note.includes("probe limit"))
    return "checkout_lock";
  if (note.includes("probing is blocked") || note.includes("probing skipped") || note.includes("already holds unpaid") || note.includes("probe reservation") && note.includes("cleanup")) return "probe_blocked";
  if (note.includes("less than 5 minutes")) return "guard_wait";
  if (note.includes("kept draft")) return "draft_holds_date";
  return "unknown";
}

export function centreStatusLine(args: {
  resolvedCount: number;
  totalCount: number;
  blocker: CentreBlocker;
  waitMinutes?: number;
  revealCandidateName?: string | null;
  lockedCandidateNames?: string | null;
  namedCentreCount?: number;
  ownCheckoutLock?: boolean;
}): { state: string; message: string; nextStep: string; waitMinutes: number } {
  // Centre status is state-only for the UI: unresolved sessions show
  // just the retry button, no explanatory status text.
  const wait = Math.max(0, args.waitMinutes ?? 0);
  const line = (state: string, waitMinutes: number) => ({
    state,
    message: "",
    nextStep: "",
    waitMinutes,
  });
  if (args.totalCount > 0 && args.resolvedCount >= args.totalCount) {
    return line("centre_shown", 0);
  }
  if (args.resolvedCount > 0) {
    if (
      args.blocker === "checkout_lock" ||
      args.blocker === "rate_limited" ||
      args.blocker === "guard_wait"
    ) {
      return line(
        args.blocker,
        wait || (args.blocker === "guard_wait" ? 5 : 10),
      );
    }
    if (args.blocker === "probe_blocked") return line(args.blocker, 0);
    return line("centre_partial", wait);
  }
  if ((args.namedCentreCount ?? 0) > 0) {
    return line("centre_partial", wait);
  }
  switch (args.blocker) {
    case "checkout_lock":
      return line(args.blocker, wait || 10);
    case "rate_limited":
      return line(args.blocker, wait || 2);
    case "guard_wait":
      return line(args.blocker, wait || 5);
    case "no_zero_credit_candidate":
    case "all_credit":
    case "probe_blocked":
    case "candidate_unconfirmed":
    case "draft_holds_date":
      return line(args.blocker, 0);
    default:
      return line("unknown", wait);
  }
}

// ---- Temporary-seat preview response parsing ----
// Live 2026-12-14 02:28 +06 (Dhaka 28 Dec, credit account):
// temporary preview HTTP 200, assigned session parsed, but the
// assigned session DETAIL carried no centre/time/seats/coords
// and was a different session than the placeholder row, so the
// row stayed 0 resolved. The temporary_seats RESPONSE itself
// was never parsed for centre/coordinate fields — only the
// detail GET was. Parse the response shape directly (known
// wrappers only, no arbitrary walk that could mistake a
// candidate/profile object for a session), and when no centre
// fields exist anywhere, name the sanitized response keys so
// the next live screenshot shows the real shape.
export type TemporaryPreviewCentre = {
  id: string | null;
  name: string;
  address: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
};

export type TemporaryPreviewParse = {
  assignedId: string | null;
  centre: TemporaryPreviewCentre | null;
  coords: { lat: number; lng: number } | null;
  // The exam_session object found in the response (for
  // time/seats/date parsing by the caller), or null.
  session: Record<string, unknown> | null;
  // Sanitized key paths, names only, never values.
  keys: string[];
};

function tpObj(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}
function tpStr(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}
function tpNum(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}
function tpId(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return tpStr(v);
}

const TP_SAFE_KEY = /^[A-Za-z0-9_]{1,48}$/;

// Key paths up to depth 3, names only. Values never included,
// so no token/code/personal data can leak into diagnostics.
export function sanitizedResponseKeys(data: unknown, cap = 40): string[] {
  const out: string[] = [];
  const walk = (v: unknown, prefix: string, depth: number): void => {
    const o = tpObj(v);
    if (!o || depth > 3 || out.length >= cap) return;
    for (const k of Object.keys(o)) {
      if (out.length >= cap) return;
      if (!TP_SAFE_KEY.test(k)) continue;
      const path = prefix ? `${prefix}.${k}` : k;
      out.push(path);
      walk(o[k], path, depth + 1);
    }
  };
  walk(data, "", 1);
  return out;
}

// Name/city values arrive as a plain string or a localized /
// nested object ({name}, {title}, {en}, {city:{name}}, ...).
// Live available_dates 2026-12-14: item keys were only
// [start_date_in_tc_time_zone, test_center, test_center.city] —
// test_center carried city and NO name field, so 0 named. Parse
// every name-bearing shape Qiwa/Pacco use so a name, when sent
// in any of them, is never dropped; a city-only test_center
// stays honestly unnamed (counted in diagnostics).
function tpNameValue(v: unknown): string | null {
  const direct = tpStr(v);
  if (direct) return direct;
  const o = tpObj(v);
  if (!o) return null;
  return (
    tpStr(o.name) ??
    tpStr(o.title) ??
    tpStr(o.label) ??
    tpStr(o.display_name) ??
    tpStr(o.en) ??
    tpStr(o.name_en) ??
    tpNameValue(o.data) ??
    tpNameValue(o.attributes)
  );
}

function tpCentreObject(
  holder: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!holder) return null;
  const raw =
    holder.test_center ??
    holder.test_centre ??
    holder.centre ??
    holder.center ??
    holder.site;
  const obj = tpObj(raw);
  if (!obj) return null;
  // Nested wrappers: {test_center:{test_center:{name}}},
  // {test_center:{data:{name}}}, {test_center:{attributes:{...}}}
  return (
    tpObj(obj.test_center) ??
    tpObj(obj.test_centre) ??
    tpObj(obj.centre) ??
    tpObj(obj.center) ??
    tpObj(obj.data) ??
    tpObj(obj.attributes) ??
    obj
  );
}

export function tpCentreCityFrom(
  holder: Record<string, unknown> | null,
): string | null {
  if (!holder) return null;
  const tc = tpCentreObject(holder);
  return (
    (tc
      ? (tpNameValue(tc.city) ??
        tpNameValue(tc.test_center_city) ??
        tpStr(tc.city_name))
      : null) ??
    tpNameValue(holder.test_center_city) ??
    tpNameValue(holder.site_city) ??
    tpStr(holder.city_name)
  );
}

function tpCentreFrom(
  holder: Record<string, unknown> | null,
): TemporaryPreviewCentre | null {
  if (!holder) return null;
  const rawCentre =
    holder.test_center ??
    holder.test_centre ??
    holder.centre ??
    holder.center ??
    holder.site;
  const tc = tpCentreObject(holder);
  const name =
    tpStr(rawCentre) ??
    (tc
      ? (tpNameValue(tc.name) ??
        tpStr(tc.test_center_name) ??
        tpStr(tc.test_centre_name) ??
        tpStr(tc.centre_name) ??
        tpStr(tc.center_name) ??
        tpStr(tc.site_name) ??
        tpStr(tc.title) ??
        tpStr(tc.label) ??
        tpStr(tc.display_name))
      : null) ??
    tpStr(holder.test_center_name) ??
    tpStr(holder.test_centre_name) ??
    tpStr(holder.centre_name) ??
    tpStr(holder.center_name) ??
    tpStr(holder.site_name);
  if (!name) return null;
  const addressRaw = tc?.address;
  const addressObj = tpObj(addressRaw);
  return {
    id:
      (tc ? (tpId(tc.test_center_id) ?? tpId(tc.id)) : null) ??
      tpId(holder.test_center_id) ??
      tpId(holder.site_id),
    name,
    address:
      tpStr(addressRaw) ??
      (addressObj
        ? (tpStr(addressObj.formatted_address) ??
          tpStr(addressObj.formattedAddress) ??
          tpStr(addressObj.address_line) ??
          tpStr(addressObj.locality) ??
          tpNameValue(addressObj.name))
        : null) ??
      tpStr(holder.test_center_address) ??
      tpStr(holder.site_address),
    city: tpCentreCityFrom(holder),
    latitude: tc
      ? (tpNum(tc.latitude) ?? tpNum(tc.lat))
      : (tpNum(holder.latitude) ?? tpNum(holder.lat)),
    longitude: tc
      ? (tpNum(tc.longitude) ?? tpNum(tc.lng) ?? tpNum(tc.long))
      : (tpNum(holder.longitude) ?? tpNum(holder.lng) ?? tpNum(holder.long)),
  };
}

function tpCoordsFrom(
  holders: (Record<string, unknown> | null)[],
  centre: TemporaryPreviewCentre | null,
): { lat: number; lng: number } | null {
  for (const h of holders) {
    if (!h) continue;
    const link =
      tpStr(h.location_link) ?? tpStr(h.maps_link) ?? tpStr(h.map_link);
    const m = link?.match(/q=([\d.\-]+),([\d.\-]+)/);
    if (m) return { lat: Number(m[1]), lng: Number(m[2]) };
    const lat = tpNum(h.latitude) ?? tpNum(h.lat);
    const lng = tpNum(h.longitude) ?? tpNum(h.lng) ?? tpNum(h.long);
    if (lat !== null && lng !== null) return { lat, lng };
    const tc =
      tpObj(h.test_center) ?? tpObj(h.test_centre) ?? tpObj(h.centre);
    const tLat = tc ? (tpNum(tc.latitude) ?? tpNum(tc.lat)) : null;
    const tLng = tc
      ? (tpNum(tc.longitude) ?? tpNum(tc.lng) ?? tpNum(tc.long))
      : null;
    if (tLat !== null && tLng !== null) return { lat: tLat, lng: tLng };
  }
  if (centre && centre.latitude !== null && centre.longitude !== null) {
    return { lat: centre.latitude, lng: centre.longitude };
  }
  return null;
}

export function parseTemporarySeatPreview(
  data: unknown,
): TemporaryPreviewParse {
  const root = tpObj(data) ?? {};
  const dataObj = tpObj(root.data);
  const wrappers: (Record<string, unknown> | null)[] = [
    root,
    dataObj,
    tpObj(root.temporary_seat),
    dataObj ? tpObj(dataObj.temporary_seat) : null,
    tpObj(root.reservation),
    dataObj ? tpObj(dataObj.reservation) : null,
  ];
  let session: Record<string, unknown> | null = null;
  for (const w of wrappers) {
    const s = w ? tpObj(w.exam_session) : null;
    if (s) {
      session = s;
      break;
    }
  }
  let assignedId: string | null = null;
  for (const w of wrappers) {
    assignedId =
      assignedId ??
      (w ? tpId(w.exam_session_id) : null) ??
      (w ? tpId(tpObj(w.exam_session)?.id) : null);
  }
  assignedId = assignedId ?? (session ? tpId(session.id) : null);
  const holders = [session, ...wrappers];
  let centre: TemporaryPreviewCentre | null = null;
  for (const h of holders) {
    centre = tpCentreFrom(h);
    if (centre) break;
  }
  return {
    assignedId,
    centre,
    coords: tpCoordsFrom(holders, centre),
    session,
    keys: sanitizedResponseKeys(data),
  };
}

// ---- New reschedule centre paths (2026-12-14, staging) ----
//
// Research ranking for a centre on the CREDIT credential itself
// (Qiwa refuses the payment-detail reveal while credit exists,
// HTTP 400; no other candidate may be assumed):
// 1. available_dates centre read — read-only GET on the same
//    credential, items are session-shaped and carry test_center
//    (the live site filters its dates by test_center.city).
//    Previously used only by the centres-for-date action, never
//    merged onto resolver rows. No reservation/payment/credit.
// 2. Whole-list temporary_seats hold — the live Qiwa summary
//    hold for load-balancer countries sends the WHOLE placeholder
//    id list as one array {exam_session_id:[...ids], country_id,
//    category_id} (no methodology) and the response carries the
//    ASSIGNED real session id. VEO's preview sent a single id +
//    methodology; live that assigned a different session whose
//    detail carried no centre. One bounded hold, no credit, no
//    payment, hold expires on its own (no release endpoint).
// 3. Existing probe + payment reveal (blocked under credit) and
//    zero-credit reveal candidate stay as later fallbacks,
//    unchanged.
//
// Pure helpers only — actions.ts wires the calls, learning, and
// diagnostics. Nothing here invents a centre/time/seats.

export type LearnedCentreRow = {
  // Real Qiwa session id / placeholder token when the source
  // carried one; otherwise an internal merge key only
  // (learnable=false — never written to the DB as a session).
  sessionId: string;
  token: string | null;
  learnable: boolean;
  centerId: string | null;
  centerName: string;
  centerAddress: string | null;
  centerCity: string | null;
  date: string;
  time: string | null;
  availableSeats: number | null;
  // Search context the row was learned under.
  city: string;
  categoryId: number | null;
  occupationId: string | null;
  latitude: number | null;
  longitude: number | null;
  source: string;
};

const INVALID_CENTRE_NAMES = new Set([
  "no name found",
  "unknown",
  "pending auto-reserve",
  "n/a",
  "test center unknown",
  "",
]);

export function isValidLearnedCentreName(
  name: string | null | undefined,
): boolean {
  if (!name) return false;
  return !INVALID_CENTRE_NAMES.has(name.trim().toLowerCase());
}

// Session date off a session-shaped item: test-centre zone first
// (the live site's available_dates read), then browser zone,
// then the plain date fields, then start_at's date part.
export function learnedSessionDate(
  s: Record<string, unknown>,
): string | null {
  const raw =
    tpStr(s.start_date_in_tc_time_zone) ??
    tpStr(s.start_at_in_tc_time_zone) ??
    tpStr(s.start_date_in_browser_time_zone) ??
    tpStr(s.start_at_in_browser_time_zone) ??
    tpStr(s.start_date) ??
    tpStr(s.exam_date) ??
    tpStr(s.test_date) ??
    tpStr(s.date) ??
    tpStr(s.start_at) ??
    tpStr(s.startDateTime);
  if (!raw) return null;
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1]! : null;
}

// Session start time "HH:MM" off a session-shaped item: explicit
// time fields first (test-centre zone preferred), then the time
// part of the start datetimes. No timezone conversion — the
// *_in_tc_time_zone fields already carry centre-local time, and
// a bare start_at time part is shown as Qiwa gave it.
export function learnedSessionTime(
  s: Record<string, unknown>,
): string | null {
  const explicit =
    tpStr(s.start_time_in_tc_time_zone) ??
    tpStr(s.start_time_in_browser_time_zone) ??
    tpStr(s.start_time) ??
    tpStr(s.test_time) ??
    tpStr(s.exam_time) ??
    tpStr(s.time);
  const fromValue = (v: string | null): string | null => {
    if (!v) return null;
    const bare = v.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
    if (bare) {
      let h = Number(bare[1]);
      if (bare[3]) {
        h = h % 12;
        if (bare[3].toUpperCase() === "PM") h += 12;
      }
      return `${String(h).padStart(2, "0")}:${bare[2]}`;
    }
    const dt = v.match(/[T ](\d{2}):(\d{2})/);
    return dt ? `${dt[1]}:${dt[2]}` : null;
  };
  return (
    fromValue(explicit) ??
    fromValue(tpStr(s.start_at_in_tc_time_zone)) ??
    fromValue(tpStr(s.start_at_in_browser_time_zone)) ??
    fromValue(tpStr(s.start_date_in_tc_time_zone)) ??
    fromValue(tpStr(s.start_date_in_browser_time_zone)) ??
    fromValue(tpStr(s.start_at)) ??
    fromValue(tpStr(s.startDateTime))
  );
}

export function learnedSessionSeats(
  s: Record<string, unknown>,
): number | null {
  return (
    normalizeAvailableSeats(s.available_seats) ??
    normalizeAvailableSeats(s.available_seat_count) ??
    normalizeAvailableSeats(s.seats_available) ??
    normalizeAvailableSeats(s.seats) ??
    normalizeAvailableSeats(s.remaining_seats) ??
    normalizeAvailableSeats(s.remaining_seat_count) ??
    normalizeAvailableSeats(s.seats_remaining) ??
    normalizeAvailableSeats(s.available_count) ??
    normalizeAvailableSeats(s.exam_session) ??
    normalizeAvailableSeats(s.session) ??
    normalizeAvailableSeats(s.data)
  );
}

// Live available_dates params (BookingAppointment
// fetchAvailableDatesForCity): category_id, country_id when
// known, start_at_date_from, available_seats greater_than::0,
// status scheduled. From-date is today, or the searched date
// when that is earlier, so a past-date search is not filtered
// out by the from-date itself.
export function buildAvailableDatesParams(args: {
  categoryId: number;
  countryId?: number | null;
  date: string;
  today: string;
}): Record<string, string | number> {
  const params: Record<string, string | number> = {
    category_id: args.categoryId,
    start_at_date_from: args.date < args.today ? args.date : args.today,
    available_seats: "greater_than::0",
    status: "scheduled",
  };
  if (args.countryId !== null && args.countryId !== undefined) {
    params.country_id = args.countryId;
  }
  return params;
}

function availableDatesItemCity(
  item: Record<string, unknown>,
): string | null {
  return tpCentreCityFrom(item) ?? tpNameValue(item.city);
}

// ---- available_dates date/city parsing (2026-12-14) ----
// Params are the live-site shape (category_id,
// country_id, start_at_date_from, available_seats greater_than::0,
// status scheduled, locale=en; NO city param — the live site
// filters items by test_center.city client-side). The fragile
// parts were parsing/filtering: test_center.city may be a string
// or a nested/localized object, and the date may be ISO,
// a datetime, or DD-MM-YYYY / DD/MM/YYYY. A date list is only
// PROVEN when items were seen, at least one item matched the
// city, and at least one date parsed — empty/uncertain answers
// is not proven evidence for a city/date combination.
export function normalizeAvailableDateValue(v: unknown): string | null {
  const raw = tpStr(v);
  if (!raw) return null;
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/);
  const dmy = raw.match(/^(\d{2})[-\/](\d{2})[-\/](\d{4})(?:[T ].*)?$/);
  const ymd = iso ? [iso[1], iso[2], iso[3]] : dmy ? [dmy[3], dmy[2], dmy[1]] : null;
  if (!ymd) return null;
  const [y, m, d] = ymd.map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${ymd[0]}-${ymd[1]}-${ymd[2]}`;
}
export function normalizeCityName(v: string | null | undefined): string {
  return (v ?? "").trim().toLowerCase().replace(/\s+/g, " ").replace(/\s+city$/, "");
}
export type AvailableDatesDiag = {
  itemsSeen: number; cityMatched: number; cityOther: number;
  cityMissing: number; dateParsed: number; dateUnparsed: number;
  dates: string[]; sampleDates: string[]; proven: boolean;
};
export function parseAvailableDatesItems(
  items: unknown,
  filter: { city: string; today: string },
): AvailableDatesDiag {
  const list = Array.isArray(items) ? items : arr(tpObj(items)?.available_dates);
  const wanted = normalizeCityName(filter.city);
  const dates = new Set<string>();
  let cityMatched = 0, cityOther = 0, cityMissing = 0, dateParsed = 0, dateUnparsed = 0, itemsSeen = 0;
  for (const raw of list) {
    const item = tpObj(raw);
    if (!item) continue;
    itemsSeen++;
    const itemCity = availableDatesItemCity(item);
    if (!itemCity) cityMissing++;
    else if (normalizeCityName(itemCity) === wanted) cityMatched++;
    else { cityOther++; continue; }
    // City-missing items are counted but their dates are NOT
    // trusted for this city (may belong elsewhere) — only
    // city-matched items contribute proven dates.
    if (!itemCity) continue;
    const d =
      normalizeAvailableDateValue(item.start_date_in_tc_time_zone) ??
      normalizeAvailableDateValue(item.start_at_in_tc_time_zone) ??
      normalizeAvailableDateValue(item.start_date_in_browser_time_zone) ??
      normalizeAvailableDateValue(item.start_at_in_browser_time_zone) ??
      normalizeAvailableDateValue(item.start_date) ??
      normalizeAvailableDateValue(item.exam_date) ??
      normalizeAvailableDateValue(item.test_date) ??
      normalizeAvailableDateValue(item.date) ??
      normalizeAvailableDateValue(item.start_at) ??
      normalizeAvailableDateValue(item.startDateTime);
    if (!d) { dateUnparsed++; continue; }
    dateParsed++;
    if (d >= filter.today) dates.add(d);
  }
  const sorted = [...dates].sort();
  return {
    itemsSeen, cityMatched, cityOther, cityMissing, dateParsed, dateUnparsed,
    dates: sorted, sampleDates: sorted.slice(0, 6),
    // Proven only with city-matched evidence. City-missing items
    // alone are uncertain: their dates may belong to another city.
    proven: itemsSeen > 0 && cityMatched > 0 && sorted.length > 0,
  };
}
// Booking date list, zip way (Pacco getAvailableDates): dates
// come from the live exam_sessions list for category + city
// (bare shape, no exam_date), unioned with the live site's
// available_dates dates. Either source alone can answer empty
// for a city that does have sessions (available_dates items may
// carry no city match; the sessions list may be placeholder-only
// with dates) — the union is what the operator picks from, then
// date select runs the live resolver for centre/time/seats.
// No collected/stored data is needed for the date list.
export function mergeBookingDates(args: {
  availableDates: string[];
  sessionDates: (string | null | undefined)[];
  today: string;
}): string[] {
  const out = new Set<string>();
  for (const raw of [...args.availableDates, ...args.sessionDates]) {
    const d = normalizeAvailableDateValue(raw);
    if (d && d >= args.today) out.add(d);
  }
  return [...out].sort();
}
export type AvailableDatesCentreParse = {
  rows: LearnedCentreRow[];
  itemsSeen: number;
  // Items matching the searched date and not naming another city.
  forDateCity: number;
  // Named-centre rows returned (after the learn cap).
  named: number;
  namedTotal: number;
  // Named rows whose item carried no city (kept, matching the
  // centres-for-date action; counted so diagnostics stay honest).
  cityUnconfirmed: number;
  // For-date/city items carrying a test_center value at all, and
  // those whose test_center named no centre (live shape:
  // test_center:{city} only) — diagnostics distinguish
  // "Qiwa sent no name" from "parser dropped a name".
  testCenterPresent: number;
  cityOnly: number;
  // Sanitized key paths of a representative item, only when no
  // named centre was found — names only, never values.
  keys: string[];
};

// Parse available_dates items into learnable centre rows for one
// date+city. City filter: an item naming a different city is
// dropped; an item with no city passes (live site filters by
// test_center.city, so a named centre normally carries it) and
// is counted city-unconfirmed. Dedup by real session id/token;
// the cap bounds DB learning writes per resolver run.
export function parseAvailableDatesCentres(
  items: unknown,
  filter: {
    date: string;
    city: string;
    categoryId?: number | null;
    occupationId?: string | null;
    cap?: number;
  },
): AvailableDatesCentreParse {
  const list = Array.isArray(items)
    ? items
    : arr(tpObj(items)?.available_dates);
  const cap = filter.cap ?? 60;
  const wantedCity = filter.city.trim().toLowerCase();
  const rows: LearnedCentreRow[] = [];
  const seen = new Set<string>();
  let forDateCity = 0;
  let namedTotal = 0;
  let cityUnconfirmed = 0;
  let testCenterPresent = 0;
  let cityOnly = 0;
  let representative: Record<string, unknown> | null = null;
  let firstItem: Record<string, unknown> | null = null;
  list.forEach((raw, index) => {
    const item = tpObj(raw);
    if (!item) return;
    firstItem = firstItem ?? item;
    if (learnedSessionDate(item) !== filter.date) return;
    const itemCity = availableDatesItemCity(item);
    if (itemCity && itemCity.trim().toLowerCase() !== wantedCity) return;
    forDateCity++;
    representative = representative ?? item;
    const hasTestCenter =
      item.test_center !== undefined && item.test_center !== null
        ? true
        : item.test_centre !== undefined && item.test_centre !== null
          ? true
          : item.centre !== undefined && item.centre !== null
            ? true
            : item.center !== undefined && item.center !== null
              ? true
              : item.site !== undefined && item.site !== null;
    if (hasTestCenter) testCenterPresent++;
    const centre = tpCentreFrom(item);
    if (!centre || !isValidLearnedCentreName(centre.name)) {
      if (hasTestCenter) cityOnly++;
      return;
    }
    namedTotal++;
    if (rows.length >= cap) return;
    const tokenRaw = tpStr(item.token);
    const token =
      tokenRaw && !/^\d+$/.test(tokenRaw) ? tokenRaw : null;
    const realId = tpId(item.id) ?? tpId(item.exam_session_id) ?? token;
    const sessionId = realId ?? `available_dates:${filter.date}:${index}`;
    if (seen.has(sessionId)) return;
    seen.add(sessionId);
    if (!itemCity && !centre.city) cityUnconfirmed++;
    rows.push({
      sessionId,
      token,
      learnable: realId !== null,
      centerId: centre.id,
      centerName: centre.name,
      centerAddress: centre.address,
      centerCity: centre.city ?? itemCity,
      date: filter.date,
      time: learnedSessionTime(item),
      availableSeats: learnedSessionSeats(item),
      city: filter.city,
      categoryId: filter.categoryId ?? null,
      occupationId: filter.occupationId ?? null,
      latitude: centre.latitude,
      longitude: centre.longitude,
      source: "available_dates",
    });
  });
  return {
    rows,
    itemsSeen: list.length,
    forDateCity,
    named: rows.length,
    namedTotal,
    cityUnconfirmed,
    testCenterPresent,
    cityOnly,
    keys:
      rows.length === 0
        ? sanitizedResponseKeys(representative ?? firstItem ?? {})
        : [],
  };
}

// Whole-list temporary hold payload, live Qiwa summary shape:
// {exam_session_id:[...all placeholder ids], country_id,
// category_id} — deliberately NO methodology (that was the
// single-id preview shape). Null when there is nothing to hold.
export function buildTemporaryHoldPayload(args: {
  placeholderIds: string[];
  categoryId: number;
  countryId?: number | null;
}): {
  exam_session_id: string[];
  country_id: number;
  category_id: number;
} | null {
  const ids = [...new Set(args.placeholderIds.map((id) => id.trim()))].filter(
    (id) => id !== "",
  );
  if (ids.length === 0) return null;
  return {
    exam_session_id: ids,
    country_id: args.countryId ?? 78,
    category_id: args.categoryId,
  };
}

// Auth expiry / rate limit: stop the new paths (and probing)
// instead of burning more calls into the same wall.
export function isAuthOrLimitStop(
  status: number,
  message: string,
): boolean {
  return (
    status === 401 ||
    status === 403 ||
    status === 429 ||
    /rate.?limit|too many|maximum number|exceeded the (allowed|maximum)|try again in|token is expired|unauthorized/i.test(
      message,
    )
  );
}

// The whole-list hold runs at most once per resolver run, only
// while placeholder rows are still unresolved, and never after
// an auth/limit stop. It spends no credit and creates no
// payment; the hold expires on its own.
//
// Order regression fix (live 2026-12-14 13:46 +06, Dhaka 31 Dec,
// 2 sessions 0 resolved): the whole-list hold ran BEFORE the
// probe in Exam Booking, consumed/expired the placeholder ids,
// and the probe then answered HTTP 422 pending-transaction. The
// zip booking order is sessions -> probe reserve ALL -> payment
// reveal -> centre merge, so the hold is now post-probe only,
// and disabled entirely in Exam Booking (keepProbeDrafts): kept
// draft reservations must never be expired by a summary hold.
// Non-booking resolver runs (Find Exam Center, probes released)
// keep it as a post-probe fallback, never into a pending lock
// or a probe block.
export function shouldRunTemporaryHold(args: {
  unresolvedPlaceholderCount: number;
  alreadyRan: boolean;
  stopped: boolean;
  phase?: "pre_probe" | "post_probe";
  keepProbeDrafts?: boolean;
  pendingLock?: boolean;
  probeBlocked?: boolean;
}): boolean {
  if (args.phase === "pre_probe") return false;
  if (args.keepProbeDrafts === true) return false;
  if (args.pendingLock === true || args.probeBlocked === true) return false;
  return (
    args.unresolvedPlaceholderCount > 0 && !args.alreadyRan && !args.stopped
  );
}

// Post-probe centre paths (available_dates read-only learn, then
// the whole-list hold fallback above) run only AFTER the zip
// probe/payment/merge order, only while rows are still
// unresolved, and never into a pending checkout lock or an
// auth/rate-limit stop — extra calls there only burn the limit
// and delay the honest lock-wait diagnostic.
export function shouldRunPostProbeCentrePaths(args: {
  loadBalancer: boolean;
  unresolvedCount: number;
  pendingLock: boolean;
  authOrLimitStop: boolean;
}): boolean {
  return (
    args.loadBalancer &&
    args.unresolvedCount > 0 &&
    !args.pendingLock &&
    !args.authOrLimitStop
  );
}

// Per-probe temporary-seat preview: a fallback AFTER the payment
// reveal (zip order), for centre-unknown probes — chiefly the
// credit-blocked case where no card payment could be created.
// When the payment reveal already created the pending checkout,
// no extra hold is placed against that lock.
export function shouldRunTemporaryPreview(args: {
  centreKnown: boolean;
  hasReservation: boolean;
  paymentCreated: boolean;
  creditBlocked: boolean;
}): boolean {
  if (args.centreKnown || !args.hasReservation) return false;
  if (args.paymentCreated && !args.creditBlocked) return false;
  return true;
}

export type TemporaryHoldAssigned = {
  assignedId: string | null;
  centre: TemporaryPreviewCentre | null;
  coords: { lat: number; lng: number } | null;
  time: string | null;
  seats: number | null;
  date: string | null;
  keys: string[];
};

// Assigned-session centre from the hold response itself plus the
// assigned session detail read. Response centre wins (live, the
// detail carried none); detail fills time/seats/date/coords.
export function temporaryHoldAssignedCentre(
  parsed: TemporaryPreviewParse,
  detail: {
    centre: TemporaryPreviewCentre | null;
    coords: { lat: number; lng: number } | null;
    time: string | null;
    seats: number | null;
    date: string | null;
  } | null,
  fallbackDate: string,
): TemporaryHoldAssigned {
  const responseCentre =
    parsed.centre && isValidLearnedCentreName(parsed.centre.name)
      ? parsed.centre
      : null;
  const detailCentre =
    detail?.centre && isValidLearnedCentreName(detail.centre.name)
      ? detail.centre
      : null;
  const session = parsed.session;
  return {
    assignedId: parsed.assignedId,
    centre: responseCentre ?? detailCentre,
    coords: parsed.coords ?? detail?.coords ?? null,
    time:
      (session ? learnedSessionTime(session) : null) ??
      detail?.time ??
      null,
    seats:
      (session ? learnedSessionSeats(session) : null) ??
      detail?.seats ??
      null,
    date:
      (session ? learnedSessionDate(session) : null) ??
      detail?.date ??
      fallbackDate,
    keys: parsed.keys,
  };
}

// Learnable row for the assigned session. centreOverride is the
// test_centers-directory match for coordinates with no centre
// name. Null when Qiwa assigned nothing or named no centre —
// the caller then reports sanitized keys, never a guess.
export function learnedRowFromTemporaryHold(args: {
  assigned: TemporaryHoldAssigned;
  city: string;
  categoryId: number;
  occupationId: string;
  centreOverride?: TemporaryPreviewCentre | null;
}): LearnedCentreRow | null {
  const { assigned } = args;
  const centre = assigned.centre ?? args.centreOverride ?? null;
  if (!assigned.assignedId || !centre) return null;
  if (!isValidLearnedCentreName(centre.name)) return null;
  return {
    sessionId: assigned.assignedId,
    token: null,
    learnable: true,
    centerId: centre.id,
    centerName: centre.name,
    centerAddress: centre.address,
    centerCity: centre.city,
    date: assigned.date ?? "",
    time: assigned.time,
    availableSeats: assigned.seats,
    city: args.city,
    categoryId: args.categoryId,
    occupationId: args.occupationId,
    latitude: centre.latitude ?? assigned.coords?.lat ?? null,
    longitude: centre.longitude ?? assigned.coords?.lng ?? null,
    source: "temporary_hold_assigned",
  };
}

// Merge learned rows from one new path onto session rows with
// exact session/token matches only, labelled `source`.
// A centre learned for a different session is never borrowed
// onto this row (selected one centre, another came, 2026-12-19).
export function mergeLearnedCentresOntoSessions<T extends MergeableSession>(
  sessions: T[],
  learned: LearnedCentreRow[],
  date: string,
  search: VerifiedMergeSearch,
  source: string,
): {
  sessions: T[];
  mergedCount: number;
  exactDateVerifiedCount: number;
} {
  const verified: VerifiedMergeRow[] = learned.map((r) => ({
    sessionId: r.sessionId,
    token: r.token,
    centerId: r.centerId,
    centerName: r.centerName,
    centerAddress: r.centerAddress,
    centerCity: r.centerCity,
    date: r.date,
    time: r.time ?? "—",
    availableSeats: r.availableSeats,
    language: null,
    source: r.source,
    categoryId: r.categoryId,
    occupationId: r.occupationId,
    city: r.city,
  }));
  return mergeVerifiedCentresOntoSessions(sessions, verified, date, search, {
    exactSource: source,
    dateCitySource: `${source}_date_city`,
  });
}

// Credit-safe centre reveal plan (2026-12-14, user: credit
// thakleo block kore na emon logic). Zip research: every
// payment_method in the Pacco zip is "card" — there is no
// reservation_credit/credit payment variant; credit is spent
// only via POST reservation_credits/use, after which the
// reservation detail names the centre. Qiwa refuses card
// payment creation while credit exists (HTTP 400, live
// 2026-12-13/14), so when the balance is KNOWN > 0 the card
// POST is skipped entirely — no 400, no checkout lock, no
// credit spent on Load Sessions. Centre then comes from
// non-consuming reads only (existing payment detail,
// reservation detail/list, ticket list, available_dates,
// temporary hold, learned DB). Credit is applied only at
// the operator's explicit preview Confirm; preview Cancel
// releases the draft with no credit used, and a centre
// mismatch stops before credit (cancel + re-credit path is
// the existing cancel-slip flow, never auto-spend).
export type CreditCentreRevealPlan = {
  skipCardPaymentCreate: boolean;
  creditBlocked: boolean;
  note: string;
};
export function creditCentreRevealPlan(
  knownCredits: number | null | undefined,
): CreditCentreRevealPlan {
  if (knownCredits !== null && knownCredits !== undefined && knownCredits > 0) {
    return {
      skipCardPaymentCreate: true,
      creditBlocked: true,
      note: "card payment create skipped (reservation credit present — Qiwa refuses it with HTTP 400); centre read from existing payment/reservation/ticket only, no credit spent; credit applies only at preview Confirm",
    };
  }
  return {
    skipCardPaymentCreate: false,
    creditBlocked: false,
    note: knownCredits === 0
      ? "no reservation credit — card payment reveal like Exam Booking"
      : "credit balance unconfirmed — card payment reveal attempted like Exam Booking; a credit-block answer falls back to non-consuming reads",
  };
}

// ---------- reschedule own system (2026-12-14 13:43) ----------
// User: login-milano sob bad, tomar moto system. Simple own
// logic, no reveal candidate / credit-charai dependency:
// sessions are date+city+language cards; centre OPTIONS come
// from live public test_centers for the city plus any centre
// named by available_dates for the date. Operator picks a
// session (and optionally a preferred centre), Reserve opens
// preview, booking complete applies credit (credit tokhoni
// katbe) and Qiwa then verifies the real centre. Qiwa assigns
// load-balancer centre randomly, so a preferred centre is a
// preference, never a promise; mismatch after credit is
// handled honestly by cancel-slip -> credit back -> rebook.
export type RescheduleOwnSession = {
  id: string; date: string; city: string; languageCode: string;
  time: string | null; availableSeats: number | null;
  centreName: string | null; centreAddress: string | null;
  centreSource: "available_dates" | "session" | "admin_store" | null;
};
export type RescheduleCentreOption = {
  name: string; address: string | null; city: string | null;
  source: "public_list" | "available_dates" | "admin_store";
};
export function buildRescheduleOwnSystem(args: {
  sessions: { id: string; time?: string | null; availableSeats?: number | null; testCenterName?: string | null; testCenterAddress?: string | null }[];
  publicCentres: PublicCentre[];
  availableRows: LearnedCentreRow[]; storedRows?: LearnedCentreRow[];
  date: string; city: string; languageCode: string;
}): { sessions: RescheduleOwnSession[]; centreOptions: RescheduleCentreOption[]; note: string } {
  const bySession = new Map(args.availableRows.map(r => [r.sessionId, r]));
  const storedBySession = new Map((args.storedRows ?? []).map(r => [r.sessionId, r]));
  const storedList = args.storedRows ?? [];
  const sessions = args.sessions.map(s => {
    const a = bySession.get(s.id) ?? storedBySession.get(s.id); // exact session only — same-time stored row is a different session/centre
    return {
      id: s.id, date: args.date, city: args.city, languageCode: args.languageCode,
      time: s.time ?? a?.time ?? null,
      availableSeats: normalizeAvailableSeats(s.availableSeats) ?? normalizeAvailableSeats(a?.availableSeats),
      centreName: s.testCenterName ?? a?.centerName ?? null,
      centreAddress: s.testCenterAddress ?? a?.centerAddress ?? null,
      centreSource: s.testCenterName ? "session" as const : a ? (storedList.includes(a) ? "admin_store" as const : "available_dates" as const) : null,
    };
  });
  const opts = new Map<string, RescheduleCentreOption>();
  for (const c of args.publicCentres) opts.set(c.name.toLowerCase(), { name: c.name, address: c.address, city: c.city, source: "public_list" });
  for (const r of args.availableRows) opts.set(r.centerName.toLowerCase(), { name: r.centerName, address: r.centerAddress, city: r.centerCity ?? args.city, source: "available_dates" });
  for (const r of storedList) opts.set(r.centerName.toLowerCase(), { name: r.centerName, address: r.centerAddress, city: r.centerCity ?? args.city, source: "admin_store" });
  const centreOptions = [...opts.values()].sort((a,b)=>a.name.localeCompare(b.name));
  return { sessions, centreOptions, note: `Reschedule own system: ${sessions.length} session(s) ${args.date} ${args.city}; ${centreOptions.length} centre option(s) live public list + available_dates. Credit chara candidate lagbe na. Session select kore Reserve preview dao; booking complete korlei credit katbe ar Qiwa centre verify hobe. Preferred centre preference matro — Qiwa load-balancer centre random assign kore; mismatch hole slip cancel kore credit ferot niye abar booking.` };
}

// ---------- narrow admin backend centre store (2026-12-14) ----------
// Admin-panel candidate IDs only; backend reveal-checkout stores
// fresh centre rows users/Reschedule read without checkout.
// Narrow on purpose: popular occupations + Dhaka + Qiwa
// available dates only, small cap. Wide queue saved 0 before.
export const ADMIN_CENTRE_STORE_CITY = "Dhaka";
export const ADMIN_CENTRE_STORE_MAX_COMBOS = 24;
export const ADMIN_CENTRE_STORE_FRESH_MS = 24 * 60 * 60 * 1000;
export const ADMIN_CENTRE_STORE_LOCK_MS = 10 * 60 * 1000;
export const ADMIN_CENTRE_STORE_SOURCE = "admin_centre_store";
export const ADMIN_CENTRE_STORE_POPULAR: { id: string; name: string; categoryId: number }[] = [
  { id: "2061", name: "Load and Unload Worker", categoryId: 159 },
  { id: "2063", name: "Offices and Facilities Cleaning Worker", categoryId: 160 },
  { id: "2021", name: "Car Driver", categoryId: 52 },
  { id: "2040", name: "Electrician", categoryId: 28 },
  { id: "2081", name: "Warehouse Worker", categoryId: 165 },
  { id: "2028", name: "Construction Worker", categoryId: 74 },
];
export type AdminCentreStoreCombo = { occupationId: string; occupationName: string; categoryId: number; city: string; date: string };
export function buildAdminCentreStorePlan(args: {
  availableDatesByOccupation: Record<string, string[]>;
  today: string;
  maxCombos?: number;
}): AdminCentreStoreCombo[] {
  const cap = Math.max(1, Math.min(args.maxCombos ?? ADMIN_CENTRE_STORE_MAX_COMBOS, ADMIN_CENTRE_STORE_MAX_COMBOS));
  const combos: AdminCentreStoreCombo[] = [];
  for (const occ of ADMIN_CENTRE_STORE_POPULAR) {
    const dates = [...new Set(args.availableDatesByOccupation[occ.id] ?? [])]
      .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && d > args.today)
      .sort();
    for (const date of dates) combos.push({ occupationId: occ.id, occupationName: occ.name, categoryId: occ.categoryId, city: ADMIN_CENTRE_STORE_CITY, date });
  }
  // Popular order first, then nearest available date.
  combos.sort((a, b) => {
    const pa = ADMIN_CENTRE_STORE_POPULAR.findIndex(o => o.id === a.occupationId);
    const pb = ADMIN_CENTRE_STORE_POPULAR.findIndex(o => o.id === b.occupationId);
    return pa !== pb ? pa - pb : a.date < b.date ? -1 : 1;
  });
  return combos.slice(0, cap);
}
export type AdminStoredCentreRow = {
  session: string; testCenterName: string | null; occupationId: string | null;
  // Collected rows (source pacc_collect) may carry only the
  // occupation name when no Qiwa id/category is proven.
  occupationName?: string | null;
  categoryId: number | null; city: string | null; searchCity?: string | null;
  centreCity?: string | null; centreAddress?: string | null; date: string | null;
  time: string | null; language: string | null; availableSeats: number | null;
  // When the seat count itself was last read live. Separate from
  // updatedAt: a later centre/mapping learn must not make an old
  // seat count look fresh again.
  seatsUpdatedAt?: Date | number | null;
  source: string | null; updatedAt: Date | number | null;
};
export function adminStoredRowFresh(row: AdminStoredCentreRow, now: number, today: string): boolean {
  if (row.source !== ADMIN_CENTRE_STORE_SOURCE) return false;
  if (!/^\d+$/.test(row.session) || !row.testCenterName?.trim()) return false;
  if (!row.date || row.date < today) return false;
  const t = row.updatedAt instanceof Date ? row.updatedAt.getTime() : row.updatedAt;
  return typeof t === "number" && now - t >= 0 && now - t <= ADMIN_CENTRE_STORE_FRESH_MS;
}
export function filterAdminStoredCentres(rows: AdminStoredCentreRow[], q: { occupationId: string; categoryId: number; city: string; date: string }, now: number, today: string): AdminStoredCentreRow[] {
  const seen = new Set<string>();
  // Freshest row per session first: dedup must never keep an
  // older centre/seat row just because DB order returned it first.
  const freshestFirst = [...rows].sort((a, b) => {
    const ta = a.updatedAt instanceof Date ? a.updatedAt.getTime() : (a.updatedAt ?? 0);
    const tb = b.updatedAt instanceof Date ? b.updatedAt.getTime() : (b.updatedAt ?? 0);
    return tb - ta;
  });
  return freshestFirst.filter(r => {
    if (!adminStoredRowFresh(r, now, today)) return false;
    if (r.date !== q.date) return false;
    if (!searchCityMatchesRow(r, q.city)) return false;
    if (!(r.occupationId === q.occupationId || r.categoryId === q.categoryId)) return false;
    if (seen.has(r.session)) return false;
    seen.add(r.session);
    return true;
  }).map(r => ({ ...r, availableSeats: freshLearnedSeats(r.availableSeats, r.seatsUpdatedAt ?? r.updatedAt, now) }))
    .sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
}
export type AdminStoreCandidate = { id: number; status: string; hasToken: boolean; credits: number | null; lockedUntil: number | null };
export function pickAdminStoreCandidate(candidates: AdminStoreCandidate[], now: number, lastUsedId: number | null): { kind: "picked"; candidate: AdminStoreCandidate } | { kind: "none" | "all_locked" | "credit_or_unknown"; waitMinutes: number } {
  const eligible = candidates.filter(c => c.status === "Active" && c.hasToken && c.credits === 0);
  if (eligible.length === 0) return { kind: candidates.length ? "credit_or_unknown" : "none", waitMinutes: 0 };
  const free = eligible.filter(c => !c.lockedUntil || c.lockedUntil <= now);
  if (free.length === 0) {
    const soonest = Math.min(...eligible.map(c => c.lockedUntil ?? now));
    return { kind: "all_locked", waitMinutes: Math.max(1, Math.ceil((soonest - now) / 60000)) };
  }
  const rotated = [...free].sort((a, b) => (a.id === lastUsedId ? 1 : 0) - (b.id === lastUsedId ? 1 : 0));
  return { kind: "picked", candidate: rotated[0]! };
}
export function adminStoreCreditGate(args: { storedCentre: string | null; liveCentre: string | null }): { allowCredit: boolean; state: "match" | "mismatch" | "unknown" | "no_stored"; note: string } {
  const norm = (s: string | null) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!norm(args.storedCentre)) return { allowCredit: true, state: "no_stored", note: "Stored centre nai — live booking centre verify kore credit." };
  if (!norm(args.liveCentre)) return { allowCredit: false, state: "unknown", note: "Live centre verify hoi nai — credit kata hobe na, age verify koro." };
  if (norm(args.storedCentre) === norm(args.liveCentre)) return { allowCredit: true, state: "match", note: "Stored centre live centre er sathe milche — credit kata jabe." };
  return { allowCredit: false, state: "mismatch", note: "Stored centre live centre er sathe mile nai — credit kata hobe na." };
}
export function adminStoreCounters(rows: AdminStoredCentreRow[], now: number, today: string): { storedTotal: number; storedFresh: number; storedStale: number } {
  const mine = rows.filter(r => r.source === ADMIN_CENTRE_STORE_SOURCE);
  const fresh = mine.filter(r => adminStoredRowFresh(r, now, today)).length;
  return { storedTotal: mine.length, storedFresh: fresh, storedStale: mine.length - fresh };
}

// ---------- occupation + city centre list, date filter ----------
// User 2026-12-14: occupation + city dile centre data asbe,
// date filter kore session dhore booking. Reads live-learned /
// admin-stored / collected rows only (provenance kept); no seeded/imported
// rows, past/stale admin rows hidden, age shown. Selecting a
// session never spends payment/credit: Reserve preview live-
// verifies centre, mismatch/unknown stops before payment/credit.
export type OccupationCityCentreSession = {
  sessionId: string; centreName: string; centreAddress: string | null;
  // Centre city only; null when Qiwa/DB never named it. The
  // search city (e.g. Cumilla) must not be shown as the centre
  // city of a Noakhali/Brahmanbaria centre.
  city: string | null; date: string;
  time: string | null; availableSeats: number | null; language: string | null;
  source: string; ageHours: number | null; fresh: boolean;
};
// Start-of-session key for dedup: "09:00 AM" and the live
// "09:00 AM - 05:00 PM" range are the same session start.
function centreSessionStartKey(r: AdminStoredCentreRow): string {
  const start = (r.time ?? "").split("-")[0]!.trim().toLowerCase().replace(/^0/, "");
  return `${(r.testCenterName ?? "").trim().toLowerCase()}|${r.date}|${start}`;
}
export function buildOccupationCityCentreList(
  rows: AdminStoredCentreRow[],
  q: { occupationId: string; categoryId: number | null; city: string; occupationName?: string | null },
  now: number, today: string,
): { sessions: OccupationCityCentreSession[]; dates: { date: string; count: number }[]; note: string } {
  const seen = new Set<string>();
  const seenStart = new Set<string>();
  const sessions: OccupationCityCentreSession[] = [];
  // Live/admin-learned rows first (freshest first), collected
  // pacc_collect rows last: when both describe the same
  // centre+date+start, the live row and its seat count win and
  // the collected copy never duplicates or overrides it.
  const freshestFirst = [...rows].sort((a, b) => {
    const ca = a.source === "pacc_collect" ? 1 : 0;
    const cb = b.source === "pacc_collect" ? 1 : 0;
    if (ca !== cb) return ca - cb;
    const ta = a.updatedAt instanceof Date ? a.updatedAt.getTime() : (a.updatedAt ?? 0);
    const tb = b.updatedAt instanceof Date ? b.updatedAt.getTime() : (b.updatedAt ?? 0);
    return tb - ta;
  });
  for (const r of freshestFirst) {
    const isCollected = r.source === "pacc_collect";
    // Numeric Qiwa session id required — except collected rows,
    // whose session key is a non-numeric pacc-collect:<hash>
    // (no Qiwa id was collected; none is invented).
    if (!r.testCenterName?.trim()) continue;
    if (!/^\d+$/.test(r.session) && !(isCollected && r.session.startsWith("pacc-collect:"))) continue;
    if (!r.date || r.date < today) continue;
    if (!searchCityMatchesRow(r, q.city)) continue;
    const nameMatch = !!r.occupationName && !!q.occupationName &&
      r.occupationName.trim().toLowerCase() === q.occupationName.trim().toLowerCase();
    if (!(r.occupationId === q.occupationId || (q.categoryId !== null && r.categoryId === q.categoryId) || nameMatch)) continue;
    if (r.source === "verified_import" || r.source === "imported_database") continue;
    const isAdmin = r.source === ADMIN_CENTRE_STORE_SOURCE;
    // Collected rows stay visible in candidate-free search even
    // after the seat freshness window (user: sob session show);
    // fresh=false + stale seats hidden, and booking/reschedule
    // still live-verifies before payment/credit.
    if (seen.has(r.session)) continue;
    // Start-key dedup only suppresses a collected copy of a
    // session already shown (live/admin first); live rows among
    // themselves keep their existing per-session behaviour.
    const startKey = centreSessionStartKey(r);
    if (isCollected && seenStart.has(startKey)) continue;
    seen.add(r.session);
    seenStart.add(startKey);
    const t = r.updatedAt instanceof Date ? r.updatedAt.getTime() : r.updatedAt;
    const ageHours = typeof t === "number" ? Math.max(0, Math.round((now - t) / 360000) / 10) : null;
    sessions.push({
      sessionId: r.session, centreName: r.testCenterName.trim(),
      centreAddress: r.centreAddress?.trim() || null,
      city: r.centreCity?.trim() || (r.searchCity ? null : (r.city?.trim() || null)),
      date: r.date, time: r.time,
      // Stale learned seats are not current availability: hide
      // the count after the 30-minute seat freshness window.
      availableSeats: freshLearnedSeats(r.availableSeats, r.seatsUpdatedAt ?? r.updatedAt, now),
      language: r.language,
      source: isAdmin ? "admin_store" : (r.source ?? "live_learned"),
      ageHours,
      fresh: freshLearnedSeats(r.availableSeats, r.seatsUpdatedAt ?? r.updatedAt, now) !== null,
    });
  }
  const startMins = (t: string | null) => {
    const m = (t ?? "").match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (!m) return 9999;
    let h = Number(m[1]);
    if (m[3]) { h = h % 12; if (m[3].toUpperCase() === "PM") h += 12; }
    return h * 60 + Number(m[2]);
  };
  sessions.sort((a, b) => a.date.localeCompare(b.date) || startMins(a.time) - startMins(b.time) || a.centreName.localeCompare(b.centreName));
  const byDate = new Map<string, number>();
  for (const s of sessions) byDate.set(s.date, (byDate.get(s.date) ?? 0) + 1);
  const dates = [...byDate.entries()].sort().map(([date, count]) => ({ date, count }));
  return {
    sessions, dates,
    note: sessions.length
      ? `Occupation + city centre data: ${sessions.length} session, ${dates.length} date. Date filter kore session select koro; Reserve preview te live centre verify hobe, mismatch hole payment/credit katbe na.${sessions.some((x) => x.source === "pacc_collect") ? " Collected session ache — booking/payment/credit er age live verify hobe; main server e seat komle live seat tai show korbe, collected seat na." : ""}`
      : "Ei occupation + city te stored/live centre session ekhono nai — Not resolved. Admin Centre Store collect hole ekhane date onujayi show korbe; onno date/city theke centre ana hobe na.",
  };
}
export function filterCentreSessionsByDate<T extends { date: string }>(sessions: T[], date: string | null): T[] {
  return date ? sessions.filter(s => s.date === date) : sessions;
}

// Probe target order/cap (2026-12-15 screenshot: 22 Dec Offices
// Cumilla, 5 sessions, 3 resolved, 2 Not resolved). Resolved rows
// without a kept draft also need a probe for Reserve adoption, but
// they must never eat the cap before unresolved rows — unresolved
// (centre unknown) first, resolved-no-draft after. Single-date run
// cap covers every unresolved dated session up to 25 (zip
// reserve-all phases, sequential creates, stop on lock/auth/
// limit). The old cap of 10 — and the shared 5-probe budget the
// scan/manual-reveal callers passed — left e.g. 2 of 4 sessions
// centre-unknown when earlier dates had already spent part of
// the budget (2026-12-19: "4 ta thakle 2 ta center show kore").
// 25 still bounds one run; a shared budget, when a caller passes
// one, still limits that caller.
export function orderProbeTargets<T extends { resolved: boolean }>(rows: T[]): T[] {
  return [...rows.filter(r => !r.resolved), ...rows.filter(r => r.resolved)];
}
// Resolved-no-draft rows must not consume a reveal run at all while
// any session is centre-unknown: their create + parallel payment
// checkout compete with the unresolved reveals (pending-transaction
// / rate limit) and can leave exactly the unknown sessions Not
// resolved (22 Dec Cumilla 5 sessions, 3 resolved, 2 not, still
// after unresolved-first ordering). Draft-ensuring probes for
// resolved rows run only once every session is resolved.
export function selectProbeTargets<T extends { resolved: boolean }>(rows: T[], cap: number): T[] {
  const unresolved = rows.filter(r => !r.resolved);
  const pool = unresolved.length > 0 ? unresolved : rows;
  return pool.slice(0, Math.max(0, cap));
}
export const MAX_DATED_SESSION_RESOLVE = 25;
export function probeCapForRun(args: { unresolvedCount: number; budgetRemaining?: number | null }): number {
  const wanted = Math.min(MAX_DATED_SESSION_RESOLVE, Math.max(5, args.unresolvedCount));
  return args.budgetRemaining === null || args.budgetRemaining === undefined
    ? wanted
    : Math.min(wanted, Math.max(0, args.budgetRemaining));
}

// Session-detail reads are read-only (no reservation/payment/
// hold/credit), so every dated row gets one — the old cap of 5
// skipped the 6th+ unresolved session entirely and it could
// stay Not resolved even though its detail names the centre.
export function detailCapForRun(targetCount: number): number {
  return Math.min(MAX_DATED_SESSION_RESOLVE, Math.max(0, targetCount));
}

// exam_sessions pagination: Qiwa may cap per_page below the
// requested 100 (proven for occupations), so "returned fewer
// than 100" does NOT mean last page — that silently dropped
// every session after a capped first page. Trust the pagination
// block when present; otherwise keep paging while pages return
// rows (caller stops on an empty page or a page with no new
// session ids, so a server ignoring `page` cannot loop).
export function sessionsPageHasMore(args: {
  data: unknown;
  page: number;
  returned: number;
  uniqueSoFar: number;
}): boolean {
  if (args.returned <= 0) return false;
  const pg = occupationPaginationState(args.data, args.page);
  if (pg.pages !== null && pg.pages > 0) return args.page < pg.pages;
  if (pg.count !== null && pg.count > 0) return args.uniqueSoFar < pg.count;
  return true;
}

// Second probe pass planning: rows still unresolved that were
// NEVER attempted (cap/budget truncation) may probe in the same
// run, but only when nothing proved a wall — pending-checkout
// lock, auth/rate-limit, exam-code stop or a probe block means
// retrying now only burns Qiwa limits. Attempted rows are not
// re-created (a kept draft / pending checkout may already exist
// for them); they get read-only detail/DB re-checks instead.
export function secondPassProbeTargets<T extends { sessionId: string; resolved: boolean; source: string }>(args: {
  rows: T[];
  attemptedIds: ReadonlySet<string>;
  placeholderIds: ReadonlySet<string>;
  pendingLock: boolean;
  authOrLimitStop: boolean;
  examCodeStop: boolean;
  probeBlocked: boolean;
}): T[] {
  if (args.pendingLock || args.authOrLimitStop || args.examCodeStop || args.probeBlocked) return [];
  return args.rows.filter(
    (r) =>
      !r.resolved &&
      r.source !== "credit_centre_unknown" &&
      args.placeholderIds.has(r.sessionId) &&
      !args.attemptedIds.has(r.sessionId),
  );
}
