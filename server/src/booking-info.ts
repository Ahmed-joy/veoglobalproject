// Candidate SVP Booking Info cards (screenshot layout, 2026-12-15).
// Pure parser for live Qiwa exam_reservations list items — several
// nested shapes are read, missing fields stay null (never invented).
// Main-dashboard bookings are shown like Qiwa's own dashboard
// (2026-12-17 screenshot: Canceled + Completed cards): confirmed/
// booked/scheduled/active statuses show by status and Cancelled
// bookings show with their status. "reserved" and pending rows
// need paid, credit, ticket, certificate or result evidence from
// Qiwa itself (a credit-paid booking can keep paid=false). A bare
// reserved row is an unpaid draft and stays hidden, as do draft,
// pending-unpaid and transaction-history rows.

export interface BookingInfoCard {
  bookingNo: string | null;
  occupation: string | null;
  occupationId: string | null;
  occupationCode: string | null;
  languageCode: string | null;
  status: string | null;
  methodology: string | null;
  online: boolean | null;
  testDate: string | null;
  testTime: string | null;
  availableSeats: number | null;
  testCenter: string | null;
  city: string | null;
  testResult: string | null;
  paid: boolean;
  confirmed: boolean;
  // Qiwa dashboard shows Cancelled cards too (2026-12-17): visible
  // with status, never confirmed, never a certificate; ticket only
  // when Qiwa itself issued one (ticket evidence on the row).
  cancelled: boolean;
  visible: boolean;
  ticketAvailable: boolean;
  // Internal paid-proof evidence: Qiwa itself issued a ticket for
  // THIS reservation (ticket object/id on the row). Distinct from
  // ticketAvailable, which also turns on for confirmed-status
  // cards — a booked/scheduled status alone must never prove
  // payment (free-booking bug 2026-12-19). Stripped before the
  // browser response.
  ticketEvidence: boolean;
  // Pass holei certificate download (user 2026-12-15); failed card
  // e ticket thakbe, certificate na. Server re-verifies the live
  // passed result + active certificate before show_pdf.
  certificateAvailable: boolean;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null;
const str = (v: unknown): string | null => {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
};
const num = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() && Number.isFinite(Number(v)))
    return Number(v);
  return null;
};
const first = (...vals: unknown[]): string | null => {
  for (const v of vals) {
    const s = str(v);
    if (s) return s;
  }
  return null;
};
const title = (s: string | null): string | null =>
  s
    ? s
        .replace(/[_-]+/g, " ")
        .trim()
        .replace(/\b\w/g, (c) => c.toUpperCase())
    : null;
