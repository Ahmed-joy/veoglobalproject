// Booking organizing helpers (2026-12-13): filters, sort,
// status-correct buttons, draft age, centre-name fallback, search.
// Pure functions so they can be mock-tested without rendering.

export type BookingFilter = "active" | "drafts" | "cancelled" | "all";

export interface BookingListRow {
  id: number;
  credentialId?: number | null;
  bookingId: string | null;
  occupation: string | null;
  occupationName: string | null;
  city: string | null;
  testCenterName: string | null;
  testCenterCity: string | null;
  paymentStatus: string;
  createdAt: string;
}

export const BOOKING_FILTERS: { key: BookingFilter; label: string }[] = [
  { key: "active", label: "Active" },
  { key: "drafts", label: "Drafts" },
  { key: "cancelled", label: "Cancelled" },
  { key: "all", label: "All" },
];

export interface OccupationOptionLike {
  id: string;
  name: string;
  categoryId?: number | null;
  code?: string | null;
  occupationCode?: string | null;
}

function normalizeOccupationSearch(value: string): string {
  return value
    .toLowerCase()
    .replace(/musned/g, "musaned")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

// Searchable occupation/category selector filter: every typed token
// must match name, id, category id, code (when present) or a known
// alias. "musned", "musaned", "car driver" and "driver" all find
// Private Car Driver - Musaned; the full loaded list is searched,
// never just the first page.
export function filterOccupationOptions<T extends OccupationOptionLike>(
  options: T[],
  query: string,
): T[] {
  const normalizedQuery = normalizeOccupationSearch(query);
  if (!normalizedQuery) return [...options];
  const tokens = normalizedQuery.split(" ");
  return options.filter((option) => {
    const aliases: string[] = [];
    const normalizedName = normalizeOccupationSearch(option.name);
    if (option.id === "2151" || normalizedName.includes("musaned")) {
      aliases.push("private car driver musaned musned driver");
    }
    if (option.id === "2021" || normalizedName === "car driver") {
      aliases.push("car driver driver");
    }
    const haystack = normalizeOccupationSearch(
      [
        option.name,
        option.id,
        option.categoryId ?? "",
        option.code ?? "",
        option.occupationCode ?? "",
        ...aliases,
      ].join(" "),
    );
    const compactHaystack = haystack.replace(/\s+/g, "");
    return tokens.every(
      (token) => haystack.includes(token) || compactHaystack.includes(token),
    );
  });
}

// Exam Booking has no My Bookings list and no pending-payment
// card (user 2026-12-17). Paid/confirmed bookings are shown on
// candidate SVP Booking Info; payment success opens it directly.

export function bookingFilterCounts<T extends BookingListRow>(
  rows: T[],
): Record<BookingFilter, number> {
  return {
    active: rows.filter(
      (b) => b.paymentStatus === "pending" || b.paymentStatus === "paid",
    ).length,
    drafts: rows.filter((b) => b.paymentStatus === "draft").length,
    cancelled: rows.filter((b) => b.paymentStatus === "cancelled").length,
    all: rows.length,
  };
}

export function filterBookings<T extends BookingListRow>(
  rows: T[],
  filter: BookingFilter,
): T[] {
  if (filter === "all") return [...rows];
  if (filter === "drafts")
    return rows.filter((b) => b.paymentStatus === "draft");
  if (filter === "cancelled")
    return rows.filter((b) => b.paymentStatus === "cancelled");
  return rows.filter(
    (b) => b.paymentStatus === "pending" || b.paymentStatus === "paid",
  );
}

// Active: Pending first (action needed), then Paid; newest first
// within each group. Other filters: newest first.
export function sortBookings<T extends BookingListRow>(
  rows: T[],
  filter: BookingFilter,
): T[] {
  const rank = (b: T) =>
    filter === "active" && b.paymentStatus === "paid" ? 1 : 0;
  return [...rows].sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    const t =
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    return t !== 0 ? t : b.id - a.id;
  });
}

export type BookingAction =
  | "payNow"
  | "checkPayment"
  | "downloadSlip"
  | "reschedule"
  | "cancel"
  | "cancelDraft"
  | "cancelRebook";

// Buttons strictly by status. Drafts are centre-reveal leftovers, not
// bookings: guidance + cancel only. Cancelled rows are history.
export function bookingActions(status: string): BookingAction[] {
  if (status === "draft") return ["cancelDraft"];
  if (status === "pending")
    return ["payNow", "checkPayment", "reschedule", "cancel"];
  if (status === "paid")
    return ["downloadSlip", "checkPayment", "cancelRebook"];
  return [];
}

export const STALE_DRAFT_MS = 60 * 60 * 1000;

