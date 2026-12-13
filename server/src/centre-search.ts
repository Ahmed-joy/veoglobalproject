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
// (only real learned seats, labelled last verified), session
// id — exact-date sessions first, then nearby future dates
// labelled with their own dates.
export type CentreSessionCard = VerifiedCentreRow & {
  exactDate: boolean;
  // "7 seats · last verified" or null — seats are never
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
      const seats =
        r.availableSeats !== null && r.availableSeats > 0
          ? r.availableSeats
          : null;
      return {
        ...r,
        availableSeats: seats,
        exactDate: r.date === date,
        seatsLabel:
          seats !== null ? `${seats} seats · last verified` : null,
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
    base = `${args.exactCount} verified centre session(s) for ${args.date} in ${args.city} — verified earlier by a booking/reschedule search, no Qiwa login used. Seats are as last verified and may have changed.`;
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

export const AUTO_REVEAL_MAX_BALANCE_CHECKS = 5;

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

export function autoRevealNoneNote(
  kind: "none_saved" | "all_credit" | "unconfirmed" | "blocked",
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
  kind: "none_saved" | "all_credit" | "unconfirmed" | "blocked",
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
  }
}

export type VerifiedMergeRow = VerifiedCentreRow & {
  // Placeholder token learned alongside the numeric session id
  // during a reveal probe (exam_sessions.token). Load-balancer
  // session rows carry the placeholder, verified rows the numeric
  // id — the token is the exact bridge between them.
  token?: string | null;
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

// Merge verified-DB centres directly onto session rows (user
// 2026-12-14 01:05 +06: remove the separate Verified Test Centers
// section; centre must show in Sessions). Exact numeric session
// id / learned placeholder token matches first. Remaining learned
// rows for the same occupation/category + city + date (the caller
// filters occupation/category/city; this function filters date)
// are then mapped onto the remaining unresolved session rows in
// verified-row order (time, centre name, session id), so Dhaka
// 2026-12-28's two learned centres show on its two session rows
// instead of in a separate card section. Extra session rows stay
// honest unknown. The merged centre is the operator's chosen
// centre for preview: Reserve verifies Qiwa's booked centre
// against it and a mismatch stops before credit is applied.
// Resolved = centre + time; a centre merged without a time keeps
// credit_centre_unknown source when it had it, so the kept draft
// stays selectable in credit context while the centre name shows.
export function mergeVerifiedCentresOntoSessions<T extends MergeableSession>(
  sessions: T[],
  verified: VerifiedMergeRow[],
  date: string,
): {
  sessions: T[];
  mergedCount: number;
  exactDateVerifiedCount: number;
} {
  const seenVerified = new Set<string>();
  const exactDate = verified
    .filter((v) => {
      if (v.date !== date || v.centerName.trim() === "") return false;
      if (seenVerified.has(v.sessionId)) return false;
      seenVerified.add(v.sessionId);
      return true;
    })
    .sort((a, b) =>
      sessionTimeMinutes(a.time) !== sessionTimeMinutes(b.time)
        ? sessionTimeMinutes(a.time) - sessionTimeMinutes(b.time)
        : a.centerName !== b.centerName
          ? a.centerName.localeCompare(b.centerName)
          : a.sessionId.localeCompare(b.sessionId),
    );
  const byKey = new Map<string, VerifiedMergeRow>();
  for (const v of exactDate) {
    if (!byKey.has(v.sessionId)) byKey.set(v.sessionId, v);
    if (v.token && !byKey.has(v.token)) byKey.set(v.token, v);
  }
  const used = new Set<string>();
  let mergedCount = 0;
  const applyVerified = (
    s: T,
    v: VerifiedMergeRow,
    source: "verified_database" | "verified_database_date_city",
  ): T => {
    const verifiedTime =
      v.time && v.time.trim() !== "" && v.time.trim() !== "—"
        ? v.time.trim()
        : null;
    const time = verifiedTime ?? s.examTime;
    const resolved = Boolean(v.centerName && (time || s.startAt));
    mergedCount++;
    return {
      ...s,
      centerName: v.centerName,
      centerAddress: v.centerAddress ?? s.centerAddress,
      centerCity: v.centerCity ?? s.centerCity,
      examTime: time,
      availableSeats: v.availableSeats ?? s.availableSeats,
      resolved,
      source: resolved
        ? source
        : s.source === "credit_centre_unknown"
          ? s.source
          : source,
    };
  };

  // Pass 1: exact session/token matches. A row already resolved
  // from a real reveal keeps its centre and consumes its exact
  // verified row so it is not borrowed onto another session. A
  // previous date+city fallback row can still be corrected by a
  // later exact match.
  const exactPass = sessions.map((s) => {
    const v = byKey.get(s.sessionId);
    if (s.resolved && s.centerName && s.source !== "verified_database_date_city") {
      if (v) used.add(v.sessionId);
      return s;
    }
    if (!v) return s;
    used.add(v.sessionId);
    return applyVerified(s, v, "verified_database");
  });

  // Pass 2: same occupation/category + city + date learned rows,
  // in order, onto remaining unresolved (or previous fallback)
  // session rows. No verified row is used twice.
  const remaining = exactDate.filter((v) => !used.has(v.sessionId));
  let next = 0;
  const out = exactPass.map((s) => {
    const eligible =
      !s.resolved || s.source === "verified_database_date_city";
    if (!eligible || next >= remaining.length) return s;
    // An exact-matched row from pass 1 is already centre-labelled;
    // only rows still centre-unknown (or stale fallback rows) take
    // the next learned centre.
    if (s.centerName && s.source !== "verified_database_date_city") return s;
    const v = remaining[next++]!;
    return applyVerified(s, v, "verified_database_date_city");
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
  sessions: { resolved: boolean; source: string }[];
  credits: number | null;
}): boolean {
  const unresolved = args.sessions.some((s) => !s.resolved);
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
  const wantedCity = (search.city ?? "").trim().toLowerCase();
  if (wantedCity === "") return true;
  const rowCity = (row.city ?? "").trim().toLowerCase();
  return rowCity === "" || rowCity === wantedCity;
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
    (o) => String(asNum(o.id) ?? o.id ?? "").trim() === wantedId,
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