const normStatus = (s: string | null): string =>
  (s ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

// Qiwa reservation ids arrive as numbers, numeric strings, and
// occasionally zero-padded / float-formatted strings depending on
// which endpoint produced them. Every local-row, dashboard-card,
// payment-row and expected-reservation comparison must use this
// one normalized form or a paid booking can exist under
// "06612051" locally while the dashboard card is "6612051".
export function normalizeReservationId(v: unknown): string | null {
  const raw = str(v);
  if (!raw) return null;
  const compact = raw.replace(/[\s_-]+/g, "");
  if (/^\d+$/.test(compact)) return compact.replace(/^0+(?=\d)/, "");
  const float = compact.match(/^(\d+)\.0+$/);
  if (float) return float[1]!.replace(/^0+(?=\d)/, "");
  return raw;
}

export const normalizeCandidateEmail = (v: unknown): string =>
  (str(v) ?? "").trim().toLowerCase();
export const normalizeCandidatePassport = (v: unknown): string =>
  (str(v) ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

// A candidate can be deleted and re-logged-in (new credential id,
// local booking credential_id set null by FK) or saved twice with
// email-case variants. Identity is therefore email/passport, not
// only the credential row id.
export function candidateIdentityMatches(
  a: { email?: unknown; passportNo?: unknown },
  b: { email?: unknown; passportNo?: unknown },
): boolean {
  const emailA = normalizeCandidateEmail(a.email);
  const emailB = normalizeCandidateEmail(b.email);
  if (emailA && emailB && emailA === emailB) return true;
  const passA = normalizeCandidatePassport(a.passportNo);
  const passB = normalizeCandidatePassport(b.passportNo);
  return Boolean(passA && passB && passA === passB);
}

// Reservation rows out of a dashboard list response, every wrapper
// shape Qiwa/PACC uses. The old reader only accepted
// {exam_reservations:[...]}; a {data:[...]} or nested-data answer
// silently became an empty dashboard.
export function bookingInfoListItems(data: unknown): Obj[] {
  if (Array.isArray(data))
    return data.map(obj).filter((o): o is Obj => o !== null);
  const root = obj(data);
  if (!root) return [];
  const nested = obj(root.data);
  const list =
    root.exam_reservations ??
    root.reservations ??
    nested?.exam_reservations ??
    nested?.reservations ??
    root.data;
  if (!Array.isArray(list)) return [];
  return list.map(obj).filter((o): o is Obj => o !== null);
}

export interface BookingInfoPagination {
  count: number | null;
  pages: number | null;
  current: number;
}

// Pagination block in every key spelling seen across PACC,
// including meta-wrapped blocks.
export function bookingInfoPaginationState(
  data: unknown,
  fallbackPage: number,
): BookingInfoPagination {
  const root = obj(data);
  const nested = obj(root?.data);
  const meta = obj(root?.meta) ?? obj(nested?.meta);
  const pagination =
    obj(root?.pagination) ??
    obj(nested?.pagination) ??
    obj(meta?.pagination) ??
    meta;
  return {
    count:
      num(pagination?.count) ??
      num(pagination?.total) ??
      num(pagination?.total_count) ??
      num(root?.total) ??
      num(root?.total_count),
    pages:
      num(pagination?.pages) ??
      num(pagination?.total_pages) ??
      num(pagination?.last_page) ??
      num(root?.total_pages) ??
      num(root?.last_page),
    current:
      num(pagination?.current) ??
      num(pagination?.current_page) ??
      num(pagination?.page) ??
      fallbackPage,
  };
}

// Next dashboard page to read, or null when the list is proven
// complete. Qiwa can cap per_page below the requested 100, so a
// short page is NOT proof of the last page (that hid newer
// bookings sitting on page 2+). Metadata wins when present;
// without it, keep reading until an empty or all-repeat page.
export function bookingInfoNextPage(args: {
  page: number;
  pageItemCount: number;
  newItemCount: number;
  collectedCount: number;
  pagination: BookingInfoPagination;
  maxPages?: number;
}): number | null {
  const maxPages = args.maxPages ?? 20;
  if (args.page >= maxPages) return null;
  if (args.pageItemCount === 0 || args.newItemCount === 0) return null;
  if (args.pagination.pages !== null)
    return args.pagination.current < args.pagination.pages
      ? args.page + 1
      : null;
  if (args.pagination.count !== null)
    return args.collectedCount < args.pagination.count
      ? args.page + 1
      : null;
  return args.page + 1;
}

// Name/city values arrive as a plain string or a localized /
// nested object ({name}, {english_name}, {en}, {city:{name}}...),
// same shapes centre-search tpNameValue reads.
function nameValue(v: unknown): string | null {
  const direct = str(v);
  if (direct) return direct;
  const o = obj(v);
  if (!o) return null;
  return (
    str(o.name) ??
    str(o.english_name) ??
    str(o.title) ??
    str(o.label) ??
    str(o.display_name) ??
    str(o.en) ??
    str(o.name_en) ??
    nameValue(o.data) ??
    nameValue(o.attributes)
  );
}
const firstName = (...vals: unknown[]): string | null => {
  for (const v of vals) {
    const s = nameValue(v);
    if (s) return s;
  }
  return null;
};
const validCentreName = (s: string | null): string | null =>
  s &&
  !/^(unknown|no name found|n\/a|test center unknown|test centre unknown|pending auto-reserve|-+)$/i.test(
    s.trim(),
  )
    ? s.trim()
    : null;

// Every centre-bearing object on a holder, unwrapped
// ({test_center:{data:{name}}}, {test_centre:{...}}, site/...).
// A holder can carry an EMPTY or city-only test_center while the
// real centre sits on another holder (zip reads
// res.test_center ?? exam_session.test_center) — collect them all
// and pick the first real name/city across every candidate,
// never just the first object.
function centreCandidates(holders: Obj[]): Obj[] {
  const out: Obj[] = [];
  for (const h of holders) {
    for (const key of ["test_center", "test_centre", "centre", "center", "site", "location", "venue"]) {
      const raw = obj(h[key]);
      if (!raw) continue;
      const unwrapped =
        obj(raw.test_center) ??
        obj(raw.test_centre) ??
        obj(raw.centre) ??
        obj(raw.center) ??
        obj(raw.data) ??
        obj(raw.attributes) ??
        raw;
      out.push(unwrapped);
      if (unwrapped !== raw) out.push(raw);
    }
  }
  return out;
}

function fmtTime(v: string | null): string | null {
  if (!v) return null;
  const bare = v.match(/^(\d{1,2}):(\d{2})/);
  if (bare && !v.includes("T") && !v.includes(" "))
    return `${bare[1]!.padStart(2, "0")}:${bare[2]}`;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function parseBookingInfoItem(item: unknown): BookingInfoCard {
  const root = obj(item) ?? {};
  const dataObj = obj(root.data) ?? {};
  const reservation = obj(root.reservation) ?? obj(dataObj.reservation) ?? obj(root.data) ?? root;
  const ticketEarly =
    obj(reservation.ticket) ?? obj(root.ticket) ?? obj(dataObj.ticket) ?? {};
  const session =
    obj(reservation.exam_session) ??
    obj(root.exam_session) ??
    obj(dataObj.exam_session) ??
    obj(ticketEarly.exam_session) ??
    obj(obj(reservation.data)?.exam_session) ??
    {};
  const occupation =
    obj(reservation.occupation) ??
    obj(session.occupation) ??
    obj(root.occupation) ??
    {};
  const category =
    obj(occupation.category) ?? obj(session.category) ?? obj(reservation.category) ?? {};
  // Zip order: reservation centre first, then session — merged
  // across every holder so an empty/city-only object on one
  // holder never hides the named centre on another.
  const centreHolders = [reservation, session, root, dataObj, ticketEarly];
  const centres = centreCandidates(centreHolders);
  const resultObj =
    obj(reservation.test_result) ??
    obj(reservation.exam_result) ??
    obj(reservation.result) ??
    {};

  const methodologyRaw = first(
    reservation.methodology,
    session.methodology,
    reservation.methodology_type,
    session.methodology_type,
    category.methodology,
  );
  const methodology =
    methodologyRaw && /in[_ -]?person|direct/i.test(methodologyRaw)
      ? "Direct Assessment"
      : title(methodologyRaw);
  const onlineRaw =
    reservation.is_online ?? reservation.online ?? session.is_online ?? session.online;
  const online =
    typeof onlineRaw === "boolean"
      ? onlineRaw
      : typeof onlineRaw === "string"
        ? /^(yes|true|online)$/i.test(onlineRaw.trim())
          ? true
          : /^(no|false)$/i.test(onlineRaw.trim())
            ? false
            : null
        : methodologyRaw && /online/i.test(methodologyRaw)
          ? true
          : methodology
            ? false
            : null;

  const startAt = first(
    session.start_at_in_tc_time_zone,
    session.start_at_in_browser_time_zone,
    session.start_at,
    reservation.start_at,
  );
  const endAt = first(
    session.end_at_in_tc_time_zone,
    session.end_at_in_browser_time_zone,
    session.end_at,
    reservation.end_at,
  );
  const dateRaw = first(
    session.start_date_in_tc_time_zone,
    session.start_date_in_browser_time_zone,
    session.start_date,
    session.exam_date,
    session.test_date,
    session.date,
    reservation.exam_date,
    reservation.test_date,
    reservation.date,
    startAt?.slice(0, 10),
  );
  const startTime = fmtTime(
    first(session.start_time_in_tc_time_zone, session.start_time, session.test_time, startAt),
  );
  let endTime = fmtTime(first(session.end_time_in_tc_time_zone, session.end_time, endAt));
  if (!endTime && startAt && num(session.duration) !== null) {
    const d = new Date(startAt);
    if (!Number.isNaN(d.getTime())) {
      const mins = Math.round((num(session.duration) ?? 0) / 60) || num(session.duration) || 0;
      endTime = fmtTime(new Date(d.getTime() + mins * 60_000).toISOString());
    }
  }

  const passed =
    reservation.passed ?? reservation.is_passed ?? resultObj.passed ?? resultObj.is_passed;
  const examResultObj =
    obj(reservation.examination_result) ?? obj(root.examination_result) ?? {};
  const testResult =
    title(
      first(
        typeof reservation.test_result === "string" ? reservation.test_result : null,
        typeof reservation.exam_result === "string" ? reservation.exam_result : null,
        typeof reservation.final_result === "string" ? reservation.final_result : null,
        typeof root.final_result === "string" ? root.final_result : null,
        typeof reservation.result === "string" ? reservation.result : null,
        reservation.result_status,
        resultObj.status,
        resultObj.name,
        resultObj.result,
        examResultObj.result,
        examResultObj.status,
      ),
    ) ??
    (passed === true ? "Passed" : passed === false ? "Failed" : "No Result");

  const statusRaw = normStatus(
    first(
      reservation.reservation_status,
      reservation.status,
      reservation.booking_status,
      reservation.state,
      root.reservation_status,
      root.status,
      root.booking_status,
      dataObj.reservation_status,
      dataObj.status,
    ),
  );
  const truthy = (v: unknown): boolean =>
    v === true ||
    v === 1 ||
    (typeof v === "string" &&
      /^(true|yes|1|paid|issued|available)$/i.test(v.trim()));
  // Payment evidence can ride on the reservation, a payment object,
  // or a payments/transactions array. Credit-paid bookings keep
  // paid=false, so credit fields/statuses count as paid evidence.
  const paymentObjs = [
    obj(reservation.payment),
    obj(root.payment),
    obj(dataObj.payment),
    ...arr(reservation.payments).map(obj),
    ...arr(root.payments).map(obj),
    ...arr(reservation.transactions).map(obj),
    ...arr(root.transactions).map(obj),
  ].filter((o): o is Obj => o !== null);
  const paidPaymentStatuses = new Set([
    "successful", "success", "paid", "completed", "complete",
    "credit_applied",
    "paid_by_credit", "paid_with_credit", "credit_used",
    "reservation_credit_used", "settled", "captured",
  ]);
  const paymentStatuses = [
    reservation.payment_status,
    reservation.transaction_status,
    root.payment_status,
    root.transaction_status,
    dataObj.payment_status,
    ...paymentObjs.flatMap((p) => [
      p.transaction_status, p.payment_status, p.status, p.state,
    ]),
  ].map((v) => normStatus(str(v)));
  const creditEvidence = Boolean(
    first(
      reservation.reservation_credit_id,
      reservation.credit_id,
      reservation.applied_credit_id,
      reservation.credit_applied_at,
      root.reservation_credit_id,
      root.credit_id,
      root.applied_credit_id,
      root.credit_applied_at,
      ...paymentObjs.flatMap((p) => [
        p.reservation_credit_id, p.credit_id, p.applied_credit_id,
        p.credit_applied_at,
      ]),
    ),
  ) ||
    truthy(reservation.credit_used) ||
    truthy(reservation.reservation_credit_used) ||
    truthy(reservation.used_reservation_credit) ||
    truthy(root.credit_used) ||
    truthy(root.reservation_credit_used) ||
    // A credit payment METHOD alone proves nothing: a checkout /
    // credit-apply attempt row can carry the method with a
    // pending or empty status before any credit is consumed.
    // Explicit credit_applied/credit_used statuses count via
    // paidPaymentStatuses below.
    false;
  const ticketObjs = [
    obj(reservation.ticket),
    obj(root.ticket),
    obj(dataObj.ticket),
    obj(ticketEarly),
    ...arr(reservation.tickets).map(obj),
    ...arr(root.tickets).map(obj),
  ].filter((o): o is Obj => o !== null);
  const ticketObjectIssued = ticketObjs.some((t) => {
    if (Object.keys(t).length === 0) return false;
    const status = normStatus(first(t.status, t.state));
    if (/pending|cancel|withdraw|expired|rejected|draft|unpaid/.test(status))
      return false;
    return Boolean(
      first(
        t.id, t.ticket_id, t.ticket_number, t.ticket_no, t.number,
        t.code, t.ticket_code, t.url, t.ticket_url, t.pdf_url,
        t.issued_at, t.created_at,
      ),
    );
  });
  const certificateObj =
    obj(reservation.certificate) ?? obj(root.certificate) ?? {};
  const hasTicketEvidence =
    ticketObjectIssued ||
    truthy(reservation.has_ticket) ||
    truthy(reservation.ticket_available) ||
    truthy(reservation.ticket_issued) ||
    truthy(root.has_ticket) ||
    truthy(root.ticket_available) ||
    truthy(root.ticket_issued) ||
    Boolean(
      first(
        reservation.ticket_id,
        reservation.ticket_number,
        reservation.ticket_no,
        reservation.ticket_code,
        reservation.ticket_url,
        reservation.slip_id,
        reservation.slip_number,
        root.ticket_id,
        root.ticket_number,
        root.ticket_no,
        root.ticket_code,
        root.ticket_url,
        root.slip_id,
        root.slip_number,
      ),
    );
  const hasTicket =
    ticketObjectIssued ||
    truthy(reservation.has_ticket) ||
    truthy(reservation.ticket_available) ||
    truthy(reservation.ticket_issued) ||
    truthy(root.has_ticket) ||
    truthy(root.ticket_available) ||
    truthy(root.ticket_issued) ||
    Boolean(
      first(
        reservation.ticket_id,
        reservation.ticket_number,
        reservation.ticket_no,
        reservation.ticket_code,
        reservation.ticket_url,
        reservation.slip_id,
        reservation.slip_number,
        root.ticket_id,
        root.ticket_number,
        root.ticket_no,
        root.ticket_code,
        root.ticket_url,
        root.slip_id,
        root.slip_number,
        certificateObj.certificate_number,
        certificateObj.id,
      ),
    );
  const hasResult =
    /^(passed|failed|pass|fail)$/i.test(testResult) ||
    passed === true ||
    passed === false ||
    num(examResultObj.total_score) !== null;
  const paid =
    truthy(reservation.paid) ||
    truthy(reservation.is_paid) ||
    truthy(reservation.payment_paid) ||
    truthy(reservation.payment_completed) ||
    truthy(reservation.is_payment_completed) ||
    truthy(reservation.has_paid) ||
    truthy(root.paid) ||
    truthy(root.is_paid) ||
    truthy(root.payment_paid) ||
    truthy(root.payment_completed) ||
    (num(reservation.amount_paid) ?? 0) > 0 ||
    (num(reservation.paid_amount) ?? 0) > 0 ||
    (num(root.amount_paid) ?? 0) > 0 ||
    (num(root.paid_amount) ?? 0) > 0 ||
    Boolean(
      first(
        reservation.paid_at,
        reservation.payment_completed_at,
        reservation.payment_date,
        root.paid_at,
        root.payment_completed_at,
        root.payment_date,
        ...paymentObjs.flatMap((p) => [
          p.paid_at, p.payment_completed_at, p.payment_date,
        ]),
      ),
    ) ||
    paymentStatuses.some((s) => paidPaymentStatuses.has(s)) ||
    creditEvidence;
  // Hard-hide only rows Qiwa dashboard does not list as bookings.
  // Cancelled is NOT hidden: Qiwa shows Canceled cards (2026-12-17
  // screenshot), so they show here too — visible, not confirmed.
  // "failed" as a reservation status is a completed exam result on
  // the dashboard, not a failed payment, so it never hides a card.
  const cancelled = /cancel/.test(statusRaw);
  const hardHidden =
    cancelled ||
    /withdraw|expired|rejected|draft|void|refunded/.test(statusRaw);
  // Confirmed/booked/scheduled/active are confirmed dashboard
  // states by themselves. Bare "reserved" is also Qiwa's unpaid
  // draft state, so reserved/pending still need paid/credit/
  // ticket/result evidence.
  const confirmedStatus = [
    "confirmed", "booked", "scheduled", "active", "upcoming",
    "approved", "issued", "ticket_issued", "awaiting_exam",
    "exam_scheduled", "reservation_confirmed", "booking_confirmed",
    "paid",
  ].includes(statusRaw);
  const completedStatus = [
    "completed", "complete", "passed", "failed", "attended",
    "exam_completed", "result_published",
  ].includes(statusRaw);
  const confirmed =
    !hardHidden &&
    (completedStatus ||
      hasResult ||
      confirmedStatus ||
      // Reserved/pending only shows with hard paid/credit/ticket
      // evidence (a paid booking whose status has not flipped
      // yet); bare reserved drafts and pending-unpaid rows hide.
      ((paid || hasTicket) && !/unpaid/.test(statusRaw)));
  const bookingNo = normalizeReservationId(first(
    reservation.id,
    reservation.reservation_id,
    reservation.exam_reservation_id,
    root.id,
    root.reservation_id,
    root.exam_reservation_id,
    dataObj.id,
    dataObj.reservation_id,
    dataObj.exam_reservation_id,
  ));

  return {
    bookingNo,
    occupation: first(
      occupation.english_name,
      occupation.name,
      occupation.text,
      occupation.title,
      reservation.occupation_name,
      session.occupation_name,
      typeof reservation.occupation === "string" ? reservation.occupation : null,
    ),
    occupationId: first(occupation.id, reservation.occupation_id, session.occupation_id),
    occupationCode: first(
      occupation.occupation_key,
      occupation.code,
      occupation.occupation_code,
      reservation.occupation_code,
      reservation.occupation_key,
      session.occupation_code,
    ),
    languageCode: first(
      reservation.language_code,
      reservation.exam_language,
      session.language_code,
      session.exam_language,
      root.language_code,
    ),
    status: title(statusRaw || null),
    methodology,
    online,
    testDate: dateRaw ? dateRaw.slice(0, 10) : null,
    testTime: startTime ? (endTime ? `${startTime} - ${endTime}` : startTime) : null,
    availableSeats:
      num(session.available_seats) ??
      num(session.seats) ??
      num(session.remaining_seats) ??
      num(reservation.available_seats),
    testCenter: [
        ...centreHolders.flatMap((h) => [h.test_center, h.test_centre, h.centre, h.center, h.site]),
        // Named centre object on any holder (empty/city-only
        // objects are skipped by validCentreName/firstName order:
        // every candidate is tried, not just the first object).
        ...centres.flatMap((c) => [
          c.name, c.english_name, c.test_center_name, c.test_centre_name,
          c.centre_name, c.center_name, c.site_name, c.title, c.label,
          c.display_name,
        ]),
        // Flat fields on session/reservation/root/ticket.
        ...centreHolders.flatMap((h) => [
          h.test_center_name, h.test_centre_name, h.centre_name,
          h.center_name, h.site_name, h.venue_name, h.location_name,
        ]),
      ]
        .map(nameValue)
        .map(validCentreName)
        .find((v): v is string => Boolean(v)) ?? null,
    // Search city first: a Cumilla booking can sit in a Brahmanbaria
    // centre, and the card City stays Cumilla (screenshot). Only
    // when no search city was sent does the centre's own city
    // (incl. address locality) fill the card — never invented.
    city: firstName(
      reservation.city,
      session.city,
      reservation.search_city,
      session.search_city,
      root.city,
      ...centres.flatMap((c) => [
        c.city, c.test_center_city, c.test_centre_city, c.city_name,
      ]),
      // Address locality only after every real city field, so a
      // locality (Kotbari) never beats the centre city (Cumilla).
      ...centres.flatMap((c) => [
        obj(c.address)?.city, obj(c.address)?.locality, obj(c.address)?.name,
      ]),
      ...centreHolders.flatMap((h) => [
        h.test_center_city, h.test_centre_city, h.site_city, h.city_name,
      ]),
    ),
    testResult,
    paid,
    confirmed,
    cancelled,
    visible: confirmed || cancelled,
    ticketEvidence: hasTicketEvidence,
    ticketAvailable:
      Boolean(bookingNo) && (confirmed || (cancelled && hasTicketEvidence)),
    certificateAvailable:
      confirmed && Boolean(bookingNo) && /^pass(ed)?$/i.test(testResult),
  };
}

// Fill only the fields the list item did not carry from a
// read-only detail/ticket read of the SAME reservation. Existing
// dashboard values always win; nothing is borrowed from another
// booking/date/city.
export function mergeBookingInfoCard(
  base: BookingInfoCard,
  extra: BookingInfoCard,
): BookingInfoCard {
  const baseStatus = normStatus(base.status);
  const extraStatus = normStatus(extra.status);
  const weakStatus = ["", "reserved", "pending", "pending_payment", "unpaid"];
  const merged: BookingInfoCard = {
    ...base,
    bookingNo: base.bookingNo ?? extra.bookingNo,
    occupation: base.occupation ?? extra.occupation,
    occupationId: base.occupationId ?? extra.occupationId,
    occupationCode: base.occupationCode ?? extra.occupationCode,
    languageCode: base.languageCode ?? extra.languageCode,
    // A detail read can carry the flipped confirmed/completed
    // status while the list row still says reserved/pending.
    status:
      weakStatus.includes(baseStatus) && extraStatus
        ? extra.status
        : base.status ?? extra.status,
    methodology: base.methodology ?? extra.methodology,
    online: base.online ?? extra.online,
    testDate: base.testDate ?? extra.testDate,
    testTime: base.testTime ?? extra.testTime,
    availableSeats: base.availableSeats ?? extra.availableSeats,
    testCenter: base.testCenter ?? extra.testCenter,
    city: base.city ?? extra.city,
    testResult:
      base.testResult && base.testResult !== "No Result"
        ? base.testResult
        : extra.testResult,
    paid: base.paid || extra.paid,
    ticketEvidence: base.ticketEvidence || extra.ticketEvidence,
    confirmed: false,
    cancelled: base.cancelled || extra.cancelled,
    visible: false,
    ticketAvailable: false,
    certificateAvailable: false,
  };
  // A cancelled copy is the truth for the same reservation: it
  // wins over a stale confirmed copy, keeps its status, and only
  // carries a ticket when the cancelled copy itself had Qiwa
  // ticket evidence. Certificate never shows on cancelled.
  if (merged.cancelled) {
    merged.status = base.cancelled ? base.status : extra.status;
    merged.ticketAvailable = Boolean(
      merged.bookingNo &&
        ((base.cancelled && base.ticketAvailable) ||
          (extra.cancelled && extra.ticketAvailable)),
    );
  } else {
    merged.confirmed = base.confirmed || extra.confirmed;
    merged.ticketAvailable = merged.confirmed && Boolean(merged.bookingNo);
    merged.certificateAvailable =
      merged.confirmed &&
      Boolean(merged.bookingNo) &&
      /^pass(ed)?$/i.test(merged.testResult ?? "");
  }
  merged.visible = merged.confirmed || merged.cancelled;
  return merged;
}

// Dashboard-visible cards: confirmed/completed plus Cancelled
// (Qiwa dashboard parity). Draft/pending-unpaid stay hidden.
export function filterVisibleBookingInfoCards(
  cards: BookingInfoCard[],
): BookingInfoCard[] {
  return cards.filter((c) => c.visible);
}

// Back-compat name; now returns every dashboard-visible card.
export const filterConfirmedBookingInfoCards = filterVisibleBookingInfoCards;

// Newest booking first: reservation id is creation order, so a
// just-confirmed booking leads even when its test date is earlier
// than an older completed booking's date.
export function sortBookingInfoCards(cards: BookingInfoCard[]): BookingInfoCard[] {
  return [...cards].sort((a, b) => {
    const byBooking = (Number(b.bookingNo) || 0) - (Number(a.bookingNo) || 0);
    if (byBooking) return byBooking;
    return (b.testDate ?? "").localeCompare(a.testDate ?? "");
  });
}

// Same reservation can repeat across pages or wrapper shapes;
// merge duplicates so the richest copy wins and no card doubles.
export function dedupeBookingInfoCards(
  cards: BookingInfoCard[],
): BookingInfoCard[] {
  const byNo = new Map<string, BookingInfoCard>();
  const anonymous: BookingInfoCard[] = [];
  for (const card of cards) {
    if (!card.bookingNo) {
      anonymous.push(card);
      continue;
    }
    const existing = byNo.get(card.bookingNo);
    byNo.set(
      card.bookingNo,
      existing ? mergeBookingInfoCard(existing, card) : card,
    );
  }
  return [...byNo.values(), ...anonymous];
}

// A list row that is not confirmed yet but could become visible
// with detail/payment evidence: reserved/pending/active states
// only. Draft/cancelled/withdrawn/expired rows never enrich.
export function bookingInfoNeedsEvidenceCheck(
  card: BookingInfoCard,
): boolean {
  if (card.confirmed || !card.bookingNo) return false;
  const status = normStatus(card.status);
  if (/cancel|withdraw|expired|rejected|draft|void|refunded/.test(status))
    return false;
  return [
    "", "reserved", "pending", "pending_payment", "unpaid",
    "active", "upcoming", "approved",
  ].includes(status);
}

// Reservation ids with successful/credit payment evidence in a
// payments list read. Used only to un-hide the matching dashboard
// card — payment/transaction rows themselves never become cards.
export function bookingInfoPaidReservationIds(data: unknown): Set<string> {
  const root = obj(data);
  const nested = obj(root?.data);
  const list = Array.isArray(data)
    ? data
    : arr(root?.payments).length
      ? arr(root?.payments)
      : arr(nested?.payments).length
        ? arr(nested?.payments)
        : arr(root?.data);
  const paidStatuses = new Set([
    "successful", "success", "paid", "completed", "complete",
    "credit_applied",
    "paid_by_credit", "paid_with_credit", "credit_used",
    "reservation_credit_used", "settled", "captured",
  ]);
  const out = new Set<string>();
  for (const raw of list) {
    const payment = obj(raw);
    if (!payment) continue;
    const reservation =
      obj(payment.reservation) ??
      obj(payment.exam_reservation) ??
      obj(obj(payment.data)?.reservation) ??
      {};
    const reservationId = normalizeReservationId(first(
      reservation.id,
      reservation.reservation_id,
      reservation.exam_reservation_id,
      payment.reservation_id,
      payment.exam_reservation_id,
      payment.payable_id,
    ));
    if (!reservationId) continue;
    const statuses = [
      payment.transaction_status,
      payment.payment_status,
      payment.status,
      payment.state,
      reservation.payment_status,
    ].map((v) => normStatus(str(v)));
    const reservationStatus = normStatus(
      first(reservation.reservation_status, reservation.status),
    );
    const paidEvidence =
      statuses.some((s) => paidStatuses.has(s)) ||
      payment.paid === true ||
      reservation.paid === true ||
      Boolean(
        first(
          payment.paid_at, payment.payment_completed_at,
          payment.credit_applied_at, payment.reservation_credit_id,
          payment.credit_id,
        ),
      ) ||
      // Credit method alone / booked-scheduled status alone is
      // not payment proof (free-booking bug 2026-12-19): only an
      // explicit paid/credit-applied status, paid flag, paid_at,
      // credit id, or a paid/completed reservation counts.
      ["paid", "completed"].includes(
        reservationStatus,
      );
    if (paidEvidence) out.add(reservationId);
  }
  return out;
}

// Apply live payment/credit evidence to the matching dashboard
// card. Cancelled/hard-hidden rows never become confirmed even
// with a payment row (a cancelled card stays visible as-is).
export function applyBookingInfoPaidEvidence(
  card: BookingInfoCard,
): BookingInfoCard {
  const status = normStatus(card.status);
  if (/cancel|withdraw|expired|rejected|draft|void|refunded/.test(status))
    return card;
  const confirmed = Boolean(card.bookingNo);
  return {
    ...card,
    paid: true,
    confirmed,
    visible: confirmed || card.cancelled,
    ticketAvailable: confirmed,
    certificateAvailable:
      confirmed && /^pass(ed)?$/i.test(card.testResult ?? ""),
  };
}

// Payment state for one reservation from a payments-list read.
// A reservation can carry several payment attempts (centre-reveal
// checkout, failed card, then the successful one): scan EVERY
// matching row and let a proven paid/credit row win. The old
// first-match read could stop on a pending/failed attempt and
// report "pending" forever after Qiwa had confirmed payment.
export interface BookingPaymentState {
  state: "paid" | "pending" | "failed" | "unknown";
  found: boolean;
  paymentId: string | null;
  amount: number | null;
  transactionStatus: string | null;
  reservationStatus: string | null;
  paid: boolean | null;
}

export function bookingPaymentStateFromPayments(
  data: unknown,
  reservationId: string,
): BookingPaymentState {
  const root = obj(data);
  const nested = obj(root?.data);
  const list = Array.isArray(data)
    ? data
    : arr(root?.payments).length
      ? arr(root?.payments)
      : arr(nested?.payments).length
        ? arr(nested?.payments)
        : arr(root?.data);
  const paidStatuses = new Set([
    "successful", "success", "paid", "completed", "complete",
    "credit_applied",
    "paid_by_credit", "paid_with_credit", "credit_used",
    "reservation_credit_used", "settled", "captured",
  ]);
  let best: BookingPaymentState = {
    state: "unknown",
    found: false,
    paymentId: null,
    amount: null,
    transactionStatus: null,
    reservationStatus: null,
    paid: null,
  };
  const rank = { unknown: 0, failed: 1, pending: 2, paid: 3 } as const;
  for (const raw of list) {
    const payment = obj(raw);
    if (!payment) continue;
    const reservation =
      obj(payment.reservation) ??
      obj(payment.exam_reservation) ??
      obj(obj(payment.data)?.reservation) ??
      {};
    const resId = normalizeReservationId(first(
      reservation.id,
      reservation.reservation_id,
      reservation.exam_reservation_id,
      payment.reservation_id,
      payment.exam_reservation_id,
      payment.payable_id,
    ));
    if (resId !== normalizeReservationId(reservationId)) continue;
    const transactionStatus = first(
      payment.transaction_status,
      payment.payment_status,
      payment.status,
      payment.state,
    );
    const statuses = [
      payment.transaction_status,
      payment.payment_status,
      payment.status,
      payment.state,
      reservation.payment_status,
    ].map((v) => normStatus(str(v)));
    const reservationStatus = first(
      reservation.reservation_status,
      reservation.status,
    );
    const paidEvidence =
      statuses.some((s) => paidStatuses.has(s)) ||
      payment.paid === true ||
      reservation.paid === true ||
      Boolean(
        first(
          payment.paid_at, payment.payment_completed_at,
          payment.credit_applied_at, payment.reservation_credit_id,
          payment.credit_id,
        ),
      ) ||
      ["paid", "completed"].includes(
        normStatus(reservationStatus),
      );
    const state: BookingPaymentState["state"] = paidEvidence
      ? "paid"
      : statuses.some((s) =>
            ["failed", "declined", "error", "cancelled", "canceled"].includes(s),
          )
        ? "failed"
        : "pending";
    const candidate: BookingPaymentState = {
      state,
      found: true,
      paymentId: first(payment.id),
      amount: num(payment.amount),
      transactionStatus,
      reservationStatus,
      paid:
        state === "paid"
          ? true
          : typeof reservation.paid === "boolean"
            ? reservation.paid
            : null,
    };
    if (rank[candidate.state] > rank[best.state]) best = candidate;
    if (best.state === "paid") break;
  }
  return best;
}

// Local VEO booking row reconciliation (2026-12-19 live bug:
// booking confirmed on Qiwa, but balance not deducted and the
// candidate SVP Booking Info card/ticket never appeared). The
// confirm watcher can be stranded before it starts — e.g. Only
// AppPayment disabled in the Price List blocked payment-init, so
// no watcher ever polled — or the operator closed the page /
// opened Booking Info manually without an expectedReservationId.
// Booking Info therefore reconciles the operator's own local
// exam_bookings rows for this candidate: a proven-paid local row
// (recorded paid, or live payment-state proof for a pending row)
// charges the SVP Reservation fee once and shows its card even
// while the Qiwa dashboard list still lags. Only rows the caller
// has proven paid may be passed here; a bare pending/draft row
// never becomes a card through this helper.
export interface LocalBookingInfoRow {
  bookingId: string;
  occupation: string | null;
  city: string | null;
  availableDate: string | null;
  examTime: string | null;
  availableSeats: number | null;
  testCenterName: string | null;
  testCenterAddress: string | null;
  testCenterCity: string | null;
  updatedAt?: Date | number | string | null;
}

export function localProvenBookingInfoCard(
  row: LocalBookingInfoRow,
  now: number = Date.now(),
): BookingInfoCard {
  const card = parseBookingInfoItem({
    id: row.bookingId,
    reservation_status: "confirmed",
    paid: true,
    methodology: "in_person",
    occupation_id: row.occupation,
    city: row.city,
    exam_session: {
      exam_date: row.availableDate,
      start_time: row.examTime,
      // Seat freshness (2026-12-19): a load-time seat count must
      // not pose as live. Only a row touched within the freshness
      // window carries its seats; older rows show seats unknown
      // until a live Qiwa read replaces this card.
      available_seats:
        row.updatedAt !== null &&
        row.updatedAt !== undefined &&
        now - new Date(row.updatedAt).getTime() <= 30 * 60 * 1000
          ? row.availableSeats
          : null,
      test_center: {
        name: row.testCenterName,
        address: row.testCenterAddress,
        city: row.testCenterCity,
      },
    },
  });
  // Paid is proven (recorded paid or live payment-state proof),
  // so the Download Ticket button shows: the ticket action itself
  // re-verifies live on Qiwa before returning the PDF. The old
  // ticketAvailable=false kept polling forever with no download
  // button when the dashboard list lagged.
  card.ticketAvailable = true;
  return card;
}

// Credit-apply proof (2026-12-19 live bug): Qiwa accepted the
// reservation credit, the credit balance dropped to 0 and the
// reservation detail named the centre, yet the payments list
// never flipped to paid — the watcher polled forever, no redirect
// to candidate Booking Info, and the card/ticket never showed.
// Credit used IS booking done: an accepted credit-use call whose
// credit is consumed (balance fell, or is now 0) for a named
// reservation at a named centre is proven confirmed, without any
// card payment. A bare pending row, an unconsumed credit, or a
// centre-less reservation still proves nothing.
export function creditApplyProvenConfirmed(args: {
  accepted: boolean;
  creditsBefore: number | null;
  creditsAfter: number | null;
  reservationId: string | null;
  centreName: string | null;
  cancelled?: boolean;
}): boolean {
  if (!args.accepted || args.cancelled) return false;
  if (!normalizeReservationId(args.reservationId)) return false;
  if (!validCentreName(args.centreName)) return false;
  if (args.creditsAfter === null) return false;
  // Consumption must be real: a known balance must DROP. A
  // candidate who already had 0 credits (before 0, after 0) has
  // consumed nothing — the old after===0 clause proved a free
  // booking for any started/hint credit watch on a zero-credit
  // account. Only when the pre-apply balance could not be read
  // does an accepted credit-use call ending at 0 count (the
  // caller passes accepted only for a real 2xx credit-use call
  // or its durable accepted marker, never a client hint).
  if (args.creditsBefore !== null)
    return args.creditsAfter < args.creditsBefore;
  return args.creditsAfter === 0;
}

// Durable credit-apply evidence on the local exam_bookings row
// (notes column): written before the credit-use call ("started",
// with the pre-apply credit balance) and updated on acceptance,
// so a watcher/Booking Info reload can still prove the booking
// after the page closed or Qiwa's dashboard lagged. The marker
// alone never proves — proof still needs consumed credit +
// reservation + centre via creditApplyProvenConfirmed.
export interface CreditApplyMarker {
  state: "started" | "accepted" | "failed";
  creditsBefore: number | null;
  creditsAfter: number | null;
  occupationId: string | null;
  centreName: string | null;
  at: number;
}

const CREDIT_APPLY_MARKER_PREFIX = "veo-credit-apply:";

export function creditApplyMarker(marker: CreditApplyMarker): string {
  return CREDIT_APPLY_MARKER_PREFIX + JSON.stringify(marker);
}

export function parseCreditApplyMarker(
  notes: string | null | undefined,
): CreditApplyMarker | null {
  if (!notes || !notes.startsWith(CREDIT_APPLY_MARKER_PREFIX)) return null;
  try {
    const v = JSON.parse(
      notes.slice(CREDIT_APPLY_MARKER_PREFIX.length),
    ) as Partial<CreditApplyMarker>;
    if (v.state !== "started" && v.state !== "accepted" && v.state !== "failed")
      return null;
    return {
      state: v.state,
      creditsBefore: typeof v.creditsBefore === "number" ? v.creditsBefore : null,
      creditsAfter: typeof v.creditsAfter === "number" ? v.creditsAfter : null,
      occupationId: typeof v.occupationId === "string" ? v.occupationId : null,
      centreName: typeof v.centreName === "string" ? v.centreName : null,
      at: typeof v.at === "number" ? v.at : 0,
    };
  } catch {
    return null;
  }
}

// Whether a local row + dashboard card + live payment state prove
// the booking confirmed. Cancelled dashboard truth always wins;
// a bare pending row with no paid proof never proves.
export function localBookingProvenPaid(args: {
  localPaymentStatus: string;
  card?: Pick<
    BookingInfoCard,
    "bookingNo" | "confirmed" | "paid" | "cancelled" | "ticketEvidence" | "status" | "testResult"
  > | null;
  livePaymentState?: "paid" | "pending" | "failed" | "unknown" | null;
  creditProof?: boolean;
}): boolean {
  if (args.card?.cancelled) return false;
  if (args.localPaymentStatus === "cancelled") return false;
  // A centre-reveal draft can be paid through its checkout before
  // Reserve adoption flips it to pending; live/card paid proof
  // therefore reconciles a draft too. Bare draft still proves
  // nothing because none of the evidence below is present.
  return Boolean(
    args.localPaymentStatus === "paid" ||
      (args.card ? bookingInfoCardPaidProof(args.card) : false) ||
      args.livePaymentState === "paid" ||
      args.creditProof,
  );
}

// Reservation-detail proof that a booking is confirmed/paid even
// when the payments list lags: confirmed/booked/scheduled status,
// paid/credit evidence, or an issued ticket on the detail. A bare
// reserved draft (no evidence) and cancelled rows never count.
export function bookingInfoDetailPaidEvidence(detail: unknown): boolean {
  return bookingInfoCardPaidProof(parseBookingInfoItem(detail));
}

// Hard paid proof from one dashboard/detail card. Confirmed /
// booked / scheduled STATUS alone is display state, not payment:
// ticketAvailable turns on with confirmed status, so the old
// confirmed && (paid || ticketAvailable) was circular and could
// mark an unpaid reservation paid for free. Proof needs a paid
// flag/evidence, an issued ticket for this reservation, a real
// exam result, or a completed exam status.
export function bookingInfoCardPaidProof(
  card: Pick<
    BookingInfoCard,
    "bookingNo" | "paid" | "cancelled" | "ticketEvidence" | "status" | "testResult"
  >,
): boolean {
  if (!card.bookingNo || card.cancelled) return false;
  const status = normStatus(card.status);
  if (/cancel|withdraw|expired|rejected|draft|void|refunded/.test(status))
    return false;
  return Boolean(
    card.paid ||
      card.ticketEvidence ||
      /^(passed|failed|pass|fail)$/i.test(card.testResult ?? "") ||
      ["completed", "complete", "passed", "failed", "attended",
        "exam_completed", "result_published"].includes(status),
  );
}

// Issued ticket for THIS reservation from a tickets-list read.
// The list endpoint can ignore the reservation_id filter and
// return the candidate's older tickets; an item with no
// reservation id, or another reservation's id, proves nothing
// for a new unpaid booking (free-booking bug 2026-12-19:
// Session Load probe draft adopted, watcher saw an old ticket,
// booking confirmed free before any card/credit). Exact
// normalized reservation match + ticket id + non-bad status only.
export function ticketIssuedForReservation(
  items: unknown[],
  reservationId: string,
): boolean {
  const wanted = normalizeReservationId(reservationId);
  if (!wanted) return false;
  return items.some((raw) => {
    const item = obj(raw);
    if (!item) return false;
    const rid = normalizeReservationId(first(
      obj(item.reservation)?.id,
      obj(item.exam_reservation)?.id,
      item.reservation_id,
      item.exam_reservation_id,
    ));
    if (rid !== wanted) return false;
    const status = normStatus(first(item.status, item.state));
    if (/pending|cancel|withdraw|expired|rejected|draft|unpaid/.test(status))
      return false;
    return Boolean(first(item.id, item.ticket_id));
  });
}


// Native (no-credit) reschedule eligibility: an existing paid/
// ticket-issued future booking can move date/language on Qiwa
// without cancelling it for credit. Completed/result/cancelled/
// unpaid/draft/past bookings never qualify in VEO; Qiwa's own
// once-only / advance-notice rules remain the final authority and
// its error is surfaced unchanged by the move action.
export function nativeRescheduleEligibility(
  card: Pick<BookingInfoCard, "bookingNo" | "confirmed" | "paid" | "cancelled" | "ticketEvidence" | "status" | "testResult" | "testDate">,
  today: string,
): { eligible: boolean; reason: string | null } {
  if (!card.bookingNo) return { eligible: false, reason: "Booking number nai." };
  if (card.cancelled) return { eligible: false, reason: "Cancelled booking native reschedule hobe na — credit rebook lagbe." };
  const status = normStatus(card.status);
  if (/complete|passed|failed|attended|withdraw|expired|rejected|draft|void|refunded/.test(status))
    return { eligible: false, reason: "Ei booking er exam/result sesh — reschedule hobe na." };
  if (card.testResult && !/^no result$/i.test(card.testResult))
    return { eligible: false, reason: "Result asha booking reschedule hobe na." };
  if (!card.confirmed || !bookingInfoCardPaidProof(card))
    return { eligible: false, reason: "Sudhu paid/confirmed booking date/language reschedule hobe — payment/credit proof nai." };
  if (!card.testDate) return { eligible: false, reason: "Booking date Qiwa theke ashe nai — abar try koro." };
  if (card.testDate < today) return { eligible: false, reason: "Exam date par hoye geche — reschedule hobe na." };
  return { eligible: true, reason: null };
}