export function draftAge(
  createdAt: string,
  now: number = Date.now(),
): { label: string; stale: boolean } {
  const ms = Math.max(0, now - new Date(createdAt).getTime());
  const mins = Math.floor(ms / 60000);
  const label =
    mins < 1
      ? "just now"
      : mins < 60
        ? `${mins} min ago`
        : mins < 1440
          ? `${Math.floor(mins / 60)}h ${mins % 60}m ago`
          : `${Math.floor(mins / 1440)}d ago`;
  return { label, stale: ms > STALE_DRAFT_MS };
}

// Never show Pacco's "No Name Found" placeholder to operators.
export function centreDisplayName(
  name: string | null | undefined,
): string {
  const t = (name ?? "").trim();
  if (t === "" || t === "No Name Found")
    return "Centre name not provided by Qiwa";
  return t;
}

// Seat display rule shared by every session list: only a
// positive whole number read from live data is a seat claim.
export function normalizeSeatCount(
  v: number | null | undefined,
): number | null {
  if (v === null || v === undefined || !Number.isFinite(v) || v <= 0)
    return null;
  return Math.floor(v);
}

export function searchBookings<T extends BookingListRow>(
  rows: T[],
  query: string,
): T[] {
  const q = query.trim().toLowerCase();
  if (q === "") return rows;
  return rows.filter((b) =>
    [
      b.bookingId,
      b.occupationName,
      b.occupation,
      centreDisplayName(b.testCenterName),
      b.testCenterCity,
      b.city,
    ].some((v) => (v ?? "").toLowerCase().includes(q)),
  );
}

export function bookingEmptyText(
  filter: BookingFilter,
  searching: boolean,
): string {
  if (searching) return "No bookings match your search.";
  if (filter === "active")
    return "No active bookings — reserve a session above and it will show here.";
  if (filter === "drafts")
    return "No centre-reveal drafts. Drafts appear here while a search reveals centres, until you Reserve or cancel them.";
  if (filter === "cancelled") return "No cancelled bookings.";
  return "No bookings yet — reserve a session above and it will show here.";
}

// Reserve centre check (2026-12-13 re-verification): the operator
// picks a resolved session at a named centre. Draft adoption books
// exactly that session, so it lands at the chosen centre. But a
// fresh load-balancer reservation POST (draft proven gone / no
// draft) is assigned by Qiwa and can land at a DIFFERENT centre —
// the booking row then carries Qiwa's actual centre, never the
// chosen name. Before any automatic next step spends money (credit
// apply / payment page), confirm the booked centre + date are the
// chosen ones; "unknown" (Qiwa gave no centre name) also blocks the
// automatic step for a centre the operator did not pick.
// Credit-centre-unknown sessions (live 2026-12-13 21:45): Qiwa
// refuses the payment lookup that reveals centres while the account
// holds reservation credit, so a reschedule-rebook session can stay
// centre-unknown through every non-consuming read. The zip's credit
// reschedule still lets the operator pick that "Test Center
// Unknown" card, confirm, spend the credit, then read the official
// centre. Mirror that only in credit context (rebook mode / Use
// credit on) with explicit confirmation; normal unresolved sessions
// stay disabled, and credit is never spent to reveal a centre.
export interface CreditSessionLike {
  resolved: boolean;
  creditCentreUnknown?: boolean;
}

export function isCreditCentreUnknown(
  session: CreditSessionLike,
): boolean {
  return !session.resolved && session.creditCentreUnknown === true;
}

export function sessionSelectable(
  session: CreditSessionLike,
  creditContext: boolean,
): boolean {
  return (
    session.resolved ||
    (creditContext && isCreditCentreUnknown(session))
  );
}

// Exam Booking is live-only (2026-12-16): candidate -> occupation
// -> city -> date -> language -> Qiwa live sessions for that exact
// date. Stored/collected text rows (pacc_collect keys, admin store
// or occupation+city centre list) may power candidate-free search,
// but they are never rendered as bookable Exam Booking sessions
// and can never be selected for Reserve. A live row is selectable
// only when the resolver read centre + time for its real Qiwa
// session id, except the established credit-centre-unknown kept
// draft, whose centre is verified after Reserve + credit.
export interface LiveExamSessionLike extends CreditSessionLike {
  // Opaque server selection reference, never a raw Qiwa session id.
  id: string;
  collectedOnly?: boolean;
  needsLiveVerify?: boolean;
  date?: string | null;
  time: string | null;
  startAt?: string | null;
  testCenterName: string | null;
  testCenterAddress?: string | null;
  testCenterCity?: string | null;
  availableSeats?: number | null;
}

