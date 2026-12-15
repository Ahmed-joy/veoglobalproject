// Candidate SVP Booking Info cards (screenshot layout, 2026-12-15).
// Pure parser for live Qiwa exam_reservations list items — several
// nested shapes are read, missing fields stay null (never invented).
// Only main-dashboard confirmed bookings are shown: a card needs
// paid/confirmed/completed evidence from Qiwa itself. Qiwa's live
// dashboard booking usually carries reservation_status "reserved"
// (zip active statuses: reserved/confirmed/booked/scheduled), so
// reserved/booked/scheduled + paid/ticket/result evidence counts as
// confirmed — a bare reserved row is an unpaid draft and stays
// hidden. Draft, pending-unpaid, cancelled and transaction-history
// rows are hidden.

export interface BookingInfoCard {
  bookingNo: string | null;
  occupation: string | null;
  occupationId: string | null;
  occupationCode: string | null;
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
  ticketAvailable: boolean;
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

  const statusRaw = (
    first(
      reservation.reservation_status,
      reservation.status,
      reservation.booking_status,
      root.reservation_status,
      root.status,
    ) ?? ""
  ).toLowerCase();
  const payment = obj(reservation.payment) ?? obj(root.payment) ?? {};
  const paymentStatus = (
    first(
      reservation.payment_status,
      reservation.transaction_status,
      payment.transaction_status,
      payment.status,
      root.payment_status,
    ) ?? ""
  ).toLowerCase();
  const truthy = (v: unknown): boolean =>
    v === true || v === 1 || (typeof v === "string" && /^(true|yes|1|paid)$/i.test(v.trim()));
  const ticketObj = obj(reservation.ticket) ?? obj(root.ticket) ?? {};
  const certificateObj =
    obj(reservation.certificate) ?? obj(root.certificate) ?? {};
  const hasTicket = Boolean(
    first(
      ticketObj.id,
      reservation.ticket_id,
      root.ticket_id,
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
    truthy(root.paid) ||
    truthy(root.is_paid) ||
    Boolean(first(reservation.paid_at, reservation.payment_completed_at, payment.paid_at)) ||
    ["successful", "success", "paid", "completed", "credit", "reservation_credit"].includes(
      paymentStatus,
    );
  // Hard-hide only rows Qiwa itself ended/withdrew. "failed" as a
  // reservation status is a completed exam result on the dashboard,
  // not a failed payment, so it never hides a card by itself.
  const hardHidden = /cancel|withdraw|expired|rejected|draft/.test(statusRaw);
  const activeStatus = ["reserved", "confirmed", "booked", "scheduled"].includes(statusRaw);
  const completedStatus = ["completed", "complete", "passed", "failed"].includes(statusRaw);
  const confirmed =
    !hardHidden &&
    (completedStatus ||
      hasResult ||
      statusRaw === "confirmed" ||
      statusRaw === "paid" ||
      (activeStatus && (paid || hasTicket)) ||
      // Pending only shows with hard paid/ticket evidence (a paid
      // booking whose status has not flipped yet); pending-unpaid
      // transaction rows stay hidden.
      ((paid || hasTicket) && !/unpaid/.test(statusRaw)));
  const bookingNo = first(
    reservation.id,
    reservation.reservation_id,
    root.id,
    root.reservation_id,
  );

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
    ticketAvailable: confirmed && Boolean(bookingNo),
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
  const merged: BookingInfoCard = {
    ...base,
    occupation: base.occupation ?? extra.occupation,
    occupationId: base.occupationId ?? extra.occupationId,
    occupationCode: base.occupationCode ?? extra.occupationCode,
    status: base.status ?? extra.status,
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
    confirmed: base.confirmed || extra.confirmed,
    ticketAvailable: false,
    certificateAvailable: false,
  };
  merged.ticketAvailable = merged.confirmed && Boolean(merged.bookingNo);
  merged.certificateAvailable =
    merged.confirmed &&
    Boolean(merged.bookingNo) &&
    /^pass(ed)?$/i.test(merged.testResult ?? "");
  return merged;
}

export function filterConfirmedBookingInfoCards(
  cards: BookingInfoCard[],
): BookingInfoCard[] {
  return cards.filter((c) => c.confirmed);
}

export function sortBookingInfoCards(cards: BookingInfoCard[]): BookingInfoCard[] {
  return [...cards].sort((a, b) => {
    const d = (b.testDate ?? "").localeCompare(a.testDate ?? "");
    if (d) return d;
    return (Number(b.bookingNo) || 0) - (Number(a.bookingNo) || 0);
  });
}
