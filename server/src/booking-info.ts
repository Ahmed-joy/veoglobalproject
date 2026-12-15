// Candidate SVP Booking Info cards (screenshot layout, 2026-12-15).
// Pure parser for live Qiwa exam_reservations list items — several
// nested shapes are read, missing fields stay null (never invented).
// Only main-dashboard confirmed bookings are shown: a card needs
// paid/confirmed/completed evidence from Qiwa itself. Draft,
// pending-unpaid, cancelled and transaction-history rows are hidden.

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
  const reservation = obj(root.reservation) ?? obj(root.data) ?? root;
  const session =
    obj(reservation.exam_session) ?? obj(root.exam_session) ?? {};
  const occupation =
    obj(reservation.occupation) ??
    obj(session.occupation) ??
    obj(root.occupation) ??
    {};
  const category =
    obj(occupation.category) ?? obj(session.category) ?? obj(reservation.category) ?? {};
  const centre =
    obj(session.test_center) ??
    obj(reservation.test_center) ??
    obj(root.test_center) ??
    {};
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
  const testResult =
    title(
      first(
        typeof reservation.test_result === "string" ? reservation.test_result : null,
        typeof reservation.exam_result === "string" ? reservation.exam_result : null,
        typeof reservation.result === "string" ? reservation.result : null,
        reservation.result_status,
        resultObj.status,
        resultObj.name,
        resultObj.result,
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
  const paid =
    reservation.paid === true ||
    reservation.is_paid === true ||
    root.paid === true ||
    Boolean(first(reservation.paid_at, reservation.payment_completed_at, payment.paid_at)) ||
    ["successful", "success", "paid", "completed"].includes(paymentStatus);
  const hiddenStatus =
    /cancel|withdraw|expired|rejected|failed|declined|draft|pending|unpaid/.test(statusRaw);
  const confirmed =
    !hiddenStatus &&
    (paid || ["confirmed", "paid", "completed"].includes(statusRaw));
  const bookingNo = first(
    reservation.id,
    reservation.reservation_id,
    root.id,
    root.reservation_id,
  );

  return {
    bookingNo,
    occupation: first(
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
    testCenter: first(
      centre.name,
      centre.test_center_name,
      session.test_center_name,
      reservation.test_center_name,
    ),
    // Search city first: a Cumilla booking can sit in a Brahmanbaria
    // centre, and the card City stays Cumilla (screenshot).
    city: first(
      reservation.city,
      session.city,
      reservation.search_city,
      session.search_city,
      centre.city,
      centre.test_center_city,
      session.test_center_city,
    ),
    testResult,
    paid,
    confirmed,
    ticketAvailable: confirmed && Boolean(bookingNo),
  };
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