export function isStoredCollectedSession(session: {
  id: string;
  collectedOnly?: boolean;
  needsLiveVerify?: boolean;
}): boolean {
  return session.collectedOnly === true || session.needsLiveVerify === true;
}

export function liveExamBookingSessions<T extends LiveExamSessionLike>(
  sessions: T[],
  date: string,
): T[] {
  if (!date) return [];
  return sessions.filter(
    (s) =>
      !isStoredCollectedSession(s) &&
      ((s.date ?? "").slice(0, 10) === "" ||
        (s.date ?? "").slice(0, 10) === date),
  );
}

export function liveExamSessionSelectable(
  session: LiveExamSessionLike,
  creditContext: boolean,
): boolean {
  if (isStoredCollectedSession(session)) return false;
  if (creditContext && isCreditCentreUnknown(session)) return true;
  return Boolean(
    session.resolved &&
      session.testCenterName &&
      session.testCenterName !== "No Name Found" &&
      (session.time || session.startAt),
  );
}

// Credit context must survive the shared booking/reschedule page
// state being reset (redeploy wipe + Qiwa re-login loses the
// in-memory rebookMode/useCredit flags — live 2026-12-13 22:06:
// credit on the account, note said selectable in rebook, but the
// boxes stayed disabled because neither flag was set). The account
// itself is the source of truth: a positive credit balance read, or
// a session Qiwa already refused to reveal BECAUSE credit exists,
// both prove credit context. Searching/selecting never spends
// credit; Reserve still needs the explicit confirmation checkbox.
export function creditContextFor(args: {
  rebookMode: boolean;
  useCredit: boolean;
  creditsAvailable: number | null;
  sessions: CreditSessionLike[];
}): boolean {
  return (
    args.rebookMode ||
    args.useCredit ||
    (args.creditsAvailable !== null && args.creditsAvailable > 0) ||
    args.sessions.some((s) => isCreditCentreUnknown(s))
  );
}

export const CREDIT_CENTRE_UNKNOWN_LABEL =
  "Centre not shown by Qiwa while reservation credit is available";

export type ReserveCentreCheck = "match" | "mismatch" | "unknown";

