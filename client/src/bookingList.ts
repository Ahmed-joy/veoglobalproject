// My Bookings organizing helpers (2026-12-13): filters, sort,
// status-correct buttons, draft age, centre-name fallback, search.
// Pure functions so they can be mock-tested without rendering.

export type BookingFilter = "active" | "drafts" | "cancelled" | "all";

export interface BookingListRow {
  id: number;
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
// automatic step so the operator checks My Bookings first.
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
  source: string;
}

export function isCreditCentreUnknown(
  session: CreditSessionLike,
): boolean {
  return !session.resolved && session.source === "credit_centre_unknown";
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

// Verified Test Centers — 1-Click Direct Reschedule (user's live
// Pacco screenshot 2026-12-13 22:24 +06): previously verified /
// learned sessions (shared exam_sessions DB) shown with centre
// BEFORE the slip is taken, even while reservation credit blocks
// Qiwa's payment-detail centre reveal. Cards are real learned rows
// only — never invented; seats may have changed since learning, so
// the direct-reschedule confirmation says so.
export interface VerifiedCentreCard {
  sessionId: string;
  centerName: string;
  centerAddress: string | null;
  centerCity: string | null;
  date: string;
  time: string;
  availableSeats: number | null;
  language: string | null;
  // verified_import = operator-pasted response; otherwise learned
  // from a real Qiwa reveal. Labelled honestly on the card.
  source?: string | null;
}

export function verifiedCentreCards(
  rows: VerifiedCentreCard[],
  args: { today: string; city: string },
): VerifiedCentreCard[] {
  const city = args.city.trim().toLowerCase();
  const seen = new Set<string>();
  const out: VerifiedCentreCard[] = [];
  for (const row of rows) {
    if (!/^\d+$/.test(row.sessionId)) continue;
    if (!row.centerName || row.centerName === "No Name Found") continue;
    if (!row.date || row.date < args.today) continue;
    if (!row.time) continue;
    if (
      city !== "" &&
      row.centerCity &&
      row.centerCity.trim().toLowerCase() !== city
    )
      continue;
    if (seen.has(row.sessionId)) continue;
    seen.add(row.sessionId);
    out.push({
      ...row,
      availableSeats:
        row.availableSeats !== null && row.availableSeats > 0
          ? row.availableSeats
          : null,
    });
  }
  // Nearest date first, then time — the operator picks the soonest
  // verified centre that suits the candidate.
  return out.sort((a, b) =>
    a.date !== b.date
      ? a.date < b.date
        ? -1
        : 1
      : a.time < b.time
        ? -1
        : a.time > b.time
          ? 1
          : 0,
  );
}

export const VERIFIED_CENTRES_EMPTY =
  "No verified test centres yet for this occupation and city. Auto scan runs by itself across every available date and resolves each date like booking; while reservation credit is available Qiwa refuses the centre reveal, so centres then populate from booking searches on accounts without credit, or paste a verified-centers response with Import verified centres below. Nothing is invented — only centres VEO has actually verified are listed, per date.";

// Auto scan (user direction 2026-12-13 22:35 +06: "auto scan hoye
// show korbe center ta"; expanded 22:38 +06: not just two
// dates — whichever date has a session, its centre shows for that
// date, like the booking system resolves per date): when the
// Verified section loads with occupation + city chosen and the list
// is empty/stale OR some available session date has no verified
// card yet, run the multi-date scan automatically — no button
// click. The scan resolves each missing date through the same
// resolver as booking (DB → scanner → bounded probe+payment reveal
// where Qiwa allows); on a credit-blocked account reveal is
// refused, the scan stops honestly, and learned/imported cards
// still show per date.
export function verifiedMissingDates(
  cards: VerifiedCentreCard[],
  availableDates: string[],
  today: string,
): string[] {
  const covered = new Set(cards.map((c) => c.date));
  return [...new Set(availableDates)]
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= today)
    .filter((d) => !covered.has(d))
    .sort();
}

export function verifiedAutoScanNeeded(
  cards: VerifiedCentreCard[],
  today: string,
  availableDates: string[] = [],
): boolean {
  if (cards.length === 0) return true;
  if (cards.every((c) => c.date <= today)) return true;
  return verifiedMissingDates(cards, availableDates, today).length > 0;
}

// Date chips: every date that has verified sessions, with counts,
// nearest first. Selecting a chip filters cards to that date;
// "All dates" (null) keeps the zip order (all upcoming,
// nearest-first).
export function verifiedDateChips(
  cards: VerifiedCentreCard[],
): { date: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const c of cards) counts.set(c.date, (counts.get(c.date) ?? 0) + 1);
  return [...counts.entries()]
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function filterVerifiedCardsByDate(
  cards: VerifiedCentreCard[],
  selectedDate: string | null,
): VerifiedCentreCard[] {
  if (!selectedDate) return cards;
  return cards.filter((c) => c.date === selectedDate);
}

// Other-candidate centre reveal merge: centres read on a candidate
// without credit are applied to the credit account's session rows
// ONLY on an exact session-id match — never borrowed across
// sessions by date/time. The credit account's kept draft
// reservation id is preserved so Reserve still adopts it.
export interface RevealSessionLike {
  sessionId: string;
  resolved: boolean;
  centerId: string | null;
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
  source: string;
  testCenterId: string | null;
  testCenterName: string | null;
  testCenterAddress: string | null;
  testCenterCity: string | null;
  time: string | null;
  startAt: string | null;
  availableSeats: number | null;
  reservationId?: string | null;
}

export function mergeRevealedSessions<T extends CurrentSessionLike>(
  current: T[],
  revealed: RevealSessionLike[],
): { sessions: T[]; matched: number } {
  const byId = new Map(revealed.map((r) => [r.sessionId, r]));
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
      source: "other_credential_reveal",
      testCenterId: hit.centerId ?? row.testCenterId,
      testCenterName: hit.centerName,
      testCenterAddress: hit.centerAddress ?? row.testCenterAddress,
      testCenterCity: hit.centerCity ?? row.testCenterCity,
      time: hit.examTime ?? row.time,
      startAt: hit.startAt ?? row.startAt,
      availableSeats: hit.availableSeats ?? row.availableSeats,
      reservationId: row.reservationId,
    };
  });
  return { sessions, matched };
}
