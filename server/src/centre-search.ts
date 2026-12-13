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
  let h = Number(m[1]) % 12;
  if ((m[3] ?? "").toUpperCase() === "PM") h += 12;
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
  if (args.exactCount === 0 && args.autoScanRan) {
    base +=
      " Auto scan ran on the configured reveal candidate (probes released, no credit or card) and the sessions above are what it verified.";
  } else if (args.exactCount === 0 && args.revealConfigured === false) {
    base +=
      " Set a reveal candidate once in the Reschedule Booking / Verified Test Centers section (a saved candidate without credit) and centre search will auto-populate sessions like this; verified/imported sessions still show without it.";
  }
  return base;
}