export function reserveCentreCheck(
  chosen: { centreName: string | null | undefined; date: string },
  booked: {
    testCenterName: string | null | undefined;
    availableDate: string | null | undefined;
  },
): ReserveCentreCheck {
  const norm = (v: string | null | undefined) =>
    (v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const chosenName = norm(chosen.centreName);
  const bookedName = norm(booked.testCenterName);
  if (
    bookedName === "" ||
    bookedName === "no name found" ||
    bookedName === "centre name not provided by qiwa"
  )
    return "unknown";
  if (chosenName !== "" && bookedName !== chosenName) return "mismatch";
  if (
    chosen.date !== "" &&
    booked.availableDate &&
    booked.availableDate !== chosen.date
  )
    return "mismatch";
  return "match";
}

// Learned verified centres merge server-side directly into
// Sessions rows (user 2026-12-14 01:05 +06 removed the separate
// Verified Test Centers UI section); no client card helpers remain.

// Other-candidate centre reveal merge: centres read on a candidate
// without credit are applied to the credit account's session rows
// ONLY on an exact session-id match — never borrowed across
// sessions by date/time. The credit account's kept draft
// reservation id is preserved so Reserve still adopts it.
export interface RevealSessionLike {
  selectionRef: string;
  resolved: boolean;
  creditCentreUnknown?: boolean;
  centerName: string | null;
  centerAddress: string | null;
  centerCity: string | null;
  examTime: string | null;
  startAt: string | null;
  availableSeats: number | null;
}

export interface CurrentSessionLike {
  id: string;
  resolved: boolean;
  creditCentreUnknown?: boolean;
  testCenterName: string | null;
  testCenterAddress: string | null;
  testCenterCity: string | null;
  time: string | null;
  startAt: string | null;
  availableSeats: number | null;
}

export function mergeRevealedSessions<T extends CurrentSessionLike>(
  current: T[],
  revealed: RevealSessionLike[],
): { sessions: T[]; matched: number } {
  const byId = new Map(revealed.map((r) => [r.selectionRef, r]));
  let matched = 0;
  const sessions = current.map((row) => {
    const hit = byId.get(row.id);
    if (!hit || !hit.centerName) return row;
    matched++;
    return {
      ...row,
      resolved: Boolean(
        hit.centerName && (hit.examTime || hit.startAt || row.time || row.startAt),
      ),
      creditCentreUnknown: false,
      testCenterName: hit.centerName,
      testCenterAddress: hit.centerAddress ?? row.testCenterAddress,
      testCenterCity: hit.centerCity ?? row.testCenterCity,
      time: hit.examTime ?? row.time,
      startAt: hit.startAt ?? row.startAt,
      availableSeats:
        normalizeSeatCount(hit.availableSeats) ??
        normalizeSeatCount(row.availableSeats),
    };
  });
  return { sessions, matched };
}

// ---------- merged stored + live centre sessions ----------
// Occupation + city list must show every session for the filtered
// date: stored centre rows AND live resolved/unresolved rows for
// the selected date, deduped only when they are the same session
// (same id, or same date + centre + time). A credit-unknown live
// row is kept as its own honest row — never hidden because the
// stored list already has resolved rows for that date, and never
// given a borrowed centre. Date counts come from this merged list
// so the filter count always matches the rows shown.
export interface StoredCentreSessionLike {
  selectionRef: string;
  centreName: string;
  centreAddress?: string | null;
  // Centre city; null when unknown (never the search city).
  city: string | null;
  date: string;
  time: string | null;
  availableSeats: number | null;
  collectedOnly?: boolean;
  fresh?: boolean;
}
export interface LiveCentreSessionLike {
  id: string;
  date?: string | null;
  time: string | null;
  startAt?: string | null;
  testCenterName: string | null;
  testCenterAddress?: string | null;
  testCenterCity?: string | null;
  availableSeats: number | null;
  resolved: boolean;
  creditCentreUnknown?: boolean;
}
export interface MergedCentreSession {
  id: string;
  selectionRef: string;
  storedSelectionRef: string | null;
  liveSelectionRef: string | null;
  collectedOnly: boolean;
  date: string;
  city: string;
  time: string | null;
  startAt: string | null;
  testCenterName: string | null;
  testCenterAddress: string | null;
  testCenterCity: string | null;
  availableSeats: number | null;
  resolved: boolean;
  creditCentreUnknown: boolean;
}
const normCentreKey = (v: string | null | undefined) =>
  (v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
// Start-time key in minutes. Stored rows carry a start time
// ("06:30 AM" / "06:30") while live rows carry a range
// ("06:30 AM - 02:30 PM") or an ISO startAt — comparing the raw
// strings never matched, so the same session showed twice with
// two seat counts. Only the start instant identifies the slot.
export function sessionStartMinutes(
  v: string | null | undefined,
): number | null {
  const raw = (v ?? "").trim();
  if (!raw) return null;
  const m = raw.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!m) return null;
  let h = Number(m[1]);
  if (m[3]) {
    h = h % 12;
    if (m[3].toUpperCase() === "PM") h += 12;
  }
  if (h > 23 || Number(m[2]) > 59) return null;
  return h * 60 + Number(m[2]);
}
const normTimeKey = (v: string | null | undefined) => {
  const mins = sessionStartMinutes(v);
  return mins === null ? "" : String(mins);
};
export function mergeCentreSessions(args: {
  stored: StoredCentreSessionLike[];
  live: LiveCentreSessionLike[];
  liveDate: string;
  city: string;
}): { sessions: MergedCentreSession[]; dates: { date: string; count: number }[] } {
  const sessions: MergedCentreSession[] = args.stored.map((x) => ({
    id: x.selectionRef,
    selectionRef: x.selectionRef,
    storedSelectionRef: x.selectionRef,
    liveSelectionRef: null,
    collectedOnly: x.collectedOnly === true,
    date: x.date,
    city: args.city,
    time: x.time,
    startAt: null,
    testCenterName: x.centreName,
    testCenterAddress: x.centreAddress ?? null,
    testCenterCity: x.city,
    // Stale stored seats are not current availability.
    availableSeats:
      x.fresh === false ? null : normalizeSeatCount(x.availableSeats),
    resolved: Boolean(x.time),
    creditCentreUnknown: false,
  }));
  for (const s of args.live) {
    const liveDate = (s.date ?? "").slice(0, 10) || args.liveDate;
    if (!liveDate) continue;
    const centre = normCentreKey(s.testCenterName);
    const time = normTimeKey(s.time ?? s.startAt);
    let hit = sessions.find(
      (x) => x.storedSelectionRef === s.id || x.liveSelectionRef === s.id,
    );
    if (!hit && centre && time) {
      // Same centre + start time is the same slot; its seat
      // count changes as seats fill, so a stored count that
      // differs from the live count is staleness, not a second
      // session. Distinct same-slot sessions are only kept
      // separate when multiplicity proves them: more than one
      // stored row, or more than one live row, shares the key —
      // then match by equal seats first, else leave separate.
      const sameKey = sessions.filter(
        (x) =>
          x.liveSelectionRef === null &&
          x.date === liveDate &&
          normCentreKey(x.testCenterName) === centre &&
          normTimeKey(x.time ?? x.startAt) === time,
      );
      const liveSameKey = args.live.filter(
        (y) =>
          ((y.date ?? "").slice(0, 10) || args.liveDate) === liveDate &&
          normCentreKey(y.testCenterName) === centre &&
          normTimeKey(y.time ?? y.startAt) === time,
      );
      if (sameKey.length === 1 && liveSameKey.length === 1) {
        hit = sameKey[0];
      } else if (sameKey.length > 0) {
        hit = sameKey.find(
          (x) =>
            normalizeSeatCount(x.availableSeats) !== null &&
            normalizeSeatCount(x.availableSeats) ===
              normalizeSeatCount(s.availableSeats),
        );
      }
    }
    if (!hit && centre && !time) {
      const sameCentre = sessions.filter(
        (x) => x.date === liveDate && normCentreKey(x.testCenterName) === centre,
      );
      if (sameCentre.length === 1) hit = sameCentre[0];
    }
    if (hit) {
      hit.liveSelectionRef = s.id;
      hit.id = s.id;
      hit.selectionRef = s.id;
      hit.collectedOnly = false;
      hit.time = s.time ?? hit.time;
      hit.startAt = s.startAt ?? hit.startAt;
      hit.testCenterName = s.testCenterName ?? hit.testCenterName;
      hit.testCenterAddress = s.testCenterAddress ?? hit.testCenterAddress;
      hit.testCenterCity = s.testCenterCity ?? hit.testCenterCity;
      // Exact live match: only the live seat count may show.
      // If this live read carried no count, the stored count is
      // stale/unknown — never keep presenting it as current.
      hit.availableSeats = normalizeSeatCount(s.availableSeats);
      hit.resolved = hit.resolved || s.resolved;
      hit.creditCentreUnknown = false;
      continue;
    }
    sessions.push({
      id: s.id,
      selectionRef: s.id,
      storedSelectionRef: null,
      liveSelectionRef: s.id,
      collectedOnly: false,
      date: liveDate,
      city: args.city,
      time: s.time,
      startAt: s.startAt ?? null,
      testCenterName: s.testCenterName,
      testCenterAddress: s.testCenterAddress ?? null,
      testCenterCity: s.testCenterCity ?? null,
      availableSeats: normalizeSeatCount(s.availableSeats),
      resolved: s.resolved,
      creditCentreUnknown: isCreditCentreUnknown(s),
    });
  }
  sessions.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      Number(b.resolved) - Number(a.resolved) ||
      (sessionStartMinutes(a.time ?? a.startAt) ?? 9999) -
        (sessionStartMinutes(b.time ?? b.startAt) ?? 9999) ||
      (a.testCenterName ?? "").localeCompare(b.testCenterName ?? ""),
  );
  const byDate = new Map<string, number>();
  for (const s of sessions) byDate.set(s.date, (byDate.get(s.date) ?? 0) + 1);
  return {
    sessions,
    dates: [...byDate.entries()].sort().map(([date, count]) => ({ date, count })),
  };
}

// Booking/reschedule UI shows short operator messages only —
// server diagnostics/all-data notes are never rendered.
export function cleanBookingUiMessage(
  message: string | null | undefined,
): string | null {
  if (!message) return null;
  let text = message.replace(/\s+/g, " ").trim();
  // Stale server / validation detail must never reach the operator.
  if (/^invalid input\.?$/i.test(text) || /Qiwa answered \d+ items? .*none named a test center/i.test(text)) {
    return "Not resolved";
  }
  const markers = [
    "Probe diagnostics:",
    "Run diagnostics:",
    "Session detail diagnostics:",
    "Reserve diagnostics:",
    "Diagnostics:",
    "diagnostics:",
  ];
  for (const marker of markers) {
    const at = text.indexOf(marker);
    if (at >= 0) text = text.slice(0, at).trim();
  }
  text = text
    .split(/(?<=[.!?])\s+/)
    .filter(
      (part) =>
        !/\b(HTTP \d{3}|response keys|parsed yes|parsed no|create keys|scanner HTTP|available_dates|temporary preview|payment lookup HTTP|reservation detail|credit state:)/i.test(
          part,
        ),
    )
    .join(" ")
    .trim();
  if (!text) return null;
  return text.length > 360 ? `${text.slice(0, 357).trim()}…` : text;
}

// ---------- admin-loaded -> live verify (2026-12-17) ----------
// Admin Panel loads sessions backend-side; Agent Exam Booking shows
// loaded rows for the exact occupation/searchCity/date/language
// once, in the same list as live rows. A loaded row is selectable
// only to START live verification: selecting it runs the agent
// candidate's live resolver, and only an exact centre + start-time
// live match may reach Reserve Preview. Mismatch/unresolved/lock/
// rate-limit = no slip, no payment, no credit. The loaded key is a
// VEO row key and is never sent to Qiwa as a session id. Static
// pacc_collect rows are candidate-free search only and never enter
// this list.
export interface LoadedExamSessionLike {
  selectionRef: string;
  searchCity: string;
  centreName: string;
  centreCity: string | null;
  centreAddress: string | null;
  date: string;
  time: string;
  availableSeats: number | null;
  language: string | null;
  loadedLabel: string;
  fresh: boolean;
  collectedOnly?: boolean;
}

export interface LoadedLiveDisplaySession<T extends LiveExamSessionLike> {
  // Display id: opaque selection reference for live and loaded rows.
  id: string;
  kind: "loaded" | "live";
  loaded: LoadedExamSessionLike | null;
  live: T | null;
  date: string;
  time: string | null;
  startAt: string | null;
  testCenterName: string | null;
  testCenterAddress: string | null;
  testCenterCity: string | null;
  availableSeats: number | null;
  resolved: boolean;
  selectable: boolean;
  creditCentreUnknown: boolean;
  badge: string;
  meta: string | null;
}

const loadedCentreKey = (v: string | null | undefined) =>
  (v ?? "").trim().toLowerCase().replace(/\s+/g, " ");

export function loadedSessionAgeLabel(
  loaded: LoadedExamSessionLike,
): string {
  return loaded.loadedLabel;
}

/**
 * Exact live match for a selected loaded row: resolved live row,
 * same date (when the live row carries one), exact centre name,
 * exact start time. Seat count always comes from the live row, so
 * a main-server drop shows the lower live count, never the loaded
 * count. Credit-centre-unknown rows never match a loaded row.
 */
export function matchLoadedSessionToLive<T extends LiveExamSessionLike>(
  loaded: LoadedExamSessionLike,
  liveSessions: T[],
): T | null {
  const loadedStart = sessionStartMinutes(loaded.time);
  if (loadedStart === null) return null;
  const matches = liveSessions.filter((s) => {
    if (isStoredCollectedSession(s)) return false;
    if (!s.resolved || isCreditCentreUnknown(s)) return false;
    const liveDate = (s.date ?? "").slice(0, 10);
    if (liveDate && liveDate !== loaded.date) return false;
    if (loadedCentreKey(s.testCenterName) !== loadedCentreKey(loaded.centreName))
      return false;
    return sessionStartMinutes(s.time ?? s.startAt) === loadedStart;
  });
  if (matches.length === 0) return null;
  // Same centre+time duplicates: prefer the lower live seat count.
  return [...matches].sort(
    (a, b) =>
      (normalizeSeatCount(a.availableSeats) ?? 9999) -
      (normalizeSeatCount(b.availableSeats) ?? 9999),
  )[0]!;
}

/**
 * Selecting a resolved live session whose seat count is unknown
 * (stale loaded/DB count hidden, or Qiwa gave none) must live-check
 * current seats before Reserve Preview. Credit-centre-unknown and
 * unresolved rows keep their existing flows.
 */
export function liveSessionNeedsSeatCheck<T extends LiveExamSessionLike>(
  s: T,
): boolean {
  return Boolean(
    s.resolved &&
      s.testCenterName &&
      !isCreditCentreUnknown(s) &&
      !isStoredCollectedSession(s) &&
      normalizeSeatCount(s.availableSeats) === null,
  );
}

/**
 * After the seat live-check re-resolve, the selected session is the
 * exact centre + start-time live row (same rule as loaded verify);
 * its seat count is the current live count, or unknown when Qiwa
 * still gives none — never the stale loaded count.
 */
export function matchLiveSessionAfterSeatCheck<T extends LiveExamSessionLike>(
  selected: T,
  liveSessions: T[],
): T | null {
  if (!selected.testCenterName) return null;
  return matchLoadedSessionToLive(
    {
      selectionRef: selected.id,
      searchCity: "",
      centreName: selected.testCenterName,
      centreCity: selected.testCenterCity ?? null,
      centreAddress: selected.testCenterAddress ?? null,
      date: (selected.date ?? "").slice(0, 10),
      time: selected.time ?? selected.startAt ?? "",
      availableSeats: null,
      language: null,
      loadedLabel: "",
      fresh: false,
    },
    liveSessions,
  );
}

export function loadedLiveMismatchNote(
  loaded: LoadedExamSessionLike,
  liveSessions: LiveExamSessionLike[],
): string {
  const liveResolved = liveSessions.filter(
    (s) => s.resolved && s.testCenterName && (s.time || s.startAt),
  );
  if (liveResolved.length === 0)
    return `Not resolved — loaded session (${loaded.centreName} · ${loaded.time}) live verify hoi nai. Slip/payment/credit hobe na, Abar try koro.`;
  const liveText = liveResolved
    .slice(0, 3)
    .map(
      (s) =>
        `${s.testCenterName} · ${s.time ?? s.startAt}${
          normalizeSeatCount(s.availableSeats) !== null
            ? ` · ${normalizeSeatCount(s.availableSeats)} seats`
            : ""
        }`,
    )
    .join("; ");
  return `Loaded session live er sathe mile nai — loaded: ${loaded.centreName} · ${loaded.time}; live ekhon: ${liveText}. Live row select koro, na hole Abar try koro. Slip/payment/credit hoi nai.`;
}

/**
 * One session list for Exam Booking: admin-loaded rows + live rows,
 * deduped by exact centre + start time (live row wins, live seats
 * win). Loaded-only rows stay selectable for live verification;
 * live rows follow the existing live/credit selectable rules.
 */
export function mergeLoadedLiveSessions<T extends LiveExamSessionLike>(
  loaded: LoadedExamSessionLike[],
  live: T[],
  date: string,
  creditContext: boolean,
): LoadedLiveDisplaySession<T>[] {
  const usableLoaded = loaded.filter((r) => r.date === date && r.collectedOnly !== true);
  const liveRows = liveExamBookingSessions(live, date);
  const matchedLoadedKeys = new Set<string>();
  const out: LoadedLiveDisplaySession<T>[] = [];

  for (const s of liveRows) {
    const hit = usableLoaded.find(
      (r) =>
        !matchedLoadedKeys.has(r.selectionRef) &&
        matchLoadedSessionToLive(r, [s]) !== null,
    );
    if (hit) matchedLoadedKeys.add(hit.selectionRef);
    out.push({
      id: s.id,
      kind: "live",
      loaded: hit ?? null,
      live: s,
      date,
      time: s.time,
      startAt: s.startAt ?? null,
      testCenterName: s.testCenterName,
      testCenterAddress:
        (s as { testCenterAddress?: string | null }).testCenterAddress ??
        hit?.centreAddress ??
        null,
      testCenterCity:
        (s as { testCenterCity?: string | null }).testCenterCity ??
        hit?.centreCity ??
        null,
      // Live seats only — a drop on the main server must show.
      availableSeats: normalizeSeatCount(s.availableSeats),
      resolved: s.resolved,
      selectable: liveExamSessionSelectable(s, creditContext),
      creditCentreUnknown: isCreditCentreUnknown(s),
      badge: hit
        ? "Live verified"
        : s.resolved
          ? "Resolved"
          : isCreditCentreUnknown(s)
            ? "Credit — centre after Reserve"
            : "Not resolved",
      meta: hit ? loadedSessionAgeLabel(hit) : null,
    });
  }

  for (const r of usableLoaded) {
    if (matchedLoadedKeys.has(r.selectionRef)) continue;
    out.push({
      id: r.selectionRef,
      kind: "loaded",
      loaded: r,
      live: null,
      date: r.date,
      time: r.time,
      startAt: null,
      testCenterName: r.centreName,
      testCenterAddress: r.centreAddress,
      testCenterCity: r.centreCity,
      availableSeats: r.fresh ? normalizeSeatCount(r.availableSeats) : null,
      resolved: false,
      selectable: true,
      creditCentreUnknown: false,
      badge: "Admin loaded — live verify",
      meta: loadedSessionAgeLabel(r),
    });
  }

  return out.sort(
    (a, b) =>
      (sessionStartMinutes(a.time ?? a.startAt) ?? 9999) -
        (sessionStartMinutes(b.time ?? b.startAt) ?? 9999) ||
      (a.testCenterName ?? "").localeCompare(b.testCenterName ?? "") ||
      a.kind.localeCompare(b.kind),
  );
}

// Post-confirm Booking Info sync (2026-12-17): after a card/credit
// booking confirms, the operator lands on the candidate's Booking
// Info page and the main-server dashboard data is polled until the
// exact confirmed reservation appears with its ticket. Pure helpers
// so the match/poll rules are mock-tested; no fake booking is ever
// synthesized while Qiwa dashboard data is delayed.
export interface ConfirmedBookingTarget {
  credentialId: number | null;
  reservationId: string | null;
  bookingId: number | null;
}

export interface BookingInfoCardLike {
  bookingNo: string | null;
  confirmed?: boolean;
  ticketAvailable?: boolean;
}

export const BOOKING_INFO_SYNC_INTERVAL_MS = 3000;
export const BOOKING_INFO_SYNC_TIMEOUT_MS = 180_000;
export const PAYMENT_CONFIRM_POLL_INTERVAL_MS = 5_000;
export const PAYMENT_CONFIRM_TIMEOUT_MS = 180_000;

/**
 * True only when the dashboard list carries the exact confirmed
 * reservation (when its id is known) with a downloadable ticket.
 * An older booking on the same candidate never satisfies the sync
 * for a new reservation id.
 */
export function normalizeReservationId(v: unknown): string {
  const raw = String(v ?? "").trim().replace(/[\s_-]+/g, "");
  if (/^\d+$/.test(raw)) return raw.replace(/^0+(?=\d)/, "");
  const float = raw.match(/^(\d+)\.0+$/);
  return float ? float[1]!.replace(/^0+(?=\d)/, "") : raw;
}

export function bookingInfoHasConfirmedBooking(
  bookings: BookingInfoCardLike[] | undefined,
  reservationId: string | null,
): boolean {
  if (!bookings || bookings.length === 0) return false;
  const usable = bookings.filter(
    (b) => b.ticketAvailable === true && b.confirmed !== false,
  );
  if (reservationId) {
    return usable.some(
      (b) => normalizeReservationId(b.bookingNo) === normalizeReservationId(reservationId),
    );
  }
  return usable.length > 0;
}

/** Poll while the confirmed booking has not appeared, bounded. */
export function bookingInfoSyncShouldPoll(args: {
  bookings: BookingInfoCardLike[] | undefined;
  reservationId: string | null;
  startedAt: number;
  now: number;
}): boolean {
  if (bookingInfoHasConfirmedBooking(args.bookings, args.reservationId))
    return false;
  return args.now - args.startedAt < BOOKING_INFO_SYNC_TIMEOUT_MS;
}

export function bookingInfoSyncDelayed(args: {
  bookings: BookingInfoCardLike[] | undefined;
  reservationId: string | null;
  startedAt: number;
  now: number;
}): boolean {
  return (
    !bookingInfoHasConfirmedBooking(args.bookings, args.reservationId) &&
    args.now - args.startedAt >= BOOKING_INFO_SYNC_TIMEOUT_MS
  );
}


/**
 * Payment/credit confirmation can lag Qiwa's dashboard by a
 * little: HyperPay return, panel check-status and credit apply
 * used to read the state exactly once, so a first "pending"
 * stranded the operator even after Qiwa confirmed. Poll the
 * read-only status until paid/failed or the bounded timeout;
 * only a proven paid state may navigate to Booking Info.
 */
export function paymentConfirmationShouldPoll(args: {
  state: "paid" | "pending" | "failed" | "unknown";
  startedAt: number;
  now: number;
}): boolean {
  if (args.state === "paid" || args.state === "failed") return false;
  return args.now - args.startedAt < PAYMENT_CONFIRM_TIMEOUT_MS;
}

export function paymentConfirmationDelayed(args: {
  state: "paid" | "pending" | "failed" | "unknown";
  startedAt: number;
  now: number;
}): boolean {
  return (
    args.state !== "paid" &&
    args.state !== "failed" &&
    args.now - args.startedAt >= PAYMENT_CONFIRM_TIMEOUT_MS
  );
}

// Pending payment/credit watch survives menu navigation/reload:
// payment can complete while operator is on another page, and
// returning to Exam Booking must resume the status poll and
// redirect to candidate Booking Info on proven paid.
export interface PendingConfirmedWatch extends ConfirmedBookingTarget {
  bookingId: number;
  startedAt: number;
  // Credit watch vs card-payment watch: a credit watch tells the
  // server the credit call was accepted/started, so consumed/0
  // credit + centre proves confirmed without a paid payment row.
  kind?: "credit" | "payment";
}
export const PENDING_CONFIRMED_WATCH_KEY = "veo_pending_confirmed_watch";
export function parsePendingConfirmedWatch(raw: string | null): PendingConfirmedWatch | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<PendingConfirmedWatch>;
    if (!Number.isInteger(v.bookingId) || (v.bookingId as number) <= 0) return null;
    return {
      bookingId: v.bookingId as number,
      credentialId: Number.isInteger(v.credentialId) ? (v.credentialId as number) : null,
      reservationId: v.reservationId ? normalizeReservationId(v.reservationId) : null,
      startedAt: typeof v.startedAt === "number" ? v.startedAt : Date.now(),
      kind: v.kind === "credit" ? "credit" : v.kind === "payment" ? "payment" : undefined,
    };
  } catch { return null; }
}
